// Monde physique partagé (client + serveur) : terrain, modules de snowpark, rails, obstacles.
// Aucune dépendance à three.js : uniquement des maths, pour pouvoir être utilisé côté serveur et dans les tests.

export const DEG = Math.PI / 180;

// ---------- Bruit déterministe ----------
export function hash2(i, j, seed) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function vnoise(x, z, seed) {
  const i = Math.floor(x), j = Math.floor(z);
  const fx = x - i, fz = z - j;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(i, j, seed), b = hash2(i + 1, j, seed), c = hash2(i, j + 1, seed), d = hash2(i + 1, j + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
export function fbm(x, z, seed, oct = 3) {
  let s = 0, amp = 1, f = 1, n = 0;
  for (let o = 0; o < oct; o++) { s += (vnoise(x * f, z * f, seed + o * 17) * 2 - 1) * amp; n += amp; amp *= 0.5; f *= 2.03; }
  return s / n;
}
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// ---------- Tracé d'une piste : x(z) par Hermite cubique ----------
export function makePath(pts) {
  const n = pts.length;
  const m = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    return (b[0] - a[0]) / Math.max(1e-6, b[1] - a[1]);
  });
  return {
    zStart: pts[0][1], zEnd: pts[n - 1][1],
    x(z) {
      if (z <= pts[0][1]) return pts[0][0];
      if (z >= pts[n - 1][1]) return pts[n - 1][0];
      let i = 0; while (i < n - 2 && z > pts[i + 1][1]) i++;
      const p0 = pts[i], p1 = pts[i + 1], h = p1[1] - p0[1], t = (z - p0[1]) / h;
      const t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * p0[0] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p1[0] + (t3 - t2) * h * m[i + 1];
    },
  };
}

// ---------- Profils des modules (hauteur au-dessus du terrain, coords locales u le long, v latéral) ----------
const PIPE_K = 0.985;
function quarterY(d, R) { // transition circulaire, quasi verticale à d = R*PIPE_K
  d = clamp(d, 0, R * PIPE_K);
  return R - Math.sqrt(R * R - d * d);
}
const PROFILES = {
  // Kicker / table : rampe d'élan, plateau optionnel, réception
  kicker(m, u, v) {
    const { h, rampLen, deck, land } = m;
    let y;
    if (u < 0) return -Infinity;
    if (u <= rampLen) y = h * (u / rampLen) * (u / rampLen);
    else if (deck > 0 && u <= rampLen + deck) y = h;
    else if (deck > 0 && u <= rampLen + deck + land) y = h * (1 - smooth((u - rampLen - deck) / land));
    else if (deck <= 0 && u <= rampLen + 0.6) y = h * (1 - (u - rampLen) / 0.6);
    else return -Infinity;
    return y * edge(m, v);
  },
  // Zone de réception séparée (saut à gap) : face raide, knuckle, pente de réception
  landing(m, u, v) {
    const { h, deck, land } = m;
    const face = 1.2;
    let y;
    if (u < 0) return -Infinity;
    if (u <= face) y = h * smooth(u / face);
    else if (u <= face + deck) y = h;
    else if (u <= face + deck + land) y = h * (1 - smooth((u - face - deck) / land));
    else return -Infinity;
    return y * edge(m, v);
  },
  roller(m, u, v) {
    if (u < 0 || u > m.len) return -Infinity;
    return m.h * 0.5 * (1 - Math.cos((2 * Math.PI * u) / m.len)) * edge(m, v);
  },
  // Quarterpipe : transition vers un mur quasi vertical en fin de module, puis plateforme
  quarter(m, u, v) {
    const { R, deck } = m;
    const top = R * PIPE_K;
    if (u < 0 || u > top + deck) return -Infinity;
    const y = u <= top ? quarterY(u, R) : quarterY(top, R);
    return y * edge(m, v);
  },
  // Spine : deux quarters dos à dos
  spine(m, u, v) {
    const { R } = m;
    const top = R * PIPE_K;
    if (u < 0 || u > 2 * top) return -Infinity;
    const d = u <= top ? u : 2 * top - u;
    return quarterY(d, R) * edge(m, v);
  },
  // Halfpipe : coupe transversale le long de v, longueur le long de u
  halfpipe(m, u, v) {
    const { R, flat, deck, len } = m;
    if (u < 0 || u > len) return -Infinity;
    const d = Math.abs(v) - flat / 2;
    const top = R * PIPE_K;
    if (d > top + deck) return -Infinity;
    let y = d <= 0 ? 0 : quarterY(d, R);
    // entrée et sortie adoucies en bout de pipe
    const ramp = smooth(Math.min(u / 6, (len - u) / 6));
    return y * ramp;
  },
  // Plateforme urbaine : rampe d'accès, plateau, escalier descendant
  platform(m, u, v) {
    const { h, entry, deck, stairs } = m;
    let y;
    if (u < 0) return -Infinity;
    if (u <= entry) y = h * smooth(u / entry);
    else if (u <= entry + deck) y = h;
    else if (u <= entry + deck + stairs) {
      const t = (u - entry - deck) / stairs;
      y = h * (1 - t);
      // micro-variation pour le ressenti des marches (sans casser la glisse)
      y += Math.sin(t * Math.PI * m.steps * 2) * 0.015;
    } else return -Infinity;
    return Math.max(0, y) * edge(m, v);
  },
};
function edge(m, v) {
  const hw = m.w / 2;
  const a = Math.abs(v);
  if (a >= hw + 0.3) return -Infinity;
  return a <= hw ? 1 : 1 - smooth((a - hw) / 0.3);
}

