// Exports : image (collage), page HTML autonome, CSV, JSON.
import { esc, imageSrc, placeholderSVG, seriesHue, inlineImage } from './ui.js';

const stamp = () => new Date().toISOString().slice(0, 10);

// Partage natif (mobile) si possible, sinon téléchargement.
export async function deliver(file, { preferShare = true } = {}) {
  if (preferShare && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}

// ─── CSV (séparateur « ; » + BOM pour Excel en français) ───
export function toCSV(rows) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Nom', 'Série', 'Note (/5)', 'Notes', 'Image', 'Ajoutée le'];
  const lines = rows.map((r) => [
    r.name, r.series, r.rating, r.notes,
    r.image_url?.startsWith('data:') ? '' : r.image_url,
    (r.created_at || '').slice(0, 10),
  ].map(cell).join(';'));
  return new File(['﻿' + [head.map(cell).join(';'), ...lines].join('\r\n')],
    `collection-monster-${stamp()}.csv`, { type: 'text/csv' });
}

// ─── JSON (sauvegarde / ré-import) ───
export function toJSON(rows) {
  const data = rows.map(({ name, series, rating, notes, image_url, created_at }) =>
    ({ name, series, rating, notes, image_url, created_at }));
  return new File([JSON.stringify({ app: 'collection-monster', version: 1, exported_at: new Date().toISOString(), cans: data }, null, 2)],
    `collection-monster-${stamp()}.json`, { type: 'application/json' });
}

export async function parseImport(file) {
  const json = JSON.parse(await file.text());
  const list = Array.isArray(json) ? json : json.cans;
  if (!Array.isArray(list)) throw new Error('Fichier non reconnu.');
  return list.filter((c) => c && c.name);
}

