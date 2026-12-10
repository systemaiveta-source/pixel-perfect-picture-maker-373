import { useEffect, useMemo, useState } from 'react';
import { Crosshair, MapPin, Search, Save, LocateFixed, MapPinned } from 'lucide-react';
import { updateStorePickupLocation } from '../lib/catalogService';
import type { StoreRecord } from '../types/catalog';

type GeocodeResult = { lat: string; lon: string; display_name: string };

export function StorePickupLocationEditor({ store, onSaved }: {
  store: StoreRecord;
  onSaved: () => void;
}) {
  const [address, setAddress] = useState(store.storeAddress || '');
  const [city, setCity] = useState(store.city || '');
  const [region, setRegion] = useState(store.region || '');
  const [latitude, setLatitude] = useState<number | null>(store.latitude ?? null);
  const [longitude, setLongitude] = useState<number | null>(store.longitude ?? null);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [accuracy, setAccuracy] = useState<number | null>(null);

  useEffect(() => {
    setAddress(store.storeAddress || '');
    setCity(store.city || '');
    setRegion(store.region || '');
    setLatitude(store.latitude ?? null);
    setLongitude(store.longitude ?? null);
    setMessage('');
  }, [store.id, store.storeAddress, store.city, store.region, store.latitude, store.longitude]);

  const mapUrl = useMemo(() => {
    if (latitude == null || longitude == null) return '';
    const west = longitude - 0.004;
    const east = longitude + 0.004;
    const south = latitude - 0.003;
    const north = latitude + 0.003;
    const bbox = [west, south, east, north].join('%2C');
    return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${latitude}%2C${longitude}`;
  }, [latitude, longitude]);

  const reverseLookup = async (lat: number, lon: number) => {
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=18&addressdetails=1`, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) return;
      const result = await response.json();
      const a = result.address || {};
      setAddress(current => current.trim() ? current : (result.display_name || ''));
      setCity(current => current.trim() ? current : (a.city || a.town || a.village || a.municipality || ''));
      setRegion(current => current.trim() ? current : (a.state || a.county || ''));
    } catch {
      // Coordinates remain valid even if reverse geocoding is unavailable.
    }
  };

  const captureGps = () => {
    if (!navigator.geolocation) {
      setMessage('Este dispositivo no ofrece geolocalización. Busca la dirección o introduce las coordenadas manualmente.');
      return;
    }
    setLocating(true);
    setMessage('Buscando la ubicación GPS actual del establecimiento…');
    navigator.geolocation.getCurrentPosition(position => {
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;
      setLatitude(lat);
      setLongitude(lon);
      setAccuracy(position.coords.accuracy);
      setMessage(`GPS capturado. Precisión estimada: ±${Math.round(position.coords.accuracy)} m. Revisa el marcador y confirma el punto.`);
      setLocating(false);
      void reverseLookup(lat, lon);
    }, error => {
      setMessage(error.code === error.PERMISSION_DENIED
        ? 'Permiso de ubicación denegado. Actívalo en los permisos del navegador o escribe la dirección manualmente.'
        : 'No se pudo obtener el GPS. Inténtalo al aire libre o utiliza la búsqueda manual.');
      setLocating(false);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  };

  const findAddress = async () => {
    const query = [address, city, region, 'Nicaragua'].filter(Boolean).join(', ').trim();
    if (query.length < 5) {
      setMessage('Escribe una dirección y municipio para buscar el punto en el mapa.');
      return;
    }
    setSearching(true);
    setMessage('Buscando la dirección en el mapa…');
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=ni&q=${encodeURIComponent(query)}`, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error('El servicio de mapas no respondió. Inténtalo nuevamente.');
      const results = await response.json() as GeocodeResult[];
      if (!results.length) throw new Error('No encontramos esa dirección. Agrega barrio, calle o una referencia más específica.');
      const match = results[0];
      setLatitude(Number(match.lat));
      setLongitude(Number(match.lon));
      setAccuracy(null);
      setMessage(`Punto encontrado: ${match.display_name}. Verifica el marcador; puedes corregir las coordenadas manualmente.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo buscar la dirección.');
    } finally {
      setSearching(false);
    }
  };

  const save = async () => {
    if (latitude == null || longitude == null) {
      setMessage('Primero captura el GPS o busca la dirección para colocar el marcador en el mapa.');
      return;
    }
    if (address.trim().length < 6 || city.trim().length < 2) {
      setMessage('Completa la dirección y el municipio antes de guardar.');
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      await updateStorePickupLocation(store, {
        address, city, region, latitude, longitude,
      });
      setMessage('Punto de recogida guardado correctamente. OBER podrá utilizar estas coordenadas para recoger los pedidos.');
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar la ubicación.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass = 'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/15';
  const labelClass = 'block min-w-0 text-xs font-semibold text-slate-700 dark:text-slate-200';

  return (
    <section className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900 dark:bg-emerald-950/20">
      <div className="flex items-center gap-3">
        <span className="rounded-lg bg-emerald-100 p-2 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"><MapPin size={20}/></span>
        <div>
          <h3 className="font-semibold text-slate-900 dark:text-slate-100">Punto de recogida para OBER</h3>
          <p className="text-xs text-slate-600 dark:text-slate-300">Usa el GPS desde el local o escribe la dirección. El mapa ubica el punto para que puedas comprobarlo y corregirlo.</p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass + ' sm:col-span-2'}>Dirección, barrio, calle y referencias
          <input className={inputClass} value={address} onChange={e=>setAddress(e.target.value)} placeholder="Ej. del parque central, 2 cuadras al norte, local azul"/>
        </label>
        <label className={labelClass}>Municipio / ciudad
          <input className={inputClass} value={city} onChange={e=>setCity(e.target.value)} placeholder="Ej. Managua o Mateare"/>
        </label>
        <label className={labelClass}>Departamento / región
          <input className={inputClass} value={region} onChange={e=>setRegion(e.target.value)} placeholder="Ej. Managua"/>
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={captureGps} disabled={locating} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-700 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 dark:text-emerald-200 dark:hover:bg-emerald-900/40">
          <Crosshair size={15}/>{locating ? 'Buscando GPS…' : 'Detectar GPS en tiempo real'}
        </button>
        <button type="button" onClick={()=>void findAddress()} disabled={searching} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-white disabled:opacity-60 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">
          <Search size={15}/>{searching ? 'Buscando dirección…' : 'Buscar dirección en el mapa'}
        </button>
      </div>

      {latitude != null && longitude != null ? (
        <div className="space-y-2">
          <div className="overflow-hidden rounded-xl border border-slate-300 bg-white dark:border-slate-700">
            <iframe title="Mapa del punto de recogida" src={mapUrl} className="h-64 w-full border-0" loading="lazy" referrerPolicy="no-referrer"/>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Mapa © OpenStreetMap. El marcador muestra el punto que recibirá OBER. Ajusta las coordenadas si el resultado no coincide exactamente con la entrada del local.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelClass}>Latitud
              <input className={inputClass} type="number" step="0.000001" value={latitude} onChange={e=>setLatitude(e.target.value === '' ? null : Number(e.target.value))}/>
            </label>
            <label className={labelClass}>Longitud
              <input className={inputClass} type="number" step="0.000001" value={longitude} onChange={e=>setLongitude(e.target.value === '' ? null : Number(e.target.value))}/>
            </label>
          </div>
          {accuracy != null && <p className="text-xs text-slate-600 dark:text-slate-300">Precisión reportada por el dispositivo: ±{Math.round(accuracy)} metros.</p>}
          <p className="text-xs text-slate-600 dark:text-slate-300">Coordenadas seleccionadas: {latitude.toFixed(6)}, {longitude.toFixed(6)}</p>
        </div>
      ) : (
        <div className="flex min-h-24 items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          <MapPinned size={18}/> El mapa aparecerá cuando detectes el GPS o busques una dirección.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={()=>void save()} disabled={saving || locating || searching || latitude == null || longitude == null} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white disabled:opacity-50">
          <Save size={15}/>{saving ? 'Guardando punto…' : 'Confirmar y guardar ubicación'}
        </button>
        {message && <p role="status" aria-live="polite" className="max-w-2xl text-xs text-slate-700 dark:text-slate-200">{message}</p>}
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">El permiso GPS solo se usa cuando pulsas el botón. La ubicación no se cambia ni se guarda hasta que el propietario confirma y pulsa Guardar.</p>
    </section>
  );
}
