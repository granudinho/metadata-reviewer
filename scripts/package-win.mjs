// Builds a portable Windows folder: release/Metadata Reviewer-win32-x64/Metadata Reviewer.exe
import { packager } from '@electron/packager';
const paths = await packager({
  dir: '.', name: 'Metadata Reviewer', platform: 'win32', arch: 'x64', out: 'release', overwrite: true,
  asar: { unpackDir: '{node_modules/exiftool-vendored.exe,node_modules/exiftool-vendored.exe/**}' },
  extraResource: ['demo'],
  ignore: [/^\/(src|scripts|release|release-store|demo|docs|build)(\/|$)/, /^\/index\.html$/, /^\/vite\.config\.mjs$/, /^\/node_modules\/exiftool-vendored\.pl(\/|$)/, /^\/README\.md$/],
  appCopyright: 'MIT License',
  // Setting the .exe icon needs Windows tools, so it is applied only when building on Windows (CI).
  ...(process.platform === 'win32' ? { icon: 'build/icon.ico' } : {}),
});
console.log(paths);
