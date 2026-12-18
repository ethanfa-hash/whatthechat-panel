// Cada hora: mira los vídeos de YouTube publicados en las últimas 48 h, guarda su curva en piezas_horas.csv
// y avisa (ordenador + iPhone) si uno va muy por encima o muy por debajo de lo normal a su misma edad.
const fs = require('fs'), path = require('path'), {execFileSync} = require('child_process');
const AQUI = __dirname, RAIZ = path.join(AQUI, '..');
const clave = JSON.parse(fs.readFileSync(path.join(RAIZ, 'claves.local.json'), 'utf8')).youtube;
const CANAL = 'UCAM8GF6FxY5L50XMA1Pnukw', F_H = path.join(AQUI, 'piezas_horas.csv'), F_EST = path.join(AQUI, 'lecturas', 'vigila.json');
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 19) + (() => { const o = -d.getTimezoneOffset(), s = o >= 0 ? '+' : '-'; return s + String(Math.floor(Math.abs(o) / 60)).padStart(2, '0') + ':' + String(Math.abs(o) % 60).padStart(2, '0'); })();
const yt = async (r, p) => { const u = new URL('https://www.googleapis.com/youtube/v3/' + r); for (const [k, v] of Object.entries({...p, key: clave})) u.searchParams.set(k, v); const j = await (await fetch(u)).json(); if (j.error) throw new Error(j.error.message); return j; };
const seg = (t) => { const m = String(t).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };
const mediana = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
const avisa = (txt) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(AQUI, 'aviso.ps1'), '-Texto', txt]);

