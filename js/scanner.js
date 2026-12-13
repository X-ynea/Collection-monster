// Lecture de code-barres avec la caméra.
// BarcodeDetector (Chrome Android) si disponible, sinon ZXing (iPhone, Firefox…).
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

let zxingLoading;
function loadZXing() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  zxingLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/zxing.min.js';
    s.onload = () => resolve(window.ZXing);
    s.onerror = () => { zxingLoading = null; reject(new Error('Lecteur de code-barres indisponible.')); };
    document.head.appendChild(s);
  });
  return zxingLoading;
}

async function nativeDetector() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    const formats = FORMATS.filter((f) => supported.includes(f));
    return formats.length ? new window.BarcodeDetector({ formats }) : null;
  } catch { return null; }
}

// Démarre le scan ; renvoie une fonction d'arrêt. onCode(code) est appelé une seule fois.
export async function startScan(video, onCode) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("La caméra n'est pas disponible sur cet appareil (il faut une adresse en https).");
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
  });
  video.srcObject = stream;
  await video.play().catch(() => {});

  let stopped = false;
  let zxControls = null;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    zxControls?.reset?.();
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  const found = (code) => {
    if (stopped || !code) return;
    stop();
    navigator.vibrate?.(60);
    onCode(code);
  };

  const detector = await nativeDetector();
  if (detector) {
    const tick = async () => {
      if (stopped) return;
      try {
        if (video.readyState >= 2) {
          const codes = await detector.detect(video);
          if (codes[0]) return found(codes[0].rawValue);
        }
      } catch { /* image suivante */ }
      setTimeout(tick, 180);
    };
    tick();
  } else {
    try {
      const ZX = await loadZXing();
      const hints = new Map();
      hints.set(ZX.DecodeHintType.TRY_HARDER, true); // codes-barres verticaux ou inclinés
      hints.set(ZX.DecodeHintType.POSSIBLE_FORMATS, [ZX.BarcodeFormat.EAN_13, ZX.BarcodeFormat.EAN_8, ZX.BarcodeFormat.UPC_A, ZX.BarcodeFormat.UPC_E]);
      const reader = new ZX.BrowserMultiFormatReader(hints, 200);
      zxControls = reader;
      // decodeOnce réessaie tout seul jusqu'à trouver un code (ou jusqu'à reset()).
      if (!stopped) reader.decodeOnce(video, true, true).then((res) => found(res?.getText())).catch(() => {});
    } catch (e) {
      stop();
      throw e;
    }
  }
  return stop;
}
