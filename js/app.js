import { createStore } from './store.js';
import { DEFAULT_SERIES } from './config.js';
import {
  esc, norm, plural, starsHTML, STAR_PATH, headDeco, smallHeadDeco, blob, sprig, cardDeco,
  CAN_ICON, resizeImage, toast, fmtDate,
} from './ui.js';
import { lookupBarcode, searchByName, loadCatalog, cleanName, guessSeries, isBarcode } from './off.js';
import { startScan } from './scanner.js';
import { takePhoto, lockPortrait, unlockOrientation } from './camera.js';
import { deliver, toCSV, toJSON, toImage, parseImport } from './export.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const store = createStore();

const state = {
  rows: [],
  loading: true,
  offline: false,
  q: '',
  series: '',
  note: '',
  sort: 'recent',
  view: null,
  galleryScroll: 0,
  inAppNav: 0,
};

// ═════════════════════════ Filtres ═════════════════════════
function filtered() {
  const q = norm(state.q.trim());
  const list = state.rows.filter((r) => {
    if (q && !norm(`${r.name} ${r.series} ${r.barcode || ''}`).includes(q)) return false;
    if (state.series && r.series !== state.series) return false;
    if (state.note) {
      if (state.note.endsWith('+')) { if (r.rating < parseInt(state.note, 10)) return false; }
      else if (r.rating !== Number(state.note)) return false;
    }
    return true;
  });
  const byName = (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
  const sorters = {
    recent: (a, b) => (b.created_at || '').localeCompare(a.created_at || ''),
    name: byName,
    rating: (a, b) => b.rating - a.rating || byName(a, b),
    series: (a, b) => a.series.localeCompare(b.series, 'fr') || byName(a, b),
  };
  return list.sort(sorters[state.sort] || sorters.recent);
}

const hasFilters = () => Boolean(state.q || state.series || state.note || state.sort !== 'recent');

function seriesCounts() {
  const m = new Map();
  for (const r of state.rows) m.set(r.series, (m.get(r.series) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'));
}

// Les filtres sont gardés dans l'adresse : un lien partagé garde les filtres.
function readURL() {
  const p = new URLSearchParams(location.search);
  state.q = p.get('q') || '';
  state.series = p.get('serie') || '';
  state.note = p.get('note') || '';
  state.sort = p.get('tri') || 'recent';
}
function filtersQuery() {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.series) p.set('serie', state.series);
  if (state.note) p.set('note', state.note);
  if (state.sort !== 'recent') p.set('tri', state.sort);
  const qs = p.toString();
  return qs ? `?${qs}` : '';
}
function writeURL() {
  history.replaceState(history.state, '', location.pathname + filtersQuery() + location.hash);
}

// ═════════════════════════ Doublons ═════════════════════════
const nameKey = (s) => norm(s).replace(/\b(monster|energy|drink)\b/g, '').replace(/[^a-z0-9]/g, '');

function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length];
}

// Cherche si la canette est déjà dans la collection (code-barres puis nom).
function findDuplicate({ barcode, name }, exceptId = null) {
  const others = state.rows.filter((r) => r.id !== exceptId);
  const key = nameKey(name);
  if (barcode) {
    const same = others.filter((r) => r.barcode === barcode);
    if (same.length) {
      const exact = same.find((r) => key && nameKey(r.name) === key);
      return exact ? { kind: 'same', can: exact } : { kind: 'barcode', can: same[0] };
    }
  }
  if (key) {
    const close = others.find((r) => {
      const k = nameKey(r.name);
      return k === key || (key.length >= 6 && lev(k, key) <= 2);
    });
    if (close) return { kind: 'name', can: close };
  }
  return null;
}

const DUPE_TEXT = {
  same: ["Tu l'as déjà !", 'Même code-barres et même nom'],
  barcode: ['Déjà scannée ?', 'Même code-barres, mais nom différent : peut-être une autre version ?'],
  name: ['Ça te dit quelque chose ?', 'Une canette au nom très proche existe déjà'],
};

let dupeResolve = null;
function askDuplicate(dupe) {
  const dlg = $('#dlg-dupe');
  const [title, sub] = DUPE_TEXT[dupe.kind];
  $('#dupe-title').textContent = title;
  $('#dupe-sub').textContent = sub;
  const c = dupe.can;
  $('#dupe-can').innerHTML = `
    <div class="thumb">${c.image_url ? `<img class="zoomable" src="${esc(c.image_url)}" alt="Voir la photo en grand">` : ''}</div>
    <div class="t">
      <small>${esc(c.series)} · dans ta collection</small>
      <b>${esc(c.name)}</b>
      ${starsHTML(c.rating)}
      <span>Ajoutée le ${esc(fmtDate(c.created_at))}${c.barcode ? ` · ${esc(c.barcode)}` : ''}</span>
    </div>`;
  dlg.dataset.canId = c.id;
  dlg.showModal();
  return new Promise((resolve) => { dupeResolve = resolve; });
}
function closeDuplicate(answer) {
  const dlg = $('#dlg-dupe');
  if (dlg.open) dlg.close();
  const r = dupeResolve;
  dupeResolve = null;
  r?.(answer);
}