(async () => {
  const ahora = new Date();
  const leeCon = () => JSON.parse(fs.readFileSync(path.join(AQUI, 'contenido.json'), 'utf8')).rows.filter((r) => r.plataforma === 'YouTube');
  let con = leeCon();
  /* Todas las subidas (de 50 en 50): sirven para el contador en directo y para vigilar las de las últimas 48 h. */
  const ids = []; let pag;
  do { const l = await yt('playlistItems', {part: 'contentDetails', playlistId: 'UU' + CANAL.slice(2), maxResults: 50, ...(pag ? {pageToken: pag} : {})}); ids.push(...l.items.map((i) => i.contentDetails.videoId)); pag = l.nextPageToken; } while (pag);
  const todos = [];
  for (let i = 0; i < ids.length; i += 50) todos.push(...(await yt('videos', {part: 'snippet,statistics,contentDetails,status', id: ids.slice(i, i + 50).join(',')})).items);
  const subs = +(await yt('channels', {part: 'statistics', id: CANAL})).items[0].statistics.subscriberCount;
  const sumaPub = todos.filter((v) => v.status.privacyStatus === 'public').reduce((a, v) => a + +(v.statistics.viewCount || 0), 0);
  /* Lectura completa (lectura_api.js) si hay un vídeo publicado que aún no está en el panel o si la última tiene más de 50 minutos (o sea, cada hora):
     así el vídeo nuevo aparece en menos de una hora y todas las cifras se renuevan cada hora. */
  const enPanel = (vid) => con.some((x) => String(x.url || '').includes(vid));
  const nuevos = todos.filter((v) => v.status.privacyStatus === 'public' && !enPanel(v.id));
  let est0 = {}; try { est0 = JSON.parse(fs.readFileSync(path.join(AQUI, 'estado.json'), 'utf8')); } catch (e) {}
  let completa = false;
  if (nuevos.length || !est0.actualizado || ahora - new Date(est0.actualizado) > 50 * 6e4) {
    try {
      const sal = execFileSync(process.execPath, [path.join(AQUI, 'lectura_api.js')], {encoding: 'utf8', timeout: 300000});
      completa = true; con = leeCon();
      console.log('LECTURA COMPLETA' + (nuevos.length ? ' (vídeo nuevo: ' + nuevos.map((v) => v.id).join(' ') + ')' : '') + ': ' + sal.trim().split(/\r?\n/)[0]);
    } catch (e) { console.log('LECTURA COMPLETA ERROR: ' + String(e.stderr || e.message).trim().slice(0, 300)); }
  }
  const F_HO = path.join(AQUI, 'horas.csv');
  if (!completa && fs.existsSync(F_HO)) fs.appendFileSync(F_HO, iso(ahora) + ',YouTube,suscriptores_totales,' + subs + '\n' + iso(ahora) + ',YouTube,visualizaciones_publicas,' + sumaPub + '\n', 'utf8');
  const vids = todos
    .map((v) => ({vid: v.id, titulo: v.snippet.title.replace(/\|\s*HISTORIAS\s+de\s+WHATSAPP/i, '').trim(), pub: new Date(v.snippet.publishedAt), vistas: +v.statistics.viewCount || 0, corto: seg(v.contentDetails.duration) <= 180, publico: v.status.privacyStatus === 'public'}))
    .filter((v) => v.publico && ahora - v.pub < 48 * 36e5);
  const idPanel = (vid) => { const r = con.find((x) => String(x.url || '').includes(vid)); return r ? r.id : 'yt-' + vid; };

  /* Guarda la lectura de esta hora. */
  /* Las horas que se guardaron con el identificador provisional (yt- + id de YouTube) pasan al del panel: una sola curva por vídeo. */
  const lineas = (fs.existsSync(F_H) ? fs.readFileSync(F_H, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean) : ['momento,id,visualizaciones'])
    .map((l, i) => { if (!i) return l; const p = l.split(','); const m = /^yt-([\w-]{11})$/.exec(p[1] || ''); if (m && idPanel(m[1]) !== p[1]) p[1] = idPanel(m[1]); return p.join(','); });
  for (const v of vids) lineas.push(iso(ahora) + ',' + idPanel(v.vid) + ',' + v.vistas);
  fs.writeFileSync(F_H, lineas.join('\n') + '\n', 'utf8');

  /* Curvas de los vídeos anteriores: visualizaciones a cada edad (horas desde su publicación). */
  const pubDe = new Map(con.filter((r) => r.publicado && r.hora).map((r) => [r.id, {t: new Date(r.publicado + 'T' + r.hora + ':00'), corto: r.formato === 'Corto'}]));
  for (const v of vids) pubDe.set(idPanel(v.vid), {t: v.pub, corto: v.corto});
  const curvas = new Map();
  for (const l of lineas.slice(1)) {
    const [m, id, vv] = l.split(','); const p = pubDe.get(id); if (!p) continue;
    const edad = (new Date(m) - p.t) / 36e5; if (edad < 0) continue;
    if (!curvas.has(id)) curvas.set(id, {corto: p.corto, pts: []});
    curvas.get(id).pts.push([edad, +vv]);
  }
  const a = (pts, h) => { pts.sort((x, y) => x[0] - y[0]); if (!pts.length || h < pts[0][0] * 0.5 || h > pts[pts.length - 1][0]) return null;
    let p0 = [0, 0]; for (const p of pts) { if (p[0] >= h) return p0[1] + (p[1] - p0[1]) * (h - p0[0]) / Math.max(1e-6, p[0] - p0[0]); p0 = p; } return null; };

  const est = fs.existsSync(F_EST) ? JSON.parse(fs.readFileSync(F_EST, 'utf8')) : {};
  for (const v of vids) {
    const id = idPanel(v.vid), edad = (ahora - v.pub) / 36e5;
    if (edad < 1) continue;
    const base = [...curvas].filter(([k, c]) => k !== id && c.corto === v.corto).map(([, c]) => a(c.pts, edad)).filter((x) => x > 0);
    if (base.length < 3) continue;
    const normal = mediana(base), x = v.vistas / normal, h = Math.round(edad);
    const nombre = v.corto ? 'Short' : 'vídeo';
    est[v.vid] = est[v.vid] || {};
    if (x >= 2 && !est[v.vid].arriba) {
      avisa('🚀 «' + v.titulo + '» va ' + x.toLocaleString('es-ES', {maximumFractionDigits: 1}) + '× lo normal de un ' + nombre + ' a las ' + h + ' h (' + v.vistas.toLocaleString('es-ES') + ' visualizaciones). Súbelo a Facebook e Instagram.');
      est[v.vid].arriba = iso(ahora);
    } else if (x <= 0.4 && edad >= 2 && edad <= 12 && !est[v.vid].abajo) {
      avisa('⚠️ «' + v.titulo + '» va flojo: ' + v.vistas.toLocaleString('es-ES') + ' visualizaciones a las ' + h + ' h; lo normal es ' + Math.round(normal).toLocaleString('es-ES') + '. Prueba otra miniatura o título.');
      est[v.vid].abajo = iso(ahora);
    }
  }
  fs.mkdirSync(path.dirname(F_EST), {recursive: true});
  fs.writeFileSync(F_EST, JSON.stringify(est, null, 1), 'utf8');
  /* Facebook: cada hora, cuánto lleva cada vídeo de menos de 7 días, para su trayectoria en el panel. */
  try {
    const cl = JSON.parse(fs.readFileSync(path.join(RAIZ, 'claves.local.json'), 'utf8'));
    if (cl.meta_page_token) {
      const todo = JSON.parse(fs.readFileSync(path.join(AQUI, 'contenido.json'), 'utf8')).rows;
      const fb = todo.filter((r) => r.plataforma === 'Facebook' && r.content_id && r.publicado && /^[\w-]+$/.test(String(r.id)) && ahora - new Date(r.publicado + 'T' + (r.hora || '12:00') + ':00') < 7 * 864e5);
      const metrica = async (id, m) => {
        const u = new URL('https://graph.facebook.com/v23.0/' + id + '/video_insights');
        u.searchParams.set('metric', m); u.searchParams.set('access_token', cl.meta_page_token);
        const j = await (await fetch(u)).json().catch(() => ({}));
        const d = (j.data || [])[0];
        return d && d.values && d.values[0] ? +d.values[0].value || 0 : 0;
      };
      const filas = [];
      for (const r of fb) {
        const v = (await metrica(r.content_id, 'blue_reels_play_count')) || (await metrica(r.content_id, 'total_video_views'));
        if (v > 0) filas.push(iso(ahora) + ',' + r.id + ',' + v);
      }
      if (filas.length) fs.appendFileSync(F_H, filas.join('\n') + '\n', 'utf8');
      console.log('FACEBOOK: ' + filas.length + ' de ' + fb.length + ' vídeos leídos.');
    }
  } catch (e) { console.log('FACEBOOK ERROR: ' + e.message); }
  try {
    const e = JSON.parse(fs.readFileSync(path.join(AQUI, 'estado.json'), 'utf8'));
    if (!e.privado || ahora - new Date(e.privado) > 3 * 36e5) console.log(execFileSync(process.execPath, [path.join(AQUI, 'lectura_yta.js')], {encoding: 'utf8', timeout: 240000}).trim().split(/\r?\n/).pop());
  } catch (e) { console.log('STUDIO ERROR: ' + e.message.split('\n')[0]); }
  try { console.log(execFileSync(process.execPath, [path.join(AQUI, 'comprueba_envio.js'), 'vigila'], {encoding: 'utf8', timeout: 90000}).trim()); } catch (e) { console.log('ENVÍO ERROR: ' + e.message.split('\n')[0]); }
  console.log('VIGILA OK: ' + vids.length + ' vídeos de las últimas 48 h.');
})().catch((e) => { console.error('VIGILA ERROR: ' + e.message); try { execFileSync(process.execPath, [path.join(AQUI, 'comprueba_envio.js'), 'vigila'], {timeout: 90000}); } catch (x) {} process.exit(1); });
