import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targets = ['chrome', 'firefox'];

async function copyDir(from, to) {
  await fs.mkdir(to, { recursive: true });
  for (const entry of await fs.readdir(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) await copyDir(src, dest);
    else await fs.copyFile(src, dest);
  }
}

for (const target of targets) {
  const outdir = path.join(root, 'dist', target);
  await fs.rm(outdir, { recursive: true, force: true });
  await fs.mkdir(outdir, { recursive: true });

  await build({
    entryPoints: [path.join(root, 'src/content/index.ts')],
    bundle: true,
    format: 'iife',
    target: ['chrome120', 'firefox121'],
    outfile: path.join(outdir, 'content.js'),
    sourcemap: false,
    minify: false,
    legalComments: 'none',
    logLevel: 'info',
  });

  await fs.copyFile(
    path.join(root, 'src/content/content.css'),
    path.join(outdir, 'content.css'),
  );
  await fs.copyFile(
    path.join(root, 'src/manifests', `${target}.json`),
    path.join(outdir, 'manifest.json'),
  );
  await copyDir(path.join(root, 'assets/icons'), path.join(outdir, 'icons'));
}

console.log('Built dist/chrome and dist/firefox');
