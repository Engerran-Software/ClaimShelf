import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const buildDir = path.join(root, 'build');
await mkdir(buildDir, { recursive: true });

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1b2130"/>
      <stop offset="0.55" stop-color="#111520"/>
      <stop offset="1" stop-color="#090c12"/>
    </linearGradient>
    <linearGradient id="amber" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffd277"/>
      <stop offset="1" stop-color="#f3a53a"/>
    </linearGradient>
    <linearGradient id="coral" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ff9a83"/>
      <stop offset="1" stop-color="#f06a5b"/>
    </linearGradient>
    <linearGradient id="teal" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#64d9c3"/>
      <stop offset="1" stop-color="#2ba596"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#f6b84a" stop-opacity="0.32"/>
      <stop offset="1" stop-color="#f6b84a" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)"/>
  <rect x="2" y="2" width="508" height="508" rx="111" fill="none" stroke="#ffffff" stroke-opacity="0.08" stroke-width="4"/>
  <circle cx="382" cy="112" r="190" fill="url(#glow)"/>
  <g transform="rotate(-5 256 256)">
    <rect x="118" y="292" width="276" height="70" rx="24" fill="url(#teal)"/>
    <rect x="134" y="220" width="256" height="76" rx="24" fill="url(#coral)"/>
    <rect x="104" y="136" width="304" height="88" rx="28" fill="url(#amber)"/>
    <circle cx="152" cy="180" r="11" fill="#2a1c08" fill-opacity="0.72"/>
    <rect x="180" y="165" width="146" height="15" rx="7.5" fill="#2a1c08" fill-opacity="0.78"/>
    <rect x="180" y="192" width="92" height="11" rx="5.5" fill="#2a1c08" fill-opacity="0.45"/>
  </g>
  <rect x="88" y="400" width="336" height="24" rx="12" fill="#f8f3e9"/>
  <circle cx="408" cy="86" r="12" fill="#f8f3e9" fill-opacity="0.9"/>
  <circle cx="438" cy="126" r="6" fill="#f6b84a" fill-opacity="0.9"/>
</svg>`;

const full = sharp(Buffer.from(svg));
await writeFile(path.join(buildDir, 'icon.svg'), svg);
await full.clone().resize(512, 512).png().toFile(path.join(buildDir, 'icon-512.png'));
await full.clone().resize(256, 256).png().toFile(path.join(buildDir, 'icon.png'));

// Windows .ico with PNG-compressed images. Every entry points at a complete PNG.
const sizes = [16, 32, 48, 64, 128, 256];
const images = await Promise.all(sizes.map(async (size) => ({
  size,
  data: await full.clone().resize(size, size).png().toBuffer(),
})));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
const entries = Buffer.alloc(16 * images.length);
let offset = header.length + entries.length;
images.forEach((image, index) => {
  const base = index * 16;
  entries.writeUInt8(image.size >= 256 ? 0 : image.size, base);
  entries.writeUInt8(image.size >= 256 ? 0 : image.size, base + 1);
  entries.writeUInt8(0, base + 2);
  entries.writeUInt8(0, base + 3);
  entries.writeUInt16LE(1, base + 4);
  entries.writeUInt16LE(32, base + 6);
  entries.writeUInt32LE(image.data.length, base + 8);
  entries.writeUInt32LE(offset, base + 12);
  offset += image.data.length;
});
await writeFile(path.join(buildDir, 'icon.ico'), Buffer.concat([header, entries, ...images.map((image) => image.data)]));
console.log('Created build/icon.png, build/icon.ico and build/icon.svg.');
