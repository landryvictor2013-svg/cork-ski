// Suite de tests complète : physique, validation, API, classements, magasin, persistance, multijoueur.
// Lance un vrai serveur sur une base temporaire. Usage : npm test
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import WebSocket from 'ws';
import { simulateRun } from './bot.js';
import { getWorld, trackById, TRACKS } from '../shared/maps.js';
import { Skier, DT } from '../shared/physics.js';
import { scoreRun, trickName } from '../shared/tricks.js';
import { validateRun } from '../server/validate.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'corktest-'));
const PGPORT = 15432 + Math.floor(Math.random() * 1000);
// Base Postgres de test exposée sur le protocole réseau Postgres : le serveur l'utilise EXACTEMENT comme Supabase en production
const pg = await PGlite.create(path.join(TMP, 'pg'));
const pgsrv = new PGLiteSocketServer({ db: pg, port: PGPORT, host: '127.0.0.1' });
await pgsrv.start();
const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://localhost:${PORT}`;
let server;
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function test(name, fn) {
  const t0 = Date.now();
  try { await fn(); results.push([true, name]); console.log(`  ✔ ${name} (${Date.now() - t0} ms)`); }
  catch (e) { results.push([false, name]); console.log(`  ✘ ${name}\n     ${e.stack.split('\n').slice(0, 3).join('\n     ')}`); }
}
function startServer() {
  return new Promise((res, rej) => {
    server = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server/server.js')], { env: { ...process.env, PORT, DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PGPORT}/postgres?sslmode=disable`, PG_MAX: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout.on('data', (d) => { if (String(d).includes('en ligne')) res(); else process.stdout.write('[server] ' + d); });
    server.on('exit', (c, sig) => { if (c) console.log('[server] arrêt, code', c, sig); });
    server.stderr.on('data', (d) => process.stderr.write('[server] ' + d));
    setTimeout(() => rej(new Error('serveur non démarré')), 8000);
  });
}
async function stopServer() { server.kill(); await sleep(300); }
async function call(method, p, body, token) {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null);
  return { status: r.status, body: j };
}
const post = (p, b, t) => call('POST', p, b, t), get = (p, t) => call('GET', p, null, t);
const setCoins = (name, c) => pg.query('UPDATE players SET coins = $1 WHERE name = $2', [c, name]);

