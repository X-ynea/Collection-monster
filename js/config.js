// ─────────────────────────────────────────────────────────────
//  Configuration Supabase
//  Récupère ces valeurs dans ton projet Supabase :
//  Project Settings → API → "Project URL" et la clé "anon" / "publishable".
//  La clé publique est faite pour être exposée côté navigateur : la sécurité
//  est assurée par les règles RLS définies dans supabase/schema.sql.
//
//  Tant que ces valeurs ne sont pas renseignées, l'appli tourne en
//  « mode démo » : les données restent dans le navigateur (localStorage).
// ─────────────────────────────────────────────────────────────
export const SUPABASE_URL = 'https://txfphenlsewyidhdrqqg.supabase.co';        // ex. 'https://abcdefgh.supabase.co'
export const SUPABASE_ANON_KEY = 'sb_publishable_j7A-jRJaDRw-bl9onsUUzQ_Qhgqotqj';   // ex. 'eyJhbGciOi...' ou 'sb_publishable_...'
export const STORAGE_BUCKET = 'cans';

// Collections proposées dans le formulaire (le bouton « + Nouvelle » permet d'en créer d'autres).
export const DEFAULT_SERIES = [
  'Original', 'Ultra', 'Juice', 'Rehab', 'Java', 'Reserve',
  'Zero Sugar', 'Nitro', 'Hydro', 'Éditions limitées',
];
