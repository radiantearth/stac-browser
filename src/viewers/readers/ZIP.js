import {
  ERR_AMBIGUOUS_ARCHIVE, ERR_BAD_FORMAT, ERR_CENTRAL_DIRECTORY_NOT_FOUND, ERR_ENTRY_DATA_OUT_OF_BOUNDS, ERR_EOCDR_LOCATOR_ZIP64_NOT_FOUND,
  ERR_EOCDR_NOT_FOUND, ERR_EXTRAFIELD_ZIP64_NOT_FOUND, ERR_INVALID_COMPRESSED_DATA, ERR_INVALID_CRC32, ERR_INVALID_UNCOMPRESSED_SIZE,
  ERR_LOCAL_FILE_HEADER_NOT_FOUND, ERR_SPLIT_ZIP_FILE, Reader, ZipReader as ZipArchiveReader, ZipWriter
} from '@zip.js/zip.js/lib/zip-core-custom.js';
import { HttpRangeReader, RangeNotSupportedError } from '../../io/source.js';

// Large enough for the end of central directory record with the longest comment and the ZIP64 records in front of it
const TAIL_SIZE = 22 + 0xffff + 20 + 56;
// zip.js reads local file headers in two parts, which are requested at once
const READ_AHEAD = 4096;
// Central directories in front of the end of the archive that are requested at once
const MAX_GAP = 1024 * 1024;

const ERROR_CODES = new Map([
  [ERR_SPLIT_ZIP_FILE, 'unsupported'],
  ...[
    ERR_AMBIGUOUS_ARCHIVE, ERR_BAD_FORMAT, ERR_CENTRAL_DIRECTORY_NOT_FOUND, ERR_ENTRY_DATA_OUT_OF_BOUNDS, ERR_EOCDR_LOCATOR_ZIP64_NOT_FOUND,
    ERR_EOCDR_NOT_FOUND, ERR_EXTRAFIELD_ZIP64_NOT_FOUND, ERR_INVALID_COMPRESSED_DATA, ERR_INVALID_CRC32, ERR_INVALID_UNCOMPRESSED_SIZE,
    ERR_LOCAL_FILE_HEADER_NOT_FOUND
  ].map(message => [message, 'invalid'])
]);

const OPTIONS = { useWebWorkers: false };

// The errors of zip.js only have a message
function withCode(error) {
  if (error instanceof Error && !error.code && ERROR_CODES.has(error.message)) {
    error.code = ERROR_CODES.get(error.message);
  }
  return error;
}