console.log('\n■ Physique');
await test('Saut sur une table : décollage, rotation, grab et réception propre', () => {
  const { log, evs } = simulateRun('park_slope', { startZ: 395, untilSec: 40, speedCap: 18 });
  const airs = log.events.filter((e) => e.type === 'air');
  assert.ok(evs.includes('takeoff'), 'décollage');
  assert.ok(airs.length >= 2, 'au moins deux sauts');
  assert.ok(airs.some((e) => e.spin >= 360 && e.grabs.length), '360 avec grab');
  assert.ok(airs.some((e) => e.land === 'perfect' || e.land === 'good'), 'réception propre');
});
await test('Mauvaise réception (sur-rotation) = chute', () => {
  const { log } = simulateRun('park_slope', { startZ: 495, untilSec: 18, speedCap: 18, spin: 450, grab: null });
  assert.ok(log.events.some((e) => e.type === 'air' && e.land === 'crash'), 'chute attendue');
});
await test('Backflip / Cork : rotations hors axe détectées et nommées', () => {
  const { log } = simulateRun('ba_giant', { startZ: 150, untilSec: 30, speedCap: 30, spin: 360, flip: true, grab: null });
  const air = log.events.find((e) => e.type === 'air' && e.flips >= 1);
  assert.ok(air, 'un flip réalisé');
  assert.ok(air.cork, 'cork (Maj + flip + spin)');
  assert.match(trickName(air), /Cork/);
});
await test('Grind sur box : entrée, glisse, sortie', () => {
  const { log } = simulateRun('park_slope', { offset: -22, untilSec: 12, speedCap: 12, spin: 0, grab: null });
  const g = log.events.find((e) => e.type === 'grind');
  assert.ok(g && g.len > 5 && !g.bail, 'grind de plus de 5 m');
});
await test('Collision : percuter un rail par le côté provoque une chute', () => {
  const { evs } = simulateRun('park_slope', { offset: 0, untilSec: 12, speedCap: 12, spin: 0, grab: null });
  assert.ok(evs.includes('crash'));
});
await test('Halfpipe : montée sur le mur, décollage et retour dans le pipe', () => {
  const w = getWorld('halfpipe'); const sk = new Skier(w); const ev = [];
  sk.on((t, d) => ev.push([t, d]));
  sk.reset(0, 80, Math.atan2(1, 0.5)); sk.vel = { x: 13.3, y: 0, z: 6.7 };
  for (let i = 0; i < 120 * 14; i++) sk.step({ steer: sk.state === 'air' && sk.air && Math.abs(sk.air.spin) < 95 ? 1 : 0 });
  const lands = ev.filter(([t, d]) => t === 'land' && d.quality !== 'crash');
  assert.ok(ev.filter(([t, d]) => t === 'takeoff' && d.mod === 'halfpipe').length >= 2, 'plusieurs airs de pipe');
  assert.ok(lands.length >= 2, 'réceptions dans le pipe');
});
await test('Course complète : 4 portes + arrivée sur la Piste des Écureuils', () => {
  const { log } = simulateRun('rc_verte', { speedCap: 26, spin: 0, grab: null, maxSec: 200 });
  assert.equal(log.cps.length, 4); assert.ok(log.finish > 30 && log.finish < 150, 'chrono ' + log.finish);
});
await test('Les arbres et bâtiments sont des obstacles solides', () => {
  const w = getWorld('freeride'); const t = w.trees[500]; const sk = new Skier(w); let crash = false;
  sk.on((e) => { if (e === 'crash') crash = true; });
  sk.reset(t.x, t.z - 6, 0); sk.vel = { x: 0, y: 0, z: 12 };
  for (let i = 0; i < 120; i++) sk.step({ steer: 0 });
  assert.ok(crash);
});

console.log('\n■ Score & validation (hors ligne)');
await test('Le score recalculé est déterministe et dépend des rotations, grabs, réception et combo', () => {
  const base = { type: 'air', t: 1, c: 0, air: 1.5, h: 3, spin: 360, flips: 0, fdir: 0, cork: false, sw: false, grabs: [], land: 'good' };
  const a = scoreRun([base]).score, b = scoreRun([{ ...base, spin: 720 }]).score, c = scoreRun([{ ...base, grabs: [['mute', 0.6]] }]).score, d = scoreRun([{ ...base, land: 'perfect' }]).score;
  assert.ok(b > a && c > a && d > a);
  const combo = scoreRun([base, { ...base, t: 3, spin: 540 }]).score, sep = scoreRun([base, { ...base, t: 3, c: 1, spin: 540 }]).score;
  assert.ok(combo > sep, 'le combo multiplie');
  assert.equal(scoreRun([{ ...base, land: 'crash' }]).score, 0);
});
await test('La validation rejette les rotations impossibles, durées trafiquées et grinds sans rail', () => {
  const w = getWorld('snowpark'), tr = w.tracks[1];
  const ok = { events: [{ type: 'air', t: 2, c: 0, air: 1.2, h: 2, spin: 540, flips: 0, fdir: 0, cork: false, sw: false, grabs: [], land: 'good' }], cps: [], dur: 10, dist: 100, maxSpeed: 15, finish: null, startT: null, missed: 0 };
  assert.ok(validateRun(ok, tr, w, 12).ok);
  assert.equal(validateRun({ ...ok, events: [{ ...ok.events[0], spin: 1800 }] }, tr, w, 12).ok, false);
  assert.equal(validateRun(ok, tr, w, 4).ok, false, 'durée > temps réel');
  const bw = getWorld('bigair');
  assert.equal(validateRun({ ...ok, events: [{ type: 'grind', t: 1, c: 0, dur: 1, len: 8, kind: 'rail', stance: 'parallel', sw: false, bail: false, spinIn: 0 }] }, bw.tracks[0], bw, 12).ok, false);
  assert.equal(validateRun({ ...ok, dist: 5000 }, tr, w, 12).ok, false);
});

