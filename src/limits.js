const MB = 1024 * 1024;

// Limits for reading files, see docs/file-viewers.md
export default {
  // Files that are read at once, e.g. text, JSON, XML and XLSX files and the file list of ZIP archives
  maxWholeFileBytes: 2 * MB,
  // Data that is read in parts or uncompressed: streamed formats (e.g. CSV) stop after it, others (e.g. the XML of XLSX files) are rejected above it
  maxStreamedBytes: 20 * MB,
  partSize: MB,
  // Tables: rows × columns, also empty cells
  maxCells: 1000000,
  maxColumns: 500,
  maxFieldLength: 10000,
  // Highlighting runs on the main thread and gets slow for large documents
  maxHighlightLength: 512 * 1024,
  // Indented structured data (e.g. JSON) in characters, longer results (e.g. of deeply nested files) are shown as they are
  maxFormattedLength: 8 * 1000 * 1000
};
