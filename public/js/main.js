// Application : écrans et navigation. Toutes les données de joueur viennent du serveur.
import * as THREE from 'three';
import { MAP_DEFS, TRACKS, getWorld, trackById, DIFF_LABEL, KIND_LABEL } from '/shared/maps.js';
import { ITEMS, itemById, SHOP_CATEGORIES, SLOT_LABEL, SLOTS, SKI_TYPES } from '/shared/items.js';
import { COUNTRIES, flag } from '/shared/countries.js';
import { xpForLevel } from '/shared/progression.js';
import { scoreRun } from '/shared/tricks.js';
import { api } from './api.js';
import { RealtimeNet } from './rt.js';
import { Game, fmtTime, escapeHtml as esc } from './game.js';
import { MenuScene, drawTrackPreview } from './preview.js';
import { sfx } from './audio.js';

const $ui = document.getElementById('ui');
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('gl'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.78;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const settings = Object.assign({ quality: 'high', weather: 'Dynamique', volume: 0.6, hideHelp: false, scale: 1 }, JSON.parse(localStorage.getItem('cork_settings') || '{}'));
const saveSettings = () => { localStorage.setItem('cork_settings', JSON.stringify(settings)); applySettings(); };
function applySettings() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * (settings.quality === 'low' ? 0.7 : settings.quality === 'medium' ? 0.85 : 1) * settings.scale);
  renderer.shadowMap.enabled = settings.quality !== 'low';
  sfx.setVolume(settings.volume);
}
applySettings();

const state = { profile: null, net: null, game: null, screen: null, lbOpts: null, tracksInfo: null, mp: null };
const menu = new MenuScene(renderer);
let previewRect = null;

// ---------- utilitaires d'interface ----------
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
function toast(msg, cls = '') { const d = document.createElement('div'); d.className = cls; d.textContent = msg; document.getElementById('toast').appendChild(d); setTimeout(() => d.remove(), 3500); }
const fmtN = (n) => (n ?? 0).toLocaleString('fr-FR');
const fmtDate = (t) => new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
const avatarHtml = (a, cls = '') => `<span class="avatar ${cls}" style="background:${esc((a && a.color) || '#2d6cdf')}">${esc((a && a.icon) || '⛷')}</span>`;
const lvlOf = () => state.profile.level;
function show(el) { $ui.innerHTML = ''; $ui.appendChild(el); }
function loading(on, text = 'Chargement…') { const l = document.getElementById('loading'); l.querySelector('.ld-text').textContent = text; l.classList.toggle('off', !on); }
const ICONS = ['⛷', '🏂', '🎿', '❄', '🏔', '🦊', '🐺', '🦅', '🔥', '⚡', '👑', '🐧', '🌲', '☀', '🚀', '💀'];
const COLORS = ['#2d6cdf', '#e0262f', '#1fa64a', '#ff7b00', '#8338ec', '#ff006e', '#00b4d8', '#111111', '#ffbe0b', '#6c757d'];
const SKINS = ['#f5d0b0', '#e0ac69', '#c68642', '#8d5524', '#5c3a1e'];
const valueFmt = (board, v) => (board === 'time' ? fmtTime(v / 1000) : fmtN(v));

// ---------- boucle de rendu des menus ----------
let lastT = performance.now();
function menuLoop(t) {
  requestAnimationFrame(menuLoop);
  const dt = Math.max(0, Math.min(0.1, (t - lastT) / 1000)); lastT = t;
  if (state.game) return;
  const pb = document.querySelector('.preview-box canvas');
  previewRect = pb ? { canvas: pb } : null;
  menu.render(dt, previewRect);
}
requestAnimationFrame(menuLoop);
addEventListener('resize', () => { if (!state.game) renderer.setSize(innerWidth, innerHeight); });

// ---------- démarrage ----------
async function boot() {
  loading(true, 'Connexion au serveur…');
  // pré-calcul des mondes (géométrie partagée avec le serveur)
  if (api.token) {
    try { state.profile = await api.get('/api/me'); } catch { api.setToken(null); }
  }
  loading(false);
  if (state.profile) onLogged(); else authScreen();
}
function onLogged() {
  menu.setEquip(state.profile.equip, state.profile.avatar);
  if (state.net) state.net.close();
  state.net = new RealtimeNet(state.profile);
  state.net.on('error', (m) => toast(m.msg, 'err'));
  mainMenu();
}
async function refreshProfile() { state.profile = await api.get('/api/me'); state.net && state.net.setProfile(state.profile); return state.profile; }

// ---------- authentification ----------
function authScreen() {
  state.screen = 'auth';
  let mode = 'login', icon = ICONS[0], color = COLORS[0];
  const countries = Object.entries(COUNTRIES).sort((a, b) => a[1].localeCompare(b[1], 'fr'));
  const guess = (navigator.language || 'fr-FR').split('-')[1] || 'FR';
  const el = h(`<div class="auth">
    <div class="title-hero"><div class="logo">CORK<span>SKI</span></div><p>Ski freestyle 3D multijoueur. Rails, kickers, halfpipes, courses — et des classements mondiaux alimentés par de vrais joueurs.</p></div>
    <div class="panel">
      <div class="tabs"><button class="tab on" data-m="login">Connexion</button><button class="tab" data-m="register">Créer un compte</button></div>
      <h2 data-k="title">Bon retour !</h2>
      <label class="field">Pseudo<input data-k="name" maxlength="16" autocomplete="username"></label>
      <label class="field">Mot de passe<input data-k="pw" type="password" autocomplete="current-password"></label>
      <div data-k="reg" class="hidden" style="display:flex;flex-direction:column;gap:12px">
        <label class="field">Pays<select data-k="country">${countries.map(([c, n]) => `<option value="${c}" ${c === guess ? 'selected' : ''}>${flag(c)} ${n}</option>`).join('')}</select></label>
        <div class="field">Avatar<div class="icons">${ICONS.map((i, k) => `<button data-i="${i}" class="${k ? '' : 'on'}">${i}</button>`).join('')}</div><div class="colors">${COLORS.map((c, k) => `<button data-c="${c}" style="background:${c}" class="${k ? '' : 'on'}"></button>`).join('')}</div></div>
      </div>
      <div class="err-msg" data-k="err"></div>
      <button class="btn primary" data-k="go">Se connecter</button>
    </div></div>`);
  const q = (k) => el.querySelector(`[data-k=${k}]`);
  el.querySelectorAll('.tab').forEach((b) => (b.onclick = () => {
    mode = b.dataset.m; el.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === b));
    q('reg').classList.toggle('hidden', mode !== 'register'); q('title').textContent = mode === 'login' ? 'Bon retour !' : 'Nouveau rider'; q('go').textContent = mode === 'login' ? 'Se connecter' : 'Créer mon compte';
  }));
  el.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { icon = b.dataset.i; el.querySelectorAll('[data-i]').forEach((x) => x.classList.toggle('on', x === b)); }));
  el.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => { color = b.dataset.c; el.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('on', x === b)); }));
  const submit = async () => {
    q('err').textContent = '';
    try {
      const body = { name: q('name').value.trim(), password: q('pw').value };
      const r = mode === 'login' ? await api.post('/api/login', body) : await api.post('/api/register', { ...body, country: q('country').value, avatar: { icon, color, skin: SKINS[1] } });
      api.setToken(r.token); state.profile = r.profile; onLogged();
    } catch (e) { q('err').textContent = e.message; }
  };
  q('go').onclick = submit;
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  show(el);
  setTimeout(() => q('name').focus(), 50);
}