console.log('\n■ Serveur, comptes, classements');
await startServer();
const P = {};
await test('Inscription, connexion, refus des doublons et mauvais mots de passe', async () => {
  for (const [n, c] of [['Alice', 'FR'], ['Bob', 'FR'], ['Chen', 'CN'], ['Dana', 'US']]) {
    const r = await post('/api/register', { name: n, password: 'password' + n, country: c, avatar: { icon: '⛷', color: '#ff0000' } });
    assert.equal(r.status, 200, JSON.stringify(r.body)); P[n] = r.body.token;
    assert.equal(r.body.profile.coins, 300);
  }
  assert.equal((await post('/api/register', { name: 'alice', password: 'xxxxxxx', country: 'FR' })).status, 409);
  assert.equal((await post('/api/login', { name: 'Alice', password: 'mauvais' })).status, 401);
  const l = await post('/api/login', { name: 'Alice', password: 'passwordAlice' }); assert.equal(l.status, 200);
  assert.equal((await get('/api/me')).status, 401);
});
await test('Piste verrouillée refusée selon le niveau', async () => {
  const r = await post('/api/run/start', { trackId: 'ba_giant', mode: 'freestyle' }, P.Alice);
  assert.equal(r.status, 403);
});
let aliceRun;
await test('Descente réelle simulée → validée, score recalculé serveur, coins & XP crédités', async () => {
  const st = await post('/api/run/start', { trackId: 'park_easy', mode: 'freestyle' }, P.Alice); assert.equal(st.status, 200);
  const { log } = simulateRun('park_easy', { untilSec: 9, speedCap: 16, offset: -8 });
  await sleep(log.dur * 1000 - 500);
  const r = await post('/api/run/submit', { runId: st.body.runId, log: { ...log } }, P.Alice);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.ok(r.body.accepted, r.body.reason);
  assert.equal(r.body.score, scoreRun(log.events).score);
  assert.ok(r.body.coins > 0 && r.body.xp > 0);
  aliceRun = { runId: st.body.runId, log };
});
await test('Re-soumission du même jeton refusée (409)', async () => {
  const r = await post('/api/run/submit', aliceRun, P.Alice); assert.equal(r.status, 409);
});
await test('Score falsifié (journal modifié) refusé', async () => {
  const st = await post('/api/run/start', { trackId: 'park_easy', mode: 'freestyle' }, P.Bob);
  await sleep(3500);
  const fake = { events: [{ type: 'air', t: 1, c: 0, air: 0.8, h: 2, spin: 1440, flips: 3, fdir: 'b', cork: true, sw: false, grabs: [], land: 'perfect' }], cps: [], dur: 3.2, dist: 30, maxSpeed: 12, finish: null, startT: null, missed: 0 };
  const r = await post('/api/run/submit', { runId: st.body.runId, log: fake }, P.Bob);
  assert.equal(r.body.accepted, false);
});
await test('Soumission plus longue que le temps réellement écoulé refusée', async () => {
  const st = await post('/api/run/start', { trackId: 'park_easy', mode: 'freestyle' }, P.Bob);
  const { log } = simulateRun('park_easy', { untilSec: 9, offset: -8 });
  const r = await post('/api/run/submit', { runId: st.body.runId, log }, P.Bob);
  assert.equal(r.body.accepted, false);
});
await test('Classement : rang, égalités (le premier arrivé gagne), pays, amis, recherche, pagination', async () => {
  // Bob et Chen font des descentes réelles ; Dana obtient exactement le même score que Bob plus tard
  const runs = {};
  for (const [n, off] of [['Bob', -8], ['Chen', 10]]) {
    const st = await post('/api/run/start', { trackId: 'park_easy', mode: 'freestyle' }, P[n]);
    runs[n] = { st, sim: simulateRun('park_easy', { untilSec: 9, offset: off, spin: n === 'Chen' ? 0 : 280, grab: n === 'Chen' ? null : 'mute' }) };
  }
  await sleep(9000);
  for (const n of ['Bob', 'Chen']) { const r = await post('/api/run/submit', { runId: runs[n].st.body.runId, log: runs[n].sim.log }, P[n]); assert.ok(r.body.accepted, n + ' ' + r.body.reason); }
  const stD = await post('/api/run/start', { trackId: 'park_easy', mode: 'freestyle' }, P.Dana);
  await sleep(9000);
  const rd = await post('/api/run/submit', { runId: stD.body.runId, log: runs.Bob.sim.log }, P.Dana); assert.ok(rd.body.accepted);
  const lb = (await get('/api/lb?track=park_easy&board=score&scope=global&period=all', P.Dana)).body;
  const names = lb.entries.map((e) => e.name);
  assert.ok(names.indexOf('Bob') < names.indexOf('Dana'), 'égalité : Bob (antérieur) devant Dana');
  assert.equal(lb.me.name, 'Dana'); assert.ok(lb.around.length >= 2);
  for (let i = 1; i < lb.entries.length; i++) assert.ok(lb.entries[i - 1].value >= lb.entries[i].value);
  const fr = (await get('/api/lb?track=park_easy&board=score&scope=country&period=all', P.Alice)).body;
  assert.ok(fr.entries.every((e) => e.country === 'FR'));
  await post('/api/friends/add', { name: 'Chen' }, P.Alice);
  const fd = (await get('/api/lb?track=park_easy&board=score&scope=friends&period=all', P.Alice)).body;
  assert.deepEqual(fd.entries.map((e) => e.name).sort(), ['Alice', 'Chen']);
  const wk = (await get('/api/lb?track=park_easy&board=score&scope=global&period=week', P.Alice)).body; assert.equal(wk.total, 4);
  const mo = (await get('/api/lb?track=park_easy&board=score&scope=global&period=month', P.Alice)).body; assert.equal(mo.total, 4);
  const s = (await get('/api/lb?track=park_easy&board=score&scope=global&period=all&q=che', P.Alice)).body; assert.equal(s.search[0].name, 'Chen');
  const pg = (await get('/api/lb?track=park_easy&board=score&scope=global&period=all&size=5&page=1', P.Alice)).body; assert.equal(pg.pages, 1);
  const tr = (await get('/api/tracks', P.Alice)).body.find((t) => t.id === 'park_easy'); assert.equal(tr.boards.score.players, 4); assert.ok(tr.boards.score.wr.name);
});
await test('Seul le meilleur score de chaque joueur est conservé', async () => {
  const st = await post('/api/run/start', { trackId: 'park_easy', mode: 'freestyle' }, P.Alice);
  const { log } = simulateRun('park_easy', { untilSec: 4, offset: 20, spin: 0, grab: null });
  await sleep(4000);
  const before = (await get('/api/lb?track=park_easy&board=score&scope=global&period=all', P.Alice)).body.me.value;
  const r = await post('/api/run/submit', { runId: st.body.runId, log }, P.Alice); assert.ok(r.body.accepted, r.body.reason);
  const after = (await get('/api/lb?track=park_easy&board=score&scope=global&period=all', P.Alice)).body.me.value;
  assert.equal(after, before);
});
await test('Classement au temps : course chronométrée validée (temps le plus rapide gagne)', async () => {
  const st = await post('/api/run/start', { trackId: 'rc_verte', mode: 'race' }, P.Chen);
  const { log } = simulateRun('rc_verte', { speedCap: 26, spin: 0, grab: null });
  assert.ok(log.finish);
  await sleep(log.dur * 1000 + 200);
  const r = await post('/api/run/submit', { runId: st.body.runId, log, ghost: JSON.stringify({ dt: 0.1, start: log.startT, splits: [], f: [[0, 0, 0, 0, 0, 0, 1]] }) }, P.Chen);
  assert.ok(r.body.accepted, r.body.reason); assert.ok(r.body.timeMs > 0); assert.ok(r.body.newPB.time);
  const lb = (await get('/api/lb?track=rc_verte&board=time&scope=global&period=all', P.Chen)).body;
  assert.equal(lb.entries[0].name, 'Chen'); assert.equal(lb.entries[0].value, r.body.timeMs);
  assert.ok((await get('/api/ghost?track=rc_verte', P.Chen)).body.timeMs);
});
await test('Défis quotidiens et statistiques mis à jour par le serveur', async () => {
  const me = (await get('/api/me', P.Chen)).body;
  assert.ok(me.stats.runs >= 2 && me.stats.distance > 500 && me.stats.finishes >= 1);
  assert.ok(me.stats.worldRecords >= 1);
  const ch = (await get('/api/challenges', P.Chen)).body; assert.equal(ch.list.length, 3);
  assert.ok(me.achievements.includes('first_run'));
});

