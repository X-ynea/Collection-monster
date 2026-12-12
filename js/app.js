import { createStore } from './store.js';
import { DEFAULT_SERIES } from './config.js';
import { esc, starsHTML, seriesHue, imageSrc, placeholderSVG, resizeImage, toast } from './ui.js';
import { deliver, toCSV, toJSON, toHTML, toImage, parseImport } from './export.js';

const $ = (sel) => document.querySelector(sel);
const store = createStore();

const state = {
  rows: [],
  loading: true,
  q: '',
  series: new Set(),
  rating: '',
  sort: 'recent',
};

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

// ───────────────────────── Filtres ─────────────────────────
function filtered() {
  const q = norm(state.q.trim());
  let list = state.rows.filter((r) => {
    if (q && !norm(`${r.name} ${r.series}`).includes(q)) return false;
    if (state.series.size && !state.series.has(r.series)) return false;
    if (state.rating) {
      if (state.rating.endsWith('+')) { if (r.rating < parseInt(state.rating, 10)) return false; }
      else if (r.rating !== Number(state.rating)) return false;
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

function seriesCounts() {
  const m = new Map();
  for (const r of state.rows) m.set(r.series, (m.get(r.series) || 0) + 1);
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'fr'));
}

// Les filtres sont gardés dans l'URL : on peut partager un lien filtré.
function readURL() {
  const p = new URLSearchParams(location.search);
  state.q = p.get('q') || '';
  state.series = new Set((p.get('serie') || '').split(',').filter(Boolean));
  state.rating = p.get('note') || '';
  state.sort = p.get('tri') || 'recent';
}
function writeURL() {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.series.size) p.set('serie', [...state.series].join(','));
  if (state.rating) p.set('note', state.rating);
  if (state.sort !== 'recent') p.set('tri', state.sort);
  const qs = p.toString();
  history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : ''));
}

// ───────────────────────── Rendu ─────────────────────────
function renderChips() {
  const counts = seriesCounts();
  // retire des filtres les séries qui n'existent plus
  for (const s of state.series) if (!counts.some(([name]) => name === s)) state.series.delete(s);
  const chip = (label, n, active, value, hue) =>
    `<button type="button" class="chip ${active ? 'active' : ''}" data-series="${esc(value)}" style="--h:${hue}" aria-pressed="${active}">${esc(label)} <span class="n">${n}</span></button>`;
  $('#chips').innerHTML = chip('Toutes', state.rows.length, !state.series.size, '', 140)
    + counts.map(([s, n]) => chip(s, n, state.series.has(s), s, seriesHue(s))).join('');
  $('#series-list').innerHTML = [...new Set([...counts.map(([s]) => s), ...DEFAULT_SERIES])]
    .map((s) => `<option value="${esc(s)}">`).join('');
}

function cardHTML(r) {
  return `<button type="button" class="card" data-id="${esc(r.id)}">
    <div class="img"><img src="${esc(imageSrc(r))}" alt="" loading="lazy" decoding="async"></div>
    <div class="body">
      <h3>${esc(r.name)}</h3>
      <div class="meta">
        <span class="badge" style="--h:${seriesHue(r.series)}">${esc(r.series)}</span>
        ${starsHTML(r.rating)}
      </div>
    </div>
  </button>`;
}

function render() {
  const grid = $('#grid');
  const empty = $('#empty');
  if (state.loading) {
    grid.innerHTML = '<div class="skeleton"></div>'.repeat(8);
    empty.hidden = true;
    return;
  }
  const list = filtered();
  const total = state.rows.length;
  $('#count').textContent = list.length === total
    ? plural(total, 'canette')
    : `${list.length} sur ${plural(total, 'canette')}`;
  grid.innerHTML = list.map(cardHTML).join('');

  if (!total) {
    empty.innerHTML = `<span class="big">🥫</span>La collection est vide.${store.canEdit ? '<br><br><button class="btn primary" type="button" data-action="add">Ajouter ma première canette</button>' : ''}`;
  } else if (!list.length) {
    empty.innerHTML = '<span class="big">🔍</span>Aucune canette ne correspond à ces filtres.<br><br><button class="btn ghost" type="button" data-action="reset">Réinitialiser les filtres</button>';
  }
  empty.hidden = list.length > 0;
}

