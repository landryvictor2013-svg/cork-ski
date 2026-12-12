// Multijoueur temps réel via Supabase Realtime (canaux broadcast + présence).
// En local, un relais WebSocket du serveur de développement imite exactement ce comportement.
// Les classements des manches sont calculés par l'API à partir des descentes VALIDÉES (jamais à partir des messages des joueurs).
import { api } from './api.js';

const CFG = window.CORK || {};
const code5 = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const STATE_HZ = 6;

// ---------- transports ----------
class LocalTransport {
  constructor() { this.chans = new Map(); this.q = []; this.connect(); }
  connect() {
    this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/rt`);
    this.ws.onopen = () => { for (const m of this.q) this.ws.send(m); this.q = []; for (const [t, c] of this.chans) this.raw({ t: 'join', topic: t, presence: c.pres }); };
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); const c = this.chans.get(m.topic); if (!c) return; if (m.t === 'joined') c.onReady(); if (m.t === 'bc') c.onMsg(m.payload); if (m.t === 'presence') c.onPresence(m.list); };
    this.ws.onclose = () => setTimeout(() => this.connect(), 2000);
  }
  raw(m) { const s = JSON.stringify(m); if (this.ws.readyState === 1) this.ws.send(s); else this.q.push(s); }
  channel(topic, pres, h) {
    const c = { pres, ...h };
    this.chans.set(topic, c);
    this.raw({ t: 'join', topic, presence: pres });
    return { send: (payload) => this.raw({ t: 'bc', topic, event: 'm', payload }), track: (p) => { c.pres = p; this.raw({ t: 'track', topic, presence: p }); }, leave: () => { this.chans.delete(topic); this.raw({ t: 'leave', topic }); } };
  }
}
class SupabaseTransport {
  async init() {
    if (!window.supabase) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/vendor/supabase.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    this.client = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { realtime: { params: { eventsPerSecond: 20 } }, auth: { persistSession: false } });
  }
  channel(topic, pres, h) {
    const ch = this.client.channel(topic, { config: { broadcast: { self: false }, presence: { key: String(pres.id) } } });
    ch.on('broadcast', { event: 'm' }, ({ payload }) => h.onMsg(payload));
    ch.on('presence', { event: 'sync' }, () => h.onPresence(Object.values(ch.presenceState()).map((a) => a[0])));
    ch.subscribe(async (status) => { if (status === 'SUBSCRIBED') { await ch.track(pres); h.onReady(); } });
    return { send: (payload) => ch.send({ type: 'broadcast', event: 'm', payload }), track: (p) => ch.track(p), leave: () => this.client.removeChannel(ch) };
  }
}

export class RealtimeNet {
  constructor(profile) {
    this.handlers = new Map(); this.offset = 0; this.room = null; this.ch = null;
    this.setProfile(profile);
    this.ready = (async () => {
      if (CFG.realtime === 'supabase') { this.tr = new SupabaseTransport(); await this.tr.init(); } else this.tr = new LocalTransport();
      try { const t0 = Date.now(); const h = await api.get('/api/health'); this.offset = h.serverTime + (Date.now() - t0) / 2 - Date.now(); } catch { /* horloge locale */ }
    })();
    this.timer = setInterval(() => this.hostTick(), 250);
  }
  setProfile(p) { this.me = p.id; this.brief = { id: p.id, name: p.name, country: p.country, avatar: p.avatar, equip: p.equip, level: p.level }; if (this.ch) this.ch.track(this.brief); }
  serverNow() { return Date.now() + this.offset; }
  on(t, f) { if (!this.handlers.has(t)) this.handlers.set(t, new Set()); this.handlers.get(t).add(f); return () => this.handlers.get(t).delete(f); }
  emit(t, m = {}) { for (const f of this.handlers.get(t) || []) f(m); }
  close() { clearInterval(this.timer); this.leave(); }
  bc(payload) { if (this.ch) this.ch.send(payload); }
  get isHost() { return this.room && !this.room.isPublic && this.room.host === this.me; }
  roomKey() { return `${this.room.code}:${this.room.session}`; }

  // ---------- API compatible avec l'ancien client WebSocket ----------
  async send(m) {
    await this.ready;
    switch (m.t) {
      case 'joinPublic': return this.joinTopic(`cork:pub:${m.mapId}`, { code: 'PUBLIC', isPublic: true, mapId: m.mapId, trackId: (await import('/shared/maps.js')).MAP_DEFS.find((d) => d.id === m.mapId).tracks[0].id, mode: 'free', phase: 'free', players: [] });
      case 'create': {
        const { trackById } = await import('/shared/maps.js');
        const t = trackById(m.trackId); if (!t) return this.emit('error', { msg: 'Piste inconnue' });
        const mode = ['free', 'race', 'tricks', 'comp'].includes(m.mode) ? m.mode : 'free';
        const code = code5();
        return this.joinTopic(`cork:room:${code}`, { code, isPublic: false, host: this.me, mapId: t.mapId, trackId: t.id, mode, phase: mode === 'free' ? 'free' : 'lobby', round: 0, rounds: mode === 'comp' ? Math.max(1, Math.min(5, m.rounds | 0 || 3)) : 1, jam: Math.max(45, Math.min(300, m.jam | 0 || 120)), session: 0, startAt: 0, endsAt: 0, results: null, players: [] });
      }
      case 'join': {
        const code = String(m.code || '').toUpperCase().trim();
        if (!/^[A-Z0-9]{5}$/.test(code)) return this.emit('error', { msg: 'Code invalide' });
        this.pendingJoin = true;
        await this.joinTopic(`cork:room:${code}`, null);
        setTimeout(() => { if (this.pendingJoin) { this.pendingJoin = false; this.leave(); this.emit('error', { msg: 'Aucun salon actif avec ce code' }); } }, 5000);
        return;
      }
      case 'leave': return this.leave();
      case 'state': {
        if (!this.room) return;
        const t = Date.now(); if (t - (this.lastState || 0) < 1000 / STATE_HZ) return; this.lastState = t;
        this.myProg = m.prog || 0;
        return this.bc({ k: 'st', id: this.me, st: this.serverNow(), s: m.s, prog: m.prog });
      }
      case 'chat': {
        const text = String(m.text || '').replace(/[<>]/g, '').slice(0, 120).trim(); if (!text || !this.room) return;
        const msg = { k: 'chat', from: this.brief.name, country: this.brief.country, text };
        this.bc(msg); return this.emit('chat', msg);
      }
      case 'start': return this.isHost && ['lobby', 'results'].includes(this.room.phase) && this.hostStart();
      case 'settings': if (this.isHost && this.room.phase === 'lobby' && m.trackId) { const { trackById } = await import('/shared/maps.js'); const t = trackById(m.trackId); if (t && t.mapId === this.room.mapId) { this.room.trackId = t.id; this.pushRoom(); } } return;
      case 'gate': return this.room && this.onGate(this.me, m.i, true);
      case 'finish': return this.room && this.onFin(this.me, m.timeMs, true);
      case 'needToken': return this.giveToken();
    }
  }
  // appelé par le jeu après une descente validée par l'API
  reportRun(res) { if (!this.room || !res.accepted) return; const msg = { k: 'scored', id: this.me, score: res.score, timeMs: res.timeMs }; this.bc(msg); this.onScored(msg); }

  joinTopic(topic, room) {
    this.leave();
    this.room = room; this.gates = {}; this.fins = {}; this.scores = {}; this.progress = {};
    return new Promise((res) => {
      this.ch = this.tr.channel(topic, this.brief, {
        onReady: () => {
          if (this.room) { this.room.players = this.mergePlayers([this.brief]); this.emit('joined', { room: this.room }); }
          else this.bc({ k: 'hello', id: this.me });
          res();
        },
        onMsg: (p) => this.onMsg(p),
        onPresence: (list) => this.onPresence(list),
      });
    });
  }
  leave() { if (this.ch) { this.ch.leave(); this.ch = null; } this.room = null; }
  mergePlayers(list) { const m = new Map(); for (const p of list) if (p && p.id) m.set(p.id, p); return [...m.values()]; }
  onPresence(list) {
    this.presence = this.mergePlayers(list);
    if (!this.room) return;
    const before = new Set(this.room.players.map((p) => p.id));
    this.room.players = this.mergePlayers([...this.presence, this.brief]);
    for (const id of before) if (!this.room.players.some((p) => p.id === id)) this.emit('left', { id });
    // l'hôte est parti : le joueur au plus petit identifiant reprend la main
    if (!this.room.isPublic && !this.room.players.some((p) => p.id === this.room.host)) {
      this.room.host = Math.min(...this.room.players.map((p) => p.id));
      if (this.isHost) this.pushRoom();
    }
    this.emit('roster', { room: this.room });
  }
  pushRoom() { this.bc({ k: 'room', room: this.publicRoom() }); this.emit('roster', { room: this.room }); }
  publicRoom() { const { players, ...r } = this.room; return r; }
  onMsg(p) {
    switch (p.k) {
      case 'st': this.progress[p.id] = p.prog; return this.emit('snap', { st: p.st, p: [[p.id, p.s]] });
      case 'hello': if (this.isHost) this.bc({ k: 'room', room: this.publicRoom() }); return;
      case 'room': {
        const first = this.pendingJoin; this.pendingJoin = false;
        const prevPhase = this.room?.phase, prevSession = this.room?.session;
        this.room = { ...p.room, players: this.mergePlayers([...(this.presence || []), this.brief]) };
        if (first) return this.emit('joined', { room: this.room });
        if (prevSession !== this.room.session) { this.gates = {}; this.fins = {}; this.scores = {}; }
        if (prevPhase !== this.room.phase || p.phaseChange) this.onPhaseChange();
        return this.emit('roster', { room: this.room });
      }
      case 'chat': return this.emit('chat', p);
      case 'gate': return this.onGate(p.id, p.i, false);
      case 'fin': return this.onFin(p.id, p.timeMs, false);
      case 'scored': return this.onScored(p);
      case 'stand': return this.emit('stand', { list: p.list, endsAt: p.endsAt });
    }
  }
  onGate(id, i, mine) { const g = this.gates[id] || 0; this.gates[id] = Math.max(g, i + 1); if (mine) this.bc({ k: 'gate', id, i }); }
  onFin(id, timeMs, mine) { this.fins[id] = timeMs; if (mine) this.bc({ k: 'fin', id, timeMs }); const p = this.room?.players.find((x) => x.id === id); if (p) this.emit('finished', { id, timeMs, dsq: false }); }
  onScored(m) { this.scores[m.id] = Math.max(this.scores[m.id] || 0, m.score || 0); if (m.timeMs) this.fins[m.id] = Math.min(this.fins[m.id] ?? 1e12, m.timeMs); this.submittedRound = this.submittedRound || {}; this.submittedRound[m.id] = this.room?.round; this.emit('scored', { id: m.id, score: m.score, best: this.scores[m.id] }); }

  async giveToken() {
    if (!this.room || this.room.mode === 'free') return;
    try {
      const r = await api.post('/api/run/start', { trackId: this.room.trackId, mode: 'mp', room: this.roomKey(), round: this.room.round });
      this.emit('runToken', { runId: r.runId });
    } catch (e) { this.emit('error', { msg: e.message }); }
  }
  onPhaseChange() {
    const r = this.room;
    if (r.phase === 'countdown') { this.gates = {}; this.fins = {}; this.submittedRound = {}; if (r.mode !== 'comp') this.scores = r.mode === 'tricks' ? {} : this.scores; this.giveToken(); }
    this.emit('phase', { room: r });
  }

  // ---------- orchestration par l'hôte ----------
  hostStart() { const r = this.room; r.session++; r.round = 0; r.results = null; this.scores = {}; this.startRound(); }
  startRound() {
    const r = this.room;
    r.round++; r.phase = 'countdown'; r.startAt = this.serverNow() + 5000;
    import('/shared/maps.js').then(({ getWorld, trackById }) => {
      const tr = getWorld(r.mapId).tracks.find((t) => t.id === r.trackId);
      r.endsAt = r.startAt + (r.mode === 'tricks' ? r.jam : Math.round(tr.length / 7) + 60) * 1000;
      void trackById;
      this.bc({ k: 'room', room: this.publicRoom(), phaseChange: true });
      this.onPhaseChange();
    });
  }
  standings() {
    const r = this.room;
    const list = r.players.map((p) => ({ id: p.id, name: p.name, country: p.country, gates: this.gates[p.id] || 0, timeMs: this.fins[p.id] ?? null, dsq: false, best: this.scores[p.id] || 0, prog: Math.round(this.progress[p.id] || 0) }));
    if (r.mode === 'race') list.sort((a, b) => (a.timeMs == null) - (b.timeMs == null) || (a.timeMs ?? 0) - (b.timeMs ?? 0) || b.gates - a.gates || b.prog - a.prog);
    else list.sort((a, b) => b.best - a.best);
    list.forEach((x, i) => (x.pos = i + 1));
    return list;
  }
  async endRound() {
    const r = this.room; if (this.closing) return; this.closing = true;
    const final = r.mode !== 'comp' || r.round >= r.rounds;
    await new Promise((res) => setTimeout(res, 2500)); // laisse aux dernières descentes le temps d'être validées
    let results = this.standings();
    try { results = await api.post('/api/mp/close', { room: this.roomKey(), round: r.round, mode: r.mode, final }); } catch (e) { this.emit('error', { msg: 'Résultats : ' + e.message }); }
    this.closing = false;
    if (!this.room) return;
    r.results = results;
    r.phase = final ? 'results' : 'interval';
    r.nextAt = this.serverNow() + (final ? 15000 : 7000);
    this.bc({ k: 'room', room: this.publicRoom(), phaseChange: true });
    this.onPhaseChange();
  }
  hostTick() {
    if (!this.isHost || this.closing) return;
    const r = this.room, t = this.serverNow();
    if (r.phase === 'countdown' && t >= r.startAt) { r.phase = 'running'; this.bc({ k: 'room', room: this.publicRoom(), phaseChange: true }); this.onPhaseChange(); }
    else if (r.phase === 'running') {
      const ids = r.players.map((p) => p.id);
      const allDone = r.mode === 'race' ? ids.every((id) => this.fins[id] != null && (this.submittedRound || {})[id] === r.round)
        : r.mode === 'comp' ? ids.every((id) => (this.submittedRound || {})[id] === r.round) : false;
      if (t >= r.endsAt || (ids.length && allDone)) return this.endRound();
      if (t - (this.lastStand || 0) > 1000) { this.lastStand = t; const list = this.standings(); this.bc({ k: 'stand', list, endsAt: r.endsAt }); this.emit('stand', { list, endsAt: r.endsAt }); }
    } else if (r.phase === 'interval' && t >= r.nextAt) this.startRound();
    else if (r.phase === 'results' && t >= r.nextAt) { r.phase = 'lobby'; this.bc({ k: 'room', room: this.publicRoom(), phaseChange: true }); this.onPhaseChange(); }
  }
}