console.log('\n■ Magasin');
await test('Achat, équipement, solde insuffisant, niveau requis, objets non possédés', async () => {
  await setCoins('Bob', 1000);
  let r = await post('/api/shop/buy', { itemId: 'ski_park_lime', equip: true }, P.Bob); assert.equal(r.status, 200);
  assert.ok(r.body.owned.includes('ski_park_lime')); assert.equal(r.body.equip.skis, 'ski_park_lime'); assert.equal(r.body.coins, 550);
  r = await post('/api/shop/buy', { itemId: 'ski_park_lime' }, P.Bob); assert.equal(r.status, 409);
  r = await post('/api/shop/buy', { itemId: 'suit_gold' }, P.Bob); assert.equal(r.status, 403);
  r = await post('/api/shop/buy', { itemId: 'top_parka_olive' }, P.Bob); assert.equal(r.status, 403);
  r = await post('/api/shop/buy', { itemId: 'top_red_jacket' }, P.Bob); assert.equal(r.status, 200);
  r = await post('/api/shop/buy', { itemId: 'glove_park' }, P.Bob); // niveau 2 requis
  await setCoins('Bob', 0);
  r = await post('/api/shop/buy', { itemId: 'helm_matte' }, P.Bob); assert.equal(r.status, 402);
  r = await post('/api/equip', { slot: 'helmet', itemId: 'helm_race' }, P.Bob); assert.equal(r.status, 403);
  r = await post('/api/equip', { slot: 'top', itemId: 'top_red_jacket' }, P.Bob); assert.equal(r.status, 200); assert.equal(r.body.equip.top, 'top_red_jacket');
  r = await post('/api/equip', { slot: 'backpack', itemId: null }, P.Bob); assert.equal(r.status, 200);
});

