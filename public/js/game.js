// Session de jeu : physique à pas fixe, caméra dynamique, HUD, descente chronométrée, fantôme, multijoueur.
import * as THREE from 'three';
import { getWorld, trackById } from '/shared/maps.js';
import { Skier, RunSession, DT } from '/shared/physics.js';
import { GRABS, LANDING, scoreRun } from '/shared/tricks.js';
import { skiStats } from '/shared/items.js';
import { flag } from '/shared/countries.js';
import { WorldView } from './worldview.js';
import { SkierModel } from './character.js';
import { nameTag } from './textures.js';
import { api } from './api.js';
import { sfx } from './audio.js';

const KEYS = {
  left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'],
  jump: ['Space'], drift: ['ShiftLeft', 'ShiftRight'], mute: ['KeyJ'], safety: ['KeyK'], tail: ['KeyL'], japan: ['KeyU'], truck: ['KeyI'],
};
const fmtTime = (s) => { if (s == null) return '--:--.--'; const m = Math.floor(s / 60); const r = s - m * 60; return `${m}:${r.toFixed(2).padStart(5, '0')}`; };
export { fmtTime };
const MODE_LABEL = { free: 'Ski libre', race: 'Course', freestyle: 'Freestyle', timetrial: 'Contre-la-montre', challenge: 'Défis', mp: 'Multijoueur' };

