// Comprueba los envíos de datos al iPhone. Sin tokens propios: lo usan la tarea «datos al visor del iPhone» y vigila.js.
//   node comprueba_envio.js antes                      -> si los datos del PC tienen más de 70 min, los vuelve a leer antes de enviar
//   node comprueba_envio.js despues archivo=sha256 ...  -> compara lo publicado con los archivos del PC y mira que todo esté al día
//   node comprueba_envio.js vigila                     -> avisa si un envío previsto no ha llegado (tarea en pausa, app cerrada…)
// Si algo falla, avisa en el ordenador y en el iPhone (aviso.ps1), como mucho una vez al día por el mismo fallo.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), {execFileSync} = require('child_process');
const AQUI = __dirname, F = path.join(AQUI, 'lecturas', 'envio_iphone.json'), ahora = new Date();
const ARCHIVOS = ['horas.csv', 'piezas_horas.csv', 'contenido.json', 'diario.csv', 'estado.json', 'notificaciones.json', 'comentarios.json', 'conclusiones.json', 'audiencia.csv', 'historial.csv'];
const HORAS = [8, 11, 14, 17, 20, 23]; /* a las y cuarto: las mismas de la tarea */
const lee = (f) => fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '');
const ruta = (n) => path.join(AQUI, n === 'historial.csv' ? '..' : '', n);
const marca = () => { try { return JSON.parse(lee(F)); } catch (e) { return {}; } };
const guarda = (m) => { fs.mkdirSync(path.dirname(F), {recursive: true}); fs.writeFileSync(F, JSON.stringify(m, null, 1), 'utf8'); };
const hoy = ahora.getFullYear() + '-' + String(ahora.getMonth() + 1).padStart(2, '0') + '-' + String(ahora.getDate()).padStart(2, '0');
const avisa = (m, clave, txt) => { m.avisado = m.avisado || {}; if (m.avisado[clave] === hoy) return; m.avisado[clave] = hoy;
  if (process.env.SIN_AVISO) { console.log('(aviso de prueba) ' + txt); return; }
  try { execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(AQUI, 'aviso.ps1'), '-Texto', txt]); } catch (e) {} };
const horasDe = (t) => { const x = (ahora - new Date(t)) / 36e5; return Number.isFinite(x) ? x : 1e6; };

/* ¿Están al día todas las fuentes? Devuelve la lista de lo que se ha quedado viejo. */
function viejos() {
  const m = []; const e = JSON.parse(lee(ruta('estado.json')));
  if (horasDe(e.publico) > 2) m.push('YouTube');
  if (horasDe(e.privado) > 5) m.push('YouTube Studio');
  const h = lee(ruta('historial.csv')).trim().split(/\r?\n/).map((l) => l.split(','));
  for (const p of ['Facebook', 'Instagram']) { const u = h.filter((l) => l[1] === p && l[2] === 'seguidores_totales').map((l) => l[0]).sort().pop(); if (horasDe(u) > 5) m.push(p); }
  if ((JSON.parse(lee(ruta('comentarios.json'))).meta || {}).fecha !== hoy) m.push('comentarios');
  if (((JSON.parse(lee(ruta('conclusiones.json'))).rows || [])[0] || {}).fecha !== hoy) m.push('destacados');
  return m;
}

const modo = process.argv[2];
if (modo === 'antes') {
  let e = {}; try { e = JSON.parse(lee(ruta('estado.json'))); } catch (x) {}
  if (horasDe(e.actualizado) * 60 > 70) { try { execFileSync(process.execPath, [path.join(AQUI, 'lectura_api.js')], {encoding: 'utf8', timeout: 300000}); } catch (x) { console.log('AVISO: la lectura ha fallado; se envía lo último que hay.'); } }
  console.log('LISTO PARA ENVIAR');
} else if (modo === 'despues') {
  const pub = new Map(process.argv.slice(3).map((a) => { const [n, s] = a.split('='); return [n.replace(/^datos\//, ''), String(s || '').toLowerCase()]; }));
  const distintos = ARCHIVOS.filter((n) => { const s = pub.get(n); return !s || s.length < 12 || !crypto.createHash('sha256').update(fs.readFileSync(ruta(n))).digest('hex').startsWith(s); });
  const v = viejos(), m = marca();
  if (distintos.length && !m.reintento) { m.reintento = true; guarda(m); console.log('REPETIR: no coinciden ' + distintos.join(', ')); process.exit(0); }
  delete m.reintento;
  m.ok = !distintos.length && !v.length; m.cuando = ahora.toISOString(); if (!distintos.length) m.enviado = ahora.toISOString(); m.distintos = distintos; m.viejos = v;
  if (distintos.length) avisa(m, 'distintos', '⚠️ El envío de datos al iPhone ha fallado: no han llegado bien ' + distintos.join(', ') + '.');
  else if (v.length) avisa(m, 'viejos', '⚠️ El iPhone tiene el último envío, pero hay datos sin actualizar: ' + v.join(', ') + '.');
  guarda(m);
  console.log(m.ok ? 'Visor actualizado y comprobado' : 'FALLO: ' + (distintos.length ? 'no coinciden ' + distintos.join(', ') : 'datos viejos de ' + v.join(', ')));
} else if (modo === 'vigila') {
  /* En la nube (GitHub) no hay envío al iPhone que vigilar: la web lee directamente los datos. */
  if (process.env.GITHUB_ACTIONS) { console.log('ENVÍO IPHONE: no aplica en la nube.'); process.exit(0); }
  const m = marca();
  /* Desde cuándo está encendido el PC sin parar: si vigila lleva más de 1 h 40 sin ejecutarse, es que estuvo apagado. */
  if (!m.vigila || horasDe(m.vigila) > 1.67) m.encendido = ahora.toISOString();
  m.vigila = ahora.toISOString();
  /* Último envío previsto, con 40 minutos de margen. */
  const prev = []; for (const d of [0, 1]) for (const h of HORAS) { const t = new Date(ahora); t.setDate(t.getDate() - d); t.setHours(h, 15, 0, 0); if (ahora - t > 40 * 6e4) prev.push(t); }
  const t = prev.sort((a, b) => b - a)[0];
  const falta = new Date(m.encendido) <= t && (!m.enviado || new Date(m.enviado) < t);
  if (falta) avisa(m, 'parado', '⚠️ El iPhone no ha recibido los datos de las ' + t.getHours() + ':15. Abre la app de Claude en el PC y mira que la tarea «WhatTheChat: datos al visor del iPhone» no esté en pausa.');
  guarda(m);
  console.log('ENVÍO IPHONE: ' + (falta ? 'FALTA el de las ' + t.getHours() + ':15' : 'bien') + (m.enviado ? ' (último ' + new Date(m.enviado).toLocaleString('es-ES') + ')' : '') + '.');
} else { console.log('Uso: antes | despues archivo=sha256 … | vigila'); process.exit(1); }
