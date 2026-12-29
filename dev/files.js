// Makes files.json: a checksum for every file of the app, so phones can keep one complete, matching copy (see site/sw.js).
// Publishing runs `node dev/files.js` first. The dev server makes the list on the fly.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = fileURLToPath(new URL('../site/', import.meta.url));
const SKIP = ['sw.js', 'files.json']; // the browser looks after sw.js itself, and a list can't contain itself
const sha = (data) => createHash('sha256').update(data).digest('hex');

export async function fileList(dir = SITE, instead = {}) {
  const files = {};
  for (const e of (await readdir(dir, { recursive: true, withFileTypes: true })).filter((x) => x.isFile() && !x.name.startsWith('.'))) {
    const path = join(e.parentPath, e.name), name = path.slice(join(dir, '/').length).replaceAll('\\', '/');
    if (!SKIP.includes(name)) files[name] = sha(instead[name] ?? await readFile(path));
  }
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { version: sha(JSON.stringify(sorted)).slice(0, 16), files: sorted };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = await fileList();
  await writeFile(join(SITE, 'files.json'), JSON.stringify(list));
  console.log(`files.json: ${Object.keys(list.files).length} files, version ${list.version}`);
}
