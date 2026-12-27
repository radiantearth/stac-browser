/**
* Viewers for assets (ZIP, CSV, Markdown, ...) that are shown in a modal.
*/
import { readFileSync } from 'node:fs';
import { http, HttpResponse } from 'msw';
import { test, expect } from './fixtures.js';
import { configureBrowser, waitForBrowserReady } from './helpers.js';
import StaticCatalog from '../fixtures/instances/static.js';

const ROOT_URL = 'https://stac.example/catalog.json';
const ITEM_URL = 'https://stac.example/item.json';
const ZIP = new Uint8Array(readFileSync(new URL('../fixtures/files/basic.zip', import.meta.url)));
const XLSX = new Uint8Array(readFileSync(new URL('../fixtures/files/basic.xlsx', import.meta.url)));
// 1×1 pixel PNG
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));

async function openViewer(page, worker, asset, handler, button = 'Show content') {
  await configureBrowser(page, { catalogUrl: ROOT_URL });
  const catalog = new StaticCatalog({ url: ROOT_URL });
  const item = catalog.addItem({ url: ITEM_URL });
  item.data.assets.data = { title: 'Data file', roles: ['data'], ...asset };
  await catalog.createServer(worker);
  await worker.use(handler);
  await page.goto('/item.json');
  await waitForBrowserReady(page);
  await page.getByRole('button', { name: /data file/i }).click();
  await page.getByRole('button', { name: button }).click();
  const modal = page.getByRole('dialog');
  await expect(modal).toBeVisible();
  return modal;
}

// Serves a file and answers range requests
function serveFile(url, bytes, { headers = {} } = {}) {
  const requests = [];
  const handler = http.all(url, ({ request }) => {
    const range = request.headers.get('range');
    requests.push({ method: request.method, range });
    const match = range ? range.match(/^bytes=(\d*)-(\d*)$/) : null;
    if (match) {
      const start = match[1] === '' ? Math.max(0, bytes.length - Number(match[2])) : Number(match[1]);
      const end = match[1] !== '' && match[2] !== '' ? Math.min(Number(match[2]) + 1, bytes.length) : bytes.length;
      return new HttpResponse(bytes.slice(start, end), {
        status: 206,
        headers: { ...headers, 'Content-Range': `bytes ${start}-${end - 1}/${bytes.length}`, 'Content-Length': String(end - start) }
      });
    }
    return new HttpResponse(request.method === 'HEAD' ? null : bytes, {
      headers: { ...headers, 'Content-Length': String(bytes.length) }
    });
  });
  return { handler, requests };
}

