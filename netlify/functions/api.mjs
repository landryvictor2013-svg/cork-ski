// API du jeu sur Netlify (base Postgres Supabase). Variable d'environnement requise : DATABASE_URL
import { openPostgres } from '../../server/db.js';
import { createApi } from '../../server/core.js';

const api = createApi(() => {
  if (!process.env.DATABASE_URL) throw Object.assign(new Error('DATABASE_URL manquant'), { code: 500 });
  return openPostgres(process.env.DATABASE_URL);
});

export default async (req) => {
  const url = new URL(req.url);
  let body = {};
  if (req.method === 'POST') { try { body = await req.json(); } catch { /* vide */ } }
  const headers = Object.fromEntries(req.headers);
  const ip = req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for') || '';
  if (!process.env.DATABASE_URL) return Response.json({ error: 'Serveur non configuré : ajoutez DATABASE_URL dans Netlify (voir DEPLOIEMENT.md)' }, { status: 500 });
  const r = await api(req.method, url.pathname, headers, body, ip.split(',')[0].trim(), url.searchParams);
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
};
export const config = { path: '/api/*' };
