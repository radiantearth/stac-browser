import { test, expect } from './fixtures.js';
import { waitForBrowserReady } from './helpers.js';
import StaticCatalog from '../fixtures/instances/static.js';

const anchors = ['providers', 'metadata', 'additional-resources'];

async function createCollection(worker) {
  const catalog = new StaticCatalog({
    url: 'https://stac.example/catalog.json'
  });
  const collection = catalog.addCollection({
    url: 'https://stac.example/collection.json'
  });

  collection.setMetadata({
    title: 'Anchor Test Collection',
    platform: 'test-satellite'
  });
  collection.addProviders([
    { name: 'Test Provider', roles: ['producer'] }
  ]);
  collection.addLink({
    rel: 'related',
    href: 'https://example.com/documentation',
    type: 'text/html',
    title: 'Collection documentation'
  });

  await catalog.createServer(worker);
  return collection;
}

async function expectHeadingBelowHeader(page, anchor) {
  const heading = page.locator(`h2[id="${anchor}"]`);
  await expect(heading).toBeVisible();

  const readPosition = () => heading.evaluate(element => {
    const header = document.querySelector('#stac-browser > header');
    const rect = element.getBoundingClientRect();

    return {
      headingTop: rect.top,
      headingBottom: rect.bottom,
      headerBottom: header?.getBoundingClientRect().bottom ?? 0,
      headerHeight: header?.getBoundingClientRect().height ?? 0,
      viewportHeight: window.innerHeight,
      scrollY: window.scrollY
    };
  });

  try {
    await expect.poll(async () => {
      const position = await readPosition();
      return (
        position.headingTop >= position.headerBottom &&
        position.headingBottom <= position.viewportHeight
      );
    }).toBe(true);
  }
  catch (error) {
    console.log('Failed anchor position:', anchor, await readPosition());
    throw error;
  }
}

test.describe('Collection section anchors', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });

    // Allow even the last section to align below the header.
    // This is test-only space, not a change to the application layout.
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = '#stac-browser { padding-bottom: 100vh; }';
        document.head.appendChild(style);
      });
    });
  });

  for (const anchor of anchors) {
    test(`${anchor}: clicking preserves the collection and adds a fragment`, async ({
      page, worker
    }) => {
      const collection = await createCollection(worker);
      await page.goto(collection.getBrowserPath());
      await waitForBrowserReady(page);

      const initialUrl = new URL(page.url());
      const heading = page.locator(`h2[id="${anchor}"]`);
      await heading.getByRole('link').click();

      await expect(page).toHaveURL(url =>
        url.pathname === initialUrl.pathname &&
        url.search === initialUrl.search &&
        url.hash === `#${anchor}`
      );
      await expectHeadingBelowHeader(page, anchor);
    });

    test(`${anchor}: direct navigation and reload reach the section`, async ({
      page, worker
    }) => {
      const collection = await createCollection(worker);
      await page.goto(`${collection.getBrowserPath()}#${anchor}`);
      await waitForBrowserReady(page);

      // Check after the asynchronous map has mounted as well.
      await expect(page.locator('.collection-map-pane .map')).toBeVisible();
      await expectHeadingBelowHeader(page, anchor);

      await page.reload();
      await waitForBrowserReady(page);
      await expect(page.locator('.collection-map-pane .map')).toBeVisible();
      await expectHeadingBelowHeader(page, anchor);
      await expect(page).toHaveURL(url => url.hash === `#${anchor}`);
    });
    test(`${anchor}: keyboard activation works repeatedly`, async ({
    page, worker
  }) => {
    const collection = await createCollection(worker);
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);

    const link = page.locator(`h2[id="${anchor}"]`).getByRole('link');

    await link.focus();
    await expect(link).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(url => url.hash === `#${anchor}`);
    await expectHeadingBelowHeader(page, anchor);

    // Keep focus on the link while moving away from its landing position.
    // Wait for PageDown's scrolling to finish before activating the link again.
    await page.evaluate(() => {
      window.anchorTestScrollFinished = new Promise(resolve => {
        window.addEventListener('scrollend', () => resolve(), { once: true });
      });
    });

    await page.keyboard.press('PageDown');

    await page.evaluate(async () => {
      await window.anchorTestScrollFinished;
      delete window.anchorTestScrollFinished;
    });

    await expect.poll(() => link.evaluate(element => {
      const header = document.querySelector('#stac-browser > header');
      return element.getBoundingClientRect().top <
        header.getBoundingClientRect().bottom;
    })).toBe(true);

    await page.keyboard.press('Enter');
    await expectHeadingBelowHeader(page, anchor);
  });

  test(`${anchor}: language changes preserve the fragment and stable ID`, async ({
    page, worker
  }) => {
    const collection = await createCollection(worker);
    await page.goto(`${collection.getBrowserPath()}#${anchor}`);
    await waitForBrowserReady(page);

    await page.evaluate(async () => {
      const app = document.querySelector('[data-v-app]').__vue_app__;
      await app.config.globalProperties.$store.dispatch(
        'switchLocale',
        { locale: 'de' }
      );
    });

    const translatedTitles = {
      providers: /Anbieter/,
      metadata: /Metadaten/,
      'additional-resources': /Zusätzliche Ressourcen/
    };

    const heading = page.locator(`h2[id="${anchor}"]`);
    await expect(heading).toHaveText(translatedTitles[anchor]);
    await expect(heading.getByRole('link')).toHaveAttribute(
      'href',
      new RegExp(`#${anchor}$`)
    );
    await expect(page).toHaveURL(url => url.hash === `#${anchor}`);
  });
  }
});