// ─── Page HTML autonome (images intégrées, recherche incluse) ───
export async function toHTML(rows, title, onProgress) {
  const images = [];
  for (let i = 0; i < rows.length; i++) {
    images.push(await inlineImage(imageSrc(rows[i])));
    onProgress?.(i + 1, rows.length);
  }
  const cards = rows.map((r, i) => `
<article class="c" data-q="${esc((r.name + ' ' + r.series).toLowerCase())}">
  <div class="i"><img src="${images[i]}" alt="${esc(r.name)}" loading="lazy"></div>
  <div class="b"><h3>${esc(r.name)}</h3>
  <span class="s" style="--h:${seriesHue(r.series)}">${esc(r.series)}</span>
  <div class="r">${'<b>★</b>'.repeat(r.rating)}${'<i>★</i>'.repeat(5 - r.rating)}</div>
  ${r.notes ? `<p>${esc(r.notes)}</p>` : ''}</div>
</article>`).join('');

  const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#121214;color:#f2f2f5;padding:20px}
h1{margin:0 0 4px;font-size:1.6rem}.sub{color:#9a9aa5;margin:0 0 16px}
input{width:100%;max-width:420px;padding:10px 14px;border-radius:10px;border:1px solid #2e2e35;background:#1c1c20;color:inherit;font-size:1rem;margin-bottom:18px}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px}
.c{background:#1c1c20;border:1px solid #2a2a30;border-radius:14px;overflow:hidden}
.i{aspect-ratio:1;background:#fff;display:flex;align-items:center;justify-content:center}.i img{width:100%;height:100%;object-fit:contain}
.b{padding:12px 14px 14px}h3{margin:0 0 8px;font-size:1rem}
.s{display:inline-block;font-size:.75rem;padding:2px 8px;border-radius:99px;background:hsl(var(--h) 60% 22%);color:hsl(var(--h) 90% 78%);margin-bottom:8px}
.r{display:inline-block;background:#2a2a31;border-radius:8px;padding:2px 8px;letter-spacing:2px}.r b{color:#b388ff}.r i{color:#4a4a55;font-style:normal}
p{color:#b4b4bd;font-size:.85rem;margin:8px 0 0}
</style></head><body>
<h1>${esc(title)}</h1><p class="sub">${rows.length} canette${rows.length > 1 ? 's' : ''} · exporté le ${new Date().toLocaleDateString('fr-FR')}</p>
<input type="search" placeholder="Rechercher…" oninput="var q=this.value.toLowerCase();document.querySelectorAll('.c').forEach(function(c){c.style.display=c.dataset.q.indexOf(q)>-1?'':'none'})">
<main class="g">${cards}</main>
</body></html>`;
  return new File([html], `collection-monster-${stamp()}.html`, { type: 'text/html' });
}

// ─── Image PNG (collage de cartes, pratique pour WhatsApp, etc.) ───
function loadImg(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const t = setTimeout(() => resolve(null), 12_000);
    img.onload = () => { clearTimeout(t); resolve(img); };
    img.onerror = () => { clearTimeout(t); resolve(null); };
    img.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

function fitText(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

export async function toImage(rows, title, onProgress) {
  const n = Math.max(rows.length, 1);
  const cols = Math.max(2, Math.min(8, Math.ceil(Math.sqrt(n * 0.8))));
  const rowsCount = Math.ceil(n / cols);
  const CW = 260, IMG = 260, TXT = 96, GAP = 18, PAD = 32, HEAD = 96;
  const W = PAD * 2 + cols * CW + (cols - 1) * GAP;
  const H = PAD * 2 + HEAD + rowsCount * (IMG + TXT) + (rowsCount - 1) * GAP + 30;

  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const font = (w, s) => `${w} ${s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

  ctx.fillStyle = '#121214';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#f2f2f5';
  ctx.font = font(800, 34);
  ctx.textBaseline = 'top';
  ctx.fillText(title, PAD, PAD);
  ctx.fillStyle = '#9a9aa5';
  ctx.font = font(500, 18);
  ctx.fillText(`${rows.length} canette${rows.length > 1 ? 's' : ''} · ${new Date().toLocaleDateString('fr-FR')}`, PAD, PAD + 46);

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const x = PAD + (i % cols) * (CW + GAP);
    const y = PAD + HEAD + Math.floor(i / cols) * (IMG + TXT + GAP);

    ctx.save();
    roundRect(ctx, x, y, CW, IMG + TXT, 14);
    ctx.fillStyle = '#1c1c20';
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, CW, IMG);
    const img = (await loadImg(imageSrc(r))) || (await loadImg(placeholderSVG(r)));
    if (img) {
      const s = Math.min(IMG / img.naturalWidth, IMG / img.naturalHeight);
      const w = img.naturalWidth * s, h = img.naturalHeight * s;
      ctx.drawImage(img, x + (CW - w) / 2, y + (IMG - h) / 2, w, h);
    }
    ctx.restore();

    ctx.fillStyle = '#f2f2f5';
    ctx.font = font(700, 18);
    ctx.fillText(fitText(ctx, r.name, CW - 28), x + 14, y + IMG + 14);
    ctx.font = font(500, 13);
    const hue = seriesHue(r.series);
    const label = fitText(ctx, r.series, CW / 2);
    const lw = ctx.measureText(label).width + 16;
    roundRect(ctx, x + 14, y + IMG + 44, lw, 22, 11);
    ctx.fillStyle = `hsl(${hue} 60% 22%)`;
    ctx.fill();
    ctx.fillStyle = `hsl(${hue} 90% 78%)`;
    ctx.fillText(label, x + 22, y + IMG + 48);

    ctx.font = font(400, 18);
    for (let s = 0; s < 5; s++) {
      ctx.fillStyle = s < r.rating ? '#b388ff' : '#4a4a55';
      ctx.fillText('★', x + CW - 14 - (5 - s) * 19, y + IMG + 45);
    }
    onProgress?.(i + 1, rows.length);
  }

  ctx.fillStyle = '#5c5c66';
  ctx.font = font(500, 14);
  ctx.fillText('Collection Monster', PAD, H - PAD - 4);

  let blob;
  try {
    blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  } catch {
    throw new Error("Certaines images bloquent l'export (hébergées sur un autre site). Utilise plutôt l'export HTML.");
  }
  return new File([blob], `collection-monster-${stamp()}.png`, { type: 'image/png' });
}
