// Lee las estadísticas privadas de YouTube Studio con la API oficial de YouTube Analytics (gratis) y las guarda en los archivos del panel.
// Necesita en ..\claves.local.json: yt_client_id, yt_client_secret y yt_refresh_token (los pone configura_youtube.ps1).
const fs = require('fs'), path = require('path');
const AQUI = __dirname, RAIZ = path.join(AQUI, '..'), F_CLAVES = path.join(RAIZ, 'claves.local.json');
const claves = JSON.parse(fs.readFileSync(F_CLAVES, 'utf8'));
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 19) + (() => { const o = -d.getTimezoneOffset(), s = o >= 0 ? '+' : '-'; return s + String(Math.floor(Math.abs(o) / 60)).padStart(2, '0') + ':' + String(Math.abs(o) % 60).padStart(2, '0'); })();
const dia = (d) => iso(d).slice(0, 10);
const n = (x) => (Number.isFinite(+x) ? +x : 0);
const PAISES = {MX: 'México', CO: 'Colombia', PE: 'Perú', AR: 'Argentina', ES: 'España', VE: 'Venezuela', CL: 'Chile', EC: 'Ecuador', GT: 'Guatemala', US: 'Estados Unidos', BR: 'Brasil', BO: 'Bolivia', HN: 'Honduras', NI: 'Nicaragua', DO: 'República Dominicana', PY: 'Paraguay', UY: 'Uruguay', SV: 'El Salvador', CR: 'Costa Rica', PA: 'Panamá', CU: 'Cuba', PR: 'Puerto Rico'};
const FUENTES = {SHORTS: 'Feed de Shorts', YT_SEARCH: 'Búsqueda de YouTube', RELATED_VIDEO: 'Vídeos sugeridos', BROWSE: 'Página principal', SUBSCRIBER: 'Suscripciones', EXT_URL: 'Fuentes externas', PLAYLIST: 'Listas', YT_CHANNEL: 'Página del canal', NO_LINK_OTHER: 'Directo o desconocido', NOTIFICATION: 'Notificaciones', END_SCREEN: 'Pantallas finales', YT_OTHER_PAGE: 'Otras páginas de YouTube', HASHTAGS: 'Hashtags', SOUND_PAGE: 'Página de sonido'};

const F_EST = path.join(AQUI, 'estado.json');
const MONET_DESDE = '2026-12-09'; /* primer día del canal en el Programa de socios */
const avisa = (t) => { try { require('child_process').execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(AQUI, 'aviso.ps1'), '-Texto', t], {timeout: 90000}); } catch (e) {} };
async function token() {
  const r = await fetch('https://oauth2.googleapis.com/token', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({client_id: claves.yt_client_id, client_secret: claves.yt_client_secret, refresh_token: claves.yt_refresh_token, grant_type: 'refresh_token'})});
  const j = await r.json();
  if (!j.access_token && j.error === 'invalid_grant') {
    const e = JSON.parse(fs.readFileSync(F_EST, 'utf8'));
    if (!e.studio_caducado) { e.studio_caducado = iso(new Date()); fs.writeFileSync(F_EST, JSON.stringify(e, null, 2) + '\n', 'utf8'); avisa('Se ha cortado la conexión con YouTube Studio. Abre el panel en el PC y pulsa «Reconectar YouTube».'); }
  }
  if (!j.access_token) throw new Error('Google no da acceso: ' + (j.error_description || j.error || 'sin token'));
  return j.access_token;
}
let TK;
async function informe(p) {
  const u = new URL('https://youtubeanalytics.googleapis.com/v2/reports');
  for (const [k, v] of Object.entries({ids: 'channel==MINE', ...p})) u.searchParams.set(k, v);
  const j = await (await fetch(u, {headers: {Authorization: 'Bearer ' + TK}})).json();
  if (j.error) throw new Error(j.error.message);
  const cab = (j.columnHeaders || []).map((c) => c.name);
  return (j.rows || []).map((r) => Object.fromEntries(r.map((v, i) => [cab[i], v])));
}

