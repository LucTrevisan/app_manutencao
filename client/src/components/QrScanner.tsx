import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

/**
 * Leitor de QR Code pela câmera. Usa BarcodeDetector nativo quando disponível
 * (Chrome/Android) e jsQR como alternativa universal.
 */
export function QrScanner({ onResult, active = true }: { onResult: (text: string) => void; active?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  const done = useRef(false);
  useEffect(() => {
    if (!active) return;
    done.current = false;
    let stream: MediaStream | null = null, raf = 0, stopped = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const Detector = (window as any).BarcodeDetector;
    const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null;
    const tick = async () => {
      if (stopped || done.current) return;
      const v = video.current;
      if (v && v.readyState >= 2 && v.videoWidth) {
        try {
          let text: string | null = null;
          if (detector) { const r = await detector.detect(v); text = r[0]?.rawValue ?? null; }
          else {
            const w = Math.min(640, v.videoWidth), h = Math.round((v.videoHeight / v.videoWidth) * w);
            canvas.width = w; canvas.height = h; ctx.drawImage(v, 0, 0, w, h);
            text = jsQR(ctx.getImageData(0, 0, w, h).data, w, h)?.data ?? null;
          }
          if (text) { done.current = true; navigator.vibrate?.(80); onResult(text); return; }
        } catch { /* quadro ignorado */ }
      }
      raf = requestAnimationFrame(tick);
    };
    if (!navigator.mediaDevices?.getUserMedia) setErr('Câmera indisponível neste navegador (requer HTTPS ou localhost). Digite a TAG manualmente.');
    else navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } })
      .then((s) => { stream = s; if (video.current) { video.current.srcObject = s; video.current.play().catch(() => undefined); } raf = requestAnimationFrame(tick); })
      .catch((e) => setErr(e.name === 'NotAllowedError' ? 'Permissão de câmera negada.' : `Câmera indisponível: ${e.message}`));
    return () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [active, onResult]);
  return <div className="relative aspect-square w-full max-w-sm overflow-hidden rounded-xl bg-black">
    {err ? <p className="flex h-full items-center p-6 text-center text-sm text-white">{err}</p> : <>
      <video ref={video} playsInline muted className="h-full w-full object-cover" />
      <div className="pointer-events-none absolute inset-[18%] rounded-xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
      <p className="absolute bottom-3 w-full text-center text-xs text-white">Aponte para o QR Code do equipamento</p>
    </>}
  </div>;
}