test.describe('File viewers', () => {
  test('lists the entries of a ZIP archive with the downloads in the footer', async ({ page, worker }) => {
    const href = 'https://stac.example/data.zip';
    const file = serveFile(href, ZIP);
    const modal = await openViewer(page, worker, { href, type: 'application/zip', 'file:size': ZIP.length }, file.handler);

    await expect(modal.getByRole('grid')).toBeVisible({ timeout: 15000 });
    await expect(modal.getByRole('checkbox', { name: 'readme.txt' })).toBeVisible();
    await expect(modal.getByRole('checkbox', { name: 'data/über.csv' })).toBeVisible();
    await expect(modal).toContainText('3 files');

    // All downloads are in the footer: the selection and the whole archive, without a disabled button for the selection
    const footer = modal.locator('.modal-footer');
    await expect(footer.getByText('Select files to download')).toBeVisible();
    await expect(footer.getByRole('button', { name: 'Select files to download' })).toHaveCount(0);
    await expect(footer.getByText('Download whole file')).toBeVisible();
    await expect(modal.locator('.modal-body').getByRole('button')).toHaveCount(0);

    await modal.getByText('readme.txt', { exact: true }).click();
    await expect(footer.getByRole('button', { name: 'Download selected file' })).toBeEnabled();

    await modal.getByText('data/lorem.txt', { exact: true }).click();
    await expect(footer.getByRole('button', { name: 'Download 2 selected files as ZIP' })).toBeEnabled();
  });

  test('shows CSV files as table', async ({ page, worker }) => {
    const href = 'https://stac.example/data.csv';
    const csv = 'id;name\n1;"Doe; John"\n2;Jane\n';
    const file = serveFile(href, new TextEncoder().encode(csv), { headers: { 'Content-Type': 'text/csv' } });
    const modal = await openViewer(page, worker, { href, type: 'text/csv' }, file.handler);

    const grid = modal.getByRole('grid');
    await expect(grid).toBeVisible({ timeout: 15000 });
    await expect(grid.getByRole('columnheader', { name: 'name' })).toBeVisible();
    await expect(grid.getByRole('gridcell', { name: 'Doe; John' })).toBeVisible();
    await expect(modal.getByRole('combobox', { name: /delimiter/i })).toHaveValue(';');
    await expect(modal.getByRole('combobox', { name: /delimiter/i }).locator('option')).toHaveText(['Comma: ,', 'Semicolon: ;', 'Tab', 'Pipe: |']);

    await expect(modal.locator('.spinner-border')).toHaveCount(0);
    await expect(modal).toContainText('2 rows');

    // Only archives can be downloaded in parts, so the whole file is just "Download"
    await expect(modal.locator('.modal-footer').getByRole('button', { name: 'Download', exact: true })).toBeVisible();
  });

  test('shows all columns of a CSV file that fit', async ({ page, worker }) => {
    const href = 'https://stac.example/columns.csv';
    const names = ['id', 'name', 'lat', 'lon', 'elevation', 'date', 'temperature', 'note'];
    const csv = `${names.join(',')}
1,Bern,46.9,7.4,540,2026-01-01,3.5,ok
`;
    const modal = await openViewer(page, worker, { href, type: 'text/csv' }, serveFile(href, new TextEncoder().encode(csv)).handler);

    const grid = modal.getByRole('grid');
    await expect(grid.getByRole('columnheader', { name: 'note' })).toBeVisible({ timeout: 15000 });
    for (const name of names) {
      await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
    }
  });

  test('shows no loading indicator for large CSV files once the visible rows are loaded', async ({ page, worker }) => {
    const href = 'https://stac.example/large.csv';
    const lines = ['id,name'];
    for (let i = 0; i < 120000; i++) {
      lines.push(`${i},name ${i}`);
    }
    const bytes = new TextEncoder().encode(lines.join('\n'));
    const file = serveFile(href, bytes, { headers: { 'Content-Type': 'text/csv' } });
    const modal = await openViewer(page, worker, { href, type: 'text/csv', 'file:size': bytes.length }, file.handler);

    await expect(modal.getByRole('grid')).toBeVisible({ timeout: 15000 });
    await expect(modal).toContainText(/rows loaded/);
    await expect(modal.locator('.spinner-border')).toHaveCount(0);
    // Only the first part of the file was requested
    expect(file.requests).toEqual([{ method: 'GET', range: 'bytes=0-1048575' }]);
  });

  test('shows XLSX spreadsheets as table, one sheet at a time', async ({ page, worker }) => {
    const href = 'https://stac.example/data.xlsx';
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const file = serveFile(href, XLSX, { headers: { 'Content-Type': type } });
    const modal = await openViewer(page, worker, { href, type, 'file:size': XLSX.length }, file.handler);

    const grid = modal.getByRole('grid');
    await expect(grid).toBeVisible({ timeout: 15000 });
    await expect(grid.getByRole('columnheader', { name: 'date' })).toBeVisible();
    await expect(grid.getByRole('gridcell', { name: '<b>bold</b>' })).toBeVisible();
    await expect(grid.getByRole('gridcell', { name: '2024-01-01 18:00:00' })).toBeVisible();
    await expect(modal).toContainText('3 rows');

    await modal.getByRole('combobox', { name: 'Sheet' }).selectOption('Notes');
    await expect(grid.getByRole('columnheader', { name: 'Note' })).toBeVisible();
    await expect(grid.getByRole('gridcell', { name: 'Formulas show the stored values' })).toBeVisible();
    expect(file.requests).toEqual([{ method: 'GET', range: null }]);
  });

  test('renders Markdown files', async ({ page, worker }) => {
    const href = 'https://stac.example/docs/readme.md';
    const markdown = '# Title\n\n[Other](other.md)\n';
    const modal = await openViewer(page, worker, { href, type: 'text/markdown' }, serveFile(href, new TextEncoder().encode(markdown)).handler);

    await expect(modal.getByRole('heading', { name: 'Title' })).toBeVisible({ timeout: 15000 });
    await expect(modal.getByRole('link', { name: 'Other' })).toBeVisible();
  });

  test('shows images', async ({ page, worker }) => {
    const href = 'https://stac.example/preview.png';
    const modal = await openViewer(page, worker, { href, type: 'image/png' }, serveFile(href, PNG, { headers: { 'Content-Type': 'image/png' } }).handler, 'Show image');

    const image = modal.getByRole('img', { name: 'Data file' });
    await expect(image).toBeVisible({ timeout: 15000 });
    await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBe(1);
    await expect(modal.locator('.spinner-border')).toHaveCount(0);
  });

  test('images can be shown in their natural size', async ({ page, worker }) => {
    const href = 'https://stac.example/wide.svg';
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="100"><rect width="4000" height="100" fill="teal"/></svg>';
    const file = serveFile(href, new TextEncoder().encode(svg), { headers: { 'Content-Type': 'image/svg+xml' } });
    const modal = await openViewer(page, worker, { href, type: 'image/svg+xml' }, file.handler, 'Show image');

    const image = modal.getByRole('img', { name: 'Data file' });
    await expect(image).toBeVisible({ timeout: 15000 });
    const width = () => image.evaluate(img => img.getBoundingClientRect().width);
    // The point of the image in the center of the visible area, from 0 to 1
    const center = () => image.evaluate(img => {
      const box = img.closest('.file-viewer-zoom');
      return (box.scrollLeft + box.clientWidth / 2) / img.clientWidth;
    });
    await expect.poll(width).toBeLessThan(4000);

    const box = await image.boundingBox();
    await image.click({ position: { x: box.width * 0.9, y: box.height / 2 } });
    await expect.poll(width).toBe(4000);
    await expect.poll(center).toBeCloseTo(0.9, 1);

    // A button that keeps the alternative text of the image, the keyboard zooms into the center
    const zoomOut = modal.getByRole('button', { name: 'Zoom out Data file' });
    await zoomOut.press('Space');
    await expect.poll(width).toBeLessThan(4000);
    await modal.getByRole('button', { name: 'Zoom in Data file' }).press('Enter');
    await expect.poll(width).toBe(4000);
    await expect.poll(center).toBeCloseTo(0.5, 1);
  });

  test('the dialog can be shown in fullscreen mode', async ({ page, worker }) => {
    const href = 'https://stac.example/notes.txt';
    const modal = await openViewer(page, worker, { href, type: 'text/plain' }, serveFile(href, new TextEncoder().encode('Hello')).handler);
    const dialog = page.locator('.file-viewer-modal .modal-dialog');

    await expect(dialog).not.toHaveClass(/modal-fullscreen/);
    await modal.getByRole('button', { name: 'Open in fullscreen mode' }).click();
    await expect(dialog).toHaveClass(/modal-fullscreen/);
    await modal.getByRole('button', { name: 'Exit fullscreen mode' }).click();
    await expect(dialog).not.toHaveClass(/modal-fullscreen/);
  });

  test('shows an error if the image can\'t be loaded', async ({ page, worker }) => {
    const href = 'https://stac.example/missing.png';
    const modal = await openViewer(page, worker, { href, type: 'image/png' }, http.all(href, () => new HttpResponse('Not found', { status: 404 })), 'Show image');

    await expect(modal.getByRole('alert')).toContainText('The image can\'t be shown.', { timeout: 15000 });
    await expect(modal.locator('.spinner-border')).toHaveCount(0);
    // Without an image there's nothing to zoom
    await expect(modal.locator('.file-viewer-zoom-button')).toBeDisabled();
  });

  test('thumbnails are listed as assets with the image viewer, graphics can\'t be shown on the map', async ({ page, worker }) => {
    await configureBrowser(page, { catalogUrl: ROOT_URL });
    const catalog = new StaticCatalog({ url: ROOT_URL });
    const item = catalog.addItem({ url: ITEM_URL });
    item.data.assets.thumbnail = { href: 'https://stac.example/thumbnail.png', type: 'image/png', title: 'Thumbnail', roles: ['thumbnail'] };
    item.data.assets.chart = { href: 'https://stac.example/chart.png', type: 'image/png', title: 'Chart', roles: ['graphic'] };
    await catalog.createServer(worker);
    await page.goto('/item.json');
    await waitForBrowserReady(page);

    const actionsOf = async title => {
      const asset = page.locator('.asset').filter({ has: page.locator('.accordion-button .title', { hasText: title }) });
      await asset.locator('.accordion-button').click();
      return asset.locator('.actions');
    };
    const thumbnail = await actionsOf(/^Thumbnail$/);
    await expect(thumbnail.getByRole('button', { name: 'Show image' })).toBeVisible();
    await expect(thumbnail.getByRole('button', { name: /show thumbnail/i })).toHaveCount(0);
    // The map may show the thumbnail as preview
    await expect(thumbnail.getByRole('button', { name: /show on map|hide from map/i })).toHaveCount(1);

    const chart = await actionsOf(/^Chart$/);
    await expect(chart.getByRole('button', { name: 'Show image' })).toBeVisible();
    await expect(chart.getByRole('button', { name: /show on map|hide from map/i })).toHaveCount(0);
  });
  test('expands the only asset of an Item apart from its thumbnails', async ({ page, worker }) => {
    await configureBrowser(page, { catalogUrl: ROOT_URL });
    const catalog = new StaticCatalog({ url: ROOT_URL });
    const item = catalog.addItem({ url: ITEM_URL });
    item.data.assets = {
      thumbnail: { href: 'https://stac.example/thumbnail.png', type: 'image/png', title: 'Thumbnail', roles: ['thumbnail'] },
      data: { href: 'https://stac.example/data.tif', type: 'image/tiff; application=geotiff', title: 'Data file', roles: ['data'] }
    };
    await catalog.createServer(worker);
    await page.goto('/item.json');
    await waitForBrowserReady(page);

    const header = title => page.locator('.asset .accordion-button').filter({ has: page.locator('.title', { hasText: title }) });
    await expect(header(/^Data file$/)).toHaveAttribute('aria-expanded', 'true');
    await expect(header(/^Thumbnail$/)).toHaveAttribute('aria-expanded', 'false');
  });
  test('opens thumbnails in the image viewer', async ({ page, worker }) => {
    const href = 'https://stac.example/thumbnail.png';
    await configureBrowser(page, { catalogUrl: ROOT_URL });
    const catalog = new StaticCatalog({ url: ROOT_URL });
    const item = catalog.addItem({ url: ITEM_URL });
    item.data.assets.thumbnail = { href, type: 'image/png', title: 'Thumbnail', roles: ['thumbnail'] };
    await catalog.createServer(worker);
    await worker.use(serveFile(href, PNG, { headers: { 'Content-Type': 'image/png' } }).handler);
    await page.goto('/item.json');
    await waitForBrowserReady(page);

    await page.getByRole('tab', { name: 'Thumbnails' }).click();
    const fullscreen = { hasText: /⛶|fullscreen/i };
    await expect(page.locator('.previews button', fullscreen)).toHaveCount(0);
    await page.locator('.previews .thumbnail-button').first().click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByRole('img', { name: 'Thumbnail' })).toBeVisible({ timeout: 15000 });
    await expect(modal.getByRole('button', { name: 'Open in fullscreen mode' })).toBeVisible();
    // The actions of the file, without the viewer and map buttons
    const footer = modal.locator('.modal-footer');
    await expect(footer.locator(`a[href="${href}"]`)).toContainText('Open');
    await expect(footer.getByRole('button', { name: /copy/i })).toHaveText('Copy URL');
    await expect(footer.getByRole('button', { name: /show image|show on map|hide from map/i })).toHaveCount(0);
  });
  test('shows JSON files formatted', async ({ page, worker }) => {
    const href = 'https://stac.example/metadata.json';
    const json = '{"id":"x","values":[1,2],"nested":{"big":12345678901234567890}}';
    const modal = await openViewer(page, worker, { href, type: 'application/json' }, serveFile(href, new TextEncoder().encode(json)).handler);

    const code = modal.locator('.code-scroll');
    await expect(code).toContainText('"big": 12345678901234567890', { timeout: 15000 });
    expect(await code.innerText()).toContain('{\n  "id": "x",\n  "values": [\n    1,');
    await expect(modal.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  });

  test('shows an error if the file can\'t be loaded', async ({ page, worker }) => {
    const href = 'https://stac.example/missing.txt';
    const modal = await openViewer(page, worker, { href, type: 'text/plain' }, http.all(href, () => new HttpResponse('Not found', { status: 404 })));

    await expect(modal.getByRole('alert')).toContainText('does not exist', { timeout: 15000 });
    await expect(modal.locator(`a[href="${href}"]`)).toContainText('Open');
  });

  test('plain text has no separate open button', async ({ page, worker }) => {
    const href = 'https://stac.example/notes.txt';
    const modal = await openViewer(page, worker, { href, type: 'text/plain' }, serveFile(href, new TextEncoder().encode('Hello')).handler);

    await expect(modal.getByText('Hello')).toBeVisible({ timeout: 15000 });
    await expect(page.locator(`.asset .actions a[href="${href}"]`)).toHaveCount(0);
  });

  test('offers to copy the URL in the dialog', async ({ page, worker }) => {
    const href = 'https://stac.example/notes.txt';
    const modal = await openViewer(page, worker, { href, type: 'text/plain' }, serveFile(href, new TextEncoder().encode('Hello')).handler);

    const copy = modal.locator('.modal-footer').getByRole('button', { name: /copy/i });
    await expect(copy).toBeVisible();
    await expect(copy).toHaveText('Copy URL');
  });

  test('links that need headers are downloaded with the headers from the dialog', async ({ page, worker }) => {
    const href = 'https://stac.example/notes.txt';
    // Browsers add some headers before the mock server sees them, so the headers are recorded where STAC Browser passes them to fetch
    await page.addInitScript((href) => {
      window.requestHeaders = [];
      const fetch = window.fetch;
      window.fetch = (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url === href) {
          const headers = new Headers(input instanceof Request ? input.headers : undefined);
          new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
          window.requestHeaders.push(headers.get('x-key'));
        }
        return fetch(input, init);
      };
    }, href);
    await configureBrowser(page, { catalogUrl: ROOT_URL });
    const catalog = new StaticCatalog({ url: ROOT_URL });
    const item = catalog.addItem({ url: ITEM_URL });
    item.data.links.push({ rel: 'describedby', href, type: 'text/plain', title: 'Notes', headers: { 'X-Key': 'a' } });
    await catalog.createServer(worker);
    await worker.use(serveFile(href, new TextEncoder().encode('Hello')).handler);
    await page.goto('/item.json');
    await waitForBrowserReady(page);
    await page.getByRole('link', { name: 'Notes' }).hover();
    await page.locator('.link-actions').getByRole('button', { name: 'Show content' }).click();
    const modal = page.getByRole('dialog');

    await expect(modal.getByText('Hello')).toBeVisible({ timeout: 15000 });
    const footer = modal.locator('.modal-footer');
    await expect(footer.locator(`a[href="${href}"]`)).toHaveCount(0);
    await footer.getByRole('button', { name: 'Download' }).click();
    await expect.poll(() => page.evaluate(() => window.requestHeaders), { timeout: 15000 }).toEqual(['a', 'a']);
  });

  test('plain text that needs headers keeps the download button', async ({ page, worker }) => {
    const href = 'https://stac.example/notes.txt';
    const modal = await openViewer(page, worker, { href, type: 'text/plain', headers: { 'X-Key': 'a' } }, serveFile(href, new TextEncoder().encode('Hello')).handler);

    await expect(modal.getByText('Hello')).toBeVisible({ timeout: 15000 });
    await modal.getByRole('button', { name: 'Close' }).last().click();
    await expect(page.locator('.asset .actions').getByRole('button', { name: 'Download' })).toBeVisible();
  });
});
