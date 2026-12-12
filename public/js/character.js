// Personnage skieur articulé : squelette à cinématique inverse (jambes/bras), skis fixés aux chaussures,
// vêtements et équipements modélisés en 3D, animations procédurales (ski, tuck, grabs, grind, chute, télésiège).
import * as THREE from 'three';
import { mergeGeometries } from '/vendor/three/examples/jsm/utils/BufferGeometryUtils.js';
import { itemById } from '/shared/items.js';
import { skiTex } from './textures.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const tmpM = new THREE.Matrix4();
const UP = V(0, 1, 0);

// ---------- géométries de base ----------
function limbGeo(len, r0, r1, seg = 14) {
  // segment conique avec extrémités arrondies, orienté le long de -Y depuis l'origine
  const pts = [];
  const n = 6;
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; pts.push(new THREE.Vector2(Math.sin(a) * r0, Math.cos(a) * r0)); }
  for (let i = 0; i <= n; i++) { const a = Math.PI / 2 + (i / n) * Math.PI / 2; pts.push(new THREE.Vector2(Math.sin(a) * r1, -len + Math.cos(a) * r1)); }
  pts.reverse();
  return new THREE.LatheGeometry(pts, seg);
}
function roundedBox(w, h, d, r, segs = 3) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * r, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: segs, curveSegments: 6 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  return g;
}
function mat(color, rough = 0.85, metal = 0, extra = {}) { return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra }); }

// Silhouette du torse (vue de profil tournée)
function torsoGeo(scaleW = 1, scaleD = 1, extraLen = 0) {
  const prof = [[0, -0.05 - extraLen], [0.16, -0.04 - extraLen], [0.165, 0.02], [0.155, 0.12], [0.165, 0.24], [0.19, 0.34], [0.2, 0.4], [0.17, 0.46], [0.09, 0.5], [0, 0.51]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 24);
  g.scale(scaleW, 1, 0.68 * scaleD);
  return g;
}
// Ski avec spatule relevée (rocker) et talon (twin-tip pour le freestyle)
function skiGeo(len, width, twin) {
  const s = new THREE.Shape();
  const hw = width / 2, hl = len / 2;
  s.moveTo(-hw * 0.92, -hl + 0.06);
  s.quadraticCurveTo(-hw * 0.95, -hl + (twin ? 0 : 0.01), 0, -hl);
  s.quadraticCurveTo(hw * 0.95, -hl + (twin ? 0 : 0.01), hw * 0.92, -hl + 0.06);
  s.lineTo(hw * 0.88, -0.1); s.quadraticCurveTo(hw * 0.84, 0, hw * 0.88, 0.1);
  s.lineTo(hw, hl - 0.14); s.quadraticCurveTo(hw * 0.95, hl, 0, hl); s.quadraticCurveTo(-hw * 0.95, hl, -hw, hl - 0.14);
  s.lineTo(-hw * 0.88, 0.1); s.quadraticCurveTo(-hw * 0.84, 0, -hw * 0.88, -0.1); s.lineTo(-hw * 0.92, -hl + 0.06);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1, curveSegments: 10, steps: 1 });
  // couché à plat : shape XY -> plan XZ (spatule vers +Z)
  g.rotateX(Math.PI / 2);
  g.translate(0, 0.016, 0);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    let y = p.getY(i);
    const tipStart = hl - 0.28, tailStart = hl - (twin ? 0.22 : 0.1);
    if (z > tipStart) { const t = (z - tipStart) / 0.28; y += t * t * (twin ? 0.09 : 0.11); }
    if (z < -tailStart) { const t = (-z - tailStart) / (hl - tailStart + 0.0001); y += t * t * (twin ? 0.07 : 0.015); }
    p.setY(i, y);
    uv.setXY(i, (x + hw) / width, (z + hl) / len);
  }
  g.computeVertexNormals();
  return g;
}
function bootGeo() {
  const s = new THREE.Shape();
  s.moveTo(-0.15, 0); s.lineTo(0.15, 0); s.lineTo(0.16, 0.05); s.quadraticCurveTo(0.12, 0.09, 0.05, 0.1);
  s.lineTo(0.07, 0.3); s.lineTo(-0.08, 0.31); s.lineTo(-0.1, 0.12); s.quadraticCurveTo(-0.15, 0.08, -0.15, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 2, curveSegments: 6 });
  g.translate(0, 0, -0.045);
  g.rotateY(-Math.PI / 2); // l'avant de la chaussure vers +Z
  return g;
}
function handGeo(mitten) {
  const palm = roundedBox(0.085, 0.1, 0.045, 0.02);
  palm.translate(0, -0.06, 0);
  const thumb = limbGeo(0.05, 0.016, 0.014, 8); thumb.rotateZ(0.7); thumb.translate(0.04, -0.03, 0.01);
  const parts = [palm, thumb];
  if (!mitten) for (let i = 0; i < 4; i++) { const f = limbGeo(0.055, 0.011, 0.01, 6); f.translate(-0.03 + i * 0.02, -0.11, 0); parts.push(f); }
  else { const m = roundedBox(0.09, 0.07, 0.05, 0.022); m.translate(0, -0.13, 0); parts.push(m); }
  const cuff = new THREE.CylinderGeometry(0.048, 0.044, 0.07, 14); cuff.translate(0, 0.01, 0);
  parts.push(cuff);
  return mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g));
}

