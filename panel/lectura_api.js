// Lectura diaria SIN navegador y sin Claude: cifras públicas de YouTube por la API (YouTube Data API v3).
// Uso:  node lectura_api.js
// La clave se lee de Estadisticas\claves.local.json ({"youtube": "AIza..."}), que NO se publica.
// Hace lo que antes hacía el paso A de la tarea: suscriptores, y por vídeo visualizaciones, me gusta, comentarios,
// día y hora; escribe lecturas\tabla_publica.txt y llama a une_lecturas.js, y apunta horas.csv, historial.csv y estado.json.
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');
const AQUI = __dirname, RAIZ = path.join(AQUI, '..');
const CANAL = 'UCAM8GF6FxY5L50XMA1Pnukw';
const clave = JSON.parse(fs.readFileSync(path.join(RAIZ, 'claves.local.json'), 'utf8')).youtube;
const api = async (ruta, q) => {
  const r = await fetch('https://www.googleapis.com/youtube/v3/' + ruta + '?' + new URLSearchParams({...q, key: clave}));
  const j = await r.json();
  if (!r.ok) throw new Error(ruta + ': ' + (j.error && j.error.message));
  return j;
};
const dos = (n) => String(n).padStart(2, '0');
const local = (d) => d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()) + ' ' + dos(d.getHours()) + ':' + dos(d.getMinutes());
const iso = (d) => { const z = -d.getTimezoneOffset(); return local(d).replace(' ', 'T') + ':' + dos(d.getSeconds()) + (z >= 0 ? '+' : '-') + dos(Math.floor(Math.abs(z) / 60)) + ':' + dos(Math.abs(z) % 60); };
const segundos = (p) => { const m = String(p).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) || []; return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0); };

