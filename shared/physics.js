// Moteur physique du skieur (pas fixe 120 Hz). Partagé pour pouvoir être testé en Node.
import { LIMITS, GRABS, eventValue, comboMult } from './tricks.js';

const G = 9.81;
export const DT = 1 / 120;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const RAD = Math.PI / 180;

// ---- Quaternions [x,y,z,w] ----
export function qAxis(ax, ay, az, ang) { const s = Math.sin(ang / 2); return [ax * s, ay * s, az * s, Math.cos(ang / 2)]; }
export function qMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export function qRot(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
export function qFromBasis(X, Y, Z) { // colonnes de la matrice de rotation
  const m00 = X[0], m10 = X[1], m20 = X[2], m01 = Y[0], m11 = Y[1], m21 = Y[2], m02 = Z[0], m12 = Z[1], m22 = Z[2];
  const tr = m00 + m11 + m22;
  let x, y, z, w;
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); w = 0.25 / s; x = (m21 - m12) * s; y = (m02 - m20) * s; z = (m10 - m01) * s; }
  else if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s; }
  else if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s; }
  else { const s = 2 * Math.sqrt(1 + m22 - m00 - m11); w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s; }
  return [x, y, z, w];
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export const DEFAULT_STATS = { speed: 1, turn: 1, pop: 1, spin: 1, stability: 1 };

export class Skier {
  constructor(world, stats = DEFAULT_STATS) {
    this.world = world;
    this.stats = { ...DEFAULT_STATS, ...stats };
    this.listeners = [];
    this.time = 0;
    this.reset(0, 0, 0);
  }
  on(fn) { this.listeners.push(fn); }
  emit(type, d = {}) { for (const f of this.listeners) f(type, d); }

  reset(x, z, heading = 0, keepStats = false) {
    const keep = keepStats ? { d: this.distance, m: this.maxSpeed } : null;
    const y = this.world.groundH(x, z);
    this.pos = { x, y, z };
    this.prev = { x, y, z };
    this.vel = { x: 0, y: 0, z: 0 };
    this.heading = heading;
    this.state = 'ground';
    this.charge = 0; this.crouch = 0; this.lean = 0; this.skid = 0; this.tuck = 0;
    this.air = null; this.grind = null; this.crashT = 0; this.lift = null;
    this.groundT = 10; this.sw = false;
    this.safe = []; this.safeT = 0;
    this.q = [0, 0, 0, 1];
    this.normal = { x: 0, y: 1, z: 0 };
    this.grab = null; this.wasJump = false;
    this.distance = 0; this.maxSpeed = 0;
    this.lastLanding = null;
    if (keep) { this.distance = keep.d; this.maxSpeed = keep.m; }
    this.computeGroundQuat();
  }
  speed() { return Math.hypot(this.vel.x, this.vel.y, this.vel.z); }

  step(inp) {
    this.time += DT;
    this.prev.x = this.pos.x; this.prev.y = this.pos.y; this.prev.z = this.pos.z;
    switch (this.state) {
      case 'ground': this.stepGround(inp); break;
      case 'air': this.stepAir(inp); break;
      case 'grind': this.stepGrind(inp); break;
      case 'crash': this.stepCrash(); break;
      case 'lift': this.stepLift(inp); break;
    }
    if (this.state !== 'lift') {
      const d = Math.hypot(this.pos.x - this.prev.x, this.pos.z - this.prev.z);
      if (d < 2) this.distance += d;
    }
    this.maxSpeed = Math.max(this.maxSpeed, this.speed());
    this.bounds();
    this.wasJump = inp.jump;
  }

