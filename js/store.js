// Couche de données : Supabase si configuré, sinon stockage local (mode démo).
import { SUPABASE_URL, SUPABASE_ANON_KEY, STORAGE_BUCKET } from './config.js';

const CACHE_KEY = 'mc_cache_rows';
const LOCAL_KEY = 'mc_local_cans';

const FIELDS = ['name', 'series', 'rating', 'notes', 'image_url', 'image_path', 'image_source', 'barcode', 'alt_version', 'created_at'];

function clean(can) {
  const out = {};
  for (const f of FIELDS) if (can[f] !== undefined) out[f] = can[f];
  out.name = String(out.name ?? '').trim();
  out.series = String(out.series ?? '').trim() || 'Original';
  out.rating = Math.max(0, Math.min(5, Math.round(Number(out.rating) || 0)));
  out.notes = out.notes ? String(out.notes).trim() || null : null;
  if ('barcode' in out) out.barcode = String(out.barcode ?? '').replace(/\D/g, '') || null;
  if ('alt_version' in out) out.alt_version = Boolean(out.alt_version);
  if ('image_source' in out && !['off', 'perso'].includes(out.image_source)) out.image_source = null;
  if (!out.image_url) { out.image_url = null; out.image_path = null; }
  return out;
}

export const blobToDataURL = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));

export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && window.supabase);

// ───────────────────────── Supabase ─────────────────────────
class SupabaseStore {
  mode = 'supabase';
  user = null;

  constructor() {
    this.sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }

  get canEdit() { return !!this.user; }

  async init() {
    const { data } = await this.sb.auth.getSession();
    this.user = data.session?.user ?? null;
  }

  onAuthChange(cb) {
    this.sb.auth.onAuthStateChange((_evt, session) => {
      const before = this.user?.id;
      this.user = session?.user ?? null;
      if (before !== this.user?.id) cb(this.user);
    });
  }

  async signIn(email, password) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }

  async signOut() { await this.sb.auth.signOut(); }

  async list() {
    try {
      const { data, error } = await this.sb.from('cans').select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch { /* quota */ }
      return { rows: data, offline: false };
    } catch (err) {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) return { rows: JSON.parse(cached), offline: true };
      throw err;
    }
  }

  async uploadImage(blob) {
    const ext = ({ 'image/webp': 'webp', 'image/png': 'png' })[blob.type] || 'jpg';
    const path = `${this.user.id}/${uuid()}.${ext}`;
    const bucket = this.sb.storage.from(STORAGE_BUCKET);
    const { error } = await bucket.upload(path, blob, {
      contentType: blob.type || 'image/jpeg', cacheControl: '31536000', upsert: false,
    });
    if (error) throw error;
    return { image_url: bucket.getPublicUrl(path).data.publicUrl, image_path: path };
  }

  async save(can, imageBlob) {
    const payload = clean(can);
    // Une image en data URL (import depuis le mode démo) est envoyée dans le Storage.
    if (!imageBlob && payload.image_url?.startsWith('data:')) {
      imageBlob = await (await fetch(payload.image_url)).blob();
    }
    if (imageBlob) Object.assign(payload, await this.uploadImage(imageBlob), { image_source: 'perso' });

    const q = can.id
      ? this.sb.from('cans').update(payload).eq('id', can.id)
      : this.sb.from('cans').insert(payload);
    const { data, error } = await q.select().single();
    if (error) throw error;
    // L'ancienne photo perso n'est plus utilisée : on la supprime du Storage.
    if (can._prevPath && can._prevPath !== data.image_path) {
      this.sb.storage.from(STORAGE_BUCKET).remove([can._prevPath]);
    }
    return data;
  }

  async remove(can) {
    const { error } = await this.sb.from('cans').delete().eq('id', can.id);
    if (error) throw error;
    if (can.image_path) await this.sb.storage.from(STORAGE_BUCKET).remove([can.image_path]);
  }
}

// ─────────────────────── Local (démo) ───────────────────────
class LocalStore {
  mode = 'local';
  user = { email: 'démo' };
  get canEdit() { return true; }
  async init() {}
  onAuthChange() {}
  async signIn() { throw new Error('Configure Supabase dans js/config.js pour activer la connexion.'); }
  async signOut() {}

  read() { try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || []; } catch { return []; } }
  write(rows) {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(rows)); }
    catch { throw new Error('Stockage du navigateur plein : configure Supabase pour stocker plus de canettes.'); }
  }

  async list() {
    return { rows: this.read().sort((a, b) => b.created_at.localeCompare(a.created_at)), offline: false };
  }

  async save(can, imageBlob) {
    const rows = this.read();
    const payload = clean(can);
    if (imageBlob) Object.assign(payload, { image_url: await blobToDataURL(imageBlob), image_source: 'perso' });
    const now = new Date().toISOString();
    if (can.id) {
      const i = rows.findIndex((r) => r.id === can.id);
      rows[i] = { ...rows[i], ...payload, updated_at: now };
      this.write(rows);
      return rows[i];
    }
    const row = { id: uuid(), ...payload, created_at: now, updated_at: now };
    rows.push(row);
    this.write(rows);
    return row;
  }

  async remove(can) { this.write(this.read().filter((r) => r.id !== can.id)); }
}

export function createStore() {
  return isConfigured ? new SupabaseStore() : new LocalStore();
}