// ---------- menu principal ----------
function topbar() {
  const p = state.profile;
  const cur = xpForLevel(p.level), next = xpForLevel(p.level + 1);
  return `<div class="topbar">
    <div class="panel pcard">${avatarHtml(p.avatar)}<div><div><b>${esc(p.name)}</b> ${flag(p.country)}</div><div class="lvl">Niveau ${p.level} · ${fmtN(p.xp - cur)}/${fmtN(next - cur)} XP</div><div class="xpbar"><div style="width:${Math.min(100, ((p.xp - cur) / (next - cur)) * 100)}%"></div></div></div></div>
    <div class="panel coins">🪙 ${fmtN(p.coins)} <small style="font-size:11px;color:var(--mut)">Ski Coins</small></div>
  </div>`;
}
function mainMenu() {
  state.screen = 'menu'; menu.view = 'menu';
  const el = h(`<div class="screen">${topbar()}
    <div class="mainmenu">
      <div class="logo">CORK<span>SKI</span></div>
      <button class="mm-btn big" data-a="play">Jouer <small>modes solo</small></button>
      <button class="mm-btn" data-a="tracks">Choisir une piste <small>16 pistes · 6 montagnes</small></button>
      <button class="mm-btn" data-a="mp">Multijoueur <small>courses · sessions · compét</small></button>
      <button class="mm-btn" data-a="shop">Magasin</button>
      <button class="mm-btn" data-a="char">Personnage</button>
      <button class="mm-btn" data-a="lb">Classements <small>mondiaux</small></button>
      <button class="mm-btn" data-a="ch">Défis & Succès</button>
      <button class="mm-btn" data-a="stats">Statistiques</button>
      <button class="mm-btn" data-a="set">Paramètres</button>
      <button class="btn small" data-a="logout" style="margin-top:6px;align-self:flex-start">Se déconnecter</button>
    </div>
    <div class="online" data-k="online"></div></div>`);
  const act = { play: playModes, tracks: () => trackSelect(null), mp: mpScreen, shop: () => shopScreen(), char: charScreen, lb: () => lbScreen(), ch: challengesScreen, stats: statsScreen, set: settingsScreen,
    logout: async () => { try { await api.post('/api/logout'); } catch { /* ignore */ } api.setToken(null); state.profile = null; state.net && state.net.close(); state.net = null; authScreen(); } };
  el.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => { sfx.init(); act[b.dataset.a](); }));
  show(el);
  api.get('/api/health').then((r) => { const o = el.querySelector('[data-k=online]'); if (o) o.textContent = `${fmtN(r.players)} joueurs inscrits`; }).catch(() => {});
}
function header(title, back = mainMenu, extra = '') {
  requestAnimationFrame(() => document.querySelector('#ui > .screen')?.classList.add('dim'));
  return `<div class="screen-h"><button class="btn back" data-back>←</button><h1>${title}</h1><div class="sp"></div>${extra}<div class="panel coins" style="padding:8px 14px">🪙 ${fmtN(state.profile.coins)}</div></div>`;
}
function wireBack(el, back = mainMenu) { el.querySelector('[data-back]').onclick = back; el.addEventListener('keydown', (e) => e.key === 'Escape' && back()); }

// ---------- modes ----------
const MODES = [
  { id: 'free', ic: '🏔', name: 'Ski libre', desc: 'Explorez les montagnes, prenez les télésièges, enchaînez les tricks sans contrainte.', filter: () => true },
  { id: 'race', ic: '⏱', name: 'Course', desc: 'Descendez une piste le plus vite possible, en passant toutes les portes.', filter: (t) => t.boards.includes('time') },
  { id: 'freestyle', ic: '🤸', name: 'Freestyle', desc: 'Marquez le meilleur score de tricks du départ à l\'arrivée.', filter: (t) => t.boards.includes('score') },
  { id: 'timetrial', ic: '👻', name: 'Contre-la-montre', desc: 'Battez votre propre record face à votre fantôme, avec écarts aux portes.', filter: (t) => t.boards.includes('time') },
  { id: 'challenge', ic: '🎯', name: 'Défis', desc: 'Accomplissez les défis du jour pour gagner des Ski Coins.', filter: () => true },
  { id: 'comp', ic: '🏆', name: 'Compétition', desc: 'Affrontez d\'autres joueurs sur plusieurs manches (multijoueur).', filter: () => true },
];
function playModes() {
  state.screen = 'modes';
  const el = h(`<div class="screen">${header('Jouer')}<div class="modes">${MODES.map((m) => `<button class="panel mode-card" data-m="${m.id}"><div class="ic">${m.ic}</div><h3>${m.name}</h3><p>${m.desc}</p></button>`).join('')}</div></div>`);
  wireBack(el);
  el.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => (b.dataset.m === 'comp' ? mpScreen('comp') : trackSelect(b.dataset.m))));
  show(el);
}

