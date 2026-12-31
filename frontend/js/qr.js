// CSP-safe QR camera scanner helper using the browser's built-in BarcodeDetector API
// (zero external CDN scripts required). Falls back cleanly when unavailable.

export function isCameraQrSupported() {
  return Boolean(
    typeof window !== 'undefined' &&
    'BarcodeDetector' in window &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

export function createQrScanner({ videoEl, onDetect, onError }) {
  let stream = null;
  let rafId = null;
  let active = false;
  let detector = null;

  async function scanLoop() {
    if (!active || !detector || !videoEl) return;
    try {
      if (videoEl.readyState >= 2) {
        const barcodes = await detector.detect(videoEl);
        if (barcodes.length > 0 && barcodes[0].rawValue) {
          const raw = String(barcodes[0].rawValue).trim();
          stop();
          onDetect?.(raw);
          return;
        }
      }
    } catch {
      // Ignore single-frame decode errors and continue scanning
    }
    rafId = requestAnimationFrame(scanLoop);
  }

  async function start() {
    if (active) return;
    if (!isCameraQrSupported()) {
      onError?.('Live camera QR scanning is not supported in this browser. Paste the QR token below instead.');
      return;
    }

    try {
      detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      videoEl.srcObject = stream;
      await videoEl.play();
      active = true;
      rafId = requestAnimationFrame(scanLoop);
    } catch (err) {
      stop();
      onError?.(err?.message || 'Unable to access camera. Check browser permissions or enter token manually.');
    }
  }

  function stop() {
    active = false;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    if (videoEl) {
      videoEl.srcObject = null;
    }
  }

  return { start, stop };
}
