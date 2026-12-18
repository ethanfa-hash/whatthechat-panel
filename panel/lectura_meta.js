// Lee Facebook e Instagram con la API oficial de Meta (Graph API), gratis, y lo guarda en los archivos del panel.
// Claves en ..\claves.local.json: meta_app_id, meta_app_secret y meta_token (el token corto de Graph API Explorer).
// La primera vez cambia el token por uno de página que no caduca y lo guarda como meta_page_token.
const fs = require('fs'), path = require('path');
const AQUI = __dirname, RAIZ = path.join(AQUI, '..'), F_CLAVES = path.join(RAIZ, 'claves.local.json');
const V = 'https://graph.facebook.com/v23.0/';
const claves = JSON.parse(fs.readFileSync(F_CLAVES, 'utf8'));
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 19) + (() => { const o = -d.getTimezoneOffset(), s = o >= 0 ? '+' : '-'; return s + String(Math.floor(Math.abs(o) / 60)).padStart(2, '0') + ':' + String(Math.abs(o) % 60).padStart(2, '0'); })();
const dia = (d) => iso(d).slice(0, 10);
const n = (x) => (Number.isFinite(+x) ? +x : 0);

async function api(ruta, params = {}, token) {
  const u = new URL(ruta.startsWith('http') ? ruta : V + ruta);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  if (token) u.searchParams.set('access_token', token);
  const r = await fetch(u), j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j;
}
const intenta = (p) => p.catch((e) => { avisos.push(e.message.slice(0, 120)); return null; });
const avisos = [];
/* Pide cada métrica por separado: si Meta retira una, las demás siguen llegando (sin avisar). */
async function metricas(ruta, lista) {
  const m = {};
  for (const k of lista) { try { const r = await api(ruta, {metric: k}, claves.meta_page_token); const y = (r.data || [])[0]; if (y) m[k] = y.values && y.values[0] ? y.values[0].value : (y.total_value || {}).value; } catch (e) { /* métrica no disponible para esta pieza */ } }
  return m;
}

/* Token de página que no caduca: token corto -> token largo de usuario -> token de la página. */
async function tokenPagina() {
  if (claves.meta_page_token && claves.meta_page_id) return;
  if (!claves.meta_token) throw new Error('Falta meta_token en claves.local.json');
  const largo = (await api('oauth/access_token', {grant_type: 'fb_exchange_token', client_id: claves.meta_app_id, client_secret: claves.meta_app_secret, fb_exchange_token: claves.meta_token})).access_token;
  const cuentas = (await api('me/accounts', {fields: 'id,name,access_token,instagram_business_account'}, largo)).data || [];
  const p = cuentas.find((c) => /what/i.test(c.name)) || cuentas[0];
  if (!p) throw new Error('El token no da acceso a ninguna página');
  claves.meta_page_id = p.id; claves.meta_page_token = p.access_token;
  if (p.instagram_business_account) claves.meta_ig_id = p.instagram_business_account.id;
  delete claves.meta_token;
  fs.writeFileSync(F_CLAVES, JSON.stringify(claves, null, 2) + '\n', 'utf8');
}

const diaMeta = (t) => new Date(new Date(t).getTime() - 12 * 36e5).toISOString().slice(0, 10);

