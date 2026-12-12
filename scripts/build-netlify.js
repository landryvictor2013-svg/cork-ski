// Construit le site pour Netlify dans dist/ : client + code partagé + three.js + client Supabase.
// L'API tourne dans netlify/functions/api.mjs (variable d'environnement DATABASE_URL).
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'dist');
const cp = (from, to) => { fs.mkdirSync(path.dirname(path.join(OUT, to)), { recursive: true }); fs.cpSync(path.join(ROOT, from), path.join(OUT, to), { recursive: true }); };
fs.rmSync(OUT, { recursive: true, force: true });
cp('public', '.');
cp('shared', 'shared');
for (const f of ['build/three.module.js', 'build/three.core.js', 'examples/jsm/objects/Sky.js', 'examples/jsm/utils/BufferGeometryUtils.js']) cp('node_modules/three/' + f, 'vendor/three/' + f);
cp('node_modules/@supabase/supabase-js/dist/umd/supabase.js', 'vendor/supabase.js');
// Adresse et clé PUBLIQUE du projet Supabase (utilisées seulement pour le temps réel multijoueur)
const cfg = {
  api: '',
  realtime: 'supabase',
  supabaseUrl: process.env.SUPABASE_URL || 'https://rzkrpwatjsupstgyhvxd.supabase.co',
  supabaseKey: process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_6exk2f79ief0SOBr_46ioQ_FuQBIoOB',
};
fs.writeFileSync(path.join(OUT, 'js/config.js'), `window.CORK = ${JSON.stringify(cfg)};\n`);
console.log('dist/ prêt (Supabase :', cfg.supabaseUrl + ')');