function renderAll() {
  renderChips();
  render();
  writeURL();
}

function renderAuth() {
  $('#btn-add').hidden = !store.canEdit;
  $('#import-opt').hidden = !store.canEdit;
  const btn = $('#btn-auth');
  btn.hidden = store.mode === 'local';
  btn.classList.toggle('on', !!store.user);
  btn.title = store.user ? `Connecté : ${store.user.email} — cliquer pour se déconnecter` : 'Connexion';
}

async function load() {
  try {
    const { rows, offline } = await store.list();
    state.rows = rows;
    if (offline) toast('Hors ligne : affichage de la dernière version enregistrée.');
  } catch (err) {
    console.error(err);
    toast(`Impossible de charger la collection : ${err.message}`, 'error');
  } finally {
    state.loading = false;
    renderAll();
  }
}

// ───────────────────────── Détail ─────────────────────────
function openDetail(can) {
  const body = $('#detail-body');
  body.innerHTML = `
    <div class="hero"><img src="${esc(imageSrc(can))}" alt="${esc(can.name)}"></div>
    <h2>${esc(can.name)}</h2>
    <div class="card-meta meta" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <span class="badge" style="--h:${seriesHue(can.series)}">${esc(can.series)}</span>
      ${starsHTML(can.rating, { size: 20 })}
    </div>
    ${can.notes ? `<p class="notes">${esc(can.notes)}</p>` : ''}
    ${can.created_at ? `<p class="muted">Ajoutée le ${new Date(can.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}</p>` : ''}
    <div class="sheet-actions">
      ${store.canEdit ? '<button type="button" class="btn danger" data-action="delete">Supprimer</button>' : '<span></span>'}
      <div style="display:flex;gap:10px">
        <button type="button" class="btn ghost" data-close>Fermer</button>
        ${store.canEdit ? '<button type="button" class="btn primary" data-action="edit">Modifier</button>' : ''}
      </div>
    </div>`;
  body.querySelector('[data-action="edit"]')?.addEventListener('click', () => {
    $('#dlg-detail').close();
    openEdit(can);
  });
  body.querySelector('[data-action="delete"]')?.addEventListener('click', async () => {
    if (!confirm(`Supprimer « ${can.name} » de la collection ?`)) return;
    try {
      await store.remove(can);
      state.rows = state.rows.filter((r) => r.id !== can.id);
      $('#dlg-detail').close();
      renderAll();
      toast('Canette supprimée.');
    } catch (err) {
      toast(`Erreur : ${err.message}`, 'error');
    }
  });
  $('#dlg-detail').showModal();
}

// ───────────────────── Ajout / modification ─────────────────────
const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>';
let editing = null;

function renderRatingPicker() {
  const pick = $('#f-rating-pick');
  pick.innerHTML = [1, 2, 3, 4, 5].map((n) =>
    `<button type="button" role="radio" aria-checked="${editing.rating === n}" aria-label="${n} sur 5" data-n="${n}" class="${n <= editing.rating ? 'on' : ''}">${STAR}</button>`).join('')
    + (editing.rating ? '<button type="button" class="clear" data-n="0">effacer</button>' : '');
}

function setPreview(src) {
  const img = $('#f-preview');
  img.hidden = !src;
  if (src) img.src = src;
  $('#f-photo-hint').hidden = !!src;
  $('#f-photo-remove').hidden = !src;
}

function openEdit(can = null) {
  editing = {
    can: can || {},
    rating: can?.rating ?? 0,
    blob: null,
    imageUrl: can?.image_url || null,
    removed: false,
  };
  $('#edit-title').textContent = can ? 'Modifier la canette' : 'Nouvelle canette';
  $('#f-name').value = can?.name || '';
  $('#f-series').value = can?.series || (state.series.size === 1 ? [...state.series][0] : '');
  $('#f-notes').value = can?.notes || '';
  $('#f-file').value = '';
  setPreview(editing.imageUrl);
  renderRatingPicker();
  $('#dlg-edit').showModal();
  if (!can) $('#f-name').focus();
}

async function submitEdit(e) {
  e.preventDefault();
  const btn = $('#f-submit');
  btn.disabled = true;
  btn.textContent = 'Enregistrement…';
  try {
    const can = {
      ...editing.can,
      name: $('#f-name').value,
      series: $('#f-series').value,
      notes: $('#f-notes').value.trim() || null,
      rating: editing.rating,
      image_url: editing.blob ? editing.can.image_url : editing.imageUrl,
      _imageRemoved: editing.removed && !editing.blob,
    };
    const saved = await store.save(can, editing.blob);
    const i = state.rows.findIndex((r) => r.id === saved.id);
    if (i >= 0) state.rows[i] = saved; else state.rows.unshift(saved);
    $('#dlg-edit').close();
    renderAll();
    toast(i >= 0 ? 'Canette mise à jour ✔' : 'Canette ajoutée ✔');
  } catch (err) {
    console.error(err);
    toast(`Erreur : ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Enregistrer';
  }
}

// ───────────────────────── Export ─────────────────────────
function exportRows() {
  return $('#export-all').checked ? [...state.rows] : filtered();
}

function openExport() {
  const n = filtered().length;
  const filteredView = n !== state.rows.length;
  $('#export-scope').textContent = filteredView
    ? `${plural(n, 'canette')} affichée${n > 1 ? 's' : ''} (filtres actifs).`
    : `Toute la collection : ${plural(n, 'canette')}.`;
  $('#export-all').closest('label').hidden = !filteredView;
  $('#export-all').checked = false;
  $('#export-progress').hidden = true;
  $('#dlg-export').showModal();
}

async function runExport(kind) {
  const rows = exportRows();
  const title = 'Ma collection Monster';
  const progress = $('#export-progress');
  const onProgress = (i, n) => { progress.hidden = false; progress.textContent = `Préparation… ${i}/${n}`; };
  const opts = $('#dlg-export').querySelectorAll('.export-opt');
  opts.forEach((o) => { o.disabled = true; });
  try {
    if (kind === 'link') {
      const url = location.href;
      if (navigator.share) {
        await navigator.share({ title, text: 'Regarde ma collection de canettes Monster !', url }).catch(() => {});
      } else {
        await navigator.clipboard.writeText(url);
        toast('Lien copié dans le presse-papiers ✔');
      }
      return;
    }
    if (!rows.length) { toast('Rien à exporter.'); return; }
    const file = kind === 'csv' ? toCSV(rows)
      : kind === 'json' ? toJSON(rows)
      : kind === 'html' ? await toHTML(rows, title, onProgress)
      : await toImage(rows, title, onProgress);
    const how = await deliver(file, { preferShare: kind !== 'json' });
    if (how === 'downloaded') toast(`${file.name} téléchargé ✔`);
  } catch (err) {
    console.error(err);
    toast(`Export impossible : ${err.message}`, 'error');
  } finally {
    progress.hidden = true;
    opts.forEach((o) => { o.disabled = false; });
  }
}

async function runImport(file) {
  try {
    const cans = await parseImport(file);
    if (!confirm(`Importer ${plural(cans.length, 'canette')} dans la collection ?`)) return;
    const progress = $('#export-progress');
    progress.hidden = false;
    let ok = 0;
    for (const c of cans) {
      progress.textContent = `Import… ${ok + 1}/${cans.length}`;
      const { id, ...rest } = c;
      state.rows.unshift(await store.save(rest));
      ok++;
    }
    progress.hidden = true;
    renderAll();
    toast(`${plural(ok, 'canette')} importée${ok > 1 ? 's' : ''} ✔`);
  } catch (err) {
    toast(`Import impossible : ${err.message}`, 'error');
    load();
  }
}

// ───────────────────────── Événements ─────────────────────────
function bind() {
  let t;
  $('#q').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => { state.q = e.target.value; render(); writeURL(); }, 120);
  });
  $('#f-rating').addEventListener('change', (e) => { state.rating = e.target.value; render(); writeURL(); });
  $('#f-sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); writeURL(); });

  $('#chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    const s = chip.dataset.series;
    if (!s) state.series.clear();
    else if (state.series.has(s)) state.series.delete(s);
    else state.series.add(s);
    renderAll();
  });

  $('#grid').addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    const can = state.rows.find((r) => String(r.id) === card.dataset.id);
    if (can) openDetail(can);
  });
  // image introuvable → vignette de remplacement
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName !== 'IMG' || img.dataset.fallback) return;
    const card = img.closest('[data-id]');
    const can = card && state.rows.find((r) => String(r.id) === card.dataset.id);
    img.dataset.fallback = '1';
    img.src = placeholderSVG(can || { name: '?', series: '' });
  }, true);

  $('#empty').addEventListener('click', (e) => {
    const a = e.target.closest('[data-action]')?.dataset.action;
    if (a === 'add') openEdit();
    if (a === 'reset') {
      state.q = ''; state.series.clear(); state.rating = '';
      $('#q').value = ''; $('#f-rating').value = '';
      renderAll();
    }
  });

  $('#btn-add').addEventListener('click', () => openEdit());
  $('#btn-export').addEventListener('click', openExport);
  $('#btn-auth').addEventListener('click', async () => {
    if (store.user) {
      if (confirm(`Se déconnecter (${store.user.email}) ?`)) {
        await store.signOut();
        toast('Déconnecté.');
      }
    } else {
      $('#dlg-auth').showModal();
    }
  });

  $('#form-auth').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await store.signIn($('#a-email').value.trim(), $('#a-password').value);
      $('#dlg-auth').close();
      $('#a-password').value = '';
      toast('Connecté ✔');
    } catch (err) {
      toast(err.message === 'Invalid login credentials' ? 'E-mail ou mot de passe incorrect.' : err.message, 'error');
    }
  });

  // Fenêtres : boutons « fermer » et clic sur le fond
  document.querySelectorAll('dialog').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
    });
  });

  // Formulaire
  $('#form-edit').addEventListener('submit', submitEdit);
  $('#f-rating-pick').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-n]');
    if (!b) return;
    const n = Number(b.dataset.n);
    editing.rating = editing.rating === n ? 0 : n;
    renderRatingPicker();
  });
  $('#f-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      editing.blob = await resizeImage(file);
      editing.removed = false;
      setPreview(URL.createObjectURL(editing.blob));
    } catch {
      toast("Cette image n'a pas pu être lue.", 'error');
    }
  });
  $('#f-photo-url').addEventListener('click', () => {
    const url = prompt("Adresse (URL) de l'image :", editing.imageUrl?.startsWith('http') ? editing.imageUrl : '');
    if (!url) return;
    if (!/^https?:\/\//i.test(url.trim())) { toast('URL invalide.', 'error'); return; }
    editing.blob = null;
    editing.imageUrl = url.trim();
    editing.removed = !!editing.can.image_path;
    setPreview(editing.imageUrl);
  });
  $('#f-photo-remove').addEventListener('click', () => {
    editing.blob = null;
    editing.imageUrl = null;
    editing.removed = true;
    $('#f-file').value = '';
    setPreview(null);
  });

  // Export / import
  $('#dlg-export').addEventListener('click', (e) => {
    const opt = e.target.closest('[data-export]');
    if (opt) runExport(opt.dataset.export);
  });
  $('#import-file').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) runImport(f);
  });
}

// ───────────────────────── Démarrage ─────────────────────────
async function start() {
  readURL();
  $('#q').value = state.q;
  $('#f-rating').value = state.rating;
  $('#f-sort').value = state.sort;
  bind();
  render();

  if (store.mode === 'local') {
    const b = $('#banner');
    b.hidden = false;
    b.innerHTML = 'Mode démo : les canettes sont enregistrées dans ce navigateur uniquement. Renseigne ton projet Supabase dans <code>js/config.js</code> pour synchroniser et partager ta collection.';
  }

  try { await store.init(); } catch (err) { console.error(err); }
  store.onAuthChange(() => { renderAuth(); render(); });
  renderAuth();
  await load();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW :', err));
  }
}

start();