// ---------- IK 2 os ----------
function solveIK(A, T, l1, l2, pole, out) {
  const d0 = A.distanceTo(T);
  const d = Math.min(Math.max(d0, Math.abs(l1 - l2) + 1e-3), (l1 + l2) * 0.999);
  const dir = T.clone().sub(A).normalize();
  const a = (l1 * l1 + d * d - l2 * l2) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const bend = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  out.copy(A).addScaledVector(dir, a).addScaledVector(bend, h);
  return A.clone().addScaledVector(dir, d);
}
// Oriente un objet dont l'axe local -Y doit aller de A vers B, avec un indice "avant"
function orientBone(obj, A, B, fwdHint) {
  const y = A.clone().sub(B).normalize(); // +Y local = vers le haut de l'os
  let z = fwdHint.clone().sub(y.clone().multiplyScalar(fwdHint.dot(y)));
  if (z.lengthSq() < 1e-6) z = V(0, 0, 1);
  z.normalize();
  const x = y.clone().cross(z);
  tmpM.makeBasis(x, y, z);
  obj.quaternion.setFromRotationMatrix(tmpM);
  obj.position.copy(A);
}

const SKIN_DEFAULT = '#e0ac69';
const L_THIGH = 0.45, L_SHIN = 0.44, L_UARM = 0.29, L_FARM = 0.27;