// ═════════════════════════ Confirmation (style de l'appli) ═════════════════════════
function confirmSheet({ title, text = '', ok = 'Confirmer', cancel = 'Annuler', danger = false }) {
  const dlg = $('#dlg-confirm');
  $('#confirm-title').textContent = title;
  $('#confirm-text').textContent = text;
  $('#confirm-text').hidden = !text;
  const okBtn = $('#confirm-ok');
  okBtn.textContent = ok;
  okBtn.classList.toggle('danger', danger);
  $('#confirm-cancel').textContent = cancel;
  dlg.showModal();
  return new Promise((resolve) => {
    const ac = new AbortController();
    const done = (v) => { ac.abort(); if (dlg.open) dlg.close(); resolve(v); };
    okBtn.addEventListener('click', () => done(true), { signal: ac.signal });
    $('#confirm-cancel').addEventListener('click', () => done(false), { signal: ac.signal });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) done(false); }, { signal: ac.signal });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(false); }, { signal: ac.signal });
  });
}

// Photo en grand
function openLightbox(src) {
  if (!src) return;
  $('#lightbox-img').src = src;
  $('#dlg-photo').showModal();
}

// ═════════════════════════ Galerie ═════════════════════════
function cardHTML(r) {
  return `<a class="can-card" href="#/canette/${encodeURIComponent(r.id)}">
    ${cardDeco(r.id)}
    <span class="serie">${esc(r.series)}</span>
    <span class="name">${esc(r.name)}</span>
    ${starsHTML(r.rating)}
  </a>`;
}

function renderGallery() {
  const counts = seriesCounts();
  if (state.series && !counts.some(([s]) => s === state.series)) state.series = '';

  const chip = (label, n, value) => {
    const on = state.series === value;
    return `<button type="button" class="chip ${on ? 'active' : ''}" data-series="${esc(value)}" aria-pressed="${on}">${esc(label)}${n != null ? ` <span class="n">${n}</span>` : ''}</button>`;
  };
  $('#chips').innerHTML = state.rows.length
    ? chip('Toutes', null, '') + counts.map(([s, n]) => chip(s, n, s)).join('')
    : '';

  const list = filtered();
  const total = state.rows.length;
  $('#count').textContent = state.loading ? 'Chargement…'
    : list.length === total ? `${plural(total, 'canette')} Monster`
      : `${list.length} sur ${plural(total, 'canette')}`;
  $('#filters-dot').hidden = !(state.note || state.sort !== 'recent');
  $('#fab').hidden = !store.canEdit || state.view !== 'gallery';

  const grid = $('#grid');
  const empty = $('#empty');
  if (state.loading) {
    grid.innerHTML = '<div class="skeleton"></div>'.repeat(6);
    empty.hidden = true;
    return;
  }
  grid.innerHTML = list.map(cardHTML).join('');
  empty.hidden = list.length > 0;
  if (!total) {
    empty.innerHTML = `<p class="script">Ta collection est vide</p>
      <p>${store.canEdit ? 'Scanne ta première canette pour commencer.' : 'Aucune canette pour le moment.'}</p>
      ${store.canEdit ? '<a class="cta" href="#/ajout" style="max-width:280px">Ajouter ma première canette</a>' : ''}`;
  } else if (!list.length) {
    empty.innerHTML = `<p class="script">Aucune canette trouvée</p>
      <p>Essaie un autre mot ou une autre collection.</p>
      <button type="button" class="pill" data-action="clear-filters">Effacer les filtres</button>`;
  }
}

function renderBanner() {
  const b = $('#banner');
  let msg = '';
  if (store.mode === 'local') msg = 'Mode démo : tes canettes sont gardées dans ce navigateur. Configure Supabase (voir README) pour les retrouver partout.';
  else if (state.offline) msg = 'Hors ligne : voici la dernière version enregistrée de ta collection.';
  b.textContent = msg;
  b.hidden = !msg;
}

// ═════════════════════════ Fiche ═════════════════════════
function renderDetail(id) {
  const view = $('#view-detail');
  const can = state.rows.find((r) => String(r.id) === id);
  if (!can) {
    view.innerHTML = state.loading ? '' : `
      <div class="detail-head"><button type="button" class="round-btn" data-action="back" aria-label="Retour"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button></div>
      <div class="empty"><p class="script">Canette introuvable</p><p>Elle a peut-être été supprimée.</p></div>`;
    return;
  }
  const photo = can.image_url
    ? `<img class="zoomable" src="${esc(can.image_url)}" alt="${esc(can.name)}">`
    : CAN_ICON;
  const rows = [
    ['Collection', esc(can.series)],
    can.barcode && ['Code-barres', esc(can.barcode)],
    ['Ajoutée le', esc(fmtDate(can.created_at))],
    can.image_url && ['Photo', can.image_source === 'perso' ? 'Ta photo' : 'Open Food Facts'],
    can.alt_version && ['Version', 'Alternative'],
  ].filter(Boolean);
  const stars = Array.from({ length: 5 }, (_, i) => `<button type="button" class="${i < can.rating ? 'on' : ''}" data-rate="${i + 1}" aria-label="${i + 1} sur 5" ${store.canEdit ? '' : 'tabindex="-1"'}><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"/></svg></button>`).join('');

  view.innerHTML = `
    <div class="detail-head">
      <button type="button" class="round-btn" data-action="back" aria-label="Retour"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>
      <span class="eyebrow">${esc(can.series)}</span>
      ${store.canEdit
    ? `<a class="round-btn" href="#/modifier/${encodeURIComponent(can.id)}" aria-label="Modifier"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></a>`
    : '<span class="spacer"></span>'}
    </div>
    <div class="hero">
      ${blob(300, 'left:15px;top:10px', 'b1', 0)}
      ${blob(110, 'right:-5px;top:10px', 'bt', 1, 30)}
      ${blob(90, 'left:5px;top:220px', 'b2', 1, 120)}
      ${sprig(190, 'left:25px;top:30px', -25)}
      <div class="arch">${photo}</div>
    </div>
    <div class="detail-title">
      <h1 class="script">${esc(can.name)}</h1>
      <div class="stars-pick" id="detail-stars" role="group" aria-label="Note : ${can.rating} sur 5" ${store.canEdit ? '' : 'aria-disabled="true"'}>${stars}</div>
    </div>
    <dl class="card info">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    ${can.notes
    ? `<p class="card comment">${esc(can.notes)}</p>`
    : store.canEdit ? `<a class="card comment placeholder" href="#/modifier/${encodeURIComponent(can.id)}">Ajouter un commentaire sur cette canette…</a>` : ''}`;
  view.dataset.id = can.id;
}