  // ---------------- AU SOL ----------------
  stepGround(inp) {
    const w = this.world, st = this.stats;
    const hs0 = Math.hypot(this.vel.x, this.vel.z);
    const n = hs0 > 0.8 ? w.normalAlong(this.pos.x, this.pos.z, this.vel.x / hs0, this.vel.z / hs0, this.normal) : w.normal(this.pos.x, this.pos.z, this.normal);
    const N = [n.x, n.y, n.z];
    let v = [this.vel.x, this.vel.y, this.vel.z];
    const vn = dot(v, N); v = [v[0] - N[0] * vn, v[1] - N[1] * vn, v[2] - N[2] * vn];
    const f = [Math.sin(this.heading), 0, Math.cos(this.heading)];
    let t = norm([f[0] - N[0] * dot(f, N), f[1] - N[1] * dot(f, N), f[2] - N[2] * dot(f, N)]);
    const l = norm(cross(N, t));
    // gravité tangentielle
    const gN = -G * N[1];
    const gt = [0 - N[0] * gN, -G - N[1] * gN, 0 - N[2] * gN];
    v = [v[0] + gt[0] * DT, v[1] + gt[1] * DT, v[2] + gt[2] * DT];
    let vt = dot(v, t), vl = dot(v, l);
    const sp = Math.hypot(vt, vl);
    const drift = inp.drift && sp > 3, brake = inp.down;
    // accroche des carres
    const grip = drift ? 2.0 : brake ? 3.5 : 9 * Math.sqrt(st.turn);
    const nvl = vl * Math.exp(-grip * DT);
    const lost = Math.abs(vl) - Math.abs(nvl);
    if (!drift && !brake) vt += Math.sign(vt || 1) * lost * 0.55;
    vl = nvl;
    // frottements neige + freinage + dérapage
    let dec = 0.045 * G * Math.max(0.2, N[1]) + (brake ? 6.0 : 0) + (drift ? 2.2 : 0);
    vt -= Math.sign(vt) * Math.min(Math.abs(vt), dec * DT);
    // traînée aérodynamique (position de recherche de vitesse avec W)
    this.tuck += ((inp.up && sp > 9 ? 1 : 0) - this.tuck) * Math.min(1, DT * 6);
    const kd = (0.0058 - 0.0024 * this.tuck) / st.speed;
    const dragF = 1 - kd * sp * DT;
    vt *= dragF; vl *= dragF;
    // poussée / skating sur le plat
    if (inp.up && Math.abs(vt) < 9) vt += 3.0 * DT * (vt < -0.5 ? -1 : 1);
    v = [t[0] * vt + l[0] * vl, t[1] * vt + l[1] * vl, t[2] * vt + l[2] * vl];
    // sur les murs raides (pipe, quarter, wallride), les skis s'alignent sur la ligne de pente / le mouvement
    if (N[1] < 0.75 && sp > 1.5) {
      const vd = norm(v);
      let fd = [vd[0] - N[0] * vd[1] / N[1], 0, vd[2] - N[2] * vd[1] / N[1]];
      if (Math.hypot(fd[0], fd[2]) > 1e-3) {
        if (fd[0] * f[0] + fd[2] * f[2] < 0) fd = [-fd[0], 0, -fd[2]];
        const want = Math.atan2(fd[0], fd[2]);
        let d = ((want - this.heading) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
        this.heading += d * Math.min(1, DT * 12);
      }
    }
    // direction
    const turnRate = (2.1 - Math.min(1, sp / 30) * 0.9) * st.turn * (drift ? 1.5 : 1) * (sp < 1.5 ? 1.4 : 1);
    this.heading -= inp.steer * turnRate * DT;
    this.sw = vt < -1.5;
    // visuels
    this.lean += ((-inp.steer * Math.min(1, sp / 14) * (drift ? 0.25 : 0.62)) * (this.sw ? -1 : 1) - this.lean) * Math.min(1, DT * 8);
    this.skid += ((drift ? 1 : brake ? 0.55 : 0) * Math.sign(inp.steer || 1) - this.skid) * Math.min(1, DT * 7);
    // saut (pop) : maintenir ESPACE pour charger, relâcher pour sauter
    if (inp.jump) this.charge = Math.min(1, this.charge + DT * 2.2);
    this.crouch += ((inp.jump ? 0.35 + this.charge * 0.5 : this.tuck * 0.7 + (brake ? 0.2 : 0)) - this.crouch) * Math.min(1, DT * 10);
    this.vel.x = v[0]; this.vel.y = v[1]; this.vel.z = v[2];
    this.pos.x += v[0] * DT; this.pos.y += v[1] * DT; this.pos.z += v[2] * DT;
    if (!inp.jump && this.wasJump) {
      const p = (2.6 + 2.6 * this.charge) * st.pop;
      this.vel.x += N[0] * p * 0.6; this.vel.y += p; this.vel.z += N[2] * p * 0.6;
      this.charge = 0;
      this.takeoff(null, -inp.steer);
      return;
    }
    if (this.checkRails(inp)) return;
    this.resolveGround(inp);
    if (this.state === 'ground') {
      this.groundT += DT;
      this.computeGroundQuat();
      this.collide();
      this.safeT += DT;
      if (this.safeT > 0.4 && sp > 1 && !this.groundMod && Math.abs(this.lean) < 0.5) {
        this.safeT = 0; this.safe.push({ x: this.pos.x, z: this.pos.z, h: this.heading });
        if (this.safe.length > 8) this.safe.shift();
      }
    }
  }
  resolveGround(inp) {
    const w = this.world;
    const gi = w.groundInfo(this.pos.x, this.pos.z);
    this.groundMod = gi.mod;
    const gh = gi.h;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.pos.y < gh) {
      if (gh - this.pos.y > 0.3 + hs * DT * 0.6) return this.wallHit(gh);
      this.pos.y = gh;
      return;
    }
    if (this.pos.y - gh < 0.005) { this.pos.y = gh; return; }
    const n2 = w.normal(this.pos.x, this.pos.z);
    const vySurf = (-n2.x / n2.y) * this.vel.x + (-n2.z / n2.y) * this.vel.z;
    // courbure convexe : la gravité ne suffit plus pour coller au sol
    let curvLaunch = false;
    if (hs > 7) {
      const e = 0.6, dx = this.vel.x / hs, dz = this.vel.z / hs;
      const h0 = gh, hf = w.groundH(this.pos.x + dx * e, this.pos.z + dz * e), hb = w.groundH(this.pos.x - dx * e, this.pos.z - dz * e);
      const h2 = (hf - 2 * h0 + hb) / (e * e);
      const s1 = (hf - hb) / (2 * e);
      const kappa = -h2 / Math.pow(1 + s1 * s1, 1.5);
      const vs2 = hs * hs * (1 + s1 * s1);
      if (kappa > 0 && vs2 * kappa > G * n2.y * 1.05) curvLaunch = true;
    }
    if ((this.vel.y - vySurf > 1.0 && this.pos.y - gh > 0.02) || curvLaunch) {
      this.takeoff(gi.mod, -inp.steer * 0.4);
    } else this.pos.y = gh;
  }
  wallHit(gh) {
    // on rentre dans un mur (flanc de module, bâtiment...) : on recule et on annule la vitesse vers le mur
    const w = this.world;
    const n = w.normal(this.pos.x, this.pos.z);
    let hx = n.x, hz = n.z; const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
    const into = this.vel.x * hx + this.vel.z * hz;
    this.pos.x = this.prev.x; this.pos.z = this.prev.z; this.pos.y = Math.max(this.prev.y, w.groundH(this.pos.x, this.pos.z));
    if (into < 0) {
      if (-into > 7) return this.crash('Choc contre un module');
      this.vel.x -= hx * into * 1.3; this.vel.z -= hz * into * 1.3;
    }
    void gh;
  }
  computeGroundQuat() {
    const n = this.normal;
    const up = [n.x * 0.9, n.y * 0.9 + 0.1, n.z * 0.9];
    const U = norm(up);
    const f = [Math.sin(this.heading), 0, Math.cos(this.heading)];
    const F = norm([f[0] - U[0] * dot(f, U), f[1] - U[1] * dot(f, U), f[2] - U[2] * dot(f, U)]);
    const X = cross(U, F);
    let q = qFromBasis(X, U, F);
    q = qMul(q, qAxis(0, 0, 1, this.lean * 0.9));
    this.q = q;
  }