function withErrorCodes(stream) {
  const reader = stream.getReader();
  return new ReadableStream({
    async pull(controller) {
      let result;
      try {
        result = await reader.read();
      } catch (error) {
        throw withCode(error);
      }
      if (result.done) {
        controller.close();
      }
      else {
        controller.enqueue(result.value);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    }
  }, { highWaterMark: 0 });
}

function readEntry(entry, options) {
  const { readable, writable } = new TransformStream();
  // zip.js aborts the stream on errors, except for errors before it starts writing
  entry.getData(writable, { ...OPTIONS, ...options }).catch(error => writable.abort(error).catch(() => {}));
  return readable;
}

const U32_MAX = 0xffffffff;

// The raw data of an entry with its size, without the size zip.js keeps the whole entry in memory.
// It's read directly, as reading it through zip.js would need a second of its limited codec slots while the entry is written.
class EntryDataReader extends Reader {

  constructor(zipEntry, source) {
    super();
    this.zipEntry = zipEntry;
    this.source = source;
    this.size = zipEntry.compressedSize;
    this.dataOffset = null;
  }

  async init() {
    super.init();
    const offset = this.zipEntry.offset;
    const header = await this.source.readUint8Array(offset, 30);
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    if (header.length < 30 || view.getUint32(0, true) !== 0x04034b50) {
      throw withCode(new Error(ERR_LOCAL_FILE_HEADER_NOT_FOUND));
    }
    this.dataOffset = offset + 30 + view.getUint16(26, true) + view.getUint16(28, true);
    if (this.dataOffset + this.size > this.source.size) {
      throw withCode(new Error(ERR_ENTRY_DATA_OUT_OF_BOUNDS));
    }
  }

  createReadable() {
    return this.source.createReadable({ offset: this.dataOffset, size: this.size });
  }

}

// Without data descriptors and extended timestamps, the new archive consists of the local headers (30 bytes + name), the data,
// the central directory headers (46 bytes + name + comment) and the end record (22 bytes), unless ZIP64 is needed
function bundleSize(files) {
  const size = files.reduce((sum, { name, compressedSize, zipEntry }) => {
    return sum + 76 + 2 * new TextEncoder().encode(name).length + compressedSize + (zipEntry.rawComment?.length ?? 0);
  }, 22);
  const zip64 = files.length >= 0xffff || size >= U32_MAX || files.some(file => file.size >= U32_MAX);
  return zip64 ? null : size;
}

/**
 * Calculates the size of an archive from its last bytes, for servers that don't provide it.
 * The end of central directory record (or its ZIP64 version) follows the central directory directly.
 * Returns `null` if the records are not found.
 */
export function sizeFromTail(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = bytes.length - 22; i >= 0; i--) {
    // The comment length must match, as the comment may contain the signature
    if (dv.getUint32(i, true) === 0x06054b50 && i + 22 + dv.getUint16(i + 20, true) === bytes.length) {
      // The ZIP64 locator in front of the record points to the ZIP64 end of central directory record,
      // which also exists if only the number of entries needs ZIP64
      const locator = i - 20;
      if (locator >= 0 && dv.getUint32(locator, true) === 0x07064b50) {
        const record = Number(dv.getBigUint64(locator + 8, true));
        for (let j = locator - 56; j >= 0; j--) {
          if (dv.getUint32(j, true) === 0x06064b50 && j + 12 + Number(dv.getBigUint64(j + 4, true)) === locator) {
            return record + bytes.length - j;
          }
        }
      }
      const cdSize = dv.getUint32(i + 12, true);
      const cdOffset = dv.getUint32(i + 16, true);
      return cdSize !== U32_MAX && cdOffset !== U32_MAX ? cdOffset + cdSize + bytes.length - i : null;
    }
  }
  return null;
}

/**
 * Random access for zip.js through the requests of STAC Browser.
 * `tail` contains the last bytes of the file, which zip.js reads in several parts.
 */
class SourceReader extends Reader {

  constructor(access, tail, size, maxReadLength) {
    super();
    this.access = access;
    this.cache = { bytes: tail.bytes, start: tail.start ?? size - tail.bytes.length };
    this.maxReadLength = maxReadLength;
    this.size = size;
    this.listing = false;
  }

  async readUint8Array(index, length) {
    const end = Math.min(index + length, this.size);
    // zip.js reads the central directory at once, all other reads are small
    if (end - index > this.maxReadLength) {
      throw Object.assign(new Error('The central directory is too large'), { code: 'tooLarge' });
    }
    const { start, bytes } = this.cache;
    if (index >= start && end <= start + bytes.length) {
      return bytes.subarray(index - start, end - start);
    }
    if (this.listing && index < start && start - index <= MAX_GAP) {
      // zip.js checks the start of a central directory in front of the cached bytes before reading it
      const gap = await this.access.read(index, start);
      const merged = new Uint8Array(gap.length + bytes.length);
      merged.set(gap);
      merged.set(bytes, gap.length);
      this.cache = { start: index, bytes: merged };
      return merged.subarray(0, end - index);
    }
    if (end - index >= READ_AHEAD) {
      return this.access.read(index, end);
    }
    const block = await this.access.read(index, Math.min(index + READ_AHEAD, this.size));
    this.cache = { start: index, bytes: block };
    return block.subarray(0, end - index);
  }