async function quickRate(can, rating) {
  const before = can.rating;
  can.rating = rating === before ? 0 : rating;
  renderDetail(String(can.id));
  try {
    const saved = await store.save({ ...can });
    Object.assign(can, saved);
  } catch (e) {
    can.rating = before;
    renderDetail(String(can.id));
    toast(e.message || 'Note non enregistrée', 'error');
  }
}

// ═════════════════════════ Ajout / modification ═════════════════════════
let draft = null;
let stopScanFn = null;
let offAbort = null;

function newDraft(can = null) {
  return {
    id: can?.id ?? null,
    name: can?.name ?? '',
    nameAuto: false,
    series: can?.series ?? '',
    rating: can?.rating ?? 0,
    notes: can?.notes ?? '',
    alt_version: can?.alt_version ?? false,
    barcode: can?.barcode ?? null,
    image_url: can?.image_url ?? null,
    image_path: can?.image_path ?? null,
    image_source: can?.image_source ?? (can?.image_url ? 'off' : null),
    created_at: can?.created_at,
    prevPath: can?.image_path ?? null,
    blob: null,
    blobURL: null,
    off: null,          // résultat Open Food Facts choisi
    notFound: null,     // code-barres scanné mais absent d'Open Food Facts
    dupeAck: false,     // l'utilisateur a confirmé que c'est une autre version
    dirty: false,
  };
}

function openEdit(id) {
  const can = id ? state.rows.find((r) => String(r.id) === id) : null;
  if (id && !can) { if (!state.loading) location.replace('#/'); return; }
  if (!store.canEdit) { location.replace('#/reglages'); toast('Connecte-toi pour ajouter des canettes.'); return; }
  if (draft?.blobURL) URL.revokeObjectURL(draft.blobURL);
  draft = newDraft(can);
  $('#edit-title').textContent = can ? 'Modifier' : 'Nouvelle canette';
  $('#edit-submit').textContent = can ? 'Enregistrer' : 'Ajouter à ma collection';
  $('#edit-delete').hidden = !can;
  $('#lookup-zone').hidden = false;
  $('#off-q').value = '';
  $('#off-results').hidden = true;
  $('#f-name').value = draft.name;
  $('#f-name').classList.remove('invalid');
  $('#f-notes').value = draft.notes;
  $('#f-alt').checked = draft.alt_version;
  $('#f-series-new').hidden = true;
  $('#f-series-new').value = '';
  renderSeriesPicker();
  renderRatingPicker();
  renderPhotoCard();
  if (navigator.onLine) loadCatalog().catch(() => {}); // préchargement pour la recherche par nom
}

function renderSeriesPicker() {
  const known = [...new Set([...seriesCounts().map(([s]) => s), ...DEFAULT_SERIES])];
  if (draft.series && !known.includes(draft.series)) known.unshift(draft.series);
  $('#f-series-chips').innerHTML = known.map((s) =>
    `<button type="button" class="chip" role="radio" aria-checked="${draft.series === s}" data-pick-series="${esc(s)}">${esc(s)}</button>`).join('')
    + '<button type="button" class="chip dashed" data-pick-series="__new">+ Nouvelle</button>';
}

function renderRatingPicker() {
  $('#f-rating').innerHTML = Array.from({ length: 5 }, (_, i) =>
    `<button type="button" role="radio" aria-checked="${draft.rating === i + 1}" class="${i < draft.rating ? 'on' : ''}" data-rate="${i + 1}" aria-label="${i + 1} sur 5"><svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"/></svg></button>`).join('');
}

function renderPhotoCard() {
  const d = draft;
  const src = d.blobURL || d.image_url;
  let kicker = 'Photo';
  let desc = 'Scanne ou cherche ta canette pour récupérer sa photo, ou ajoute la tienne.';
  const actions = [];
  const myPhoto = (label = 'Ma photo') => `<button type="button" class="pill" data-photo="file"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>${label}</button>`;

  if (d.blob || (d.image_url && d.image_source === 'perso')) {
    kicker = 'Ta photo';
    desc = d.off ? `${d.off.rawName} · ${d.off.barcode}` : (d.barcode ? `Code-barres ${d.barcode}` : 'Photo prise avec ton téléphone');
    actions.push(myPhoto('Changer'));
    if (d.off?.image) actions.push('<button type="button" class="pill" data-photo="off">Photo Open Food Facts</button>');
    actions.push('<button type="button" class="pill" data-photo="none">Retirer</button>');
  } else if (d.off) {
    kicker = 'Trouvée sur Open Food Facts';
    desc = `${d.off.rawName} · ${d.off.barcode}${d.off.image ? '' : ' (pas de photo)'}`;
    if (d.off.image) actions.push(`<button type="button" class="pill ${d.image_url ? 'primary' : ''}" data-photo="off">${d.image_url ? '✓ Photo gardée' : 'Garder la photo'}</button>`);
    actions.push(myPhoto());
  } else if (d.image_url) {
    kicker = 'Photo Open Food Facts';
    desc = d.barcode ? `Code-barres ${d.barcode}` : '';
    actions.push(myPhoto(), '<button type="button" class="pill" data-photo="none">Retirer</button>');
  } else if (d.notFound) {
    kicker = 'Pas trouvée sur Open Food Facts';
    desc = `Code-barres ${d.notFound} · ajoute ta photo et son nom.`;
    actions.push(myPhoto());
  } else {
    actions.push(myPhoto());
  }
  $('#photo-card').innerHTML = `
    <div class="thumb ${src ? '' : 'empty'}">${src ? `<img class="zoomable" src="${esc(src)}" alt="Voir la photo en grand">` : CAN_ICON}</div>
    <div class="body">
      <span class="kicker">${esc(kicker)}</span>
      ${desc ? `<span class="desc">${esc(desc)}</span>` : ''}
      <div class="actions">${actions.join('')}</div>
    </div>`;
}