// ---------- choix de piste ----------
function trackFeatures(world, t) {
  const inT = (x, z) => z >= t.startZ - 5 && z <= t.finishZ + 5 && Math.abs(x - t.path.x(z)) < t.width / 2 + 8;
  const cnt = {};
  for (const m of world.modules) if (inT(m.x, m.z)) { const k = m.type === 'kicker' ? (m.deck > 0 ? 'Tables' : m.natural ? 'Corniches' : 'Kickers') : { landing: null, roller: 'Rollers', quarter: 'Quarterpipes/Wallrides', spine: 'Spines', halfpipe: 'Halfpipes', platform: 'Escaliers' }[m.type]; if (k) cnt[k] = (cnt[k] || 0) + 1; }
  for (const r of world.rails) if (inT(r.pts[0].x, r.pts[0].z)) { const k = { rail: 'Rails', handrail: 'Handrails', box: 'Boxes', ledge: 'Ledges', tube: 'Tubes' }[r.kind]; cnt[k] = (cnt[k] || 0) + 1; }
  return Object.entries(cnt).map(([k, v]) => `${v} ${k}`).join(' · ') || 'Piste naturelle';
}
async function trackSelect(mode) {
  state.screen = 'tracks';
  const md = MODES.find((m) => m.id === mode);
  loading(true, 'Préparation des montagnes…');
  await new Promise((r) => setTimeout(r, 30));
  const worlds = Object.fromEntries(MAP_DEFS.map((d) => [d.id, getWorld(d.id)]));
  loading(false);
  const el = h(`<div class="screen">${header(md ? `${md.name} · Choisir une piste` : 'Choisir une piste', md ? playModes : mainMenu)}
    <div class="tabs" data-k="kf"><button class="tab on" data-f="">Toutes</button><button class="tab" data-f="race">Courses</button><button class="tab" data-f="freestyle">Freestyle</button><button class="tab" data-f="free">Ski libre</button></div>
    <div class="maps scroll" data-k="maps"></div></div>`);
  wireBack(el, md ? playModes : mainMenu);
  const render = (kf) => {
    const box = el.querySelector('[data-k=maps]'); box.innerHTML = '';
    for (const d of MAP_DEFS) {
      const w = worlds[d.id];
      const ts = w.tracks.filter((t) => (!md || md.filter(t)) && (!kf || t.kind === kf));
      if (!ts.length) continue;
      const sec = h(`<div><div class="map-h"><h2>${d.name}</h2><span>${d.type} — ${d.desc}</span></div><div class="tracks"></div></div>`);
      for (const t of ts) {
        const locked = t.unlockLevel > lvlOf();
        const info = state.tracksInfo && state.tracksInfo.find((x) => x.id === t.id);
        const bd = t.boards[0];
        const wr = info?.boards[bd]?.wr, pb = info?.boards[bd]?.pb;
        const card = h(`<div class="panel tcard ${locked ? 'locked' : ''}">
          <canvas width="660" height="300"></canvas>
          ${locked ? `<div class="lock">🔒 Niveau ${t.unlockLevel}</div>` : ''}
          <div class="tb">
            <h3><span class="dot ${t.diff}"></span>${t.name}</h3>
            <div class="meta"><span class="chip">${DIFF_LABEL[t.diff]}</span><span class="chip">${KIND_LABEL[t.kind]}</span><span class="chip">${(t.length / 1000).toFixed(2)} km</span><span class="chip">↓ ${t.drop} m</span></div>
            <p>${t.desc}</p>
            <div class="feat">${trackFeatures(w, t)}</div>
            <div class="rec"><span>🌍 ${wr ? `${flag(wr.country)} ${esc(wr.name)} — <b>${valueFmt(bd, wr.value)}</b>` : '<span class="mut">Aucun record — soyez le premier !</span>'}</span><span>${pb ? `Vous : <b>${valueFmt(bd, pb.value)}</b> (#${pb.rank})` : ''}</span></div>
            <div class="acts">
              <button class="btn primary small" data-play ${locked ? 'disabled' : ''}>${md ? 'Jouer' : 'Ski libre'}</button>
              ${!md ? `<button class="btn small" data-mode="${t.kind === 'race' ? 'race' : 'freestyle'}" ${locked ? 'disabled' : ''}>${t.kind === 'race' ? 'Course' : 'Freestyle'}</button>` : ''}
              <button class="btn small" data-lb>🏆 Classement</button>
            </div>
          </div></div>`);
        requestAnimationFrame(() => drawTrackPreview(card.querySelector('canvas'), w, t));
        card.querySelector('[data-play]').onclick = () => startGame(t.id, md ? md.id : 'free');
        card.querySelector('[data-mode]')?.addEventListener('click', (e) => startGame(t.id, e.target.dataset.mode));
        card.querySelector('[data-lb]').onclick = () => lbScreen(t.id, () => trackSelect(mode));
        sec.querySelector('.tracks').appendChild(card);
      }
      box.appendChild(sec);
    }
  };
  el.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { el.querySelectorAll('[data-f]').forEach((x) => x.classList.toggle('on', x === b)); render(b.dataset.f); }));
  show(el);
  render('');
  api.get('/api/tracks').then((r) => { state.tracksInfo = r; if (state.screen === 'tracks') render(el.querySelector('[data-f].on').dataset.f); }).catch(() => {});
}

// ---------- lancement d'une partie ----------
async function startGame(trackId, mode, mp = null) {
  loading(true, 'Construction de la montagne…');
  await new Promise((r) => setTimeout(r, 40));
  let challenges = null;
  if (mode === 'challenge') { try { challenges = (await api.get('/api/challenges')).list; } catch { /* ignore */ } }
  $ui.innerHTML = '';
  try {
    state.game = new Game({
      renderer, container: $ui, trackId, mode, profile: state.profile, settings, mp, challenges,
      onExit: (o) => { state.game = null; renderer.setSize(innerWidth, innerHeight); refreshProfile().then(() => { menu.setEquip(state.profile.equip, state.profile.avatar); if (o.toLobby && state.mp) lobbyScreen(); else if (state.mp) { state.net.send({ t: 'leave' }); state.mp = null; mainMenu(); } else mainMenu(); }); },
      onResult: (r) => resultsOverlay(r),
    });
    if (mp) state.game.attachMP(mp);
  } catch (e) { console.error(e); toast('Erreur : ' + e.message, 'err'); mainMenu(); }
  loading(false);
}
function resultsOverlay({ res, log, track, mode }) {
  const g = state.game; if (!g) return;
  g.setPause(false); g.paused = true;
  const tricks = scoreDetails(log);
  const lvl = res.levelUp;
  const el = h(`<div class="results"><div class="panel">
    <div class="row" style="justify-content:space-between"><h2 style="margin:0">${track.name} · Résultats</h2><span class="chip">Validé par le serveur ✔</span></div>
    ${res.worldRecord ? '<div class="wr">🏆 NOUVEAU RECORD DU MONDE !</div>' : ''}
    <div class="res-row">
      <div class="res-box"><div class="k">Score</div><div class="v">${fmtN(res.score)}</div>${res.newPB.score ? '<div class="pb">Record perso !</div>' : ''}${res.rank.score ? `<div class="mut">Rang mondial #${res.rank.score}</div>` : ''}</div>
      ${track.boards.includes('time') ? `<div class="res-box"><div class="k">Temps</div><div class="v">${res.timeMs ? fmtTime(res.timeMs / 1000) : '—'}</div>${res.timeMs ? (res.newPB.time ? '<div class="pb">Record perso !</div>' : '') : `<div class="mut">${log.missed ? 'Porte(s) manquée(s)' : 'Non homologué'}</div>`}${res.rank.time ? `<div class="mut">Rang mondial #${res.rank.time}</div>` : ''}</div>` : ''}
      <div class="res-box"><div class="k">Gains</div><div class="v">+${res.coins} 🪙</div><div class="mut">+${res.xp} XP</div></div>
    </div>
    ${lvl ? `<div class="res-box" style="border-color:var(--gold)"><b>Niveau ${lvl.level} atteint !</b> +${lvl.coins} 🪙 ${lvl.tracks.length ? '· Pistes débloquées : ' + lvl.tracks.join(', ') : ''}</div>` : ''}
    ${(res.challenges || []).map((c) => `<div class="res-box">🎯 Défi réussi : ${esc(c.text)} (+${c.reward} 🪙)</div>`).join('')}
    ${(res.achievements || []).map((a) => `<div class="res-box">🏅 Succès : ${esc(a.name)} (+${a.reward} 🪙)</div>`).join('')}
    <div><div class="mut" style="margin-bottom:4px">Tricks (${tricks.length})</div><div class="tricklist">${tricks.map((t) => `<div>${esc(t.name)} — ${fmtN(t.v)}</div>`).join('') || '<div class="mut">Aucun trick</div>'}</div></div>
    <div class="row"><button class="btn primary" data-a="again">Rejouer</button><button class="btn" data-a="lb">Voir le classement</button><button class="btn" data-a="menu">Menu principal</button></div>
  </div></div>`);
  el.querySelector('[data-a=again]').onclick = () => { el.remove(); g.paused = false; g.startRun(); };
  el.querySelector('[data-a=lb]').onclick = () => { el.remove(); g.dispose(); state.game = null; renderer.setSize(innerWidth, innerHeight); refreshProfile().then(() => lbScreen(track.id, mainMenu, mode === 'race' || mode === 'timetrial' ? 'time' : 'score')); };
  el.querySelector('[data-a=menu]').onclick = () => { el.remove(); g.dispose(); state.game = null; renderer.setSize(innerWidth, innerHeight); refreshProfile().then(mainMenu); };
  $ui.appendChild(el);
}
// liste lisible des tricks, calculée avec la même fonction de score que le serveur
function scoreDetails(log) { return scoreRun(log.events).details; }

// ---------- classements ----------
async function lbScreen(trackId = null, back = mainMenu, board = null) {
  state.screen = 'lb';
  const t0 = trackId ? trackById(trackId) : TRACKS[0];
  state.lbOpts = { track: t0.id, board: board && t0.boards.includes(board) ? board : t0.boards[0], scope: 'global', period: 'all', page: 1, q: '' };
  const el = h(`<div class="screen">${header('Classements mondiaux', back)}
    <div class="lb">
      <div class="panel lb-side scroll">${MAP_DEFS.map((d) => `<h4>${d.name}</h4>${d.tracks.map((t) => `<button class="tsel" data-t="${t.id}"><span class="dot ${t.diff}"></span>${t.name}</button>`).join('')}`).join('')}
        <h4>Amis</h4><div data-k="friends" style="display:flex;flex-direction:column;gap:6px;padding:0 6px"></div>
      </div>
      <div class="panel lb-main">
        <div class="row" style="justify-content:space-between"><h2 style="margin:0" data-k="title"></h2><span class="mut" data-k="upd"></span></div>
        <div class="lb-ctrl">
          <div class="tabs" data-k="board"></div>
          <div class="tabs" data-k="scope"><button class="tab" data-s="global">🌍 Mondial</button><button class="tab" data-s="country">${flag(state.profile.country)} Pays</button><button class="tab" data-s="friends">👥 Amis</button></div>
          <div class="tabs" data-k="period"><button class="tab" data-p="week">Hebdomadaire</button><button class="tab" data-p="month">Mensuel</button><button class="tab" data-p="all">Tous les temps</button></div>
          <input data-k="q" placeholder="🔎 Rechercher un pseudo">
        </div>
        <div data-k="podium" class="podium"></div>
        <div data-k="me"></div>
        <div class="lb-wrap scroll"><table class="lbt"><thead><tr><th>Rang</th><th>Joueur</th><th style="text-align:right">Résultat</th><th>Date</th></tr></thead><tbody data-k="rows"></tbody></table></div>
        <div class="pager" data-k="pager"></div>
      </div>
    </div></div>`);
  wireBack(el, () => { clearInterval(state.lbTimer); back(); });
  el.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => { const t = trackById(b.dataset.t); Object.assign(state.lbOpts, { track: t.id, board: t.boards.includes(state.lbOpts.board) ? state.lbOpts.board : t.boards[0], page: 1 }); loadLB(); }));
  el.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => { state.lbOpts.scope = b.dataset.s; state.lbOpts.page = 1; loadLB(); }));
  el.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => { state.lbOpts.period = b.dataset.p; state.lbOpts.page = 1; loadLB(); }));
  let qt; el.querySelector('[data-k=q]').oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { state.lbOpts.q = e.target.value.trim(); loadLB(); }, 300); };
  show(el);
  loadLB(); renderFriends();
  clearInterval(state.lbTimer);
  state.lbTimer = setInterval(() => { if (state.screen === 'lb' && !state.game) loadLB(true); else clearInterval(state.lbTimer); }, 10000);
}
async function renderFriends() {
  const box = document.querySelector('[data-k=friends]'); if (!box) return;
  let list = []; try { list = await api.get('/api/friends'); } catch { /* ignore */ }
  box.innerHTML = `<div class="row"><input data-k="fadd" placeholder="Pseudo" style="flex:1;min-width:0;background:rgba(255,255,255,.07);border:1px solid var(--line);color:#fff;padding:6px 10px;border-radius:8px"><button class="btn small" data-k="fbtn">+</button></div>` +
    (list.map((f) => `<div class="row" style="font-size:14px">${avatarHtml(f.avatar, 'sm')} ${flag(f.country)} ${esc(f.name)} <span class="mut">niv.${f.level}</span> ${f.online ? '<span style="color:#4dff88">●</span>' : ''}<button class="btn small" data-rm="${esc(f.name)}" style="margin-left:auto;padding:2px 8px">✕</button></div>`).join('') || '<div class="mut" style="font-size:13px">Ajoutez des amis pour comparer vos scores.</div>');
  box.querySelector('[data-k=fbtn]').onclick = async () => { const n = box.querySelector('[data-k=fadd]').value.trim(); if (!n) return; try { await api.post('/api/friends/add', { name: n }); toast(n + ' ajouté à vos amis', 'ok'); renderFriends(); if (state.lbOpts.scope === 'friends') loadLB(); } catch (e) { toast(e.message, 'err'); } };
  box.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => { await api.post('/api/friends/remove', { name: b.dataset.rm }); renderFriends(); }));
}
async function loadLB(silent = false) {
  const o = state.lbOpts; const el = $ui.querySelector('.lb'); if (!el) return;
  const t = trackById(o.track);
  const q = (k) => $ui.querySelector(`[data-k=${k}]`);
  q('title').innerHTML = `<span class="dot ${t.diff}"></span> ${t.name} <span class="mut" style="font-size:16px">· ${MAP_DEFS.find((d) => d.id === t.mapId).name}</span>`;
  q('board').innerHTML = t.boards.map((b) => `<button class="tab ${o.board === b ? 'on' : ''}" data-b="${b}">${b === 'time' ? '⏱ Meilleur temps' : '★ Meilleur score'}</button>`).join('');
  q('board').querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => { o.board = b.dataset.b; o.page = 1; loadLB(); }));
  $ui.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === o.track));
  $ui.querySelectorAll('[data-s]').forEach((b) => b.classList.toggle('on', b.dataset.s === o.scope));
  $ui.querySelectorAll('[data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === o.period));
  let r;
  try { r = await api.get(`/api/lb?track=${o.track}&board=${o.board}&scope=${o.scope}&period=${o.period}&page=${o.page}&size=50${o.q ? '&q=' + encodeURIComponent(o.q) : ''}`); }
  catch (e) { if (!silent) toast(e.message, 'err'); return; }
  if (state.lbOpts !== o || !q('rows')) return;
  q('upd').textContent = `${fmtN(r.total)} joueur${r.total > 1 ? 's' : ''} classé${r.total > 1 ? 's' : ''} · mis à jour ${new Date(r.updated).toLocaleTimeString('fr-FR')}`;
  const top = r.page === 1 ? r.entries.slice(0, 3) : [];
  const podCell = (e, i) => e ? `<div class="pod p${i}">${avatarHtml(e.avatar)}<div class="rk">${['', '🥇', '🥈', '🥉'][i]}</div><div class="nm">${flag(e.country)} ${esc(e.name)}</div><div class="vl">${valueFmt(o.board, e.value)}</div><div class="mut">${fmtDate(e.at)}</div></div>` : `<div class="pod p${i} empty"><div class="rk">${['', '🥇', '🥈', '🥉'][i]}</div><div class="nm">—</div></div>`;
  q('podium').innerHTML = r.page === 1 && !r.search ? podCell(top[1], 2) + podCell(top[0], 1) + podCell(top[2], 3) : '';
  const row = (e) => `<tr class="${e.me ? 'me' : ''}"><td class="rk">#${e.rank}</td><td><div class="pl">${avatarHtml(e.avatar, 'sm')}<span class="fl" title="${esc(COUNTRIES[e.country] || e.country)}">${flag(e.country)}</span>${esc(e.name)}${!e.me && state.profile ? ` <button class="btn small" data-friend="${esc(e.name)}" style="padding:1px 7px;font-size:11px" title="Ajouter en ami">+👥</button>` : ''}</div></td><td class="val">${valueFmt(o.board, e.value)}</td><td class="dt">${fmtDate(e.at)}</td></tr>`;
  const list = r.search ? r.search : r.entries;
  q('rows').innerHTML = list.length ? list.map(row).join('') : `<tr><td colspan="4" class="empty-state">${r.search ? 'Aucun joueur trouvé.' : 'Aucun score pour l\'instant sur ce tableau. Les scores proviennent uniquement de descentes validées par le serveur — soyez le premier !'}</td></tr>`;
  q('rows').querySelectorAll('[data-friend]').forEach((b) => (b.onclick = async () => { try { await api.post('/api/friends/add', { name: b.dataset.friend }); toast(b.dataset.friend + ' ajouté à vos amis', 'ok'); renderFriends(); } catch (e) { toast(e.message, 'err'); } }));
  // ma position (toujours visible) + voisins
  const meBox = q('me');
  if (r.me) {
    meBox.innerHTML = `<div class="lb-me"><b>Votre position : #${r.me.rank}</b> sur ${fmtN(r.total)} · ${valueFmt(o.board, r.me.value)}<span class="mut">Autour de vous :</span>${r.around.map((a) => `<span style="${a.me ? 'color:var(--acc);font-weight:800' : ''}">#${a.rank} ${flag(a.country)} ${esc(a.name)} ${valueFmt(o.board, a.value)}</span>`).join(' · ')}</div>`;
  } else meBox.innerHTML = `<div class="lb-me mut">Vous n'êtes pas encore classé sur ce tableau${o.period !== 'all' ? ' pour cette période' : ''}.</div>`;
  q('pager').innerHTML = r.search ? '' : `<button class="btn small" data-pg="-1" ${r.page <= 1 ? 'disabled' : ''}>← Précédent</button><span>Page ${r.page} / ${r.pages}</span><button class="btn small" data-pg="1" ${r.page >= r.pages ? 'disabled' : ''}>Suivant →</button>${r.me ? `<button class="btn small" data-mypage>Aller à ma page</button>` : ''}`;
  q('pager').querySelectorAll('[data-pg]').forEach((b) => (b.onclick = () => { o.page += +b.dataset.pg; loadLB(); }));
  q('pager').querySelector('[data-mypage]')?.addEventListener('click', () => { o.page = Math.ceil(r.me.rank / 50); loadLB(); });
}

// ---------- magasin ----------
function swatch(it) {
  const c = (n) => '#' + n.toString(16).padStart(6, '0');
  const ic = { skis: '🎿', top: '🧥', bottom: '👖', suit: '🥋', gloves: '🧤', helmet: '⛑', goggles: '🥽', mask: '🧣', protection: '🛡', backpack: '🎒', poles: '🦯', accessory: '🎧' }[it.slot];
  return `<div class="sw" style="background:linear-gradient(135deg, ${c(it.colors[0])} 55%, ${c(it.colors[1])} 55%)">${ic}</div>`;
}
function statBars(it) {
  if (!it.stats) return '';
  const L = { speed: 'Vitesse', turn: 'Virage', pop: 'Pop', spin: 'Rotation', stability: 'Stabilité' };
  return `<div class="stats-bars">${Object.entries(it.stats).map(([k, v]) => `<span>${L[k]}</span><div class="sbar"><div style="width:${((v - 0.85) / 0.35) * 100}%"></div></div>`).join('')}</div>`;
}
function shopScreen(cat = 'skis') {
  state.screen = 'shop'; menu.view = 'shop';
  let sel = null; let trying = { ...state.profile.equip };
  const el = h(`<div class="screen">${header('Magasin')}
    <div class="shop"><div class="shop-left">
      <div class="tabs" data-k="cats">${SHOP_CATEGORIES.map((c) => `<button class="tab ${c.id === cat ? 'on' : ''}" data-c="${c.id}">${c.name}</button>`).join('')}</div>
      <div class="items scroll" data-k="items"></div></div>
      <div class="panel shop-right"><div class="preview-box" data-k="pv"><canvas style="width:100%;height:100%;display:block"></canvas></div><div class="detail" data-k="detail"><p class="mut">Cliquez sur un article pour l'essayer sur votre personnage.</p></div></div>
    </div></div>`);
  wireBack(el, () => { menu.setEquip(state.profile.equip, state.profile.avatar); mainMenu(); });
  const p = () => state.profile;
  const tryOn = (it) => {
    trying = { ...p().equip, [it.slot]: it.id };
    if (it.slot === 'suit') { delete trying.top; delete trying.bottom; }
    if (it.slot === 'top' || it.slot === 'bottom') delete trying.suit;
    menu.setEquip(trying, p().avatar);
  };
  const render = () => {
    const c = SHOP_CATEGORIES.find((x) => x.id === cat);
    const box = el.querySelector('[data-k=items]');
    box.innerHTML = '';
    for (const it of ITEMS.filter((i) => c.slots.includes(i.slot))) {
      const owned = p().owned.includes(it.id), eq = p().equip[it.slot] === it.id, lock = it.level > p().level;
      const b = h(`<button class="panel item ${sel === it.id ? 'sel' : ''}">${swatch(it)}<div class="nm">${it.name}</div><div class="mut" style="font-size:12px">${SLOT_LABEL[it.slot]}${it.type ? ' · ' + SKI_TYPES[it.type].label : ''}</div><div class="pr">${owned ? '' : it.price ? '🪙 ' + fmtN(it.price) : 'Gratuit'}</div>${eq ? '<span class="badge eq">ÉQUIPÉ</span>' : owned ? '<span class="badge">POSSÉDÉ</span>' : lock ? `<span class="badge lk">Niv. ${it.level}</span>` : ''}</button>`);
      b.onclick = () => { sel = it.id; tryOn(it); render(); detail(it); };
      box.appendChild(b);
    }
  };
  const detail = (it) => {
    const owned = p().owned.includes(it.id), eq = p().equip[it.slot] === it.id, lock = it.level > p().level, poor = p().coins < it.price;
    const d = el.querySelector('[data-k=detail]');
    d.innerHTML = `<h3>${it.name}</h3><div class="mut">${SLOT_LABEL[it.slot]}${it.type ? ' · ' + SKI_TYPES[it.type].label + ' — ' + SKI_TYPES[it.type].desc : ''}</div>${statBars(it)}
      <div class="row" style="margin-top:10px">${owned ? (eq ? '<span class="chip">Équipé</span>' : '<button class="btn primary" data-a="eq">Équiper</button>') : `<button class="btn hot" data-a="buy" ${lock || poor ? 'disabled' : ''}>Acheter · 🪙 ${fmtN(it.price)}</button>`}<button class="btn" data-a="reset">Annuler l'essayage</button></div>
      ${lock ? `<div class="err-msg">Débloqué au niveau ${it.level}</div>` : poor && !owned ? '<div class="err-msg">Pas assez de Ski Coins</div>' : ''}`;
    d.querySelector('[data-a=buy]')?.addEventListener('click', async () => {
      try { state.profile = await api.post('/api/shop/buy', { itemId: it.id, equip: true }); toast(it.name + ' acheté et équipé !', 'ok'); sfx.ding(1200); shopScreen(cat); }
      catch (e) { toast(e.message, 'err'); }
    });
    d.querySelector('[data-a=eq]')?.addEventListener('click', async () => {
      try { state.profile = await api.post('/api/equip', { slot: it.slot, itemId: it.id }); menu.setEquip(state.profile.equip, state.profile.avatar); render(); detail(it); toast('Équipé', 'ok'); } catch (e) { toast(e.message, 'err'); }
    });
    d.querySelector('[data-a=reset]').onclick = () => { sel = null; menu.setEquip(p().equip, p().avatar); render(); };
  };
  el.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => { cat = b.dataset.c; el.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('on', x === b)); render(); }));
  dragRotate(el.querySelector('[data-k=pv]'));
  show(el); render();
  menu.setEquip(p().equip, p().avatar);
}
function dragRotate(box) {
  let x0 = null;
  box.onpointerdown = (e) => { x0 = e.clientX; menu.dragging = true; box.setPointerCapture(e.pointerId); };
  box.onpointermove = (e) => { if (x0 != null) { menu.rotY += (e.clientX - x0) * 0.01; x0 = e.clientX; } };
  box.onpointerup = () => { x0 = null; menu.dragging = false; };
}

// ---------- personnage ----------
function charScreen() {
  state.screen = 'char'; menu.view = 'shop';
  const p = state.profile;
  const countries = Object.entries(COUNTRIES).sort((a, b) => a[1].localeCompare(b[1], 'fr'));
  const el = h(`<div class="screen">${header('Personnage')}
    <div class="shop"><div class="shop-left scroll">
      <div class="panel card"><h3 style="margin-top:0">Équipement</h3><div class="slots">${SLOTS.map((s) => {
        const owned = ITEMS.filter((i) => i.slot === s && p.owned.includes(i.id));
        return `<div class="slot panel"><b>${SLOT_LABEL[s]}</b><select data-slot="${s}">${s !== 'skis' ? '<option value="">— Aucun —</option>' : ''}${owned.map((i) => `<option value="${i.id}" ${p.equip[s] === i.id ? 'selected' : ''}>${i.name}</option>`).join('')}</select>${owned.length ? '' : '<span class="mut" style="font-size:12px">Rien en stock — voir le magasin</span>'}</div>`;
      }).join('')}</div></div>
      <div class="panel card" style="margin-top:14px"><h3 style="margin-top:0">Profil</h3>
        <div class="field">Pays<select data-k="country">${countries.map(([c, n]) => `<option value="${c}" ${c === p.country ? 'selected' : ''}>${flag(c)} ${n}</option>`).join('')}</select></div>
        <div class="field" style="margin-top:10px">Icône d'avatar<div class="icons">${ICONS.map((i) => `<button data-i="${i}" class="${p.avatar.icon === i ? 'on' : ''}">${i}</button>`).join('')}</div></div>
        <div class="field" style="margin-top:10px">Couleur<div class="colors">${COLORS.map((c) => `<button data-c="${c}" style="background:${c}" class="${p.avatar.color === c ? 'on' : ''}"></button>`).join('')}</div></div>
        <div class="field" style="margin-top:10px">Teint<div class="colors">${SKINS.map((c) => `<button data-s="${c}" style="background:${c}" class="${p.avatar.skin === c ? 'on' : ''}"></button>`).join('')}</div></div>
        <button class="btn primary" data-k="save" style="margin-top:12px">Enregistrer le profil</button>
      </div></div>
      <div class="panel shop-right"><div class="preview-box" data-k="pv"><canvas style="width:100%;height:100%;display:block"></canvas></div><div class="row">${avatarHtml(p.avatar)}<b>${esc(p.name)}</b> ${flag(p.country)} · Niveau ${p.level}</div></div>
    </div></div>`);
  wireBack(el);
  const av = { ...p.avatar };
  el.querySelectorAll('[data-slot]').forEach((s) => (s.onchange = async () => {
    try { state.profile = await api.post('/api/equip', { slot: s.dataset.slot, itemId: s.value || null }); menu.setEquip(state.profile.equip, state.profile.avatar); charScreen(); } catch (e) { toast(e.message, 'err'); }
  }));
  el.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { av.icon = b.dataset.i; el.querySelectorAll('[data-i]').forEach((x) => x.classList.toggle('on', x === b)); }));
  el.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => { av.color = b.dataset.c; el.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('on', x === b)); }));
  el.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => { av.skin = b.dataset.s; el.querySelectorAll('[data-s]').forEach((x) => x.classList.toggle('on', x === b)); menu.setEquip(state.profile.equip, av); }));
  el.querySelector('[data-k=save]').onclick = async () => { try { state.profile = await api.post('/api/profile', { country: el.querySelector('[data-k=country]').value, avatar: av }); menu.setEquip(state.profile.equip, state.profile.avatar); toast('Profil enregistré', 'ok'); charScreen(); } catch (e) { toast(e.message, 'err'); } };
  dragRotate(el.querySelector('[data-k=pv]'));
  show(el);
}