(async () => {
  TK = await token();
  /* Solo el canal WhatTheChat: si se autorizó otra cuenta, no se escribe nada. */
  const yo = await (await fetch('https://www.googleapis.com/youtube/v3/channels?part=id&mine=true', {headers: {Authorization: 'Bearer ' + TK}})).json();
  const ids = (yo.items || []).map((x) => x.id);
  if (!ids.includes('UCAM8GF6FxY5L50XMA1Pnukw')) { console.log('STUDIO ERROR: la autorización es de otro canal (' + (ids.join(' ') || 'ninguno') + '). Vuelve a ejecutar configura_youtube.ps1 y elige WhatTheChat.'); return; }
  const ahora = new Date(), hoy = dia(ahora), hace = (d) => dia(new Date(ahora - d * 864e5));
  const [diarios, total, vids, demo, paises, fuentes, previo] = await Promise.all([
    informe({startDate: hace(30), endDate: hoy, dimensions: 'day', metrics: 'views,estimatedMinutesWatched,subscribersGained,subscribersLost', sort: 'day'}),
    informe({startDate: '2015-01-01', endDate: hoy, metrics: 'subscribersGained,subscribersLost'}),
    informe({startDate: '2015-01-01', endDate: hoy, dimensions: 'video', metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,likes,comments,shares', sort: '-views', maxResults: 200}),
    informe({startDate: hace(28), endDate: hoy, dimensions: 'ageGroup,gender', metrics: 'viewerPercentage'}),
    informe({startDate: hace(28), endDate: hoy, dimensions: 'country', metrics: 'views', sort: '-views', maxResults: 10}),
    informe({startDate: hace(28), endDate: hoy, dimensions: 'insightTrafficSourceType', metrics: 'views', sort: '-views'}),
    informe({startDate: hace(56), endDate: hace(29), metrics: 'views,estimatedMinutesWatched,subscribersGained,subscribersLost'}),
  ]);

  /* Cifras del canal (28 días) y suscriptores exactos acumulados (llegan con 2-3 días de retraso). */
  const u28 = diarios.filter((r) => r.day > hace(29));
  const ult = [
    ['visualizaciones', '28d', u28.reduce((a, r) => a + n(r.views), 0)],
    ['horas_visualizacion', '28d', Math.round(u28.reduce((a, r) => a + n(r.estimatedMinutesWatched), 0) / 60)],
    ['suscriptores_ganados', '28d', u28.reduce((a, r) => a + n(r.subscribersGained) - n(r.subscribersLost), 0)],
    ['suscriptores_exactos', 'actual', total[0] ? n(total[0].subscribersGained) - n(total[0].subscribersLost) : 0],
  ];
  if (previo[0]) ult.push(['visualizaciones', '28d_anterior', n(previo[0].views)], ['suscriptores_ganados', '28d_anterior', n(previo[0].subscribersGained) - n(previo[0].subscribersLost)]);
  /* Ingresos: solo si el canal monetiza y se dio el permiso de ingresos; si no, se ignora sin error. */
  const [ingD, ingV] = await Promise.all([
    informe({startDate: hace(30), endDate: hoy, dimensions: 'day', metrics: 'estimatedRevenue,monetizedPlaybacks,cpm', currency: 'EUR', sort: 'day'}).catch(() => []),
    informe({startDate: hace(365), endDate: hoy, dimensions: 'video', metrics: 'estimatedRevenue', currency: 'EUR', sort: '-estimatedRevenue', maxResults: 50}).catch(() => [])]);
  const i28 = ingD.filter((r) => r.day > hace(29)), ing = i28.reduce((a, r) => a + n(r.estimatedRevenue), 0);
  const ingresosHasta = ingD.length ? ingD.map((r) => r.day).sort().pop() : null;
  if (ing > 0) {
    const MONET = MONET_DESDE, diasI = new Set(i28.filter((r) => r.day >= MONET).map((r) => r.day));
    const v28 = u28.filter((r) => diasI.has(r.day)).reduce((a, r) => a + n(r.views), 0), mp = i28.reduce((a, r) => a + n(r.monetizedPlaybacks), 0);
    ult.push(['ingresos', '28d', Math.round(ing * 100) / 100], ['rpm', '28d', v28 ? Math.round(ing / v28 * 1e5) / 100 : 0], ['reproducciones_monetizadas', '28d', mp],
      ['cpm', '28d', mp ? Math.round(i28.reduce((a, r) => a + n(r.cpm) * n(r.monetizedPlaybacks), 0) / mp * 100) / 100 : 0]);
  }
  /* Ingresos y visualizaciones de cada vídeo cada día desde que se monetiza: la base de la previsión del mes (prevision.js).
     Los días ya cerrados se guardan y no se vuelven a pedir; los 3 últimos se repiten porque YouTube aún los retoca. */
  if (ingresosHasta) {
    const F_IV = path.join(AQUI, 'lecturas', 'ingresos_videos.json');
    let iv = {}; try { iv = JSON.parse(fs.readFileSync(F_IV, 'utf8')); } catch (e) {}
    iv.dias = iv.dias || {};
    const masDias = (s, k) => new Date(Date.parse(s + 'T12:00:00Z') + k * 864e5).toISOString().slice(0, 10), repetir = masDias(ingresosHasta, -3);
    for (let d = MONET_DESDE; d <= ingresosHasta; d = masDias(d, 1)) {
      if (iv.dias[d] && d < repetir) continue;
      const f = await informe({startDate: d, endDate: d, dimensions: 'video', metrics: 'estimatedRevenue,views', currency: 'EUR', sort: '-estimatedRevenue', maxResults: 200}).catch(() => null);
      if (f) iv.dias[d] = Object.fromEntries(f.map((r) => [r.video, [Math.round(n(r.estimatedRevenue) * 1000) / 1000, n(r.views)]]));
    }
    iv.hasta = ingresosHasta; iv.leido = iso(ahora);
    fs.mkdirSync(path.dirname(F_IV), {recursive: true});
    fs.writeFileSync(F_IV, JSON.stringify(iv), 'utf8');
  }
  const conDatos = diarios.filter((r) => n(r.views) > 0).map((r) => r.day).sort();
  const ultimoDia = conDatos[conDatos.length - 1] || hoy;

  const fHi = path.join(RAIZ, 'historial.csv');
  const hi = fs.readFileSync(fHi, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const nuevas = new Set(ult.map((u) => 'YouTube,' + u[0] + ',' + u[1]));
  const resto = hi.slice(1).filter((l) => !(l.startsWith(hoy) && nuevas.has(l.split(',').slice(1, 4).join(','))));
  for (const u of ult) resto.push(iso(ahora) + ',YouTube,' + u.join(','));
  fs.writeFileSync(fHi, hi[0] + '\n' + resto.join('\n') + '\n', 'utf8');

  /* diario.csv: una fila por día y métrica. */
  const fD = path.join(AQUI, 'diario.csv');
  const dl = fs.readFileSync(fD, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const mapa = new Map(dl.slice(1).map((l) => { const p = l.split(','); return [p.slice(0, 3).join(','), p[3]]; }));
  for (const r of diarios.filter((r) => r.day <= ultimoDia)) {
    mapa.set(r.day + ',YouTube,visualizaciones', n(r.views));
    mapa.set(r.day + ',YouTube,horas_visualizacion', Math.round(n(r.estimatedMinutesWatched) / 6) / 10);
    const ir = ingD.find((x) => x.day === r.day); if (ir && n(ir.estimatedRevenue) > 0) mapa.set(r.day + ',YouTube,ingresos', Math.round(n(ir.estimatedRevenue) * 100) / 100);
    mapa.set(r.day + ',YouTube,suscriptores_netos', n(r.subscribersGained) - n(r.subscribersLost));
  }
  fs.writeFileSync(fD, dl[0] + '\n' + [...mapa.entries()].map(([k, v]) => k + ',' + v).sort().join('\n') + '\n', 'utf8');

  /* contenido.json: datos de Studio de cada vídeo. */
  const fC = path.join(AQUI, 'contenido.json'), con = JSON.parse(fs.readFileSync(fC, 'utf8'));
  let piezas = 0;
  for (const v of vids) {
    const r = con.rows.find((x) => x.plataforma === 'YouTube' && String(x.url || '').includes(v.video));
    if (!r) continue;
    piezas++;
    r.studio = {...(r.studio || {}), leido: ahora.toISOString(), visualizaciones: n(v.views), horas_visualizacion: Math.round(n(v.estimatedMinutesWatched) / 6) / 10,
      suscriptores: n(v.subscribersGained), me_gusta: n(v.likes), duracion_media_seg: Math.round(n(v.averageViewDuration)), porcentaje_medio_visto: Math.round(n(v.averageViewPercentage) * 10) / 10};
    r.visualizaciones = Math.max(n(r.visualizaciones), n(v.views));
    const iv = ingV.find((x) => x.video === v.video); if (iv && n(iv.estimatedRevenue) > 0) r.studio.ingresos = Math.round(n(iv.estimatedRevenue) * 100) / 100;
    if (n(v.shares)) r.compartidos = n(v.shares);
  }
  /* Curva de los primeros 14 días de cada vídeo de los últimos 120 días: sirve para el trayecto medio del panel.
     Los días de YouTube Analytics van en hora del Pacífico: cada día acaba a las 08:00 UTC del siguiente. */
  let curvas = 0;
  const candidatos = con.rows.filter((r) => r.plataforma === 'YouTube' && r.publicado && /(?:v=|shorts\/|youtu\.be\/)[\w-]{11}/.test(String(r.url || '')))
    .map((r) => ({r, vid: String(r.url).match(/(?:v=|shorts\/|youtu\.be\/)([\w-]{11})/)[1], pub: new Date(r.publicado + 'T' + (r.hora || '12:00') + ':00')}))
    .filter((x) => ahora - x.pub < 120 * 864e5 && !(x.r.studio && x.r.studio.curva_completa))
    .sort((a, b) => b.pub - a.pub).slice(0, 30);
  for (const x of candidatos) {
    const fin = new Date(Math.min(ahora.getTime(), x.pub.getTime() + 15 * 864e5));
    const filas = await informe({startDate: dia(new Date(x.pub.getTime() - 864e5)), endDate: dia(fin), dimensions: 'day', metrics: 'views', filters: 'video==' + x.vid, sort: 'day'}).catch(() => null);
    if (!filas || !filas.length) continue;
    let acum = 0; const pts = [];
    for (const f of filas) {
      acum += n(f.views);
      const [a, m, d] = f.day.split('-').map(Number), edad = (Date.UTC(a, m - 1, d + 1, 8) - x.pub) / 36e5;
      if (edad > 0 && edad <= 14 * 24 + 24 && acum > 0) pts.push([Math.round(edad * 10) / 10, acum]);
    }
    if (!pts.length) continue;
    x.r.studio = {...(x.r.studio || {}), curva: pts};
    if (ahora - x.pub > 16 * 864e5) x.r.studio.curva_completa = true;
    curvas++;
  }
  fs.writeFileSync(fC, JSON.stringify(con, null, 1) + '\n', 'utf8');

  /* audiencia.csv: edad, género, países y fuentes de YouTube (28 días). */
  const fA = path.join(AQUI, 'audiencia.csv');
  const al = fs.readFileSync(fA, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const filas = [];
  const pon = (dim, pares) => {
    const tot = pares.reduce((a, p) => a + p[1], 0); if (!tot) return;
    pares.sort((a, b) => b[1] - a[1]).slice(0, 8).forEach(([c, v], i) => filas.push(['yt-' + dim + '-' + i, 'YouTube', dim, String(c).replace(/,/g, ' '), Math.round(v / tot * 1000) / 10, i + 1].join(',')));
  };
  const suma = (lista, k, v) => { const m = new Map(); for (const r of lista) m.set(r[k], (m.get(r[k]) || 0) + n(r[v])); return [...m]; };
  if (demo.length) {
    pon('edad', suma(demo, 'ageGroup', 'viewerPercentage').map(([c, v]) => [String(c).replace(/^age/, '').replace('65-', '65+') + ' años', v]));
    pon('genero', suma(demo, 'gender', 'viewerPercentage').map(([c, v]) => [{male: 'Hombres', female: 'Mujeres', user_specified: 'Otro'}[c] || c, v]));
  }
  if (paises.length) pon('pais', paises.map((r) => [PAISES[r.country] || r.country, n(r.views)]));
  if (fuentes.length) pon('fuente', fuentes.map((r) => [FUENTES[r.insightTrafficSourceType] || r.insightTrafficSourceType, n(r.views)]));
  const dims = new Set(filas.map((f) => f.split(',')[2]));
  const quedan = al.slice(1).filter((l) => { const p = l.split(','); return !(p[1] === 'YouTube' && dims.has(p[2])); });
  fs.writeFileSync(fA, al[0] + '\n' + quedan.concat(filas).join('\n') + '\n', 'utf8');

  const fE = path.join(AQUI, 'estado.json'), e = JSON.parse(fs.readFileSync(fE, 'utf8'));
  e.privado = iso(ahora); e.studio_hasta = ultimoDia; if (ingresosHasta) e.ingresos_hasta = ingresosHasta; delete e.studio_caducado;
  if (claves.yt_autorizado) {
    e.studio_desde = claves.yt_autorizado;
    if (ahora - new Date(claves.yt_autorizado) > 6 * 864e5 && e.studio_aviso_pronto !== claves.yt_autorizado) { e.studio_aviso_pronto = claves.yt_autorizado; avisa('La conexión con YouTube Studio caduca mañana. Abre el panel en el PC y pulsa «Reconectar YouTube».'); }
  }
  fs.writeFileSync(fE, JSON.stringify(e, null, 2) + '\n', 'utf8');
  /* Previsión de ingresos del mes con los datos que se acaban de guardar. */
  try { console.log(require('child_process').execFileSync(process.execPath, [path.join(AQUI, 'prevision.js')], {encoding: 'utf8', timeout: 60000}).trim()); } catch (e) { console.log('PREVISION ERROR: ' + String(e.stderr || e.message).trim().slice(0, 200)); }
  console.log('Curvas diarias: ' + curvas); console.log('STUDIO OK: ' + ult.find((u) => u[0] === 'suscriptores_exactos')[2] + ' suscriptores exactos (hasta ' + ultimoDia + '), ' + piezas + ' vídeos, ' + filas.length + ' filas de audiencia.');
})().catch((e) => { console.error('STUDIO ERROR: ' + e.message); process.exit(1); });
