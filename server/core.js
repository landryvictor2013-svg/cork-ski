// Logique serveur (API REST) indépendante du transport : utilisée par le serveur local ET la fonction Netlify.
import crypto from 'node:crypto';
import { validateRun } from './validate.js';
import { TRACKS, trackById, getWorld } from '../shared/maps.js';
import { ITEMS, itemById, DEFAULT_OWNED, DEFAULT_EQUIP, SLOTS } from '../shared/items.js';
import { levelFromXp, summarizeRun, runRewards, ACHIEVEMENTS, dailyChallenges, challengeProgress, ABSOLUTE_PROGRESS, dayKey, MAX_LEVEL_REWARD } from '../shared/progression.js';
import { COUNTRIES } from '../shared/countries.js';
import { LIMITS } from '../shared/tricks.js';

const now = () => Date.now();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hashPass = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const J = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
export class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const buckets = new Map();
function rateLimit(key, max, perMs) {
  const t = now(); let b = buckets.get(key);
  if (!b || t - b.t > perMs) { b = { t, n: 0 }; buckets.set(key, b); }
  if (++b.n > max) throw new HttpError(429, 'Trop de requêtes, réessayez dans un instant.');
  if (buckets.size > 20000) buckets.clear();
}
const STAT_KEYS = ['runs', 'finishes', 'races', 'wins', 'bestScore', 'biggestCombo', 'distance', 'tricks', 'perfect', 'corks', 'doubleCorks', 'tripleCorks', 'misty', 'rodeo', 'flips', 'maxSpin', 'grindLen', 'skiTime', 'purchases', 'competitions', 'crashes'];
const blankStats = () => Object.fromEntries(STAT_KEYS.map((k) => [k, 0]));
const cleanName = (n) => (typeof n === 'string' ? n.trim() : '');
function checkAvatar(a) {
  a = a && typeof a === 'object' ? a : {};
  return {
    color: /^#[0-9a-f]{6}$/i.test(a.color || '') ? a.color : '#2d6cdf',
    icon: typeof a.icon === 'string' && a.icon.length <= 4 ? a.icon : '⛷',
    skin: /^#[0-9a-f]{6}$/i.test(a.skin || '') ? a.skin : '#e0ac69',
  };
}
function periodStart(period) {
  const d = new Date();
  if (period === 'week') { const day = (d.getUTCDay() + 6) % 7; return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day); }
  if (period === 'month') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  return 0;
}

