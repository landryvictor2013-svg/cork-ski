// Scène 3D des menus (personnage sur podium enneigé) et aperçus des pistes (relief ombré).
import * as THREE from 'three';
import { Sky } from '/vendor/three/examples/jsm/objects/Sky.js';
import { SkierModel } from './character.js';
import { snowTex } from './textures.js';

export class MenuScene {
  constructor(renderer) {
    this.renderer = renderer;
    const s = (this.scene = new THREE.Scene());
    const sky = new Sky(); sky.scale.setScalar(5000); s.add(sky);
    const u = sky.material.uniforms; u.turbidity.value = 3; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.004;
    const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(66), THREE.MathUtils.degToRad(200)); u.sunPosition.value.copy(sun);
    const pm = new THREE.PMREMGenerator(renderer); this.env = pm.fromScene((() => { const t = new THREE.Scene(); t.add(sky.clone()); return t; })(), 0.04); s.environment = this.env.texture; s.environmentIntensity = 0.6;
    s.fog = new THREE.Fog(0xcfe0f2, 30, 260);
    const L = new THREE.DirectionalLight(0xfff2dd, 2.8); L.position.set(-6, 12, 8); L.castShadow = true; L.shadow.mapSize.set(2048, 2048);
    Object.assign(L.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 }); L.shadow.bias = -0.0005; s.add(L);
    s.add(new THREE.HemisphereLight(0xd8e8ff, 0x9fb0c4, 1.0));
    // sol enneigé ondulé
    const g = new THREE.PlaneGeometry(600, 600, 120, 120); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); const d = Math.hypot(x, z); p.setY(i, d < 6 ? 0 : Math.sin(x * 0.05) * 2 + Math.cos(z * 0.04) * 3 + Math.max(0, d - 40) * 0.35 * (0.6 + 0.4 * Math.sin(Math.atan2(z, x) * 3))); }
    g.computeVertexNormals();
    const tex = snowTex().clone(); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(60, 60); tex.needsUpdate = true;
    const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 })); ground.receiveShadow = true; s.add(ground);
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 0.35, 48), new THREE.MeshStandardMaterial({ color: 0x1b2a44, roughness: 0.35, metalness: 0.4 })); pod.position.y = 0.17; pod.receiveShadow = true; s.add(pod);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.03, 8, 64), new THREE.MeshBasicMaterial({ color: 0x00d1ff })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.35; s.add(ring);
    // sapins décoratifs
    const tg = new THREE.ConeGeometry(1.6, 5, 8); tg.translate(0, 3, 0);
    const tm = new THREE.MeshStandardMaterial({ color: 0x24452b, roughness: 0.9 });
    for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2 + Math.random() * 0.2, r = 14 + Math.random() * 30; const t = new THREE.Mesh(tg, tm); t.position.set(Math.cos(a) * r, 0, Math.sin(a) * r - 6); t.scale.setScalar(0.7 + Math.random() * 0.8); t.castShadow = true; s.add(t); }
    this.model = new SkierModel({}, {});
    this.model.root.position.y = 0.35;
    this.model.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    s.add(this.model.root);
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000);
    this.t = 0; this.rotY = 0.5; this.autoRot = true; this.dragging = false;
    this.poseT = 0;
    this.view = 'menu';
  }
  setEquip(equip, avatar) { this.model.setEquip(equip, avatar); this.model.root.traverse((o) => { if (o.isMesh) o.castShadow = true; }); }
  render(dt, rect) {
    this.t += dt; this.poseT += dt;
    if (this.autoRot && !this.dragging) this.rotY += dt * 0.35;
    this.model.root.rotation.y = this.rotY;
    // petite démonstration de poses : position de ski, grab, tuck
    const ph = Math.floor(this.poseT / 3) % 4;
    const pose = [{ state: 'ground', crouch: 0.25, speed: 0 }, { state: 'air', crouch: 0.9, grab: 'mute' }, { state: 'ground', crouch: 0.75, tuck: 1, speed: 20 }, { state: 'air', crouch: 0.9, grab: 'truck' }][ph];
    this.model.update(dt, this.view === 'shop' ? { state: 'ground', crouch: 0.2, speed: 0 } : pose);
    const r = this.renderer;
    const W = r.domElement.clientWidth, H = r.domElement.clientHeight;
    r.setScissorTest(false);
    this.camera.aspect = W / H; this.camera.setViewOffset(W, H, -W * 0.18, 0, W, H);
    this.camera.position.set(0, 1.6, 6.2); this.camera.lookAt(0, 1.0, 0);
    this.camera.updateProjectionMatrix();
    if (!rect || !this.drewBg) { r.render(this.scene, this.camera); this.drewBg = !!rect; }
    if (!rect) this.drewBg = false;
    if (rect && rect.canvas) {
      // rendu du personnage dans son propre canvas (magasin / personnage), au-dessus des panneaux d'interface
      const c = rect.canvas;
      if (!this.pr || this.pr.domElement !== c) {
        if (this.pr) this.pr.dispose();
        this.pr = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true });
        this.pr.setPixelRatio(Math.min(devicePixelRatio, 2));
        this.pr.toneMapping = THREE.ACESFilmicToneMapping; this.pr.toneMappingExposure = 0.85; this.pr.outputColorSpace = THREE.SRGBColorSpace;
        this.pr.shadowMap.enabled = true;
      }
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * this.pr.getPixelRatio())) this.pr.setSize(w, h, false);
      this.camera.clearViewOffset(); this.camera.aspect = w / h;
      this.camera.position.set(0, 1.3, 4.6); this.camera.lookAt(0, 0.95, 0); this.camera.updateProjectionMatrix();
      this.pr.render(this.scene, this.camera);
    }
  }
}

