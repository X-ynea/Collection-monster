// Petits utilitaires d'affichage partagés.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Texte sans accents ni majuscules (recherche, comparaison de noms).
export const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export const plural = (n, w, ws = w + 's') => `${n} ${n > 1 ? ws : w}`;

export const STAR_PATH = 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z';

export function starsHTML(rating, size = 12) {
  let out = '';
  for (let i = 1; i <= 5; i++) {
    out += `<svg class="${i <= rating ? 'on' : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"/></svg>`;
  }
  return `<span class="stars" role="img" aria-label="${rating ? `${rating} sur 5` : 'Pas encore notée'}">${out}</span>`;
}

// ───── Décor bohème : formes organiques et branches d'olivier ─────
const BLOBS = [
  'M44.6,-58.3C57.3,-49.7,66.2,-35.1,70.1,-19.3C74,-3.5,72.9,13.5,65.7,27.4C58.5,41.3,45.2,52.2,30.2,59.6C15.2,67,-1.5,70.9,-18.4,67.6C-35.3,64.3,-52.4,53.8,-62.3,38.6C-72.2,23.4,-74.9,3.5,-70.3,-14.2C-65.7,-31.9,-53.8,-47.4,-38.9,-55.5C-24,-63.6,-6,-64.3,9.6,-62.6C25.2,-60.9,31.9,-66.9,44.6,-58.3Z',
  'M39.9,-51.9C50.6,-41.2,57.2,-27.2,61.3,-11.6C65.4,4,67,21.2,59.6,33.4C52.2,45.6,35.8,52.8,19.1,58.7C2.4,64.6,-14.6,69.2,-29.4,64.3C-44.2,59.4,-56.8,45,-63.5,28.3C-70.2,11.6,-71,-7.4,-63.7,-22.1C-56.4,-36.8,-41,-47.2,-26.1,-56.8C-11.2,-66.4,3.2,-75.2,16.4,-72.1C29.6,-69,29.2,-62.6,39.9,-51.9Z',
];

export function blob(size, style, cls = 'b1', shape = 0, rot = 0) {
  return `<svg class="deco" width="${size}" height="${size}" viewBox="0 0 200 200" aria-hidden="true" style="${style};transform:rotate(${rot}deg)"><path class="${cls}" d="${BLOBS[shape]}" transform="translate(100 100)"/></svg>`;
}

const SPRIG_INNER = (() => {
  let s = '<path class="stem" d="M30 160 C27 110 34 60 30 4"/>';
  for (let i = 0; i < 8; i++) {
    const y = 150 - i * 17;
    const left = i % 2 === 0;
    s += `<ellipse class="leaf" cx="${left ? 21 : 39}" cy="${y}" rx="5" ry="13" transform="rotate(${left ? -35 : 35} ${left ? 21 : 39} ${y})"/>`;
  }
  return s + '<ellipse class="leaf" cx="30" cy="8" rx="4.5" ry="10"/>';
})();

export function sprig(h, style, rot = 0) {
  const w = Math.round(h * 60 / 160);
  return `<svg class="deco" width="${w}" height="${h}" viewBox="0 0 60 160" aria-hidden="true" style="${style};transform:rotate(${rot}deg)">${SPRIG_INNER}</svg>`;
}

export const headDeco = () =>
  blob(170, 'right:-50px;top:-40px', 'b1', 0, 10)
  + blob(70, 'right:70px;top:30px', 'bt', 1)
  + sprig(150, 'right:26px;top:6px', 18);

export const smallHeadDeco = () =>
  blob(150, 'right:-60px;top:-50px', 'b1', 0, 10) + sprig(110, 'right:8px;top:-10px', 24);

// Décor d'une carte, choisi de façon stable à partir de l'identifiant.
export function cardDeco(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const cls = ['b1', 'b3', 'b2'][h % 3];
  const out = blob(96, 'right:-38px;top:-40px', cls, h % 2, (h % 4) * 40);
  return h % 3 === 0 ? out + sprig(56, 'right:8px;top:2px', -15) : out;
}

export const CAN_ICON = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M8 3h8M7 5h10l-1 2v11l1 2H7l1-2V7z"/></svg>';

// Redimensionne une photo avant envoi (≈ 900 px, WebP ou JPEG).
export async function resizeImage(file, max = 900) {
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
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 3400);
}

export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