console.log('\n■ Persistance');
await test('Les données survivent à un redémarrage du serveur', async () => {
  await stopServer(); await startServer();
  const me = (await get('/api/me', P.Bob)).body; assert.equal(me.equip.top, 'top_red_jacket');
  const lb = (await get('/api/lb?track=park_easy&board=score&scope=global&period=all')).body; assert.equal(lb.total, 4);
});

console.log('\n■ Multijoueur temps réel');
function rtClient() {
  const ws = new WebSocket(`ws://localhost:${PORT}/rt`);
  const inbox = [];
  ws.on('message', (d) => inbox.push(JSON.parse(d)));
  const wait = async (pred, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const i = inbox.findIndex(pred); if (i >= 0) return inbox.splice(i, 1)[0]; await sleep(20); } throw new Error('message attendu non reçu'); };
  return new Promise((res) => ws.on('open', () => res({ ws, wait, send: (m) => ws.send(JSON.stringify(m)) })));
}
await test('Canal temps réel : présence des joueurs et positions diffusées', async () => {
  const a = await rtClient(), b = await rtClient();
  a.send({ t: 'join', topic: 'cork:pub:snowpark', presence: { id: 1, name: 'Alice' } }); await a.wait((m) => m.t === 'joined');
  b.send({ t: 'join', topic: 'cork:pub:snowpark', presence: { id: 2, name: 'Bob' } }); await b.wait((m) => m.t === 'joined');
  const pr = await a.wait((m) => m.t === 'presence' && m.list.length === 2); assert.deepEqual(pr.list.map((p) => p.name).sort(), ['Alice', 'Bob']);
  a.send({ t: 'bc', topic: 'cork:pub:snowpark', event: 'm', payload: { k: 'st', id: 1, s: { p: [1, 2, 3], g: 'mute' } } });
  const m = await b.wait((x) => x.t === 'bc'); assert.equal(m.payload.s.g, 'mute');
  a.ws.close(); const left = await b.wait((x) => x.t === 'presence' && x.list.length === 1); assert.equal(left.list[0].name, 'Bob'); b.ws.close();
});
await test('Course multijoueur : temps validés par le serveur, classement, victoire créditée une seule fois', async () => {
  const room = 'TEST1:1';
  const ta = (await post('/api/run/start', { trackId: 'rc_verte', mode: 'mp', room, round: 1 }, P.Alice)).body.runId;
  const tb = (await post('/api/run/start', { trackId: 'rc_verte', mode: 'mp', room, round: 1 }, P.Bob)).body.runId;
  const sa = simulateRun('rc_verte', { speedCap: 26, spin: 0, grab: null });
  const sb = simulateRun('rc_verte', { speedCap: 20, spin: 0, grab: null });
  await sleep(Math.max(sa.log.dur, sb.log.dur) * 1000 + 300);
  const winsBefore = (await get('/api/me', P.Alice)).body.stats.wins;
  assert.ok((await post('/api/run/submit', { runId: ta, log: sa.log }, P.Alice)).body.accepted);
  assert.ok((await post('/api/run/submit', { runId: tb, log: sb.log }, P.Bob)).body.accepted);
  const res = (await post('/api/mp/close', { room, round: 1, mode: 'race', final: true }, P.Alice)).body;
  assert.equal(res[0].name, 'Alice'); assert.ok(res[0].timeMs < res[1].timeMs); assert.equal(res[0].reward, 130);
  const again = (await post('/api/mp/close', { room, round: 1, mode: 'race', final: true }, P.Bob)).body;
  assert.deepEqual(again, res);
  assert.equal((await get('/api/me', P.Alice)).body.stats.wins, winsBefore + 1);
});
await test('Compétition : meilleure manche validée retenue sur plusieurs manches', async () => {
  const room = 'COMP1:1';
  for (const round of [1, 2]) {
    const t = (await post('/api/run/start', { trackId: 'park_easy', mode: 'mp', room, round }, P.Chen)).body.runId;
    const s = simulateRun('park_easy', { untilSec: 9, offset: round === 1 ? -8 : 20, spin: round === 1 ? 280 : 0 });
    await sleep(9000);
    assert.ok((await post('/api/run/submit', { runId: t, log: s.log }, P.Chen)).body.accepted);
    const r = (await post('/api/mp/close', { room, round, mode: 'comp', final: round === 2 }, P.Chen)).body;
    if (round === 2) assert.ok(r[0].best > 0);
  }
});

await stopServer();
await pgsrv.stop(); await pg.close();
fs.rmSync(TMP, { recursive: true, force: true });
const ok = results.filter((r) => r[0]).length;
console.log(`\n${ok}/${results.length} tests réussis`);
process.exit(ok === results.length ? 0 : 1);