// ---------- multijoueur ----------
function mpScreen(preMode = null) {
  state.screen = 'mp';
  const el = h(`<div class="screen">${header('Multijoueur')}
    <div class="mp">
      <div class="panel"><h3>🌍 Sessions publiques de ski libre</h3><p class="mut">Rejoignez les joueurs en ligne sur une montagne. Tout le monde se voit skier en temps réel.</p><div data-k="pub" style="display:flex;flex-direction:column;gap:8px"></div></div>
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="panel"><h3>➕ Créer une partie privée</h3>
          <label class="field">Mode<select data-k="mode"><option value="race">Course (départ groupé, portes, chrono)</option><option value="tricks">Session tricks (meilleur score dans le temps imparti)</option><option value="comp">Compétition (plusieurs manches)</option><option value="free">Ski libre entre amis</option></select></label>
          <label class="field">Piste<select data-k="track"></select></label>
          <div class="row"><label class="field" style="flex:1">Manches (compétition)<select data-k="rounds"><option>2</option><option selected>3</option><option>4</option><option>5</option></select></label><label class="field" style="flex:1">Durée session tricks<select data-k="jam"><option value="90">1 min 30</option><option value="120" selected>2 min</option><option value="180">3 min</option><option value="300">5 min</option></select></label></div>
          <button class="btn primary" data-k="create">Créer le salon</button>
        </div>
        <div class="panel"><h3>🔑 Rejoindre avec un code</h3><div class="row"><input data-k="code" maxlength="6" placeholder="CODE" style="text-transform:uppercase;font-size:22px;letter-spacing:4px;width:180px;background:rgba(255,255,255,.07);border:1px solid var(--line);color:#fff;padding:8px 12px;border-radius:9px"><button class="btn primary" data-k="join">Rejoindre</button></div></div>
      </div>
    </div></div>`);
  wireBack(el, () => { offs.forEach((f) => f()); mainMenu(); });
  const fillTracks = () => {
    const m = el.querySelector('[data-k=mode]').value;
    const ts = TRACKS.filter((t) => (m === 'race' ? t.boards.includes('time') : true) && t.unlockLevel <= lvlOf());
    el.querySelector('[data-k=track]').innerHTML = ts.map((t) => `<option value="${t.id}">${DIFF_LABEL[t.diff]} · ${t.name} (${MAP_DEFS.find((d) => d.id === t.mapId).name})</option>`).join('');
  };
  if (preMode) el.querySelector('[data-k=mode]').value = preMode;
  el.querySelector('[data-k=mode]').onchange = fillTracks; fillTracks();
  const offs = [state.net.on('joined', (m) => { offs.forEach((f) => f()); state.mp = { net: state.net, room: m.room, runId: null }; if (m.room.mode === 'free') startGame(m.room.trackId, 'free', state.mp); else lobbyScreen(); })];
  el.querySelector('[data-k=create]').onclick = () => state.net.send({ t: 'create', mode: el.querySelector('[data-k=mode]').value, trackId: el.querySelector('[data-k=track]').value, rounds: +el.querySelector('[data-k=rounds]').value, jam: +el.querySelector('[data-k=jam]').value });
  el.querySelector('[data-k=join]').onclick = () => state.net.send({ t: 'join', code: el.querySelector('[data-k=code]').value.trim().toUpperCase() });
  show(el);
  { const box = el.querySelector('[data-k=pub]');
    box.innerHTML = MAP_DEFS.map((d) => `<div class="row panel" style="padding:10px 14px"><b>${d.name}</b><span class="mut">${d.type}</span><button class="btn small primary" data-pub="${d.id}" style="margin-left:auto">Rejoindre</button></div>`).join('');
    box.querySelectorAll('[data-pub]').forEach((b) => (b.onclick = () => state.net.send({ t: 'joinPublic', mapId: b.dataset.pub }))); }
}
function lobbyScreen() {
  state.screen = 'lobby';
  const mp = state.mp;
  const el = h(`<div class="screen">${header('Salon multijoueur', () => { state.net.send({ t: 'leave' }); state.mp = null; offs.forEach((f) => f()); mainMenu(); })}<div class="mp"><div class="panel" data-k="info"></div><div class="panel"><h3>Joueurs</h3><div class="plist" data-k="pl"></div><div data-k="chat" style="margin-top:auto;font-size:14px;max-height:160px;overflow:auto"></div><div class="row"><input data-k="msg" maxlength="120" placeholder="Message" style="flex:1;background:rgba(255,255,255,.07);border:1px solid var(--line);color:#fff;padding:8px 10px;border-radius:8px"><button class="btn small" data-k="send">Envoyer</button></div></div></div></div>`);
  wireBack(el, () => { state.net.send({ t: 'leave' }); state.mp = null; offs.forEach((f) => f()); mainMenu(); });
  const render = () => {
    const r = mp.room, t = trackById(r.trackId);
    const host = r.host === state.profile.id;
    const ML = { race: 'Course', tricks: 'Session tricks', comp: `Compétition · ${r.rounds} manches`, free: 'Ski libre' };
    el.querySelector('[data-k=info]').innerHTML = `<h3>Code du salon</h3><div class="code">${r.code}</div><p class="mut">Partagez ce code avec vos amis pour qu'ils vous rejoignent.</p>
      <div><b>${ML[r.mode]}</b>${r.mode === 'tricks' ? ` · ${Math.round(r.jam / 60 * 10) / 10} min` : ''}</div>
      <div><span class="dot ${t.diff}"></span> ${t.name} — ${MAP_DEFS.find((d) => d.id === t.mapId).name}</div>
      ${host ? `<label class="field">Changer de piste<select data-k="tsel">${TRACKS.filter((x) => x.mapId === t.mapId || true).filter((x) => x.mapId === r.mapId).map((x) => `<option value="${x.id}" ${x.id === t.id ? 'selected' : ''}>${x.name}</option>`).join('')}</select></label>` : ''}
      ${r.results ? `<h4>Derniers résultats</h4>${r.results.map((x) => `<div>${x.pos}. ${flag(x.country)} ${esc(x.name)} — ${r.mode === 'race' ? (x.timeMs != null && !x.dsq ? fmtTime(x.timeMs / 1000) : 'DNF') : fmtN(x.best)}</div>`).join('')}` : ''}
      ${host ? `<button class="btn primary" data-k="start" ${r.players.length < 1 ? 'disabled' : ''}>Lancer ${r.mode === 'race' ? 'la course' : 'la partie'}</button>` : '<p class="mut">En attente du lancement par l\'hôte…</p>'}`;
    el.querySelector('[data-k=pl]').innerHTML = r.players.map((p) => `<div>${avatarHtml(p.avatar, 'sm')} ${flag(p.country)} <b>${esc(p.name)}</b> <span class="mut">niv. ${p.level}</span>${p.id === r.host ? ' <span class="chip">Hôte</span>' : ''}</div>`).join('');
    el.querySelector('[data-k=start]')?.addEventListener('click', () => state.net.send({ t: 'start' }));
    el.querySelector('[data-k=tsel]')?.addEventListener('change', (e) => state.net.send({ t: 'settings', trackId: e.target.value }));
  };
  const offs = [
    state.net.on('roster', (m) => { mp.room = m.room; render(); }),
    state.net.on('phase', (m) => { mp.room = m.room; if (m.room.phase === 'countdown') { offs.forEach((f) => f()); startGame(m.room.trackId, m.room.mode === 'race' ? 'race' : 'freestyle', mp); } else render(); }),
    state.net.on('runToken', (m) => { mp.runId = m.runId; }),
    state.net.on('chat', (m) => { const c = el.querySelector('[data-k=chat]'); c.insertAdjacentHTML('beforeend', `<div><b>${flag(m.country)} ${esc(m.from)}</b> ${esc(m.text)}</div>`); c.scrollTop = 1e9; }),
  ];
  const send = () => { const i = el.querySelector('[data-k=msg]'); if (i.value.trim()) state.net.send({ t: 'chat', text: i.value }); i.value = ''; };
  el.querySelector('[data-k=send]').onclick = send; el.querySelector('[data-k=msg]').onkeydown = (e) => e.key === 'Enter' && send();
  show(el); render();
}

