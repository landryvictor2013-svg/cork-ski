// Niveaux, récompenses, succès et défis quotidiens (calculés par le serveur)
import { trickName, grindName, scoreRun } from './tricks.js';
import { TRACKS, trackById } from './maps.js';
import { mulberry32 } from './world.js';

export function xpForLevel(n) { return 250 * n * (n - 1); } // XP total requis pour atteindre le niveau n
export function levelFromXp(xp) { let n = 1; while (xpForLevel(n + 1) <= xp) n++; return n; }
export const MAX_LEVEL_REWARD = (lvl) => 80 + lvl * 40;

// Résumé d'une descente validée (sert aux stats, défis et succès)
export function summarizeRun(log, trackId) {
  const sc = scoreRun(log.events);
  const s = {
    trackId, score: sc.score, biggestCombo: sc.biggestCombo, tricks: sc.tricksLanded, perfect: sc.perfect,
    corks: 0, doubleCorks: 0, tripleCorks: 0, flips: 0, misty: 0, rodeo: 0, maxSpin: 0, grabs: {}, grindLen: 0, grinds: 0,
    finish: log.finish, dist: log.dist, dur: log.dur, crashes: 0, names: [],
  };
  for (const e of log.events) {
    if (e.type === 'air') {
      const landed = e.land !== 'crash';
      if (!landed) { s.crashes++; continue; }
      const n = trickName(e); s.names.push(n);
      if (e.flips) s.flips++;
      if (e.cork) { s.corks++; if (e.flips === 2) s.doubleCorks++; if (e.flips >= 3) s.tripleCorks++; }
      if (/Misty/.test(n)) s.misty++;
      if (/Rodeo/.test(n)) s.rodeo++;
      s.maxSpin = Math.max(s.maxSpin, e.spin);
      for (const [g, d] of e.grabs || []) if (d >= 0.15) s.grabs[g] = (s.grabs[g] || 0) + 1;
    } else if (e.type === 'grind' && !e.bail) { s.grindLen += e.len; s.grinds++; s.names.push(grindName(e)); }
  }
  return s;
}

export function runRewards(sum, { pbScore, pbTime, worldRecord }) {
  let coins = Math.floor(sum.score / 350) + (sum.finish != null ? 20 : 0) + Math.min(60, sum.tricks * 2) + (pbScore ? 40 : 0) + (pbTime ? 40 : 0) + (worldRecord ? 250 : 0);
  let xp = Math.floor(sum.score / 60) + (sum.finish != null ? 60 : 0) + Math.floor(sum.dist / 40) + sum.tricks * 5;
  return { coins: Math.min(coins, 1500), xp: Math.min(xp, 3000) };
}

// ---- Succès ----
export const ACHIEVEMENTS = [
  { id: 'first_run', name: 'Première descente', desc: 'Terminer une descente.', reward: 50, test: (st) => st.runs >= 1 },
  { id: 'first_trick', name: 'Premier trick', desc: 'Réussir un trick.', reward: 50, test: (st) => st.tricks >= 1 },
  { id: 'tricks_100', name: 'Centurion', desc: 'Réussir 100 tricks.', reward: 300, test: (st) => st.tricks >= 100 },
  { id: 'cork', name: 'Corked', desc: 'Réussir un Cork.', reward: 150, test: (st) => st.corks >= 1 },
  { id: 'dcork', name: 'Double Trouble', desc: 'Réussir un Double Cork.', reward: 400, test: (st) => st.doubleCorks >= 1 },
  { id: 'tcork', name: 'Triple Menace', desc: 'Réussir un Triple Cork.', reward: 1000, test: (st) => st.tripleCorks >= 1 },
  { id: 'spin1080', name: 'Ten-Eighty', desc: 'Réussir un 1080.', reward: 400, test: (st) => st.maxSpin >= 1080 },
  { id: 'misty', name: 'Dans la brume', desc: 'Réussir un Misty.', reward: 150, test: (st) => st.misty >= 1 },
  { id: 'rodeo', name: 'Rodéo', desc: 'Réussir un Rodeo.', reward: 150, test: (st) => st.rodeo >= 1 },
  { id: 'perfect_25', name: 'Perfectionniste', desc: '25 réceptions parfaites.', reward: 300, test: (st) => st.perfect >= 25 },
  { id: 'grind_500', name: 'Jibber', desc: 'Glisser 500 m sur des rails et boxes.', reward: 300, test: (st) => st.grindLen >= 500 },
  { id: 'combo_20k', name: 'Combo King', desc: 'Un combo de 20 000 points.', reward: 400, test: (st) => st.biggestCombo >= 20000 },
  { id: 'score_50k', name: 'Gros score', desc: 'Marquer 50 000 points en une descente.', reward: 500, test: (st) => st.bestScore >= 50000 },
  { id: 'dist_50', name: 'Marathonien', desc: 'Parcourir 50 km.', reward: 400, test: (st) => st.distance >= 50000 },
  { id: 'race_win', name: 'Vainqueur', desc: 'Gagner une course multijoueur.', reward: 300, test: (st) => st.wins >= 1 },
  { id: 'world_record', name: 'Record du monde', desc: 'Détenir un record mondial.', reward: 800, test: (st) => st.worldRecords >= 1 },
  { id: 'level_10', name: 'Vétéran', desc: 'Atteindre le niveau 10.', reward: 1000, test: (st) => st.level >= 10 },
  { id: 'shopper', name: 'Fashion Week', desc: 'Posséder 10 équipements achetés.', reward: 200, test: (st) => st.purchases >= 10 },
];

