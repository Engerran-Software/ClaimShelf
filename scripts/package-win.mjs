import { existsSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const unpacked = path.join(root, 'release', 'win-unpacked');
const exe = path.join(unpacked, 'ClaimShelf.exe');

if (!existsSync(exe)) {
  console.error('release/win-unpacked/ClaimShelf.exe was not found.');
  console.error('Run "npm run dist:win" first, then run this script again.');
  process.exit(1);
}

const zipPath = path.join(root, 'release', `ClaimShelf-${pkg.version}-win-x64.zip`);
await fs.rm(zipPath, { force: true });

const zipScript = `
import os, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    for base, dirs, files in os.walk(src):
        dirs.sort()
        files.sort()
        for name in files:
            full = os.path.join(base, name)
            rel = os.path.relpath(full, src)
            archive.write(full, os.path.join('ClaimShelf', rel))
print('zipped', dst)
`;

let status = 1;
for (const command of ['python3', 'python']) {
  const result = spawnSync(command, ['-c', zipScript, unpacked, zipPath], { stdio: 'inherit' });
  if (result.error == null) {
    status = result.status ?? 1;
    break;
  }
}
if (status !== 0) {
  console.error('Could not create the zip file. Python 3 is required.');
  process.exit(1);
}

const stat = await fs.stat(zipPath);
console.log(`Created ${path.relative(root, zipPath)} (${(stat.size / 1024 / 1024).toFixed(1)} MB).`);