export function createApi(getDb) {
  let db;
  const loadPlayer = async (id, x = db) => {
    const p = await x.one('SELECT * FROM players WHERE id = ?', [id]);
    if (!p) return null;
    p.owned = J(p.owned, []); p.equip = J(p.equip, {}); p.stats = { ...blankStats(), ...J(p.stats, {}) }; p.achievements = J(p.achievements, []); p.avatar = J(p.avatar, {});
    return p;
  };
  const savePlayer = (p, x = db) => x.q('UPDATE players SET coins = ?, xp = ?, owned = ?, equip = ?, stats = ?, achievements = ? WHERE id = ?', [p.coins, p.xp, JSON.stringify(p.owned), JSON.stringify(p.equip), JSON.stringify(p.stats), JSON.stringify(p.achievements), p.id]);
  const rankOf = async (track, board, value, at, x = db) => 1 + (await x.one('SELECT COUNT(*)::int AS n FROM best WHERE track = ? AND board = ? AND (value > ? OR (value = ? AND at < ?))', [track, board, value, value, at])).n;
  const worldRecordCount = async (pid, x = db) => (await x.one('SELECT COUNT(*)::int AS n FROM best b WHERE b.player_id = ? AND NOT EXISTS (SELECT 1 FROM best c WHERE c.track = b.track AND c.board = b.board AND (c.value > b.value OR (c.value = b.value AND c.at < b.at)))', [pid])).n;
  async function publicProfile(p) {
    const level = levelFromXp(p.xp);
    const bests = await db.q('SELECT track, board, value, at FROM best WHERE player_id = ?', [p.id]);
    let avg = null;
    if (bests.length) { let s = 0; for (const r of bests) s += await rankOf(r.track, r.board, r.value, r.at); avg = +(s / bests.length).toFixed(1); }
    return {
      id: p.id, name: p.name, country: p.country, avatar: p.avatar, xp: p.xp, level, coins: p.coins, owned: p.owned, equip: p.equip,
      stats: { ...p.stats, worldRecords: await worldRecordCount(p.id), avgRank: avg }, achievements: p.achievements,
      unlocked: TRACKS.filter((t) => t.unlockLevel <= level).map((t) => t.id),
      bests: bests.map((r) => ({ track: r.track, board: r.board, value: r.board === 'time' ? -r.value : r.value, at: r.at })),
    };
  }
  async function auth(h) {
    const a = h.authorization || '';
    const tok = a.startsWith('Bearer ') ? a.slice(7) : null;
    if (!tok) throw new HttpError(401, 'Non connecté');
    const s = await db.one('SELECT player_id FROM sessions WHERE token_hash = ?', [sha(tok)]);
    if (!s) throw new HttpError(401, 'Session expirée');
    return s.player_id;
  }
  const authOpt = async (h) => { try { return await auth(h); } catch { return null; } };
  async function newSession(pid) { const tok = crypto.randomBytes(32).toString('hex'); await db.q('INSERT INTO sessions (token_hash, player_id, created, last_seen) VALUES (?,?,?,?)', [sha(tok), pid, now(), now()]); return tok; }
  async function createRunToken(pid, track, mode, room) { const id = crypto.randomBytes(12).toString('hex'); await db.q('INSERT INTO run_tokens (id, player_id, track, mode, room, started) VALUES (?,?,?,?,?,?)', [id, pid, track, mode, room || null, now()]); return id; }
  function checkAchievements(p, res, wr) {
    const st = { ...p.stats, level: levelFromXp(p.xp), worldRecords: wr };
    for (const a of ACHIEVEMENTS) {
      if (p.achievements.includes(a.id) || !a.test(st)) continue;
      p.achievements.push(a.id); p.coins += a.reward; if (res) (res.achievements ||= []).push({ name: a.name, reward: a.reward });
    }
  }

  async function leaderboard({ track, board, scope, period, page, pageSize, country, me, search }) {
    const tr = trackById(track);
    if (!tr || !tr.boards.includes(board)) throw new HttpError(400, 'Piste ou tableau inconnu');
    const params = [];
    let base;
    if (period === 'all') { base = 'SELECT b.player_id, b.value, b.at FROM best b WHERE b.track = ? AND b.board = ?'; params.push(track, board); }
    else {
      const col = board === 'time' ? '-r.time_ms' : 'r.score';
      base = `SELECT player_id, value, at FROM (SELECT r.player_id, ${col} AS value, r.at, ROW_NUMBER() OVER (PARTITION BY r.player_id ORDER BY ${col} DESC, r.at ASC) AS rn FROM runs r WHERE r.track = ? AND r.mode <> 'free' AND r.at >= ? AND ${board === 'time' ? 'r.time_ms IS NOT NULL' : 'r.score > 0'}) z WHERE rn = 1`;
      params.push(track, periodStart(period));
    }
    let filter = '';
    if (scope === 'country') { filter = ' AND p.country = ?'; params.push(country); }
    if (scope === 'friends') {
      const ids = [me, ...(await db.q('SELECT friend_id FROM friends WHERE player_id = ?', [me])).map((r) => r.friend_id)];
      filter = ` AND p.id IN (${ids.map(() => '?').join(',')})`; params.push(...ids);
    }
    const ranked = `WITH s AS (${base}), r AS (SELECT p.id, p.name, p.country, p.avatar, s.value, s.at, ROW_NUMBER() OVER (ORDER BY s.value DESC, s.at ASC, p.id ASC)::int AS rank FROM s JOIN players p ON p.id = s.player_id WHERE 1=1${filter})`;
    const map = (row) => row && { rank: row.rank, id: row.id, name: row.name, country: row.country, avatar: J(row.avatar, {}), value: board === 'time' ? -row.value : row.value, at: row.at, me: row.id === me };
    const total = (await db.one(`${ranked} SELECT COUNT(*)::int AS n FROM r`, params)).n;
    const rows = (await db.q(`${ranked} SELECT * FROM r ORDER BY rank LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize])).map(map);
    const mine = me ? map(await db.one(`${ranked} SELECT * FROM r WHERE id = ?`, [...params, me])) : null;
    const around = mine ? (await db.q(`${ranked} SELECT * FROM r WHERE rank BETWEEN ? AND ? ORDER BY rank`, [...params, mine.rank - 3, mine.rank + 3])).map(map) : [];
    let found = null;
    if (search) found = (await db.q(`${ranked} SELECT * FROM r WHERE name ILIKE ? ESCAPE '\\' ORDER BY rank LIMIT 20`, [...params, '%' + search.replace(/[\\%_]/g, (c) => '\\' + c) + '%'])).map(map);
    return { track, board, scope, period, page, pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)), entries: rows, me: mine, around, search: found, updated: now() };
  }

  async function submitRun(pid, { runId, log, ghost }) {
    const tok = await db.one('SELECT * FROM run_tokens WHERE id = ?', [String(runId || '')]);
    if (!tok || tok.player_id !== pid) throw new HttpError(400, 'Jeton de descente invalide');
    if (tok.used) throw new HttpError(409, 'Descente déjà soumise');
    const elapsed = (now() - tok.started) / 1000;
    if (elapsed > 3 * 3600) throw new HttpError(400, 'Jeton expiré');
    const upd = await db.q('UPDATE run_tokens SET used = 1 WHERE id = ? AND used = 0 RETURNING id', [tok.id]);
    if (upd.length !== 1) throw new HttpError(409, 'Descente déjà soumise');
    const world = getWorld(trackById(tok.track).mapId);
    const track = world.tracks.find((t) => t.id === tok.track);
    const v = validateRun(log, track, world, elapsed);
    if (!v.ok) return { accepted: false, reason: v.reason };
    const sum = summarizeRun(log, track.id);
    const at = now();
    const res = { accepted: true, score: v.score, timeMs: v.timeMs, newPB: {}, rank: {}, worldRecord: false, challenges: [], achievements: [], levelUp: null };
    await db.tx(async (x) => {
      const p = await loadPlayer(pid, x);
      if (track.unlockLevel > levelFromXp(p.xp) && tok.mode !== 'mp') throw new HttpError(403, 'Piste non débloquée');
      const runDbId = (await x.one('INSERT INTO runs (player_id, track, mode, score, time_ms, at, summary) VALUES (?,?,?,?,?,?,?) RETURNING id', [pid, track.id, tok.mode, v.score, v.timeMs, at, JSON.stringify({ tricks: sum.tricks, combo: sum.biggestCombo, dist: sum.dist })])).id;
      const boards = [];
      if (tok.mode !== 'free') {
        if (track.boards.includes('score') && v.score > 0) boards.push(['score', v.score]);
        if (track.boards.includes('time') && v.timeMs) boards.push(['time', -v.timeMs]);
      }
      for (const [board, value] of boards) {
        const old = await x.one('SELECT * FROM best WHERE track = ? AND board = ? AND player_id = ?', [track.id, board, pid]);
        if (!old || value > old.value) {
          await x.q('INSERT INTO best (track, board, player_id, value, at, run_id) VALUES (?,?,?,?,?,?) ON CONFLICT (track, board, player_id) DO UPDATE SET value = EXCLUDED.value, at = EXCLUDED.at, run_id = EXCLUDED.run_id', [track.id, board, pid, value, at, runDbId]);
          res.newPB[board] = true;
          res.rank[board] = await rankOf(track.id, board, value, at, x);
          if (res.rank[board] === 1) res.worldRecord = true;
          if (board === 'time' && typeof ghost === 'string' && ghost.length < 200000) await x.q('INSERT INTO ghosts (track, player_id, time_ms, data) VALUES (?,?,?,?) ON CONFLICT (track, player_id) DO UPDATE SET time_ms = EXCLUDED.time_ms, data = EXCLUDED.data', [track.id, pid, v.timeMs, ghost]);
        } else res.rank[board] = await rankOf(track.id, board, old.value, old.at, x);
      }
      if (tok.mode === 'mp' && tok.room) {
        const [room, round] = tok.room.split('#');
        await x.q('INSERT INTO mp_runs (room, round, player_id, score, time_ms, at) VALUES (?,?,?,?,?,?) ON CONFLICT (room, round, player_id) DO UPDATE SET score = GREATEST(mp_runs.score, EXCLUDED.score), time_ms = CASE WHEN EXCLUDED.time_ms IS NOT NULL AND (mp_runs.time_ms IS NULL OR EXCLUDED.time_ms < mp_runs.time_ms) THEN EXCLUDED.time_ms ELSE mp_runs.time_ms END', [room, +round || 1, pid, v.score, v.timeMs, at]);
      }
      const st = p.stats;
      st.runs++; if (sum.finish != null) st.finishes++;
      st.bestScore = Math.max(st.bestScore, v.score); st.biggestCombo = Math.max(st.biggestCombo, sum.biggestCombo);
      st.distance += sum.dist; st.tricks += sum.tricks; st.perfect += sum.perfect; st.corks += sum.corks; st.doubleCorks += sum.doubleCorks;
      st.tripleCorks += sum.tripleCorks; st.misty += sum.misty; st.rodeo += sum.rodeo; st.flips += sum.flips; st.maxSpin = Math.max(st.maxSpin, sum.maxSpin);
      st.grindLen = Math.round(st.grindLen + sum.grindLen); st.skiTime = Math.round(st.skiTime + sum.dur); st.crashes += sum.crashes;
      const rw = runRewards(sum, { pbScore: res.newPB.score, pbTime: res.newPB.time, worldRecord: res.worldRecord });
      let coins = rw.coins;
      const day = dayKey();
      const prog = new Map((await x.q('SELECT idx, progress, done FROM challenge_progress WHERE player_id = ? AND day = ?', [pid, day])).map((r) => [r.idx, r]));
      const chs = dailyChallenges(day);
      for (let idx = 0; idx < chs.length; idx++) {
        const ch = chs[idx], cur = prog.get(idx) || { progress: 0, done: 0 };
        if (cur.done) continue;
        const add = challengeProgress(ch, sum);
        const np = Math.min(ch.target, ABSOLUTE_PROGRESS.has(ch.kind) ? Math.max(cur.progress, add) : cur.progress + add);
        const done = np >= ch.target ? 1 : 0;
        if (np !== cur.progress || done) await x.q('INSERT INTO challenge_progress (player_id, day, idx, progress, done) VALUES (?,?,?,?,?) ON CONFLICT (player_id, day, idx) DO UPDATE SET progress = EXCLUDED.progress, done = EXCLUDED.done', [pid, day, idx, np, done]);
        if (done) { coins += ch.reward; res.challenges.push({ text: ch.text, reward: ch.reward }); }
      }
      p.coins += coins; res.coins = coins;
      const oldL = levelFromXp(p.xp); p.xp += rw.xp; res.xp = rw.xp; const newL = levelFromXp(p.xp);
      if (newL > oldL) { let b = 0; for (let l = oldL + 1; l <= newL; l++) b += MAX_LEVEL_REWARD(l); p.coins += b; res.levelUp = { level: newL, coins: b, tracks: TRACKS.filter((t) => t.unlockLevel > oldL && t.unlockLevel <= newL).map((t) => t.name) }; }
      checkAchievements(p, res, await worldRecordCount(pid, x));
      await savePlayer(p, x);
    });
    res.profile = await publicProfile(await loadPlayer(pid));
    return res;
  }

  // Résultats d'une manche multijoueur : calculés uniquement à partir des descentes validées
  async function mpClose(pid, b) {
    const room = String(b.room || '').slice(0, 40), round = b.round | 0, mode = b.mode, final = !!b.final;
    if (!room || !round || !['race', 'tricks', 'comp'].includes(mode)) throw new HttpError(400, 'Paramètres invalides');
    const done = await db.one('SELECT results FROM mp_rounds WHERE room = ? AND round = ?', [room, round]);
    if (done) return J(done.results, []);
    const rows = await db.q(mode === 'comp'
      ? 'SELECT m.player_id AS id, p.name, p.country, MAX(m.score)::int AS best, NULL::int AS time_ms FROM mp_runs m JOIN players p ON p.id = m.player_id WHERE m.room = ? AND m.round <= ? GROUP BY m.player_id, p.name, p.country'
      : 'SELECT m.player_id AS id, p.name, p.country, m.score AS best, m.time_ms FROM mp_runs m JOIN players p ON p.id = m.player_id WHERE m.room = ? AND m.round = ?', [room, round]);
    let list = rows.map((r) => ({ id: r.id, name: r.name, country: r.country, best: r.best, timeMs: r.time_ms, dsq: mode === 'race' && r.time_ms == null }));
    if (mode === 'race') list.sort((a, c) => (a.timeMs == null) - (c.timeMs == null) || (a.timeMs ?? 0) - (c.timeMs ?? 0));
    else list.sort((a, c) => c.best - a.best);
    list.forEach((x, i) => (x.pos = i + 1));
    if (final) {
      const n = list.length;
      for (const s of list) {
        const valid = mode === 'race' ? s.timeMs != null : s.best > 0;
        let coins = 30, xp = 40;
        if (valid && n >= 2) { coins += [0, 100, 50, 25][s.pos] || 0; xp += [0, 150, 80, 40][s.pos] || 0; }
        s.reward = coins;
        const p = await loadPlayer(s.id);
        p.coins += coins; p.xp += xp;
        if (mode === 'race') p.stats.races++;
        if (mode === 'comp') p.stats.competitions++;
        if (valid && n >= 2 && s.pos === 1) p.stats.wins++;
        checkAchievements(p, null, await worldRecordCount(p.id));
        await savePlayer(p);
      }
    }
    const ins = await db.q('INSERT INTO mp_rounds (room, round, results, at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING RETURNING room', [room, round, JSON.stringify(list), now()]);
    if (!ins.length) return J((await db.one('SELECT results FROM mp_rounds WHERE room = ? AND round = ?', [room, round])).results, []);
    void pid;
    return list;
  }

  const routes = {
    'POST /api/register': async (b, h, ip) => {
      rateLimit('reg:' + ip, 8, 3600000);
      const name = cleanName(b.name);
      if (!/^[A-Za-z0-9_\-.]{3,16}$/.test(name)) throw new HttpError(400, 'Pseudo : 3 à 16 caractères (lettres, chiffres, _ - .)');
      if (typeof b.password !== 'string' || b.password.length < 6 || b.password.length > 100) throw new HttpError(400, 'Mot de passe : 6 caractères minimum');
      if (!COUNTRIES[b.country]) throw new HttpError(400, 'Pays invalide');
      if (await db.one('SELECT id FROM players WHERE lower(name) = lower(?)', [name])) throw new HttpError(409, 'Ce pseudo est déjà pris');
      const salt = crypto.randomBytes(16).toString('hex');
      const r = await db.one('INSERT INTO players (name, pass_hash, salt, country, avatar, created, coins, owned, equip, stats) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id', [name, hashPass(b.password, salt), salt, b.country, JSON.stringify(checkAvatar(b.avatar)), now(), 300, JSON.stringify(DEFAULT_OWNED), JSON.stringify(DEFAULT_EQUIP), JSON.stringify(blankStats())]);
      return { token: await newSession(r.id), profile: await publicProfile(await loadPlayer(r.id)) };
    },
    'POST /api/login': async (b, h, ip) => {
      rateLimit('login:' + ip, 20, 600000);
      const p = await db.one('SELECT * FROM players WHERE lower(name) = lower(?)', [cleanName(b.name)]);
      if (!p || typeof b.password !== 'string' || !crypto.timingSafeEqual(Buffer.from(hashPass(b.password, p.salt), 'hex'), Buffer.from(p.pass_hash, 'hex'))) throw new HttpError(401, 'Pseudo ou mot de passe incorrect');
      return { token: await newSession(p.id), profile: await publicProfile(await loadPlayer(p.id)) };
    },
    'POST /api/logout': async (b, h) => { const a = h.authorization || ''; if (a.startsWith('Bearer ')) await db.q('DELETE FROM sessions WHERE token_hash = ?', [sha(a.slice(7))]); return { ok: true }; },
    'GET /api/me': async (b, h) => publicProfile(await loadPlayer(await auth(h))),
    'POST /api/profile': async (b, h) => {
      const pid = await auth(h); const p = await loadPlayer(pid);
      await db.q('UPDATE players SET country = ?, avatar = ? WHERE id = ?', [COUNTRIES[b.country] ? b.country : p.country, JSON.stringify(checkAvatar(b.avatar || p.avatar)), pid]);
      return publicProfile(await loadPlayer(pid));
    },
    'POST /api/shop/buy': async (b, h) => {
      const pid = await auth(h); rateLimit('buy:' + pid, 30, 60000);
      const it = itemById(b.itemId); if (!it) throw new HttpError(404, 'Objet inconnu');
      await db.tx(async (x) => {
        const p = await loadPlayer(pid, x);
        if (p.owned.includes(it.id)) throw new HttpError(409, 'Déjà possédé');
        if (levelFromXp(p.xp) < it.level) throw new HttpError(403, `Niveau ${it.level} requis`);
        if (p.coins < it.price) throw new HttpError(402, 'Pas assez de Ski Coins');
        p.coins -= it.price; p.owned.push(it.id); p.stats.purchases++;
        if (b.equip) { p.equip[it.slot] = it.id; if (it.slot === 'suit') { delete p.equip.top; delete p.equip.bottom; } if (it.slot === 'top' || it.slot === 'bottom') delete p.equip.suit; }
        checkAchievements(p, null, 0);
        await savePlayer(p, x);
      });
      return publicProfile(await loadPlayer(pid));
    },
    'POST /api/equip': async (b, h) => {
      const pid = await auth(h); const p = await loadPlayer(pid);
      if (!SLOTS.includes(b.slot)) throw new HttpError(400, 'Emplacement inconnu');
      if (b.itemId == null) {
        if (b.slot === 'skis') throw new HttpError(400, 'Des skis sont obligatoires');
        delete p.equip[b.slot]; if (b.slot === 'suit') { p.equip.top ||= 'top_basic'; p.equip.bottom ||= 'bot_basic'; }
      } else {
        const it = itemById(b.itemId);
        if (!it || it.slot !== b.slot || !p.owned.includes(it.id)) throw new HttpError(403, 'Objet non possédé');
        p.equip[b.slot] = it.id;
        if (it.slot === 'suit') { delete p.equip.top; delete p.equip.bottom; }
        if ((it.slot === 'top' || it.slot === 'bottom') && p.equip.suit) { delete p.equip.suit; p.equip.top ||= 'top_basic'; p.equip.bottom ||= 'bot_basic'; }
      }
      await savePlayer(p); return publicProfile(await loadPlayer(pid));
    },
    'POST /api/run/start': async (b, h) => {
      const pid = await auth(h);
      const tr = trackById(b.trackId); if (!tr) throw new HttpError(404, 'Piste inconnue');
      const mode = ['free', 'race', 'freestyle', 'timetrial', 'challenge', 'mp'].includes(b.mode) ? b.mode : 'free';
      const p = await loadPlayer(pid);
      if (mode !== 'mp' && tr.unlockLevel > levelFromXp(p.xp)) throw new HttpError(403, `Piste débloquée au niveau ${tr.unlockLevel}`);
      if ((await db.one('SELECT COUNT(*)::int AS n FROM run_tokens WHERE player_id = ? AND started > ?', [pid, now() - 60000])).n > 20) throw new HttpError(429, 'Trop de descentes lancées');
      const room = mode === 'mp' && b.room ? `${String(b.room).slice(0, 40)}#${Math.max(1, b.round | 0)}` : null;
      return { runId: await createRunToken(pid, tr.id, mode, room), serverTime: now() };
    },
    'POST /api/run/submit': async (b, h) => { const pid = await auth(h); rateLimit('sub:' + pid, 20, 60000); return submitRun(pid, b); },
    'POST /api/mp/close': async (b, h) => { const pid = await auth(h); rateLimit('mp:' + pid, 30, 60000); return mpClose(pid, b); },
    'GET /api/mp/standings': async (b, h, ip, sp) => {
      await auth(h);
      const rows = await db.q('SELECT m.player_id AS id, MAX(m.score)::int AS best, MIN(m.time_ms)::int AS time_ms FROM mp_runs m WHERE m.room = ? GROUP BY m.player_id', [String(sp.get('room') || '')]);
      return rows.map((r) => ({ id: r.id, best: r.best, timeMs: r.time_ms }));
    },
    'GET /api/lb': async (b, h, ip, sp) => {
      const me = await authOpt(h);
      const scope = ['global', 'country', 'friends'].includes(sp.get('scope')) ? sp.get('scope') : 'global';
      const period = ['all', 'week', 'month'].includes(sp.get('period')) ? sp.get('period') : 'all';
      const page = Math.max(1, Math.min(10000, +sp.get('page') || 1));
      const pageSize = Math.max(5, Math.min(100, +sp.get('size') || 50));
      const country = COUNTRIES[sp.get('country')] ? sp.get('country') : me ? (await loadPlayer(me)).country : 'FR';
      if (scope === 'friends' && !me) throw new HttpError(401, 'Connectez-vous pour voir vos amis');
      return leaderboard({ track: sp.get('track'), board: sp.get('board') || 'score', scope, period, page, pageSize, country, me, search: (sp.get('q') || '').slice(0, 20) });
    },
    'GET /api/tracks': async (b, h) => {
      const me = await authOpt(h);
      const tops = await db.q('SELECT DISTINCT ON (b.track, b.board) b.track, b.board, b.value, b.at, p.name, p.country FROM best b JOIN players p ON p.id = b.player_id ORDER BY b.track, b.board, b.value DESC, b.at ASC');
      const counts = await db.q('SELECT track, board, COUNT(*)::int AS n FROM best GROUP BY track, board');
      const mine = me ? await db.q('SELECT * FROM best WHERE player_id = ?', [me]) : [];
      const out = [];
      for (const t of TRACKS) {
        const boards = {};
        for (const bd of t.boards) {
          const top = tops.find((x) => x.track === t.id && x.board === bd), m = mine.find((x) => x.track === t.id && x.board === bd);
          boards[bd] = {
            players: counts.find((x) => x.track === t.id && x.board === bd)?.n || 0,
            wr: top && { name: top.name, country: top.country, value: bd === 'time' ? -top.value : top.value, at: top.at },
            pb: m ? { value: bd === 'time' ? -m.value : m.value, rank: await rankOf(t.id, bd, m.value, m.at) } : null,
          };
        }
        out.push({ id: t.id, boards });
      }
      return out;
    },
    'GET /api/challenges': async (b, h) => {
      const pid = await auth(h); const day = dayKey();
      const prog = new Map((await db.q('SELECT idx, progress, done FROM challenge_progress WHERE player_id = ? AND day = ?', [pid, day])).map((r) => [r.idx, r]));
      const d = new Date();
      return { day, resetsAt: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1), list: dailyChallenges(day).map((c, i) => ({ ...c, progress: prog.get(i)?.progress || 0, done: !!prog.get(i)?.done })) };
    },
    'GET /api/achievements': async (b, h) => { const p = await loadPlayer(await auth(h)); return ACHIEVEMENTS.map(({ test, ...a }) => ({ ...a, done: p.achievements.includes(a.id) })); },
    'GET /api/friends': async (b, h) => (await db.q('SELECT p.id, p.name, p.country, p.avatar, p.xp FROM friends f JOIN players p ON p.id = f.friend_id WHERE f.player_id = ? ORDER BY p.name', [await auth(h)])).map((f) => ({ ...f, avatar: J(f.avatar, {}), level: levelFromXp(f.xp) })),
    'POST /api/friends/add': async (b, h) => {
      const pid = await auth(h); const f = await db.one('SELECT id FROM players WHERE lower(name) = lower(?)', [cleanName(b.name)]);
      if (!f) throw new HttpError(404, 'Joueur introuvable'); if (f.id === pid) throw new HttpError(400, 'C\'est vous !');
      await db.q('INSERT INTO friends (player_id, friend_id, created) VALUES (?,?,?) ON CONFLICT DO NOTHING', [pid, f.id, now()]); return { ok: true };
    },
    'POST /api/friends/remove': async (b, h) => { const pid = await auth(h); const f = await db.one('SELECT id FROM players WHERE lower(name) = lower(?)', [cleanName(b.name)]); if (f) await db.q('DELETE FROM friends WHERE player_id = ? AND friend_id = ?', [pid, f.id]); return { ok: true }; },
    'GET /api/ghost': async (b, h, ip, sp) => { const pid = await auth(h); const g = await db.one('SELECT time_ms, data FROM ghosts WHERE track = ? AND player_id = ?', [sp.get('track') || '', pid]); return g ? { timeMs: g.time_ms, data: g.data } : null; },
    'GET /api/catalog': async () => ITEMS,
    'GET /api/health': async () => ({ ok: true, players: (await db.one('SELECT COUNT(*)::int AS n FROM players')).n, serverTime: now() }),
  };

  return async function handle(method, pathname, headers, body, ip, searchParams) {
    try {
      db = await getDb();
      const h = routes[`${method} ${pathname}`];
      if (!h) return { status: 404, body: { error: 'Route inconnue' } };
      rateLimit('ip:' + ip, 600, 60000);
      return { status: 200, body: await h(body || {}, headers, ip, searchParams) };
    } catch (e) {
      const code = e instanceof HttpError ? e.code : 500;
      if (code === 500) console.error(e);
      // détail de l'erreur base de données (jamais de mot de passe dans ces messages) pour aider au diagnostic
      const detail = !(e instanceof HttpError) ? String(e.message || e).replace(/postgres(ql)?:\/\/[^\s]+/g, '[adresse masquée]').slice(0, 300) : undefined;
      return { status: code, body: { error: e instanceof HttpError ? e.message : 'Erreur serveur', detail } };
    }
  };
}
export { LIMITS };