  // The data of an entry is requested at once, not in chunks
  createReadable({ offset = 0, size = this.size - offset } = {}) {
    const access = this.access;
    let reader = null;
    let cancelled = false;
    return new ReadableStream({
      async start() {
        if (size > 0) {
          const stream = await access.stream(offset, offset + size);
          if (cancelled) {
            stream.cancel().catch(() => {});
          }
          else {
            reader = stream.getReader();
          }
        }
      },
      async pull(controller) {
        const { value, done } = reader ? await reader.read() : { done: true };
        if (done) {
          controller.close();
        }
        else {
          controller.enqueue(value);
        }
      },
      cancel(reason) {
        cancelled = true;
        return reader?.cancel(reason);
      }
    }, { highWaterMark: 0 });
  }

}

function toEntry(zipEntry) {
  return {
    name: zipEntry.filename,
    size: zipEntry.uncompressedSize,
    compressedSize: zipEntry.compressedSize,
    modified: zipEntry.lastModDate,
    isDirectory: zipEntry.directory,
    encrypted: zipEntry.encrypted,
    method: zipEntry.compressionMethod,
    zipEntry
  };
}

class ZipReader {

  constructor(source, { limits }) {
    this.source = source;
    this.limits = limits;
    this.bundleMediaType = 'application/zip';
    this.bundleExtension = 'zip';
  }

  // Only servers with range requests are supported, the archive is never loaded completely
  async open({ signal }) {
    await this.source.getSize(signal);
    this.access = new HttpRangeReader(this.source, signal);
    try {
      return await this.list(this.access, signal);
    } catch (error) {
      if (error instanceof RangeNotSupportedError) {
        throw Object.assign(new Error('The server does not support range requests'), { code: 'rangesUnsupported' });
      }
      throw error;
    }
  }

  async list(access, signal) {
    const tail = await access.readTail(TAIL_SIZE);
    // A shorter answer than requested contains the whole file, also data in front of the archive
    const size = access.size ?? (tail.bytes.length < TAIL_SIZE ? tail.bytes.length : sizeFromTail(tail.bytes));
    if (size === null) {
      throw Object.assign(new Error('The end of central directory record was not found'), { code: 'invalid' });
    }
    const reader = new SourceReader(access, tail, size, this.limits.maxWholeFileBytes);
    this.sourceReader = reader;
    const archive = new ZipArchiveReader(reader, { ...OPTIONS, signal });
    reader.listing = true;
    try {
      const entries = await archive.getEntries();
      return {
        entries: entries.map(toEntry),
        comment: new TextDecoder().decode(archive.comment)
      };
    } catch (error) {
      throw withCode(error);
    } finally {
      reader.listing = false;
    }
  }

  canDownload(entry) {
    return !entry.isDirectory && !entry.encrypted;
  }

  canExtract(entry) {
    return this.canDownload(entry) && (entry.method === 0 || entry.method === 8);
  }

  // Downloads continue after the dialog is closed, their requests are cancelled with the signal of the download
  useSignal(signal) {
    this.access.signal = signal;
  }

  async extract(entry, signal) { // eslint-disable-line require-await
    this.useSignal(signal);
    return {
      stream: withErrorCodes(readEntry(entry.zipEntry, { checkCrc32: true, signal })),
      size: entry.size
    };
  }

  async bundle(entries, signal) { // eslint-disable-line require-await
    this.useSignal(signal);
    const files = entries.filter(e => this.canDownload(e));
    const options = { dataDescriptor: false, extendedTimestamp: false };
    let controller;
    const { readable, writable } = new TransformStream({
      start(c) {
        controller = c;
      }
    });
    const write = async () => {
      const writer = new ZipWriter(writable, { ...OPTIONS, ...options, signal });
      for (const file of files) {
        // eslint-disable-next-line no-await-in-loop
        await writer.add(file.name, new EntryDataReader(file.zipEntry, this.sourceReader), { ...options, passThrough: true, entry: file.zipEntry });
      }
      await writer.close();
    };
    write().catch(error => controller.error(error));
    return { stream: withErrorCodes(readable), size: bundleSize(files) };
  }

  close() {}

}

export default (source, options) => new ZipReader(source, options);