// ---- Défis quotidiens (identiques pour tous les joueurs ce jour-là) ----
const TEMPLATES = [
  (r) => { const n = 2 + Math.floor(r() * 3); return { kind: 'corks', target: n, text: `Réussir ${n} Corks`, reward: 150 + n * 30 }; },
  (r) => { const n = 5 + Math.floor(r() * 6); return { kind: 'perfect', target: n, text: `${n} réceptions parfaites`, reward: 120 + n * 10 }; },
  (r) => { const n = 60 + Math.floor(r() * 5) * 30; return { kind: 'grind', target: n, text: `Glisser ${n} m sur des rails/boxes`, reward: 100 + n }; },
  (r) => { const g = ['mute', 'safety', 'tail', 'japan', 'truck'][Math.floor(r() * 5)]; const n = 3 + Math.floor(r() * 4); return { kind: 'grab', grab: g, target: n, text: `Faire ${n} ${({ mute: 'Mute Grabs', safety: 'Safety Grabs', tail: 'Tail Grabs', japan: 'Japan Grabs', truck: 'Truckdrivers' })[g]}`, reward: 140 + n * 15 }; },
  (r) => { const fs = TRACKS.filter((t) => t.kind === 'freestyle' && t.unlockLevel <= 2); const t = fs[Math.floor(r() * fs.length)]; const n = (4 + Math.floor(r() * 5)) * 2500; return { kind: 'score_track', track: t.id, target: n, text: `Marquer ${n.toLocaleString('fr-FR')} pts sur ${t.name}`, reward: 250 }; },
  (r) => { const n = (5 + Math.floor(r() * 4)) * 1000; return { kind: 'combo', target: n, text: `Réaliser un combo de ${n.toLocaleString('fr-FR')} pts`, reward: 200 }; },
  (r) => { const n = 3 + Math.floor(r() * 5); return { kind: 'distance', target: n * 1000, text: `Parcourir ${n} km à ski`, reward: 100 + n * 20 }; },
  (r) => { const s = [540, 720, 900][Math.floor(r() * 3)]; return { kind: 'spin', target: 1, spin: s, text: `Réussir un ${s} (ou plus)`, reward: 120 + s / 5 }; },
  (r) => { const rs = TRACKS.filter((t) => t.kind === 'race' && t.unlockLevel <= 2); const t = rs[Math.floor(r() * rs.length)]; return { kind: 'finish', track: t.id, target: 2, text: `Terminer 2 fois ${t.name}`, reward: 150 }; },
  (r) => { const n = 2 + Math.floor(r() * 3); return { kind: 'flips', target: n, text: `Réussir ${n} flips (back, front, cork…)`, reward: 140 + n * 20 }; },
];
export function dayKey(d = new Date()) { return d.toISOString().slice(0, 10); }
export function dailyChallenges(day = dayKey()) {
  const seed = day.split('-').reduce((a, b) => a * 37 + +b, 7);
  const r = mulberry32(seed);
  const picked = new Set(); const out = [];
  while (out.length < 3) {
    const i = Math.floor(r() * TEMPLATES.length);
    if (picked.has(i)) continue;
    picked.add(i);
    out.push({ id: `${day}#${out.length}`, ...TEMPLATES[i](r) });
  }
  return out;
}
export function challengeProgress(ch, sum) {
  switch (ch.kind) {
    case 'corks': return sum.corks;
    case 'perfect': return sum.perfect;
    case 'grind': return Math.floor(sum.grindLen);
    case 'grab': return sum.grabs[ch.grab] || 0;
    case 'score_track': return sum.trackId === ch.track && sum.score >= ch.target ? ch.target : 0;
    case 'combo': return sum.biggestCombo >= ch.target ? ch.target : 0;
    case 'distance': return sum.dist;
    case 'spin': return sum.maxSpin >= ch.spin ? 1 : 0;
    case 'finish': return sum.trackId === ch.track && sum.finish != null ? 1 : 0;
    case 'flips': return sum.flips;
  }
  return 0;
}
export const ABSOLUTE_PROGRESS = new Set(['score_track', 'combo', 'spin']); // ne s'additionnent pas
export { trackById };