(async () => {
  await tokenPagina();
  const T = claves.meta_page_token, PG = claves.meta_page_id;
  if (!claves.meta_ig_id) { const r = await intenta(api(PG, {fields: 'instagram_business_account'}, T)); if (r && r.instagram_business_account) { claves.meta_ig_id = r.instagram_business_account.id; fs.writeFileSync(F_CLAVES, JSON.stringify(claves, null, 2) + '\n', 'utf8'); } }
  const IG = claves.meta_ig_id;
  const ahora = new Date(), hasta = Math.floor(ahora / 1000), desde = hasta - 30 * 86400;
  const ult = [], diario = [];

  /* ---------- Facebook: página ---------- */
  const pag = await intenta(api(PG, {fields: 'followers_count,fan_count'}, T));
  if (pag) ult.push(['Facebook', 'seguidores_totales', 'actual', n(pag.followers_count || pag.fan_count)]);
  const serieFB = {};
  for (const [m, nombre] of [['page_daily_follows_unique', 'seguidores_nuevos'], ['page_daily_unfollows_unique', 'seguidores_perdidos'], ['page_views_total', 'visitas_pagina'], ['page_post_engagements', 'interacciones'], ['page_media_view', 'visualizaciones'], ['page_total_media_view_unique', 'espectadores']]) {
    const r = await intenta(api(PG + '/insights', {metric: m, period: 'day', since: desde, until: hasta}, T));
    const vals = r && r.data && r.data[0] ? r.data[0].values : [];
    if (!vals.length) continue;
    serieFB[nombre] = vals;
    ult.push(['Facebook', nombre, '30d', vals.reduce((a, v) => a + n(v.value), 0)]);
    if (['seguidores_nuevos', 'visitas_pagina', 'interacciones', 'visualizaciones'].includes(nombre)) vals.forEach((v) => diario.push([diaMeta(v.end_time), 'Facebook', nombre, n(v.value)]));
  }
  const nuevos = ult.find((x) => x[0] === 'Facebook' && x[1] === 'seguidores_nuevos'), bajas = ult.find((x) => x[0] === 'Facebook' && x[1] === 'seguidores_perdidos');
  if (nuevos) ult.push(['Facebook', 'seguidores_netos', '30d', nuevos[3] - (bajas ? bajas[3] : 0)]);

  /* ---------- Facebook: reels de los últimos 90 días ---------- */
  const piezas = [];
  const reels = await intenta(api(PG + '/video_reels', {fields: 'id,description,permalink_url,created_time,length', limit: 50}, T));
  for (const v of (reels && reels.data) || []) {
    if (ahora - new Date(v.created_time) > 90 * 864e5) continue;
    const m = await metricas(v.id + '/video_insights', ['blue_reels_play_count', 'post_video_avg_time_watched', 'post_video_social_actions', 'post_video_likes_by_reaction_type', 'post_impressions_unique']);
    const soc = m.post_video_social_actions || {}, reac = m.post_video_likes_by_reaction_type || {};
    piezas.push({plat: 'Facebook', id: v.id, titulo: v.description || '', fecha: new Date(v.created_time), url: v.permalink_url ? 'https://www.facebook.com' + v.permalink_url : null, dur: v.length || null,
      vistas: n(m.blue_reels_play_count), megusta: Object.values(reac).reduce((a, x) => a + n(x), 0), coment: n(soc.COMMENT), compart: n(soc.SHARE),
      extra: {espectadores: n(m.post_impressions_unique), duracion_media_seg: Math.round(n(m.post_video_avg_time_watched) / 1000)}});
  }

  /* Vídeos normales de Facebook (no reels) de los últimos 14 días: para su curva por horas. */
  const vids = await intenta(api(PG + '/videos', {fields: 'id,description,permalink_url,created_time,length', limit: 25}, T));
  for (const v of (vids && vids.data) || []) {
    if (ahora - new Date(v.created_time) > 14 * 864e5 || piezas.some((p) => p.id === v.id)) continue;
    const m = await metricas(v.id + '/video_insights', ['total_video_views']);
    if (!n(m.total_video_views)) continue;
    piezas.push({plat: 'Facebook', id: v.id, titulo: v.description || '', fecha: new Date(v.created_time), url: v.permalink_url ? 'https://www.facebook.com' + v.permalink_url : null, dur: v.length || null, vistas: n(m.total_video_views), extra: {}});
  }

  /* ---------- Instagram ---------- */
  if (IG) {
    const c = await intenta(api(IG, {fields: 'followers_count,media_count'}, T));
    if (c) ult.push(['Instagram', 'seguidores_totales', 'actual', n(c.followers_count)]);
    for (const [m, nombre] of [['views', 'visualizaciones'], ['reach', 'espectadores'], ['total_interactions', 'interacciones'], ['profile_views', 'visitas_perfil'], ['accounts_engaged', 'cuentas_interaccion']]) {
      const r = await intenta(api(IG + '/insights', {metric: m, period: 'day', metric_type: 'total_value', since: desde, until: hasta}, T));
      const tv = r && r.data && r.data[0] && r.data[0].total_value;
      if (tv) ult.push(['Instagram', nombre, '30d', n(tv.value)]);
    }
    for (const [m, nombre] of [['reach', 'espectadores'], ['follower_count', 'seguidores_nuevos']]) {
      const r = await intenta(api(IG + '/insights', {metric: m, period: 'day', since: desde, until: hasta}, T));
      for (const v of (r && r.data && r.data[0] && r.data[0].values) || []) diario.push([diaMeta(v.end_time), 'Instagram', nombre, n(v.value)]);
    }
    const med = await intenta(api(IG + '/media', {fields: 'id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count', limit: 50}, T));
    for (const x of (med && med.data) || []) {
      if (ahora - new Date(x.timestamp) > 90 * 864e5) continue;
      const m = await metricas(x.id + '/insights', ['views', 'reach', 'shares', 'saved'].concat(x.media_product_type === 'REELS' ? ['ig_reels_avg_watch_time'] : []));
      piezas.push({plat: 'Instagram', id: x.id, titulo: x.caption || '', fecha: new Date(x.timestamp), url: x.permalink, dur: null,
        vistas: n(m.views), megusta: n(x.like_count), coment: n(x.comments_count), compart: n(m.shares),
        extra: {alcance: n(m.reach), guardados: n(m.saved), duracion_media_seg: Math.round(n(m.ig_reels_avg_watch_time) / 1000)}});
    }
  }

  /* ---------- Guardar: historial.csv, diario.csv y contenido.json ---------- */
  const fHi = path.join(RAIZ, 'historial.csv'), hoy = dia(ahora);
  const hi = fs.readFileSync(fHi, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const claveH = (l) => l.split(',').slice(1, 4).join(',');
  const nuevasH = new Set(ult.map((u) => u.slice(0, 3).join(',')));
  const restoH = hi.slice(1).filter((l) => !(l.startsWith(hoy) && nuevasH.has(claveH(l))));
  for (const u of ult) restoH.push(iso(ahora) + ',' + u.join(','));
  fs.writeFileSync(fHi, hi[0] + '\n' + restoH.join('\n') + '\n', 'utf8');

  const fD = path.join(AQUI, 'diario.csv');
  const dl = fs.readFileSync(fD, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const mapa = new Map(dl.slice(1).map((l) => { const p = l.split(','); return [p.slice(0, 3).join(','), p[3]]; }));
  for (const d of diario) mapa.set(d.slice(0, 3).join(','), d[3]);
  fs.writeFileSync(fD, dl[0] + '\n' + [...mapa.entries()].map(([k, v]) => k + ',' + v).sort().join('\n') + '\n', 'utf8');

  const fC = path.join(AQUI, 'contenido.json'), con = JSON.parse(fs.readFileSync(fC, 'utf8'));
  const limpia = (t) => String(t || '').replace(/\|\s*HISTORIAS\s+de\s+WHATSAPP/gi, '').replace(/#\S+/g, '').replace(/\s*\|\s*$/, '').replace(/\s+/g, ' ').trim();
  const claveT = (t) => limpia(t).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '').slice(0, 24);
  const hora = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  for (const p of piezas) {
    const pre = p.plat === 'Facebook' ? 'fb-' : 'ig-';
    let r = con.rows.find((x) => x.plataforma === p.plat && (x.content_id === p.id || x.id === pre + p.id))
      || con.rows.find((x) => x.plataforma === p.plat && claveT(x.titulo) && claveT(x.titulo) === claveT(p.titulo));
    if (!r) {
      r = {id: pre + p.id, plataforma: p.plat, titulo: limpia(p.titulo).slice(0, 120) || '(sin texto)', formato: /HISTORIAS\s+de\s+WHATSAPP/i.test(p.titulo) || (p.dur && p.dur > 180) ? 'Largo' : 'Corto', periodo: 'Desde su publicación', content_id: p.id};
      con.rows.push(r);
    }
    r.publicado = dia(p.fecha); r.hora = hora(p.fecha);
    if (p.url) r.url = p.url;
    r.visualizaciones = Math.max(p.vistas, n(r.visualizaciones));
    r.me_gusta = p.megusta || r.me_gusta; r.comentarios = p.coment || r.comentarios; r.compartidos = p.compart || r.compartidos;
    r.meta = {...(r.meta || {}), ...p.extra, leido: ahora.toISOString()};
  }
  fs.writeFileSync(fC, JSON.stringify(con, null, 1) + '\n', 'utf8');
  /* piezas_horas.csv: una lectura por hora de cada vídeo de Facebook de menos de 7 días, para su trayectoria en el panel. */
  const fPH = path.join(AQUI, 'piezas_horas.csv'), lineasPH = [];
  for (const p of piezas.filter((q) => q.plat === 'Facebook' && ahora - q.fecha < 7 * 864e5)) {
    const r = con.rows.find((x) => x.plataforma === 'Facebook' && (x.content_id === p.id || x.id === 'fb-' + p.id)) || con.rows.find((x) => x.plataforma === 'Facebook' && claveT(x.titulo) === claveT(p.titulo));
    if (r && /^[\w-]+$/.test(String(r.id)) && r.visualizaciones > 0) lineasPH.push(iso(ahora) + ',' + r.id + ',' + Math.round(r.visualizaciones));
  }
  if (lineasPH.length && fs.existsSync(fPH)) fs.appendFileSync(fPH, lineasPH.join('\n') + '\n', 'utf8');

  const fE = path.join(AQUI, 'estado.json'), e = JSON.parse(fs.readFileSync(fE, 'utf8'));
  e.privado = iso(ahora); e.actualizado = iso(ahora);
  fs.writeFileSync(fE, JSON.stringify(e, null, 2) + '\n', 'utf8');
  console.log('META OK: ' + ult.length + ' cifras, ' + diario.length + ' días, ' + piezas.length + ' piezas.' + (avisos.length ? ' Avisos: ' + [...new Set(avisos)].slice(0, 4).join(' | ') : ''));
})().catch((e) => { console.error('META ERROR: ' + e.message); process.exit(1); });
