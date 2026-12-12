// Définition des 6 montagnes / parcs et de leurs pistes.
import { World, DEG, fbm } from './world.js';

// ---------- Aides de construction ----------
function dirOf(rot) { return [Math.sin(rot), Math.cos(rot)]; }

// Kicker défini par un angle de sortie ABSOLU (par rapport à l'horizontale)
function kicker(b, x, z, { h, abs = 24, w = 8, deck = 0, land, rot = 0, natural = false }) {
  const rel = abs + b.world.slopeAt(z);
  return b.module({ type: 'kicker', x, z, h, angle: rel, w, deck, land, rot, natural });
}
function table(b, x, z, o) { return kicker(b, x, z, { deck: o.deck ?? o.h * 4, land: o.land ?? o.h * 6, ...o }); }
// Saut à gap : kicker + zone de réception séparée
function gapJump(b, x, z, { h, abs = 28, w = 10, gap, landH, landLen }) {
  const k = kicker(b, x, z, { h, abs, w });
  const lz = z + k.L + gap;
  b.module({ type: 'landing', x, z: lz, h: landH ?? h * 0.9, deck: 3, land: landLen ?? h * 7, w: w + 4 });
  return lz + 1.2 + 3 + (landLen ?? h * 7);
}
// Rails : génère des points [x, z, hauteurRelative]
function linePts(x, z, rot, len, hFn, n) {
  const [fx, fz] = dirOf(rot);
  const pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push([x + fx * len * t, z + fz * len * t, hFn(t)]); }
  return pts;
}
const R = {
  straight: (b, x, z, o = {}) => b.rail({ kind: o.kind || 'rail', width: o.width, name: o.name || 'Straight Rail', points: linePts(x, z, o.rot || 0, o.len || 10, () => o.h ?? 0.9, 1) }),
  flatBox: (b, x, z, o = {}) => b.rail({ kind: 'box', width: o.width ?? 0.5, name: o.name || 'Flat Box', points: [[x, z, 0.03], [x, z + 1.5, o.h ?? 0.55], [x, z + (o.len || 10), o.h ?? 0.55]] }),
  wideBox: (b, x, z, o = {}) => R.flatBox(b, x, z, { width: 1.1, name: 'Wide Box', ...o }),
  down: (b, x, z, o = {}) => b.rail({ kind: o.kind || 'rail', width: o.width, name: o.name || 'Down Rail', points: linePts(x, z, 0, o.len || 9, (t) => 1.5 - 1.0 * t, 1) }),
  up: (b, x, z, o = {}) => {
    const len = o.len || 8, s = Math.tan(b.world.slopeAt(z) * DEG);
    return b.rail({ kind: o.kind || 'rail', width: o.width, name: o.name || 'Up Rail', points: linePts(x, z, 0, len, (t) => (o.kind === 'box' ? 0.05 : 0.45) + t * (len * s + 0.35), 1) });
  },
  kinked: (b, x, z, o = {}) => {
    const s = Math.tan(b.world.slopeAt(z) * DEG);
    // plat absolu, descente, plat absolu
    const p = [[x, z, 1.0], [x, z + 4, 1.0 + 4 * s], [x, z + 10, 1.0 + 4 * s + 6 * s - 6 * 0.55], [x, z + 14, 1.0 + 4 * s + 6 * s - 6 * 0.55 + 4 * s]];
    return b.rail({ kind: o.kind || 'rail', width: o.width, name: o.name || 'Kinked Rail', points: p });
  },
  curved: (b, x, z, o = {}) => {
    const rad = o.radius || 14, ang = (o.angle || 50) * DEG, n = 12, pts = [], side = o.side || 1;
    for (let i = 0; i <= n; i++) { const a = (ang * i) / n; pts.push([x + side * rad * (1 - Math.cos(a)), z + rad * Math.sin(a), o.h ?? 0.8]); }
    return b.rail({ kind: o.kind || 'rail', width: o.width, name: o.name || 'Curved Rail', points: pts });
  },
  rainbow: (b, x, z, o = {}) => b.rail({ kind: o.kind || 'rail', width: o.width, name: o.name || 'Rainbow Rail', points: linePts(x, z, 0, o.len || 10, (t) => 0.55 + (o.arc ?? 1.1) * Math.sin(Math.PI * t), 12) }),
  tube: (b, x, z, o = {}) => b.rail({ kind: 'tube', name: 'Tube', points: linePts(x, z, o.rot || 0, o.len || 9, () => o.h ?? 0.75, 1) }),
  ledge: (b, x, z, o = {}) => b.rail({ kind: 'ledge', width: o.width ?? 0.7, name: o.name || 'Ledge', points: linePts(x, z, o.rot || 0, o.len || 6, () => o.h ?? 0.5, 1) }),
  // rampe qui suit le sol (handrail le long d'un escalier : kink naturel)
  follow: (b, x, z0, z1, o = {}) => {
    const pts = []; const n = Math.max(2, Math.round((z1 - z0) / 0.75));
    for (let i = 0; i <= n; i++) pts.push([x, z0 + ((z1 - z0) * i) / n, o.h ?? 0.95]);
    return b.rail({ kind: o.kind || 'handrail', width: o.width, name: o.name || 'Handrail', points: pts });
  },
};

