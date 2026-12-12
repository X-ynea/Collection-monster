// Open Food Facts : recherche par code-barres ou par nom (photos libres CC BY-SA).
const API = 'https://world.openfoodfacts.org';
const FIELDS = 'code,product_name,product_name_fr,brands,image_front_url,image_front_small_url,image_url';

const pickName = (p) => (p.product_name_fr || p.product_name || '').trim();

function toResult(p) {
  return {
    barcode: String(p.code || ''),
    rawName: pickName(p),
    image: p.image_front_url || p.image_url || null,
    thumb: p.image_front_small_url || p.image_front_url || p.image_url || null,
  };
}

// Open Food Facts répond parfois 503 quand il est chargé : on réessaie deux fois.
async function getJSON(url, signal, tries = 3) {
  for (let i = 1; ; i++) {
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (res.ok) return res.json();
    if (res.status < 500 || i >= tries) throw new Error(`Open Food Facts ne répond pas (${res.status}), réessaie.`);
    await new Promise((r) => setTimeout(r, 600 * i));
  }
}

export const isBarcode = (s) => /^\d{8,14}$/.test(String(s).replace(/\s/g, ''));

export async function lookupBarcode(code, signal) {
  code = String(code).replace(/\D/g, '');
  const data = await getJSON(`${API}/api/v2/product/${code}?fields=${FIELDS}`, signal);
  if (data.status !== 1 || !data.product) return null;
  return toResult({ code, ...data.product });
}

// La recherche texte d'Open Food Facts est réservée aux comptes connectés :
// on télécharge donc une fois le catalogue des produits Monster (≈ 500),
// gardé une semaine dans le navigateur, et on cherche dedans.
const CAT_KEY = 'mc_off_catalog_v1';
const CAT_TTL = 7 * 24 * 3600 * 1000;
let catalogPromise = null;

function readCatalog() {
  try { return JSON.parse(localStorage.getItem(CAT_KEY)); } catch { return null; }
}

async function fetchCatalog() {
  const items = new Map();
  for (let page = 1; page <= 20; page++) {
    const data = await getJSON(`${API}/api/v2/search?brands_tags=monster&page_size=100&page=${page}&fields=${FIELDS}`, undefined, 4);
    for (const p of data.products || []) if (p.code && pickName(p)) items.set(String(p.code), toResult(p));
    if (page * 100 >= (data.count || 0)) break;
  }
  const cat = { at: Date.now(), items: [...items.values()] };
  try { localStorage.setItem(CAT_KEY, JSON.stringify(cat)); } catch { /* stockage plein */ }
  return cat.items;
}

export function loadCatalog() {
  const cached = readCatalog();
  if (cached && Date.now() - cached.at < CAT_TTL) return Promise.resolve(cached.items);
  catalogPromise ??= fetchCatalog()
    .catch((e) => { if (cached) return cached.items; throw e; })
    .finally(() => { catalogPromise = null; });
  return catalogPromise;
}

const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export async function searchByName(q) {
  const items = await loadCatalog();
  const words = plain(q).replace(/\bmonster\b/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return [];
  return items
    .filter((r) => { const n = plain(r.rawName); return words.every((w) => n.includes(w)); })
    .sort((a, b) => Number(!!b.image) - Number(!!a.image) || a.rawName.length - b.rawName.length)
    .slice(0, 30);
}

// « Monster Energy Rehab Tea + Lemonade » → « Rehab Tea + Lemonade »
export function cleanName(raw) {
  let s = String(raw || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(monster\s+energy|monster)\s+/i, '').replace(/\s+energy\s+drink$/i, '').trim();
  if (!s) return String(raw || '').trim();
  return s.replace(/(^|[\s+(-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
}

// Devine la collection à partir du nom du produit.
const SERIES_RULES = [
  ['Rehab', /rehab/i],
  ['Juice', /juice|pipeline|mango loco|khaotic|pacific punch|papillon|aussie|monarch|rio punch|bad apple/i],
  ['Ultra', /ultra|zero ultra|white|paradise|fiesta|rosa|sunrise|violet|peachy keen|strawberry dreams|gold/i],
  ['Reserve', /reserve/i],
  ['Nitro', /nitro/i],
  ['Java', /java|caf[eé]/i],
  ['Zero Sugar', /zero sugar|sans sucre/i],
  ['Hydro', /hydro/i],
];
export function guessSeries(name) {
  for (const [s, re] of SERIES_RULES) if (re.test(name)) return s;
  return '';
}