// ---------- défis & succès ----------
async function challengesScreen() {
  state.screen = 'ch';
  const el = h(`<div class="screen">${header('Défis & Succès')}<div class="grid2" style="min-height:0;flex:1"><div class="panel card scroll" data-k="daily"></div><div class="panel card scroll" data-k="ach"></div></div></div>`);
  wireBack(el); show(el);
  try {
    const [c, a] = await Promise.all([api.get('/api/challenges'), api.get('/api/achievements')]);
    const left = Math.max(0, c.resetsAt - Date.now());
    el.querySelector('[data-k=daily]').innerHTML = `<h3 style="margin-top:0">🎯 Défis du jour <span class="mut" style="font-size:13px">— renouvellement dans ${Math.floor(left / 3600000)} h ${Math.floor((left % 3600000) / 60000)} min</span></h3>` +
      c.list.map((x) => `<div class="ach ${x.done ? 'done' : ''}"><div class="i">${x.done ? '✅' : '🎯'}</div><div style="flex:1"><b>${esc(x.text)}</b><div class="mut">Récompense : ${x.reward} 🪙</div><div class="prog"><div style="width:${Math.min(100, (x.progress / x.target) * 100)}%"></div></div><div class="mut" style="font-size:12px">${Math.min(x.progress, x.target)} / ${x.target}</div></div></div>`).join('') +
      `<button class="btn primary" data-k="go">Jouer en mode Défis</button>`;
    el.querySelector('[data-k=go]').onclick = () => trackSelect('challenge');
    el.querySelector('[data-k=ach]').innerHTML = `<h3 style="margin-top:0">🏅 Succès (${a.filter((x) => x.done).length}/${a.length})</h3>` + a.map((x) => `<div class="ach ${x.done ? 'done' : ''}"><div class="i">${x.done ? '🏅' : '🔒'}</div><div><b>${esc(x.name)}</b><div class="mut">${esc(x.desc)} · ${x.reward} 🪙</div></div></div>`).join('');
  } catch (e) { toast(e.message, 'err'); }
}