// Applique un produit Open Food Facts (scan ou recherche) au brouillon.
async function applyOffResult(res) {
  draft.off = res;
  draft.notFound = null;
  draft.barcode = res.barcode || draft.barcode;
  if (!draft.blob && draft.image_source !== 'perso') {
    draft.image_url = res.image;
    draft.image_source = res.image ? 'off' : null;
    draft.image_path = null;
  }
  const nameInput = $('#f-name');
  if (!nameInput.value.trim() || draft.nameAuto) {
    nameInput.value = cleanName(res.rawName);
    draft.nameAuto = true;
  }
  if (!draft.series) {
    draft.series = guessSeries(res.rawName);
    renderSeriesPicker();
  }
  draft.dirty = true;
  renderPhotoCard();
  if (!draft.id) await checkDuplicate();
}

async function checkDuplicate() {
  if (draft.dupeAck) return true;
  const dupe = findDuplicate({ barcode: draft.barcode, name: $('#f-name').value }, draft.id);
  if (!dupe) return true;
  const answer = await askDuplicate(dupe);
  if (answer === 'view') {
    draft = null;
    location.replace(`#/canette/${encodeURIComponent(dupe.can.id)}`);
    return false;
  }
  if (answer === 'add') {
    draft.dupeAck = true;
    draft.alt_version = true;
    $('#f-alt').checked = true;
    return true;
  }
  return false;
}

async function onBarcode(code) {
  code = String(code).replace(/\D/g, '');
  setScanning(false);
  $('#off-results').hidden = true;
  toast(`Code-barres ${code} : recherche…`);
  try {
    const res = await lookupBarcode(code);
    if (!draft) return;
    if (res) {
      await applyOffResult(res);
    } else {
      draft.off = null;
      draft.barcode = code;
      draft.notFound = code;
      renderPhotoCard();
      if (!draft.id) await checkDuplicate();
    }
  } catch (e) {
    if (!draft) return;
    draft.barcode = code;
    draft.notFound = code;
    renderPhotoCard();
    toast(navigator.onLine ? (e.message || 'Open Food Facts ne répond pas.') : 'Hors ligne : Open Food Facts est inaccessible.', 'error');
    if (!draft.id) await checkDuplicate();
  }
}

async function setScanning(on) {
  const box = $('#scanner');
  if (!on) {
    stopScanFn?.();
    stopScanFn = null;
    unlockOrientation();
    box.classList.remove('on');
    $('#scan-toggle').textContent = 'Touche pour scanner le code-barres';
    return;
  }
  box.classList.add('on');
  lockPortrait();
  $('#scan-toggle').textContent = 'Vise le code-barres… (touche pour arrêter)';
  try {
    stopScanFn = await startScan($('#scan-video'), onBarcode);
  } catch (e) {
    box.classList.remove('on');
    $('#scan-toggle').textContent = 'Touche pour scanner le code-barres';
    const denied = e.name === 'NotAllowedError';
    toast(denied ? "Autorise l'accès à la caméra pour scanner." : (e.message || 'Caméra indisponible.'), 'error');
  }
}

let searchTimer;
function onOffSearch() {
  clearTimeout(searchTimer);
  const q = $('#off-q').value.trim();
  const box = $('#off-results');
  if (q.length < 3) { box.hidden = true; return; }
  searchTimer = setTimeout(async () => {
    offAbort?.abort();
    offAbort = new AbortController();
    box.hidden = false;
    box.innerHTML = `<li class="msg">${isBarcode(q) ? 'Recherche sur Open Food Facts…' : 'Recherche dans le catalogue Monster…'}</li>`;
    try {
      if (isBarcode(q)) {
        const res = await lookupBarcode(q, offAbort.signal);
        renderOffResults(res ? [res] : [], q);
      } else {
        const list = await searchByName(q);
        if (offAbort.signal.aborted) return;
        renderOffResults(list, q);
      }
    } catch (e) {
      if (e.name === 'AbortError') return;
      box.innerHTML = `<li class="msg">${navigator.onLine ? 'Open Food Facts ne répond pas, réessaie.' : 'Hors ligne : recherche impossible.'}</li>`;
    }
  }, 450);
}

