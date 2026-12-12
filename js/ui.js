// Petits utilitaires d'affichage partagés.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const STAR_PATH = 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z';

export function starsHTML(rating, { size = 14 } = {}) {
  let out = '';
  for (let i = 1; i <= 5; i++) {
    out += `<svg class="star ${i <= rating ? 'on' : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"/></svg>`;
  }
  return `<span class="stars" role="img" aria-label="${rating} sur 5">${out}</span>`;
}

// Couleur stable par série (pour les badges et les vignettes de remplacement).
const KNOWN = {
  original: 140, ultra: 200, juice: 330, rehab: 40, java: 25,
  reserve: 0, 'zero sugar': 190, nitro: 260, hydro: 175,
};
export function seriesHue(series) {
  const key = String(series || '').toLowerCase();
  if (key in KNOWN) return KNOWN[key];
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

// Vignette SVG quand une canette n'a pas encore de photo.
export function placeholderSVG(can) {
  const h = seriesHue(can.series);
  const initials = esc((can.name || '?').trim().slice(0, 2).toUpperCase());
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
  <defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="hsl(${h} 70% 30%)"/><stop offset=".5" stop-color="hsl(${h} 80% 55%)"/><stop offset="1" stop-color="hsl(${h} 70% 28%)"/></linearGradient></defs>
  <rect width="300" height="300" fill="#f4f4f6"/>
  <rect x="105" y="40" width="90" height="220" rx="16" fill="url(#g)"/>
  <rect x="112" y="32" width="76" height="14" rx="6" fill="#b9bcc4"/>
  <text x="150" y="165" font-family="system-ui,sans-serif" font-size="34" font-weight="800" fill="#fff" text-anchor="middle">${initials}</text>
</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export const imageSrc = (can) => can.image_url || placeholderSVG(can);

// Redimensionne une photo avant envoi (≈ 800 px, WebP ou JPEG).
export async function resizeImage(file, max = 800) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const toBlob = (type) => new Promise((r) => canvas.toBlob(r, type, 0.86));
  let blob = await toBlob('image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg');
  return blob;
}

let toastTimer;
export function toast(msg, kind = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 3200);
}

// Transforme une URL d'image en data URL (pour les exports autonomes).
export async function inlineImage(src) {
  if (!src || src.startsWith('data:')) return src;
  try {
    const res = await fetch(src, { mode: 'cors', credentials: 'omit' });
    if (!res.ok) throw new Error(res.status);
    const blob = await res.blob();
    return await new Promise((ok, ko) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = ko;
      r.readAsDataURL(blob);
    });
  } catch {
    return src; // l'image restera chargée depuis son adresse d'origine
  }
}
