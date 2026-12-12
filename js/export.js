// Exports : image PNG (cartes de la galerie), CSV, sauvegarde JSON.
import { STAR_PATH } from './ui.js';

const stamp = () => new Date().toISOString().slice(0, 10);

// Partage natif (mobile) si possible, sinon téléchargement.
export async function deliver(file) {
  if (navigator.canShare?.({ files: [file] })) {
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
  const head = ['Nom', 'Collection', 'Note (/5)', 'Commentaire', 'Code-barres', 'Version alternative', 'Photo', 'Ajoutée le'];
  const lines = rows.map((r) => [
    r.name, r.series, r.rating || '', r.notes, r.barcode, r.alt_version ? 'oui' : '',
    r.image_url?.startsWith('data:') ? '' : r.image_url,
    (r.created_at || '').slice(0, 10),
  ].map(cell).join(';'));
  return new File(['﻿' + [head.map(cell).join(';'), ...lines].join('\r\n')],
    `collection-monster-${stamp()}.csv`, { type: 'text/csv' });
}

// ─── JSON (sauvegarde / ré-import) ───
const KEEP = ['name', 'series', 'rating', 'notes', 'barcode', 'alt_version', 'image_url', 'image_source', 'created_at'];
export function toJSON(rows) {
  const cans = rows.map((r) => Object.fromEntries(KEEP.map((k) => [k, r[k] ?? null])));
  return new File([JSON.stringify({ app: 'collection-monster', version: 2, exported_at: new Date().toISOString(), cans }, null, 2)],
    `collection-monster-${stamp()}.json`, { type: 'application/json' });
}

export async function parseImport(file) {
  let json;
  try { json = JSON.parse(await file.text()); } catch { throw new Error("Ce fichier n'est pas une sauvegarde valide."); }
  const list = Array.isArray(json) ? json : json.cans;
  if (!Array.isArray(list)) throw new Error('Fichier non reconnu.');
  return list.filter((c) => c && typeof c.name === 'string' && c.name.trim());
}

// ─── Image PNG : les cartes de la galerie, style bohème clair ───
const C = { bg: '#FBF8F3', card: '#FFFFFF', ink: '#4E3B2E', muted: '#6E5E50', terra: '#C08457', off: '#EADFD2', blob: '#E9DCCB', patch: 'rgba(230,211,188,.7)', olive: '#5E5A2E' };
const BLOB = new Path2D('M44.6,-58.3C57.3,-49.7,66.2,-35.1,70.1,-19.3C74,-3.5,72.9,13.5,65.7,27.4C58.5,41.3,45.2,52.2,30.2,59.6C15.2,67,-1.5,70.9,-18.4,67.6C-35.3,64.3,-52.4,53.8,-62.3,38.6C-72.2,23.4,-74.9,3.5,-70.3,-14.2C-65.7,-31.9,-53.8,-47.4,-38.9,-55.5C-24,-63.6,-6,-64.3,9.6,-62.6C25.2,-60.9,31.9,-66.9,44.6,-58.3Z');
const STAR = new Path2D(STAR_PATH);

function drawBlob(ctx, x, y, size, color, rot = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(size / 150, size / 150);
  ctx.fillStyle = color;
  ctx.fill(BLOB);
  ctx.restore();
}

function drawSprig(ctx, x, y, h, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  const k = h / 160;
  ctx.scale(k, k);
  ctx.strokeStyle = C.olive; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(30, 160); ctx.bezierCurveTo(27, 110, 34, 60, 30, 4); ctx.stroke();
  ctx.fillStyle = C.olive;
  for (let i = 0; i < 8; i++) {
    const left = i % 2 === 0, cx = left ? 21 : 39, cy = 150 - i * 17;
    ctx.beginPath(); ctx.ellipse(cx, cy, 5, 13, (left ? -35 : 35) * Math.PI / 180, 0, Math.PI * 2); ctx.fill();
  }
  ctx.beginPath(); ctx.ellipse(30, 8, 4.5, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function wrap(ctx, text, maxW, maxLines) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width <= maxW || !cur) cur = t;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    let last = lines.slice(maxLines - 1).join(' ');
    while (last.length > 1 && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1);
    return [...lines.slice(0, maxLines - 1), last + '…'];
  }
  return lines;
}