// Pistes de la station : pose des arbres et rochers hors pistes
function scatterNature(b, { density = 1, rocks = 60, spacing = 9, margin = 8, minMask = 0.75, treeNoise = 0.1 }) {
  const w = b.world, rng = b.rng, W = w.W;
  const near = (x, z) => {
    for (const l of w.lifts) {
      const dx = l.x1 - l.x0, dz = l.z1 - l.z0, L2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - l.x0) * dx + (z - l.z0) * dz) / L2));
      if (Math.hypot(x - (l.x0 + dx * t), z - (l.z0 + dz * t)) < 14) return true;
    }
    for (const bd of w.buildings) if (Math.abs(x - bd.x) < bd.w / 2 + 8 && Math.abs(z - bd.z) < bd.d / 2 + 8) return true;
    for (const m of w.modules) if (x > m.minX - 6 && x < m.maxX + 6 && z > m.minZ - 6 && z < m.maxZ + 6) return true;
    return false;
  };
  for (let z = -60; z < w.L + 120; z += spacing) {
    for (let x = -W / 2 + margin; x < W / 2 - margin; x += spacing) {
      const jx = x + (rng() - 0.5) * spacing * 0.9, jz = z + (rng() - 0.5) * spacing * 0.9;
      const cluster = fbm(jx / 70, jz / 70, w.seed + 99, 2);
      if (cluster < treeNoise - 0.25 + (1 - density) * 0.6) continue;
      if (w.corridorMask(jx, jz) < minMask) continue;
      if (rng() > density) continue;
      if (near(jx, jz)) continue;
      b.tree(jx, jz, 0.75 + rng() * 0.6);
    }
  }
  for (let i = 0; i < rocks; i++) {
    const x = (rng() - 0.5) * (W - 40), z = rng() * w.L;
    if (w.corridorMask(x, z) < 0.6 || near(x, z)) continue;
    b.rock(x, z, 0.6 + rng() * 1.6);
  }
}
function chaletVillage(b, cx, cz, n, rng, spread = 70) {
  for (let i = 0; i < n; i++) {
    const x = cx + (rng() - 0.5) * spread * 2, z = cz + rng() * spread;
    if (b.world.buildings.some((o) => Math.abs(o.x - x) < 16 && Math.abs(o.z - z) < 16)) continue;
    b.building({ type: 'chalet', x, z, w: 9 + rng() * 4, d: 8 + rng() * 3, h: 7 + rng() * 3, rot: Math.round(rng() * 4) * (Math.PI / 2), floors: rng() > 0.5 ? 2 : 1 });
  }
}
function pisteMarkers(b, trackId, every = 40) {
  const t = b.world.tracks.find((tr) => tr.id === trackId);
  for (let z = t.path.zStart + 10; z < t.path.zEnd; z += every) {
    const x = t.path.x(z);
    b.decor({ type: 'marker', x: x - t.width / 2 - 1.5, z, color: t.diff });
    b.decor({ type: 'marker', x: x + t.width / 2 + 1.5, z, color: t.diff });
  }
}

