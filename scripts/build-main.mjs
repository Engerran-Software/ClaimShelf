import { build } from 'esbuild';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outdir = path.join(root, 'dist-electron');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron', 'electron-updater'],
  sourcemap: false,
  logLevel: 'warning',
};

await Promise.all([
  build({ ...common, entryPoints: [path.join(root, 'src/main/main.ts')], outfile: path.join(outdir, 'main.cjs') }),
  build({ ...common, entryPoints: [path.join(root, 'src/preloads/main.ts')], outfile: path.join(outdir, 'preload.cjs') }),
  build({ ...common, entryPoints: [path.join(root, 'src/preloads/store.ts')], outfile: path.join(outdir, 'store-preload.cjs') }),
  build({ ...common, entryPoints: [path.join(root, 'src/preloads/epic-claim.ts')], outfile: path.join(outdir, 'epic-claim-preload.cjs') }),
]);

const icon = path.join(root, 'build', 'icon.png');
if (existsSync(icon)) {
  await copyFile(icon, path.join(outdir, 'icon.png'));
}
console.log('Built main process and preloads into dist-electron/.');
