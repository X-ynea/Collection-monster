// Appareil photo intégré : cadre en arche identique à la fiche, la photo
// n'est pas enregistrée dans la galerie du téléphone.
const RATIO = 16 / 27; // largeur / hauteur de l'arche de la fiche (160 × 270)

export const lockPortrait = () => screen.orientation?.lock?.('portrait').catch(() => {});
export const unlockOrientation = () => { try { screen.orientation?.unlock?.(); } catch { /* non pris en charge */ } };

// Ouvre l'appareil photo. Renvoie un Blob (photo recadrée), un File (photo
// choisie dans la galerie), ou null si annulé. Lève une erreur si la caméra
// est inaccessible.
export async function takePhoto() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('camera-unavailable');
  const dlg = document.getElementById('dlg-camera');
  const video = document.getElementById('cam-video');
  const frame = document.getElementById('cam-frame');
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
  });
  video.srcObject = stream;
  dlg.showModal();
  lockPortrait();
  await video.play().catch(() => {});

  return new Promise((resolve) => {
    const ac = new AbortController();
    const done = (result) => {
      ac.abort();
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
      unlockOrientation();
      if (dlg.open) dlg.close();
      resolve(result);
    };
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(null); }, { signal: ac.signal });
    document.getElementById('cam-close').addEventListener('click', () => done(null), { signal: ac.signal });
    document.getElementById('cam-gallery').addEventListener('change', (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f) done(f);
    }, { signal: ac.signal });
    document.getElementById('cam-shutter').addEventListener('click', async () => {
      const blob = await capture(video, frame);
      if (blob) done(blob);
    }, { signal: ac.signal });
  });
}

// Recadre l'image de la vidéo sur la zone de l'arche affichée à l'écran.
async function capture(video, frame) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return null;
  const box = video.getBoundingClientRect();
  const r = frame.getBoundingClientRect();
  const scale = Math.max(box.width / vw, box.height / vh); // object-fit: cover
  const ox = box.left + (box.width - vw * scale) / 2;
  const oy = box.top + (box.height - vh * scale) / 2;
  let sx = (r.left - ox) / scale, sy = (r.top - oy) / scale;
  let sw = r.width / scale, sh = r.height / scale;
  sx = Math.max(0, sx); sy = Math.max(0, sy);
  sw = Math.min(sw, vw - sx); sh = Math.min(sh, vh - sy);
  const outH = Math.min(1012, Math.round(sh));
  const outW = Math.round(outH * RATIO);
  const canvas = document.createElement('canvas');
  canvas.width = outW; canvas.height = outH;
  canvas.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, outW, outH);
  navigator.vibrate?.(30);
  const toBlob = (type) => new Promise((res) => canvas.toBlob(res, type, 0.88));
  let blob = await toBlob('image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg');
  return blob;
}