// ---------- Définitions ----------
export const MAP_DEFS = [
  {
    id: 'freeride', name: 'Mont Aiguille', type: 'Mountain Freeride', seed: 11,
    desc: 'Une grande montagne ouverte, des pistes naturelles, des forêts et des faces vierges pour le ski libre.',
    width: 900, length: 2000,
    slope: [[0, 21], [350, 27], [900, 23], [1400, 18], [1900, 9], [2200, 4]],
    noise: { amp: 8, scale: 120, detail: 0.9 }, sideRise: { start: 330, k: 0.005 },
    theme: { snow: 0xf4f8ff, fogColor: 0xcfdcec, sunElev: 32 },
    tracks: [
      { id: 'aig_verte', name: 'Les Marmottes', diff: 'green', kind: 'free', unlockLevel: 1, width: 60,
        desc: 'Longue piste douce et large qui serpente entre les sapins. Idéale pour prendre ses marques.',
        path: [[-60, 0], [-120, 300], [-60, 600], [-160, 900], [-80, 1250], [-140, 1600], [-60, 1950]], checkpoints: 5 },
      { id: 'aig_rouge', name: 'Couloir du Loup', diff: 'red', kind: 'free', unlockLevel: 3, width: 34,
        desc: 'Un couloir étroit à travers la forêt, avec bosses naturelles et virages engagés.',
        path: [[60, 0], [140, 250], [60, 500], [180, 800], [110, 1100], [200, 1400], [100, 1700], [60, 1950]], checkpoints: 6 },
      { id: 'aig_noire', name: 'Face Nord', diff: 'black', kind: 'free', unlockLevel: 7, width: 80,
        desc: 'Hors-piste raide : corniches naturelles, drops et rochers. Pour les experts.',
        path: [[270, 0], [300, 400], [250, 800], [310, 1200], [250, 1600], [200, 1950]], checkpoints: 5 },
    ],
    build(b) {
      const w = b.world, rng = b.rng;
      b.lift({ x0: -10, z0: 1960, x1: -10, z1: 30, name: 'Télésiège de l\'Aiguille' });
      b.lift({ x0: -300, z0: 1700, x1: -300, z1: 380, name: 'Télésiège des Combes' });
      chaletVillage(b, 0, 2010, 14, rng, 120);
      b.building({ type: 'restaurant', x: -60, z: 1000, w: 18, d: 13, h: 8 });
      b.building({ type: 'chalet', x: 30, z: -20, w: 10, d: 8, h: 6 });
      // Bosses naturelles sur la verte, corniches et drops sur la noire
      for (let z = 200; z < 1900; z += 170) b.module({ type: 'roller', x: b.px('aig_verte', z), z, len: 14, h: 1.0, w: 26 });
      for (let z = 300; z < 1900; z += 230) b.module({ type: 'roller', x: b.px('aig_rouge', z) + (rng() - 0.5) * 8, z, len: 9, h: 1.3, w: 14 });
      for (let z = 150; z < 1900; z += 160) {
        const off = (rng() - 0.5) * 40;
        kicker(b, b.px('aig_noire', z) + off, z, { h: 1.6 + rng() * 1.6, abs: 8 + rng() * 10, w: 12, natural: true });
      }
      pisteMarkers(b, 'aig_verte'); pisteMarkers(b, 'aig_rouge'); pisteMarkers(b, 'aig_noire', 60);
      scatterNature(b, { density: 0.85, rocks: 160, spacing: 8 });
      for (let i = 0; i < 25; i++) { const z = 100 + rng() * 1800, x = b.px('aig_noire', z) + (rng() - 0.5) * 70; if (w.modules.every((m) => Math.hypot(m.x - x, m.z - z) > 25)) b.rock(x, z, 0.8 + rng()); }
    },
  },
  {
    id: 'snowpark', name: 'Snowpark Altitude', type: 'Freestyle Snowpark', seed: 23,
    desc: 'Le park de référence : lignes de rails, boxes, tables et modules originaux.',
    width: 520, length: 1100,
    slope: [[0, 16], [200, 14], [1100, 11], [1300, 4]],
    noise: { amp: 3, scale: 90, detail: 0.4 }, sideRise: { start: 200, k: 0.006 },
    theme: { snow: 0xf6f9ff, fogColor: 0xd6e4f2, sunElev: 40 },
    tracks: [
      { id: 'park_easy', name: 'Park Débutant', diff: 'green', kind: 'freestyle', unlockLevel: 1, width: 44,
        desc: 'Petits kickers, boxes larges et rollers pour apprendre les premiers tricks.',
        path: [[150, 0], [150, 700]], checkpoints: 3 },
      { id: 'park_slope', name: 'Slopestyle Pro', diff: 'red', kind: 'freestyle', unlockLevel: 4, width: 76,
        desc: 'Section rails complète (straight, down, up, kink, curved, rainbow, tube, wallride) puis 4 tables.',
        path: [[0, 0], [0, 980]], checkpoints: 4 },
    ],
    build(b) {
      const rng = b.rng;
      b.lift({ x0: 75, z0: 1000, x1: 75, z1: 12, name: 'Télésiège du Park' });
      b.building({ type: 'hut', x: -30, z: -12, w: 8, d: 6, h: 4.5 });
      b.building({ type: 'chalet', x: 40, z: 1060, w: 12, d: 9, h: 7 });
      b.building({ type: 'chalet', x: -60, z: 1075, w: 10, d: 9, h: 7 });
      b.decor({ type: 'banner', x: 0, z: 40, w: 30, text: 'SNOWPARK ALTITUDE' });
      // --- Section rails (3 couloirs) ---
      const L = [-22, 0, 22];
      R.flatBox(b, L[0], 70); R.straight(b, L[1], 70); R.wideBox(b, L[2], 70);
      R.down(b, L[0], 130, { kind: 'rail' }); b.rail({ kind: 'box', width: 0.55, name: 'Down Box', points: [[L[1], 130, 0.05], [L[1], 131.5, 1.3], [L[1], 139, 0.5]] }); R.up(b, L[2], 130, { kind: 'box', width: 0.6, name: 'Up Box' });
      R.kinked(b, L[0], 190); R.curved(b, L[1], 190, { side: 1 }); R.rainbow(b, L[2], 190);
      R.up(b, L[0], 250); R.tube(b, L[1], 250); R.kinked(b, L[2], 250, { kind: 'box', width: 0.6, name: 'Kinked Box' });
      // wallride et spine (modules originaux)
      b.module({ type: 'quarter', x: 30, z: 318, rot: Math.PI / 2, height: 3.2, w: 12, deck: 1.5 });
      b.module({ type: 'spine', x: -6, z: 312, height: 2.2, w: 12 });
      R.rainbow(b, -24, 312, { kind: 'box', width: 0.6, name: 'Rainbow Box', arc: 0.8 });
      R.straight(b, 0, 360, { len: 14, h: 1.0, name: 'Long Rail' });
      // --- Section jumps ---
      table(b, -12, 420, { h: 1.7, abs: 22, w: 10, deck: 6 });
      table(b, 14, 420, { h: 2.2, abs: 24, w: 10, deck: 9 });
      table(b, 0, 510, { h: 2.8, abs: 25, w: 12, deck: 11 });
      table(b, 0, 610, { h: 3.4, abs: 27, w: 13, deck: 13 });
      table(b, 0, 720, { h: 3.8, abs: 27, w: 14, deck: 15 });
      // final : hip et rails de sortie
      R.straight(b, -18, 840, { kind: 'box', width: 1.0, len: 12, name: 'Wide Box' });
      R.curved(b, 18, 840, { side: -1, radius: 12, angle: 60 });
      // --- Park débutant ---
      const ex = 150;
      for (let z = 50; z < 650; z += 90) {
        kicker(b, ex - 8, z, { h: 0.8, abs: 14, w: 7, deck: 2, land: 5 });
        R.flatBox(b, ex + 10, z + 10, { width: 1.0, len: 8, h: 0.35, name: 'Wide Box' });
        b.module({ type: 'roller', x: ex, z: z + 40, len: 10, h: 0.9, w: 30 });
      }
      scatterNature(b, { density: 0.7, rocks: 30, spacing: 10 });
      for (let i = 0; i < 8; i++) b.decor({ type: 'flag', x: (i % 2 ? 40 : -40), z: 60 + i * 110 });
      void rng;
    },
  },
  {
    id: 'bigair', name: 'Big Air Valley', type: 'Big Air Park', seed: 37,
    desc: 'D\'énormes tremplins pour enchaîner doubles et triples corks.',
    width: 520, length: 1300,
    slope: [[0, 27], [170, 24], [260, 15], [1300, 12], [1500, 4]],
    noise: { amp: 3, scale: 100, detail: 0.4 }, sideRise: { start: 210, k: 0.006 },
    theme: { snow: 0xf3f7ff, fogColor: 0xd9e2ee, sunElev: 26 },
    tracks: [
      { id: 'ba_line', name: 'Jump Line', diff: 'blue', kind: 'freestyle', unlockLevel: 2, width: 42,
        desc: 'Sept tables moyennes enchaînées : la ligne parfaite pour travailler ses rotations.',
        path: [[-150, 0], [-150, 1150]], checkpoints: 3 },
      { id: 'ba_multi', name: 'Triple Kickers', diff: 'red', kind: 'freestyle', unlockLevel: 6, width: 46,
        desc: 'Trois gros step-downs à gap : beaucoup de temps d\'air pour plusieurs rotations.',
        path: [[150, 0], [150, 1150]], checkpoints: 3 },
      { id: 'ba_giant', name: 'Big Air Géant', diff: 'black', kind: 'freestyle', unlockLevel: 9, width: 52,
        desc: 'Les plus gros tremplins de la station. Élan raide, gaps de 20 m et plus.',
        path: [[0, 0], [0, 1150]], checkpoints: 3 },
    ],
    build(b) {
      const rng = b.rng;
      b.lift({ x0: -75, z0: 1180, x1: -75, z1: 15, name: 'Télésiège Big Air Ouest' });
      b.lift({ x0: 75, z0: 1180, x1: 75, z1: 15, name: 'Télésiège Big Air Est' });
      b.building({ type: 'tower', x: 0, z: -8, w: 8, d: 8, h: 14 });
      let z = 270;
      for (let i = 0; i < 3; i++) { z = gapJump(b, 0, z, { h: 4.2 + i * 0.6, abs: 30, w: 14, gap: 18 + i * 3, landH: 3.6 + i * 0.4 }) + 120; }
      z = 150;
      for (let i = 0; i < 7; i++) { table(b, -150, z, { h: 1.8 + (i % 3) * 0.35, abs: 24, w: 11, deck: 7 + (i % 3) * 2 }); z += 135; }
      z = 260;
      for (let i = 0; i < 3; i++) { z = gapJump(b, 150, z, { h: 3.4, abs: 26, w: 13, gap: 14, landH: 2.6 }) + 140; }
      for (const x of [-35, 35]) for (let k = 0; k < 3; k++) b.building({ type: 'stand', x, z: 330 + k * 240, w: 6, d: 30, h: 5, rot: 0 });
      b.decor({ type: 'banner', x: 0, z: 240, w: 26, text: 'BIG AIR' });
      for (let i = 0; i < 10; i++) b.decor({ type: 'flag', x: (i % 2 ? 30 : -30), z: 40 + i * 110 });
      chaletVillage(b, 0, 1200, 6, rng, 60);
      scatterNature(b, { density: 0.6, rocks: 40, spacing: 10 });
    },
  },
  {
    id: 'urban', name: 'Urban Park', type: 'Urban Park', seed: 51,
    desc: 'Une ville enneigée : escaliers, handrails, ledges, bancs, wallrides et conteneurs.',
    width: 440, length: 950,
    slope: [[0, 12], [950, 9], [1100, 3]],
    noise: { amp: 1, scale: 120, detail: 0.15 }, sideRise: { start: 190, k: 0.006 },
    theme: { snow: 0xeef3fb, fogColor: 0xc7cfdc, sunElev: 20 },
    tracks: [
      { id: 'ur_plaza', name: 'Plaza Session', diff: 'blue', kind: 'freestyle', unlockLevel: 2, width: 40,
        desc: 'Une place enneigée : ledges bas, bancs, petit escalier et barres plates.',
        path: [[-115, 0], [-115, 880]], checkpoints: 3 },
      { id: 'ur_downtown', name: 'Downtown', diff: 'red', kind: 'freestyle', unlockLevel: 5, width: 46,
        desc: 'Le centre-ville : gros escaliers, handrails kinkés, wallrides sur les façades et conteneurs.',
        path: [[0, 0], [0, 880]], checkpoints: 4 },
    ],
    build(b) {
      const rng = b.rng;
      b.lift({ x0: 130, z0: 900, x1: 130, z1: 10, name: 'Télécabine Centre' });
      // --- Downtown ---
      const plat = (x, z, o) => b.module({ type: 'platform', x, z, w: o.w || 12, h: o.h, entry: 7, deck: o.deck || 6, stairs: o.stairs, urban: true });
      let p = plat(0, 60, { h: 2.0, stairs: 9 });
      R.follow(b, 4.8, 60 + 7 + 1, 60 + 7 + 6 + 9 + 3, { name: 'Kinked Handrail' });
      R.follow(b, -4.8, 60 + 7 + 6, 60 + 7 + 6 + 9 + 1, { kind: 'ledge', width: 0.6, h: 0.5, name: 'Stair Ledge' });
      for (const x of [-12, 0, 12]) R.ledge(b, x, 120, { len: 3.5, h: 0.45, name: 'Banc' });
      R.tube(b, -6, 150, { h: 0.7, len: 10 });
      b.module({ type: 'quarter', x: 14, z: 185, rot: Math.PI / 2, height: 3.4, w: 14, deck: 1.2, urban: true });
      b.rail({ kind: 'box', width: 2.4, name: 'Conteneur', points: [[-8, 220, 0.05], [-8, 223, 1.3], [-8, 234, 1.3 + 11 * Math.tan(12 * DEG)]] });
      p = plat(4, 270, { h: 3.0, stairs: 12, deck: 7, w: 14 });
      R.follow(b, 4 + 5.6, 270 + 7 + 2, 270 + 7 + 7 + 12 + 4, { name: 'Double Kink Rail' });
      R.follow(b, 4 - 5.6, 270 + 7 + 7, 270 + 7 + 7 + 12, { name: 'Handrail' });
      kicker(b, 0, 360, { h: 1.6, abs: 20, w: 9, urban: true });
      b.module({ type: 'landing', x: 0, z: 382, h: 1.2, deck: 2, land: 8, w: 14, urban: true });
      R.curved(b, -8, 430, { kind: 'ledge', width: 0.7, h: 0.5, name: 'Planter Ledge', side: 1, radius: 10 });
      R.rainbow(b, 8, 430, { kind: 'ledge', width: 0.6, name: 'Rainbow Ledge', arc: 0.7 });
      b.module({ type: 'quarter', x: -14, z: 505, rot: -Math.PI / 2, height: 3.4, w: 14, deck: 1.2, urban: true });
      R.down(b, 6, 500, { name: 'Down Rail' });
      p = plat(0, 570, { h: 3.8, stairs: 15, deck: 8, w: 16 });
      R.follow(b, 6.4, 570 + 7 + 3, 570 + 7 + 8 + 15 + 3, { name: 'Big Kinked Handrail' });
      R.follow(b, -6.4, 570 + 7 + 8, 570 + 7 + 8 + 15, { name: 'Big Handrail' });
      R.straight(b, 0, 680, { kind: 'box', width: 1.2, len: 12, h: 0.8, name: 'Wide Box' });
      R.kinked(b, -10, 720, {});
      R.up(b, 10, 720, {});
      void p;
      // Bâtiments le long des rues
      for (let z = 30; z < 900; z += 26 + rng() * 10) {
        for (const side of [-1, 1]) {
          const h = 10 + rng() * 22;
          b.building({ type: 'urban', x: side * (36 + rng() * 4), z, w: 12, d: 20, h, rot: 0 });
          b.building({ type: 'urban', x: -115 + side * 34, z: z + 7, w: 10, d: 18, h: h * 0.7, rot: 0 });
        }
      }
      for (let z = 40; z < 880; z += 30) { b.decor({ type: 'lamp', x: -21, z }); b.decor({ type: 'lamp', x: 21, z: z + 15 }); }
      // --- Plaza ---
      const px = -115;
      for (let z = 60; z < 800; z += 110) {
        R.ledge(b, px - 8, z, { len: 6, h: 0.45 });
        R.straight(b, px + 8, z, { len: 8, h: 0.6, name: 'Flat Bar' });
        R.flatBox(b, px, z + 30, { width: 1.4, h: 0.3, len: 6, name: 'Manual Pad' });
        b.module({ type: 'platform', x: px, z: z + 50, w: 10, h: 1.2, entry: 5, deck: 4, stairs: 5, urban: true });
        R.follow(b, px + 4, z + 50 + 5 + 1, z + 50 + 5 + 4 + 5 + 1, { name: 'Petit Handrail' });
      }
      b.decor({ type: 'banner', x: 0, z: 25, w: 22, text: 'URBAN PARK' });
    },
  },
  {
    id: 'halfpipe', name: 'Halfpipe Park', type: 'Halfpipe Park', seed: 67,
    desc: 'Un superpipe de 22 pieds, un minipipe, des quarterpipes, spines et wallrides.',
    width: 440, length: 950,
    slope: [[0, 17], [950, 15], [1100, 4]],
    noise: { amp: 2.5, scale: 100, detail: 0.3 }, sideRise: { start: 190, k: 0.006 },
    theme: { snow: 0xf5f8ff, fogColor: 0xd2deec, sunElev: 35 },
    tracks: [
      { id: 'hp_mini', name: 'Mini-pipe & Quarters', diff: 'blue', kind: 'freestyle', unlockLevel: 3, width: 54,
        desc: 'Minipipe, quarterpipes, spine de transfert, wallride et transitions.',
        path: [[-120, 0], [-120, 520]], checkpoints: 3 },
      { id: 'hp_super', name: 'Superpipe 22ft', diff: 'black', kind: 'freestyle', unlockLevel: 8, width: 44,
        desc: 'Superpipe de compétition : 6,6 m de mur, 190 m de long. Montez haut, tournez fort.',
        path: [[0, 0], [0, 290]], checkpoints: 2 },
    ],
    build(b) {
      b.lift({ x0: 60, z0: 600, x1: 60, z1: 10, name: 'Télésiège du Pipe' });
      b.module({ type: 'halfpipe', x: 0, z: 50, len: 200, R: 8, flat: 16, deck: 5 });
      // Minipipe
      b.module({ type: 'halfpipe', x: -120, z: 40, len: 80, R: 4, flat: 10, deck: 3 });
      b.module({ type: 'quarter', x: -134, z: 170, rot: -Math.PI / 2, height: 3, w: 16, deck: 2 });
      b.module({ type: 'quarter', x: -106, z: 200, rot: Math.PI / 2, height: 3, w: 16, deck: 2 });
      b.module({ type: 'spine', x: -120, z: 250, height: 2.6, w: 16 });
      b.module({ type: 'quarter', x: -108, z: 310, rot: Math.PI / 2, height: 4, R: 2.8, w: 18, deck: 0.8 });
      for (let z = 350; z < 470; z += 24) b.module({ type: 'roller', x: -120, z, len: 12, h: 1.3, w: 22 });
      table(b, -130, 300, { h: 1.6, abs: 20, w: 8, deck: 5 });
      for (const x of [-30, 30]) b.building({ type: 'stand', x, z: 150, w: 6, d: 60, h: 5 });
      b.decor({ type: 'banner', x: 0, z: 30, w: 34, text: 'SUPERPIPE' });
      for (let i = 0; i < 8; i++) b.decor({ type: 'flag', x: i % 2 ? 22 : -22, z: 60 + i * 25 });
      b.building({ type: 'chalet', x: 0, z: 640, w: 12, d: 10, h: 7 });
      scatterNature(b, { density: 0.75, rocks: 40, spacing: 9 });
    },
  },
  {
    id: 'racing', name: 'Racing Mountain', type: 'Racing Mountain', seed: 83,
    desc: 'Montagne de compétition : descente, slalom géant et pistes de vitesse chronométrées.',
    width: 1000, length: 2600,
    slope: [[0, 18], [400, 27], [1000, 22], [1600, 26], [2200, 15], [2600, 6], [2800, 3]],
    noise: { amp: 7, scale: 140, detail: 0.7 }, sideRise: { start: 380, k: 0.004 },
    theme: { snow: 0xf4f7fd, fogColor: 0xd0dbe9, sunElev: 30 },
    tracks: [
      { id: 'rc_verte', name: 'Piste des Écureuils', diff: 'green', kind: 'race', unlockLevel: 1, width: 50,
        desc: 'Course de vitesse accessible sur le bas de la montagne. Larges virages, peu de pièges.',
        path: [[-150, 1500], [-110, 1800], [-170, 2100], [-120, 2400], [-60, 2560]], checkpoints: 4 },
      { id: 'rc_bleue', name: 'Bleue Express', diff: 'blue', kind: 'race', unlockLevel: 2, width: 46,
        desc: 'Longue piste rapide avec de grandes courbes. Restez en position de recherche de vitesse.',
        path: [[260, 100], [300, 600], [220, 1100], [300, 1600], [260, 2100], [240, 2500]], checkpoints: 6 },
      { id: 'rc_geant', name: 'Slalom Géant', diff: 'red', kind: 'race', unlockLevel: 5, width: 38,
        desc: 'Portes de slalom géant à passer une par une. Une porte manquée = disqualification.',
        path: [[-260, 100], [-230, 500], [-280, 900], [-240, 1300], [-260, 1600]], checkpoints: 'slalom' },
      { id: 'rc_descente', name: 'Descente Olympique', diff: 'black', kind: 'race', unlockLevel: 8, width: 40,
        desc: '2,5 km de descente, plus de 100 km/h, sauts et virages rapides.',
        path: [[0, 0], [60, 300], [-40, 650], [80, 1000], [-60, 1400], [40, 1800], [-30, 2200], [0, 2520]], checkpoints: 8 },
    ],
    prepare(def) { // portes de slalom
      const t = def.tracks.find((x) => x.id === 'rc_geant');
      const g = []; let s = 1;
      for (let z = 150; z < 1560; z += 40) { g.push({ z, off: 6 * s, hw: 4.5 }); s = -s; }
      t.slalom = g;
    },
    build(b) {
      const rng = b.rng, w = b.world;
      b.lift({ x0: 130, z0: 2540, x1: 130, z1: 20, name: 'Télésiège de la Descente' });
      b.lift({ x0: -360, z0: 1700, x1: -360, z1: 60, name: 'Télésiège du Géant' });
      b.lift({ x0: 380, z0: 2450, x1: 380, z1: 60, name: 'Télésiège Express' });
      b.building({ type: 'starthouse', x: 0, z: -10, w: 8, d: 6, h: 6 });
      b.building({ type: 'starthouse', x: 260, z: 90, w: 8, d: 6, h: 6 });
      b.building({ type: 'starthouse', x: -260, z: 90, w: 8, d: 6, h: 6 });
      for (const x of [-40, 40]) b.building({ type: 'stand', x, z: 2580, w: 8, d: 40, h: 6, rot: 0 });
      chaletVillage(b, 0, 2620, 12, rng, 140);
      // sauts de descente
      for (const z of [480, 1150, 1900]) kicker(b, b.px('rc_descente', z), z, { h: 1.1, abs: 4, w: 30, natural: true });
      for (const z of [700, 1500]) b.module({ type: 'roller', x: b.px('rc_bleue', z), z, len: 20, h: 1.4, w: 40 });
      pisteMarkers(b, 'rc_descente', 30); pisteMarkers(b, 'rc_bleue'); pisteMarkers(b, 'rc_verte'); pisteMarkers(b, 'rc_geant');
      scatterNature(b, { density: 0.9, rocks: 120, spacing: 9 });
      void w;
    },
  },
];

