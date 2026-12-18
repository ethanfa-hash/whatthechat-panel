// Renueva, sin navegador y sin Claude, los tres archivos que antes se escribían a mano:
//  comentarios.json (API de YouTube), conclusiones.json (destacados del día) y notificaciones.json (logros).
// Lo llama lectura_api.js al final de cada lectura completa.
const fs = require('fs'), path = require('path');
const AQUI = __dirname, RAIZ = path.join(AQUI, '..');
const clave = JSON.parse(fs.readFileSync(path.join(RAIZ, 'claves.local.json'), 'utf8')).youtube;
const lee = (f) => fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '');
const csv = (f) => lee(f).trim().split(/\r?\n/).slice(1).map((l) => l.split(','));
const guarda = (f, o) => fs.writeFileSync(path.join(AQUI, f), JSON.stringify(o, null, 2) + '\n', 'utf8');
const dos = (n) => String(n).padStart(2, '0');
const dia = (d) => d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate());
const nf = (x) => Math.round(x).toLocaleString('es-ES', {useGrouping: 'always'});
const eur = (x) => x.toLocaleString('es-ES', {style: 'currency', currency: 'EUR'});
const signo = (x) => (x >= 0 ? '+' : '−') + nf(Math.abs(x));
const diaTxt = (s) => +s.slice(8, 10) + ' ' + ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][+s.slice(5, 7) - 1];
const mediana = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const ahora = new Date(), hoy = dia(ahora);
const contenido = JSON.parse(lee(path.join(AQUI, 'contenido.json'))).rows;
const pub = (r) => new Date(r.publicado + 'T' + (r.hora || '12:00') + ':00');

async function comentarios() {
  const vids = contenido.filter((r) => r.plataforma === 'YouTube' && r.publicado && r.url).sort((a, b) => pub(b) - pub(a)).slice(0, 15);
  const filas = []; let leidos = 0, fallos = 0;
  for (const r of vids) {
    const id = (/(?:youtu\.be\/|v=|shorts\/)([\w-]{11})/.exec(r.url) || [])[1]; if (!id) continue;
    const lista = []; let pag, n = 0, error = null;
    do {
      const j = await (await fetch('https://www.googleapis.com/youtube/v3/commentThreads?' + new URLSearchParams({part: 'snippet', videoId: id, maxResults: 100, order: 'relevance', textFormat: 'plainText', key: clave, ...(pag ? {pageToken: pag} : {})}))).json();
      if (j.error) { error = (j.error.errors && j.error.errors[0] || {}).reason || j.error.message; break; }
      for (const i of j.items || []) { const s = i.snippet.topLevelComment.snippet; lista.push({t: String(s.textDisplay || '').replace(/\s+/g, ' ').trim(), l: +s.likeCount || 0}); }
      pag = j.nextPageToken;
    } while (pag && ++n < 3);
    if (error && error !== 'commentsDisabled') fallos++;
    leidos += lista.length;
    const tipo = (t) => /\b(parte|capitulo|capítulo)\s*(2|3|4|dos|tres)\b|segunda parte|contin[uú]a|\b(haz|sube|hagan|suban|quiero|queremos|necesito|necesitamos)\b/i.test(t) ? 'peticion' : /[?¿]/.test(t) ? 'pregunta' : 'reaccion';
    const g = {}; for (const c of lista) if (c.t) (g[tipo(c.t)] = g[tipo(c.t)] || []).push(c);
    for (const [k, cs] of Object.entries(g)) {
      if (cs.length < 2) continue;
      const ej = cs.filter((c) => c.t.length >= 6 && c.t.length <= 120 && !/https?:|www\./i.test(c.t)).sort((a, b) => b.l - a.l)[0]; if (!ej) continue;
      filas.push({id: 'yt-' + id + '-' + k, plataforma: 'YouTube', tipo: k, tema: ({peticion: 'Peticiones en', pregunta: 'Preguntas en', reaccion: 'Reacciones a'})[k] + ' «' + r.titulo + '»', veces: cs.length, ejemplo: ej.t});
    }
  }
  if (!leidos) throw new Error('sin comentarios leídos (' + fallos + ' fallos)');
  const orden = {pregunta: 0, peticion: 0, reaccion: 1};
  filas.sort((a, b) => orden[a.tipo] - orden[b.tipo] || b.veces - a.veces);
  guarda('comentarios.json', {meta: {leidos, fecha: hoy, origen: leidos + ' comentarios públicos de los últimos ' + vids.length + ' vídeos de YouTube'}, rows: filas.slice(0, 24)});
  return leidos + ' comentarios';
}

