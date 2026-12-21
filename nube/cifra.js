// Cifrado de los datos del panel (AES-256-GCM, clave derivada de la contraseña con PBKDF2). El mismo formato lo descifra la web.
const crypto = require('crypto'), zlib = require('zlib');
const ITER = 200000;
const clave = (pass, sal) => crypto.pbkdf2Sync(pass, sal, ITER, 32, 'sha256');
exports.limpia = (p) => String(p || '').trim().replace(/^["'«]+|["'»]+$/g, '').trim();
exports.cifra = (obj, pass) => {
  const sal = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', clave(pass, sal), iv);
  const datos = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(obj)))), c.final(), c.getAuthTag()]);
  return JSON.stringify({v: 1, iter: ITER, sal: sal.toString('base64'), iv: iv.toString('base64'), datos: datos.toString('base64')});
};
exports.descifra = (txt, pass) => {
  const o = JSON.parse(txt), b = Buffer.from(o.datos, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', crypto.pbkdf2Sync(pass, Buffer.from(o.sal, 'base64'), o.iter, 32, 'sha256'), Buffer.from(o.iv, 'base64'));
  d.setAuthTag(b.subarray(b.length - 16));
  return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(0, b.length - 16)), d.final()])).toString());
};
/* Archivos que forman los datos del panel (rutas relativas a la carpeta Estadisticas). */
exports.ARCHIVOS = ['historial.csv', 'panel/contenido.json', 'panel/diario.csv', 'panel/horas.csv', 'panel/piezas_horas.csv', 'panel/estado.json', 'panel/audiencia.csv',
  'panel/comentarios.json', 'panel/conclusiones.json', 'panel/notificaciones.json', 'panel/objetivos.json', 'panel/programadas.json',
  'panel/lecturas/vigila.json', 'panel/lecturas/tabla_publica.ultima.txt',
  'panel/ingresos.json', 'panel/lecturas/ingresos_videos.json'];
