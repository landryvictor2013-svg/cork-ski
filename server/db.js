// Accès base Postgres : Supabase (en ligne, via postgres.js) ou PGlite (Postgres embarqué, en local/tests).
// Les requêtes utilisent des "?" convertis en $1, $2…
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS players (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, pass_hash TEXT NOT NULL, salt TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'FR', avatar TEXT NOT NULL DEFAULT '{}', created BIGINT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0, coins INTEGER NOT NULL DEFAULT 0, owned TEXT NOT NULL DEFAULT '[]', equip TEXT NOT NULL DEFAULT '{}',
  stats TEXT NOT NULL DEFAULT '{}', achievements TEXT NOT NULL DEFAULT '[]'
);
CREATE UNIQUE INDEX IF NOT EXISTS players_name ON players (lower(name));
CREATE INDEX IF NOT EXISTS players_country ON players (country);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE, created BIGINT NOT NULL, last_seen BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS run_tokens (id TEXT PRIMARY KEY, player_id INTEGER NOT NULL, track TEXT NOT NULL, mode TEXT NOT NULL, room TEXT, started BIGINT NOT NULL, used INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS run_tokens_player ON run_tokens (player_id, started);
CREATE TABLE IF NOT EXISTS runs (id SERIAL PRIMARY KEY, player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE, track TEXT NOT NULL, mode TEXT NOT NULL, score INTEGER NOT NULL, time_ms INTEGER, at BIGINT NOT NULL, summary TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS runs_track_at ON runs (track, at);
CREATE TABLE IF NOT EXISTS best (track TEXT NOT NULL, board TEXT NOT NULL, player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE, value INTEGER NOT NULL, at BIGINT NOT NULL, run_id INTEGER NOT NULL, PRIMARY KEY (track, board, player_id));
CREATE INDEX IF NOT EXISTS best_rank ON best (track, board, value DESC, at ASC);
CREATE TABLE IF NOT EXISTS friends (player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE, friend_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE, created BIGINT NOT NULL, PRIMARY KEY (player_id, friend_id));
CREATE TABLE IF NOT EXISTS challenge_progress (player_id INTEGER NOT NULL, day TEXT NOT NULL, idx INTEGER NOT NULL, progress INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (player_id, day, idx));
CREATE TABLE IF NOT EXISTS ghosts (track TEXT NOT NULL, player_id INTEGER NOT NULL, time_ms INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (track, player_id));
CREATE TABLE IF NOT EXISTS mp_runs (room TEXT NOT NULL, round INTEGER NOT NULL, player_id INTEGER NOT NULL, score INTEGER NOT NULL, time_ms INTEGER, at BIGINT NOT NULL, PRIMARY KEY (room, round, player_id));
CREATE TABLE IF NOT EXISTS mp_rounds (room TEXT NOT NULL, round INTEGER NOT NULL, results TEXT NOT NULL, at BIGINT NOT NULL, PRIMARY KEY (room, round));
CREATE TABLE IF NOT EXISTS hits (k TEXT PRIMARY KEY, n INTEGER NOT NULL, t BIGINT NOT NULL);
`;
// Sécurité Supabase : ces tables ne sont accessibles qu'au serveur (jamais avec la clé publique).
const RLS = ['players', 'sessions', 'run_tokens', 'runs', 'best', 'friends', 'challenge_progress', 'ghosts', 'mp_runs', 'mp_rounds', 'hits'].map((t) => `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`).join('\n');

const toPg = (sql) => { let i = 0; return sql.replace(/\?/g, () => '$' + ++i); };
const fix = (rows) => rows.map((r) => { for (const k in r) if (typeof r[k] === 'bigint') r[k] = Number(r[k]); return r; });

function wrap(exec, begin) {
  const q = async (sql, params = []) => fix(await exec(toPg(sql), params));
  return { q, one: async (sql, p) => (await q(sql, p))[0], tx: (fn) => begin((ex) => fn(wrap(ex, null))) };
}

export async function openPglite(dir) {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = new PGlite(dir);
  await pg.exec(SCHEMA);
  const exec = async (sql, p) => (await pg.query(sql, p)).rows;
  return wrap(exec, (fn) => pg.transaction((tx) => fn(async (sql, p) => (await tx.query(sql, p)).rows)));
}

let pgPromise = null;
export function openPostgres(url) {
  if (!pgPromise) pgPromise = (async () => {
    const postgres = (await import('postgres')).default;
    const sql = postgres(url, { prepare: false, max: +process.env.PG_MAX || 3, idle_timeout: 20, connect_timeout: 10, ssl: /sslmode=disable|@(localhost|127\.0\.0\.1)[:/]/.test(url) ? false : 'require', types: { bigint: { to: 20, from: [20], parse: (v) => Number(v), serialize: (v) => String(v) } }, onnotice: () => {} });
    await sql.unsafe(SCHEMA + RLS);
    const exec = (s, p) => sql.unsafe(s, p);
    return wrap(exec, (fn) => sql.begin((tx) => fn((s, p) => tx.unsafe(s, p))));
  })().catch((e) => { pgPromise = null; throw e; });
  return pgPromise;
}
