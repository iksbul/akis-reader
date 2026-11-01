import { packager } from '@electron/packager';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const root = process.cwd();
const config = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const [platform = process.platform, arch = process.arch] = process.argv.slice(2);
const electronZipDir = process.env.AKIS_ELECTRON_ZIP_DIR;
const stage = await fs.mkdtemp(path.join(os.tmpdir(), 'akis-package-'));
try {
  for (const folder of ['dist', 'electron']) await fs.cp(path.join(root, folder), path.join(stage, folder), { recursive: true });
  await fs.writeFile(path.join(stage, 'package.json'), JSON.stringify({ name: config.name, productName: 'Akis', version: config.version, main: config.main, author: config.author, description: config.description, license: config.license }));
  const paths = await packager({ dir: stage, name: 'Akis', platform, arch, icon: path.join(root, 'public', platform === 'darwin' ? 'app.icns' : 'app.ico'), electronVersion: config.devDependencies.electron.replace(/^[^0-9]+/, ''), out: path.join(root, 'dist-app'), overwrite: true, asar: true, prune: false, appBundleId: 'com.akis.reader', appCategoryType: 'public.app-category.productivity', darwinDarkModeSupport: true, windowsSign: false, osxSign: false, ...(electronZipDir ? { electronZipDir } : {}) });
  console.log(paths.join('\n'));
} finally { await fs.rm(stage, { recursive: true, force: true }); }
