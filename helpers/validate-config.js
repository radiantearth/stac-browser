#!/usr/bin/env node
// Checks a STAC Browser config for the faults that stop a deploy or surprise a reader, without building the site:
// an option the schema does not know (a typo), a value of the wrong type, a `catalogUrl` that is neither a URL nor
// a file, a locale with no translation folder, and the `catalogUrl` / `allowExternalAccess` pair that `config.js`
// itself says must hold. A `null` counts as unset, which is how `config.js` ships most options.
//
// The other `*.config.js` files are not imported here: they import app sources through Vite's resolver (extensionless
// imports, a `.py` template, a CommonJS package's named export), so a failure here would say nothing about them.
// `npm run build` is what loads those.
//
//   npm run validate-config                 checks ./config.js
//   node helpers/validate-config.js other/config.js
//
// Exits with 1 when it finds something, so it can run in CI.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCHEMA = JSON.parse(readFileSync(join(ROOT, 'config.schema.json'), 'utf8'));
const LOCALES_DIR = join(ROOT, 'src', 'locales');

const target = process.argv[2] ? resolve(process.cwd(), process.argv[2]) : join(ROOT, 'config.js');
const problems = [];

const fail = (message) => problems.push(message);

/** JSON Schema's `type` names, as the value's own type, so a message can name what it found. */
function typeOf(value) {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return typeof value;
}

function isType(value, type) {
  const actual = typeOf(value);
  if (type === 'number') {
    return actual === 'number';
  }
  if (type === 'integer') {
    return actual === 'number' && Number.isInteger(value);
  }
  if (type === 'object') {
    return actual === 'object';
  }
  return actual === type;
}

/** A config value is a URL when it parses as an absolute one, and a local catalog when the file is there. */
function isUrlOrFile(value, from) {
  try {
    new URL(value);
    return true;
  } catch {
    return existsSync(resolve(from, value));
  }
}

let config;
try {
  config = (await import(pathToFileURL(target).href)).default;
} catch (error) {
  fail(`${target} does not load: ${error.message}`);
}

if (config !== undefined && (typeOf(config) !== 'object' || config === null)) {
  fail(`${target} must export an object, it exports ${typeOf(config)}`);
} else if (config) {
  for (const [key, value] of Object.entries(config)) {
    const rule = SCHEMA.properties[key];
    if (!rule) {
      fail(`\`${key}\` is not a config option: check the spelling against config.schema.json`);
      continue;
    }
    let types = [];
    if (Array.isArray(rule.type)) {
      types = rule.type;
    } else if (rule.type) {
      types = [rule.type];
    }
    if (value !== null && types.length > 0 && !types.some((type) => isType(value, type))) {
      fail(`\`${key}\` should be ${types.join(' or ')}, it is ${typeOf(value)}`);
      continue;
    }
    if (rule.format === 'uri' && typeof value === 'string' && !isUrlOrFile(value, dirname(target))) {
      fail(`\`${key}\` is neither a URL nor a file that exists: ${value}`);
    }
  }

  const hasCatalog = typeof config.catalogUrl === 'string' && config.catalogUrl.length > 0;
  if (!hasCatalog && config.allowExternalAccess !== true) {
    fail('`catalogUrl` is not set, so `allowExternalAccess` must be true (see config.js)');
  }

  if (Array.isArray(config.supportedLocales)) {
    for (const name of ['locale', 'fallbackLocale']) {
      const value = config[name];
      if (typeof value === 'string' && !config.supportedLocales.includes(value)) {
        fail(`\`${name}\` is "${value}", which is not in \`supportedLocales\``);
      }
    }
    for (const locale of config.supportedLocales) {
      if (typeof locale === 'string' && !existsSync(join(LOCALES_DIR, locale))) {
        fail(`\`supportedLocales\` lists "${locale}", but src/locales/${locale} does not exist`);
      }
    }
  }
}

if (problems.length > 0) {
  const count = `${problems.length} problem${problems.length === 1 ? '' : 's'}`;
  console.error(`✖ ${target}: ${count}`);
  for (const problem of problems) {
    console.error(`  - ${problem}`);
  }
  process.exit(1);
}

console.log(`✓ ${target} looks valid (${Object.keys(config).length} options, config.schema.json)`);