// ---------- statistiques ----------
async function statsScreen() {
  state.screen = 'stats';
  const p = await refreshProfile();
  const s = p.stats;
  const km = (m) => (m / 1000).toFixed(1) + ' km';
  const hms = (sec) => `${Math.floor(sec / 3600)} h ${Math.floor((sec % 3600) / 60)} min`;
  const items = [
    ['Descentes', fmtN(s.runs)], ['Arrivées', fmtN(s.finishes)], ['Courses multijoueur', fmtN(s.races)], ['Victoires', fmtN(s.wins)],
    ['Meilleur score', fmtN(s.bestScore)], ['Plus gros combo', fmtN(s.biggestCombo)], ['Distance parcourue', km(s.distance)], ['Tricks réussis', fmtN(s.tricks)],
    ['Réceptions parfaites', fmtN(s.perfect)], ['Corks', fmtN(s.corks)], ['Doubles corks', fmtN(s.doubleCorks)], ['Triples corks', fmtN(s.tripleCorks)],
    ['Plus grande rotation', s.maxSpin + '°'], ['Distance de grind', fmtN(s.grindLen) + ' m'], ['Temps de ski', hms(s.skiTime)], ['Chutes', fmtN(s.crashes)],
    ['Records mondiaux détenus', fmtN(s.worldRecords)], ['Position moyenne', s.avgRank ? '#' + s.avgRank : '—'], ['Compétitions', fmtN(s.competitions)], ['Achats', fmtN(s.purchases)],
  ];
  const el = h(`<div class="screen">${header('Statistiques')}<div class="scroll"><div class="statgrid">${items.map(([k, v]) => `<div class="panel stat"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('')}</div>
    <h3>Records personnels</h3><div class="panel card"><table class="lbt"><thead><tr><th>Piste</th><th>Tableau</th><th style="text-align:right">Record</th><th>Date</th></tr></thead><tbody>${p.bests.map((b) => { const t = trackById(b.track); return `<tr><td><span class="dot ${t.diff}"></span> ${t.name}</td><td>${b.board === 'time' ? 'Temps' : 'Score'}</td><td class="val">${valueFmt(b.board, b.value)}</td><td class="dt">${fmtDate(b.at)}</td></tr>`; }).join('') || '<tr><td colspan="4" class="empty-state">Aucun record pour l\'instant.</td></tr>'}</tbody></table></div></div></div>`);
  wireBack(el); show(el);
}

// ---------- paramètres ----------
function settingsScreen() {
  state.screen = 'set';
  const el = h(`<div class="screen">${header('Paramètres')}<div class="panel card" style="max-width:760px">
    <div class="setrow"><span>Qualité graphique</span><select data-k="quality"><option value="low">Basse (performances)</option><option value="medium">Moyenne</option><option value="high">Haute</option></select></div>
    <div class="setrow"><span>Résolution de rendu</span><input type="range" min="0.5" max="1" step="0.05" data-k="scale"></div>
    <div class="setrow"><span>Météo</span><select data-k="weather"><option>Dynamique</option><option>Soleil</option><option>Nuageux</option><option>Neige</option><option>Brouillard</option><option>Fin de journée</option></select></div>
    <div class="setrow"><span>Volume</span><input type="range" min="0" max="1" step="0.05" data-k="volume"></div>
    <div class="setrow"><span>Masquer l'aide des touches en jeu</span><input type="checkbox" data-k="hideHelp"></div>
    <h3>Commandes</h3>
    <div class="mut" style="line-height:1.9">
      <kbd>Q</kbd>/<kbd>A</kbd> <kbd>D</kbd> ou flèches : tourner · <kbd>Z</kbd>/<kbd>W</kbd> : accélérer / position de recherche de vitesse · <kbd>S</kbd> : freiner (chasse-neige)<br>
      <kbd>Maj</kbd> : dérapage · <kbd>Espace</kbd> maintenir puis relâcher : saut (le timing sur la lèvre du kicker donne plus de hauteur)<br>
      En l'air : <kbd>Q</kbd>/<kbd>D</kbd> spin · <kbd>Z</kbd> frontflip · <kbd>S</kbd> backflip · <kbd>Maj</kbd> + flip + spin : Cork (sinon Rodeo/Misty)<br>
      Grabs : <kbd>J</kbd> Mute · <kbd>K</kbd> Safety · <kbd>L</kbd> Tail · <kbd>U</kbd> Japan · <kbd>I</kbd> Truckdriver (relâchez avant de toucher la neige)<br>
      Sur un rail : <kbd>Q</kbd>/<kbd>D</kbd> équilibre · <kbd>Espace</kbd> pop de sortie · <kbd>E</kbd> télésiège · <kbd>R</kbd> recommencer · <kbd>C</kbd> caméra · <kbd>Entrée</kbd> chat · <kbd>Tab</kbd> classement live<br>
      Manette supportée (stick gauche, A = saut, gâchettes = grabs).
    </div></div></div>`);
  wireBack(el);
  const q = (k) => el.querySelector(`[data-k=${k}]`);
  q('quality').value = settings.quality; q('weather').value = settings.weather; q('volume').value = settings.volume; q('hideHelp').checked = settings.hideHelp; q('scale').value = settings.scale;
  q('quality').onchange = (e) => { settings.quality = e.target.value; saveSettings(); };
  q('weather').onchange = (e) => { settings.weather = e.target.value; saveSettings(); };
  q('volume').oninput = (e) => { settings.volume = +e.target.value; saveSettings(); sfx.init(); sfx.ding(); };
  q('scale').oninput = (e) => { settings.scale = +e.target.value; saveSettings(); };
  q('hideHelp').onchange = (e) => { settings.hideHelp = e.target.checked; saveSettings(); };
  show(el);
}

boot();
window.__cork = { state, api, startGame, settings };
