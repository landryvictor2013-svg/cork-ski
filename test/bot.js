// Pilote automatique : produit de VRAIES descentes simulées avec le moteur physique (pour les tests).
import { getWorld, trackById } from '../shared/maps.js';
import { Skier, RunSession, DT } from '../shared/physics.js';

export function simulateRun(trackId, { maxSec = 200, offset = 0, speedCap = 18, spin = 280, grab = 'mute', flip = false, untilSec = null, startZ = null } = {}) {
  const world = getWorld(trackById(trackId).mapId);
  const tr = world.tracks.find((t) => t.id === trackId);
  const sk = new Skier(world);
  const run = new RunSession(tr, world);
  const z0 = startZ ?? tr.startZ - 22;
  sk.reset(tr.path.x(z0) + offset, z0, 0);
  const evs = [];
  sk.on((t, d) => { if (t === 'trick') run.addTrick(d); if (t === 'crash') run.crash(); evs.push(t); });
  let steps = 0;
  const max = Math.round(maxSec / DT);
  while (steps++ < max && !run.finished && !(untilSec && run.t >= untilSec)) {
    const inp = { steer: 0, up: false, down: false, jump: false, drift: false, grab: null };
    if (sk.state === 'ground') {
      const want = Math.atan2(tr.path.x(sk.pos.z + 15) + offset - sk.pos.x, 15);
      inp.steer = Math.max(-1, Math.min(1, -(want - sk.heading) * 3));
      if (sk.speed() > speedCap) inp.down = true; else inp.up = true;
    }
    if (sk.state === 'air' && sk.air) {
      const at = sk.time - sk.air.t0;
      if (spin && Math.abs(sk.air.spin) < spin && at > 0.1) inp.steer = 1;
      if (flip && Math.abs(sk.air.flip) < 250 && at > 0.1) { inp.down = true; inp.drift = true; }
      if (grab && at > 0.2 && at < 0.7) inp.grab = grab;
    }
    const prev = { ...sk.pos };
    sk.step(inp); run.tick(sk); run.checkGates(prev, sk.pos);
  }
  return { log: run.log(sk), run, sk, evs };
}