let offResults = [];
function renderOffResults(list, q) {
  offResults = list;
  const box = $('#off-results');
  const owned = new Set(state.rows.map((r) => r.barcode).filter(Boolean));
  box.innerHTML = list.length
    ? list.map((r, i) => `<li><button type="button" data-off="${i}">
        ${r.thumb ? `<img src="${esc(r.thumb)}" alt="">` : '<span class="noimg"></span>'}
        <span class="t">${esc(r.rawName)}<small>${esc(r.barcode)}</small></span>
        ${owned.has(r.barcode) ? '<span class="owned">Déjà dans ta collection</span>' : ''}
      </button></li>`).join('')
    : `<li class="msg">Rien trouvé pour « ${esc(q)} ». Tu peux remplir le nom à la main.</li>`;
}

async function openCamera() {
  let result;
  try {
    result = await takePhoto();
  } catch {
    // Caméra indisponible ou refusée : sélecteur de fichier du téléphone
    $('#photo-file').click();
    return;
  }
  if (!result || !draft) return;
  if (result instanceof File) { pickPhotoFile(result); return; }
  if (draft.blobURL) URL.revokeObjectURL(draft.blobURL);
  draft.blob = result;
  draft.blobURL = URL.createObjectURL(result);
  draft.image_source = 'perso';
  draft.dirty = true;
  renderPhotoCard();
}

async function pickPhotoFile(file) {
  if (!file) return;
  try {
    const b = await resizeImage(file);
    if (draft.blobURL) URL.revokeObjectURL(draft.blobURL);
    draft.blob = b;
    draft.blobURL = URL.createObjectURL(b);
    draft.image_source = 'perso';
    draft.dirty = true;
    renderPhotoCard();
  } catch {
    toast("Cette image n'a pas pu être lue.", 'error');
  }
}

function photoAction(kind) {
  const d = draft;
  if (kind === 'file') { openCamera(); return; }
  if (d.blobURL) URL.revokeObjectURL(d.blobURL);
  d.blob = null; d.blobURL = null;
  if (kind === 'off' && d.off?.image) {
    if (d.image_source === 'off' && d.image_url === d.off.image) {
      // « ✓ Photo gardée » → on enlève la photo
      d.image_url = null; d.image_source = null;
    } else {
      d.image_url = d.off.image; d.image_source = 'off';
    }
    d.image_path = null;
  } else if (kind === 'none') {
    d.image_url = null; d.image_path = null; d.image_source = null;
  }
  d.dirty = true;
  renderPhotoCard();
}