export async function toImage(rows, subtitle) {
  await Promise.all([
    document.fonts.load('700 60px "Dancing Script"'),
    document.fonts.load('600 18px Poppins'), document.fonts.load('500 12px Poppins'),
  ]).catch(() => {});
  const n = Math.max(rows.length, 1);
  const cols = n <= 4 ? 2 : n <= 12 ? 3 : n <= 40 ? 4 : 5;
  const CW = 300, CH = 150, GAP = 22, PAD = 48, HEAD = 150;
  const lines = Math.ceil(n / cols);
  const W = PAD * 2 + cols * CW + (cols - 1) * GAP;
  const H = PAD + HEAD + lines * CH + (lines - 1) * GAP + PAD + 40;

  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const font = (w, s, fam = 'Poppins, sans-serif') => `${w} ${s}px ${fam}`;

  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  // tache du bas
  const ph = Math.min(H * 0.35, 420);
  ctx.fillStyle = C.patch;
  ctx.beginPath();
  ctx.moveTo(0, H - ph * 0.58);
  ctx.bezierCurveTo(W * 0.31, H - ph * 0.8, W * 0.59, H - ph * 0.38, W, H - ph * 0.76);
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  // décor de l'en-tête
  drawBlob(ctx, W - 40, 40, 260, C.blob, 0.2);
  drawBlob(ctx, W - 180, 90, 80, C.terra, 0.5);
  drawSprig(ctx, W - 120, -10, 190, 0.3);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.ink;
  ctx.font = font(700, 64, '"Dancing Script", cursive');
  ctx.fillText('Ma collection', PAD, PAD + 60);
  ctx.fillStyle = C.muted;
  ctx.font = font(500, 16);
  ctx.letterSpacing = '4px';
  ctx.fillText(subtitle.toUpperCase(), PAD, PAD + 96);
  ctx.letterSpacing = '0px';

  rows.forEach((r, i) => {
    const x = PAD + (i % cols) * (CW + GAP);
    const y = PAD + HEAD + Math.floor(i / cols) * (CH + GAP);
    ctx.save();
    ctx.shadowColor = 'rgba(120,90,60,.10)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5;
    ctx.beginPath(); ctx.roundRect(x, y, CW, CH, 28); ctx.fillStyle = C.card; ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x, y, CW, CH, 28); ctx.clip();
    drawBlob(ctx, x + CW - 10, y + 10, 110, C.blob, i);
    ctx.restore();

    ctx.fillStyle = C.muted; ctx.font = font(500, 13); ctx.letterSpacing = '3px';
    ctx.fillText(String(r.series || '').toUpperCase().slice(0, 22), x + 22, y + 36);
    ctx.letterSpacing = '0px';
    ctx.fillStyle = C.ink; ctx.font = font(600, 20);
    wrap(ctx, r.name, CW - 60, 2).forEach((l, k) => ctx.fillText(l, x + 22, y + 66 + k * 26));
    for (let s = 0; s < 5; s++) {
      ctx.save();
      ctx.translate(x + 20 + s * 22, y + CH - 38);
      ctx.scale(0.8, 0.8);
      ctx.fillStyle = s < r.rating ? C.terra : C.off;
      ctx.fill(STAR);
      ctx.restore();
    }
    if (r.alt_version) {
      ctx.fillStyle = C.muted; ctx.font = font(400, 12);
      ctx.fillText('version alt.', x + CW - 92, y + CH - 22);
    }
  });

  ctx.fillStyle = C.muted; ctx.font = font(500, 14);
  ctx.fillText(`Collection Monster · ${new Date().toLocaleDateString('fr-FR')}`, PAD, H - PAD + 10);

  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  return new File([blob], `collection-monster-${stamp()}.png`, { type: 'image/png' });
}