function destacados() {
  const filas = [], mete = (plataforma, titulo, texto) => filas.push({id: hoy + '-' + (filas.length + 1), fecha: hoy, orden: filas.length + 1, plataforma, titulo, texto});
  const horas = csv(path.join(AQUI, 'horas.csv')).map((l) => ({t: new Date(l[0]), p: l[1], m: l[2], v: +l[3]}));
  /* Cambio en las últimas N horas: la lectura más cercana a ese momento, siempre que no se aleje más de 6 h. */
  const cambio = (m, h) => { const s = horas.filter((x) => x.p === 'YouTube' && x.m === m); const u = s[s.length - 1]; if (!u) return null;
    const meta = u.t - h * 36e5, a = s.reduce((b, x) => Math.abs(x.t - meta) < Math.abs(b.t - meta) ? x : b, u); return Math.abs(a.t - meta) > 6 * 36e5 ? {v: u.v, d: null} : {v: u.v, d: u.v - a.v}; };
  const s1 = cambio('suscriptores_totales', 24), s7 = cambio('suscriptores_totales', 168), v1 = cambio('visualizaciones_publicas', 24);
  if (s1) mete('YouTube', nf(s1.v) + ' suscriptores' + (s1.d != null ? ' (' + signo(s1.d) + ' en 24 h)' : ''), (s7 && s7.d != null ? signo(s7.d) + ' en la última semana. ' : '') + (v1 && v1.d != null ? nf(v1.d) + ' visualizaciones nuevas en 24 horas.' : ''));

  const curvas = new Map(); for (const l of csv(path.join(AQUI, 'piezas_horas.csv'))) { if (!curvas.has(l[1])) curvas.set(l[1], []); curvas.get(l[1]).push([new Date(l[0]), +l[2]]); }
  const aEdad = (r, h) => { let p = (curvas.get(r.id) || []).map(([t, v]) => [(t - pub(r)) / 36e5, v]); if (r.studio && r.studio.curva) p = p.concat(r.studio.curva); p = p.filter((x) => x[0] >= 0).sort((a, b) => a[0] - b[0]);
    if (!p.length || h > p[p.length - 1][0] || h < p[0][0] * 0.5) return null; let a = [0, 0]; for (const b of p) { if (b[0] >= h) return a[1] + (b[1] - a[1]) * (h - a[0]) / Math.max(1e-6, b[0] - a[0]); a = b; } return null; };
  for (const [plat, f, nombre] of [['YouTube', 'Corto', 'Último Short'], ['YouTube', 'Largo', 'Último vídeo largo'], ['Facebook', 'Largo', 'Último vídeo de Facebook']]) {
    const L = contenido.filter((r) => r.plataforma === plat && r.formato === f && r.publicado && r.visualizaciones > 0).sort((a, b) => pub(b) - pub(a)), u = L[0]; if (!u) continue;
    const h = (ahora - pub(u)) / 36e5, base = L.slice(1).map((r) => aEdad(r, h)).filter((x) => x > 0), x = base.length >= 3 ? u.visualizaciones / mediana(base) : null;
    mete(plat, nombre + ': ' + nf(u.visualizaciones) + ' visualizaciones', '«' + u.titulo + '» lleva ' + (h < 48 ? Math.max(1, Math.round(h)) + ' h' : Math.round(h / 24) + ' días') + ' publicado' + (x ? ' y va a ' + x.toLocaleString('es-ES', {maximumFractionDigits: 1}) + '× lo normal a esa edad.' : '.'));
  }

  const diario = csv(path.join(AQUI, 'diario.csv')), serie = (p, m) => diario.filter((l) => l[1] === p && l[2] === m).map((l) => [l[0], +l[3]]).sort((a, b) => a[0] < b[0] ? -1 : 1);
  const ing = serie('YouTube', 'ingresos').filter(([d]) => d.slice(0, 7) === hoy.slice(0, 7));
  if (ing.length) { const u = ing[ing.length - 1]; mete('YouTube', eur(ing.reduce((a, x) => a + x[1], 0)) + ' este mes', 'El ' + diaTxt(u[0]) + ' fueron ' + eur(u[1]) + '. YouTube da los ingresos con 2 o 3 días de retraso.'); }
  const hist = csv(path.join(RAIZ, 'historial.csv')), ult = (p, m, per) => { const s = hist.filter((l) => l[1] === p && l[2] === m && l[3] === per); return s.length ? +s[s.length - 1][4] : null; };
  const fb = serie('Facebook', 'visualizaciones').filter(([d]) => d < hoy), fs1 = ult('Facebook', 'seguidores_totales', 'actual');
  if (fb.length > 7) { const u = fb[fb.length - 1], med = fb.slice(-8, -1).reduce((a, x) => a + x[1], 0) / 7, c = Math.round((u[1] / med - 1) * 100), seg = serie('Facebook', 'seguidores_nuevos').find(([d]) => d === u[0]);
    mete('Facebook', (fs1 ? nf(fs1) + ' seguidores; ' : '') + nf(u[1]) + ' visualizaciones el ' + diaTxt(u[0]), (c >= 0 ? c + ' % más' : -c + ' % menos') + ' que la media de los 7 días anteriores' + (seg ? ', con ' + nf(seg[1]) + ' seguidores nuevos' : '') + '.'); }
  const ig = ult('Instagram', 'seguidores_totales', 'actual'), igv = ult('Instagram', 'visualizaciones', '30d');
  if (ig != null) mete('Instagram', nf(ig) + ' seguidores', igv != null ? nf(igv) + ' visualizaciones en los últimos 30 días.' : '');
  if (filas.length) guarda('conclusiones.json', {rows: filas});
  return filas.length + ' destacados';
}

