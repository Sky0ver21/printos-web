import {build} from 'esbuild';
import fs from 'fs';
fs.mkdirSync('docs', {recursive: true});
await build({entryPoints: ['src/main.js'], bundle: true, format: 'iife', outfile: 'docs/app.js', minify: true, target: 'es2020', legalComments: 'none', logLevel: 'warning'});
fs.copyFileSync('src/index.html', 'docs/app.html');   // o sistema
fs.copyFileSync('src/lp.html', 'docs/index.html');    // a pagina de apresentacao
// aparência e modo leve: a fonte é a pasta do Cinema; aqui só entra a cópia
const AP = process.env.CINEMA_WEB || 'C:/PrintOS-Cinema-dev/web'; for (const f of ['aparencia.js', 'visuais.css']) { if (fs.existsSync(AP + '/' + f)) fs.copyFileSync(AP + '/' + f, 'src/' + f); fs.copyFileSync('src/' + f, 'docs/' + f); }
for (const f of ['Archivo', 'Manrope', 'Barlow-500', 'Barlow-700']) if (fs.existsSync(`${AP}/fonts/${f}.woff2`)) fs.copyFileSync(`${AP}/fonts/${f}.woff2`, `docs/fonts/${f}.woff2`);
for (const f of ['embreve.js', 'sw.js', 'manifest.webmanifest']) fs.copyFileSync('src/' + f, 'docs/' + f);
console.log('build ok', (fs.statSync('docs/app.js').size / 1e6).toFixed(2) + ' MB');