export function moduleLength(m) {
  switch (m.type) {
    case 'kicker': return m.rampLen + (m.deck > 0 ? m.deck + m.land : 0.6);
    case 'landing': return 1.2 + m.deck + m.land;
    case 'roller': return m.len;
    case 'quarter': return m.R * PIPE_K + m.deck;
    case 'spine': return 2 * m.R * PIPE_K;
    case 'halfpipe': return m.len;
    case 'platform': return m.entry + m.deck + m.stairs;
  }
  return 10;
}
export function moduleHalfWidth(m) {
  if (m.type === 'halfpipe') return m.flat / 2 + m.R * PIPE_K + m.deck;
  return m.w / 2 + 0.3;
}

// Prépare un module : paramètres dérivés + repère local
export function prepModule(spec) {
  const m = { rot: 0, w: 8, ...spec };
  if (m.type === 'kicker') {
    m.angle = m.angle ?? 28;
    m.rampLen = (2 * m.h) / Math.tan(m.angle * DEG);
    m.deck = m.deck ?? 0;
    m.land = m.land ?? m.h * 5;
  }
  if (m.type === 'landing') { m.deck = m.deck ?? 3; m.land = m.land ?? m.h * 5; }
  if (m.type === 'quarter' || m.type === 'spine') { m.R = m.R ?? (m.height ?? 3) / 0.83; m.deck = m.deck ?? 2.5; }
  if (m.type === 'halfpipe') { m.R = m.R ?? 8; m.flat = m.flat ?? 14; m.deck = m.deck ?? 4; m.len = m.len ?? 150; }
  if (m.type === 'platform') { m.entry = m.entry ?? 6; m.deck = m.deck ?? 6; m.stairs = m.stairs ?? 8; m.steps = Math.round(m.stairs / 0.6); }
  m.fx = Math.sin(m.rot); m.fz = Math.cos(m.rot);
  m.rx = Math.cos(m.rot); m.rz = -Math.sin(m.rot);
  m.L = moduleLength(m); m.HW = moduleHalfWidth(m);
  m.profile = PROFILES[m.type];
  m.pipeLike = m.type === 'quarter' || m.type === 'halfpipe' || m.type === 'spine';
  // AABB monde
  const cs = [[0, -m.HW], [0, m.HW], [m.L, -m.HW], [m.L, m.HW]].map(([u, v]) => [m.x + u * m.fx + v * m.rx, m.z + u * m.fz + v * m.rz]);
  m.minX = Math.min(...cs.map((c) => c[0])); m.maxX = Math.max(...cs.map((c) => c[0]));
  m.minZ = Math.min(...cs.map((c) => c[1])); m.maxZ = Math.max(...cs.map((c) => c[1]));
  return m;
}
export function moduleLocal(m, x, z) {
  const dx = x - m.x, dz = z - m.z;
  return [dx * m.fx + dz * m.fz, dx * m.rx + dz * m.rz];
}
export function moduleWorld(m, u, v) {
  return [m.x + u * m.fx + v * m.rx, m.z + u * m.fz + v * m.rz];
}

