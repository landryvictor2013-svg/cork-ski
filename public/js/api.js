// Client REST : toutes les données persistantes (profil, scores, achats) vivent sur le serveur.
const TOKEN_KEY = 'cork_token';
export const SERVER = ((window.CORK && window.CORK.api) || '').replace(/\/$/, '');
export const api = {
  token: localStorage.getItem(TOKEN_KEY),
  setToken(t) { this.token = t; if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); },
  async req(method, path, body) {
    const r = await fetch(SERVER + path, {
      method, headers: { 'Content-Type': 'application/json', ...(this.token ? { Authorization: 'Bearer ' + this.token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null; try { data = await r.json(); } catch { /* vide */ }
    if (!r.ok) { const e = new Error((data && data.error) || 'Erreur réseau (' + r.status + ')'); e.status = r.status; throw e; }
    return data;
  },
  get(p) { return this.req('GET', p); },
  post(p, b) { return this.req('POST', p, b || {}); },
};
