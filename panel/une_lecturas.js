// Une en los archivos del panel lo que el recolector dejó en lecturas\pendientes.jsonl y apunta el historial por pieza.
// Uso:  node une_lecturas.js            → une las lecturas pendientes y guarda una instantánea de las piezas de YouTube
//       node une_lecturas.js --plan N   → además dice qué publicaciones de Meta conviene abrir ahora (hasta N; por defecto 6)
// Qué toca (contenido.json ya NO se edita a mano: lo mantiene este programa):
//   contenido.json    · Filas de Facebook e Instagram: crea las que falten y actualiza cifras, "content_id" y el objeto "meta"
//                       (detalle por plataforma: curva desde que se publicó, franja habitual, retención, audiencia).
//                     · Filas de YouTube: con lecturas\tabla_publica.txt (la salida de __wtc.tabla(), una línea por pieza)
//                       actualiza visualizaciones, me gusta, comentarios, día y hora, y crea las piezas nuevas; con las
//                       lecturas "studio-video" sustituye el objeto "studio" de cada vídeo.
//   diario.csv        series diarias de YouTube (lectura "studio-dias").
//   programadas.json  publicaciones programadas en YouTube Studio y en Meta (para el calendario del panel).
//   piezas_horas.csv  (momento,id,visualizaciones) una fila por pieza de YouTube y ejecución: con ellas el panel dibuja
//                     la curva de cada vídeo. Las de Meta no hacen falta: su curva ya viene de Meta.
// Lo leído viene de páginas web: aquí solo se aceptan números, fechas y textos cortos con la forma esperada.
const fs = require('fs');
const path = require('path');
const AQUI = __dirname;
const F_CONTENIDO = path.join(AQUI, 'contenido.json');
const F_PENDIENTES = path.join(AQUI, 'lecturas', 'pendientes.jsonl');
const F_ULTIMA = path.join(AQUI, 'lecturas', 'ultima.jsonl');
const F_HISTORIAL = path.join(AQUI, 'piezas_horas.csv');
const args = process.argv.slice(2);
const conPlan = args.includes('--plan');
const cuantas = Math.max(1, Math.min(15, parseInt(args[args.indexOf('--plan') + 1], 10) || 6));

