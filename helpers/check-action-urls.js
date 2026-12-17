// Reads the source instead of importing the actions, which depend on Vite and the browser.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const ACTIONS_DIR = path.join(import.meta.dirname, '..', 'src', 'actions');
const ACCEPT = [403, 429]; // Some websites block automated requests
const RETRIES = 2;
const TIMEOUT = 20000;

function findActionFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.js') && entry.parentPath !== dir)
    .map(entry => path.join(entry.parentPath, entry.name));
}

async function check(url, retries = RETRIES) {
  let error;
  try {
    const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT) });
    await response.body?.cancel();
    if (response.ok || ACCEPT.includes(response.status)) {
      return { ok: true, status: response.status };
    }
    error = `HTTP ${response.status}`;
  } catch (e) {
    error = e.cause?.message || e.message;
  }
  if (retries > 0) {
    return check(url, retries - 1);
  }
  return { ok: false, status: error };
}

const urls = new Map();
const problems = [];
for (const file of findActionFiles(ACTIONS_DIR)) {
  const name = path.relative(ACTIONS_DIR, file).replaceAll('\\', '/');
  const source = fs.readFileSync(file, 'utf8');
  const match = source.match(/^\s*static url = (["'])(.+?)\1;/m);
  if (match) {
    urls.set(match[2], (urls.get(match[2]) || []).concat(name));
  }
  else if (/URI\(\s*["'`]https?:/.test(source)) {
    problems.push(`${name}: opens an external URL but has no \`static url\``);
  }
}

const results = await Promise.all([...urls].map(async ([url, files]) => ({ url, files, ...await check(url) })));
for (const { url, files, ok, status } of results) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${status} ${url} (${files.join(', ')})`);
  if (!ok) {
    problems.push(`${url} (${files.join(', ')}): ${status}`);
  }
}

if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`\nAll ${urls.size} action URLs work.`);