  // ---------------- DÉCOLLAGE / AIR ----------------
  takeoff(mod, preSpin = 0) {
    const sp = this.speed();
    this.state = 'air';
    const st = this.stats;
    // aide halfpipe / quarter : on retombe dans la transition
    if (mod && mod.pipeLike && this.normal.y < 0.6) {
      if (mod.type === 'halfpipe') {
        const [, lv] = localUV(mod, this.pos.x, this.pos.z);
        const vv = this.vel.x * mod.rx + this.vel.z * mod.rz;
        if (Math.sign(vv) === Math.sign(lv)) { const d = -vv - Math.sign(lv) * 0.6; this.vel.x += mod.rx * d; this.vel.z += mod.rz * d; }
      } else if (mod.type === 'quarter') {
        const vu = this.vel.x * mod.fx + this.vel.z * mod.fz;
        if (vu > 0) { const d = -vu - 0.5; this.vel.x += mod.fx * d; this.vel.z += mod.fz * d; }
      }
    }
    this.air = {
      t0: this.time, yaw: this.heading, spin: 0, flip: 0, spinVel: preSpin * 260 * st.spin, flipVel: 0,
      cork: false, fdir: 0, grabs: {}, maxH: 0, sw: this.sw, launchSpeed: sp, fromMod: mod ? mod.type : null,
      pipe: !!(mod && mod.pipeLike), fromRail: false, lastRotInput: this.time, maxSpin: 0, maxFlip: 0,
    };
    this.crouch = 0.15;
    this.emit('takeoff', { speed: sp, mod: mod ? mod.type : null });
  }
  stepAir(inp) {
    const a = this.air, st = this.stats;
    const sp = this.speed();
    this.vel.y -= G * DT;
    const kd = 0.0026;
    this.vel.x *= 1 - kd * sp * DT; this.vel.y *= 1 - kd * sp * DT; this.vel.z *= 1 - kd * sp * DT;
    this.pos.x += this.vel.x * DT; this.pos.y += this.vel.y * DT; this.pos.z += this.vel.z * DT;
    // rotations
    const spinMax = 700 * st.spin, flipMax = 440 * st.spin;
    const spinT = -inp.steer * spinMax;
    const flipIn = inp.up ? 1 : inp.down ? -1 : 0;
    const flipT = flipIn * flipMax;
    a.spinVel += clamp(spinT - a.spinVel, -3000 * DT, 3000 * DT);
    a.flipVel += clamp(flipT - a.flipVel, -2200 * DT, 2200 * DT);
    if (inp.steer || flipIn) a.lastRotInput = this.time;
    if (flipIn && inp.drift) a.cork = true;
    if (flipIn && !a.fdir) a.fdir = flipIn > 0 ? 'f' : 'b';
    a.spin += a.spinVel * DT; a.flip += a.flipVel * DT;
    // grabs
    this.grab = inp.grab && GRABS[inp.grab] ? inp.grab : null;
    if (this.grab) a.grabs[this.grab] = (a.grabs[this.grab] || 0) + DT;
    this.crouch += ((this.grab ? 0.95 : 0.25) - this.crouch) * Math.min(1, DT * 9);
    // orientation
    this.q = this.airQuat();
    // hauteur
    const gi = this.world.groundInfo(this.pos.x, this.pos.z);
    a.maxH = Math.max(a.maxH, this.pos.y - gi.h);
    if (this.checkRails(inp)) return;
    if (this.pos.y <= gi.h) {
      const pg = this.world.groundH(this.prev.x, this.prev.z);
      const hs = Math.hypot(this.vel.x, this.vel.z);
      if (this.prev.y >= pg - 0.05 && gi.h - this.prev.y > 0.6 + Math.abs(this.vel.y) * DT * 1.5 && hs > 0.5) {
        // impact latéral contre un module
        if (hs > 5) return this.crash('Impact contre un module');
        this.pos.x = this.prev.x; this.pos.z = this.prev.z; this.vel.x *= -0.2; this.vel.z *= -0.2;
        return;
      }
      this.pos.y = gi.h;
      this.groundMod = gi.mod;
      this.land();
    }
    this.collide();
  }
  airQuat() {
    const a = this.air;
    let ax = [1, 0, 0];
    if (a.fdir && Math.round(Math.abs(a.spin) / 180) >= 1) ax = a.cork ? norm([1, 0, 0.9 * Math.sign(a.spin || 1)]) : a.fdir === 'b' ? norm([1, 0, 0.55]) : norm([1, 0, -0.55]);
    let q = qAxis(0, 1, 0, a.yaw * 1);
    q = qMul(q, qAxis(0, 1, 0, a.spin * RAD));
    q = qMul(q, qAxis(ax[0], ax[1], ax[2], a.flip * RAD));
    return q;
  }
  land() {
    const a = this.air;
    const n = this.world.normal(this.pos.x, this.pos.z, this.normal);
    const N = [n.x, n.y, n.z];
    const V = [this.vel.x, this.vel.y, this.vel.z];
    const impact = -dot(V, N);
    const q = this.airQuat();
    const up = qRot(q, [0, 1, 0]), fw = qRot(q, [0, 0, 1]);
    const steep = n.y < 0.72;
    const ref = steep ? [0, 1, 0] : norm([N[0] * 0.5, N[1] * 0.5 + 0.5, N[2] * 0.5]);
    const upErr = Math.acos(clamp(dot(up, ref), -1, 1)) / RAD;
    let lineErr = 0;
    if (steep || a.pipe) {
      const r = ((Math.abs(a.spin) % 180) + 180) % 180; lineErr = Math.min(r, 180 - r);
    } else {
      const vt = norm([V[0] - N[0] * dot(V, N), V[1] - N[1] * dot(V, N), V[2] - N[2] * dot(V, N)]);
      const ft = norm([fw[0] - N[0] * dot(fw, N), fw[1] - N[1] * dot(fw, N), fw[2] - N[2] * dot(fw, N)]);
      const vsp = Math.hypot(V[0], V[2]);
      if (vsp > 2) lineErr = Math.acos(clamp(Math.abs(dot(vt, ft)), 0, 1)) / RAD;
    }
    const stab = this.stats.stability;
    let lvl = 0;
    if (upErr > 20 * stab || lineErr > 14 * stab) lvl = 1;
    if (upErr > 38 * stab || lineErr > 30 * stab) lvl = 2;
    if (upErr > 62 * stab || lineErr > 52 * stab) lvl = 3;
    if (impact > 10) lvl += 1;
    if (impact > 16 * stab) lvl = 3;
    if (this.grab) lvl += 1;
    if (Math.abs(a.spinVel) > 320 || Math.abs(a.flipVel) > 260) lvl += 1;
    const quality = ['perfect', 'good', 'sloppy', 'crash'][Math.min(3, lvl)];
    const airT = this.time - a.t0;
    const spinDeg = Math.abs(a.spin), flips = Math.round(Math.abs(a.flip) / 360);
    const ev = {
      type: 'air', t0: a.t0, air: +airT.toFixed(3), h: +a.maxH.toFixed(2), spin: Math.round(spinDeg / 180) * 180, flips,
      fdir: flips ? a.fdir || (a.flip > 0 ? 'f' : 'b') : 0, cork: !!(a.cork && flips), sw: a.sw,
      grabs: Object.entries(a.grabs).map(([k, d]) => [k, +d.toFixed(2)]), land: quality,
      spinRaw: Math.round(spinDeg), impact: +impact.toFixed(1),
    };
    this.lastLanding = { quality, upErr, lineErr, impact };
    // vitesse conservée le long de la surface
    let v = [V[0] + N[0] * impact, V[1] + N[1] * impact, V[2] + N[2] * impact];
    const loss = quality === 'perfect' ? 0.98 : quality === 'good' ? 0.94 : 0.82;
    v = v.map((c) => c * loss);
    this.vel.x = v[0]; this.vel.y = v[1]; this.vel.z = v[2];
    // nouvelle direction des skis = orientation du corps
    const fh = [fw[0], 0, fw[2]];
    if (Math.hypot(fh[0], fh[2]) > 0.2) this.heading = Math.atan2(fh[0], fh[2]);
    else this.heading = a.yaw + a.spin * RAD;
    const significant = airT > 0.35 || spinDeg >= 150 || flips > 0 || ev.grabs.some((g) => g[1] >= 0.15);
    this.air = null; this.grab = null;
    this.state = 'ground'; this.groundT = 0;
    this.crouch = quality === 'perfect' ? 0.55 : 0.85;
    if (significant) this.emit('trick', ev);
    this.emit('land', { quality, impact, significant, upErr, lineErr });
    if (quality === 'crash') this.crash('Mauvaise réception');
  }