/* Una sola lectura a la vez: si ya hay otra en marcha, se espera a que acabe y se aprovecha su resultado. */
const CERROJO = path.join(AQUI, 'lecturas', 'leyendo.lock');
const ocupado = () => { try { return Date.now() - fs.statSync(CERROJO).mtimeMs < 5 * 6e4; } catch (e) { return false; } };
(async () => {
  if (ocupado()) {
    for (let i = 0; i < 80 && ocupado(); i++) await new Promise((ok) => setTimeout(ok, 3000));
    console.log('OK: se ha aprovechado otra lectura que ya estaba en marcha.'); return;
  }
  fs.mkdirSync(path.dirname(CERROJO), {recursive: true}); fs.writeFileSync(CERROJO, String(process.pid));
  process.on('exit', () => { try { fs.unlinkSync(CERROJO); } catch (e) {} });
  const ahora = new Date();
  const canal = (await api('channels', {part: 'statistics', id: CANAL})).items[0].statistics;
  const subs = +canal.subscriberCount;
  /* Todos los vídeos subidos (la lista de subidas del canal), de 50 en 50. */
  const ids = [];
  let pagina;
  do {
    const r = await api('playlistItems', {part: 'contentDetails', playlistId: 'UU' + CANAL.slice(2), maxResults: 50, ...(pagina ? {pageToken: pagina} : {})});
    ids.push(...r.items.map((i) => i.contentDetails.videoId));
    pagina = r.nextPageToken;
  } while (pagina);
  const videos = [];
  for (let i = 0; i < ids.length; i += 50) videos.push(...(await api('videos', {part: 'snippet,statistics,contentDetails,status', id: ids.slice(i, i + 50).join(',')})).items);
  /* Solo lo ya publicado (lo programado sigue en privado hasta su hora). */
  const pub = videos.filter((v) => v.status.privacyStatus === 'public');
  const lineas = pub.map((v) => [v.id, segundos(v.contentDetails.duration) <= 180 ? 'Corto' : 'Largo', v.snippet.title.replace(/\s*;\s*/g, ', ').replace(/\s+/g, ' '),
    v.statistics.viewCount || 0, v.statistics.likeCount || '', v.statistics.commentCount || '', '', local(new Date(v.snippet.publishedAt)), ''].join(' ; '));
  fs.mkdirSync(path.join(AQUI, 'lecturas'), {recursive: true});
  fs.writeFileSync(path.join(AQUI, 'lecturas', 'tabla_publica.txt'), lineas.join('\n') + '\n', 'utf8');
  const salida = execFileSync(process.execPath, [path.join(AQUI, 'une_lecturas.js')], {encoding: 'utf8'});
  /* Los vídeos privados, programados u ocultos no se muestran nunca: se quitan del contenido. */
  const publicos = new Set(pub.map((v) => v.id)), fC = path.join(AQUI, 'contenido.json'), con = JSON.parse(fs.readFileSync(fC, 'utf8'));
  const antes = con.rows.length;
  con.rows = con.rows.filter((r) => { if (r.plataforma !== 'YouTube') return true; const m = String(r.url || '').match(/(?:youtu\.be\/|v=|shorts\/)([\w-]{6,20})/); return !m || publicos.has(m[1]); });
  if (con.rows.length !== antes) fs.writeFileSync(fC, JSON.stringify(con, null, 1) + '\n', 'utf8');
  const suma = pub.reduce((a, v) => a + +(v.statistics.viewCount || 0), 0);

  /* horas.csv: una fila de suscriptores y otra de visualizaciones públicas; se borran las de más de 30 días. */
  const fH = path.join(AQUI, 'horas.csv'), limite = ahora.getTime() - 30 * 864e5;
  const h = fs.readFileSync(fH, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const cuerpo = h.slice(1).filter((l) => Date.parse(l.split(',')[0]) >= limite);
  cuerpo.push(iso(ahora) + ',YouTube,suscriptores_totales,' + subs, iso(ahora) + ',YouTube,visualizaciones_publicas,' + suma);
  fs.writeFileSync(fH, h[0] + '\n' + cuerpo.join('\n') + '\n', 'utf8');

  /* historial.csv: una fila por métrica y día (se sustituye la de hoy). */
  const fHi = path.join(RAIZ, 'historial.csv'), hoy = local(ahora).slice(0, 10);
  const hi = fs.readFileSync(fHi, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const resto = hi.slice(1).filter((l) => !(l.startsWith(hoy) && l.includes(',YouTube,suscriptores_totales,actual,')));
  resto.push(iso(ahora) + ',YouTube,suscriptores_totales,actual,' + subs);
  fs.writeFileSync(fHi, hi[0] + '\n' + resto.join('\n') + '\n', 'utf8');

  /* estado.json: la lectura pública es de ahora; lo privado conserva su fecha. */
  const fE = path.join(AQUI, 'estado.json');
  const e = JSON.parse(fs.readFileSync(fE, 'utf8'));
  e.actualizado = iso(ahora); e.publico = iso(ahora);
  fs.writeFileSync(fE, JSON.stringify(e, null, 2) + '\n', 'utf8');

  console.log('OK ' + iso(ahora) + ': ' + subs + ' suscriptores, ' + pub.length + ' vídeos publicados, ' + suma + ' visualizaciones.\n' + salida.trim());
  /* Facebook e Instagram con la API oficial de Meta, si ya hay token guardado. Un fallo de Meta no tumba la lectura de YouTube. */
  const cl = JSON.parse(fs.readFileSync(path.join(RAIZ, 'claves.local.json'), 'utf8'));
  if (cl.yt_refresh_token) {
    try { console.log(execFileSync(process.execPath, [path.join(AQUI, 'lectura_yta.js')], {encoding: 'utf8'}).trim()); }
    catch (e) { console.log('STUDIO ERROR: ' + String(e.stderr || e.message).trim().slice(0, 300)); }
  }
  if (cl.meta_page_token || cl.meta_token) {
    try { console.log(execFileSync(process.execPath, [path.join(AQUI, 'lectura_meta.js')], {encoding: 'utf8'}).trim()); }
    catch (e) { console.log('META ERROR: ' + String(e.stderr || e.message).trim().slice(0, 300)); }
  }
  /* Comentarios, destacados y logros. */
  try { console.log(execFileSync(process.execPath, [path.join(AQUI, 'lectura_textos.js')], {encoding: 'utf8', timeout: 90000}).trim()); }
  catch (e) { console.log('TEXTOS ERROR: ' + String(e.stderr || e.message).trim().slice(0, 300)); }
})().catch((e) => { console.error('ERROR: ' + e.message); process.exit(1); });