function logros() {
  const f = path.join(AQUI, 'notificaciones.json'), o = JSON.parse(lee(f));
  /* El aviso de que aún no se podía monetizar ya no vale: el canal está monetizado desde el 9 de diciembre. */
  let rows = o.rows.filter((r) => r.id !== 'yt-monetizacion-requisitos');
  const tiene = new Set(rows.map((r) => r.id)), mete = (r) => { if (!tiene.has(r.id)) { rows.push({tipo: 'logro', fecha: hoy, ...r}); tiene.add(r.id); } };
  mete({id: 'yt-monetizado', fecha: '2026-12-09', plataforma: 'YouTube', titulo: 'Canal monetizado', texto: 'YouTube aceptó el canal en el Programa de socios.'});
  const hist = csv(path.join(RAIZ, 'historial.csv'));
  for (const [p, n, que] of [['YouTube', 'yt', 'suscriptores'], ['Facebook', 'fb', 'seguidores'], ['Instagram', 'ig', 'seguidores']]) {
    const s = hist.filter((l) => l[1] === p && l[2] === que + '_totales').map((l) => [l[0].slice(0, 10), +l[4]]).sort((a, b) => a[0] < b[0] ? -1 : 1); if (!s.length) continue;
    const max = Math.max(...s.map((x) => x[1])), hito = [1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6].filter((h) => h <= max).pop(); if (!hito || (p === 'YouTube' && hito <= 2e3)) continue;
    mete({id: n + '-hito-' + hito, fecha: s.find((x) => x[1] >= hito)[0], plataforma: p, titulo: nf(hito) + ' ' + que, texto: 'La cuenta de ' + p + ' ha superado los ' + nf(hito) + ' ' + que + '.'});
  }
  for (const r of contenido) { const h = [1e6, 5e6, 1e7].filter((x) => x <= r.visualizaciones).pop(); if (h) mete({id: 'millon-' + r.id + '-' + h, plataforma: r.plataforma, titulo: nf(h / 1e6) + (h === 1e6 ? ' millón' : ' millones') + ' de visualizaciones', texto: '«' + r.titulo + '» lo ha superado en ' + r.plataforma + '.'}); }
  rows.sort((a, b) => a.fecha < b.fecha ? 1 : -1);
  guarda('notificaciones.json', {...o, rows: rows.slice(0, 30)});
  return rows.length + ' avisos';
}

/* piezas_horas.csv: con una lectura por hora crecería sin fin. Se guarda todo el primer día de cada vídeo,
   un punto cada 3 horas hasta los 8 días y uno al día después (siempre el último de cada tramo). */
function aligera() {
  const f = path.join(AQUI, 'piezas_horas.csv'), l = lee(f).trim().split(/\r?\n/), P = new Map(contenido.filter((r) => r.publicado).map((r) => [r.id, pub(r)]));
  const ult = new Map();
  l.slice(1).forEach((x, i) => { const [m, id] = x.split(','), t = new Date(m), p = P.get(id), e = p ? (t - p) / 36e5 : 1e4;
    ult.set(id + '|' + (e < 24 ? 'i' + i : e < 192 ? 'h' + Math.floor(e / 3) : 'd' + m.slice(0, 10)), x); });
  const q = new Set(ult.values()), sal = l.slice(1).filter((x) => q.has(x));
  if (sal.length < l.length - 1) fs.writeFileSync(f, l[0] + '\n' + sal.join('\n') + '\n', 'utf8');
  return (l.length - 1) + '→' + sal.length + ' puntos de curvas';
}

(async () => {
  const hecho = [];
  for (const [n, f] of [['comentarios', comentarios], ['destacados', destacados], ['logros', logros], ['curvas', aligera]]) { try { hecho.push(await f()); } catch (e) { hecho.push(n + ' ERROR: ' + e.message.slice(0, 120)); } }
  console.log('TEXTOS: ' + hecho.join(', ') + '.');
})();