// Construit les portes de contrôle spéciales avant la création du monde
for (const d of MAP_DEFS) {
  if (d.prepare) d.prepare(d);
  for (const t of d.tracks) {
    t.mapId = d.id;
    t.boards = t.kind === 'race' ? ['time', 'score'] : t.kind === 'free' ? ['score', 'time'] : ['score'];
    if (t.checkpoints === 'slalom') {
      const p = makePathLite(t.path);
      t.checkpoints = t.slalom.map((g) => ({ z: g.z, x: p(g.z) + g.off, hw: g.hw, slalom: true, side: Math.sign(g.off) }));
    }
  }
}
function makePathLite(pts) { // interpolation identique à makePath (import circulaire évité)
  return (z) => {
    for (let i = 0; i < pts.length - 1; i++) if (z <= pts[i + 1][1]) {
      const n = pts.length;
      const m = (k) => { const a = pts[Math.max(0, k - 1)], c = pts[Math.min(n - 1, k + 1)]; return (c[0] - a[0]) / (c[1] - a[1]); };
      const p0 = pts[i], p1 = pts[i + 1], h = p1[1] - p0[1], t = (z - p0[1]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * p0[0] + (t3 - 2 * t2 + t) * h * m(i) + (-2 * t3 + 3 * t2) * p1[0] + (t3 - t2) * h * m(i + 1);
    }
    return pts[pts.length - 1][0];
  };
}

export const TRACKS = MAP_DEFS.flatMap((d) => d.tracks);
export const trackById = (id) => TRACKS.find((t) => t.id === id);
export const mapById = (id) => MAP_DEFS.find((m) => m.id === id);
export const DIFF_LABEL = { green: 'Verte', blue: 'Bleue', red: 'Rouge', black: 'Noire' };
export const KIND_LABEL = { free: 'Ski libre', race: 'Course', freestyle: 'Freestyle' };

const worldCache = new Map();
export function getWorld(mapId) {
  if (!worldCache.has(mapId)) worldCache.set(mapId, new World(mapById(mapId)));
  return worldCache.get(mapId);
}
export function clearWorldCache(keep) { for (const k of [...worldCache.keys()]) if (k !== keep) worldCache.delete(k); }
