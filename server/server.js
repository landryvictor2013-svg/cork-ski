// Serveur LOCAL (développement / tests) : fichiers statiques + API + relais temps réel imitant Supabase Realtime.
// En production : le jeu est sur Netlify, l'API est une fonction Netlify, la base et le temps réel sont sur Supabase.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { openPglite, openPostgres } from './db.js';
import { createApi } from './core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +process.env.PORT || 8080;
const DB_DIR = process.env.DB_DIR || path.join(ROOT, 'data', 'pg');
const dbp = process.env.DATABASE_URL ? openPostgres(process.env.DATABASE_URL) : (fs.mkdirSync(DB_DIR, { recursive: true }), openPglite(DB_DIR));
const api = createApi(() => dbp);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname), base = path.join(ROOT, 'public');
  if (p.startsWith('/vendor/three/')) { base = path.join(ROOT, 'node_modules', 'three'); p = p.slice(13); }
  else if (p === '/vendor/supabase.js') { base = path.join(ROOT, 'node_modules/@supabase/supabase-js/dist/umd'); p = '/supabase.js'; }
  else if (p.startsWith('/shared/')) { base = path.join(ROOT, 'shared'); p = p.slice(7); }
  if (p === '/') p = '/index.html';
  if (p === '/js/config.js') { res.writeHead(200, { 'Content-Type': MIME['.js'] }); return res.end(`window.CORK = { api: '', realtime: 'local' };\n`); }
  const file = path.normalize(path.join(base, p));
  if (!file.startsWith(base)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url);
  let raw = ''; for await (const c of req) { raw += c; if (raw.length > 400000) break; }
  let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch { /* vide */ }
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const r = await api(req.method, url.pathname, req.headers, body, ip, url.searchParams);
  res.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(r.body));
});

// Relais temps réel local : mêmes notions que Supabase Realtime (canaux, broadcast, présence)
const topics = new Map(); // topic -> Map(ws -> presence)
const wss = new WebSocketServer({ server, path: '/rt' });
const pres = (topic) => [...(topics.get(topic) || new Map()).values()];
const sendT = (topic, m, except) => { const s = JSON.stringify(m); for (const ws of (topics.get(topic) || new Map()).keys()) if (ws !== except && ws.readyState === 1) ws.send(s); };
wss.on('connection', (ws) => {
  const mine = new Set();
  ws.on('message', (d) => {
    let m; try { m = JSON.parse(d); } catch { return; }
    if (m.t === 'join') { if (!topics.has(m.topic)) topics.set(m.topic, new Map()); topics.get(m.topic).set(ws, m.presence || {}); mine.add(m.topic); ws.send(JSON.stringify({ t: 'joined', topic: m.topic })); sendT(m.topic, { t: 'presence', topic: m.topic, list: pres(m.topic) }); }
    if (m.t === 'track' && topics.get(m.topic)?.has(ws)) { topics.get(m.topic).set(ws, m.presence); sendT(m.topic, { t: 'presence', topic: m.topic, list: pres(m.topic) }); }
    if (m.t === 'leave') leave(m.topic);
    if (m.t === 'bc' && topics.get(m.topic)?.has(ws)) sendT(m.topic, { t: 'bc', topic: m.topic, event: m.event, payload: m.payload }, ws);
  });
  const leave = (t) => { const T = topics.get(t); if (!T) return; T.delete(ws); mine.delete(t); if (!T.size) topics.delete(t); else sendT(t, { t: 'presence', topic: t, list: pres(t) }); };
  ws.on('close', () => { for (const t of [...mine]) leave(t); });
});
server.listen(PORT, () => console.log(`Cork Ski en ligne sur http://localhost:${PORT}  (base : ${process.env.DATABASE_URL ? 'Postgres distant' : DB_DIR})`));
