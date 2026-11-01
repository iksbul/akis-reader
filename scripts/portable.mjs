import { build, Platform, Arch } from 'electron-builder';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import config from '../electron-builder.portable.cjs';

// NSIS requires a valid UTF-8 locale; macOS does not provide C.UTF-8.
const locale = process.env.LC_ALL || process.env.LC_CTYPE || process.env.LANG || '';
if (process.platform === 'darwin' || (process.platform !== 'win32' && !/utf-?8/i.test(locale))) {
  process.env.LC_ALL = process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8';
}

const root = fileURLToPath(new URL('..', import.meta.url));
const prepackaged = path.resolve(process.argv[2] || path.join(root, 'dist-app', 'Akis-win32-x64'));
const output = path.resolve(process.argv[3] || path.join(root, 'dist-app', 'portable'));
await fs.access(path.join(prepackaged, 'Akis.exe'));
await fs.access(path.join(prepackaged, 'resources', 'app.asar'));

let nsisUtil;
let originalTemplates;
let temporaryTemplates;
try {
  if (process.platform === 'darwin') {
    const require = createRequire(import.meta.url);
    const builderRequire = createRequire(require.resolve('electron-builder'));
    nsisUtil = builderRequire('app-builder-lib/out/targets/nsis/nsisUtil.js');
    originalTemplates = nsisUtil.nsisTemplatesDir;
    // NSIS on macOS can hang on long include paths from pnpm's dependency folders.
    // Its exported template directory controls both generated includes and compiler cwd.
    if (path.join(originalTemplates, 'include', 'extractAppPackage.nsh').length > 240) {
      temporaryTemplates = await fs.mkdtemp(path.join(os.tmpdir(), 'akis-nsis-'));
      await fs.cp(originalTemplates, temporaryTemplates, { recursive: true });
      nsisUtil.nsisTemplatesDir = temporaryTemplates;
    }
  }

  const artifacts = await build({
    projectDir: root,
    prepackaged,
    targets: Platform.WINDOWS.createTarget(['portable'], Arch.x64),
    publish: 'never',
    config: { ...config, directories: { output } },
  });
  console.log(artifacts.join('\n'));
} finally {
  if (nsisUtil) nsisUtil.nsisTemplatesDir = originalTemplates;
  if (temporaryTemplates) await fs.rm(temporaryTemplates, { recursive: true, force: true });
}