  // ---------------- RAILS ----------------
  checkRails(inp) {
    const w = this.world;
    const list = w.railsNear(this.pos.x, this.pos.z);
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (this.railCooldown && this.railCooldown.id === r.id && this.time < this.railCooldown.until) continue;
      const c = w.closestOnRail(r, this.pos.x, this.pos.y, this.pos.z);
      if (!c) continue;
      const seg = r.segs[c.seg];
      const hs = Math.hypot(this.vel.x, this.vel.z);
      if (c.dh < r.tol && c.dy > -0.28 && c.dy < 0.5 + Math.max(0, -this.vel.y) * DT * 2 && this.vel.y < 2.0) {
        const th = Math.hypot(seg.tx, seg.tz) || 1;
        const align = hs > 0.5 ? (this.vel.x * seg.tx + this.vel.z * seg.tz) / (hs * th) : 0;
        if (Math.abs(align) > 0.5 && hs > 2) { this.startGrind(r, c, align, inp); return true; }
      }
      // collision avec le flanc du rail
      if (c.dh < r.halfW + 0.2 && c.dy < -0.3 && c.dy > -1.8 && this.state === 'ground') {
        const s = this.speed();
        if (s > 5) { this.crash('Choc contre ' + (r.name || 'un rail')); return true; }
        this.pos.x = this.prev.x; this.pos.z = this.prev.z; this.vel.x *= -0.3; this.vel.z *= -0.3;
      }
    }
    return false;
  }
  startGrind(r, c, align, inp) {
    const seg = r.segs[c.seg];
    const sp3 = this.vel.x * seg.tx + this.vel.y * seg.ty + this.vel.z * seg.tz;
    const dirSign = Math.sign(align);
    const railHead = Math.atan2(seg.tx * dirSign, seg.tz * dirSign);
    const yawNow = this.air ? this.air.yaw + this.air.spin * RAD : this.heading;
    let diff = ((yawNow - railHead) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
    const perp = Math.abs(Math.cos(diff)) < 0.6;
    const sw = Math.cos(diff) < -0.3 || (perp && false);
    const spinIn = this.air ? Math.round(Math.abs(this.air.spin) / 90) * 90 : 0;
    const offset = perp ? Math.sign(diff || 1) * Math.PI / 2 : sw ? Math.PI : 0;
    this.grind = {
      rail: r, s: c.s, sp: Math.max(Math.abs(sp3), 3) * dirSign, bal: 0, balV: (Math.random() - 0.5) * 0.4,
      len: 0, t0: this.time, stance: perp ? 'perp' : 'parallel', sw, offset, dir: dirSign,
      spinIn: spinIn >= 180 && spinIn <= 900 ? spinIn : 0, fromAir: !!this.air,
    };
    if (this.air) this.air = null;
    this.state = 'grind';
    this.grab = null;
    this.crouch = 0.4;
    this.vel.y = 0;
    this.emit('grindStart', { kind: r.kind, name: r.name, stance: this.grind.stance });
    void inp;
  }
  stepGrind(inp) {
    const g = this.grind, r = g.rail, w = this.world;
    const p = w.railPointAt(r, g.s);
    const along = p.ty * Math.sign(g.sp) * -G; // gravité le long du rail
    const fric = r.kind === 'box' || r.kind === 'ledge' ? 1.4 : 0.6;
    const sgn = Math.sign(g.sp);
    let sp = Math.abs(g.sp) + (along - fric) * DT;
    sp *= 1 - 0.002 * sp * DT;
    if (sp < 0.4) return this.endGrind(false, 'Trop lent');
    g.sp = sp * sgn;
    g.s += g.sp * DT;
    g.len += sp * DT;
    // équilibre : dérive aléatoire qui s'amplifie, corrigée avec Q / D
    const st = this.stats;
    const t = this.time;
    const drift = (Math.sin(t * 2.3 + r.id) * 0.7 + Math.sin(t * 5.1 + g.t0 * 3) * 0.5) * (0.5 + sp / 14) * (r.kind === 'rail' || r.kind === 'handrail' ? 1.2 : 0.75);
    g.balV += (drift + g.bal * 2.0 - inp.steer * 5.0 * st.stability) * DT;
    g.balV *= 0.985;
    g.bal += g.balV * DT;
    if (Math.abs(g.bal) > 1) return this.endGrind(true, 'Perte d\'équilibre');
    const q = w.railPointAt(r, g.s);
    this.pos.x = q.x; this.pos.y = q.y; this.pos.z = q.z;
    this.vel.x = q.tx * g.sp; this.vel.y = q.ty * g.sp; this.vel.z = q.tz * g.sp;
    const railHead = Math.atan2(q.tx * sgn, q.tz * sgn);
    this.heading = railHead + g.offset;
    this.lean = g.bal * 0.5;
    this.crouch += (0.45 - this.crouch) * DT * 6;
    const U = [0, 1, 0], F = [Math.sin(this.heading), 0, Math.cos(this.heading)];
    this.q = qMul(qFromBasis(cross(U, F), U, F), qAxis(0, 0, 1, this.lean));
    if (g.s <= 0 || g.s >= r.length) return this.endGrind(false, 'Fin du module', 0.9);
    if (!inp.jump && this.wasJump) return this.endGrind(false, 'Pop', 3.4 * st.pop);
  }
  endGrind(bail, reason, pop = 0) {
    const g = this.grind;
    const ev = { type: 'grind', t0: g.t0, dur: +(this.time - g.t0).toFixed(3), len: +g.len.toFixed(2), kind: g.rail.kind, stance: g.stance, sw: g.sw, bail, spinIn: g.spinIn, rail: g.rail.name };
    this.grind = null;
    this.railCooldown = { id: g.rail.id, until: this.time + 0.35 };
    this.heading = Math.atan2(this.vel.x, this.vel.z) + (g.stance === 'perp' ? g.offset : g.sw ? Math.PI : 0);
    if (ev.dur > 0.15) this.emit('trick', ev);
    this.emit('grindEnd', { bail, reason });
    if (bail) {
      this.vel.x += Math.cos(this.heading) * 2 * Math.sign(g.bal); this.vel.y = 1;
      this.state = 'air'; this.air = null;
      return this.crash('Perte d\'équilibre sur le rail');
    }
    this.vel.y += pop;
    this.pos.y += 0.05;
    this.takeoff(null, 0);
    this.air.yaw = this.heading;
    this.air.sw = g.sw;
    this.air.fromRail = true;
  }

  // ---------------- CHUTE ----------------
  crash(reason) {
    if (this.state === 'crash') return;
    this.state = 'crash';
    this.crashT = 0; this.grind = null; this.air = null; this.grab = null;
    this.tumble = { ax: Math.random() - 0.5, az: Math.random() - 0.5, rate: 6 + this.speed() * 0.4, ang: 0 };
    this.emit('crash', { reason });
  }
  stepCrash() {
    this.crashT += DT;
    const w = this.world;
    this.vel.y -= G * DT;
    const f = Math.exp(-2.2 * DT);
    this.vel.x *= f; this.vel.z *= f;
    this.pos.x += this.vel.x * DT; this.pos.y += this.vel.y * DT; this.pos.z += this.vel.z * DT;
    const gh = w.groundH(this.pos.x, this.pos.z);
    if (this.pos.y < gh) { this.pos.y = gh; this.vel.y = Math.abs(this.vel.y) * 0.25; }
    this.tumble.rate *= Math.exp(-1.6 * DT);
    this.tumble.ang += this.tumble.rate * DT;
    const ax = norm([this.tumble.ax, 0.2, this.tumble.az]);
    this.q = qMul(qAxis(0, 1, 0, this.heading), qAxis(ax[0], ax[1], ax[2], this.tumble.ang));
    if (this.crashT > 2.3) this.respawn();
  }
  respawn() {
    const s = this.safe.length > 2 ? this.safe[this.safe.length - 3] : this.safe[0];
    if (s) { this.reset(s.x, s.z, s.h, true); this.safe = [s]; }
    else this.reset(this.pos.x, this.pos.z, this.heading, true);
    this.emit('respawn', {});
  }

  // ---------------- REMONTÉE ----------------
  startLift(l) {
    this.state = 'lift'; this.lift = { l, d: 0 }; this.air = null; this.grind = null;
    this.vel = { x: 0, y: 0, z: 0 };
  }
  stepLift() {
    const L = this.lift, l = L.l;
    L.d += 6 * DT;
    const t = Math.min(1, L.d / l.len);
    const x = l.x0 + (l.x1 - l.x0) * t, z = l.z0 + (l.z1 - l.z0) * t;
    const gy = l.y0 + (l.y1 - l.y0) * t;
    const sag = Math.sin(t * Math.PI) * 4 + 6.5;
    this.pos.x = x + 1.6; this.pos.z = z; this.pos.y = Math.max(gy + sag, this.world.terrainH(x, z) + 3) - 1.1;
    this.heading = Math.atan2(l.dirx, l.dirz);
    const U = [0, 1, 0], F = [l.dirx, 0, l.dirz];
    this.q = qFromBasis(cross(U, F), U, F);
    this.crouch = 1; this.lean = 0;
    if (t >= 1) {
      const ex = l.x1 + 1.6 - l.dirx * 8 + 7, ez = l.z1 - l.dirz * 8;
      this.reset(ex, ez, 0, true);
      this.emit('liftEnd', {});
    }
  }

  // ---------------- OBSTACLES ----------------
  collide() {
    const list = this.world.collidersNear(this.pos.x, this.pos.z);
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (this.pos.y > c.y0 + 1 + c.top) continue;
      let nx, nz, pen;
      if (c.type === 'circle') {
        const dx = this.pos.x - c.x, dz = this.pos.z - c.z, d = Math.hypot(dx, dz), R = c.r + 0.35;
        if (d >= R) continue;
        nx = dx / (d || 1); nz = dz / (d || 1); pen = R - d;
      } else {
        const cs = Math.cos(c.rot), sn = Math.sin(c.rot);
        const dx = this.pos.x - c.x, dz = this.pos.z - c.z;
        const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        const ox = c.hw + 0.35 - Math.abs(lx), oz = c.hd + 0.35 - Math.abs(lz);
        if (ox <= 0 || oz <= 0) continue;
        let ln = [0, 0];
        if (ox < oz) { ln = [Math.sign(lx), 0]; pen = ox; } else { ln = [0, Math.sign(lz)]; pen = oz; }
        nx = ln[0] * cs + ln[1] * sn; nz = -ln[0] * sn + ln[1] * cs;
      }
      const into = this.vel.x * nx + this.vel.z * nz;
      this.pos.x += nx * pen; this.pos.z += nz * pen;
      if (into < 0) {
        if (-into > 6 && this.state !== 'crash') return this.crash(c.kind === 'tree' ? 'Collision avec un arbre' : c.kind === 'rock' ? 'Collision avec un rocher' : 'Collision');
        this.vel.x -= nx * into * 1.2; this.vel.z -= nz * into * 1.2;
      }
    }
  }
  bounds() {
    const W = this.world.W / 2 - 4;
    if (this.pos.x > W) { this.pos.x = W; this.vel.x = Math.min(0, this.vel.x); }
    if (this.pos.x < -W) { this.pos.x = -W; this.vel.x = Math.max(0, this.vel.x); }
    if (this.pos.z < -80) { this.pos.z = -80; this.vel.z = Math.max(0, this.vel.z); }
    if (this.pos.z > this.world.L + 180) { this.pos.z = this.world.L + 180; this.vel.z = Math.min(0, this.vel.z); }
    if (this.pos.y < this.world.terrainH(this.pos.x, this.pos.z) - 2 && this.state !== 'lift') this.pos.y = this.world.groundH(this.pos.x, this.pos.z);
  }

  // État compact pour le réseau
  netState() {
    const a = this.air, g = this.grind;
    return {
      p: [+this.pos.x.toFixed(2), +this.pos.y.toFixed(2), +this.pos.z.toFixed(2)],
      q: this.q.map((v) => +v.toFixed(3)),
      v: +this.speed().toFixed(1),
      s: this.state[0], c: +this.crouch.toFixed(2), sk: +this.skid.toFixed(2),
      g: this.grab || 0, gs: g ? g.stance[0] : 0, b: g ? +g.bal.toFixed(2) : 0, tk: +this.tuck.toFixed(2),
      f: a ? Math.round(a.flip) : 0,
    };
  }
}
function localUV(m, x, z) { const dx = x - m.x, dz = z - m.z; return [dx * m.fx + dz * m.fz, dx * m.rx + dz * m.rz]; }

