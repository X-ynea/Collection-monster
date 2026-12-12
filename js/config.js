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
export const SUPABASE_URL = '';        // ex. 'https://abcdefgh.supabase.co'
export const SUPABASE_ANON_KEY = '';   // ex. 'eyJhbGciOi...' ou 'sb_publishable_...'
export const STORAGE_BUCKET = 'cans';

// Séries proposées par défaut dans le formulaire (tu peux en saisir d'autres).
export const DEFAULT_SERIES = [
  'Original', 'Ultra', 'Juice', 'Rehab', 'Java', 'Reserve',
  'Zero Sugar', 'Nitro', 'Hydro', 'Éditions limitées',
];
