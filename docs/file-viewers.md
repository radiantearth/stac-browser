# File Viewers <!-- omit in toc -->

STAC Browser can show the content of some files directly in STAC Browser, which we call "file viewers".
Assets and links with a supported media type get a `Show content` button (`Show image` for images), which opens the file in a dialog.
The dialog can be shown in fullscreen mode.

- [User Guide](#user-guide)
  - [Viewers and formats](#viewers-and-formats)
  - [Configuration File](#configuration-file)
- [Developer Guide](#developer-guide)
  - [Plugin definition](#plugin-definition)
  - [Viewers](#viewers)
  - [Readers](#readers)
    - [Table readers](#table-readers)
    - [Structured readers](#structured-readers)
    - [Text readers](#text-readers)
    - [Archive readers](#archive-readers)
  - [The file source](#the-file-source)
  - [Limits](#limits)

## User Guide

Nothing is loaded before the `Show content` button is clicked.
The requests are sent like downloads: they include the credentials and the headers of the asset or link.
Text-based files are shown up to a size limit, tables load more rows while scrolling.
The format is chosen by the media type of the asset or link (the `type` property), the file extension is not considered.
Links that STAC Browser opens itself (e.g. to Items or Collections) don't get a `Show content` button.

### Viewers and formats

There is one viewer for each type of data, and format plugins that read the files for the viewers:

- **Table**: Shows tabular data with a filter for the rows. Long values are shortened, a click on a row shows them completely.
  - `CSV`: CSV and TSV files (media types `text/csv` and `text/tab-separated-values`, also gzip-compressed).
    More rows are loaded while scrolling, at most 1 million cells (rows × columns) and 20 MB. The filter only searches the rows loaded so far.
  - `XLSX`: Excel spreadsheets (media type `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`), one sheet at a time.
    Formulas are not evaluated, the values stored in the file are shown. At most 500 columns per sheet are shown.
    The whole file needs to be loaded, so only files up to 2 MB with at most 20 MB of uncompressed content and 1 million cells are supported.
- **Image**: Shows images as the browser does, without size limit.
  - `Image`: GIF, JPEG, APNG, PNG, WebP, AVIF and SVG images (media types `image/gif`, `image/jpeg`, `image/apng`, `image/png`, `image/webp`, `image/avif`, `image/svg+xml`).
    The image is fitted into the dialog, a click shows it in its natural size.
    The image is loaded like a thumbnail, so it also works if the server doesn't support CORS.
    Scripts in SVG images don't run. Images that need the headers of the asset or link (`headers`) are not supported.
    Thumbnails in the thumbnails tab always open in the image viewer, also if the `Image` plugin is disabled.
- **Structured**: Shows structured data indented and highlighted, at most 2 MB, highlighted up to 512 kB.
  Files that would get longer than 8 million characters when indented (e.g. deeply nested files) are shown as they are.
  - `JSON`: JSON files (media type `application/json` and all media types that end with `+json`, e.g. `application/geo+json`).
    Invalid files are shown as they are.
  - `XML`: XML files (media types `application/xml`, `text/xml` and all media types that end with `+xml`).
    The charset is taken from the response or the media type, otherwise from the XML declaration.
    Known limitations of the indentation: Text is trimmed and text next to child elements gets its own line,
    so whitespace isn't kept, also not with `xml:space="preserve"`.
    A `]>` in a quoted value of an internal DTD subset ends the DOCTYPE early, so a line break is shown inside the value.
    The download contains the original file.
- **Text**: Shows text, at most 2 MB.
  - `Markdown`: Markdown files (media types `text/markdown`, `text/x-markdown`), rendered without HTML.
    Images of the catalog are loaded with the credentials, other images without.
  - `Text`: Plain text files (media type `text/plain`).
- **Archive**: Lists the files in an archive with a filter and allows to download some of them, either as individual file or as a new archive.
  - `ZIP`: ZIP archives (media type `application/zip` and all `application/...+zip` media types such as `application/x.shapefile+zip`).
    The list of files in the archive may be at most 2 MB.
    Only the end of the archive and the selected files are requested, so the server needs to support HTTP range requests.
    Archives that servers create on the fly often can't be requested in parts, the viewer then says that the server doesn't support it, and the archive can still be downloaded as a whole.
    Known limitation: If neither the server nor `file:size` provides the size of the file,
    archives larger than 64 kB with data in front of them (e.g. self-extracting archives) are shown as invalid.

The format plugins are stored in the folder [`src/viewers`](../src/viewers) if you want to inspect them.

### Configuration File

The format plugins are enabled in the [`viewers.config.js`](../viewers.config.js) file.
Open the file and you'll see a number of imports and exports.

To disable a format, remove its import and its name from the list of exports.

To enable a format, import the file for the plugin, e.g. for XML:

```js
import XML from './src/viewers/XML.js';
```

Lastly, add the import name to the list of exports, e.g.

```js
export default {
  OtherFormat,
  XML
};
```

If several plugins support a media type, the first one in the list is used.
To replace a plugin, export your own plugin under the same name instead.

Save the file and rebuild / restart STAC Browser.

## Developer Guide

The viewers are split into viewer components (the user interface) and format plugins that read the files.
Several plugins can use the same viewer, e.g. Markdown and plain text files are both shown by the text viewer.
To support another format, add a plugin with a reader for one of the viewers or with your own viewer.

### Plugin definition

A plugin is a class that extends the [`ViewerPlugin` class](../src/viewers/ViewerPlugin.js), similar to [actions](actions.md#developer-guide).
It is added to the [`viewers.config.js`](../viewers.config.js) file and implements:

- `static viewer` (component): The viewer that shows the data, see [Viewers](#viewers).
  It's only loaded once a file is opened: `defineAsyncComponent(() => import('../components/viewers/TextViewer.vue'))`.
- `static mediaTypes` (array): The supported media types, each as lowercase string without parameters or as regular expression.
  They are compared with the media type of the file in lowercase and without parameters such as `charset`.
- `reader() : Promise`: Returns a promise for the reader factory, usually a module with the factory as default export: `return import('./myReader.js');`.
  The reader is only loaded once a file is opened.
  Viewers that load the file themselves (e.g. the image viewer) don't need a reader.

Optionally, it can override:

- `get show() : boolean`: Whether the plugin shows the file. By default it compares the media type with `mediaTypes`.
  It can check other properties of the asset or link (`this.data`) and of the parent component (`this.component`), e.g. the roles.
  Links that STAC Browser opens itself, files without `href` and files that can't be requested in the browser are never shown.
- `get text() : string`: The label of the button, `Show content` by default.
- `get icon() : component`: The icon of the button.

The constructor `constructor(data, component, id)` receives the asset or link (`this.data`), the parent Vue component (`this.component`) and the name of the plugin in the configuration file (`this.id`).

Example:

```js
import { defineAsyncComponent } from 'vue';
import ViewerPlugin from './ViewerPlugin.js';

export default class Ods extends ViewerPlugin {

  static mediaTypes = ['application/vnd.oasis.opendocument.spreadsheet'];

  static viewer = defineAsyncComponent(() => import('../components/viewers/TableViewer.vue'));

  reader() {
    return import('./odsReader.js');
  }

}
```

### Viewers

A viewer is a Vue component that shows the file in a dialog.
It uses [`FileViewerModal`](../src/components/viewers/FileViewerModal.vue) as root element and the [`ViewerMixin`](../src/components/viewers/ViewerMixin.js) for loading the file.

`FileViewerModal` shows the dialog with the status above the content and the buttons to open or download the whole file and to copy its URL in the footer.
STAC Browser passes `v-model` to the viewer, which passes it on to its root element automatically. The viewer sets:

- `data` (object): The asset or link, usually `data` from the `ViewerMixin`.
- `title` (string): The title of the dialog.
- `loading` (boolean): Shows a loading indicator.
- `error` (string): Shows an error message.
- `truncated` (boolean), `size` (number) and `total` (number): Shows that only the first `size` bytes of the file are shown, and the file size `total` if known.
- `notes` (array): Further notes about data that isn't shown (strings), e.g. cut off columns, shown together with `truncated`.
- `empty` (boolean): Shows that the file is empty.
- `downloadLabel` (string): Replaces the label of the button that downloads the whole file, e.g. if the viewer also downloads parts of the file.

The default slot contains the content, the slot `actions` contains buttons of the viewer for the footer.
If a file is truncated, `FileViewerModal` sets the note for the end of the content as CSS variable `--file-viewer-truncated`.
Viewers show it after their text, e.g. with `.my-text::after { content: var(--file-viewer-truncated); }`.

The `ViewerMixin` provides:

- the props `data` (the asset or link) and `plugin`;
- `source` (see [The file source](#the-file-source)), `title` and `filename`;
- `loading` and `error`, which `run(fn)` sets while the async function `fn(signal)` runs;
- `createReader()`, which creates the reader of the plugin (`plugin.createReader(source, limits)`) with the limits;
- the computed property `limits` with the limits for the readers, see [Limits](#limits).

All requests are aborted when the dialog is closed.

Viewers that read the text at once (e.g. with the `TextFileReader`, see [Text readers](#text-readers)) can also use the [`TextContentMixin`](../src/components/viewers/TextContentMixin.js).
It reads the file when the viewer is created and provides `content`, `truncated` and `bytes`.

```vue
<template>
  <FileViewerModal :data="data" :title="title" :loading="loading" :error="error">
    <div v-if="text">{{ text }}</div>
  </FileViewerModal>
</template>

<script>
import FileViewerModal from './FileViewerModal.vue';
import ViewerMixin from './ViewerMixin';

export default {
  components: { FileViewerModal },
  mixins: [ViewerMixin],
  data() {
    return { text: null };
  },
  created() {
    this.run(async signal => {
      const reader = await this.createReader();
      this.text = (await reader.open({ signal })).text;
    });
  }
};
</script>
```

### Readers

The reader factory is called as `createReader(source, { limits })` and returns a reader for one file:

- `source`: The file, see [The file source](#the-file-source).
- `limits`: The limits, see [Limits](#limits).

All readers have the method `open({ signal })` to start reading and `close()` to stop all requests and free resources.
The `signal` is an [`AbortSignal`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal) that is aborted when the dialog is closed.
Readers load only what's needed for the first screen and more on request.
Errors with the `code` `invalid` (damaged or invalid file), `tooLarge`, `unsupported` or `rangesUnsupported` (the server doesn't support range requests) are shown with a general text.

#### Table readers

```js
{
  wholeFile: false,   // true: the viewer loads the file (up to the limit) and passes it as `blob` to open()
  options: [],        // e.g. [{ id: 'delimiter', value: ',', values: [{ value: ',', label: 'comma' }] }]
  async open({ signal, blob }) {},        // returns the sheets: [{ name }], one for formats without sheets
  async setOption(id, value, signal) {},  // reads the file again with another option value
  getSheet(index) {},                     // returns the table provider for a sheet
  close() {}
}
```

The rows come from a table provider, see the [`TableProvider` class](../src/tables/TableProvider.js).
A provider can read the rows one after the other (e.g. CSV) or request them by index (e.g. Parquet), the table requests them while scrolling.
Providers that read columns separately (e.g. Parquet) set `columnar: true`, the table then requests only the visible columns.
Providers return the values as they are and set a `format` function on the columns for values that depend on the language (e.g. dates), the table and the filter then use the new language without requesting the rows again.
It can detect whether the first row contains the column names (`hasHeader` and `setHeader()`) and report truncated columns and values.
The texts of the options are `fileViewer.table.options.<id>.label` and `fileViewer.table.options.<id>.<label>`.

#### Structured readers

```js
{
  language: () => import('@shikijs/langs/json'),  // loads the Shiki grammar for highlighting
  async open({ signal }) {},  // returns the content
  close() {}
}
```

`open()` returns `{ text, bytes, truncated, invalid }`:
the formatted text, the number of bytes read, whether the limit was reached and whether the content is invalid.
Invalid content is returned as it is and shown without highlighting.
The [`TextFileReader` class](../src/io/source.js) reads the text with a single request, see the [JSON reader](../src/viewers/readers/JSON.js) for an example.
Readers can override its method `openStream(signal)`, which returns the stream and the charset, e.g. the [XML reader](../src/viewers/readers/XML.js) reads the charset from the XML declaration.
Like in browsers, a byte order mark (UTF-8, UTF-16) at the start of the file overrides the charset.

#### Text readers

```js
{
  format: 'markdown', // renders the text as Markdown, otherwise it's shown as plain text
  async open({ signal }) {},  // returns the content
  close() {}
}
```

`open()` returns `{ text, bytes, truncated }`: the text, the number of bytes read and whether the limit was reached.
The [`TextFileReader` class](../src/io/source.js) reads the text with a single request, see the [text reader](../src/viewers/readers/Text.js).

#### Archive readers

```js
{
  bundleMediaType: 'application/zip', // media type of bundle(), its format is shown via stac-fields
  bundleExtension: 'zip',            // file extension of bundle()
  async open({ signal }) {},         // returns { entries, comment, truncated, bytes }
  canDownload(entry) {},             // whether the entry can be selected
  canExtract(entry) {},              // whether the entry can be downloaded as individual file
  async extract(entry, signal) {},   // returns { stream, size } of the contents of the entry
  async bundle(entries, signal) {},  // returns { stream, size } of a new archive with the entries, size is null if unknown
  close() {}
}
```

The entries are objects with `name`, `size`, `compressedSize`, `modified` (`Date`), `isDirectory` and `encrypted`.
`compressedSize` is `null` for formats without compression, the column is hidden if no entry has it.
`open()` returns `truncated: true` and the number of bytes read in `bytes` if the list of entries is incomplete, e.g. for formats that are read from the start up to the limit.

Only `open()` and `close()` are required:

- Without `canDownload()`, all files that are not encrypted can be selected.
- Without `extract()` or if `canExtract()` returns `false`, entries are only downloaded through `bundle()`.
- Without `bundle()` (and `bundleMediaType` and `bundleExtension`), only one file can be selected at a time and is downloaded through `extract()`.
- Without both, the entries are only listed.

### The file source

The [`FileSource` class](../src/io/source.js) requests the file through STAC Browser, so that authentication works. It provides:

- `url`: The URL of the file.
- `data`: The asset or link.
- `size`: The file size in bytes if known (from `file:size` or a previous request), otherwise `null`. Files with a size of 0 bytes aren't requested, their streams are empty. A 416 response to the first range request also means that the file is empty.
- `getSize(signal)`: Requests the size through a `HEAD` request, if not known yet.
- `stream(signal)`: Returns a promise for a `ReadableStream` of the whole file.
- `streamStart(length, signal, { gunzip })`: Returns a promise for `{ stream, partial, gzip }` with the first bytes of the file. If the server doesn't support range requests, `partial` is `false` and the stream contains the whole file, so stop reading once you have enough.
- `streamInParts(partSize, signal, { gunzip })`: Like `streamStart`, but the stream contains the whole file and the next part is only requested when it's read.
- `streamRange(start, end, signal)`: Returns a promise for a `ReadableStream` of the bytes in the range [start, end). Throws a `RangeNotSupportedError` if the server sends the whole file or answers with 416.
- `getCharset()`: The charset from the media type or the response, if any.

With `gunzip: true`, gzip-compressed files are detected by their first bytes and decompressed, `gzip` is `true` then.
Requests with a range are sent again without range if they fail, e.g. if the server rejects the CORS preflight.

### Limits

The limits for reading files are defined in [`src/limits.js`](../src/limits.js) and apply to all viewers, e.g. `maxWholeFileBytes` for files that are read at once.
The readers receive them through `createReader()`. A viewer can pass other limits to its readers by overriding the computed property `limits`.