// Aperçu d'une piste : relief ombré, forêt, tracé, modules et rails
export function drawTrackPreview(canvas, world, track) {
  const W = canvas.width, H = canvas.height, g = canvas.getContext('2d');
  const z0 = track.startZ - 30, z1 = track.finishZ + 30;
  const xs = []; for (let z = z0; z <= z1; z += 20) xs.push(track.path.x(z));
  const xmid = (Math.min(...xs) + Math.max(...xs)) / 2;
  const span = Math.max(z1 - z0, (Math.max(...xs) - Math.min(...xs) + track.width + 120) * (H / W) * 1.0);
  // orientation : la piste descend de gauche à droite
  const sc = W / span;
  const toW = (px, py) => [z0 + px / sc, xmid + (py - H / 2) / sc];
  const img = g.createImageData(W, H);
  const step = 2;
  for (let py = 0; py < H; py += step) for (let px = 0; px < W; px += step) {
    const [z, x] = toW(px, py);
    const h = world.terrainH(x, z), hx = world.terrainH(x + 3, z) - h, hz = world.terrainH(x, z + 3) - h;
    const shade = Math.max(0.55, Math.min(1.1, 0.88 - hx * 0.12 + hz * 0.05));
    const mask = world.corridorMask(x, z);
    let r = 232, gg = 240, b = 250;
    if (mask < 0.5) { r = 246; gg = 249; b = 255; }
    for (let dy = 0; dy < step; dy++) for (let dx = 0; dx < step; dx++) { const i = ((py + dy) * W + px + dx) * 4; img.data[i] = r * shade; img.data[i + 1] = gg * shade; img.data[i + 2] = b * shade; img.data[i + 3] = 255; }
  }
  g.putImageData(img, 0, 0);
  const P = (x, z) => [(z - z0) * sc, H / 2 + (x - xmid) * sc];
  g.fillStyle = 'rgba(36,69,43,0.75)';
  for (const t of world.trees) { if (t.z < z0 - 20 || t.z > z1 + 20) continue; const [a, c] = P(t.x, t.z); if (c < -4 || c > H + 4) continue; g.beginPath(); g.arc(a, c, Math.max(1.2, 2.4 * sc * 2), 0, 7); g.fill(); }
  const col = { green: '#1fa64a', blue: '#1f6fe0', red: '#e0262f', black: '#111' }[track.diff];
  g.strokeStyle = col; g.globalAlpha = 0.28; g.lineWidth = track.width * sc; g.lineCap = 'round';
  g.beginPath(); for (let z = track.startZ; z <= track.finishZ; z += 6) { const [a, c] = P(track.path.x(z), z); if (z === track.startZ) g.moveTo(a, c); else g.lineTo(a, c); } g.stroke();
  g.globalAlpha = 1; g.lineWidth = 2; g.setLineDash([5, 4]); g.stroke(); g.setLineDash([]);
  for (const m of world.modules) {
    if (m.z < z0 || m.z > z1) continue;
    const [a, c] = P(m.x, m.z);
    g.save(); g.translate(a, c); g.rotate(-m.rot);
    g.fillStyle = m.type === 'halfpipe' ? 'rgba(80,140,220,0.55)' : m.urban ? '#8d939c' : '#6aa8ff';
    const L = m.L * sc, Wd = m.HW * 2 * sc;
    g.fillRect(0, -Wd / 2, Math.max(2, L), Math.max(2, Wd));
    g.restore();
  }
  g.strokeStyle = '#ff2e7e'; g.lineWidth = 2;
  for (const r of world.rails) { if (r.pts[0].z < z0 || r.pts[0].z > z1) continue; g.beginPath(); r.pts.forEach((p, i) => { const [a, c] = P(p.x, p.z); if (i) g.lineTo(a, c); else g.moveTo(a, c); }); g.stroke(); }
  g.fillStyle = '#111';
  for (const gt of track.gates) { const [a, c] = P(gt.x, gt.z); g.fillRect(a - 1, c - gt.hw * sc, 2, gt.hw * 2 * sc > 6 ? 4 : 2); }
  const [sa, scy] = P(track.path.x(track.startZ), track.startZ), [fa, fcy] = P(track.path.x(track.finishZ), track.finishZ);
  g.fillStyle = '#00b050'; g.fillRect(sa - 2, scy - 9, 4, 18); g.fillStyle = '#111'; g.fillRect(fa - 2, fcy - 9, 4, 18);
}