export class Game {
  constructor({ renderer, container, trackId, mode, profile, settings, mp = null, onExit, onResult, challenges = null }) {
    this.renderer = renderer; this.container = container; this.mode = mode; this.profile = profile; this.settings = settings;
    this.mp = mp; this.onExit = onExit; this.onResult = onResult; this.challenges = challenges;
    this.track = getWorld(trackById(trackId).mapId).tracks.find((t) => t.id === trackId);
    this.world = getWorld(this.track.mapId);
    this.keys = new Set(); this.prevKeys = new Set();
    this.paused = false; this.disposed = false;
    this.remotes = new Map();
    this.camMode = 0; this.time = 0; this.acc = 0;
    this.popups = [];
    this.ghostRec = []; this.ghostT = 0; this.ghost = null;
    this.frozen = false;
    this.buildScene();
    this.buildHUD();
    this.bindInput();
    this.startRun(true);
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }
  buildScene() {
    this.view = new WorldView(this.world, this.renderer, this.settings.quality);
    if (this.settings.weather && this.settings.weather !== 'Dynamique') { this.view.weather.fixed = true; this.view.setWeather(this.settings.weather, true); }
    this.scene = this.view.scene;
    this.camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.1, 6000);
    this.skier = new Skier(this.world, skiStats(this.profile.equip));
    this.model = new SkierModel(this.profile.equip, this.profile.avatar);
    this.scene.add(this.model.root);
    this.skier.on((t, d) => this.onPhysics(t, d));
    this.camPos = new THREE.Vector3(); this.camLook = new THREE.Vector3(); this.camYaw = 0; this.shake = 0;
    this.onResize = () => { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); this.renderer.setSize(innerWidth, innerHeight); };
    addEventListener('resize', this.onResize);
  }

  // ---------------- HUD ----------------
  buildHUD() {
    const h = document.createElement('div');
    h.className = 'hud';
    h.innerHTML = `
      <div class="hud-tl">
        <div class="hud-track"><span class="dot ${this.track.diff}"></span> <b>${this.track.name}</b> · ${MODE_LABEL[this.mp ? 'mp' : this.mode]}</div>
        <div class="hud-timer" data-k="timer">0:00.00</div>
        <div class="hud-split" data-k="split"></div>
        <div class="hud-pos" data-k="pos"></div>
      </div>
      <div class="hud-tr">
        <div class="hud-score"><span data-k="score">0</span><small>pts</small></div>
        <div class="hud-coins">🪙 <span data-k="coins">${this.profile.coins}</span></div>
        <div class="hud-ch" data-k="ch"></div>
      </div>
      <div class="hud-combo" data-k="combo"></div>
      <div class="hud-popups" data-k="popups"></div>
      <div class="hud-center" data-k="center"></div>
      <div class="hud-balance" data-k="balance"><div class="bal-zone"></div><div class="bal-needle" data-k="needle"></div><label>ÉQUILIBRE (Q/D)</label></div>
      <div class="hud-prompt" data-k="prompt"></div>
      <div class="hud-bl">
        <div class="hud-speed"><span data-k="speed">0</span><small>km/h</small></div>
        <div class="hud-state" data-k="state"></div>
      </div>
      <canvas class="hud-map" width="180" height="180" data-k="map"></canvas>
      <div class="hud-stand" data-k="stand"></div>
      <div class="hud-chat" data-k="chat"></div>
      <input class="hud-chatin" data-k="chatin" maxlength="120" placeholder="Message… (Entrée)">
      <div class="hud-help" data-k="help">
        <b>Q/A D</b> tourner · <b>Z/W</b> accélérer · <b>S</b> freiner · <b>Maj</b> déraper · <b>Espace</b> (maintenir) sauter<br>
        En l'air : <b>Q/D</b> spin · <b>Z/S</b> front/backflip · <b>Maj</b>+flip = Cork · Grabs <b>J</b> Mute <b>K</b> Safety <b>L</b> Tail <b>U</b> Japan <b>I</b> Truckdriver<br>
        <b>E</b> télésiège · <b>R</b> recommencer · <b>C</b> caméra · <b>H</b> aide · <b>Échap</b> pause
      </div>
      <div class="pause" data-k="pause">
        <div class="panel">
          <h2>Pause</h2>
          <button data-a="resume" class="btn primary">Reprendre</button>
          <button data-a="restart" class="btn">Recommencer la descente</button>
          <button data-a="weather" class="btn">Météo : <span data-k="wname"></span></button>
          <button data-a="quit" class="btn danger">Quitter vers le menu</button>
        </div>
      </div>`;
    this.container.appendChild(h);
    this.hud = h;
    this.el = {};
    h.querySelectorAll('[data-k]').forEach((e) => (this.el[e.dataset.k] = e));
    h.querySelector('[data-a=resume]').onclick = () => this.setPause(false);
    h.querySelector('[data-a=restart]').onclick = () => { this.setPause(false); this.restart(); };
    h.querySelector('[data-a=quit]').onclick = () => this.quit();
    h.querySelector('[data-a=weather]').onclick = () => { const n = Object.keys(this.view.weatherPresets); const i = (n.indexOf(this.view.weather.name) + 1) % n.length; this.view.weather.fixed = true; this.view.setWeather(n[i]); this.el.wname.textContent = n[i]; };
    if (this.settings.hideHelp) this.el.help.style.display = 'none';
    if (!this.mp) { this.el.chat.style.display = 'none'; }
    this.renderChallenges();
    this.drawMapBase();
  }
  renderChallenges() {
    if (!this.challenges || !this.challenges.length) { this.el.ch.innerHTML = ''; return; }
    this.el.ch.innerHTML = '<div class="hud-ch-title">Défis du jour</div>' + this.challenges.map((c) => `<div class="${c.done ? 'done' : ''}">${c.done ? '✔' : '◻'} ${c.text} <small>${Math.min(c.progress, c.target)}/${c.target}</small></div>`).join('');
  }
  drawMapBase() {
    const w = this.world, c = document.createElement('canvas'); c.width = c.height = 180;
    const g = c.getContext('2d');
    const tr = this.track, z0 = tr.startZ - 40, z1 = tr.finishZ + 40;
    const span = Math.max(z1 - z0, 200);
    this.mapXf = (x) => 90 + (x - tr.path.x((z0 + z1) / 2)) * (170 / span);
    this.mapZf = (z) => 5 + ((z - z0) / span) * 170;
    g.fillStyle = 'rgba(230,240,250,0.9)'; g.fillRect(0, 0, 180, 180);
    g.lineCap = 'round';
    for (const t of w.tracks) {
      g.strokeStyle = { green: '#1fa64a', blue: '#1f6fe0', red: '#e0262f', black: '#222' }[t.diff]; g.globalAlpha = t.id === tr.id ? 0.9 : 0.25;
      g.lineWidth = Math.max(2, t.width * 170 / span);
      g.beginPath(); for (let z = t.path.zStart; z <= t.path.zEnd; z += 10) { const X = this.mapXf(t.path.x(z)), Y = this.mapZf(z); if (z === t.path.zStart) g.moveTo(X, Y); else g.lineTo(X, Y); } g.stroke();
    }
    g.globalAlpha = 1;
    g.fillStyle = '#555'; for (const m of w.modules) g.fillRect(this.mapXf(m.x) - 1.5, this.mapZf(m.z) - 1.5, 3, 3);
    g.strokeStyle = '#c1121f'; g.lineWidth = 1.5; for (const l of w.lifts) { g.beginPath(); g.moveTo(this.mapXf(l.x0), this.mapZf(l.z0)); g.lineTo(this.mapXf(l.x1), this.mapZf(l.z1)); g.stroke(); }
    this.mapBase = c;
  }
  drawMap() {
    const g = this.el.map.getContext('2d');
    g.clearRect(0, 0, 180, 180); g.drawImage(this.mapBase, 0, 0);
    const dot = (x, z, col, r = 4) => { g.fillStyle = col; g.beginPath(); g.arc(this.mapXf(x), this.mapZf(z), r, 0, 7); g.fill(); };
    for (const r of this.remotes.values()) if (r.pos) dot(r.pos.x, r.pos.z, '#ff9f1c', 3);
    if (this.ghost && this.ghostPos) dot(this.ghostPos.x, this.ghostPos.z, 'rgba(120,120,255,0.8)', 3);
    dot(this.skier.pos.x, this.skier.pos.z, '#ffffff', 5); dot(this.skier.pos.x, this.skier.pos.z, '#ff006e', 3.5);
  }
  popup(text, cls = '', dur = 1.6) {
    const d = document.createElement('div'); d.className = 'pop ' + cls; d.textContent = text;
    this.el.popups.prepend(d);
    setTimeout(() => d.classList.add('out'), dur * 1000); setTimeout(() => d.remove(), dur * 1000 + 500);
    while (this.el.popups.children.length > 5) this.el.popups.lastChild.remove();
  }
  center(text, dur = 1.5, cls = '') {
    this.el.center.innerHTML = text; this.el.center.className = 'hud-center show ' + cls;
    clearTimeout(this.centerT); if (dur) this.centerT = setTimeout(() => (this.el.center.className = 'hud-center'), dur * 1000);
  }

  // ---------------- Entrées ----------------
  bindInput() {
    this.kd = (e) => {
      if (this.chatOpen) { if (e.code === 'Enter') this.sendChat(); if (e.code === 'Escape') this.closeChat(); return; }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      sfx.init();
      if (e.code === 'Escape') return this.setPause(!this.paused);
      if (e.code === 'Enter' && this.mp) { this.openChat(); return; }
      if (this.paused) return;
      if (e.code === 'KeyR' && !e.repeat) this.restart();
      if (e.code === 'KeyC' && !e.repeat) { this.camMode = (this.camMode + 1) % 3; this.popup('Caméra : ' + ['Normale', 'Rapprochée', 'Large'][this.camMode], 'info'); }
      if (e.code === 'KeyH' && !e.repeat) this.el.help.style.display = this.el.help.style.display === 'none' ? '' : 'none';
      if (e.code === 'KeyE' && !e.repeat) this.tryLift();
      if (e.code === 'Tab') this.el.stand.classList.add('big');
      this.keys.add(e.code);
    };
    this.ku = (e) => { this.keys.delete(e.code); if (e.code === 'Tab') this.el.stand.classList.remove('big'); };
    this.blur = () => this.keys.clear();
    addEventListener('keydown', this.kd); addEventListener('keyup', this.ku); addEventListener('blur', this.blur);
  }
  openChat() { this.chatOpen = true; this.keys.clear(); this.el.chatin.style.display = 'block'; this.el.chatin.focus(); }
  closeChat() { this.chatOpen = false; this.el.chatin.value = ''; this.el.chatin.style.display = 'none'; this.el.chatin.blur(); }
  sendChat() { const t = this.el.chatin.value.trim(); if (t && this.mp) this.mp.net.send({ t: 'chat', text: t }); this.closeChat(); }
  addChat(from, country, text) {
    const d = document.createElement('div'); d.innerHTML = `<b>${flag(country)} ${escapeHtml(from)}</b> ${escapeHtml(text)}`;
    this.el.chat.appendChild(d); while (this.el.chat.children.length > 6) this.el.chat.firstChild.remove();
    setTimeout(() => d.classList.add('fade'), 12000);
  }
  input() {
    const k = (n) => KEYS[n].some((c) => this.keys.has(c));
    const gp = navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g) : null;
    let steer = (k('right') ? 1 : 0) - (k('left') ? 1 : 0);
    let up = k('up'), down = k('down'), jump = k('jump'), drift = k('drift');
    let grab = null;
    for (const g of Object.keys(GRABS)) if (k(g)) { grab = g; break; }
    if (gp) {
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (Math.abs(ax) > 0.2) steer = ax;
      if (ay < -0.5) up = true; if (ay > 0.5) down = true;
      if (gp.buttons[0]?.pressed) jump = true;
      if (gp.buttons[4]?.pressed || gp.buttons[5]?.pressed) drift = true;
      const map = { 1: 'mute', 2: 'safety', 3: 'tail', 6: 'japan', 7: 'truck' };
      for (const [b, g] of Object.entries(map)) if (gp.buttons[b]?.pressed) grab = g;
    }
    if (this.frozen) return { steer: 0, up: false, down: true, jump: false, drift: false, grab: null };
    return { steer, up, down, jump, drift, grab };
  }

  // ---------------- Déroulement de la descente ----------------
  async startRun(first = false) {
    const tr = this.track;
    const z = tr.startZ - 22;
    this.skier.reset(tr.path.x(z), z, 0);
    this.skier.distance = 0; this.skier.maxSpeed = 0;
    this.run = new RunSession(tr, this.world);
    this.run.on((t, d) => this.onRun(t, d));
    this.submitted = false; this.runId = null; this.ghostRec = []; this.ghostT = 0;
    this.el.split.textContent = ''; this.el.combo.innerHTML = '';
    if (first) this.view.preloadAround(this.skier.pos.x, this.skier.pos.z);
    if (!this.mp || this.mp.room.mode === 'free') {
      try {
        const r = await api.post('/api/run/start', { trackId: tr.id, mode: this.mp ? 'free' : this.mode });
        this.runId = r.runId;
      } catch (e) { this.center('⚠ ' + e.message + '<br><small>Votre descente ne pourra pas être enregistrée.</small>', 4, 'warn'); }
      if ((this.mode === 'timetrial' || this.mode === 'race') && !this.ghostLoaded) {
        this.ghostLoaded = true;
        try { const g = await api.get('/api/ghost?track=' + tr.id); if (g) this.setupGhost(g); } catch { /* pas de fantôme */ }
      }
    } else this.runId = this.mp.runId || null;
    this.center(`<div class="big">${tr.name}</div><div>${this.mode === 'free' ? 'Explorez librement — franchissez le portail START pour lancer le chrono' : 'Franchissez le portail START pour lancer le chrono'}</div>`, 3.5);
  }
  async rollFreeSession() {
    await this.submitRun('auto');
    this.run = new RunSession(this.track, this.world);
    this.run.on((t, d) => this.onRun(t, d));
    this.submitted = false; this.runId = null;
    try { this.runId = (await api.post('/api/run/start', { trackId: this.track.id, mode: 'free' })).runId; } catch { /* hors ligne */ }
  }
  restart() {
    if (this.mp) { // en multijoueur : retour au départ sans quitter la manche
      if (this.mp.room.mode === 'free') { const z = this.track.startZ - 12; this.skier.reset(this.track.path.x(z), z, 0, true); }
      else if (this.mp.room.mode === 'tricks' && this.mp.room.phase === 'running') { this.submitRun('restart'); this.mp.net.send({ t: 'needToken' }); this.startRun(); }
      return;
    }
    if (this.run && this.run.started && !this.submitted && this.run.events.length) this.submitRun('restart');
    this.startRun();
  }
  tryLift() {
    for (const l of this.world.lifts) {
      if (Math.hypot(this.skier.pos.x - l.x0, this.skier.pos.z - l.z0) < 14 && this.skier.state === 'ground') {
        if (this.run.started && !this.run.finished && this.mode !== 'free') { this.popup('Descente abandonnée', 'warn'); this.submitRun('lift'); }
        this.skier.startLift(l); this.popup('Télésiège : ' + (l.name || 'en route'), 'info', 2.5);
        return;
      }
    }
  }
  onPhysics(t, d) {
    if (t === 'trick') this.run.addTrick(d);
    if (t === 'land') {
      sfx.thump(Math.min(1.5, d.impact / 8));
      if (d.significant) {
        const L = LANDING[d.quality];
        this.popup(L.label, 'land-' + d.quality, 1.4);
        if (d.quality === 'perfect') sfx.ding(1320);
      }
      this.shake = Math.min(0.5, d.impact / 25);
    }
    if (t === 'crash') { this.run.crash(); this.center(`<div class="big crash">CHUTE !</div><div>${d.reason}</div>`, 2); this.shake = 0.6; sfx.thump(1.6); }
    if (t === 'grindStart') { this.popup((d.name || 'Rail') + (d.stance === 'perp' ? ' · Boardslide' : ' · 50-50'), 'grind', 1.2); }
    if (t === 'liftEnd') { this.popup('Arrivée au sommet', 'info'); if (this.mode !== 'free' && !this.mp) this.startRun(); }
  }
  onRun(t, d) {
    if (t === 'trick') {
      this.popup(`${d.name}  +${d.value.toLocaleString('fr-FR')}`, d.land === 'perfect' ? 'trick perfect' : d.land === 'crash' ? 'trick dead' : 'trick');
      this.updateChallengesLive(d);
    }
    if (t === 'chainEnd') {
      if (!d.dead && d.n > 1) this.popup(`COMBO x${d.n}  +${d.total.toLocaleString('fr-FR')}`, 'combo-bank', 2);
      if (d.dead && d.total > 0) this.popup(`Combo perdu (${d.total.toLocaleString('fr-FR')})`, 'trick dead', 2);
    }
    if (t === 'start') { this.popup('GO !', 'go', 1.2); sfx.ding(660); }
    if (t === 'gate') {
      if (!d.ok) { this.popup('Porte manquée !', 'warn', 2); return; }
      sfx.ding(990);
      if (this.mp && this.mp.room.mode === 'race') this.mp.net.send({ t: 'gate', i: d.i });
      if (this.ghost && this.ghost.splits && this.ghost.splits[d.i] != null) {
        const delta = d.t - this.ghost.splits[d.i];
        this.el.split.innerHTML = `CP ${d.i + 1} <b class="${delta <= 0 ? 'good' : 'bad'}">${delta <= 0 ? '−' : '+'}${Math.abs(delta).toFixed(2)}s</b>`;
      } else this.el.split.textContent = `CP ${d.i + 1} · ${fmtTime(d.t)}`;
    }
    if (t === 'finish') {
      if (this.mp && this.mp.room.mode === 'race') this.mp.net.send({ t: 'finish', timeMs: Math.round(d.time * 1000) });
      this.center(`<div class="big">ARRIVÉE</div><div>${fmtTime(d.time)}${d.missed ? ` · ${d.missed} porte(s) manquée(s) — chrono non homologué` : ''}</div>`, 3);
      sfx.ding(1500);
      if (this.mode !== 'free' || this.mp) this.submitRun('finish');
    }
  }
  updateChallengesLive() { /* la progression réelle est calculée par le serveur à la soumission */ }

  async submitRun(reason) {
    if (this.submitted || !this.runId) return;
    this.submitted = true;
    const log = this.run.log(this.skier);
    const runId = this.runId;
    const local = scoreRun(log.events).score;
    const ghost = log.finish != null && this.ghostRec.length ? JSON.stringify({ dt: 0.1, start: log.startT, splits: log.cps.map((c) => c.t), f: this.ghostRec }) : null;
    try {
      const res = await api.post('/api/run/submit', { runId, log, ghost });
      if (res.profile) { this.profile = res.profile; this.el.coins.textContent = res.profile.coins; }
      if (this.mp) this.mp.net.reportRun(res);
      if (!res.accepted) { this.popup('Descente refusée par le serveur : ' + res.reason, 'warn', 5); return; }
      if (reason === 'finish' && !this.mp) this.onResult && this.onResult({ res, log, local, track: this.track, mode: this.mode });
      else if (res.coins) this.popup(`+${res.coins} Ski Coins`, 'coins', 2.5);
      if (res.challenges?.length) for (const c of res.challenges) this.popup(`Défi réussi : ${c.text} (+${c.reward})`, 'coins', 4);
      if (res.achievements?.length) for (const a of res.achievements) this.popup(`Succès : ${a.name} (+${a.reward})`, 'coins', 4);
      if (this.mp && reason === 'finish' && this.mp.room.mode === 'tricks') { this.mp.net.send({ t: 'needToken' }); setTimeout(() => !this.disposed && this.startRun(), 1500); }
      if (this.challenges) api.get('/api/challenges').then((c) => { this.challenges = c.list; this.renderChallenges(); }).catch(() => {});
    } catch (e) { this.popup('Envoi impossible : ' + e.message, 'warn', 4); }
  }

  // ---------------- Fantôme (contre-la-montre) ----------------
  setupGhost(g) {
    try { this.ghost = JSON.parse(g.data); } catch { return; }
    this.ghost.timeMs = g.timeMs;
    this.ghostModel = new SkierModel(this.profile.equip, this.profile.avatar);
    this.ghostModel.root.traverse((o) => { if (o.isMesh) { o.material = o.material.clone ? (Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone()) : o.material; for (const m of [].concat(o.material)) { m.transparent = true; m.opacity = 0.35; m.depthWrite = false; } o.castShadow = false; } });
    this.scene.add(this.ghostModel.root);
    this.popup(`Fantôme chargé : record perso ${fmtTime(g.timeMs / 1000)}`, 'info', 3);
  }
  updateGhost() {
    if (!this.ghost || !this.run.started) { if (this.ghostModel) this.ghostModel.root.visible = false; return; }
    const t = this.run.t - this.run.startT + this.ghost.start;
    const f = this.ghost.f, i = Math.floor(t / this.ghost.dt);
    if (i < 0 || i >= f.length - 1) { this.ghostModel.root.visible = false; return; }
    const a = f[i], b = f[i + 1], k = t / this.ghost.dt - i;
    this.ghostModel.root.visible = true;
    this.ghostModel.root.position.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
    this.ghostModel.root.quaternion.set(a[3], a[4], a[5], a[6]).slerp(new THREE.Quaternion(b[3], b[4], b[5], b[6]), k);
    this.ghostPos = this.ghostModel.root.position;
    this.ghostModel.update(0.016, { state: 'ground', crouch: 0.3, speed: 20 });
  }

  // ---------------- Multijoueur ----------------
  attachMP(mp) {
    this.mp = mp;
    const net = mp.net;
    this.mpOff = [
      net.on('snap', (m) => this.onSnap(m)),
      net.on('left', (m) => this.removeRemote(m.id)),
      net.on('roster', (m) => { mp.room = m.room; this.syncRoster(); }),
      net.on('phase', (m) => this.onPhase(m.room)),
      net.on('stand', (m) => this.renderStandings(m.list, m.endsAt)),
      net.on('runToken', (m) => { mp.runId = m.runId; this.runId = m.runId; this.submitted = false; }),
      net.on('chat', (m) => this.addChat(m.from, m.country, m.text)),
      net.on('finished', (m) => { const r = this.remotes.get(m.id); if (r) this.popup(`${r.brief.name} a terminé : ${fmtTime(m.timeMs / 1000)}${m.dsq ? ' (DSQ)' : ''}`, 'info', 3); }),
      net.on('scored', (m) => { const r = this.remotes.get(m.id); if (r) this.popup(`${r.brief.name} : ${m.score.toLocaleString('fr-FR')} pts`, 'info', 3); }),
    ];
    this.el.chat.style.display = '';
    this.syncRoster();
    this.onPhase(mp.room);
  }
  syncRoster() {
    const ids = new Set(this.mp.room.players.map((p) => p.id));
    for (const id of [...this.remotes.keys()]) if (!ids.has(id)) this.removeRemote(id);
    for (const p of this.mp.room.players) {
      if (p.id === this.profile.id) continue;
      let r = this.remotes.get(p.id);
      if (!r) { r = { brief: p, buf: [], model: new SkierModel(p.equip, p.avatar) }; this.scene.add(r.model.root); this.remotes.set(p.id, r); this.makeTag(r); }
      else if (JSON.stringify(r.brief.equip) !== JSON.stringify(p.equip)) { r.model.setEquip(p.equip, p.avatar); r.brief = p; }
    }
  }
  makeTag(r) {
    const tex = nameTag(r.brief.name, flag(r.brief.country));
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    s.scale.set(2.6, 0.49, 1); s.position.y = 2.35; s.renderOrder = 10;
    r.model.root.add(s); r.tag = s;
  }
  removeRemote(id) { const r = this.remotes.get(id); if (!r) return; this.scene.remove(r.model.root); r.model.root.traverse((o) => o.geometry?.dispose()); this.remotes.delete(id); }
  onSnap(m) {
    for (const [id, s] of m.p) {
      if (id === this.profile.id) continue;
      const r = this.remotes.get(id); if (!r) continue;
      r.buf.push({ t: m.st, s }); if (r.buf.length > 30) r.buf.shift();
    }
  }
  updateRemotes(dt) {
    const renderT = this.mp.net.serverNow() - 260;
    for (const r of this.remotes.values()) {
      const b = r.buf; if (!b.length) { r.model.root.visible = false; continue; }
      r.model.root.visible = true;
      let i = b.length - 1; while (i > 0 && b[i - 1].t > renderT) i--;
      const A = b[Math.max(0, i - 1)], B = b[i];
      const k = B.t === A.t ? 1 : Math.min(1, Math.max(0, (renderT - A.t) / (B.t - A.t)));
      const pa = A.s.p, pb = B.s.p;
      r.model.root.position.set(pa[0] + (pb[0] - pa[0]) * k, pa[1] + (pb[1] - pa[1]) * k, pa[2] + (pb[2] - pa[2]) * k);
      const qa = new THREE.Quaternion(...A.s.q), qb = new THREE.Quaternion(...B.s.q);
      r.model.root.quaternion.copy(qa.slerp(qb, k));
      r.pos = r.model.root.position;
      const s = B.s;
      r.model.update(dt, { state: s.s, crouch: s.c, skid: s.sk, grab: s.g || null, stance: s.gs, bal: s.b, tuck: s.tk, speed: s.v, lean: 0 });
      if (r.tag) { const d = this.camera.position.distanceTo(r.model.root.position); r.tag.scale.set(2.6 * Math.max(1, d / 25), 0.49 * Math.max(1, d / 25), 1); }
    }
  }
  onPhase(room) {
    const mp = this.mp; mp.room = room;
    const prev = this.mpPhase; this.mpPhase = room.phase;
    if (room.mode === 'free') return;
    if (room.phase === 'countdown' && prev !== 'countdown') {
      const z = this.track.startZ - 12; this.skier.reset(this.track.path.x(z) + ((room.players.findIndex((p) => p.id === this.profile.id) % 6) - 2.5) * 3, z, 0);
      this.run = new RunSession(this.track, this.world); this.run.on((t, d) => this.onRun(t, d)); this.submitted = false;
      this.frozen = true;
      this.center(`<div class="big">${room.mode === 'race' ? 'COURSE' : room.mode === 'comp' ? `COMPÉTITION · Manche ${room.round}/${room.rounds}` : 'SESSION TRICKS'}</div><div>Départ imminent…</div>`, 0);
    }
    if (room.phase === 'running' && prev !== 'running') { this.frozen = false; this.center('<div class="big">GO !</div>', 1.2); }
    if (room.phase === 'running' && room.mode === 'tricks') { /* le joueur enchaîne les descentes */ }
    if (room.phase === 'interval' || room.phase === 'results') {
      this.frozen = false;
      if (this.run && !this.submitted && (room.mode === 'tricks' || room.mode === 'comp') && this.run.events.length) this.submitRun('end');
      const list = room.results || [];
      const rows = list.map((r) => `<tr class="${r.id === this.profile.id ? 'me' : ''}"><td>${r.pos}</td><td>${flag(r.country)} ${escapeHtml(r.name)}</td><td>${room.mode === 'race' ? (r.timeMs != null && !r.dsq ? fmtTime(r.timeMs / 1000) : r.dsq ? 'DSQ' : 'DNF') : (r.best || 0).toLocaleString('fr-FR')}</td><td>${r.reward ? '+' + r.reward + ' 🪙' : ''}</td></tr>`).join('');
      this.center(`<div class="big">${room.phase === 'results' ? 'RÉSULTATS' : `Fin de la manche ${room.round}`}</div><table class="res">${rows}</table>${room.phase === 'interval' ? '<div>Manche suivante dans quelques secondes…</div>' : '<div>Retour au salon…</div>'}`, room.phase === 'results' ? 12 : 6);
    }
    if (room.phase === 'lobby' && prev === 'results') { this.dispose(); this.onExit && this.onExit({ toLobby: true }); }
  }
  renderStandings(list, endsAt) {
    const mine = list.find((x) => x.id === this.profile.id);
    if (mine) this.el.pos.innerHTML = `Position <b>${mine.pos}</b>/${list.length}`;
    const rem = Math.max(0, (endsAt - this.mp.net.serverNow()) / 1000);
    this.el.stand.innerHTML = `<div class="st-h">${this.mp.room.mode === 'race' ? 'Course' : 'Classement live'} · ${Math.floor(rem / 60)}:${String(Math.floor(rem % 60)).padStart(2, '0')}</div>` + list.map((r) => `<div class="${r.id === this.profile.id ? 'me' : ''}"><span>${r.pos}</span> ${flag(r.country)} ${escapeHtml(r.name)} <b>${this.mp.room.mode === 'race' ? (r.timeMs != null ? (r.dsq ? 'DSQ' : fmtTime(r.timeMs / 1000)) : `CP ${r.gates}`) : (r.best || 0).toLocaleString('fr-FR')}</b></div>`).join('');
  }

  // ---------------- Boucle ----------------
  setPause(p) { this.paused = p; this.el.pause.classList.toggle('show', p); this.el.wname.textContent = this.view.weather.name; this.keys.clear(); }
  quit() {
    if (this.run && this.run.started && !this.submitted && (this.run.events.length || this.mode === 'free')) this.submitRun('quit');
    else if (this.mode === 'free' && !this.submitted && this.run && this.run.t > 20) this.submitRun('quit');
    this.dispose(); this.onExit && this.onExit({});
  }
  loop(now) {
    if (this.disposed) return;
    requestAnimationFrame(this.loop);
    let dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    if (this.paused) { this.renderer.render(this.scene, this.camera); return; }
    this.time += dt;
    // physique à pas fixe
    this.acc += dt;
    const inp = this.input();
    let steps = 0;
    while (this.acc >= DT && steps < 24) {
      const prev = { ...this.skier.pos };
      this.skier.step(inp);
      this.run.tick(this.skier);
      if (this.skier.state !== 'lift') this.run.checkGates(prev, this.skier.pos);
      this.acc -= DT; steps++;
    }
    // en ski libre, la session est envoyée au serveur toutes les 10 minutes (stats, coins, défis)
    const freeSession = this.mode === 'free' || (this.mp && this.mp.room.mode === 'free');
    if (freeSession && this.run.t > 600 && !this.submitted && this.runId) this.rollFreeSession();
    // enregistrement du fantôme
    if (this.run.started && !this.run.finished) { this.ghostT += dt; if (this.ghostT >= 0.1) { this.ghostT -= 0.1; const p = this.skier.pos, q = this.skier.q; this.ghostRec.push([+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +q[0].toFixed(3), +q[1].toFixed(3), +q[2].toFixed(3), +q[3].toFixed(3)]); } }
    // modèle local
    const sk = this.skier;
    const R = this.model.root;
    R.position.set(sk.pos.x, sk.pos.y, sk.pos.z);
    const tq = new THREE.Quaternion(...sk.q);
    if (sk.state === 'ground') R.quaternion.slerp(tq, Math.min(1, dt * 14)); else R.quaternion.copy(tq);
    this.model.update(dt, { state: sk.state, crouch: sk.crouch, lean: sk.lean, skid: sk.skid, grab: sk.grab, stance: sk.grind?.stance, bal: sk.grind?.bal, tuck: sk.tuck, speed: sk.speed(), push: inp.up && sk.speed() < 9 && sk.state === 'ground' ? 1 : 0 });
    this.updateCamera(dt);
    this.updateGhost();
    if (this.mp) {
      this.updateRemotes(dt);
      this.netT = (this.netT || 0) + dt;
      if (this.netT > 1 / 15) { this.netT = 0; this.mp.net.send({ t: 'state', s: sk.netState(), prog: this.track.distAtZ(sk.pos.z) }); }
    }
    this.view.update(dt, this.time, this.camera.position, R.position);
    this.updateHUD(inp);
    sfx.update(sk.speed(), Math.abs(sk.lean) + Math.abs(sk.skid), sk.state === 'grind', sk.state === 'air');
    this.renderer.render(this.scene, this.camera);
  }
  // Avance la simulation sans dépendre du temps réel (outil de test automatisé)
  debugAdvance(steps, inp = {}, render = true) {
    const I = { steer: 0, up: false, down: false, jump: false, drift: false, grab: null, ...inp };
    if (!render) { for (let i = 0; i < steps; i++) { const prev = { ...this.skier.pos }; this.skier.step(I); this.run.tick(this.skier); this.run.checkGates(prev, this.skier.pos); } return null; }
    for (let i = 0; i < steps; i++) {
      const prev = { ...this.skier.pos };
      this.skier.step(I); this.run.tick(this.skier); this.run.checkGates(prev, this.skier.pos);
      if (i % 12 === 0) this.updateCamera(DT * 12);
    }
    const sk = this.skier;
    this.model.root.position.set(sk.pos.x, sk.pos.y, sk.pos.z);
    this.model.root.quaternion.set(...sk.q);
    this.model.update(steps * DT, { state: sk.state, crouch: sk.crouch, lean: sk.lean, skid: sk.skid, grab: sk.grab, stance: sk.grind?.stance, bal: sk.grind?.bal, tuck: sk.tuck, speed: sk.speed() });
    this.updateCamera(0.05);
    this.view.update(0.016, this.time, this.camera.position, this.model.root.position);
    this.updateHUD();
    this.renderer.render(this.scene, this.camera);
    return { state: sk.state, pos: { ...sk.pos }, speed: sk.speed(), air: sk.air && { spin: sk.air.spin, flip: sk.air.flip }, grab: sk.grab, score: this.run.liveScore(), events: this.run.events.length };
  }
  updateCamera(dt) {
    const sk = this.skier, cam = this.camera;
    const target = new THREE.Vector3(sk.pos.x, sk.pos.y + 1.2, sk.pos.z);
    const hs = Math.hypot(sk.vel.x, sk.vel.z);
    let wantYaw = this.camYaw;
    if (sk.state === 'ground' || sk.state === 'grind') wantYaw = hs > 1.5 ? Math.atan2(sk.vel.x, sk.vel.z) : sk.heading;
    else if (sk.state === 'lift') wantYaw = sk.heading;
    else if (sk.state === 'air' && hs > 2) wantYaw = Math.atan2(sk.vel.x, sk.vel.z);
    let d = ((wantYaw - this.camYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    this.camYaw += d * Math.min(1, dt * (sk.state === 'air' ? 1.5 : 3.5));
    const trick = sk.state === 'air' && sk.air && (Math.abs(sk.air.spinVel) > 100 || Math.abs(sk.air.flipVel) > 100 || sk.grab);
    let dist = [6.2, 4.2, 9][this.camMode], hgt = [2.3, 1.6, 3.6][this.camMode];
    if (sk.state === 'air') { dist += trick ? -1.4 : 1.2; hgt += trick ? 0.2 : 1.0; }
    if (sk.state === 'lift') { dist = 9; hgt = 3; }
    if (sk.state === 'crash') { dist = 7; hgt = 3.2; }
    const want = target.clone().add(new THREE.Vector3(-Math.sin(this.camYaw) * dist, hgt, -Math.cos(this.camYaw) * dist));
    const gy = this.world.groundH(want.x, want.z) + 1.0;
    if (want.y < gy) want.y = gy;
    if (!this.camInit) { this.camPos.copy(want); this.camLook.copy(target); this.camInit = true; }
    this.camPos.lerp(want, Math.min(1, dt * (sk.state === 'air' ? 4 : 7)));
    this.camLook.lerp(target, Math.min(1, dt * 12));
    cam.position.copy(this.camPos);
    if (this.shake > 0) { cam.position.x += (Math.random() - 0.5) * this.shake; cam.position.y += (Math.random() - 0.5) * this.shake; this.shake = Math.max(0, this.shake - dt * 1.5); }
    cam.lookAt(this.camLook);
    const fov = 70 + Math.min(14, sk.speed() * 0.35);
    if (Math.abs(cam.fov - fov) > 0.1) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 3); cam.updateProjectionMatrix(); }
  }
  updateHUD() {
    const sk = this.skier, run = this.run, E = this.el;
    this.hudT = (this.hudT || 0) + 1;
    E.speed.textContent = Math.round(sk.speed() * 3.6);
    E.score.textContent = run.liveScore().toLocaleString('fr-FR');
    const t = run.started ? (run.finished ? run.finishT : run.t - run.startT) : 0;
    if (this.mp && this.mp.room.mode === 'race' && (this.mp.room.phase === 'running' || this.mp.room.phase === 'countdown')) {
      const rt = (this.mp.net.serverNow() - this.mp.room.startAt) / 1000;
      E.timer.textContent = rt < 0 ? `Départ dans ${Math.ceil(-rt)}` : fmtTime(run.finished ? run.finishT : rt);
    } else E.timer.textContent = run.started ? fmtTime(t) : (this.mode === 'free' ? 'Ski libre' : 'Prêt');
    // combo en cours
    if (run.chainEvents.length) {
      const cv = run.chainValue();
      const names = run.chainEvents.slice(-4).map((e) => `<span>${e._v.toLocaleString('fr-FR')}</span>`).join(' + ');
      E.combo.innerHTML = `<div class="cmb-mult">x${cv.mult.toFixed(1)}</div><div class="cmb-val">${cv.total.toLocaleString('fr-FR')}</div><div class="cmb-list">${names}</div><div class="cmb-bar" style="width:${Math.max(0, 100 - (run.groundAccum / 1.1) * 100)}%"></div>`;
      E.combo.classList.add('show');
    } else E.combo.classList.remove('show');
    // trick en cours dans les airs (score temps réel)
    let st = '';
    if (sk.state === 'air' && sk.air) {
      const a = sk.air;
      const spin = Math.round(Math.abs(a.spin) / 180) * 180, fl = Math.round(Math.abs(a.flip) / 360);
      st = `<b>${spin ? spin + '°' : ''}${fl ? ` ${fl} flip${fl > 1 ? 's' : ''}` : ''}${a.cork && fl ? ' (cork)' : ''}</b>${sk.grab ? ' · ' + GRABS[sk.grab].name : ''}<br><small>Air ${(sk.time - a.t0).toFixed(1)}s · ${a.maxH.toFixed(1)} m</small>`;
    } else if (sk.state === 'grind') st = `<b>GRIND</b> ${sk.grind.len.toFixed(1)} m`;
    else if (sk.state === 'lift') st = '<b>Télésiège</b>';
    E.state.innerHTML = st;
    // équilibre sur rail
    if (sk.state === 'grind') { E.balance.classList.add('show'); E.needle.style.left = `${50 + sk.grind.bal * 50}%`; } else E.balance.classList.remove('show');
    // invite télésiège
    let prompt = '';
    if (sk.state === 'ground') for (const l of this.world.lifts) if (Math.hypot(sk.pos.x - l.x0, sk.pos.z - l.z0) < 14) prompt = `<kbd>E</kbd> Monter dans ${l.name || 'le télésiège'}`;
    E.prompt.innerHTML = prompt; E.prompt.classList.toggle('show', !!prompt);
    if (this.hudT % 4 === 0) this.drawMap();
  }
  dispose() {
    this.disposed = true;
    removeEventListener('keydown', this.kd); removeEventListener('keyup', this.ku); removeEventListener('blur', this.blur); removeEventListener('resize', this.onResize);
    if (this.mpOff) for (const f of this.mpOff) f();
    this.hud.remove();
    this.view.dispose();
    sfx.update(0, 0, false, false);
  }
}
export function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
