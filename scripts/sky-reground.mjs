// Moves the committed sky images onto a new night-900 without their sources (5n, Dec 16: the night
// mood turned from navy to plum). Run by hand after night-900 changes in the Night block of
// app/tokens.css: node scripts/sky-reground.mjs. Never in the build.
//
// scripts/ink-sky.mjs screens each photo over night-900: out = 255 - (255 - ground) * (1 - t). That is
// linear in the ground, so a pixel moves to a new ground channel by channel, with no source:
// new = 255 - (255 - newGround) * (255 - out) / (255 - oldGround), clamped to 0 to 255 (the old
// encoding left a few pixels darker than their ground). Each WebP is decoded, moved, and written again
// at ink-sky's quality, content-hashed, and public/sky-images/credits.json records the new ground and
// files. A later full run of ink-sky.mjs from the sources gives the same result.

import { createHash } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const QUALITY = 80;
const tokens = await readFile(path.join(root, 'app', 'tokens.css'), 'utf8');
const nightBlock = tokens.slice(tokens.indexOf('[data-theme="night"]'));
const NEW = /--night-900:\s*(#[0-9a-f]{6})/i.exec(nightBlock)[1].toLowerCase();
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const creditsFile = path.join(root, 'public', 'sky-images', 'credits.json');
const credits = JSON.parse(await readFile(creditsFile, 'utf8'));
let moved = 0;
for (const [id, image] of Object.entries(credits.images)) {
  if (image.ground.toLowerCase() === NEW) continue;
  const from = rgb(image.ground);
  const to = rgb(NEW);
  const table = from.map((f, c) => Array.from({ length: 256 }, (_, v) => Math.min(255, Math.max(0, Math.round(255 - ((255 - to[c]) * (255 - v)) / (255 - f))))));
  for (const [width, file] of Object.entries(image.files)) {
    const src = path.join(root, 'public', file.src);
    const { data, info } = await sharp(await readFile(src)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i++) data[i] = table[i % 3][data[i]];
    const webp = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
      .webp({ quality: QUALITY, effort: 6 })
      .toBuffer();
    const dir = path.dirname(file.src);
    const name = `${path.basename(file.src).replace(/\.[0-9a-f]{8}\.webp$/, '')}.${createHash('sha256').update(webp).digest('hex').slice(0, 8)}.webp`;
    await rm(src);
    await writeFile(path.join(root, 'public', dir, name), webp);
    image.files[width] = { ...file, src: `${dir}/${name}`, bytes: webp.length };
  }
  image.ground = NEW;
  moved++;
  console.log(`${id}: ${from} to ${to}`);
}
await writeFile(creditsFile, `${JSON.stringify(credits, null, 2)}\n`);
console.log(`${moved} images moved to ${NEW}`);
