// Previsión de ingresos de YouTube para el mes en curso, desde el primer día monetizado hasta el último día del mes.
// La lanza lectura_yta.js después de guardar lecturas\ingresos_videos.json (ingresos y visualizaciones de cada vídeo cada día).
// Escribe ingresos.json, que el panel usa para el gráfico y para recalcular al cambiar cuántos Shorts y vídeos largos subes al día.
//
// Cómo se calcula cada día (los días son los de YouTube Analytics, en hora del Pacífico: empiezan a las 09:00 en España):
//  · confirmado: lo que YouTube ya ha cerrado (llega con 2 o 3 días de retraso).
//  · estimado:   días ya pasados que YouTube aún no ha cerrado. Visualizaciones públicas que ganó cada vídeo ese día
//                (las lee el ordenador cada pocas horas) × lo que ese vídeo paga por cada 1.000 visualizaciones.
//  · previsto:   días que faltan. Cada vídeo que ya existe sigue su curva: los recientes, la curva típica de su formato
//                según los días que llevan publicados; los antiguos bajan al ritmo que bajan ahora los antiguos.
//                Y cada Short y cada vídeo largo nuevo suma lo que gana de media un vídeo tuyo de ese formato a esa edad.
const fs = require('fs'), path = require('path');
const AQUI = __dirname, DEBUG = process.argv.includes('--debug');
const MONET_DESDE = '2026-12-09', K = 8; /* K: hasta qué edad (días) se usa la curva de un vídeo reciente */
const iv = JSON.parse(fs.readFileSync(path.join(AQUI, 'lecturas', 'ingresos_videos.json'), 'utf8'));
const con = JSON.parse(fs.readFileSync(path.join(AQUI, 'contenido.json'), 'utf8')).rows.filter((r) => r.plataforma === 'YouTube');
const sum = (a) => a.reduce((x, y) => x + y, 0), media = (a) => (a.length ? sum(a) / a.length : 0);
const cuantil = (a, q) => { const s = a.slice().sort((x, y) => x - y); if (!s.length) return 0; const i = (s.length - 1) * q, b = Math.floor(i); return s[b] + (s[Math.min(b + 1, s.length - 1)] - s[b]) * (i - b); };
const masDias = (s, k) => new Date(Date.parse(s + 'T12:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const edad = (desde, d) => Math.round((Date.parse(d) - Date.parse(desde)) / 864e5);
const diaPT = (t) => new Date(t - 8 * 36e5).toISOString().slice(0, 10); /* diciembre: el Pacífico va a UTC−8 */
const inicioPT = (d) => Date.parse(d + 'T08:00:00Z');
const r2 = (x) => Math.round(x * 100) / 100;

/* Formato y día de publicación (en hora del Pacífico) de cada vídeo. */
const meta = {};
for (const r of con) {
  const m = String(r.url || '').match(/(?:youtu\.be\/|v=|shorts\/)([\w-]{11})/);
  if (m && r.publicado) meta[m[1]] = {f: r.formato === 'Largo' ? 'Largo' : 'Corto', pub: diaPT(Date.parse(r.publicado + 'T' + (r.hora || '12:00') + ':00+01:00')), id: r.id, local: r.publicado};
}
const fmt = (v) => (meta[v] ? meta[v].f : 'Corto');
const conf = Object.keys(iv.dias).filter((d) => d >= MONET_DESDE).sort(), hasta = conf[conf.length - 1];
const ahora = Date.now(), hoyPT = diaPT(ahora), fin = (() => { const [a, m] = hoyPT.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); })();
const hoyLocal = new Date(ahora + 36e5).toISOString().slice(0, 10);

/* 1. Curva típica de cada formato: cuánto gana un vídeo el día que sale (edad 0), al siguiente (1)…
      Solo con vídeos publicados ya monetizados (desde el día siguiente al primero, que fue un día a medias). */
const porEdad = {Corto: [], Largo: []}, porVideo = {};
for (const d of conf) for (const [v, [rev]] of Object.entries(iv.dias[d])) {
  const m = meta[v]; if (!m || m.pub <= MONET_DESDE) continue;
  const k = edad(m.pub, d); if (k < 0 || k > K) continue;
  (porEdad[m.f][k] = porEdad[m.f][k] || []).push(rev);
  (porVideo[v] = porVideo[v] || {})[k] = rev;
}
/* Ritmo al que bajan los vídeos antiguos (más de K días): pendiente de sus ingresos diarios en los últimos 6 días cerrados. */
const caida = {};
for (const f of ['Corto', 'Largo']) {
  const ult = conf.slice(-6), tot = ult.map((d) => sum(Object.entries(iv.dias[d]).filter(([v]) => fmt(v) === f && (!meta[v] || edad(meta[v].pub, d) > K)).map(([, x]) => x[0])));
  const pts = tot.map((y, i) => [i, Math.log(Math.max(y, 1e-3))]), mx = media(pts.map((p) => p[0])), my = media(pts.map((p) => p[1]));
  const b = sum(pts.map((p) => (p[0] - mx) * (p[1] - my))) / Math.max(1e-9, sum(pts.map((p) => (p[0] - mx) ** 2)));
  caida[f] = Math.min(0.98, Math.max(0.6, Math.exp(b)));
}
const curva = {};
for (const f of ['Corto', 'Largo']) {
  const c = [];
  for (let k = 0; k <= K; k++) { const a = porEdad[f][k] || []; c[k] = a.length >= 3 ? media(a) : k ? c[k - 1] * caida[f] : 0; }
  curva[f] = c;
}
const cv = (f, k) => (k < 0 ? 0 : k <= K ? curva[f][k] : curva[f][K] * caida[f] ** (k - K));
/* Margen: cómo de distinto rinde cada vídeo frente a la curva en sus dos primeros días (cuartiles 25 y 75). */
const escala = {};
for (const f of ['Corto', 'Largo']) {
  const e = Object.entries(porVideo).filter(([v, x]) => fmt(v) === f && x[0] != null && x[1] != null).map(([, x]) => (x[0] + x[1]) / Math.max(1e-6, cv(f, 0) + cv(f, 1)));
  /* Con pocos vídeos el margen sale demasiado estrecho: nunca menos de −20 % / +25 %. */
  escala[f] = e.length >= 4 ? {bajo: Math.min(0.8, cuantil(e, 0.25)), alto: Math.max(1.25, cuantil(e, 0.75))} : {bajo: 0.6, alto: 1.5};
}

/* 2. Lo que paga cada vídeo por cada visualización (últimos 7 días cerrados) y relación entre visualizaciones públicas y las de Analytics. */
const rpmF = {}, rpmV = {};
for (const f of ['Corto', 'Largo']) {
  let r = 0, w = 0;
  for (const d of conf.slice(-7)) for (const [v, x] of Object.entries(iv.dias[d])) if (fmt(v) === f) { r += x[0]; w += x[1]; }
  rpmF[f] = w ? r / w : 0;
}
for (const d of conf.slice(-7)) for (const [v, x] of Object.entries(iv.dias[d])) { const a = (rpmV[v] = rpmV[v] || [0, 0]); a[0] += x[0]; a[1] += x[1]; }
const rpmDe = (v) => { const a = rpmV[v], f = fmt(v); return a && a[1] >= (f === 'Largo' ? 800 : 20000) ? a[0] / a[1] : rpmF[f]; };

/* Visualizaciones públicas de cada vídeo a una hora dada, interpolando las lecturas guardadas en piezas_horas.csv. */
const idAvid = Object.fromEntries(Object.entries(meta).map(([v, m]) => [m.id, v]));
const lect = {};
for (const l of fs.readFileSync(path.join(AQUI, 'piezas_horas.csv'), 'utf8').split(/\r?\n/).slice(1)) {
  const [t, id, vv] = l.split(','); const v = idAvid[id] || (/^yt-[\w-]{11}$/.test(id || '') ? id.slice(3) : null);
  if (v && vv) (lect[v] = lect[v] || []).push([Date.parse(t), +vv]);
}
for (const v in lect) lect[v].sort((a, b) => a[0] - b[0]);
/* Al publicarse, un vídeo tiene 0 visualizaciones: así cuenta entero el día en que sale aunque su primera lectura llegue horas después. */
for (const r of con) {
  const m = String(r.url || '').match(/(?:youtu\.be\/|v=|shorts\/)([\w-]{11})/), t = r.publicado ? Date.parse(r.publicado + 'T' + (r.hora || '12:00') + ':00+01:00') : NaN;
  if (m && lect[m[1]] && t < lect[m[1]][0][0]) lect[m[1]].unshift([t, 0]);
}
const vistasEn = (v, t) => {
  const p = lect[v]; if (!p || !p.length) return null;
  if (t <= p[0][0]) return p[0][1] === 0 || t > p[0][0] - 6 * 36e5 ? p[0][1] : null; /* antes de publicarse: 0 */
  if (t >= p[p.length - 1][0]) return t < p[p.length - 1][0] + 6 * 36e5 ? p[p.length - 1][1] : null;
  for (let i = 1; i < p.length; i++) if (p[i][0] >= t) { const [a, b] = [p[i - 1], p[i]]; return a[1] + (b[1] - a[1]) * (t - a[0]) / Math.max(1, b[0] - a[0]); }
  return null;
};
const ganadas = (v, d) => { const a = vistasEn(v, inicioPT(d)), b = vistasEn(v, inicioPT(masDias(d, 1))); return a == null || b == null ? null : Math.max(0, b - a); };
/* Las públicas no cuentan igual que las de Analytics: factor por formato, medido en los días cerrados que tienen lecturas. */
const factor = {};
for (const f of ['Corto', 'Largo']) {
  let api = 0, pub = 0;
  for (const d of conf.slice(-7)) for (const [v, x] of Object.entries(iv.dias[d])) { if (fmt(v) !== f) continue; const g = ganadas(v, d); if (g != null) { api += x[1]; pub += g; } }
  factor[f] = pub > 0 && api > 0 ? Math.min(2, Math.max(0.5, api / pub)) : 1;
}

/* 3. Días. */
const dias = [];
const todos = new Set(Object.keys(meta).concat(...conf.map((d) => Object.keys(iv.dias[d]))));
const ultimo = {}; /* último ingreso diario conocido (cerrado o estimado) de cada vídeo, y su día */
for (const d of conf) {
  const x = Object.entries(iv.dias[d]), s = sum(x.filter(([v]) => fmt(v) === 'Corto').map(([, y]) => y[0])), l = sum(x.filter(([v]) => fmt(v) === 'Largo').map(([, y]) => y[0]));
  dias.push({dia: d, tipo: 'confirmado', total: r2(s + l), shorts: r2(s), largos: r2(l)});
  for (const [v, y] of x) ultimo[v] = {d, rev: y[0]};
}
/* Días pasados aún sin cerrar: con las visualizaciones públicas que ganó cada vídeo. */
for (let d = masDias(hasta, 1); d < hoyPT; d = masDias(d, 1)) {
  let s = 0, l = 0, conDato = 0;
  for (const v of todos) {
    if (meta[v] && meta[v].pub > d) continue;
    const g = ganadas(v, d); if (g == null) continue;
    const rev = g * factor[fmt(v)] * rpmDe(v); conDato++;
    if (fmt(v) === 'Largo') l += rev; else s += rev;
    ultimo[v] = {d, rev};
  }
  if (!conDato) break;
  dias.push({dia: d, tipo: 'estimado', total: r2(s + l), shorts: r2(s), largos: r2(l)});
}
/* Lo que gana un vídeo existente un día futuro: sigue su curva desde su último dato. */
const proyecta = (v, d) => {
  const u = ultimo[v], f = fmt(v), m = meta[v];
  if (m && m.pub <= d && !u) return cv(f, edad(m.pub, d)); /* recién publicado, aún sin datos: lo típico */
  if (!u || u.d >= d) return 0;
  if (m && m.pub > MONET_DESDE && edad(m.pub, u.d) < K) { const a = edad(m.pub, u.d), b = edad(m.pub, d); return u.rev * cv(f, b) / Math.max(cv(f, a), 1e-4); }
  return u.rev * caida[f] ** edad(u.d, d);
};
/* Vídeos nuevos: uno de cada formato cada día desde mañana; hoy, solo si aún no se ha subido. */
const subidosHoy = {Corto: 0, Largo: 0};
for (const m of Object.values(meta)) if (m.local === hoyLocal) subidosHoy[m.f]++;
const primerDiaFuturo = dias.length ? masDias(dias[dias.length - 1].dia, 1) : hoyPT;
for (let d = primerDiaFuturo; d <= fin; d = masDias(d, 1)) {
  let s = 0, l = 0;
  for (const v of todos) { const p = proyecta(v, d); if (fmt(v) === 'Largo') l += p; else s += p; }
  const nuevo = (f, desde) => { let x = 0; for (let u = desde; u <= d; u = masDias(u, 1)) x += cv(f, edad(u, d)); return x; };
  const maniana = masDias(hoyLocal, 1);
  const fila = {dia: d, tipo: 'previsto', total: r2(s + l), shorts: r2(s), largos: r2(l),
    /* Lo que suma ese día subir 1 Short (o 1 vídeo largo) cada día desde mañana, y uno hoy. */
    porShort: r2(nuevo('Corto', maniana)), porLargo: r2(nuevo('Largo', maniana)), hoyShort: r2(cv('Corto', edad(hoyLocal, d))), hoyLargo: r2(cv('Largo', edad(hoyLocal, d)))};
  dias.push(fila);
}

const curvaTxt = (f) => curva[f].map(r2);
const out = {
  generado: new Date(ahora).toISOString(), desde: MONET_DESDE, hasta_confirmado: hasta, fin, hoy: hoyLocal, subidos_hoy: subidosHoy,
  dias,
  modelo: {
    curva_short: curvaTxt('Corto'), curva_largo: curvaTxt('Largo'),
    short_7d: r2(sum(d3r(0, 7).map((k) => cv('Corto', k)))), largo_7d: r2(sum(d3r(0, 7).map((k) => cv('Largo', k)))),
    rpm_short: r2(rpmF.Corto * 1000 * 100) / 100, rpm_largo: r2(rpmF.Largo * 1000),
    caida_antiguos_short: r2(caida.Corto), caida_antiguos_largo: r2(caida.Largo),
    margen_short: {bajo: r2(escala.Corto.bajo), alto: r2(escala.Corto.alto)}, margen_largo: {bajo: r2(escala.Largo.bajo), alto: r2(escala.Largo.alto)},
    factor_publicas: {Corto: r2(factor.Corto), Largo: r2(factor.Largo)},
  },
};
function d3r(a, b) { return Array.from({length: b - a}, (_, i) => a + i); }
fs.writeFileSync(path.join(AQUI, 'ingresos.json'), JSON.stringify(out, null, 1) + '\n', 'utf8');
const t = (tipo) => r2(sum(dias.filter((x) => x.tipo === tipo).map((x) => x.total)));
const nuevos = r2(sum(dias.filter((x) => x.tipo === 'previsto').map((x) => x.porShort + x.porLargo + (subidosHoy.Corto ? 0 : x.hoyShort) + (subidosHoy.Largo ? 0 : x.hoyLargo))));
console.log('PREVISION OK: confirmado ' + t('confirmado') + ' €, estimado ' + t('estimado') + ' €, previsto ' + t('previsto') + ' € + ' + nuevos + ' € de vídeos nuevos = ' + r2(t('confirmado') + t('estimado') + t('previsto') + nuevos) + ' € a ' + fin + '.');
if (DEBUG) console.log(JSON.stringify({curva, caida, escala, rpmF, factor, subidosHoy, hoyPT, hoyLocal}, null, 1), dias.map((x) => x.dia + ' ' + x.tipo + ' ' + x.total + ' S' + x.shorts + ' L' + x.largos + (x.porShort != null ? ' +S' + x.porShort + ' +L' + x.porLargo : '')).join('\n'));
