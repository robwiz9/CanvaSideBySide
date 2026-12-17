import { zipSync } from 'fflate';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function collect(dir, prefix = '', out = {}) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) await collect(abs, rel, out);
    else out[rel] = new Uint8Array(await fs.readFile(abs));
  }
  return out;
}

async function zipTarget(target) {
  const dir = path.join(root, 'dist', target);
  const manifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8'));
  const files = await collect(dir);
  const zipped = zipSync(files, { level: 9 });
  const outDir = path.join(root, 'artifacts');
  await fs.mkdir(outDir, { recursive: true });
  const outFile = path.join(outDir, `canva-side-by-side-${target}-${manifest.version}.zip`);
  await fs.writeFile(outFile, zipped);
  console.log(`${path.relative(root, outFile)} (${(zipped.length / 1024).toFixed(1)} kB)`);
}

for (const target of ['chrome', 'firefox']) {
  await zipTarget(target);
}
