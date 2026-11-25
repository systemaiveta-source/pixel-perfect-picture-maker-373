import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { ArrowLeft, Camera, Loader2, QrCode, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { AppUser } from '../types/auth';

interface Props { user: AppUser | null; onBack: () => void; }
type Barcode = { rawValue: string };
type Detector = { detect: (video: HTMLVideoElement) => Promise<Barcode[]> };
type DetectorCtor = new (options?: { formats?: string[] }) => Detector;

export function DeviceLink({ user, onBack }: Props) {
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | null>(null);

  const stop = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setScanning(false);
  };
  useEffect(() => () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const generate = async () => {
    setBusy(true); setError('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('create-device-link', { body: {} });
      if (invokeError) throw invokeError;
      if (!data?.actionLink) throw new Error('No se recibió un enlace de autorización.');
      setQr(await QRCode.toDataURL(data.actionLink, { errorCorrectionLevel: 'H', margin: 2, width: 320 }));
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo generar el QR.'); }
    finally { setBusy(false); }
  };

  const openLink = (value: string) => {
    const parsed = new URL(value);
    const supabaseOrigin = new URL(import.meta.env.VITE_SUPABASE_URL || 'https://uozukxwezkqpfhjlzwjz.supabase.co').origin;
    if (parsed.origin !== supabaseOrigin || !parsed.pathname.endsWith('/auth/v1/verify') || !parsed.searchParams.has('token')) {
      throw new Error('El QR no corresponde al acceso seguro de WhatsShop.');
    }
    stop();
    window.location.assign(parsed.toString());
  };

  const scan = async () => {
    setError('');
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (!Ctor) { setError('Actualiza Chrome para Android para utilizar el lector QR.'); return; }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (!video.current) throw new Error('No se pudo iniciar la cámara.');
      video.current.srcObject = stream.current;
      await video.current.play();
      const detector = new Ctor({ formats: ['qr_code'] });
      setScanning(true);
      const tick = async () => {
        if (!video.current || !stream.current) return;
        try {
          const found = await detector.detect(video.current);
          if (found[0]?.rawValue) { openLink(found[0].rawValue); return; }
        } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo leer el QR.'); stop(); return; }
        timer.current = window.setTimeout(tick, 250);
      };
      timer.current = window.setTimeout(tick, 250);
    } catch (e) { stop(); setError(e instanceof Error ? e.message : 'No se pudo abrir la cámara.'); }
  };

  return <main className="min-h-screen bg-[#FAF9F6] text-[#171716] flex items-center justify-center px-4 py-8">
    <section className="w-full max-w-md bg-white border border-black/10 rounded-2xl p-6 sm:p-8 shadow-sm space-y-5">
      <button type="button" onClick={() => { stop(); onBack(); }} className="inline-flex items-center gap-2 text-xs text-[#5C5B57]"><ArrowLeft className="w-4 h-4" /> Volver</button>
      <div className="w-12 h-12 rounded-xl bg-[#1B5E3A]/10 flex items-center justify-center"><QrCode className="w-6 h-6 text-[#1B5E3A]" /></div>
      <div className="space-y-2">
        <h1 className="font-display text-2xl font-semibold">{user ? 'Autorizar otro dispositivo' : 'Vincular con QR'}</h1>
        <p className="text-sm text-[#5C5B57]">{user ? 'Genera un QR de un solo uso y escanéalo desde el nuevo dispositivo. No compartas una captura.' : 'En el dispositivo donde ya tienes tu cuenta abierta, genera el QR y escanéalo aquí.'}</p>
      </div>
      {error && <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
      {user ? <div className="space-y-4 text-center">
        {qr ? <img src={qr} alt="QR de autorización de un solo uso" className="w-72 max-w-full mx-auto rounded-xl border border-black/10 p-2" /> : <div className="min-h-48 rounded-xl border border-dashed border-black/20 flex items-center justify-center"><QrCode className="w-12 h-12 opacity-30" /></div>}
        <button type="button" onClick={generate} disabled={busy} className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}{qr ? 'Generar otro QR' : 'Generar QR de acceso'}</button>
        <p className="text-[11px] text-[#5C5B57]">El enlace de acceso es de un solo uso y está sujeto a la expiración de Supabase Auth.</p>
      </div> : <div className="space-y-4">
        <div className="overflow-hidden rounded-xl bg-black aspect-video"><video ref={video} muted playsInline className="w-full h-full object-cover" /></div>
        <button type="button" onClick={scanning ? stop : scan} className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"><Camera className="w-4 h-4" />{scanning ? 'Detener cámara' : 'Escanear QR'}</button>
      </div>}
      <div className="pt-3 border-t border-black/10 flex items-start gap-2 text-[11px] leading-relaxed text-[#5C5B57]"><ShieldCheck className="w-4 h-4 text-[#1B5E3A] shrink-0" /><span>La autorización requiere acceso al dispositivo que ya tiene la sesión abierta. No se usan SMS, WhatsApp API ni proveedores externos.</span></div>
    </section>
  </main>;
}
