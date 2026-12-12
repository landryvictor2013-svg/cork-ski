// Validation serveur d'une descente : cohérence temporelle, limites physiques, portes, puis recalcul du score.
import { LIMITS, GRABS, LANDING, scoreRun } from '../shared/tricks.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const KINDS = new Set(['rail', 'handrail', 'box', 'ledge', 'tube']);

export function validateRun(log, track, world, elapsedSec) {
  const fail = (r) => ({ ok: false, reason: r });
  if (!log || typeof log !== 'object') return fail('journal manquant');
  const { events, cps, dur, dist, maxSpeed } = log;
  if (!Array.isArray(events) || !Array.isArray(cps)) return fail('format');
  if (events.length > 1500 || cps.length > 64) return fail('trop d\'événements');
  if (!num(dur) || dur < 3 || dur > 3600) return fail('durée invalide');
  if (dur > elapsedSec + 3) return fail('durée supérieure au temps réel écoulé');
  if (!num(dist) || dist < 0 || dist > LIMITS.MAX_SPEED * dur * 1.05 + 20) return fail('distance impossible');
  if (!num(maxSpeed) || maxSpeed < 0 || maxSpeed > LIMITS.MAX_SPEED) return fail('vitesse impossible');
  const maxRail = world.rails.reduce((m, r) => Math.max(m, r.length), 0);
  let prevEnd = -1, prevC = -1, prevT = -1;
  for (const e of events) {
    if (!e || typeof e !== 'object' || !num(e.t) || e.t < 0) return fail('événement invalide');
    if (!Number.isInteger(e.c) || e.c < prevC) return fail('combo invalide');
    let d;
    if (e.type === 'air') {
      if (!num(e.air) || e.air < 0.05 || e.air > LIMITS.MAX_AIR) return fail('temps d\'air impossible');
      if (!num(e.spin) || e.spin < 0 || e.spin % 180 !== 0) return fail('rotation invalide');
      if (e.spin > LIMITS.MAX_SPIN_RATE * e.air + 100) return fail('rotation trop rapide');
      if (!Number.isInteger(e.flips) || e.flips < 0 || e.flips > 4) return fail('flips invalides');
      if (e.flips && (e.flips - 0.5) * 360 > LIMITS.MAX_FLIP_RATE * e.air + 40) return fail('flip trop rapide');
      if (e.flips && e.fdir !== 'f' && e.fdir !== 'b') return fail('sens de flip');
      if (!num(e.h) || e.h < 0 || e.h > LIMITS.MAX_HEIGHT || e.h > 1.6 * (9.81 * e.air * e.air) / 8 + 8) return fail('hauteur impossible');
      if (!LANDING[e.land]) return fail('réception invalide');
      if (!Array.isArray(e.grabs) || e.grabs.length > 5) return fail('grabs invalides');
      let gs = 0;
      for (const g of e.grabs) {
        if (!Array.isArray(g) || !GRABS[g[0]] || !num(g[1]) || g[1] < 0 || g[1] > e.air + 0.05) return fail('grab invalide');
        gs += g[1];
      }
      if (gs > e.air + 0.1) return fail('durée de grab impossible');
      if (e.cork && !e.flips) return fail('cork sans flip');
      d = e.air;
    } else if (e.type === 'grind') {
      if (!world.rails.length) return fail('aucun rail sur cette carte');
      if (!KINDS.has(e.kind) || (e.stance !== 'perp' && e.stance !== 'parallel')) return fail('grind invalide');
      if (!num(e.dur) || e.dur < 0.1 || e.dur > 25) return fail('durée de grind');
      if (!num(e.len) || e.len < 0 || e.len > maxRail + 1.5 || e.len > e.dur * LIMITS.MAX_GRIND_SPEED + 0.5) return fail('longueur de grind impossible');
      if (e.spinIn && (!num(e.spinIn) || e.spinIn % 90 !== 0 || e.spinIn > 900)) return fail('spin d\'entrée');
      d = e.dur;
    } else return fail('type d\'événement');
    if (e.t < prevT - 0.01) return fail('ordre des événements');
    if (e.t < prevEnd - 0.08) return fail('événements simultanés');
    if (e.c === prevC && e.t - prevEnd > LIMITS.COMBO_WINDOW + 0.3) return fail('combo trop long');
    if (e.t + d > dur + 0.5) return fail('événement après la fin');
    prevEnd = e.t + d; prevC = e.c; prevT = e.t;
  }
  // Portes et chrono
  let time = null;
  if (track && log.finish != null) {
    if (!num(log.finish) || !num(log.startT)) return fail('chrono invalide');
    if (log.startT + log.finish > dur + 0.2) return fail('chrono > durée');
    const minT = track.length / LIMITS.MAX_SPEED;
    if (log.finish < minT) return fail('chrono impossible');
    let lastT = 0, lastZ = track.startZ, li = -1;
    for (const c of cps) {
      if (!Number.isInteger(c.i) || c.i <= li || c.i >= track.gates.length || !num(c.t)) return fail('porte invalide');
      const g = track.gates[c.i];
      const segMin = (track.distAtZ(g.z) - track.distAtZ(lastZ)) / LIMITS.MAX_SPEED;
      if (c.t - lastT < segMin - 0.05) return fail('portes trop rapprochées dans le temps');
      if (c.t > log.finish) return fail('porte après l\'arrivée');
      lastT = c.t; lastZ = g.z; li = c.i;
    }
    if ((track.distAtZ(track.finishZ) - track.distAtZ(lastZ)) / LIMITS.MAX_SPEED > log.finish - lastT + 0.05) return fail('dernier secteur impossible');
    if (cps.length === track.gates.length && !log.missed) time = Math.round(log.finish * 1000);
  }
  const sc = scoreRun(events);
  return { ok: true, score: sc.score, timeMs: time, biggestCombo: sc.biggestCombo };
}
