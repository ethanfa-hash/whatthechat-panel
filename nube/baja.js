// Trae los últimos datos publicados (datos.enc) y los deja en las carpetas de trabajo.
//   node nube/baja.js <url de datos.enc> <carpeta destino>   (la contraseña va en la variable PANEL_CLAVE)
// Si la web aún no existe, usa nube/semilla.enc (la primera copia, sacada del PC).
const fs = require('fs'), path = require('path'), {descifra, limpia} = require('./cifra');
(async () => {
  const [url, destino] = process.argv.slice(2), pass = limpia(process.env.PANEL_CLAVE);
  if (!pass) throw new Error('Falta PANEL_CLAVE');
  let txt = null;
  try { const r = await fetch(url + '?t=' + Date.now(), {cache: 'no-store'}); if (r.ok) txt = await r.text(); } catch (e) {}
  const origen = txt ? 'web' : 'semilla';
  if (!txt) txt = fs.readFileSync(path.join(__dirname, '..', 'semilla.enc'), 'utf8');
  let datos; try { datos = descifra(txt, pass); } catch (e) { throw new Error('no se pueden descifrar los datos de la ' + origen + ': el secreto PANEL_CLAVE no coincide con la contraseña de nube.local.json'); }
  for (const [f, contenido] of Object.entries(datos.archivos)) { const p = path.join(destino, f); fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p, contenido, 'utf8'); }
  console.log('Datos traídos de la ' + origen + ' (' + Object.keys(datos.archivos).length + ' archivos, leídos ' + datos.cuando + ').');
})().catch((e) => { console.error('BAJA ERROR: ' + e.message); process.exit(1); });
