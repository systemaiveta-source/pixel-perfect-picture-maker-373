import { useCallback, useEffect, useState } from 'react';
import { Cable, CreditCard, Printer, Radio, Plus, RefreshCw, Trash2, Wifi } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Device = {
  id: string;
  device_type: 'payment_terminal' | 'receipt_printer' | 'voucher_system';
  provider_name: string;
  device_name: string;
  connection_type: 'wifi_lan' | 'api' | 'usb' | 'local_agent';
  host: string | null;
  port: number | null;
  endpoint_url: string | null;
  enabled: boolean;
  integration_status: string;
  notes: string | null;
};
type Props = { storeId: string };

const typeLabels = { payment_terminal: 'Terminal bancaria / datáfono', receipt_printer: 'Impresora de vouchers', voucher_system: 'Sistema electrónico de vouchers' };
const connectionLabels = { wifi_lan: 'Wi-Fi / Red local (LAN)', api: 'API por Internet', usb: 'USB / conexión directa', local_agent: 'Agente instalado en computadora' };

export function POSDeviceIntegrations({ storeId }: Props) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [deviceType, setDeviceType] = useState<Device['device_type']>('payment_terminal');
  const [provider, setProvider] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [connection, setConnection] = useState<Device['connection_type']>('wifi_lan');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [notes, setNotes] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: queryError } = await supabase.from('pos_device_integrations').select('*').eq('store_id', storeId).order('created_at', { ascending: false });
    if (queryError) setError(queryError.message);
    else setDevices((data || []) as Device[]);
    setLoading(false);
  }, [storeId]);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!provider.trim() || !deviceName.trim() || saving) return;
    setSaving(true); setError(''); setMessage('');
    const { error: insertError } = await supabase.from('pos_device_integrations').insert({
      store_id: storeId,
      device_type: deviceType,
      provider_name: provider.trim(),
      device_name: deviceName.trim(),
      connection_type: connection,
      host: host.trim() || null,
      port: port ? Number(port) : null,
      endpoint_url: endpoint.trim() || null,
      notes: notes.trim() || null,
      enabled: false,
      integration_status: 'configuration_required',
    });
    if (insertError) setError(insertError.message);
    else {
      setProvider(''); setDeviceName(''); setHost(''); setPort(''); setEndpoint(''); setNotes('');
      setMessage('Equipo guardado. Falta completar el adaptador y la autorización del proveedor para habilitar la conexión.');
      await load();
    }
    setSaving(false);
  };

  const remove = async (id: string) => {
    if (!window.confirm('¿Eliminar esta configuración de equipo?')) return;
    const { error: deleteError } = await supabase.from('pos_device_integrations').delete().eq('id', id).eq('store_id', storeId);
    if (deleteError) setError(deleteError.message);
    else { setMessage('Configuración eliminada.'); await load(); }
  };

  return <section className="space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-xl font-bold">Dispositivos e integraciones</h2><p className="text-sm text-muted-foreground">Configura datáfonos, impresoras y sistemas de vouchers de tu comercio.</p></div>
      <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm"><RefreshCw size={15}/>Actualizar</button>
    </header>
    <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950/20 dark:text-amber-100">
      <b>Conexión segura:</b> guardar un equipo no significa que ya esté conectado. Para cobrar con tarjeta o emitir vouchers automáticamente se necesita el protocolo oficial, el software o agente compatible y la autorización del banco/proveedor. No introduzcas claves bancarias ni datos de tarjetas aquí.
    </div>
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(300px,0.9fr)]">
      <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <h3 className="font-semibold">Agregar equipo</h3>
        <label className="block text-sm">Tipo de equipo<select value={deviceType} onChange={e=>setDeviceType(e.target.value as Device['device_type'])} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3"><option value="payment_terminal">Terminal bancaria / datáfono</option><option value="receipt_printer">Impresora de vouchers</option><option value="voucher_system">Sistema electrónico de vouchers</option></select></label>
        <label className="block text-sm">Banco o fabricante<input value={provider} onChange={e=>setProvider(e.target.value)} placeholder="Ej. banco, marca o proveedor" className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3"/></label>
        <label className="block text-sm">Nombre del equipo<input value={deviceName} onChange={e=>setDeviceName(e.target.value)} placeholder="Ej. Datáfono caja principal" className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3"/></label>
        <label className="block text-sm">Tipo de conexión<select value={connection} onChange={e=>setConnection(e.target.value as Device['connection_type'])} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3">{Object.entries(connectionLabels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
        {(connection === 'wifi_lan' || connection === 'local_agent') && <div className="grid grid-cols-2 gap-2"><label className="block text-sm">IP / Host<input value={host} onChange={e=>setHost(e.target.value)} placeholder="192.168.1.50" className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3"/></label><label className="block text-sm">Puerto<input type="number" min="1" max="65535" value={port} onChange={e=>setPort(e.target.value)} placeholder="Opcional" className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3"/></label></div>}
        {connection === 'api' && <label className="block text-sm">URL del servicio API<input value={endpoint} onChange={e=>setEndpoint(e.target.value)} placeholder="https://proveedor.example/api" className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3"/></label>}
        <label className="block text-sm">Notas de instalación (opcional)<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2} className="mt-1 w-full rounded-lg border border-input bg-background p-3"/></label>
        <button disabled={saving || !provider.trim() || !deviceName.trim()} onClick={()=>void save()} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50"><Plus size={16}/>{saving?'Guardando…':'Guardar equipo'}</button>
      </div>
      <div className="space-y-3">
        <h3 className="font-semibold">Equipos registrados</h3>
        {loading ? <p className="rounded-xl border border-border p-6 text-sm text-muted-foreground">Cargando equipos…</p> : devices.length ? devices.map(d=><article key={d.id} className="rounded-2xl border border-border bg-card p-4">
          <div className="flex items-start gap-3"><div className="rounded-xl bg-muted p-2">{d.device_type==='payment_terminal'?<CreditCard size={20}/>:d.device_type==='receipt_printer'?<Printer size={20}/>:<Radio size={20}/>}</div><div className="min-w-0 flex-1"><p className="font-semibold">{d.device_name}</p><p className="text-sm text-muted-foreground">{d.provider_name} · {typeLabels[d.device_type]}</p><p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">{d.connection_type==='wifi_lan'?<Wifi size={13}/>:<Cable size={13}/ >}{connectionLabels[d.connection_type]}</p>{(d.host || d.port) && <p className="text-xs text-muted-foreground">{[d.host,d.port].filter(Boolean).join(':')}</p>}{d.endpoint_url && <p className="break-all text-xs text-muted-foreground">{d.endpoint_url}</p>}<span className="mt-2 inline-flex rounded-full bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">Requiere integración del proveedor</span></div><button onClick={()=>void remove(d.id)} className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-red-600" aria-label="Eliminar equipo"><Trash2 size={16}/></button></div>
        </article>) : <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Todavía no has registrado equipos.</div>}
      </div>
    </div>
    {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {message && <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
  </section>;
}
