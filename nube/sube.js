// Cifra los datos de la carpeta de trabajo en un solo archivo para la web.
//   node nube/sube.js <carpeta origen> <archivo de salida>   (contraseña en PANEL_CLAVE)
const fs = require('fs'), path = require('path'), {cifra, ARCHIVOS, limpia} = require('./cifra');
const [origen, salida] = process.argv.slice(2), pass = limpia(process.env.PANEL_CLAVE);
if (!pass) { console.error('Falta PANEL_CLAVE'); process.exit(1); }
const archivos = {};
for (const f of ARCHIVOS) { const p = path.join(origen, f); if (fs.existsSync(p)) archivos[f] = fs.readFileSync(p, 'utf8'); }
if (!archivos['panel/contenido.json']) { console.error('No hay datos que subir'); process.exit(1); }
fs.mkdirSync(path.dirname(salida), {recursive: true});
fs.writeFileSync(salida, cifra({cuando: new Date().toISOString(), archivos}, pass));
console.log('Cifrados ' + Object.keys(archivos).length + ' archivos (' + Math.round(fs.statSync(salida).size / 1024) + ' KB).');
