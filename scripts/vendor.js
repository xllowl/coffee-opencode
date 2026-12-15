import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const fa = 'node_modules/@fortawesome/fontawesome-free/';
copyFileSync(fa + 'LICENSE.txt', 'vendor/fontawesome-license.txt');
copyFileSync(fa + 'webfonts/fa-solid-900.woff2', 'vendor/solid.woff2');
const css = ['fontawesome', 'solid'].map(name => readFileSync(fa + 'css/' + name + '.min.css', 'utf8')).join('\n');
writeFileSync('vendor/icons.css', css.replace(/src:url\(\.\.\/webfonts\/fa-solid[^}]+/, 'src:url(solid.woff2) format("woff2")'));
copyFileSync('node_modules/qrcode-generator/qrcode.js', 'vendor/qrcode.js');
copyFileSync('node_modules/chart.js/dist/chart.umd.js', 'vendor/chart.js');