const num = (x) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null);
const ent = (x) => (num(x) == null ? null : Math.round(x));
const txt = (x, n) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : null);
const esFecha = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
const esHora = (x) => typeof x === 'string' && /^\d{2}:\d{2}$/.test(x);
const esCid = (x) => typeof x === 'string' && /^\d{8,24}$/.test(x);
const lista = (x, max) => (Array.isArray(x) ? x.slice(0, max) : []);
const sinTildes = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const clave = (t) => sinTildes(limpiaTitulo(t)).replace(/[^a-z0-9]+/g, '');
function limpiaTitulo(t) {
  return String(t || '').replace(/\|\s*HISTORIAS\s+de\s+WHATSAPP/gi, ' ').replace(/#[\p{L}\p{N}_]+/gu, ' ').replace(/\s*\|\s*$/g, '').replace(/\s+/g, ' ').replace(/\s*\|\s*$/g, '').trim();
}
const PAISES = {Mexico: 'México', Peru: 'Perú', Brazil: 'Brasil', Spain: 'España', 'United States': 'Estados Unidos', 'Dominican Republic': 'República Dominicana', Panama: 'Panamá',
  'United Kingdom': 'Reino Unido', Germany: 'Alemania', France: 'Francia', Italy: 'Italia', Canada: 'Canadá', Japan: 'Japón', Philippines: 'Filipinas', 'El Salvador': 'El Salvador'};

function leeJson(f, defecto) { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch (e) { return defecto; } }
const contenido = leeJson(F_CONTENIDO, null);
if (!contenido || !Array.isArray(contenido.rows)) { console.log('ERROR: no puedo leer contenido.json; no cambio nada.'); process.exit(1); }
const filas = contenido.rows;
const avisos = [];
let cambios = 0;

/* ---------- lecturas pendientes ---------- */
let lecturas = [];
if (fs.existsSync(F_PENDIENTES)) {
  for (const linea of fs.readFileSync(F_PENDIENTES, 'utf8').split('\n')) {
    if (!linea.trim()) continue;
    try { const a = JSON.parse(linea); if (Array.isArray(a)) lecturas.push(...a.filter((x) => x && typeof x === 'object')); } catch (e) { avisos.push('una línea de pendientes.jsonl no es JSON válido: la ignoro'); }
  }
}
const listas = lecturas.filter((x) => x.tipo === 'meta-lista');
const piezas = lecturas.filter((x) => x.tipo === 'meta-pieza' && esCid(x.cid));
const PREFIJO = {Facebook: 'fb-', Instagram: 'ig-'};
const minutos = (h) => (esHora(h) ? +h.slice(0, 2) * 60 + +h.slice(3) : null);

function buscaFila(plat, p) {
  let f = filas.find((r) => r.plataforma === plat && r.content_id === p.cid);
  if (f) return f;
  const libres = filas.filter((r) => r.plataforma === plat && !r.content_id);
  f = libres.find((r) => r.publicado === p.publicado && minutos(r.hora) != null && minutos(p.hora) != null && Math.abs(minutos(r.hora) - minutos(p.hora)) <= 15);
  if (f) return f;
  return libres.find((r) => mismoTitulo(r.titulo, p.titulo)) || null;
}
/* Dos títulos son la misma historia si, sin hashtags, tildes ni signos, coinciden casi enteros desde el principio.
   (Muchos títulos del canal empiezan igual: «NUNCA contestes si te escribe…», así que un prefijo corto no vale.) */
function mismoTitulo(a, b) {
  const x = clave(a), y = clave(b), corto = Math.min(x.length, y.length);
  if (corto < 8) return false;
  let i = 0;
  while (i < corto && x[i] === y[i]) i++;
  return i >= corto * 0.85;
}
function idNuevo(plat, titulo) {
  /* Si la misma historia ya existe en otra plataforma, se usa su mismo nombre corto (yt-ciego, fb-ciego, ig-ciego). */
  const gemela = filas.find((r) => r.plataforma !== plat && mismoTitulo(r.titulo, titulo));
  let corto = gemela ? String(gemela.id).replace(/^[a-z]+-/, '') : '';
  if (!corto) {
    const VACIAS = new Set(['nunca', 'cuando', 'como', 'para', 'pero', 'esta', 'este', 'tiene', 'sobre', 'desde', 'historias', 'whatsapp', 'escribe', 'contestes', 'respondas', 'abras']);
    corto = sinTildes(limpiaTitulo(titulo)).replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter((w) => w.length >= 4 && !VACIAS.has(w)).slice(0, 2).join('-') || 'pieza';
  }
  const pre = plat === 'YouTube' ? 'yt-' : PREFIJO[plat];
  let id = pre + corto, n = 2;
  while (filas.some((r) => r.id === id)) id = pre + corto + '-' + n++;
  return id;
}
const formatoDe = (dur, titulo, anterior) => (dur != null ? (dur >= 120 ? 'Largo' : 'Corto') : anterior || (/HISTORIAS\s+de\s+WHATSAPP/i.test(titulo || '') ? 'Largo' : titulo ? 'Corto' : 'Sin clasificar'));

for (const l of listas) {
  for (const p of lista(l.piezas, 60)) {
    if (!p || !esCid(p.cid) || !esFecha(p.publicado)) continue;
    const titulo = txt(p.titulo, 200);
    const dur = ent(p.duracion_seg);
    /* Fuera lo que no es una pieza de contenido: cambios de foto de perfil o de portada y publicaciones sin vídeo. */
    if (dur == null || /\bha (actualizado|cambiado)\b|updated (his|her|their|its) (profile|cover)/i.test(titulo || '')) continue;
    const plats = lista(p.plataformas, 2).filter((x) => PREFIJO[x]);
    const cruzada = plats.length > 1;
    for (const plat of plats) {
      let f = buscaFila(plat, {...p, titulo});
      if (!f) {
        f = {id: idNuevo(plat, titulo), plataforma: plat, titulo: limpiaTitulo(titulo) || '(publicación sin título)', formato: formatoDe(dur, titulo), periodo: 'Desde su publicación', publicado: p.publicado, hora: esHora(p.hora) ? p.hora : null, visualizaciones: 0};
        filas.push(f);
        avisos.push('fila nueva: ' + f.id + ' («' + f.titulo.slice(0, 50) + '»). Si la misma historia existe en otra plataforma con otro nombre corto, cámbiale el id a mano.');
      }
      f.content_id = p.cid;
      f.cruzada = cruzada;
      f.formato = formatoDe(dur, titulo, f.formato);
      if (!f.publicado) f.publicado = p.publicado;
      if (!f.hora && esHora(p.hora)) f.hora = p.hora;
      const m = (f.meta = f.meta && typeof f.meta === 'object' ? f.meta : {});
      m.duracion_seg = dur;
      m.leido_lista = txt(l.leido, 30);
      if (!cruzada) {
        /* Una sola plataforma: las cifras de la lista son las suyas. En las cruzadas vienen sumadas y hay que esperar al detalle. */
        if (ent(p.visualizaciones) != null) f.visualizaciones = ent(p.visualizaciones);
        for (const k of ['espectadores', 'alcance', 'interacciones', 'me_gusta', 'comentarios', 'compartidos', 'guardados', 'seguidores', 'duracion_media_seg', 'segundos_totales', 'repro_3s']) if (ent(p[k]) != null) m[k] = ent(p[k]);
      }
      cambios++;
    }
  }
}

function serieLimpia(o, claves, max) {
  if (!o || typeof o !== 'object') return null;
  const out = {};
  let n = null;
  for (const k of claves) {
    const a = lista(o[k], max).map((x) => (typeof x === 'number' && Number.isFinite(x) ? x : null));
    if (!a.length || a.includes(null) || (n != null && a.length !== n)) return null;
    n = a.length;
    out[k] = a;
  }
  return out;
}
for (const z of piezas) {
  const delCid = filas.filter((r) => r.content_id === z.cid);
  for (const [nombre, parte] of Object.entries(z.plataformas || {})) {
    if (!parte || typeof parte !== 'object') continue;
    const f = nombre === 'unica' ? (delCid.length === 1 ? delCid[0] : null) : delCid.find((r) => r.plataforma === nombre);
    if (!f) { avisos.push('detalle de ' + z.cid + ' (' + nombre + ') sin fila a la que unirlo: lo dejo pasar'); continue; }
    const m = (f.meta = f.meta && typeof f.meta === 'object' ? f.meta : {});
    /* En las de una sola plataforma la lista ya dio estas cifras exactas (el detalle redondea las grandes: «43,1 mil»): no se pisan. */
    const yaExacta = (k) => !f.cruzada && m.leido_lista && ent(m[k]) != null;
    for (const k of ['espectadores', 'interacciones', 'me_gusta', 'comentarios', 'compartidos', 'guardados', 'seguidores', 'duracion_media_seg', 'segundos_totales', 'audiencia_base']) if (ent(parte[k]) != null && !yaExacta(k)) m[k] = ent(parte[k]);
    const curva = serieLimpia(parte.curva, ['t', 'v'], 40);
    if (curva) m.curva = curva;
    const habitual = serieLimpia(parte.habitual, ['t', 'p25', 'p75'], 40);
    if (habitual) m.habitual = habitual;
    const ret = serieLimpia(parte.retencion, ['s', 'r'], 40);
    if (ret) { const fin = Math.max(...ret.s) || 1; m.retencion = {p: ret.s.map((s) => Math.round((s / fin) * 1000) / 10), r: ret.r.map((x) => Math.max(0, Math.min(100, x)))}; }
    if (parte.sexo && num(parte.sexo.mujeres) != null && num(parte.sexo.hombres) != null) m.sexo = {mujeres: parte.sexo.mujeres, hombres: parte.sexo.hombres};
    const edades = lista(parte.edades, 8).filter((e) => e && /^\d{2}(-\d{2}|\+)$/.test(e.tramo) && num(e.mujeres) != null && num(e.hombres) != null).map((e) => ({tramo: e.tramo, mujeres: e.mujeres, hombres: e.hombres}));
    if (edades.length) m.edades = edades;
    const paises = lista(parte.paises, 6).filter((x) => x && txt(x.pais, 40) && (num(x.pct) != null || num(x.n) != null)).map((x) => { const n = txt(x.pais, 40); return num(x.pct) != null ? {pais: PAISES[n] || n, pct: x.pct} : {pais: PAISES[n] || n, n: ent(x.n)}; });
    if (paises.length) m.paises = paises;
    if (f.plataforma === 'Facebook') { const fu = lista(z.fuentes, 5).filter((x) => x && txt(x.fuente, 40) && num(x.pct) != null).map((x) => ({fuente: txt(x.fuente, 40), pct: x.pct})); if (fu.length) m.fuentes = fu; }
    /* Visualizaciones: en las cruzadas manda el detalle; en las demás, la lista (el detalle redondea las cifras grandes). */
    const v = ent(parte.visualizaciones), fin = curva ? curva.v[curva.v.length - 1] : null;
    const exacta = v != null && fin != null && v >= 10000 && v % 100 === 0 && Math.abs(fin - v) / v <= 0.03 ? Math.round(fin) : v;
    if (exacta != null && (f.cruzada || !(f.visualizaciones > 0))) f.visualizaciones = exacta;
    m.leido = txt(z.leido, 30);
    cambios++;
  }
}
/* ---------- fichas de vídeo de YouTube Studio (lectura_video_studio.js) ---------- */
const videos = lecturas.filter((x) => x.tipo === 'studio-video' && /^[\w-]{6,20}$/.test(String(x.id)));
const idDeUrl = (r) => String(r.url || '').split('/').pop().split('?')[0];
const numS = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
let fichas = 0;
for (const z of videos) {
  const f = filas.find((r) => r.plataforma === 'YouTube' && idDeUrl(r) === z.id);
  if (!f) { avisos.push('ficha de Studio del vídeo ' + z.id + ' sin fila de YouTube a la que unirla: la dejo pasar'); continue; }
  const s = {};
  if (txt(z.leido, 40)) s.leido = txt(z.leido, 40);
  for (const k of ['duracion_seg', 'visualizaciones', 'horas_visualizacion', 'suscriptores', 'visualizaciones_48h', 'impresiones', 'ctr_pct', 'duracion_media_seg', 'porcentaje_medio_visto', 'se_quedan_pct', 'deslizan_pct', 'me_gusta', 'me_gusta_pct']) if (numS(z[k]) != null) s[k] = z[k];
  if (txt(z.trafico_periodo, 60)) s.trafico_periodo = txt(z.trafico_periodo, 60);
  const tr = lista(z.trafico, 12).filter((t) => t && txt(t.fuente, 60) && numS(t.visualizaciones) != null).map((t) => ({fuente: txt(t.fuente, 60), visualizaciones: t.visualizaciones}));
  if (tr.length) s.trafico = tr;
  const es = lista(z.espectadores, 6).filter((t) => t && txt(t.tipo, 40) && numS(t.pct) != null).map((t) => ({tipo: txt(t.tipo, 40), pct: t.pct}));
  if (es.length) s.espectadores = es;
  const de = lista(z.demografia, 4).map((t) => txt(t, 40)).filter(Boolean);
  if (de.length) s.demografia = de;
  const pa = lista(z.paises, 8).filter((t) => t && txt(t.pais, 40) && numS(t.pct) != null).map((t) => ({pais: txt(t.pais, 40), pct: t.pct}));
  if (pa.length) s.paises = pa;
  if (s.visualizaciones == null) continue;
  f.studio = s;
  fichas++;
  cambios++;
}

/* ---------- tabla pública de YouTube: lecturas\tabla_publica.txt, tal como la devuelve __wtc.tabla() ---------- */
const F_TABLA = path.join(AQUI, 'lecturas', 'tabla_publica.txt');
let publicas = 0;
if (fs.existsSync(F_TABLA)) {
  const cifra = (s) => {
    s = String(s || '').replace(/\s/g, '');
    if (/^\d+$/.test(s)) return +s;
    const m = s.match(/^(\d+)(?:[.,](\d+))?(k|m|mil)$/i);
    return m ? Math.round(+(m[1] + '.' + (m[2] || '0')) * (m[3].toLowerCase() === 'm' ? 1e6 : 1e3)) : null;
  };
  for (const linea of fs.readFileSync(F_TABLA, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
    /* id ; formato ; título ; visualizaciones ; me gusta ; n.º comentarios ; fecha ; publicación (AAAA-MM-DD HH:MM) ; error */
    const c = linea.split(' ; ');
    if (c.length < 9 || !/^[\w-]{6,20}$/.test(c[0].trim())) continue;
    const vid = c[0].trim(), formato = /^(Largo|Corto)$/.test(c[1].trim()) ? c[1].trim() : null;
    const [vistas, likes, coms, , pub, error] = c.slice(-6).map((x) => x.trim());
    const titulo = c.slice(2, c.length - 6).join(' ; ').trim();
    if (error || cifra(vistas) == null) continue;
    let f = filas.find((r) => r.plataforma === 'YouTube' && idDeUrl(r) === vid);
    if (!f) {
      f = {id: idNuevo('YouTube', titulo), plataforma: 'YouTube', titulo: limpiaTitulo(titulo) || '(vídeo sin título)', formato: formato || 'Corto', periodo: 'Desde su publicación', publicado: null, hora: null, visualizaciones: 0, url: 'https://youtu.be/' + vid};
      filas.push(f);
      avisos.push('vídeo nuevo de YouTube: ' + f.id + ' («' + f.titulo.slice(0, 50) + '»). Si la misma historia ya está en Facebook o Instagram con otro nombre corto, iguala los id a mano.');
    }
    f.visualizaciones = cifra(vistas);
    if (cifra(likes) != null) f.me_gusta = cifra(likes);
    if (cifra(coms) != null) f.comentarios = cifra(coms);
    if (formato) f.formato = formato;
    const m = pub.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/);
    if (m) { f.publicado = m[1]; f.hora = m[2]; }
    publicas++;
    cambios++;
  }
  fs.renameSync(F_TABLA, path.join(AQUI, 'lecturas', 'tabla_publica.ultima.txt'));
}

/* Cifras que el panel busca en la propia fila (lista, comparador y chat). */
for (const f of filas) {
  if (!PREFIJO[f.plataforma] || !f.meta) continue;
  for (const k of ['me_gusta', 'comentarios', 'compartidos', 'guardados']) if (ent(f.meta[k]) != null) f[k] = ent(f.meta[k]);
}

if (cambios) fs.writeFileSync(F_CONTENIDO, JSON.stringify(contenido, null, 1) + '\n', 'utf8');

/* ---------- instantánea de las piezas de YouTube ---------- */
const ahora = new Date();
const iso = (d) => { const z = -d.getTimezoneOffset(), p = (n) => String(Math.abs(n)).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + (z >= 0 ? '+' : '-') + p(Math.floor(Math.abs(z) / 60)) + ':' + p(Math.abs(z) % 60); };
let hist = [];
if (fs.existsSync(F_HISTORIAL)) {
  hist = fs.readFileSync(F_HISTORIAL, 'utf8').replace(/^﻿/, '').split(/\r?\n/).slice(1).map((l) => l.split(',')).filter((c) => c.length === 3 && !Number.isNaN(Date.parse(c[0])) && /^\d+$/.test(c[2])).map((c) => ({t: Date.parse(c[0]), momento: c[0], id: c[1], v: +c[2]}));
}
const ultimo = new Map();
for (const h of hist) if (!ultimo.has(h.id) || ultimo.get(h.id).t < h.t) ultimo.set(h.id, h);
let nuevas = 0;
for (const f of filas) {
  if (f.plataforma !== 'YouTube' || !(f.visualizaciones >= 0) || !/^[\w-]+$/.test(String(f.id))) continue;
  const u = ultimo.get(f.id);
  if (u && ahora.getTime() - u.t < 50 * 60000) continue;
  hist.push({t: ahora.getTime(), momento: iso(ahora), id: f.id, v: Math.round(f.visualizaciones)});
  nuevas++;
}
/* Se guardan 60 días; lo que tiene más de 10 días se aclara a una lectura por pieza y día. */
const limite = ahora.getTime() - 60 * 864e5, denso = ahora.getTime() - 10 * 864e5, visto = new Set();
hist = hist.filter((h) => h.t >= limite).sort((a, b) => b.t - a.t).filter((h) => { if (h.t >= denso) return true; const k = h.id + '|' + h.momento.slice(0, 10); if (visto.has(k)) return false; visto.add(k); return true; }).sort((a, b) => a.t - b.t);
if (nuevas || !fs.existsSync(F_HISTORIAL)) fs.writeFileSync(F_HISTORIAL, 'momento,id,visualizaciones\n' + hist.map((h) => h.momento + ',' + h.id + ',' + h.v).join('\n') + '\n', 'utf8');

/* ---------- series diarias de YouTube (modo avanzado de Studio) → diario.csv ---------- */
const F_DIARIO = path.join(AQUI, 'diario.csv');
const dias = lecturas.filter((x) => x.tipo === 'studio-dias').flatMap((x) => lista(x.dias, 120)).filter((d) => d && esFecha(d.fecha));
let diasPuestos = 0;
if (dias.length && fs.existsSync(F_DIARIO)) {
  const lineas = fs.readFileSync(F_DIARIO, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const mapa = new Map(lineas.slice(1).map((l) => { const c = l.split(','); return [c.slice(0, 3).join(','), c[3]]; }));
  for (const d of dias) {
    for (const k of ['visualizaciones', 'horas_visualizacion', 'suscriptores_netos']) {
      /* Los suscriptores netos de un día pueden ser negativos. */
      if (typeof d[k] !== 'number' || !Number.isFinite(d[k])) continue;
      mapa.set(d.fecha + ',YouTube,' + k, String(Math.round(d[k] * 10) / 10));
    }
    diasPuestos++;
  }
  fs.writeFileSync(F_DIARIO, lineas[0] + '\n' + [...mapa.entries()].map(([k, v]) => k + ',' + v).sort().join('\n') + '\n', 'utf8');
}

/* ---------- publicaciones programadas en las plataformas → programadas.json (calendario del panel) ---------- */
const F_PROG = path.join(AQUI, 'programadas.json');
const progYt = lecturas.filter((x) => x.tipo === 'studio-programados' && (x.formato === 'Corto' || x.formato === 'Largo'));
const progMeta = lecturas.filter((x) => x.tipo === 'meta-programadas');
let programadas = null;
if (progYt.length || progMeta.length) {
  const previo = leeJson(F_PROG, {rows: []});
  let rows = Array.isArray(previo.rows) ? previo.rows.filter((r) => r && typeof r === 'object') : [];
  /* Cada lectura sustituye lo que había de su origen: lo que ya no sale programado es que se publicó o se quitó. */
  for (const z of progYt) {
    rows = rows.filter((r) => !(r.origen === 'YouTube Studio' && r.formato === z.formato));
    for (const p of lista(z.piezas, 50)) {
      if (p && /^[\w-]{6,20}$/.test(String(p.id)) && esFecha(p.fecha)) rows.push({id: 'prog-yt-' + p.id, plataformas: ['YouTube'], titulo: limpiaTitulo(txt(p.titulo, 200)) || '(sin título)', fecha: p.fecha, hora: null, formato: z.formato, origen: 'YouTube Studio'});
    }
  }
  for (const z of progMeta) {
    rows = rows.filter((r) => r.origen !== 'Meta Business Suite');
    for (const p of lista(z.piezas, 50)) {
      if (!p || !esCid(p.cid) || !esFecha(p.fecha)) continue;
      const plats = lista(p.plataformas, 2).filter((x) => PREFIJO[x]), dur = ent(p.duracion_seg);
      if (plats.length) rows.push({id: 'prog-meta-' + p.cid, plataformas: plats, titulo: limpiaTitulo(txt(p.titulo, 200)) || '(sin título)', fecha: p.fecha, hora: esHora(p.hora) ? p.hora : null, formato: dur != null ? (dur >= 120 ? 'Largo' : 'Corto') : null, origen: 'Meta Business Suite'});
    }
  }
  const ayer = iso(new Date(ahora.getTime() - 864e5)).slice(0, 10);
  rows = rows.filter((r) => esFecha(r.fecha) && r.fecha >= ayer).sort((a, b) => (a.fecha + (a.hora || '')).localeCompare(b.fecha + (b.hora || '')));
  fs.writeFileSync(F_PROG, JSON.stringify({leido: iso(ahora), rows}, null, 1) + '\n', 'utf8');
  programadas = rows.length;
}

/* Las lecturas ya unidas se guardan aparte por si hay que revisarlas y se vacía la cola. */
if (fs.existsSync(F_PENDIENTES)) { if (lecturas.length) fs.copyFileSync(F_PENDIENTES, F_ULTIMA); fs.unlinkSync(F_PENDIENTES); }

/* ---------- resumen y plan ---------- */
const meta = filas.filter((r) => PREFIJO[r.plataforma]);
const yt = filas.filter((r) => r.plataforma === 'YouTube');
console.log('YouTube: ' + yt.length + ' piezas; suma de visualizaciones públicas ' + yt.reduce((a, r) => a + (Number(r.visualizaciones) || 0), 0) + (publicas ? ' (' + publicas + ' actualizadas con la tabla pública)' : ' (sin tabla pública nueva)') + '; fichas de Studio unidas: ' + fichas + '.');
console.log('Lecturas unidas: ' + listas.length + ' lista(s) y ' + piezas.length + ' detalle(s). Filas de Meta: ' + meta.length + ' (' + meta.filter((r) => r.meta && r.meta.curva).length + ' con detalle). Instantáneas de YouTube añadidas: ' + nuevas + '.'
  + (diasPuestos ? ' Días de YouTube puestos en diario.csv: ' + diasPuestos + '.' : '') + (programadas != null ? ' Publicaciones programadas ahora: ' + programadas + '.' : ''));
for (const a of avisos) console.log('AVISO: ' + a);
if (conPlan) {
  /* Orden: sin detalle todavía, publicadas hace 3 días o menos y, después, las de detalle más antiguo. Una publicación cruzada se abre una sola vez. */
  const vistos = new Set(), dias = (r) => (esFecha(r.publicado) ? (ahora.getTime() - Date.parse(r.publicado + 'T12:00:00')) / 864e5 : 99);
  const orden = meta.filter((r) => esCid(r.content_id)).map((r) => ({cid: r.content_id, peso: !(r.meta && r.meta.curva) ? 0 : dias(r) <= 3 ? 1 : 2, leido: Date.parse((r.meta && r.meta.leido) || 0) || 0}))
    .sort((a, b) => a.peso - b.peso || a.leido - b.leido).filter((x) => !vistos.has(x.cid) && vistos.add(x.cid)).slice(0, cuantas);
  console.log('ABRIR: ' + (orden.map((x) => x.cid).join(' ') || '(ninguna)'));
}