async function submitEdit(e) {
  e.preventDefault();
  const nameInput = $('#f-name');
  const name = nameInput.value.trim();
  if (!name) {
    nameInput.classList.add('invalid');
    nameInput.focus();
    toast('Donne un nom à ta canette.', 'error');
    return;
  }
  let series = draft.series;
  if (!$('#f-series-new').hidden) series = $('#f-series-new').value.trim() || series;
  if (!series) series = 'Original';

  if (!draft.id && !(await checkDuplicate())) return;

  const btn = $('#edit-submit');
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Enregistrement…';
  try {
    const payload = {
      id: draft.id,
      name,
      series,
      rating: draft.rating,
      notes: $('#f-notes').value,
      alt_version: $('#f-alt').checked,
      barcode: draft.barcode,
      image_url: draft.blob ? null : draft.image_url,
      image_path: draft.blob ? null : draft.image_path,
      image_source: draft.blob ? 'perso' : draft.image_source,
      created_at: draft.created_at,
      _prevPath: draft.prevPath,
    };
    const saved = await store.save(payload, draft.blob);
    const i = state.rows.findIndex((r) => r.id === saved.id);
    if (i >= 0) state.rows[i] = saved; else state.rows.unshift(saved);
    toast(draft.id ? 'Modifications enregistrées' : 'Canette ajoutée à ta collection');
    if (draft.blobURL) URL.revokeObjectURL(draft.blobURL);
    draft = null;
    renderGallery();
    location.replace(`#/canette/${encodeURIComponent(saved.id)}`);
  } catch (err) {
    toast(err.message || 'Enregistrement impossible', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

async function deleteCurrent() {
  const can = state.rows.find((r) => r.id === draft?.id);
  if (!can) return;
  if (!(await confirmSheet({ title: 'Supprimer ?', text: `« ${can.name} » sera retirée de ta collection. Cette action est définitive.`, ok: 'Supprimer', danger: true }))) return;
  try {
    await store.remove(can);
    state.rows = state.rows.filter((r) => r.id !== can.id);
    draft = null;
    toast('Canette supprimée');
    renderGallery();
    location.replace('#/');
  } catch (e) {
    toast(e.message || 'Suppression impossible', 'error');
  }
}

async function closeEdit() {
  if (draft?.dirty && !(await confirmSheet({
    title: draft.id ? 'Annuler les modifications ?' : 'Abandonner cette canette ?',
    text: draft.id ? 'Tes changements ne seront pas enregistrés.' : "Elle ne sera pas ajoutée à ta collection.",
    ok: draft.id ? 'Annuler les modifications' : 'Abandonner',
    cancel: 'Continuer',
    danger: true,
  }))) return;
  draft = null;
  goBack();
}

// ═════════════════════════ Stats ═════════════════════════
function renderStats() {
  const rows = state.rows;
  const body = $('#stats-body');
  if (!rows.length) {
    body.innerHTML = state.loading ? '' : '<div class="empty"><p class="script">Pas encore de stats</p><p>Ajoute quelques canettes pour voir tes chiffres ici.</p></div>';
    return;
  }
  const rated = rows.filter((r) => r.rating > 0);
  const avg = rated.length ? (rated.reduce((s, r) => s + r.rating, 0) / rated.length).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) : '–';
  const series = seriesCounts();
  const max = series[0][1];
  const notes = [5, 4, 3, 2, 1].map((n) => [n, rows.filter((r) => r.rating === n).length]);
  const nmax = Math.max(1, ...notes.map(([, v]) => v));
  const unrated = rows.length - rated.length;
  const top = [...rated].sort((a, b) => b.rating - a.rating || (b.created_at || '').localeCompare(a.created_at || '')).slice(0, 3);

  body.innerHTML = `
    <div class="tiles">
      <div class="card tile">${blob(70, 'right:-26px;top:-26px', 'b1', 0)}<b>${rows.length}</b><span>${rows.length > 1 ? 'canettes' : 'canette'}</span></div>
      <div class="card tile">${blob(60, 'right:-22px;top:-22px', 'b1', 1)}<b>${series.length}</b><span>${series.length > 1 ? 'collections' : 'collection'}</span></div>
      <div class="card tile">${blob(70, 'right:-26px;top:-28px', 'b1', 0, 90)}<b>${avg}</b><span>note moyenne</span></div>
    </div>
    <h2 class="section">Par collection</h2>
    <div class="card bars-list">${series.map(([s, n]) => `
      <a class="bar-row" href="#/" data-goto-series="${esc(s)}"><span class="lbl">${esc(s)}</span><span class="track"><i style="width:${(n / max) * 100}%"></i></span><b>${n}</b></a>`).join('')}
    </div>
    <h2 class="section">Répartition des notes</h2>
    <div class="card cols" role="img" aria-label="${notes.map(([n, v]) => `${v} à ${n} étoiles`).join(', ')}">${notes.map(([n, v]) => `
      <div><b>${v}</b><i class="${!v ? 'zero' : n >= 4 ? 'hi' : ''}" style="height:${(v / nmax) * 56}px"></i><span>${n}★</span></div>`).join('')}
    </div>
    ${unrated ? `<p class="stats-note">${plural(unrated, 'canette')} pas encore ${unrated > 1 ? 'notées' : 'notée'}.</p>` : ''}
    ${top.length ? `<h2 class="section">Ton top ${top.length}</h2>
    <div class="card top">${top.map((r, i) => `
      <a href="#/canette/${encodeURIComponent(r.id)}"><span class="rank">${i + 1}</span><span class="t"><b>${esc(r.name)}</b><small>${esc(r.series)}</small></span>${starsHTML(r.rating, 11)}</a>`).join('')}
    </div>` : ''}`;
}

// ═════════════════════════ Réglages ═════════════════════════
const THEME_COLORS = { light: '#FBF8F3', dark: '#1C1612' };
const media = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const choice = localStorage.getItem('mc_theme') || 'auto';
  const dark = choice === 'dark' || (choice === 'auto' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#meta-theme').content = THEME_COLORS[dark ? 'dark' : 'light'];
  $$('#theme-seg button').forEach((b) => {
    const on = b.dataset.themeChoice === choice;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', on);
    b.setAttribute('role', 'radio');
  });
}

function renderSettings() {
  applyTheme();
  const shown = filtered().length;
  $('#export-scope').textContent = hasFilters() && shown !== state.rows.length
    ? `(sinon : les ${shown} affichées dans la galerie)` : '';
  $('#btn-import').hidden = !store.canEdit;
  if (store.mode === 'local') {
    $('#account-title').textContent = 'Mode démo';
    $('#account-sub').textContent = 'Données gardées dans ce navigateur';
  } else if (store.user) {
    $('#account-title').textContent = 'Connectée';
    $('#account-sub').textContent = `${store.user.email} · Se déconnecter`;
  } else {
    $('#account-title').textContent = 'Se connecter';
    $('#account-sub').textContent = 'Pour ajouter et modifier tes canettes';
  }
}

const exportRows = () => ($('#export-all').checked ? [...state.rows].sort((a, b) => a.series.localeCompare(b.series, 'fr') || a.name.localeCompare(b.name, 'fr')) : filtered());

async function runExport(kind) {
  const rows = exportRows();
  if (!rows.length && kind !== 'link') { toast('Aucune canette à exporter.', 'error'); return; }
  try {
    if (kind === 'link') {
      const url = location.origin + location.pathname + ($('#export-all').checked ? '' : filtersQuery());
      if (store.mode === 'local') toast('En mode démo, le lien ne montre pas tes canettes (elles sont dans ce navigateur).');
      if (navigator.share) {
        try { await navigator.share({ title: 'Ma collection Monster', url }); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      await navigator.clipboard.writeText(url);
      toast('Lien copié');
      return;
    }
    let file;
    if (kind === 'image') {
      toast('Création de l’image…');
      file = await toImage(rows, `${plural(rows.length, 'canette')} Monster`);
    } else if (kind === 'csv') file = toCSV(rows);
    else file = toJSON(rows);
    const how = await deliver(file);
    if (how === 'downloaded') toast(`${file.name} téléchargé`);
  } catch (e) {
    toast(e.message || 'Export impossible', 'error');
  }
}

async function runImport(file) {
  try {
    const list = await parseImport(file);
    const seen = new Set(state.rows.map((r) => `${nameKey(r.name)}|${r.barcode || ''}|${r.series}`));
    let added = 0, skipped = 0;
    toast(`Import de ${plural(list.length, 'canette')}…`);
    for (const c of list) {
      const key = `${nameKey(c.name)}|${String(c.barcode || '').replace(/\D/g, '')}|${c.series || 'Original'}`;
      if (seen.has(key)) { skipped++; continue; }
      const saved = await store.save({ ...c, created_at: c.created_at || undefined });
      state.rows.unshift(saved);
      seen.add(key);
      added++;
    }
    toast(`${plural(added, 'canette importée', 'canettes importées')}${skipped ? `, ${skipped} déjà présente${skipped > 1 ? 's' : ''}` : ''}`);
    renderGallery();
  } catch (e) {
    toast(e.message || 'Import impossible', 'error');
  }
}

async function accountAction() {
  if (store.mode === 'local') { toast('Renseigne Supabase dans js/config.js pour activer les comptes.'); return; }
  if (store.user) {
    if (!(await confirmSheet({ title: 'Se déconnecter ?', text: 'La collection restera visible en lecture seule.', ok: 'Se déconnecter' }))) return;
    await store.signOut();
    toast('Déconnectée');
    return;
  }
  $('#auth-error').hidden = true;
  $('#dlg-auth').showModal();
}

// ═════════════════════════ Navigation ═════════════════════════
function parseRoute() {
  const h = location.hash.replace(/^#\/?/, '');
  const [a, b] = h.split('/');
  const id = b ? decodeURIComponent(b) : null;
  if (a === 'canette' && id) return { view: 'detail', id };
  if (a === 'ajout') return { view: 'edit', id: null };
  if (a === 'modifier' && id) return { view: 'edit', id };
  if (a === 'stats') return { view: 'stats' };
  if (a === 'reglages') return { view: 'settings' };
  return { view: 'gallery' };
}

function goBack() {
  if (state.inAppNav > 0) history.back();
  else location.replace('#/');
}

function route() {
  const r = parseRoute();
  const prev = state.view;
  if (prev === 'gallery') state.galleryScroll = scrollY;
  if (prev === 'edit' && r.view !== 'edit') {
    setScanning(false);
    if (draft?.blobURL) URL.revokeObjectURL(draft.blobURL);
    draft = null;
    $('#dlg-dupe').open && closeDuplicate('cancel');
  }
  state.view = r.view;

  $$('.view').forEach((v) => { v.hidden = v.dataset.view !== r.view; });
  const tabs = ['gallery', 'stats', 'settings'].includes(r.view);
  $('#tabbar').hidden = !tabs;
  document.body.classList.toggle('no-tabs', !tabs);
  $$('#tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === r.view));

  if (r.view === 'gallery') {
    renderGallery();
    requestAnimationFrame(() => scrollTo(0, prev === 'detail' ? state.galleryScroll : 0));
    return;
  }
  scrollTo(0, 0);
  if (r.view === 'detail') renderDetail(r.id);
  else if (r.view === 'edit') { if (!draft || String(draft.id ?? '') !== String(r.id ?? '')) openEdit(r.id); }
  else if (r.view === 'stats') renderStats();
  else if (r.view === 'settings') renderSettings();
  $('#fab').hidden = true;
}

function renderAll() {
  renderBanner();
  if (state.view === 'detail') renderDetail(parseRoute().id);
  else if (state.view === 'stats') renderStats();
  else if (state.view === 'settings') renderSettings();
  else if (state.view === 'edit' && !draft) openEdit(parseRoute().id);
  renderGallery();
}

async function load() {
  state.loading = true;
  renderGallery();
  try {
    const { rows, offline } = await store.list();
    state.rows = rows.map((r) => ({ ...r, rating: Number(r.rating) || 0, series: r.series || 'Original' }));
    state.offline = offline;
  } catch (e) {
    toast(`Chargement impossible : ${e.message || e}`, 'error');
  }
  state.loading = false;
  renderAll();
}

// ═════════════════════════ Événements ═════════════════════════
function bind() {
  addEventListener('hashchange', () => { state.inAppNav++; route(); });

  // Galerie
  let qTimer;
  $('#q').addEventListener('input', (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { state.q = e.target.value; writeURL(); renderGallery(); }, 120);
  });
  $('#chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-series]');
    if (!b) return;
    state.series = state.series === b.dataset.series ? '' : b.dataset.series;
    writeURL();
    renderGallery();
  });
  $('#empty').addEventListener('click', (e) => {
    if (!e.target.closest('[data-action="clear-filters"]')) return;
    Object.assign(state, { q: '', series: '', note: '', sort: 'recent' });
    $('#q').value = '';
    writeURL();
    renderGallery();
  });

  // Filtres (panneau)
  const dlgF = $('#dlg-filters');
  const syncFilterSheet = () => {
    $$('#f-note button').forEach((b) => { const on = b.dataset.note === state.note; b.classList.toggle('active', on); b.setAttribute('aria-checked', on); b.setAttribute('role', 'radio'); });
    $$('#f-sort button').forEach((b) => { const on = b.dataset.sort === state.sort; b.classList.toggle('active', on); b.setAttribute('aria-checked', on); b.setAttribute('role', 'radio'); });
    $('#filters-apply').textContent = `Voir ${plural(filtered().length, 'canette')}`;
  };
  $('#btn-filters').addEventListener('click', () => { syncFilterSheet(); dlgF.showModal(); });
  dlgF.addEventListener('click', (e) => {
    if (e.target === dlgF) { dlgF.close(); return; }
    const n = e.target.closest('[data-note]');
    const s = e.target.closest('[data-sort]');
    if (n) state.note = n.dataset.note;
    if (s) state.sort = s.dataset.sort;
    if (n || s) { writeURL(); renderGallery(); syncFilterSheet(); }
  });
  $('#filters-apply').addEventListener('click', () => dlgF.close());
  $('#filters-reset').addEventListener('click', () => {
    state.note = ''; state.sort = 'recent';
    writeURL(); renderGallery(); syncFilterSheet();
  });

  // Stats : toucher une collection ouvre la galerie filtrée
  $('#stats-body').addEventListener('click', (e) => {
    const a = e.target.closest('[data-goto-series]');
    if (!a) return;
    state.series = a.dataset.gotoSeries;
    writeURL();
  });

  // Fiche
  $('#view-detail').addEventListener('click', (e) => {
    if (e.target.closest('[data-action="back"]')) { goBack(); return; }
    const star = e.target.closest('#detail-stars [data-rate]');
    if (star && store.canEdit) {
      const can = state.rows.find((r) => String(r.id) === $('#view-detail').dataset.id);
      if (can) quickRate(can, Number(star.dataset.rate));
    }
  });

  // Ajout / modification
  $('#edit-close').addEventListener('click', closeEdit);
  $('#scan-toggle').addEventListener('click', () => setScanning(!stopScanFn && !$('#scanner').classList.contains('on')));
  $('#off-q').addEventListener('input', onOffSearch);
  $('#off-q').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(searchTimer); onOffSearch(); }
  });
  $('#off-results').addEventListener('click', (e) => {
    const b = e.target.closest('[data-off]');
    if (!b) return;
    const res = offResults[Number(b.dataset.off)];
    $('#off-results').hidden = true;
    $('#off-q').value = '';
    if (res) applyOffResult(res);
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.lookup')) $('#off-results').hidden = true;
  });
  $('#photo-card').addEventListener('click', (e) => {
    const b = e.target.closest('[data-photo]');
    if (b) photoAction(b.dataset.photo);
  });
  $('#photo-file').addEventListener('change', (e) => { pickPhotoFile(e.target.files[0]); e.target.value = ''; });
  $('#f-series-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick-series]');
    if (!b) return;
    const v = b.dataset.pickSeries;
    draft.dirty = true;
    if (v === '__new') {
      $('#f-series-new').hidden = false;
      $('#f-series-new').focus();
      draft.series = '';
    } else {
      $('#f-series-new').hidden = true;
      draft.series = v;
    }
    renderSeriesPicker();
  });
  $('#f-rating').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rate]');
    if (!b) return;
    const v = Number(b.dataset.rate);
    draft.rating = draft.rating === v ? 0 : v;
    draft.dirty = true;
    renderRatingPicker();
  });
  $('#f-name').addEventListener('input', (e) => {
    draft.nameAuto = false;
    draft.dirty = true;
    e.target.classList.remove('invalid');
  });
  $('#f-notes').addEventListener('input', () => { draft.dirty = true; });
  $('#edit-form').addEventListener('submit', submitEdit);
  $('#edit-delete').addEventListener('click', deleteCurrent);

  // Photo en grand : un toucher sur une photo l'ouvre, un autre la ferme
  document.addEventListener('click', (e) => {
    const img = e.target.closest('img.zoomable');
    if (img) { e.stopPropagation(); openLightbox(img.currentSrc || img.src); }
  }, true);
  $('#dlg-photo').addEventListener('click', () => $('#dlg-photo').close());

  // Doublon
  const dlgD = $('#dlg-dupe');
  dlgD.addEventListener('click', (e) => {
    if (e.target === dlgD) { closeDuplicate('cancel'); return; }
    const b = e.target.closest('[data-dupe]');
    if (b) closeDuplicate(b.dataset.dupe);
  });
  dlgD.addEventListener('cancel', (e) => { e.preventDefault(); closeDuplicate('cancel'); });

  // Réglages
  $('#theme-seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-choice]');
    if (!b) return;
    localStorage.setItem('mc_theme', b.dataset.themeChoice);
    applyTheme();
  });
  media.addEventListener('change', applyTheme);
  $$('[data-export]').forEach((b) => b.addEventListener('click', () => runExport(b.dataset.export)));
  $('#btn-import').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', (e) => { if (e.target.files[0]) runImport(e.target.files[0]); e.target.value = ''; });
  $('#btn-account').addEventListener('click', accountAction);

  // Connexion
  const dlgA = $('#dlg-auth');
  dlgA.addEventListener('click', (e) => { if (e.target === dlgA || e.target.closest('[data-close]')) dlgA.close(); });
  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#auth-error');
    err.hidden = true;
    try {
      await store.signIn($('#auth-email').value.trim(), $('#auth-password').value);
      dlgA.close();
      $('#auth-password').value = '';
      toast('Connectée');
    } catch (ex) {
      err.textContent = /invalid/i.test(ex.message) ? 'E-mail ou mot de passe incorrect.' : (ex.message || 'Connexion impossible');
      err.hidden = false;
    }
  });
}

async function start() {
  // Décor des en-têtes
  $$('.deco-head').forEach((el) => { el.innerHTML = el.classList.contains('small') ? smallHeadDeco() : headDeco(); });
  $$('.deco-sheet').forEach((el) => { el.innerHTML = blob(150, 'right:-50px;top:-60px', 'b1', 0, 20) + sprig(90, 'right:14px;top:-6px', 28); });

  readURL();
  $('#q').value = state.q;
  applyTheme();
  bind();

  await store.init().catch((e) => console.warn('Auth :', e));
  route();
  store.onAuthChange(() => { renderAll(); });
  await load();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW :', err));
  }
}

start();