// ---------------- Session de descente : combos, journal d'événements ----------------
export class RunSession {
  constructor(track, world) {
    this.track = track; this.world = world;
    this.t = 0; this.events = []; this.chain = 0; this.chainEvents = [];
    this.cps = []; this.nextGate = 0; this.started = false; this.finished = false; this.startT = null;
    this.missed = 0; this.groundAccum = 0; this.listeners = [];
    this.repeats = new Map();
    this.bankScore = 0; this.lastChainScore = 0;
  }
  on(fn) { this.listeners.push(fn); }
  emit(t, d) { for (const f of this.listeners) f(t, d); }
  // appelée à chaque pas physique
  tick(sk) {
    this.t += DT;
    if (sk.state === 'ground') {
      this.groundAccum += DT;
      if (this.chainEvents.length && this.groundAccum > LIMITS.COMBO_WINDOW) this.closeChain(false);
    } else if (sk.state !== 'crash') this.groundAccum = 0;
  }
  addTrick(ev, sessionTimeOffset) {
    const dur = ev.type === 'air' ? ev.air : ev.dur;
    const e = { ...ev, t: +(this.t - dur).toFixed(3), c: this.chain };
    delete e.t0; delete e.spinRaw; delete e.impact; delete e.rail;
    if (e.type === 'air') e.dur = undefined;
    this.events.push(e);
    this.chainEvents.push(e);
    const { name, base } = eventValue(e);
    const r = this.repeats.get(name) || 0; this.repeats.set(name, r + 1);
    const v = Math.round(base * Math.pow(0.8, r));
    e._v = v;
    this.emit('trick', { name, value: v, land: e.land, chain: this.chainValue(), n: this.chainEvents.length });
    if (e.land === 'crash' || e.bail) this.closeChain(true);
    void sessionTimeOffset;
  }
  chainValue() {
    const s = this.chainEvents.reduce((a, e) => a + e._v, 0);
    return { sum: s, mult: comboMult(this.chainEvents.length), total: Math.round(s * comboMult(this.chainEvents.length)) };
  }
  crash() { if (this.chainEvents.length) this.closeChain(true); }
  closeChain(dead) {
    const cv = this.chainValue();
    if (!dead) this.bankScore += cv.total;
    this.emit('chainEnd', { dead, total: cv.total, n: this.chainEvents.length });
    this.chainEvents = []; this.chain++;
  }
  liveScore() { return this.bankScore + (this.chainEvents.length ? this.chainValue().total : 0); }
  // passage des portes
  checkGates(prev, pos) {
    const tr = this.track;
    if (!tr || this.finished) return;
    const crossed = (z) => prev.z < z && pos.z >= z;
    if (!this.started && crossed(tr.startZ)) {
      this.started = true; this.startT = this.t; this.emit('start', {});
    }
    if (!this.started) return;
    while (this.nextGate < tr.gates.length && pos.z >= tr.gates[this.nextGate].z) {
      const g = tr.gates[this.nextGate];
      if (crossed(g.z) || prev.z < g.z) {
        const ok = Math.abs(pos.x - g.x) <= g.hw;
        if (ok) { this.cps.push({ i: this.nextGate, t: +(this.t - this.startT).toFixed(3) }); this.emit('gate', { i: this.nextGate, t: this.t - this.startT, ok }); }
        else { this.missed++; this.emit('gate', { i: this.nextGate, ok: false }); }
      }
      this.nextGate++;
    }
    if (crossed(tr.finishZ)) {
      if (this.chainEvents.length) this.closeChain(false);
      this.finished = true; this.finishT = this.t - this.startT;
      this.emit('finish', { time: this.finishT, missed: this.missed });
    }
  }
  log(sk) {
    return {
      events: this.events.map(({ _v, ...e }) => e),
      cps: this.cps, finish: this.finished ? +this.finishT.toFixed(3) : null,
      startT: this.startT == null ? null : +this.startT.toFixed(3),
      dur: +this.t.toFixed(3), dist: Math.round(sk.distance), maxSpeed: +sk.maxSpeed.toFixed(1), missed: this.missed,
    };
  }
}
