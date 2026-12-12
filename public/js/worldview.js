// Rendu 3D d'un monde : terrain par tuiles avec LOD et chargement progressif, modules, rails, forêts instanciées,
// bâtiments, remontées mécaniques animées, décor, portes de course, ciel et météo dynamique.
import * as THREE from 'three';
import { Sky } from '/vendor/three/examples/jsm/objects/Sky.js';
import { mergeGeometries } from '/vendor/three/examples/jsm/utils/BufferGeometryUtils.js';
import { moduleLocal, moduleWorld, fbm, mulberry32 } from '/shared/world.js';
import * as TX from './textures.js';

const CHUNK = 64;
const DIFF_COLORS = { green: 0x1fa64a, blue: 0x1f6fe0, red: 0xe0262f, black: 0x111111 };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const nonIdx = (g) => (g.index ? g.toNonIndexed() : g);
function colorize(g, c) { g = nonIdx(g); const col = new THREE.Color(c); const a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = col.r; a[i + 1] = col.g; a[i + 2] = col.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; }

export class WorldView {
  constructor(world, renderer, quality = 'high') {
    this.world = world; this.renderer = renderer; this.quality = quality;
    this.scene = new THREE.Scene();
    this.chunks = new Map();
    this.treeCells = [];
    this.anim = [];
    this.lodDist = quality === 'low' ? 150 : quality === 'medium' ? 220 : 300;
    this.mats = this.makeMaterials();
    this.setupSky();
    this.buildTerrainLOD();
    this.buildBackdrop();
    this.buildModules();
    this.buildRails();
    this.buildTrees();
    this.buildRocks();
    this.buildBuildings();
    this.buildLifts();
    this.buildDecor();
    this.buildGates();
    this.setupWeather();
  }
  makeMaterials() {
    const snow = TX.snowTex(); const sn = TX.snowNormal();
    const m = {
      terrain: new THREE.MeshStandardMaterial({ map: snow, normalMap: sn, normalScale: new THREE.Vector2(0.35, 0.35), vertexColors: true, roughness: 0.82, metalness: 0 }),
      far: new THREE.MeshLambertMaterial({ vertexColors: true }),
      moduleSnow: new THREE.MeshStandardMaterial({ map: snow, normalMap: sn, normalScale: new THREE.Vector2(0.25, 0.25), color: 0xe4eefc, roughness: 0.55 }),
      concrete: new THREE.MeshStandardMaterial({ map: TX.concreteTex(), roughness: 0.9 }),
      metal: new THREE.MeshStandardMaterial({ color: 0xb8bec8, roughness: 0.25, metalness: 0.95 }),
      paint: (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.4 }),
      plastic: (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.35, metalness: 0.05 }),
      wood: new THREE.MeshStandardMaterial({ map: TX.woodTex(), roughness: 0.85 }),
      roof: new THREE.MeshStandardMaterial({ map: TX.roofTex(), roughness: 0.75 }),
      rock: new THREE.MeshStandardMaterial({ map: TX.rockTex(), roughness: 0.95, flatShading: true }),
      tree: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x2a3d55, roughness: 0.1, metalness: 0.6, emissive: 0x332200, emissiveIntensity: 0.4 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.6, metalness: 0.4 }),
    };
    m.wood.map.wrapS = m.wood.map.wrapT = THREE.RepeatWrapping;
    m.concrete.map.wrapS = m.concrete.map.wrapT = THREE.RepeatWrapping;
    return m;
  }

  // ---------------- Ciel & lumières ----------------
  setupSky() {
    const s = this.scene, th = this.world.def.theme || {};
    this.sky = new Sky(); this.sky.scale.setScalar(20000); s.add(this.sky);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 4; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.8;
    this.sunDir = new THREE.Vector3();
    this.sunElev = th.sunElev || 32;
    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
    this.sun.castShadow = this.quality !== 'low';
    const sz = this.quality === 'high' ? 4096 : 2048;
    this.sun.shadow.mapSize.set(sz, sz);
    const sc = this.sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 400;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04;
    s.add(this.sun); s.add(this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbcd6ff, 0x6f7f96, 0.75); s.add(this.hemi);
    s.fog = new THREE.FogExp2(th.fogColor || 0xd0dce8, 0.0012);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envT = 0;
    this.updateSun(this.sunElev, 140);
  }
  updateSun(elev, azim) {
    const phi = THREE.MathUtils.degToRad(90 - elev), theta = THREE.MathUtils.degToRad(azim);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
  }
  refreshEnv() {
    if (this.envRT) this.envRT.dispose();
    const tmp = new THREE.Scene(); const sky2 = this.sky.clone(); tmp.add(sky2);
    this.envRT = this.pmrem.fromScene(tmp, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.55;
  }

  // ---------------- Terrain ----------------
  terrainColor(x, z, h, ny, out) {
    const w = this.world;
    const mask = w.corridorMask(x, z);
    const rocky = THREE.MathUtils.smoothstep(1 - ny, 0.38, 0.55);
    // piste damée légèrement bleutée, hors-piste blanc pur, roche sur les pentes raides
    const n = fbm(x / 9, z / 9, 5, 2) * 0.03;
    let r = 0.95 + n, g = 0.97 + n, b = 1.0;
    if (mask < 0.5) { r = 0.9 + n; g = 0.935 + n; b = 0.985; }
    r = r * (1 - rocky) + 0.42 * rocky; g = g * (1 - rocky) + 0.42 * rocky; b = b * (1 - rocky) + 0.45 * rocky;
    out.setRGB(r, g, b, THREE.SRGBColorSpace);
    void h;
  }
  chunkGeometry(cx, cz, step) {
    const w = this.world, n = Math.round(CHUNK / step) + 1;
    const pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2);
    const c = new THREE.Color();
    const e = 0.75;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = cx * CHUNK + i * step, z = cz * CHUNK + j * step;
      const h = w.terrainH(x, z);
      const hx = w.terrainH(x + e, z) - w.terrainH(x - e, z), hz = w.terrainH(x, z + e) - w.terrainH(x, z - e);
      const k = (j * n + i);
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      let nx = -hx, ny = 2 * e, nz = -hz; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      nor[k * 3] = nx; nor[k * 3 + 1] = ny; nor[k * 3 + 2] = nz;
      this.terrainColor(x, z, h, ny, c);
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      uv[k * 2] = x / 7; uv[k * 2 + 1] = z / 7;
    }
    const idx = [];
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + 1, cc = a + n, d = cc + 1; idx.push(a, cc, b, b, cc, d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }
  buildTerrainLOD() {
    const w = this.world;
    this.cx0 = Math.floor((-w.W / 2 - 260) / CHUNK); this.cx1 = Math.ceil((w.W / 2 + 260) / CHUNK);
    this.cz0 = Math.floor(-320 / CHUNK); this.cz1 = Math.ceil((w.L + 320) / CHUNK);
    for (let cz = this.cz0; cz < this.cz1; cz++) for (let cx = this.cx0; cx < this.cx1; cx++) {
      const far = new THREE.Mesh(this.chunkGeometry(cx, cz, 16), this.mats.terrain);
      far.receiveShadow = false;
      this.scene.add(far);
      this.chunks.set(cx + ',' + cz, { cx, cz, far, near: null, mid: null, center: V(cx * CHUNK + CHUNK / 2, 0, cz * CHUNK + CHUNK / 2) });
    }
    this.buildQueue = [];
  }
  // chargement progressif des tuiles détaillées autour de la caméra
  updateChunks(cam, budgetMs = 4) {
    const t0 = performance.now();
    const list = [];
    for (const ch of this.chunks.values()) {
      const d = Math.hypot(ch.center.x - cam.x, ch.center.z - cam.z);
      const want = d < this.lodDist * 0.55 ? 2 : d < this.lodDist * 1.4 ? 1 : 0;
      ch.want = want; ch.d = d;
      if ((want === 2 && !ch.near) || (want >= 1 && !ch.mid)) list.push(ch);
      if (want < 2 && ch.near && d > this.lodDist * 0.7) { this.scene.remove(ch.near); ch.near.geometry.dispose(); ch.near = null; }
      if (want < 1 && ch.mid && d > this.lodDist * 1.6) { this.scene.remove(ch.mid); ch.mid.geometry.dispose(); ch.mid = null; }
      const lvl = ch.near && want === 2 ? 2 : ch.mid && want >= 1 ? 1 : 0;
      ch.far.visible = lvl === 0;
      if (ch.mid) ch.mid.visible = lvl === 1;
      if (ch.near) ch.near.visible = lvl === 2;
    }
    list.sort((a, b) => a.d - b.d);
    for (const ch of list) {
      if (performance.now() - t0 > budgetMs) break;
      if (ch.want >= 1 && !ch.mid) { ch.mid = new THREE.Mesh(this.chunkGeometry(ch.cx, ch.cz, 4), this.mats.terrain); ch.mid.receiveShadow = true; this.scene.add(ch.mid); }
      else if (ch.want === 2 && !ch.near) { ch.near = new THREE.Mesh(this.chunkGeometry(ch.cx, ch.cz, 1.6), this.mats.terrain); ch.near.receiveShadow = true; this.scene.add(ch.near); }
    }
  }
  preloadAround(x, z) { const t = performance.now(); while (performance.now() - t < 1500) { const before = this.countLoaded(); this.updateChunks({ x, z }, 50); if (this.countLoaded() === before) break; } }
  countLoaded() { let n = 0; for (const c of this.chunks.values()) n += (c.near ? 1 : 0) + (c.mid ? 1 : 0); return n; }

  // Montagnes lointaines (décor)
  buildBackdrop() {
    const w = this.world, rng = mulberry32(w.seed + 5);
    const geos = [];
    const cx = 0, cz = w.L / 2, baseY = w.terrainH(0, w.L / 2) ;
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + rng() * 0.2;
      const R = Math.max(w.W, w.L) * 0.8 + 900 + rng() * 900;
      const h = 500 + rng() * 900, r = 500 + rng() * 600;
      const g = new THREE.ConeGeometry(r, h, 9, 6);
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) { const yy = p.getY(k); p.setX(k, p.getX(k) * (1 + (rng() - 0.5) * 0.35)); p.setZ(k, p.getZ(k) * (1 + (rng() - 0.5) * 0.35)); p.setY(k, yy + (rng() - 0.5) * 40); }
      g.computeVertexNormals();
      const cg = nonIdx(g); const col = new Float32Array(cg.attributes.position.count * 3);
      for (let k = 0; k < cg.attributes.position.count; k++) { const yy = cg.attributes.position.getY(k) / h + 0.5; const sn = yy > 0.35 ? 1 : 0.55; col[k * 3] = 0.85 * sn + 0.1; col[k * 3 + 1] = 0.88 * sn + 0.1; col[k * 3 + 2] = 0.95 * sn + 0.08; }
      cg.setAttribute('color', new THREE.BufferAttribute(col, 3)); cg.deleteAttribute('uv');
      cg.translate(cx + Math.cos(a) * R, baseY + h / 2 - 150 + (Math.sin(a) < 0 ? 400 : -100), cz + Math.sin(a) * R * 1.2);
      geos.push(cg);
    }
    const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshLambertMaterial({ vertexColors: true, fog: true }));
    this.scene.add(m);
  }

  // ---------------- Modules ----------------
  buildModules() {
    const w = this.world;
    for (const m of w.modules) {
      const urban = !!m.urban;
      const step = m.type === 'halfpipe' ? 0.35 : 0.22;
      const us = [];
      for (let u = -0.6; u <= m.L + 0.6; u += step) us.push(u);
      const vs = [];
      const hw = m.HW;
      for (let v = -hw - 0.35; v <= hw + 0.35; v += m.type === 'halfpipe' ? 0.25 : Math.min(0.5, hw / 8)) vs.push(v);
      // échantillons denses sur les bords latéraux
      for (const e of [-1, 1]) for (const d of [0, 0.05, 0.12, 0.2, 0.28, 0.32]) vs.push(e * (m.w / 2 + d));
      vs.sort((a, b) => a - b);
      const nu = us.length, nv = vs.length;
      const pos = new Float32Array(nu * nv * 3), uv = new Float32Array(nu * nv * 2);
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const [x, z] = moduleWorld(m, us[i], vs[j]);
        const t = w.terrainH(x, z);
        const [lu, lv] = moduleLocal(m, x, z);
        let y = m.profile(m, lu, lv);
        if (!(y > 0)) y = 0;
        const k = i * nv + j;
        pos[k * 3] = x; pos[k * 3 + 1] = t + y - (y === 0 ? 0.03 : 0); pos[k * 3 + 2] = z;
        uv[k * 2] = vs[j] / 3; uv[k * 2 + 1] = us[i] / 3;
      }
      const idx = [];
      for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv - 1; j++) { const a = i * nv + j, b = a + 1, c = a + nv, d = c + 1; idx.push(a, b, c, b, d, c); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, urban ? this.mats.concrete : this.mats.moduleSnow);
      mesh.receiveShadow = true; mesh.castShadow = this.quality === 'high';
      this.scene.add(mesh);
      // marquages et détails
      const lineMat = this.mats.plastic(urban ? 0xffcc00 : 0x2a7bff);
      if (m.type === 'kicker' && !m.natural) {
        this.addStrip(m, m.rampLen - 0.05, lineMat);
        if (m.deck > 0) this.addStrip(m, m.rampLen + m.deck, this.mats.plastic(0xff3b3b));
        for (const s of [-1, 1]) this.addPole(m, m.rampLen, s * (m.w / 2 + 0.6), urban ? 0xffcc00 : 0xff6a00);
      }
      if (m.type === 'landing') { this.addStrip(m, 1.2 + m.deck, this.mats.plastic(0xff3b3b)); }
      if (m.type === 'halfpipe' || m.type === 'quarter' || m.type === 'spine') this.addCoping(m, lineMat);
      if (m.type === 'platform') this.addStairs(m);
    }
  }
  addStrip(m, u, material) {
    const w = this.world;
    const pts = [];
    for (let v = -m.w / 2; v <= m.w / 2 + 0.01; v += 0.5) { const [x, z] = moduleWorld(m, u, v); pts.push(V(x, w.groundH(x, z) + 0.03, z)); }
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.05, 5);
    this.scene.add(new THREE.Mesh(g, material));
  }
  addPole(m, u, v, color) {
    const [x, z] = moduleWorld(m, u, v);
    const y = this.world.terrainH(x, z);
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), this.mats.plastic(color)); p.position.set(x, y + 0.8, z); this.scene.add(p);
  }
  addCoping(m, material) {
    const w = this.world;
    const lines = [];
    if (m.type === 'halfpipe') { const v0 = m.flat / 2 + m.R * 0.985; for (const s of [-1, 1]) { const pts = []; for (let u = 6; u <= m.len - 6; u += 2) { const [x, z] = moduleWorld(m, u, s * (v0 + 0.05)); pts.push(V(x, w.groundH(x, z) + 0.04, z)); } lines.push(pts); } }
    else { const u0 = m.R * 0.985 + 0.05; const pts = []; for (let v = -m.w / 2; v <= m.w / 2; v += 0.5) { const [x, z] = moduleWorld(m, u0, v); pts.push(V(x, w.groundH(x, z) + 0.04, z)); } lines.push(pts); }
    for (const pts of lines) if (pts.length > 1) this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.06, 6), m.type === 'halfpipe' ? this.mats.metal : material));
  }
  addStairs(m) {
    const w = this.world;
    const u0 = m.entry + m.deck, n = m.steps, dl = m.stairs / n;
    const geos = [];
    for (let i = 0; i < n; i++) {
      const u = u0 + i * dl;
      const [x, z] = moduleWorld(m, u + dl / 2, 0);
      const top = w.terrainH(x, z) + m.h * (1 - i / n) - 0.02;
      const bottom = w.terrainH(x, z) - 0.2;
      const g = new THREE.BoxGeometry(m.w, top - bottom, dl + 0.02);
      g.rotateY(m.rot); g.translate(x, (top + bottom) / 2, z);
      geos.push(g);
    }
    const mesh = new THREE.Mesh(mergeGeometries(geos), this.mats.concrete); mesh.receiveShadow = true; mesh.castShadow = true;
    this.scene.add(mesh);
  }

  // ---------------- Rails, boxes, tubes ----------------
  buildRails() {
    const w = this.world;
    const railCols = [0xe63946, 0xf4a261, 0x2a9d8f, 0x8338ec, 0xffbe0b, 0x3a86ff];
    for (const r of w.rails) {
      const pts = r.pts.map((p) => V(p.x, p.y, p.z));
      const path = new THREE.CurvePath();
      for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
      const color = railCols[r.id % railCols.length];
      if (r.kind === 'rail' || r.kind === 'handrail' || r.kind === 'tube') {
        const rad = r.kind === 'tube' ? 0.35 : 0.045;
        const lowered = pts.map((p) => p.clone().add(V(0, -rad, 0)));
        const lp = new THREE.CurvePath(); for (let i = 0; i < lowered.length - 1; i++) lp.add(new THREE.LineCurve3(lowered[i], lowered[i + 1]));
        const g = new THREE.TubeGeometry(lp, Math.max(8, Math.round(r.length * 3)), rad, r.kind === 'tube' ? 18 : 10, false);
        const mm = r.kind === 'tube' ? this.mats.paint(0x3c6e71) : r.kind === 'handrail' ? this.mats.metal : this.mats.paint(color);
        const mesh = new THREE.Mesh(g, mm); mesh.castShadow = true; this.scene.add(mesh);
        // supports
        const sup = [];
        const nS = Math.max(2, Math.round(r.length / 2.6) + 1);
        for (let k = 0; k < nS; k++) {
          const s = (k / (nS - 1)) * r.length * 0.96 + r.length * 0.02;
          const p = w.railPointAt(r, s);
          const gy = w.groundH(p.x, p.z);
          const h = p.y - rad * 2 - gy;
          if (h < 0.05) continue;
          const c = new THREE.CylinderGeometry(0.035, 0.035, h, 6); c.translate(p.x, gy + h / 2, p.z); sup.push(nonIdx(c));
          const plate = new THREE.BoxGeometry(0.35, 0.03, 0.35); plate.translate(p.x, gy + 0.015, p.z); sup.push(nonIdx(plate));
        }
        if (sup.length) { const sm = new THREE.Mesh(mergeGeometries(sup), this.mats.dark); sm.castShadow = true; this.scene.add(sm); }
      } else {
        // box / ledge : dessus + flancs jusqu'au sol, arêtes métalliques
        const hw = r.halfW;
        const posA = [], idx = [];
        const N = pts.length;
        for (let i = 0; i < N; i++) {
          const a = pts[i];
          const dir = (i < N - 1 ? pts[i + 1].clone().sub(a) : a.clone().sub(pts[i - 1])).setY(0).normalize();
          const side = V(dir.z, 0, -dir.x);
          const gy = Math.min(w.groundH(a.x + side.x * hw, a.z + side.z * hw), w.groundH(a.x - side.x * hw, a.z - side.z * hw)) - 0.15;
          const L = a.clone().addScaledVector(side, hw), R = a.clone().addScaledVector(side, -hw);
          posA.push(L.x, L.y, L.z, R.x, R.y, R.z, L.x, gy, L.z, R.x, gy, R.z);
        }
        for (let i = 0; i < N - 1; i++) {
          const o = i * 4, q = o + 4;
          idx.push(o, q, o + 1, o + 1, q, q + 1); // dessus
          idx.push(o + 2, q + 2, o, o, q + 2, q); // flanc gauche
          idx.push(o + 1, q + 1, o + 3, o + 3, q + 1, q + 3); // flanc droit
        }
        idx.push(0, 1, 2, 1, 3, 2); const e = (N - 1) * 4; idx.push(e, e + 2, e + 1, e + 1, e + 2, e + 3);
        for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; } // orientation des faces vers l'extérieur
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(posA, 3)); g.setIndex(idx); g.computeVertexNormals();
        const mm = r.kind === 'ledge' ? this.mats.concrete : this.mats.plastic(r.width > 2 ? 0x2b6777 : r.width > 0.9 ? 0xf1f1f1 : color);
        const mesh = new THREE.Mesh(nonIdx(g), mm); mesh.geometry.computeVertexNormals(); mesh.castShadow = true; mesh.receiveShadow = true; this.scene.add(mesh);
        for (const s of [1, -1]) {
          const ep = r.pts.map((p, i) => { const a = pts[i]; const dir = (i < N - 1 ? pts[i + 1].clone().sub(a) : a.clone().sub(pts[i - 1])).setY(0).normalize(); return a.clone().add(V(dir.z * hw * s, 0.005, -dir.x * hw * s)); });
          const cp = new THREE.CurvePath(); for (let i = 0; i < ep.length - 1; i++) cp.add(new THREE.LineCurve3(ep[i], ep[i + 1]));
          this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(cp, Math.max(4, ep.length * 2), 0.018, 5), this.mats.metal));
        }
      }
    }
  }

  // ---------------- Forêt ----------------
  treeGeometry(detail) {
    const parts = [];
    const trunk = new THREE.CylinderGeometry(0.16, 0.24, 2.2, detail ? 7 : 4); trunk.translate(0, 1.1, 0);
    parts.push(colorize(trunk, 0x4a3322));
    const layers = detail ? 5 : 2;
    for (let i = 0; i < layers; i++) {
      const t = i / layers;
      const r = (detail ? 2.3 : 2.0) * (1 - t * 0.75), h = detail ? 2.6 : 4.6;
      const y = 1.4 + i * (detail ? 1.35 : 2.4);
      const c = new THREE.ConeGeometry(r, h, detail ? 9 : 6, 1);
      if (detail) { const p = c.attributes.position; for (let k = 0; k < p.count; k++) if (p.getY(k) < 0) { const a = Math.atan2(p.getZ(k), p.getX(k)); const f = 1 + Math.sin(a * 5 + i) * 0.12; p.setX(k, p.getX(k) * f); p.setZ(k, p.getZ(k) * f); p.setY(k, p.getY(k) - Math.abs(Math.sin(a * 5 + i)) * 0.25); } }
      c.translate(0, y + h / 2, 0);
      parts.push(colorize(c, i % 2 ? 0x2c5233 : 0x24452b));
      if (detail) { const sc = new THREE.ConeGeometry(r * 0.72, h * 0.42, 9, 1); sc.translate(0, y + h * 0.72, 0); parts.push(colorize(sc, 0xf2f6fb)); }
    }
    if (!detail) { const sc = new THREE.ConeGeometry(0.9, 1.6, 6); sc.translate(0, 7.4, 0); parts.push(colorize(sc, 0xeef3f9)); }
    return mergeGeometries(parts);
  }
  buildTrees() {
    const trees = this.world.trees;
    if (!trees.length) return;
    const near = this.treeGeometry(true), far = this.treeGeometry(false);
    const cells = new Map(), CELL = 128;
    for (const t of trees) { const k = Math.floor(t.x / CELL) + ',' + Math.floor(t.z / CELL); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    for (const [k, list] of cells) {
      const [ci, cj] = k.split(',').map(Number);
      const mk = (geo) => {
        const im = new THREE.InstancedMesh(geo, this.mats.tree, list.length);
        list.forEach((t, i) => { p.set(t.x, this.world.terrainH(t.x, t.z) - 0.2, t.z); q.setFromAxisAngle(V(0, 1, 0), (t.x * 7.3 + t.z) % 6.28); s.setScalar(t.s); m4.compose(p, q, s); im.setMatrixAt(i, m4); });
        im.computeBoundingSphere(); return im;
      };
      const nm = mk(near); nm.castShadow = this.quality !== 'low'; nm.receiveShadow = false;
      const fm = mk(far);
      nm.visible = false; this.scene.add(nm); this.scene.add(fm);
      this.treeCells.push({ c: V((ci + 0.5) * CELL, 0, (cj + 0.5) * CELL), near: nm, far: fm });
    }
  }
  updateTrees(cam) {
    const nd = this.quality === 'low' ? 140 : this.quality === 'medium' ? 200 : 260;
    for (const tc of this.treeCells) {
      const d = Math.hypot(tc.c.x - cam.x, tc.c.z - cam.z);
      tc.near.visible = d < nd; tc.far.visible = d >= nd && d < 1400;
    }
  }
  buildRocks() {
    const rocks = this.world.rocks; if (!rocks.length) return;
    const g = new THREE.DodecahedronGeometry(1.2, 1);
    const pp = g.attributes.position; const r = mulberry32(3);
    for (let i = 0; i < pp.count; i++) { const f = 0.75 + r() * 0.45; pp.setXYZ(i, pp.getX(i) * f, pp.getY(i) * f * 0.8, pp.getZ(i) * f); }
    g.computeVertexNormals();
    const im = new THREE.InstancedMesh(g, this.mats.rock, rocks.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    rocks.forEach((k, i) => { q.setFromEuler(new THREE.Euler(k.x % 1, k.z % 6, 0)); m4.compose(V(k.x, this.world.terrainH(k.x, k.z) + 0.2 * k.s, k.z), q, V(k.s, k.s, k.s)); im.setMatrixAt(i, m4); });
    im.castShadow = true; im.receiveShadow = true;
    this.scene.add(im);
    // chapeau de neige
    const cap = new THREE.InstancedMesh(new THREE.SphereGeometry(1.05, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.35), this.mats.moduleSnow, rocks.length);
    rocks.forEach((k, i) => { m4.compose(V(k.x, this.world.terrainH(k.x, k.z) + 0.55 * k.s, k.z), new THREE.Quaternion(), V(k.s, k.s * 0.6, k.s)); cap.setMatrixAt(i, m4); });
    this.scene.add(cap);
  }

  // ---------------- Bâtiments ----------------
  buildBuildings() {
    for (const b of this.world.buildings) {
      const grp = this['bld_' + b.type] ? this['bld_' + b.type](b) : this.bld_chalet(b);
      const y = Math.min(...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => this.world.terrainH(b.x + sx * b.w / 2, b.z + sz * b.d / 2)));
      grp.position.set(b.x, y - 0.3, b.z); grp.rotation.y = b.rot || 0;
      grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.scene.add(grp);
    }
  }
  bld_chalet(b) {
    const g = new THREE.Group(), M = this.mats;
    const wallH = b.floors === 2 ? 6 : 3.6;
    const base = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.4, 1.6, b.d + 0.4), M.rock); base.position.y = 0.8; g.add(base);
    const walls = new THREE.Mesh(new THREE.BoxGeometry(b.w, wallH, b.d), M.wood); walls.position.y = 1.6 + wallH / 2; g.add(walls);
    // toit à deux pans + neige
    const rh = b.w * 0.42, slope = Math.atan2(rh, b.w / 2), rl = Math.hypot(rh, b.w / 2) + 0.9;
    for (const s of [-1, 1]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(rl, 0.3, b.d + 1.6), M.wood); r.position.set(s * b.w / 4, 1.6 + wallH + rh / 2, 0); r.rotation.z = -s * slope; g.add(r);
      const sn = new THREE.Mesh(new THREE.BoxGeometry(rl, 0.35, b.d + 1.7), M.roof); sn.position.set(s * b.w / 4 - s * Math.sin(slope) * 0.3, 1.6 + wallH + rh / 2 + Math.cos(slope) * 0.3, 0); sn.rotation.z = -s * slope; g.add(sn);
    }
    const gable = new THREE.Shape(); gable.moveTo(-b.w / 2, 0); gable.lineTo(b.w / 2, 0); gable.lineTo(0, rh); gable.lineTo(-b.w / 2, 0);
    for (const s of [-1, 1]) { const gm = new THREE.Mesh(new THREE.ExtrudeGeometry(gable, { depth: 0.2, bevelEnabled: false }), M.wood); gm.position.set(0, 1.6 + wallH, s * b.d / 2 - (s > 0 ? 0.2 : 0)); g.add(gm); }
    // fenêtres + volets + balcon
    const winG = new THREE.BoxGeometry(1.1, 1.3, 0.1);
    for (let f = 0; f < (b.floors === 2 ? 2 : 1); f++) for (let i = -1; i <= 1; i++) {
      for (const s of [-1, 1]) {
        const wm = new THREE.Mesh(winG, M.glass); wm.position.set(i * b.w / 3.2, 2.6 + f * 2.6, s * (b.d / 2 + 0.03)); g.add(wm);
        for (const sh of [-1, 1]) { const shut = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.35, 0.06), this.mats.plastic(0x7a2e1f)); shut.position.set(i * b.w / 3.2 + sh * 0.85, 2.6 + f * 2.6, s * (b.d / 2 + 0.06)); g.add(shut); }
      }
    }
    if (b.floors === 2) {
      const bal = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.8, 0.15, 1.2), M.wood); bal.position.set(0, 4.3, b.d / 2 + 0.6); g.add(bal);
      for (let i = 0; i <= 10; i++) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.08), M.wood); post.position.set(-b.w * 0.4 + i * b.w * 0.08, 4.8, b.d / 2 + 1.15); g.add(post); }
      const rail = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.8, 0.1, 0.1), M.wood); rail.position.set(0, 5.25, b.d / 2 + 1.15); g.add(rail);
    }
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.1, 0.12), this.mats.plastic(0x5a3a22)); door.position.set(b.w / 2 - 1.5, 2.65, b.d / 2 + 0.04); g.add(door);
    const ch = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.2, 0.8), M.rock); ch.position.set(b.w / 4, 1.6 + wallH + rh * 0.6, -b.d / 4); g.add(ch);
    const light = new THREE.PointLight(0xffb060, 6, 12, 2); light.position.set(0, 2.6, b.d / 2 + 1.5); if (this.quality === 'high') g.add(light);
    return g;
  }
  bld_restaurant(b) {
    const g = this.bld_chalet({ ...b, floors: 2 });
    const M = this.mats;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(b.w + 6, 0.3, 7), M.wood); deck.position.set(0, 1.5, b.d / 2 + 3.5); g.add(deck);
    for (let i = -2; i <= 2; i++) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), M.metal); pole.position.set(i * 3.5, 2.8, b.d / 2 + 4); g.add(pole);
      const um = new THREE.Mesh(new THREE.ConeGeometry(1.5, 0.6, 8), this.mats.plastic(i % 2 ? 0xd62828 : 0xf1f1f1)); um.position.set(i * 3.5, 4.1, b.d / 2 + 4); g.add(um);
      const tb = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.08, 12), M.wood); tb.position.set(i * 3.5, 2.4, b.d / 2 + 4); g.add(tb);
    }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1), new THREE.MeshBasicMaterial({ map: TX.textTex('RESTAURANT', '#5a3a22', '#ffe7a8', 1024, 170) })); sign.position.set(0, 7.9, b.d / 2 + 0.25); g.add(sign);
    return g;
  }
  bld_hut(b) {
    const g = new THREE.Group(), M = this.mats;
    const w = new THREE.Mesh(new THREE.BoxGeometry(b.w, 3, b.d), M.wood); w.position.y = 1.5; g.add(w);
    const r = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1, 0.4, b.d + 1), M.roof); r.position.y = 3.2; g.add(r);
    const win = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1, 0.1), M.glass); win.position.set(0, 1.9, b.d / 2 + 0.03); g.add(win);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 0.7), new THREE.MeshBasicMaterial({ map: TX.textTex('PARK CREW', '#111111', '#b6f500', 1024, 180) })); sign.position.set(0, 3.7, b.d / 2 + 0.55); g.add(sign);
    return g;
  }
  bld_starthouse(b) {
    const g = this.bld_hut(b);
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(6, 1), new THREE.MeshBasicMaterial({ map: TX.textTex('START', '#d7192a', '#ffffff', 1024, 170), side: THREE.DoubleSide })); ban.position.set(0, 4.4, b.d / 2 + 0.6); g.add(ban);
    return g;
  }
  bld_tower(b) {
    const g = new THREE.Group(), M = this.mats;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, b.h, 8), M.metal); l.position.set(sx * b.w / 2, b.h / 2, sz * b.d / 2); g.add(l); }
    for (let y = 2; y < b.h; y += 3) for (const [a, c] of [[0, 1], [1, 0]]) {
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, Math.hypot(b.w, 3), 6), M.metal); br.position.set(a ? 0 : b.w / 2, y, c ? 0 : b.d / 2); br.rotation.set(c ? Math.atan2(b.w, 3) : 0, 0, a ? Math.atan2(b.w, 3) : 0); g.add(br);
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1, 0.3, b.d + 1), M.wood); deck.position.y = b.h; g.add(deck);
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(b.w, 1.2), new THREE.MeshBasicMaterial({ map: TX.textTex('DROP IN', '#111111', '#ff4d00', 1024, 170), side: THREE.DoubleSide })); ban.position.set(0, b.h - 1, b.d / 2 + 0.1); g.add(ban);
    return g;
  }
  bld_stand(b) {
    const g = new THREE.Group(), M = this.mats;
    const crowdG = new THREE.CapsuleGeometry(0.22, 0.6, 3, 8); crowdG.translate(0, 0.55, 0);
    const people = [];
    for (let i = 0; i < 4; i++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(b.w / 4, 0.6 + i * 0.9, b.d), M.concrete); step.position.set((i - 1.5) * b.w / 4 * Math.sign(b.x || 1), (0.6 + i * 0.9) / 2, 0); g.add(step);
      for (let k = -b.d / 2 + 0.8; k < b.d / 2; k += 0.9) people.push([(i - 1.5) * b.w / 4 * Math.sign(b.x || 1), 0.6 + i * 0.9, k]);
    }
    const im = new THREE.InstancedMesh(crowdG, new THREE.MeshStandardMaterial({ roughness: 0.8 }), people.length);
    const cols = [0xe63946, 0x1d3557, 0xf4a261, 0x2a9d8f, 0xffffff, 0x111111, 0xffbe0b];
    const m4 = new THREE.Matrix4();
    people.forEach((p, i) => { m4.makeTranslation(p[0], p[1], p[2] + Math.sin(i) * 0.2); im.setMatrixAt(i, m4); im.setColorAt(i, new THREE.Color(cols[i % cols.length])); });
    g.add(im);
    this.anim.push((t) => { people.forEach((p, i) => { m4.makeTranslation(p[0], p[1] + Math.max(0, Math.sin(t * 6 + i * 1.7)) * 0.15, p[2] + Math.sin(i) * 0.2); im.setMatrixAt(i, m4); }); im.instanceMatrix.needsUpdate = true; });
    return g;
  }
  bld_urban(b) {
    const g = new THREE.Group();
    const tex = TX.windowsTex((Math.abs(b.z * 7 + b.x) | 0) % 5, ['#8a8f99', '#9c8a7a', '#7d8a96', '#a39a8c', '#6f7785'][(Math.abs(b.z) | 0) % 5]).clone();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(b.d / 6, b.h / 12); tex.needsUpdate = true;
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), m); body.position.y = b.h / 2; g.add(body);
    const roofSnow = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.2, 0.3, b.d + 0.2), this.mats.roof); roofSnow.position.y = b.h + 0.15; g.add(roofSnow);
    const shop = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.3, 0.6, b.d * 0.7), this.mats.plastic([0xd62828, 0x1d3557, 0x2a9d8f, 0xf4a261][(Math.abs(b.z) | 0) % 4])); shop.position.set(-Math.sign(b.x) * 0.2, 3.4, 0); g.add(shop);
    return g;
  }

  // ---------------- Remontées mécaniques ----------------
  buildLifts() {
    const w = this.world, M = this.mats;
    this.chairs = [];
    const chairGeo = (() => {
      const parts = [];
      const seat = new THREE.BoxGeometry(2.4, 0.12, 0.6); seat.translate(0, -2.3, 0.1); parts.push(colorize(seat, 0x1d3557));
      const back = new THREE.BoxGeometry(2.4, 0.7, 0.1); back.translate(0, -1.95, -0.2); parts.push(colorize(back, 0x1d3557));
      const hanger = new THREE.CylinderGeometry(0.04, 0.04, 2.1, 6); hanger.translate(0, -1.05, -0.2); parts.push(colorize(hanger, 0x888888));
      const bar = new THREE.BoxGeometry(2.4, 0.05, 0.05); bar.translate(0, -1.6, 0.6); parts.push(colorize(bar, 0xaaaaaa));
      const grip = new THREE.BoxGeometry(0.2, 0.25, 0.4); grip.translate(0, 0, -0.2); parts.push(colorize(grip, 0x333333));
      return mergeGeometries(parts);
    })();
    for (const l of w.lifts) {
      const yb = w.terrainH(l.x0, l.z0), yt = w.terrainH(l.x1, l.z1);
      const ang = Math.atan2(l.dirx, l.dirz);
      for (const [x, z, y, top] of [[l.x0, l.z0, yb, false], [l.x1, l.z1, yt, true]]) {
        const st = new THREE.Group();
        const base = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 10), M.concrete); base.position.y = 1.5; st.add(base);
        const roof = new THREE.Mesh(new THREE.BoxGeometry(10, 0.5, 14), this.mats.plastic(0xc1121f)); roof.position.y = 9; st.add(roof);
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 6, 8), M.metal); c.position.set(sx * 4, 6, sz * 5); st.add(c); }
        const wheel = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.15, 8, 32), M.dark); wheel.rotation.x = Math.PI / 2; wheel.position.y = 8.2; st.add(wheel);
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.1), new THREE.MeshBasicMaterial({ map: TX.textTex(top ? 'SOMMET' : (l.name || 'TÉLÉSIÈGE').toUpperCase(), '#c1121f', '#ffffff', 1024, 128), side: THREE.DoubleSide }));
        sign.position.set(0, 9.9, top ? -7 : 7); st.add(sign);
        st.position.set(x + 1.6, y, z); st.rotation.y = ang;
        st.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        this.scene.add(st);
      }
      // pylônes
      for (const t of l.towers) {
        const y = w.terrainH(t.x, t.z), h = this.cableY(l, Math.hypot(t.x - l.x0, t.z - l.z0) / l.len) - y + 0.6;
        const tg = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, h, 10), M.paint(0x8d99ae)); pole.position.y = h / 2; tg.add(pole);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(5, 0.35, 0.35), M.paint(0x8d99ae)); arm.position.y = h; tg.add(arm);
        for (const s of [-1, 1]) { const sh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 3), M.dark); sh.position.set(s * 1.6, h - 0.2, 0); tg.add(sh); }
        tg.position.set(t.x + 1.6, y, t.z); tg.rotation.y = ang;
        tg.traverse((o) => { if (o.isMesh) o.castShadow = true; });
        this.scene.add(tg);
      }
      // câbles (montée/descente)
      for (const s of [-1, 1]) {
        const pts = [];
        for (let i = 0; i <= 60; i++) { const t = i / 60; pts.push(V(l.x0 + (l.x1 - l.x0) * t + 1.6 + s * 1.6 * Math.cos(ang), this.cableY(l, t), l.z0 + (l.z1 - l.z0) * t - s * 1.6 * Math.sin(ang))); }
        this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.03, 4), M.dark));
      }
      const n = Math.max(10, Math.round(l.len / 18) * 2);
      const im = new THREE.InstancedMesh(chairGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), n);
      im.castShadow = true; im.frustumCulled = false;
      this.scene.add(im);
      this.chairs.push({ l, im, n, ang });
    }
  }
  cableY(l, t) { const w = this.world; const x = l.x0 + (l.x1 - l.x0) * t, z = l.z0 + (l.z1 - l.z0) * t; return Math.max(l.y0 + (l.y1 - l.y0) * t + 6.5 + Math.sin(t * Math.PI) * 4, w.terrainH(x, z) + 3) + 1.1; }
  updateLifts(time) {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (const c of this.chairs) {
      const { l, im, n, ang } = c;
      const half = n / 2;
      for (let i = 0; i < n; i++) {
        const up = i < half;
        let t = ((i % half) / half + (time * 6) / l.len) % 1;
        if (!up) t = 1 - t;
        const s = up ? 1 : -1;
        const pos = V(l.x0 + (l.x1 - l.x0) * t + 1.6 + s * 1.6 * Math.cos(ang), this.cableY(l, t), l.z0 + (l.z1 - l.z0) * t - s * 1.6 * Math.sin(ang));
        q.setFromAxisAngle(V(0, 1, 0), ang + (up ? 0 : Math.PI));
        m4.compose(pos, q, V(1, 1, 1)); im.setMatrixAt(i, m4);
      }
      im.instanceMatrix.needsUpdate = true;
    }
  }

  // ---------------- Décor ----------------
  buildDecor() {
    const w = this.world;
    const markers = { green: [], blue: [], red: [], black: [] };
    for (const d of w.decor) {
      const y = w.terrainH(d.x, d.z);
      if (d.type === 'marker') { const g = new THREE.CylinderGeometry(0.05, 0.05, 1.9, 6); g.translate(d.x, y + 0.95, d.z); markers[d.color].push(nonIdx(g)); const tip = new THREE.BoxGeometry(0.16, 0.35, 0.16); tip.translate(d.x, y + 1.75, d.z); markers[d.color].push(nonIdx(tip)); }
      if (d.type === 'flag') {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 6), this.mats.metal); p.position.set(d.x, y + 3, d.z); this.scene.add(p);
        const fg = new THREE.PlaneGeometry(1.2, 2.4, 6, 1); fg.translate(0.6, 0, 0);
        const cloth = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ color: [0xff006e, 0x3a86ff, 0xffbe0b, 0x8338ec][Math.abs(Math.round(d.z)) % 4], side: THREE.DoubleSide, roughness: 0.8 }));
        cloth.position.set(d.x + 0.05, y + 4.6, d.z); this.scene.add(cloth);
        const base = fg.attributes.position.array.slice();
        this.anim.push((t) => { const a = fg.attributes.position; for (let i = 0; i < a.count; i++) { const x = base[i * 3]; a.setZ(i, Math.sin(t * 5 + x * 3 + d.z) * 0.15 * x); } a.needsUpdate = true; cloth.rotation.y = Math.sin(t * 0.3 + d.x) * 0.5; });
      }
      if (d.type === 'banner') this.addArch(d.x, d.z, d.w, d.text, '#111111', '#ffffff');
      if (d.type === 'lamp') {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 6, 8), this.mats.dark); p.position.set(d.x, y + 3, d.z); p.castShadow = true; this.scene.add(p);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 0.1), this.mats.dark); arm.position.set(d.x - Math.sign(d.x) * 0.6, y + 6, d.z); this.scene.add(arm);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe2a0 })); bulb.position.set(d.x - Math.sign(d.x) * 1.2, y + 5.85, d.z); this.scene.add(bulb);
      }
    }
    for (const [c, geos] of Object.entries(markers)) if (geos.length) this.scene.add(new THREE.Mesh(mergeGeometries(geos), this.mats.plastic(DIFF_COLORS[c] === 0x111111 ? 0x222222 : DIFF_COLORS[c])));
  }
  addArch(x, z, width, text, bg, fg, ref = null) {
    const w = this.world;
    const y = w.groundH(x, z);
    const g = new THREE.Group();
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 6.5, 10), this.mats.plastic(0x222222)); p.position.set(s * width / 2, 3.25, 0); g.add(p); }
    const ban = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 1.4, 0.2), [this.mats.plastic(0x222222), this.mats.plastic(0x222222), this.mats.plastic(0x222222), this.mats.plastic(0x222222), new THREE.MeshBasicMaterial({ map: TX.textTex(text, bg, fg) }), new THREE.MeshBasicMaterial({ map: TX.textTex(text, bg, fg) })]);
    ban.position.y = 6.2; g.add(ban);
    g.position.set(x, y, z);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.scene.add(g);
    if (ref) ref.push(g);
    return g;
  }
  // Portes de départ / arrivée / contrôle pour chaque piste
  buildGates() {
    this.gateObjs = new Map();
    for (const t of this.world.tracks) {
      const objs = [];
      const col = { green: '#1fa64a', blue: '#1f6fe0', red: '#e0262f', black: '#111111' }[t.diff];
      this.addArch(t.path.x(t.startZ), t.startZ, Math.min(t.width, 30), 'START · ' + t.name.toUpperCase(), col, '#ffffff', objs);
      this.addArch(t.path.x(t.finishZ), t.finishZ, Math.min(t.width + 6, 36), 'FINISH', '#111111', '#ffd400', objs);
      t.gates.forEach((g, i) => {
        if (g.slalom) {
          const grp = new THREE.Group();
          for (const s of [-1, 1]) {
            const x = g.x + s * g.hw, y = this.world.groundH(x, g.z);
            const p = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.9, 6), this.mats.plastic(g.side > 0 ? 0xe0262f : 0x1f6fe0)); p.position.set(x, y + 0.95, g.z); grp.add(p);
            const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.55), new THREE.MeshStandardMaterial({ color: g.side > 0 ? 0xe0262f : 0x1f6fe0, side: THREE.DoubleSide })); fl.position.set(x - s * 0.4, y + 1.55, g.z); grp.add(fl);
          }
          this.scene.add(grp); objs.push(grp);
        } else {
          const grp = new THREE.Group();
          for (const s of [-1, 1]) {
            const x = g.x + s * Math.min(g.hw, 28), y = this.world.groundH(x, g.z);
            const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.2, 8), this.mats.plastic(0xffd400)); p.position.set(x, y + 1.6, g.z); grp.add(p);
            const fl = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.9), new THREE.MeshBasicMaterial({ map: TX.textTex('CP ' + (i + 1), '#ffd400', '#111111', 256, 160), side: THREE.DoubleSide })); fl.position.set(x - s * 0.8, y + 2.7, g.z); grp.add(fl);
          }
          this.scene.add(grp); objs.push(grp);
        }
      });
      this.gateObjs.set(t.id, objs);
    }
  }
  focusTrack(id) { for (const [tid, objs] of this.gateObjs) for (const o of objs) o.visible = !id || tid === id || true; void id; }

  // ---------------- Météo ----------------
  setupWeather() {
    const n = this.quality === 'low' ? 2500 : 7000;
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { p[i * 3] = (Math.random() - 0.5) * 80; p[i * 3 + 1] = Math.random() * 40; p[i * 3 + 2] = (Math.random() - 0.5) * 80; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
    this.snow = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.22, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0 }));
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);
    this.weather = { cur: { fog: 0.0011, sun: 2.6, turb: 4, snow: 0, hemi: 1.1, elev: this.sunElev }, target: null, name: 'Soleil', timer: 0, fixed: null };
    this.weatherPresets = {
      Soleil: { fog: 0.0009, sun: 3.0, turb: 3, snow: 0, hemi: 0.7, elev: this.sunElev },
      Nuageux: { fog: 0.0018, sun: 1.3, turb: 12, snow: 0, hemi: 1.05, elev: this.sunElev - 6 },
      Neige: { fog: 0.004, sun: 0.7, turb: 18, snow: 1, hemi: 1.15, elev: this.sunElev - 10 },
      Brouillard: { fog: 0.011, sun: 0.5, turb: 20, snow: 0.15, hemi: 1.2, elev: this.sunElev - 8 },
      'Fin de journée': { fog: 0.0013, sun: 2.3, turb: 6, snow: 0, hemi: 0.5, elev: 7 },
    };
    this.setWeather('Soleil', true);
  }
  setWeather(name, instant = false) {
    const p = this.weatherPresets[name]; if (!p) return;
    this.weather.name = name; this.weather.target = { ...p };
    if (instant) { this.weather.cur = { ...p }; this.applyWeather(); this.refreshEnv(); }
  }
  applyWeather() {
    const c = this.weather.cur;
    this.scene.fog.density = c.fog;
    this.sun.intensity = c.sun;
    this.hemi.intensity = c.hemi;
    this.sky.material.uniforms.turbidity.value = c.turb;
    this.sky.material.uniforms.rayleigh.value = 1.4 + c.turb * 0.12;
    this.updateSun(c.elev, 140);
    const col = new THREE.Color(this.world.def.theme?.fogColor || 0xd0dce8);
    if (c.elev < 12) col.lerp(new THREE.Color(0xf0b890), 0.5);
    this.scene.fog.color.copy(col);
    this.snow.material.opacity = c.snow * 0.9;
  }
  update(dt, time, cam, focus) {
    // météo dynamique
    const W = this.weather;
    if (!W.fixed) {
      W.timer -= dt;
      if (W.timer <= 0) { W.timer = 90 + Math.random() * 120; const names = Object.keys(this.weatherPresets); const r = Math.random(); this.setWeather(r < 0.4 ? 'Soleil' : r < 0.6 ? 'Nuageux' : r < 0.8 ? 'Neige' : r < 0.9 ? 'Brouillard' : names[4]); }
    }
    let changed = false;
    for (const k of Object.keys(W.cur)) { const d = W.target[k] - W.cur[k]; if (Math.abs(d) > 1e-5) { W.cur[k] += d * Math.min(1, dt * 0.15); changed = true; } }
    if (changed) { this.applyWeather(); this.envT += dt; if (this.envT > 6) { this.envT = 0; this.refreshEnv(); } }
    // soleil / ombres qui suivent le joueur
    this.sun.position.set(focus.x + this.sunDir.x * 150, focus.y + this.sunDir.y * 150, focus.z + this.sunDir.z * 150);
    this.sun.target.position.copy(focus);
    // neige qui tombe autour de la caméra
    if (W.cur.snow > 0.01) {
      const a = this.snow.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) {
        let y = a.getY(i) - dt * (3 + (i % 5) * 0.5); let x = a.getX(i) + Math.sin(time + i) * dt * 0.6;
        if (y < -10) y += 40;
        a.setY(i, y); a.setX(i, x);
      }
      a.needsUpdate = true;
      this.snow.position.set(cam.x, cam.y - 15, cam.z);
    }
    this.updateChunks(cam);
    this.updateTrees(cam);
    this.updateLifts(time);
    for (const f of this.anim) f(time);
  }
  dispose() {
    this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) m.dispose?.(); } });
    if (this.envRT) this.envRT.dispose();
    this.pmrem.dispose();
  }
}
export { DIFF_COLORS };
