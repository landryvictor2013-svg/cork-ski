// Textures procédurales générées sur canvas (aucun fichier externe).
import * as THREE from 'three';

const cache = new Map();
function canvasTex(key, w, h, draw, { repeat = null, srgb = true, aniso = 8 } = {}) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  cache.set(key, t);
  return t;
}
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
function rnd(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

export function snowTex() {
  return canvasTex('snow', 512, 512, (g, w, h) => {
    const r = rnd(7);
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const v = 225 + Math.floor(r() * 30);
      g.fillStyle = `rgb(${v - 6},${v - 2},${v})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 2.5, 1 + r() * 2.5);
    }
    // traces de dameuse (velours côtelé)
    g.globalAlpha = 0.06;
    for (let y = 0; y < h; y += 6) { g.fillStyle = '#9fb3cc'; g.fillRect(0, y, w, 2); }
    g.globalAlpha = 1;
  }, { repeat: [1, 1] });
}
export function snowNormal() {
  return canvasTex('snowN', 256, 256, (g, w, h) => {
    const r = rnd(11);
    g.fillStyle = 'rgb(128,128,255)'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) {
      const x = r() * w, y = r() * h;
      g.fillStyle = `rgb(${110 + r() * 36 | 0},${110 + r() * 36 | 0},255)`;
      g.fillRect(x, y, 2, 2);
    }
  }, { repeat: [1, 1], srgb: false });
}
export function woodTex() {
  return canvasTex('wood', 256, 256, (g, w, h) => {
    const r = rnd(3);
    for (let y = 0; y < h; y += 32) {
      const base = 95 + r() * 30;
      g.fillStyle = `rgb(${base + 40},${base},${base * 0.55})`; g.fillRect(0, y, w, 32);
      g.strokeStyle = 'rgba(40,20,5,0.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(w, y + 0.5); g.stroke();
      for (let k = 0; k < 14; k++) { g.strokeStyle = `rgba(60,30,10,${0.08 + r() * 0.12})`; g.beginPath(); const yy = y + r() * 32; g.moveTo(0, yy); g.bezierCurveTo(w * 0.3, yy + r() * 6 - 3, w * 0.6, yy + r() * 6 - 3, w, yy); g.stroke(); }
    }
  }, { repeat: [1, 1] });
}
export function roofTex() {
  return canvasTex('roof', 256, 256, (g, w, h) => {
    g.fillStyle = '#f3f6fb'; g.fillRect(0, 0, w, h);
    const r = rnd(5);
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(150,170,200,${r() * 0.2})`; g.fillRect(r() * w, r() * h, 3, 2); }
  }, { repeat: [1, 1] });
}
export function windowsTex(seed = 1, base = '#8a8f99') {
  return canvasTex('win' + seed + base, 256, 512, (g, w, h) => {
    const r = rnd(seed * 13 + 1);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.06})`; g.fillRect(r() * w, r() * h, 4, 4); }
    for (let y = 16; y < h - 16; y += 48) for (let x = 14; x < w - 14; x += 48) {
      const lit = r() > 0.75;
      g.fillStyle = lit ? '#ffe7a8' : `rgb(${40 + r() * 30},${55 + r() * 30},${75 + r() * 30})`;
      g.fillRect(x, y, 30, 34);
      g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x, y, 30, 4);
      g.fillStyle = '#d8dbe0'; g.fillRect(x - 2, y + 34, 34, 3);
    }
  }, { repeat: [1, 1] });
}
export function concreteTex() {
  return canvasTex('concrete', 256, 256, (g, w, h) => {
    const r = rnd(17);
    g.fillStyle = '#b9bcc2'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 6000; i++) { const v = 150 + r() * 70 | 0; g.fillStyle = `rgba(${v},${v},${v},0.35)`; g.fillRect(r() * w, r() * h, 2, 2); }
  }, { repeat: [1, 1] });
}
export function rockTex() {
  return canvasTex('rock', 256, 256, (g, w, h) => {
    const r = rnd(23);
    g.fillStyle = '#6c6f75'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i++) { const v = 70 + r() * 80 | 0; g.fillStyle = `rgba(${v},${v - 2},${v - 5},0.5)`; g.fillRect(r() * w, r() * h, 1 + r() * 4, 1 + r() * 4); }
  }, { repeat: [1, 1] });
}
export function barkTex() {
  return canvasTex('bark', 64, 256, (g, w, h) => {
    const r = rnd(29);
    g.fillStyle = '#4a3322'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(20,10,5,${r() * 0.5})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 6 + r() * 20); }
  }, { repeat: [1, 1] });
}
export function needleTex() {
  return canvasTex('needle', 128, 128, (g, w, h) => {
    const r = rnd(31);
    g.fillStyle = '#2b4a2e'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) { const v = r(); g.fillStyle = v > 0.85 ? 'rgba(240,246,255,0.9)' : `rgba(${20 + v * 40 | 0},${60 + v * 50 | 0},${30 + v * 30 | 0},0.8)`; g.fillRect(r() * w, r() * h, 2, 3); }
  }, { repeat: [2, 2] });
}
export function textTex(text, bg = '#d7192a', fg = '#ffffff', w = 1024, h = 128) {
  return canvasTex('txt' + text + bg + fg, w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = `900 ${h * 0.62}px "Segoe UI", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4);
  });
}
// Motifs des skis
export function skiTex(pattern, c1, c2, name = '') {
  return canvasTex(`ski_${pattern}_${c1}_${c2}_${name}`, 64, 512, (g, w, h) => {
    const A = hex(c1), B = hex(c2);
    const r = rnd(c1 % 997 + 3);
    g.fillStyle = A; g.fillRect(0, 0, w, h);
    switch (pattern) {
      case 'stripes': for (let y = 0; y < h; y += 40) { g.fillStyle = B; g.fillRect(0, y, w, 12); } break;
      case 'dots': g.fillStyle = B; for (let i = 0; i < 70; i++) { g.beginPath(); g.arc(r() * w, r() * h, 3 + r() * 6, 0, 7); g.fill(); } break;
      case 'flames': g.fillStyle = B; for (let i = 0; i < 9; i++) { const y = h * 0.15 + i * 18; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= w; x += 8) g.lineTo(x, y - 30 - Math.sin(x * 0.3 + i) * 25 - r() * 20); g.lineTo(w, y + 30); g.lineTo(0, y + 30); g.fill(); } g.fillStyle = '#ffcc00'; g.fillRect(0, h * 0.45, w, 6); break;
      case 'camo': for (let i = 0; i < 120; i++) { g.fillStyle = [A, B, '#2f3a24', '#6e6440'][i % 4]; g.beginPath(); g.ellipse(r() * w, r() * h, 6 + r() * 14, 10 + r() * 30, r() * 3, 0, 7); g.fill(); } break;
      case 'gradient': { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, A); gr.addColorStop(1, B); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,0.8)'; for (let y = 60; y < h; y += 90) g.fillRect(8, y, w - 16, 3); break; }
      case 'mountains': g.fillStyle = B; for (let k = 0; k < 4; k++) { const y0 = 80 + k * 110; g.beginPath(); g.moveTo(0, y0 + 60); g.lineTo(w * 0.3, y0); g.lineTo(w * 0.55, y0 + 35); g.lineTo(w * 0.8, y0 + 5); g.lineTo(w, y0 + 60); g.fill(); } break;
      case 'wood': for (let y = 0; y < h; y += 3) { g.fillStyle = `rgba(40,20,5,${0.05 + r() * 0.15})`; g.fillRect(0, y, w, 1); } g.fillStyle = B; g.fillRect(0, h * 0.42, w, 50); break;
      case 'waves': g.strokeStyle = B; g.lineWidth = 5; for (let y = 20; y < h; y += 28) { g.beginPath(); for (let x = 0; x <= w; x += 4) g.lineTo(x, y + Math.sin(x * 0.2 + y) * 6); g.stroke(); } break;
      case 'checker': for (let y = 0; y < h; y += 16) for (let x = 0; x < w; x += 16) if (((x + y) / 16) % 2 === 0) { g.fillStyle = B; g.fillRect(x, y, 16, 16); } break;
      case 'race': g.fillStyle = B; g.fillRect(0, h * 0.3, w, h * 0.06); g.fillRect(0, h * 0.62, w, h * 0.06); g.save(); g.translate(w / 2, h / 2); g.rotate(-Math.PI / 2); g.font = '900 34px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('RACE', 0, 0); g.restore(); break;
    }
    if (name) { g.save(); g.translate(w / 2, h * 0.72); g.rotate(-Math.PI / 2); g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = '700 20px Arial'; g.textAlign = 'center'; g.fillText(name.toUpperCase().slice(0, 14), 0, 7); g.restore(); }
    // bords usés
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, 3, h); g.fillRect(w - 3, 0, 3, h);
  });
}
export function nameTag(text, flagEmoji, color = '#ffffff') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(12,18,30,0.72)';
  const tw = Math.min(480, 80 + text.length * 26);
  const x0 = (512 - tw) / 2;
  g.beginPath(); g.roundRect(x0, 14, tw, 64, 32); g.fill();
  g.font = '44px "Segoe UI Emoji", "Noto Color Emoji", sans-serif'; g.textBaseline = 'middle'; g.fillText(flagEmoji, x0 + 16, 48);
  g.fillStyle = color; g.font = '700 38px "Segoe UI", Arial, sans-serif'; g.fillText(text, x0 + 72, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
