// Copia el panel del PC a la web de la nube: quita el manifiesto de Claude y añade lo necesario para instalarla en el iPhone.
//   node nube/prepara_web.js <ruta del index.html del panel>
const fs = require('fs'), path = require('path');
let t = fs.readFileSync(process.argv[2], 'utf8').replace(/<script type="application\/json" id="claude-artifacts-manifest">.*?<\/script>/s, '');
const cab = '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<link rel="manifest" href="manifest.webmanifest">\n<link rel="apple-touch-icon" href="icono.png">\n<link rel="icon" href="icono.png">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="WhatTheChat">\n<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">\n<meta name="robots" content="noindex">\n';
if (!/<title>[^<]*<\/title>/.test(t)) throw new Error('sin <title>');
t = '<!doctype html>\n<html lang="es"><meta charset="utf-8">\n' + t.replace(/(<title>[^<]*<\/title>)/, '$1\n' + cab);
fs.writeFileSync(path.join(__dirname, '..', 'web', 'index.html'), t);
console.log('web/index.html listo (' + Math.round(t.length / 1024) + ' KB)');
