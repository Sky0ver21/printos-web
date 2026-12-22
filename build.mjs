import {build} from 'esbuild';
import fs from 'fs';
fs.mkdirSync('docs', {recursive: true});
await build({entryPoints: ['src/main.js'], bundle: true, format: 'iife', outfile: 'docs/app.js', minify: true, target: 'es2020', legalComments: 'none', logLevel: 'warning'});
fs.copyFileSync('src/index.html', 'docs/app.html');   // o sistema
fs.copyFileSync('src/lp.html', 'docs/index.html');    // a pagina de apresentacao
for (const f of ['sw.js', 'manifest.webmanifest']) fs.copyFileSync('src/' + f, 'docs/' + f);
console.log('build ok', (fs.statSync('docs/app.js').size / 1e6).toFixed(2) + ' MB');

