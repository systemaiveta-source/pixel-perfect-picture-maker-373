import { useEffect, useRef, useState } from 'react';
import { Barcode, Camera, X } from 'lucide-react';

type ScanResult = { rawValue: string };
type Detector = { detect: (source: HTMLVideoElement) => Promise<ScanResult[]> };
type DetectorConstructor = new (options?: { formats?: string[] }) => Detector;
type Props = { onDetected: (value: string) => void };

export function MobileBarcodeScanner({ onDetected }: Props) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const busyRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const stop = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setOpen(false);
    setStarting(false);
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let interval: number | undefined;
    const start = async () => {
      setStarting(true);
      setError('');
      const DetectorAPI = (window as Window & { BarcodeDetector?: DetectorConstructor }).BarcodeDetector;
      if (!DetectorAPI) {
        setError('Este navegador no incluye lectura de códigos por cámara. Usa Chrome actualizado en Android o conecta un lector Bluetooth/USB.');
        setStarting(false);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('El navegador no permite acceder a la cámara. Abre WhatsShop mediante HTTPS y concede el permiso de cámara.');
        setStarting(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (cancelled) { stream.getTracks().forEach(track => track.stop()); return; }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        const detector = new DetectorAPI({ formats: ['aztec','code_128','code_39','code_93','codabar','data_matrix','ean_13','ean_8','itf','pdf417','qr_code','upc_a','upc_e'] });
        setStarting(false);
        interval = window.setInterval(async () => {
          if (busyRef.current || video.readyState < 2) return;
          busyRef.current = true;
          try {
            const results = await detector.detect(video);
            const value = results.find(item => item.rawValue?.trim())?.rawValue?.trim();
            if (value) {
              if (interval !== undefined) window.clearInterval(interval);
              onDetectedRef.current(value);
              stop();
            }
          } catch {
            setError('No se pudo leer el código. Acerca o aleja un poco el producto y vuelve a intentar.');
          } finally {
            busyRef.current = false;
          }
        }, 250);
      } catch (cause) {
        setError(cause instanceof Error && cause.name === 'NotAllowedError'
          ? 'Permite el acceso a la cámara para escanear productos.'
          : 'No se pudo iniciar la cámara. Comprueba que no esté siendo usada por otra aplicación.');
        setStarting(false);
      }
    };
    void start();
    return () => {
      cancelled = true;
      if (interval !== undefined) window.clearInterval(interval);
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    };
  }, [open]);

  return <>
    <button type="button" onClick={() => { setError(''); setOpen(true); }} className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground shadow-sm hover:opacity-90">
      <Camera size={18}/> Escanear con cámara
    </button>
    {open && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-3" role="dialog" aria-modal="true" aria-label="Escanear código de producto">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl">
        <header className="flex items-center justify-between border-b border-border p-4">
          <div><h3 className="font-bold">Escanear producto</h3><p className="text-xs text-muted-foreground">Enfoca el código de barras o QR con la cámara trasera.</p></div>
          <button type="button" onClick={stop} className="rounded-lg p-2 hover:bg-muted" aria-label="Cerrar escáner"><X size={20}/></button>
        </header>
        <div className="relative aspect-[4/3] bg-black">
          <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover"/>
          <div className="pointer-events-none absolute inset-[15%] rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_999px_rgba(0,0,0,0.2)]"/>
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center"><span className="rounded-full bg-black/70 px-3 py-1.5 text-xs font-medium text-white"><Barcode className="mr-1 inline" size={14}/> Coloca el código dentro del recuadro</span></div>
          {starting && <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-sm font-medium text-white">Iniciando cámara…</div>}
        </div>
        {error && <p role="alert" className="m-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">{error}</p>}
        <footer className="flex justify-end p-4"><button type="button" onClick={stop} className="rounded-xl border border-border px-4 py-2 text-sm font-semibold">Cerrar</button></footer>
      </div>
    </div>}
  </>;
}