export class SkierModel {
  constructor(equip = {}, avatar = {}) {
    this.root = new THREE.Group();
    this.root.name = 'skier';
    this.equip = {};
    this.avatar = avatar;
    this.t = Math.random() * 10;
    this.poleT = 0; this.polePlant = 0;
    this.parts = {};
    this.buildSkeleton();
    this.setEquip(equip);
    this.pose = { state: 'ground', crouch: 0, lean: 0, skid: 0, grab: null, stance: null, bal: 0, tuck: 0, speed: 0, push: 0 };
    this.update(0, this.pose);
  }
  buildSkeleton() {
    const R = this.root;
    const add = (name, obj = new THREE.Group()) => { obj.name = name; R.add(obj); this.parts[name] = obj; return obj; };
    // os principaux (conteneurs ; les maillages sont attachés lors de l'équipement)
    for (const n of ['pelvis', 'torso', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'uarmL', 'uarmR', 'farmL', 'farmR', 'handL', 'handR', 'poleL', 'poleR']) add(n);
    this.parts.head = new THREE.Group(); this.parts.torso.add(this.parts.head); this.parts.head.position.set(0, 0.66, 0.01);
    this.shadowBlob = null;
  }
  clearMeshes() {
    for (const p of Object.values(this.parts)) for (let i = p.children.length - 1; i >= 0; i--) { const c = p.children[i]; if (c.userData.equip) { p.remove(c); c.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); } }
  }
  put(part, mesh) { mesh.userData.equip = true; mesh.castShadow = true; mesh.traverse((o) => { o.castShadow = true; o.userData.equip = true; }); this.parts[part].add(mesh); return mesh; }

  setEquip(equip, avatar = this.avatar) {
    this.equip = { ...equip }; this.avatar = avatar || {};
    this.clearMeshes();
    const get = (slot) => itemById(this.equip[slot]);
    const suit = get('suit');
    const top = suit ? { model: suit.model === 'race_suit' ? 'race_top' : 'jacket', colors: suit.colors } : get('top') || { model: 'jacket', colors: [0x2d6cdf, 0x1b1b1b] };
    const bottom = suit ? { model: suit.model === 'race_suit' ? 'race' : 'pants', colors: suit.colors } : get('bottom') || { model: 'pants', colors: [0x22252b, 0x555555] };
    const skin = mat(new THREE.Color(this.avatar.skin || SKIN_DEFAULT), 0.6);
    const topM = mat(top.colors[0], top.model === 'race_top' ? 0.35 : top.model === 'puffer' ? 0.45 : 0.8);
    const topA = mat(top.colors[1], 0.7);
    const botM = mat(bottom.colors[0], bottom.model === 'race' ? 0.35 : 0.85);
    const botA = mat(bottom.colors[1], 0.8);
    const baggy = bottom.model === 'baggy' ? 1.35 : bottom.model === 'race' ? 0.85 : 1;
    const loose = top.model === 'race_top' ? 0.88 : top.model === 'puffer' ? 1.12 : top.model === 'coat' ? 1.08 : 1;

    // ---- bassin / jambes ----
    const pel = new THREE.Mesh(roundedBox(0.3 * Math.min(baggy, 1.15), 0.18, 0.2, 0.07), botM);
    this.put('pelvis', pel);
    for (const s of ['L', 'R']) {
      this.put('thigh' + s, new THREE.Mesh(limbGeo(L_THIGH, 0.085 * baggy, 0.07 * baggy), botM));
      this.put('shin' + s, new THREE.Mesh(limbGeo(L_SHIN, 0.068 * baggy, 0.065 * baggy), botM));
      if (bottom.model === 'baggy' || bottom.model === 'pants') {
        const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.075 * baggy, 0.085 * baggy, 0.1, 16, 1, true), botA);
        cuff.position.y = -L_SHIN + 0.08; this.put('shin' + s, cuff);
      }
      if (bottom.model === 'race') { const st = new THREE.Mesh(limbGeo(L_THIGH * 0.9, 0.03, 0.03, 6), botA); st.position.set(0.075 * (s === 'L' ? 1 : -1), -0.02, 0); this.put('thigh' + s, st); }
    }
    // ---- torse ----
    const torso = new THREE.Mesh(torsoGeo(loose, loose, top.model === 'coat' ? 0.28 : top.model === 'anorak' ? 0.1 : 0), topM);
    this.put('torso', torso);
    if (top.model === 'puffer') for (let i = 0; i < 5; i++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17 * loose, 0.018, 8, 28), topM); ring.rotation.x = Math.PI / 2; ring.scale.set(1, 0.68, 1); ring.position.y = 0.02 + i * 0.085; this.put('torso', ring); }
    if (top.model === 'anorak') {
      const pocket = new THREE.Mesh(roundedBox(0.2, 0.1, 0.03, 0.01), topA); pocket.position.set(0, 0.08, 0.115 * loose); this.put('torso', pocket);
      const zip = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.01), topA); zip.position.set(0, 0.38, 0.13); this.put('torso', zip);
    }
    if (top.model === 'jacket' || top.model === 'coat') {
      const zip = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.5, 0.012), topA); zip.position.set(0, 0.2, 0.118 * loose); this.put('torso', zip);
      const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.012, 0.01), topA); p1.position.set(0.08, 0.14, 0.115 * loose); this.put('torso', p1);
      const p2 = p1.clone(); p2.position.x = -0.08; this.put('torso', p2);
    }
    if (top.model === 'race_top' || suit) { const band = new THREE.Mesh(torsoGeo(loose * 1.01, loose * 1.01), topA); band.scale.y = 0.18; band.position.y = 0.26; this.put('torso', band); }
    if (top.model === 'coat') { const hood = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.04, 10, 20, Math.PI * 1.3), topM); hood.rotation.set(Math.PI / 2 + 0.3, 0, Math.PI * 0.85); hood.position.set(0, 0.5, -0.06); this.put('torso', hood); }
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.08, 16, 1, true), topA); collar.position.y = 0.52; this.put('torso', collar);
    if (bottom.model === 'bib' && !suit) {
      const bib = new THREE.Mesh(roundedBox(0.2, 0.2, 0.03, 0.012), botM); bib.position.set(0, 0.16, 0.112 * loose); this.put('torso', bib);
      for (const s of [-1, 1]) { const strap = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.012), botA); strap.position.set(s * 0.07, 0.36, 0.11 * loose); strap.rotation.z = s * 0.15; this.put('torso', strap); }
    }
    if (suit && suit.model === 'onesie') { const belt = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.02, 8, 28), topA); belt.rotation.x = Math.PI / 2; belt.scale.set(1, 0.68, 1); belt.position.y = 0.02; this.put('torso', belt); }
    // cou + tête
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.12, 12), skin); neck.position.y = 0.55; this.put('torso', neck);
    const headG = new THREE.SphereGeometry(0.105, 24, 18); headG.scale(0.92, 1.08, 1);
    const head = new THREE.Mesh(headG, skin); this.put('head', head);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.04, 8), skin); nose.rotation.x = Math.PI / 2; nose.position.set(0, -0.01, 0.105); this.put('head', nose);
    for (const s of [-1, 1]) { const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), skin); ear.scale.set(0.5, 1, 0.8); ear.position.set(s * 0.098, 0, 0); this.put('head', ear); }
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.006, 0.01), mat(0x8a4b3a)); mouth.position.set(0, -0.055, 0.097); this.put('head', mouth);
    // ---- bras ----
    for (const s of ['L', 'R']) {
      this.put('uarm' + s, new THREE.Mesh(limbGeo(L_UARM, 0.062 * loose, 0.055 * loose), topM));
      this.put('farm' + s, new THREE.Mesh(limbGeo(L_FARM, 0.055 * loose, 0.048 * loose), topM));
      if (top.model === 'race_top' || suit) { const st = new THREE.Mesh(limbGeo(L_UARM * 0.95, 0.02, 0.02, 6), topA); st.position.x = 0.05 * (s === 'L' ? 1 : -1); this.put('uarm' + s, st); }
    }
    // ---- gants ----
    const gl = get('gloves');
    const gm = mat(gl ? gl.colors[0] : new THREE.Color(this.avatar.skin || SKIN_DEFAULT), 0.7);
    const ga = mat(gl ? gl.colors[1] : 0x333333, 0.7);
    for (const s of ['L', 'R']) {
      const h = new THREE.Mesh(handGeo(gl && gl.model === 'mittens'), gm); this.put('hand' + s, h);
      if (gl) { const strap = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.008, 6, 14), ga); strap.rotation.x = Math.PI / 2; strap.position.y = -0.02; this.put('hand' + s, strap); }
    }
    // ---- chaussures + skis ----
    const skiIt = get('skis') || itemById('ski_starter');
    const skiLen = skiIt.type === 'race' ? 1.85 : skiIt.type === 'freeride' ? 1.8 : 1.72;
    const skiW = skiIt.type === 'freeride' ? 0.125 : skiIt.type === 'race' ? 0.085 : 0.1;
    const twin = skiIt.type === 'freestyle' || skiIt.type === 'freeride';
    const sTex = skiTex(skiIt.pattern || 'stripes', skiIt.colors[0], skiIt.colors[1], skiIt.name);
    const skiTop = mat(0xffffff, 0.35, 0.1, { map: sTex });
    const skiSide = mat(skiIt.colors[1], 0.4, 0.3);
    const skiG = skiGeo(skiLen, skiW, twin);
    const bootM = mat(skiIt.type === 'race' ? 0xd0d0d0 : 0x1e2229, 0.35, 0.1);
    const bootA = mat(skiIt.colors[0], 0.4, 0.2);
    const bindM = mat(0x2a2d33, 0.4, 0.6);
    for (const s of ['L', 'R']) {
      const f = this.parts['foot' + s];
      const boot = new THREE.Mesh(bootGeo(), bootM); boot.position.y = -0.155; this.put('foot' + s, boot);
      for (let k = 0; k < 3; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.018, 0.05), bootA); b.position.set(0.058 * (s === 'L' ? 1 : -1), -0.08 + k * 0.06, 0.02 - k * 0.02); this.put('foot' + s, b); }
      const ski = new THREE.Mesh(skiG, [skiTop, skiSide]); ski.position.set(0, -0.19, 0.06); this.put('foot' + s, ski);
      const toe = new THREE.Mesh(roundedBox(0.07, 0.04, 0.09, 0.012), bindM); toe.position.set(0, -0.17, 0.2); this.put('foot' + s, toe);
      const heel = new THREE.Mesh(roundedBox(0.075, 0.05, 0.11, 0.014), bindM); heel.position.set(0, -0.165, -0.12); this.put('foot' + s, heel);
      void f;
    }
    // ---- bâtons ----
    const pl = get('poles');
    if (pl) {
      const plen = pl.model === 'park' ? 1.0 : 1.18;
      const pm = mat(pl.colors[0], 0.3, 0.7), pa = mat(pl.colors[1], 0.6);
      for (const s of ['L', 'R']) {
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.007, plen, 8), pm); shaft.position.y = -plen / 2;
        if (pl.model === 'race') { shaft.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, 0, 0), V(0, -0.35, -0.07), V(0, -plen, -0.03)]), 12, 0.009, 8); shaft.position.y = 0; }
        this.put('pole' + s, shaft);
        const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.016, 0.14, 10), pa); grip.position.y = 0.02; this.put('pole' + s, grip);
        const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.008, 14), pa); basket.position.y = -plen + 0.08; this.put('pole' + s, basket);
      }
      this.poleLen = plen;
    } else this.poleLen = 0;
    // ---- casque ----
    const hl = get('helmet');
    if (hl) {
      const hm = mat(hl.colors[0], hl.model === 'beanie' ? 0.95 : 0.3, hl.model === 'beanie' ? 0 : 0.15), ha = mat(hl.colors[1], 0.5);
      if (hl.model === 'beanie') {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), hm); b.position.y = 0.01; this.put('head', b);
        const fold = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.025, 8, 24), ha); fold.rotation.x = Math.PI / 2; fold.position.y = 0.0; this.put('head', fold);
        const pom = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 2), ha); pom.position.y = 0.13; this.put('head', pom);
      } else {
        const g = new THREE.SphereGeometry(0.13, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.58);
        if (hl.model === 'race_helmet') g.scale(1, 1, 1.18);
        const h = new THREE.Mesh(g, hm); h.position.y = -0.005; this.put('head', h);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.122, 0.01, 6, 30), ha); rim.rotation.x = Math.PI / 2; rim.position.y = -0.01; rim.scale.set(1, hl.model === 'race_helmet' ? 1.18 : 1, 1); this.put('head', rim);
        for (let i = -1; i <= 1; i++) { const vent = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.012, 0.09), ha); vent.position.set(i * 0.04, 0.125, -0.01); this.put('head', vent); }
        for (const s of [-1, 1]) { const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14), ha); ear.rotation.z = Math.PI / 2; ear.position.set(s * 0.115, -0.04, 0); this.put('head', ear); }
      }
    }
    // ---- lunettes / masque ----
    const gg = get('goggles');
    if (gg) {
      const frame = mat(gg.colors[0], 0.4);
      const lens = new THREE.MeshPhysicalMaterial({ color: gg.colors[1], metalness: 0.9, roughness: 0.08, clearcoat: 1, envMapIntensity: 1.5 });
      if (gg.model === 'sunglasses') {
        for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.006, 16), lens); l.rotation.x = Math.PI / 2; l.position.set(s * 0.038, 0.018, 0.1); this.put('head', l); }
        const br = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.006, 0.006), frame); br.position.set(0, 0.03, 0.1); this.put('head', br);
      } else {
        const big = gg.model === 'big_goggles' ? 1.2 : 1;
        const f = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.118, 0.065 * big, 28, 1, true, -Math.PI * 0.36, Math.PI * 0.72), frame); f.position.set(0, 0.025, 0.0); this.put('head', f);
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.121, 0.121, 0.052 * big, 28, 1, true, -Math.PI * 0.33, Math.PI * 0.66), lens); l.position.set(0, 0.025, 0.0); this.put('head', l);
        const strap = new THREE.Mesh(new THREE.TorusGeometry(hl && hl.model !== 'beanie' ? 0.132 : 0.112, 0.012, 6, 30), mat(gg.colors[1], 0.7)); strap.rotation.x = Math.PI / 2; strap.position.y = 0.025; this.put('head', strap);
      }
    }
    // ---- cagoule / tour de cou ----
    const mk = get('mask');
    if (mk) {
      const mm = mat(mk.colors[0], 0.95), ma = mat(mk.colors[1], 0.95);
      if (mk.model === 'buff') { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.085, 0.13, 18), mm); b.position.set(0, -0.06, 0.005); this.put('head', b); const r = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.008, 6, 20), ma); r.rotation.x = Math.PI / 2; r.position.y = 0.0; this.put('head', r); }
      else { const b = new THREE.Mesh(new THREE.SphereGeometry(0.112, 20, 14), mm); b.scale.set(0.95, 1.1, 1.02); this.put('head', b); }
    }
    // ---- protections ----
    const pr = get('protection');
    if (pr) {
      const pm = mat(pr.colors[0], 0.5), pa = mat(pr.colors[1], 0.5);
      if (pr.model === 'back' || pr.model === 'vest') for (let i = 0; i < 5; i++) { const pl2 = new THREE.Mesh(roundedBox(0.17, 0.08, 0.03, 0.012), i % 2 ? pa : pm); pl2.position.set(0, 0.05 + i * 0.085, -0.125 * loose); this.put('torso', pl2); }
      if (pr.model === 'vest') { const c = new THREE.Mesh(roundedBox(0.24, 0.22, 0.03, 0.012), pm); c.position.set(0, 0.3, 0.125 * loose); this.put('torso', c); }
      if (pr.model === 'knee') for (const s of ['L', 'R']) { const k = new THREE.Mesh(roundedBox(0.1, 0.13, 0.04, 0.015), pm); k.position.set(0, -0.02, 0.07 * baggy); this.put('shin' + s, k); const st = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.015, 0.03), pa); st.position.set(0, -0.08, 0.06 * baggy); this.put('shin' + s, st); }
    }
    // ---- sac à dos ----
    const bp = get('backpack');
    if (bp) {
      const bm = mat(bp.colors[0], 0.8), ba = mat(bp.colors[1], 0.8);
      const sz = bp.model === 'small' ? [0.24, 0.3, 0.1] : [0.3, 0.42, 0.15];
      const b = new THREE.Mesh(roundedBox(sz[0], sz[1], sz[2], 0.04), bm); b.position.set(0, 0.26, -0.13 * loose - sz[2] / 2); this.put('torso', b);
      const pocket = new THREE.Mesh(roundedBox(sz[0] * 0.7, sz[1] * 0.35, 0.04, 0.015), ba); pocket.position.set(0, 0.18, -0.13 * loose - sz[2] - 0.01); this.put('torso', pocket);
      for (const s of [-1, 1]) { const st = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.012, 6, 16, Math.PI), ba); st.rotation.y = Math.PI / 2; st.position.set(s * 0.09, 0.32, 0); st.scale.set(1, 1.2, 0.95 * loose); this.put('torso', st); }
      if (bp.model === 'avalanche') { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.2, 8), mat(0x999999, 0.3, 0.8)); h.position.set(0.1, 0.52, -0.2); this.put('torso', h); const tg = new THREE.Mesh(roundedBox(0.04, 0.06, 0.02, 0.008), mat(0xff0000)); tg.position.set(0.11, 0.34, 0.12 * loose); this.put('torso', tg); }
    }
    // ---- accessoire ----
    const ac = get('accessory');
    if (ac) {
      const am = mat(ac.colors[0], 0.5), aa = mat(ac.colors[1], 0.5);
      if (ac.model === 'camera') { const c = new THREE.Mesh(roundedBox(0.05, 0.04, 0.05, 0.008), am); c.position.set(0, 0.15, 0.04); this.put('head', c); const l = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.012, 12), aa); l.rotation.x = Math.PI / 2; l.position.set(0, 0.15, 0.07); this.put('head', l); }
      if (ac.model === 'headphones') { const arc = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.012, 6, 20, Math.PI), am); arc.position.y = 0.0; this.put('head', arc); for (const s of [-1, 1]) { const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 16), aa); cup.rotation.z = Math.PI / 2; cup.position.set(s * 0.135, -0.01, 0); this.put('head', cup); } }
      if (ac.model === 'scarf') { const s1 = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.03, 8, 20), am); s1.rotation.x = Math.PI / 2; s1.position.y = 0.53; this.put('torso', s1); const tail = new THREE.Mesh(roundedBox(0.07, 0.3, 0.02, 0.008), aa); tail.position.set(0.05, 0.4, -0.12); tail.rotation.x = 0.4; this.put('torso', tail); this.scarfTail = tail; }
      if (ac.model === 'pompom') { const p = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 2), am); p.position.y = 0.17; this.put('head', p); }
    }
  }

  // ---------- animation ----------
  update(dt, pose) {
    this.t += dt;
    const p = pose;
    const P = this.parts;
    const st = p.state;
    const air = st === 'air' || st === 'a';
    const grind = st === 'grind' || st === 'g';
    const crash = st === 'crash' || st === 'c';
    const lift = st === 'lift' || st === 'l';
    const grab = p.grab || null;
    const tuck = p.tuck || 0;
    let crouch = Math.min(1, p.crouch || 0);
    // ----- bassin -----
    const pelvis = V(0, 0.98 - crouch * 0.4, -crouch * 0.1);
    let lean = 0.12 + crouch * 0.55 + tuck * 0.35; // inclinaison avant du buste
    let twist = -(p.skid || 0) * 0.5;
    let roll = 0;
    if (grind) { twist = p.stance === 'perp' || p.stance === 'p' ? -0.9 : 0; roll = (p.bal || 0) * 0.35; lean = 0.25; }
    if (air && !grab) lean = 0.2 + crouch * 0.4;
    if (grab) { lean = 0.7; }
    if (lift) { pelvis.set(0, 0.52, -0.2); lean = 0.05; }
    // ----- pieds (cibles des chevilles) + orientation des skis -----
    const ankleY = 0.175;
    const footL = { p: V(0.115, ankleY, 0.02), yaw: 0, pitch: 0, roll: 0 };
    const footR = { p: V(-0.115, ankleY, 0.02), yaw: 0, pitch: 0, roll: 0 };
    if (p.push > 0.1 && !air && !grind) { // pas de patineur
      const ph = Math.sin(this.t * 7);
      footL.yaw = 0.35; footR.yaw = -0.35;
      footL.p.x += Math.max(0, ph) * 0.18; footL.p.y += Math.max(0, ph) * 0.12;
      footR.p.x -= Math.max(0, -ph) * 0.18; footR.p.y += Math.max(0, -ph) * 0.12;
    }
    if ((p.skid || 0) !== 0 && !air) { footL.roll = footR.roll = p.skid * 0.25; }
    if (air) {
      const tk = grab ? 1 : 0.25;
      footL.p.y += tk * 0.32; footR.p.y += tk * 0.32; footL.p.z += tk * 0.06; footR.p.z += tk * 0.06;
      pelvis.y = 0.98 - (grab ? 0.36 : crouch * 0.3);
      if (grab === 'tail') { footL.pitch = footR.pitch = 0.55; footL.p.z -= 0.12; footR.p.z -= 0.12; footL.p.y -= 0.05; footR.p.y -= 0.05; }
      if (grab === 'truck') { footL.pitch = footR.pitch = -0.55; footL.p.z += 0.16; footR.p.z += 0.16; }
      if (grab === 'mute') { footL.pitch = -0.2; footL.p.x -= 0.02; footR.pitch = -0.1; }
      if (grab === 'japan') { footL.pitch = 0.5; footL.yaw = 0.7; footL.p.z -= 0.15; footL.p.y += 0.06; footR.pitch = 0.15; }
      if (grab === 'safety') { footR.pitch = -0.1; footL.pitch = -0.1; }
    }
    if (lift) { footL.p.set(0.13, 0.05, 0.35); footR.p.set(-0.13, 0.05, 0.35); footL.pitch = footR.pitch = 0.5; }
    if (crash) {
      const k = this.t * 9;
      footL.p.add(V(Math.sin(k) * 0.15, 0.2 + Math.sin(k * 1.3) * 0.15, Math.cos(k) * 0.2));
      footR.p.add(V(Math.cos(k * 1.1) * 0.15, 0.2 + Math.cos(k * 0.9) * 0.15, Math.sin(k) * 0.2));
      pelvis.y = 0.6;
    }
    // ----- torse -----
    const tq = new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, twist, roll, 'YXZ'));
    P.torso.position.copy(pelvis);
    P.torso.quaternion.copy(tq);
    P.pelvis.position.copy(pelvis).add(V(0, -0.02, 0));
    P.pelvis.quaternion.setFromEuler(new THREE.Euler(lean * 0.3, twist * 0.4, roll * 0.5, 'YXZ'));
    P.head.rotation.set(-lean * 0.55 + (air ? 0.1 : 0), -twist * 0.6, 0);
    // ----- jambes (IK) -----
    for (const [s, F] of [['L', footL], ['R', footR]]) {
      const sign = s === 'L' ? 1 : -1;
      const hip = pelvis.clone().add(V(0.095 * sign, -0.06, 0).applyQuaternion(P.pelvis.quaternion));
      const fq = new THREE.Quaternion().setFromEuler(new THREE.Euler(F.pitch, F.yaw, F.roll, 'YXZ'));
      const ankle = F.p;
      const knee = new THREE.Vector3();
      const pole = V(0.15 * sign, 0, 1).applyQuaternion(fq).normalize();
      const reached = solveIK(hip, ankle, L_THIGH, L_SHIN, pole, knee);
      orientBone(P['thigh' + s], hip, knee, V(0, 0, 1).applyQuaternion(fq));
      orientBone(P['shin' + s], knee, reached, V(0, 0, 1).applyQuaternion(fq));
      P['foot' + s].position.copy(reached);
      P['foot' + s].quaternion.copy(fq);
    }
    // ----- bras (IK) -----
    const shoulder = (sign) => pelvis.clone().add(V(0.2 * sign, 0.44, -0.01).applyQuaternion(tq));
    const torsoPt = (x, y, z) => pelvis.clone().add(V(x, y, z).applyQuaternion(tq));
    const skiPoint = (F, side, along) => { // point sur le ski (repère du pied)
      const fq = P['foot' + side].quaternion;
      return P['foot' + side].position.clone().add(V(0.06 * (side === 'L' ? 1 : -1) * 0.2, -0.17, 0.06 + along).applyQuaternion(fq));
    };
    let hL, hR;
    const swing = Math.sin(this.t * 2.2) * 0.03;
    // plantés de bâtons rythmés dans les virages
    if (!air && !grind && !crash && !lift) {
      this.poleT += dt * (0.6 + Math.min(1, (p.speed || 0) / 12) * 1.4) * (Math.abs(p.lean || 0) > 0.15 ? 1.6 : 0.6);
      this.polePlant = Math.max(0, Math.sin(this.poleT * Math.PI)) * 0.12;
    }
    if (air && !grab) {
      const fl = Math.sin(this.t * 3) * 0.05;
      hL = torsoPt(0.42, 0.25 + fl, 0.15); hR = torsoPt(-0.42, 0.25 - fl, 0.15);
    } else if (grab) {
      if (grab === 'mute') { hR = skiPoint('L', 'L', 0.32); hL = torsoPt(0.5, 0.35, 0.05); }
      else if (grab === 'safety') { hR = skiPoint('R', 'R', 0.02); hR.x -= 0.06; hL = torsoPt(0.5, 0.4, 0.0); }
      else if (grab === 'tail') { hR = skiPoint('R', 'R', -0.5); hL = torsoPt(0.5, 0.35, 0.1); }
      else if (grab === 'japan') { hL = skiPoint('L', 'L', 0.3); hR = torsoPt(-0.5, 0.4, 0.05); }
      else if (grab === 'truck') { hL = skiPoint('L', 'L', 0.4); hR = skiPoint('R', 'R', 0.4); }
    } else if (grind) {
      const b = (p.bal || 0) * 0.25;
      hL = torsoPt(0.55, 0.32 + b, 0.05); hR = torsoPt(-0.55, 0.32 - b, 0.05);
    } else if (crash) {
      const k = this.t * 11;
      hL = torsoPt(0.4 + Math.sin(k) * 0.2, 0.5 + Math.cos(k) * 0.2, Math.sin(k * 0.7) * 0.3);
      hR = torsoPt(-0.4 - Math.cos(k) * 0.2, 0.5 + Math.sin(k) * 0.2, Math.cos(k * 0.7) * 0.3);
    } else if (lift) {
      hL = torsoPt(0.2, 0.25, 0.25); hR = torsoPt(-0.2, 0.25, 0.25);
    } else if (tuck > 0.5) {
      hL = torsoPt(0.1, 0.12, 0.38); hR = torsoPt(-0.1, 0.12, 0.38);
    } else {
      const pl = this.polePlant;
      hL = torsoPt(0.3, 0.05 + swing, 0.3 + (p.lean < -0.1 ? pl : 0));
      hR = torsoPt(-0.3, 0.05 - swing, 0.3 + (p.lean > 0.1 ? pl : 0));
    }
    for (const [s, H] of [['L', hL], ['R', hR]]) {
      const sign = s === 'L' ? 1 : -1;
      const A = shoulder(sign);
      const elbow = new THREE.Vector3();
      const reached = solveIK(A, H, L_UARM, L_FARM, V(0.6 * sign, -0.3, -1).applyQuaternion(tq).normalize(), elbow);
      orientBone(P['uarm' + s], A, elbow, V(0, 0, 1).applyQuaternion(tq));
      orientBone(P['farm' + s], elbow, reached, V(0, 0, 1).applyQuaternion(tq));
      P['hand' + s].position.copy(reached);
      const hdir = reached.clone().sub(elbow).normalize();
      orientBone(P['hand' + s], reached, reached.clone().add(hdir), V(sign, 0, 0));
      // bâton : du poing vers le sol, légèrement en arrière
      if (this.poleLen) {
        let tip;
        if (grab || air) tip = reached.clone().add(V(0.25 * sign, -0.5, -0.9).normalize().multiplyScalar(this.poleLen));
        else if (tuck > 0.5) tip = reached.clone().add(V(0.05 * sign, 0.15, -1).normalize().multiplyScalar(this.poleLen));
        else if (grind) tip = reached.clone().add(V(0.4 * sign, -0.6, -0.6).normalize().multiplyScalar(this.poleLen));
        else tip = reached.clone().add(V(0.12 * sign, -1, -0.35 + ((s === 'L' ? p.lean < -0.1 : p.lean > 0.1) ? this.polePlant * 3 : 0)).normalize().multiplyScalar(this.poleLen));
        orientBone(P['pole' + s], reached, tip, V(0, 0, 1));
      }
    }
    if (this.scarfTail) this.scarfTail.rotation.x = 0.4 + Math.min(1.2, (p.speed || 0) / 20) + Math.sin(this.t * 12) * 0.08;
  }
}