// ---------- Grille spatiale ----------
class Grid {
  constructor(cell = 32) { this.cell = cell; this.map = new Map(); }
  key(i, j) { return i * 73856093 + j; }
  insert(obj, minX, minZ, maxX, maxZ) {
    const c = this.cell;
    for (let i = Math.floor(minX / c); i <= Math.floor(maxX / c); i++)
      for (let j = Math.floor(minZ / c); j <= Math.floor(maxZ / c); j++) {
        const k = this.key(i, j);
        let a = this.map.get(k); if (!a) this.map.set(k, (a = []));
        a.push(obj);
      }
  }
  query(x, z) { return this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))) || EMPTY; }
}
const EMPTY = [];

// ---------- Monde ----------
export class World {
  constructor(def) {
    this.def = def;
    this.seed = def.seed || 1;
    this.W = def.width; this.L = def.length;
    // profil de base y(z) intégré à partir des pentes
    const N = Math.ceil(def.length + 400);
    this.baseOff = 200;
    this.base = new Float32Array(N + 1);
    let y = 0;
    for (let i = 0; i <= N; i++) {
      const z = i - this.baseOff;
      this.base[i] = y;
      y -= Math.tan(this.slopeAt(z) * DEG);
    }
    this.tracks = (def.tracks || []).map((t) => ({ ...t, path: makePath(t.path) }));
    this.corridors = this.tracks.map((t) => ({ path: t.path, hw: t.width / 2, z0: t.path.zStart - 40, z1: t.path.zEnd + 140 }));
    for (const c of def.extraCorridors || []) { const p = makePath(c.path); this.corridors.push({ path: p, hw: c.width / 2, z0: p.zStart, z1: p.zEnd }); }
    this.modules = []; this.rails = []; this.colliders = []; this.buildings = []; this.lifts = [];
    this.trees = []; this.rocks = []; this.decor = [];
    this.modGrid = new Grid(24); this.railGrid = new Grid(16); this.colGrid = new Grid(16);
    if (def.build) def.build(this.builder());
    this.finalize();
  }
  slopeAt(z) {
    const s = this.def.slope;
    if (z <= s[0][0]) return s[0][1];
    for (let i = 0; i < s.length - 1; i++) {
      if (z <= s[i + 1][0]) { const t = (z - s[i][0]) / (s[i + 1][0] - s[i][0]); return s[i][1] + (s[i + 1][1] - s[i][1]) * smooth(t); }
    }
    return s[s.length - 1][1];
  }
  baseY(z) {
    const f = z + this.baseOff;
    const i = clamp(Math.floor(f), 0, this.base.length - 2);
    const t = clamp(f - i, 0, 1);
    return this.base[i] + (this.base[i + 1] - this.base[i]) * t;
  }
  corridorMask(x, z) { // 0 dans une piste, 1 hors piste (transition continue)
    let m = 1;
    for (const c of this.corridors) {
      const dz = Math.max(0, c.z0 - z, z - c.z1);
      if (dz >= 35) continue;
      const zc = Math.min(Math.max(z, c.z0), c.z1);
      const dl = Math.max(0, Math.abs(x - c.path.x(zc)) - c.hw);
      m = Math.min(m, smooth(Math.hypot(dl, dz) / 35));
      if (m === 0) break;
    }
    return m;
  }
  terrainH(x, z) {
    const d = this.def, n = d.noise || { amp: 2, scale: 80 };
    let y = this.baseY(z);
    const ax = Math.abs(x);
    const sr = d.sideRise || { start: this.W * 0.38, k: 0.004 };
    if (ax > sr.start) { const e = ax - sr.start; y += sr.k * e * e + e * 0.15; }
    const mask = 0.18 + 0.82 * this.corridorMask(x, z);
    y += fbm(x / n.scale, z / n.scale, this.seed, 3) * n.amp * mask;
    y += fbm(x / 22, z / 22, this.seed + 7, 2) * (n.detail ?? 0.6) * mask;
    return y;
  }
  // Hauteur du sol (terrain + modules) et module dominant
  groundInfo(x, z) {
    const t = this.terrainH(x, z);
    let best = 0, mod = null;
    const list = this.modGrid.query(x, z);
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (x < m.minX || x > m.maxX || z < m.minZ || z > m.maxZ) continue;
      const [u, v] = moduleLocal(m, x, z);
      const y = m.profile(m, u, v);
      if (y > best) { best = y; mod = m; }
    }
    return { h: t + best, mod, terrain: t };
  }
  groundH(x, z) { return this.groundInfo(x, z).h; }
  normal(x, z, out = {}) {
    const e = 0.08;
    const hx = this.groundH(x + e, z) - this.groundH(x - e, z);
    const hz = this.groundH(x, z + e) - this.groundH(x, z - e);
    let nx = -hx, ny = 2 * e, nz = -hz;
    const l = Math.hypot(nx, ny, nz);
    out.x = nx / l; out.y = ny / l; out.z = nz / l;
    return out;
  }

  // Normale de la surface sur laquelle on glisse : pente "derrière" soi dans le sens du mouvement
  // (évite qu'une lèvre de kicker ou une coping fausse la normale juste avant le décollage)
  normalAlong(x, z, fx, fz, out = {}) {
    const e = 0.15, h0 = this.groundH(x, z);
    const sf = (h0 - this.groundH(x - fx * e, z - fz * e)) / e;
    const lx = -fz, lz = fx;
    const sl = (this.groundH(x + lx * e, z + lz * e) - this.groundH(x - lx * e, z - lz * e)) / (2 * e);
    const gx = fx * sf + lx * sl, gz = fz * sf + lz * sl;
    const l = Math.hypot(gx, 1, gz);
    out.x = -gx / l; out.y = 1 / l; out.z = -gz / l;
    return out;
  }
  builder() {
    const w = this;
    const trackById = (id) => w.tracks.find((t) => t.id === id);
    return {
      world: w,
      rng: mulberry32(w.seed * 31 + 7),
      px: (id, z) => trackById(id).path.x(z),
      module(spec) { const m = prepModule(spec); w.modules.push(m); w.modGrid.insert(m, m.minX, m.minZ, m.maxX, m.maxZ); return m; },
      // points : [[x,z,hauteur au-dessus du sol], ...]
      rail(spec) { w.rails.push({ kind: 'rail', ...spec }); },
      building(spec) { w.buildings.push(spec); },
      lift(spec) { w.lifts.push(spec); },
      tree(x, z, s) { w.trees.push({ x, z, s }); },
      rock(x, z, s) { w.rocks.push({ x, z, s }); },
      decor(spec) { w.decor.push(spec); },
    };
  }

  finalize() {
    // Rails : positions monde
    this.rails.forEach((r, idx) => {
      r.id = idx;
      r.pts = r.points.map(([x, z, h]) => ({ x, z, y: (r.absolute ? h : this.groundH(x, z) + h) }));
      r.segs = [];
      let total = 0;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = r.pts[i], b = r.pts[i + 1];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const len = Math.hypot(dx, dy, dz);
        r.segs.push({ a, b, len, tx: dx / len, ty: dy / len, tz: dz / len, s0: total });
        total += len;
      }
      r.length = total;
      r.radius = r.kind === 'rail' || r.kind === 'handrail' ? 0.045 : r.kind === 'tube' ? 0.35 : 0.02;
      r.halfW = r.kind === 'box' || r.kind === 'ledge' ? (r.width ?? 0.5) / 2 : r.radius;
      r.tol = r.halfW + 0.3;
      const xs = r.pts.map((p) => p.x), zs = r.pts.map((p) => p.z);
      this.railGrid.insert(r, Math.min(...xs) - 2, Math.min(...zs) - 2, Math.max(...xs) + 2, Math.max(...zs) + 2);
    });
    // Obstacles : arbres, rochers, bâtiments, pylônes
    for (const t of this.trees) this.addCollider({ type: 'circle', x: t.x, z: t.z, r: 0.45 * t.s, top: 9 * t.s, kind: 'tree' });
    for (const r of this.rocks) this.addCollider({ type: 'circle', x: r.x, z: r.z, r: 1.1 * r.s, top: 1.4 * r.s, kind: 'rock' });
    for (const b of this.buildings) {
      if (b.noCollide) continue;
      this.addCollider({ type: 'box', x: b.x, z: b.z, hw: b.w / 2, hd: b.d / 2, rot: b.rot || 0, top: b.h || 6, kind: 'building' });
    }
    for (const l of this.lifts) {
      const dx = l.x1 - l.x0, dz = l.z1 - l.z0, len = Math.hypot(dx, dz);
      l.len = len; l.dirx = dx / len; l.dirz = dz / len;
      l.towers = [];
      const nT = Math.max(2, Math.round(len / 90));
      for (let i = 1; i < nT; i++) {
        const t = i / nT, x = l.x0 + dx * t, z = l.z0 + dz * t;
        l.towers.push({ x, z }); this.addCollider({ type: 'circle', x, z, r: 0.6, top: 12, kind: 'tower' });
      }
      l.y0 = this.terrainH(l.x0, l.z0); l.y1 = this.terrainH(l.x1, l.z1);
    }
    for (const t of this.tracks) this.prepTrack(t);
  }
  addCollider(c) {
    const r = c.type === 'circle' ? c.r : Math.hypot(c.hw, c.hd);
    c.y0 = this.terrainH(c.x, c.z) - 1;
    this.colliders.push(c);
    this.colGrid.insert(c, c.x - r, c.z - r, c.x + r, c.z + r);
  }
  prepTrack(t) {
    t.startZ = t.startZ ?? t.path.zStart + 5;
    t.finishZ = t.finishZ ?? t.path.zEnd - 5;
    const n = t.checkpoints ?? 4;
    t.gates = [];
    if (Array.isArray(n)) {
      for (const g of n) t.gates.push({ z: g.z, x: g.x ?? t.path.x(g.z), hw: g.hw ?? t.width / 2 + 6 });
    } else {
      for (let i = 1; i <= n; i++) { const z = t.startZ + ((t.finishZ - t.startZ) * i) / (n + 1); t.gates.push({ z, x: t.path.x(z), hw: t.width / 2 + 10 }); }
    }
    // longueur réelle 3D le long du tracé
    let len = 0, px = t.path.x(t.startZ), pz = t.startZ, py = this.terrainH(px, pz);
    const cum = [0];
    for (let z = t.startZ + 2; z <= t.finishZ + 0.001; z += 2) {
      const x = t.path.x(z), y = this.terrainH(x, z);
      len += Math.hypot(x - px, y - py, z - pz); px = x; py = y; pz = z;
      cum.push(len);
    }
    t.length = Math.round(len);
    t.distAtZ = (z) => cum[clamp(Math.round((z - t.startZ) / 2), 0, cum.length - 1)];
    t.drop = Math.round(this.terrainH(t.path.x(t.startZ), t.startZ) - this.terrainH(t.path.x(t.finishZ), t.finishZ));
  }
  railsNear(x, z) { return this.railGrid.query(x, z); }
  collidersNear(x, z) { return this.colGrid.query(x, z); }
  // Point le plus proche sur un rail
  closestOnRail(r, x, y, z) {
    let best = null;
    for (let i = 0; i < r.segs.length; i++) {
      const s = r.segs[i];
      const wx = x - s.a.x, wy = y - s.a.y, wz = z - s.a.z;
      let t = wx * s.tx + wy * s.ty + wz * s.tz;
      t = clamp(t, 0, s.len);
      const cx = s.a.x + s.tx * t, cy = s.a.y + s.ty * t, cz = s.a.z + s.tz * t;
      const dh = Math.hypot(x - cx, z - cz);
      if (!best || dh < best.dh) best = { seg: i, t, s: s.s0 + t, x: cx, y: cy, z: cz, dh, dy: y - cy };
    }
    return best;
  }
  railPointAt(r, s) {
    s = clamp(s, 0, r.length);
    let i = 0; while (i < r.segs.length - 1 && s > r.segs[i].s0 + r.segs[i].len) i++;
    const g = r.segs[i], t = s - g.s0;
    return { x: g.a.x + g.tx * t, y: g.a.y + g.ty * t, z: g.a.z + g.tz * t, tx: g.tx, ty: g.ty, tz: g.tz, seg: i };
  }
}
