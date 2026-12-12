// Système de tricks et de score — partagé : le client l'utilise en direct, le serveur RECALCULE
// le score à partir du journal d'événements de la descente (le score envoyé par le client est ignoré).

export const GRABS = {
  mute: { name: 'Mute Grab', key: 'J', pts: 260 },
  safety: { name: 'Safety Grab', key: 'K', pts: 240 },
  tail: { name: 'Tail Grab', key: 'L', pts: 260 },
  japan: { name: 'Japan Grab', key: 'U', pts: 320 },
  truck: { name: 'Truckdriver', key: 'I', pts: 340 },
};
export const LANDING = {
  perfect: { label: 'RÉCEPTION PARFAITE', mult: 1.3 },
  good: { label: 'Bonne réception', mult: 1.0 },
  sloppy: { label: 'Réception imparfaite', mult: 0.6 },
  crash: { label: 'CHUTE', mult: 0 },
};
// Bornes physiques (identiques au moteur, + marge) utilisées par la validation serveur
export const LIMITS = {
  MAX_SPIN_RATE: 820, // °/s (skis freestyle compris)
  MAX_FLIP_RATE: 520,
  MAX_AIR: 7.5,
  MAX_HEIGHT: 32,
  MAX_SPEED: 46, // m/s
  COMBO_WINDOW: 1.1, // s au sol avant de clôturer un combo
  MAX_GRIND_SPEED: 32,
};

// Nom du trick à partir des rotations réellement effectuées
export function trickName(e) {
  const hs = Math.round(e.spin / 180);
  const spin = hs * 180;
  const flips = e.flips | 0;
  const sw = e.sw ? 'Switch ' : '';
  const mult = ['', '', 'Double ', 'Triple ', 'Quad '][Math.min(flips, 4)];
  let base;
  if (flips === 0) base = spin >= 180 ? String(spin) : '';
  else if (spin < 180) base = mult + (e.fdir === 'f' ? 'Frontflip' : 'Backflip');
  else if (e.fdir === 'f') base = mult + 'Misty ' + spin;
  else if (e.cork) base = mult + 'Cork ' + spin;
  else base = mult + 'Rodeo ' + spin;
  const grabs = (e.grabs || []).filter((g) => g[1] >= 0.15).map((g) => GRABS[g[0]]?.name.replace(' Grab', '')).filter(Boolean);
  let n = sw + base;
  if (grabs.length) n = (n ? n + ' ' : '') + grabs.join(' / ') + (base ? '' : ' Grab');
  return n.trim() || (e.air > 0.6 ? 'Straight Air' : 'Air');
}

// Valeur d'un saut AVANT multiplicateur de réception
export function airBase(e) {
  const hs = Math.round(e.spin / 180);
  const flips = e.flips | 0;
  const spinPts = hs > 0 ? 100 * hs * (1 + 0.25 * hs) : 0;
  const flipPts = flips > 0 ? 600 * flips * (1 + 0.5 * (flips - 1)) : 0;
  const rotMult = e.cork && flips ? 1.25 : flips && hs ? 1.15 : 1;
  let grabPts = 0;
  const seen = new Set();
  for (const [id, dur] of e.grabs || []) {
    if (dur < 0.15 || !GRABS[id] || seen.has(id)) continue;
    seen.add(id);
    grabPts += GRABS[id].pts + 280 * Math.min(dur, 2);
  }
  const heightPts = Math.max(0, e.h - 1) * 30;
  const airPts = e.air * 60;
  let v = (spinPts + flipPts) * rotMult + grabPts + heightPts + airPts;
  if (e.sw) v *= 1.15;
  // style : grab tenu pendant une rotation
  if (grabPts > 0 && (hs >= 2 || flips)) v *= 1.1;
  return v;
}
export function grindBase(e) {
  let v = e.len * 45 + e.dur * 70 + 100;
  if (e.stance === 'perp') v *= 1.2;
  if (e.kind === 'tube') v *= 1.1;
  else if (e.kind === 'box' || e.kind === 'ledge') v *= 0.9;
  if (e.sw) v *= 1.15;
  if (e.spinIn) v *= 1 + (Math.min(e.spinIn, 900) / 360) * 0.6;
  return v;
}
export function grindName(e) {
  const k = { rail: 'Rail', handrail: 'Handrail', box: 'Box', ledge: 'Ledge', tube: 'Tube' }[e.kind] || 'Rail';
  return (e.sw ? 'Switch ' : '') + (e.stance === 'perp' ? 'Boardslide ' : '50-50 ') + k + (e.spinIn ? ' ' + e.spinIn + ' On' : '');
}
// Nom + valeur (réception incluse) d'un événement
export function eventValue(e) {
  if (e.type === 'air') {
    let base = airBase(e);
    const landMult = LANDING[e.land]?.mult ?? 0;
    if (Math.round(e.spin / 180) === 0 && !e.flips && !(e.grabs || []).some((g) => g[1] >= 0.15) && e.air < 0.8) base *= 0.3;
    return { name: trickName(e), base: base * landMult, landMult };
  }
  const landMult = e.bail ? 0 : 1;
  return { name: grindName(e), base: grindBase(e) * landMult, landMult };
}
export function comboMult(n) { return Math.min(1 + 0.5 * (n - 1), 6); }

// Calcul du score d'une descente complète à partir des événements.
// Événements : {type:'air'|'grind', c: index de combo, ...}
export function scoreRun(events) {
  const repeats = new Map();
  const chains = new Map();
  let biggestCombo = 0, tricksLanded = 0, perfect = 0;
  const details = [];
  for (const e of events) {
    if (e.type !== 'air' && e.type !== 'grind') continue;
    const { name, base, landMult } = eventValue(e);
    const r = repeats.get(name) || 0;
    repeats.set(name, r + 1);
    const variety = Math.pow(0.8, r);
    const v = base * variety;
    let ch = chains.get(e.c);
    if (!ch) chains.set(e.c, (ch = { sum: 0, n: 0, dead: false }));
    ch.sum += v; ch.n += 1;
    if (landMult === 0) ch.dead = true;
    else { tricksLanded++; if (e.land === 'perfect') perfect++; }
    details.push({ name, v: Math.round(v) });
  }
  let total = 0;
  for (const ch of chains.values()) {
    if (ch.dead) continue;
    const s = ch.sum * comboMult(ch.n);
    total += s;
    biggestCombo = Math.max(biggestCombo, Math.round(s));
  }
  return { score: Math.round(total), biggestCombo, tricksLanded, perfect, details };
}
