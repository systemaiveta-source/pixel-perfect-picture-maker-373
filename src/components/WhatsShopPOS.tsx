import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Barcode, CheckCircle2, Clock3, CreditCard, Minus, Plus, Printer, Search, ShoppingBag, Trash2, Wallet, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { StoreRecord } from '../types/catalog';
import { DEFAULT_PUBLIC_APP_ORIGIN } from '../utils/catalogHelpers';
import { POSDeviceIntegrations } from './POSDeviceIntegrations';
import { MobileBarcodeScanner } from './MobileBarcodeScanner';

type Product = { id: string; name: string; sku: string; price: number; tax_rate: number; image_url: string; stock_quantity: number | null; stock_status: string; category: string };
type CartLine = { product: Product; quantity: number };
type LiveCartRow = { store_id: string; items: Array<{ product_id: string; quantity: number }>; revision: number; updated_at: string };
type Sale = { id: string; sale_number: string; customer_name: string; customer_phone: string; payment_method: string; currency: string; subtotal: number; discount: number; tax_total: number; total: number; created_at: string; status: string };
type Props = { store: StoreRecord; onExit: () => void };

const money = (n: number, currency: string) => {
  try { return new Intl.NumberFormat('es-NI', { style: 'currency', currency: currency || 'NIO' }).format(n); }
  catch { return `${currency} ${n.toFixed(2)}`; }
};
const paymentLabels: Record<string, string> = { cash: 'Efectivo', transfer: 'Transferencia', card: 'Tarjeta', other: 'Otro' };

export function WhatsShopPOS({ store, onExit }: Props) {
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [liveCartRevision, setLiveCartRevision] = useState(0);
  const productsRef = useRef<Product[]>([]);
  productsRef.current = products;
  const scanSectionRef = useRef<HTMLDivElement>(null);
  const invoiceRef = useRef<HTMLElement>(null);
  const [sales, setSales] = useState<Sale[]>([]);
  const [tab, setTab] = useState<'sale' | 'history' | 'devices'>('sale');
  const [search, setSearch] = useState('');
  const [scanCode, setScanCode] = useState('');
  const [category, setCategory] = useState('Todos');
  const [customer, setCustomer] = useState('Cliente general');
  const [phone, setPhone] = useState('');
  const [payment, setPayment] = useState('cash');
  const [cashReceived, setCashReceived] = useState('');
  const [discount, setDiscount] = useState('0');
  const [notes, setNotes] = useState('');
  const [currency, setCurrency] = useState('NIO');
  const [taxRate, setTaxRate] = useState(0);
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [lastSale, setLastSale] = useState<Sale | null>(null);
  const [whatsAppUrl, setWhatsAppUrl] = useState('');

  const applyLiveCart = useCallback((raw: unknown, sourceProducts?: Product[]) => {
    const row = (Array.isArray(raw) ? raw[0] : raw) as LiveCartRow | null;
    if (!row || !Array.isArray(row.items)) return;
    setLiveCartRevision(Number(row.revision || 0));
    const catalog = sourceProducts ?? productsRef.current;
    setCart(row.items.map(item => {
      const product = catalog.find(candidate => candidate.id === item.product_id);
      return product && Number(item.quantity) > 0 ? { product, quantity: Number(item.quantity) } : null;
    }).filter((line): line is CartLine => Boolean(line)));
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const [productResult, settingResult, salesResult] = await Promise.all([
      supabase.from('products').select('id,name,sku,price,tax_rate,image_url,stock_quantity,stock_status,category').eq('store_id', store.id).order('name'),
      supabase.from('accounting_settings').select('currency,tax_rate,tax_inclusive').eq('store_id', store.id).maybeSingle(),
      supabase.from('pos_sales').select('id,sale_number,customer_name,customer_phone,payment_method,currency,subtotal,discount,tax_total,total,created_at,status').eq('store_id', store.id).order('created_at', { ascending: false }).limit(100),
    ]);
    const loadedProducts = (productResult.data || []) as Product[];
    if (productResult.error) setError(productResult.error.message);
    else setProducts(loadedProducts);
    const { data: liveCartData, error: liveCartError } = await supabase.rpc('pos_get_or_create_live_cart', { p_store_id: store.id });
    if (liveCartError) setError(liveCartError.message);
    else applyLiveCart(liveCartData, loadedProducts);
    if (settingResult.data) { setCurrency(settingResult.data.currency || 'NIO'); setTaxRate(Number(settingResult.data.tax_rate || 0)); setTaxInclusive(Boolean(settingResult.data.tax_inclusive)); }
    if (!salesResult.error) setSales((salesResult.data || []) as Sale[]);
    setLoading(false);
  }, [store.id, applyLiveCart]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!products.length) return;
    const channel = supabase.channel(`pos-live-cart-${store.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pos_live_carts', filter: `store_id=eq.${store.id}` }, payload => {
        if (payload.eventType !== 'DELETE') applyLiveCart(payload.new);
      })
      .subscribe(status => {
        if (status === 'SUBSCRIBED') {
          void supabase.rpc('pos_get_or_create_live_cart', { p_store_id: store.id })
            .then(({ data, error: cartError }) => { if (!cartError) applyLiveCart(data); });
        }
      });
    return () => { void supabase.removeChannel(channel); };
  }, [store.id, products.length, applyLiveCart]);

  const categories = useMemo(() => ['Todos', ...Array.from(new Set(products.map(p => p.category).filter(Boolean))).sort()], [products]);
  const filtered = useMemo(() => products.filter(p => (category === 'Todos' || p.category === category) && (!search || [p.name,p.sku,p.category].join(' ').toLowerCase().includes(search.toLowerCase())) && p.stock_status !== 'out_of_stock'), [products, category, search]);
  const subtotal = cart.reduce((sum, line) => sum + Number(line.product.price) * line.quantity, 0);
  const discountAmount = Math.min(Math.max(Number(discount) || 0, 0), subtotal);
  const tax = cart.reduce((sum,line) => {
    const lineGross=Number(line.product.price)*line.quantity;
    const lineDiscount=subtotal>0 ? discountAmount*lineGross/subtotal : 0;
    const rate=Number(line.product.tax_rate ?? taxRate);
    const taxable=Math.max(lineGross-lineDiscount,0);
    return sum + (taxInclusive ? taxable*rate/(100+rate) : taxable*rate/100);
  },0);
  const total = taxInclusive ? Math.max(subtotal-discountAmount,0) : Math.max(subtotal-discountAmount,0)+tax;
  const cashReceivedAmount = cashReceived.trim() === '' ? total : Math.max(Number(cashReceived) || 0, 0);
  const cashShortage = payment === 'cash' ? Math.max(total - cashReceivedAmount, 0) : 0;
  const cashChange = payment === 'cash' ? Math.max(cashReceivedAmount - total, 0) : 0;
  const todayTotal = sales.filter(s => new Date(s.created_at).toDateString() === new Date().toDateString() && s.status === 'completed').reduce((n,s) => n + Number(s.total), 0);

  const add = async (product: Product) => {
    const { data, error: rpcError } = await supabase.rpc('pos_change_live_cart_item', { p_store_id: store.id, p_product_id: product.id, p_delta: 1 });
    if (rpcError) { setError(rpcError.message); return false; }
    applyLiveCart(data);
    setError('');
    setTab('sale');
    return true;
  };
  const changeQty = async (id: string, delta: number) => {
    const { data, error: rpcError } = await supabase.rpc('pos_change_live_cart_item', { p_store_id: store.id, p_product_id: id, p_delta: delta });
    if (rpcError) setError(rpcError.message); else applyLiveCart(data);
  };

  const handleBarcodeScan = async (raw: string) => {
    const scanned = raw.trim();
    if (!scanned) return false;
    let code = scanned;
    try {
      if (scanned.startsWith('http://') || scanned.startsWith('https://')) {
        const url = new URL(scanned);
        code = url.searchParams.get('sku') || url.searchParams.get('code') || url.searchParams.get('barcode') || url.pathname.split('/').filter(Boolean).pop() || scanned;
      }
    } catch { /* Keep the scanned value. */ }
    const normalized = code.replace(/\s+/g, '').toLocaleLowerCase();
    const match = products.find(p => [p.sku, p.id].some(value => String(value || '').replace(/\s+/g, '').toLocaleLowerCase() === normalized));
    if (!match) {
      setError('Código no encontrado. Registra el código de barras o QR en el campo SKU del producto.');
      setScanCode('');
      return false;
    }
    const added = await add(match);
    setScanCode('');
    if (added) setNotice(match.name + ' agregado · ' + money(Number(match.price), currency));
    return added;
  };

  const executeInvoice = () => {
    setTab('sale');
    setNotice('Escaneo finalizado. Revisa los productos y el total de la factura antes de cobrar.');
    requestAnimationFrame(() => invoiceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const checkout = async () => {
    if (!cart.length || saving) return;
    if (payment === 'card') { setError('El cobro con tarjeta requiere un datáfono compatible y la integración autorizada de tu banco. Registra el equipo en Dispositivos; hasta recibir aprobación bancaria real, WhatsShop no marcará esta venta como pagada.'); return; }
    if (payment === 'cash' && cashShortage > 0) { setError(`El efectivo recibido es insuficiente. Faltan ${money(cashShortage, currency)} para completar el pago.`); return; }
    const checkoutPhone = phone.trim();
    const whatsappDigits = checkoutPhone.replace(/\D/g, '');
    if (checkoutPhone && (whatsappDigits.length < 8 || whatsappDigits.length > 15)) {
      setError('El número de WhatsApp debe incluir el código de país y tener entre 8 y 15 dígitos.');
      return;
    }
    // Reserve a tab from the payment click; browsers may block a new tab after the async sale RPC.
    const whatsappWindow = checkoutPhone ? window.open('about:blank', '_blank') : null;
    const checkoutRevision = liveCartRevision;
    setSaving(true); setError(''); setNotice(''); setWhatsAppUrl('');
    try {
      const { data, error: rpcError } = await supabase.rpc('create_pos_sale', {
        p_store_id: store.id,
        p_items: cart.map(x => ({ product_id: x.product.id, quantity: x.quantity })),
        p_customer_name: customer,
        p_customer_phone: checkoutPhone || '',
        p_payment_method: payment,
        p_discount: discountAmount,
        p_notes: notes,
      });
      if (rpcError) throw rpcError;
      const result = data as { sale_id: string; sale_number: string; subtotal: number; discount: number; tax_total: number; total: number; currency: string };
      const completed: Sale = { id: result.sale_id, sale_number: result.sale_number, customer_name: customer || 'Cliente general', customer_phone: checkoutPhone, payment_method: payment, currency: result.currency || currency, subtotal: result.subtotal, discount: result.discount, tax_total: result.tax_total, total: result.total, created_at: new Date().toISOString(), status: 'completed' };
      setLastSale(completed); setSales(current => [completed, ...current]); setNotice('¡Venta registrada! El inventario y la contabilidad se actualizaron.');
      if (checkoutPhone) {
        const publicStoreUrl = `${DEFAULT_PUBLIC_APP_ORIGIN}/tienda/${encodeURIComponent(store.slug)}`;
        const itemLines = cart.map(line => '• ' + line.product.name + ' × ' + line.quantity + ': ' + money(Number(line.product.price) * line.quantity, completed.currency)).join('\n');
        const receiptMessage = [
          '*' + store.storeName + '*',
          '*Comprobante de compra*',
          'Factura: ' + completed.sale_number,
          'Fecha: ' + new Date(completed.created_at).toLocaleString('es-NI'),
          'Cliente: ' + completed.customer_name,
          '',
          itemLines,
          '',
          'Subtotal: ' + money(Number(completed.subtotal), completed.currency),
          'Descuento: -' + money(Number(completed.discount), completed.currency),
          'Impuestos: ' + money(Number(completed.tax_total), completed.currency),
          '*TOTAL: ' + money(Number(completed.total), completed.currency) + '*',
          'Pago: ' + (paymentLabels[completed.payment_method] || completed.payment_method),
          '',
          '¡Gracias por su compra!',
          '',
          'Visita nuestra tienda en línea:',
          publicStoreUrl
        ].join('\n');
        const url = 'https://wa.me/' + whatsappDigits + '?text=' + encodeURIComponent(receiptMessage);
        if (whatsappWindow && !whatsappWindow.closed) whatsappWindow.location.href = url;
        else setWhatsAppUrl(url);
      }
      const { data: clearedCart, error: clearError } = await supabase.rpc('pos_clear_live_cart', { p_store_id: store.id, p_expected_revision: checkoutRevision });
      if (clearError) setError('Venta cobrada, pero no se pudo limpiar la factura compartida: ' + clearError.message);
      else applyLiveCart(clearedCart);
      setCustomer('Cliente general'); setPhone(''); setDiscount('0'); setNotes(''); setCashReceived(''); setTab('history');
      await load();
    } catch (cause) {
      if (whatsappWindow && !whatsappWindow.closed) whatsappWindow.close();
      const errorMessage = cause instanceof Error ? cause.message : typeof cause === 'object' && cause !== null && 'message' in cause && typeof cause.message === 'string' ? cause.message : 'No se pudo completar la venta.';
      setError(errorMessage);
    }
    finally { setSaving(false); }
  };

  const printReceipt = (sale: Sale) => {
    const w = window.open('', '_blank', 'width=420,height=720');
    if (!w) { setError('Permite las ventanas emergentes para imprimir el recibo.'); return; }
    w.document.write(`<!doctype html><html><head><title>${sale.sale_number}</title><style>body{font:14px Arial,sans-serif;max-width:340px;margin:24px auto;color:#111}h2,p{text-align:center;margin:6px 0}.line{border-top:1px dashed #888;margin:12px 0}.row{display:flex;justify-content:space-between;margin:8px 0}.total{font-size:20px;font-weight:bold}</style></head><body><h2>WhatsShop POS</h2><p>${store.storeName}</p><p>Recibo de venta</p><div class="line"></div><div class="row"><span>Factura</span><b>${sale.sale_number}</b></div><div class="row"><span>Fecha</span><span>${new Date(sale.created_at).toLocaleString('es-NI')}</span></div><div class="row"><span>Cliente</span><span>${sale.customer_name}</span></div><div class="row"><span>Pago</span><span>${paymentLabels[sale.payment_method] || sale.payment_method}</span></div><div class="line"></div><div class="row"><span>Subtotal</span><span>${money(Number(sale.subtotal),sale.currency)}</span></div><div class="row"><span>Descuento</span><span>-${money(Number(sale.discount),sale.currency)}</span></div><div class="row"><span>Impuestos</span><span>${money(Number(sale.tax_total),sale.currency)}</span></div><div class="line"></div><div class="row total"><span>TOTAL</span><span>${money(Number(sale.total),sale.currency)}</span></div><div class="line"></div><p>¡Gracias por su compra!</p><script>window.onload=()=>window.print()<\/script></body></html>`);
    w.document.close();
  };

  return <section className="whats-shop-pos min-h-[calc(100vh-7rem)] space-y-5 text-foreground">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3"><button onClick={onExit} className="rounded-xl border border-border p-2 hover:bg-muted" aria-label="Volver"><ArrowLeft size={19}/></button><div><div className="flex items-center gap-2"><h1 className="text-2xl font-bold tracking-tight">WhatsShop POS</h1><span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">Incluido en tu membresía</span></div><p className="text-sm text-muted-foreground">Punto de venta · {store.storeName}</p></div></div>
      <div className="flex flex-wrap gap-2"><button onClick={() => setTab('sale')} className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${tab === 'sale' ? 'bg-primary text-primary-foreground' : 'border border-border hover:bg-muted'}`}><ShoppingBag className="mr-2 inline" size={16}/>Nueva venta</button><button onClick={() => setTab('history')} className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${tab === 'history' ? 'bg-primary text-primary-foreground' : 'border border-border hover:bg-muted'}`}><Clock3 className="mr-2 inline" size={16}/>Historial</button><button onClick={() => setTab('devices')} className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${tab === 'devices' ? 'bg-primary text-primary-foreground' : 'border border-border hover:bg-muted'}`}><CreditCard className="mr-2 inline" size={16}/>Dispositivos</button></div>
    </header>
    <div className="grid gap-3 sm:grid-cols-3"><div className="rounded-2xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Ventas de hoy</p><p className="mt-1 text-2xl font-bold">{money(todayTotal,currency)}</p></div><div className="rounded-2xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Facturas registradas</p><p className="mt-1 text-2xl font-bold">{sales.length}</p></div><div className="rounded-2xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Productos disponibles</p><p className="mt-1 text-2xl font-bold">{products.length}</p></div></div>
    {error && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200">{error}</div>}
    {notice && <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"><CheckCircle2 size={18}/>{notice}</div>}
    {tab === 'devices' ? <POSDeviceIntegrations storeId={store.id}/> : tab === 'sale' ? <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_390px]">
      <div className="sticky top-0 z-20 -mx-1 order-1 rounded-2xl border border-primary/30 bg-card/95 p-3 shadow-md backdrop-blur-sm xl:hidden">
        <div className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Total de la venta</p><p className="text-2xl font-extrabold tabular-nums text-primary">{money(total,currency)}</p></div><div className="shrink-0 rounded-xl bg-primary/10 px-3 py-2 text-right"><p className="text-lg font-bold tabular-nums">{cart.reduce((n,x)=>n+x.quantity,0)}</p><p className="text-[10px] text-muted-foreground">artículos</p></div></div>
        <div className="mt-2 flex flex-wrap gap-1.5">{cart.length ? cart.map(x=><span key={x.product.id} className="inline-flex max-w-full items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-foreground"><CheckCircle2 size={13} className="shrink-0 text-primary"/><span className="max-w-[150px] truncate">{x.product.name}</span><span className="text-primary">×{x.quantity}</span></span>) : <span className="text-xs text-muted-foreground">Aún no has agregado productos. Los seleccionados aparecerán aquí.</span>}</div>
      </div>
      <div className="min-w-0 order-2 space-y-4 xl:order-1 xl:col-start-1"><div ref={scanSectionRef} className="rounded-2xl border border-primary/30 bg-primary/5 p-3"><label className="mb-2 flex items-center gap-2 text-sm font-semibold"><Barcode size={18}/>Escanear código de barras o QR</label><div className="flex flex-col gap-2 sm:flex-row"><input type="text" inputMode="text" autoCapitalize="none" spellCheck={false} value={scanCode} onChange={e=>setScanCode(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void handleBarcodeScan(scanCode);}}} placeholder="Escribe o escanea el SKU / código…" autoComplete="off" aria-label="Código SKU o código de barras" className="h-12 min-w-0 flex-1 rounded-xl border border-input bg-background px-4 text-base text-foreground placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-ring"/><button type="button" disabled={!scanCode.trim()} onClick={()=>void handleBarcodeScan(scanCode)} className="min-h-12 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">Agregar código</button><MobileBarcodeScanner onDetected={handleBarcodeScan} onExecuteInvoice={executeInvoice}/></div><p className="mt-1 text-[11px] text-muted-foreground">Usa la cámara trasera del teléfono para leer códigos de barras y QR, o conecta un lector USB/Bluetooth. El código debe estar registrado en el SKU o código del producto.</p></div></div><div className="min-w-0 order-4 space-y-4 xl:order-3 xl:col-start-1"><div className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={18}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar por nombre, código o categoría…" className="h-12 w-full rounded-xl border border-input bg-background pl-10 pr-4 text-sm outline-none focus:ring-2 focus:ring-ring"/></div>
        <div className="flex gap-2 overflow-x-auto pb-1">{categories.map(c=><button key={c} onClick={()=>setCategory(c)} className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold ${category===c?'bg-primary text-primary-foreground':'border border-border hover:bg-muted'}`}>{c}</button>)}</div>
        {loading ? <div className="rounded-2xl border border-border p-10 text-center text-sm text-muted-foreground">Cargando catálogo…</div> : filtered.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{filtered.map(p=><button key={p.id} onClick={()=>void add(p)} aria-pressed={cart.some(x=>x.product.id===p.id)} className={`group relative overflow-hidden rounded-2xl border text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${cart.some(x=>x.product.id===p.id) ? "border-primary bg-primary/10 ring-2 ring-primary/40 shadow-md" : "border-border bg-card hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md"}`}><div className="relative aspect-square bg-muted">{cart.some(x=>x.product.id===p.id) && <div className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-xs font-bold text-primary-foreground shadow-lg"><CheckCircle2 size={14}/><span>Agregado · ×{cart.find(x=>x.product.id===p.id)?.quantity || 0}</span></div>}{p.image_url?<img src={p.image_url} alt="" loading="lazy" className="h-full w-full object-cover"/>:<div className="flex h-full items-center justify-center text-muted-foreground"><Barcode size={32}/></div>}</div><div className="p-3"><p className="line-clamp-2 min-h-10 text-sm font-semibold">{p.name}</p><p className="mt-1 text-sm font-bold text-primary">{money(Number(p.price),currency)}</p><p className="mt-1 text-[11px] text-muted-foreground">{p.stock_quantity === null ? 'Sin control de stock' : `Existencia: ${p.stock_quantity}`}</p><span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary">{cart.some(x=>x.product.id===p.id) ? <><CheckCircle2 size={14}/>Seleccionado · agregar otra unidad</> : <><Plus size={14}/>Agregar</>}</span></div></button>)}</div> : <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">No encontramos productos. Revisa tu búsqueda o agrega productos al catálogo.</div>}
      </div>
      <aside ref={invoiceRef} className="order-3 space-y-4 rounded-2xl border border-border bg-card p-4 xl:order-2 xl:col-start-2 xl:row-start-1 xl:row-span-2 xl:sticky xl:top-24 xl:flex xl:max-h-[calc(100vh-7rem)] xl:flex-col xl:overflow-hidden"><div className="flex items-center justify-between"><h2 className="text-lg font-bold">Factura en vivo</h2><button type="button" onClick={() => scanSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })} className="rounded-lg border border-primary/30 px-3 py-2 text-xs font-semibold text-primary">Seguir escaneando</button><span className="rounded-full bg-muted px-2.5 py-1 text-xs">{cart.reduce((n,x)=>n+x.quantity,0)} artículos</span></div>
        <div className="min-h-0 space-y-4 xl:flex-1 xl:overflow-y-auto xl:pr-1">
        <div className="max-h-64 space-y-3 overflow-y-auto">{cart.length ? cart.map(x=><div key={x.product.id} className="flex items-center gap-2"><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{x.product.name}</p><p className="text-xs text-muted-foreground">{money(Number(x.product.price),currency)}</p></div><div className="flex items-center gap-1"><button onClick={()=>void changeQty(x.product.id,-1)} className="rounded-lg border border-border p-1.5"><Minus size={13}/></button><span className="w-6 text-center text-sm font-semibold">{x.quantity}</span><button onClick={()=>void add(x.product)} className="rounded-lg border border-border p-1.5"><Plus size={13}/></button></div><button onClick={()=>void changeQty(x.product.id,-x.quantity)} className="p-1.5 text-muted-foreground hover:text-red-600" aria-label="Quitar"><Trash2 size={15}/></button></div>) : <p className="py-8 text-center text-sm text-muted-foreground">Selecciona productos para comenzar.</p>}</div>
        <div className="space-y-2 border-t border-border pt-3"><label className="block text-xs font-medium">Nombre del cliente<input value={customer} onChange={e=>setCustomer(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"/></label><label className="block text-xs font-medium">WhatsApp del cliente (opcional)<input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={e=>setPhone(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm" placeholder="+505 8888 8888"/><span className="mt-1 block text-[10px] text-muted-foreground">Incluye el código de país. Al cobrar, se abrirá WhatsApp con el comprobante preparado.</span></label><div className="grid grid-cols-2 gap-2"><label className="block text-xs font-medium">Descuento<input type="number" min="0" max={subtotal} value={discount} onChange={e=>setDiscount(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"/></label><label className="block text-xs font-medium">Forma de pago<select value={payment} onChange={e=>setPayment(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-2 text-sm"><option value="cash">Efectivo</option><option value="transfer">Transferencia</option><option value="card">Tarjeta</option><option value="other">Otro</option></select></label></div>{payment === 'cash' && <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-3 dark:border-emerald-800 dark:bg-emerald-950/20"><label className="block text-xs font-semibold">Efectivo recibido del cliente<input type="number" min="0" step="0.01" inputMode="decimal" value={cashReceived} onChange={e=>setCashReceived(e.target.value)} placeholder={total.toFixed(2)} className="mt-1 h-11 w-full rounded-lg border border-input bg-background px-3 text-base font-semibold"/><span className="mt-1 block text-[10px] text-muted-foreground">Deja vacío si el cliente entrega el importe exacto.</span></label><div className="mt-3 flex items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Total de la factura</span><strong>{money(total,currency)}</strong></div><div className="mt-2 flex items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Dinero recibido</span><strong>{money(cashReceivedAmount,currency)}</strong></div>{cashShortage > 0 ? <div role="alert" className="mt-3 rounded-lg bg-amber-100 px-3 py-2 text-sm font-bold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">Falta por pagar: {money(cashShortage,currency)}</div> : <div role="status" className="mt-3 rounded-lg bg-emerald-100 px-3 py-3 text-base font-extrabold text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">Cambio que debes devolver: {money(cashChange,currency)}</div>}</div>}<label className="block text-xs font-medium">Notas<input value={notes} onChange={e=>setNotes(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm" placeholder="Opcional"/></label></div>
        <div className="space-y-2 border-t border-border pt-3 text-sm"><div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span>{money(subtotal,currency)}</span></div><div className="flex justify-between text-muted-foreground"><span>Descuento</span><span>-{money(discountAmount,currency)}</span></div><div className="flex justify-between text-muted-foreground"><span>Impuestos ({taxRate}%)</span><span>{money(tax,currency)}</span></div><div className="flex justify-between border-t border-border pt-2 text-lg font-bold"><span>Total</span><span>{money(total,currency)}</span></div></div>
        </div>
        <button disabled={!cart.length||saving} onClick={()=>void checkout()} className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-extrabold transition-all duration-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500/30 disabled:cursor-not-allowed ${cart.length && !saving ? "bg-emerald-600 text-white shadow-lg shadow-emerald-600/25 ring-2 ring-emerald-500/40 hover:bg-emerald-700 active:scale-[0.99]" : "bg-slate-200 text-slate-500 shadow-none dark:bg-slate-800 dark:text-slate-400"}`}>{saving?<><span className="animate-spin">◌</span>Procesando venta…</>:<><Wallet size={18}/>Cobrar {money(total,currency)}</>}</button><p className="text-center text-[11px] text-muted-foreground">La venta se guarda en la contabilidad y descuenta existencias.</p>
      </aside>
    </div> : <div className="overflow-hidden rounded-2xl border border-border bg-card"><div className="border-b border-border p-4"><h2 className="font-bold">Historial de ventas</h2><p className="text-xs text-muted-foreground">Últimas 100 facturas presenciales</p></div>{sales.length?<div className="divide-y divide-border">{sales.map(s=><div key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div className="min-w-0"><p className="font-semibold">{s.sale_number}</p><p className="text-xs text-muted-foreground">{s.customer_name} · {new Date(s.created_at).toLocaleString('es-NI')} · {paymentLabels[s.payment_method]||s.payment_method}</p></div><div className="flex items-center gap-3"><span className="font-bold">{money(Number(s.total),s.currency)}</span><button onClick={()=>printReceipt(s)} className="rounded-lg border border-border p-2 hover:bg-muted" aria-label="Imprimir recibo"><Printer size={17}/></button></div></div>)}</div>:<div className="p-12 text-center text-sm text-muted-foreground">Todavía no hay ventas presenciales.</div>}</div>}
    {lastSale && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 dark:bg-emerald-950/20"><div><p className="font-semibold text-emerald-900 dark:text-emerald-200">Venta completada · {lastSale.sale_number}</p><p className="text-sm text-emerald-800 dark:text-emerald-300">Total: {money(Number(lastSale.total),lastSale.currency)}</p></div><div className="flex flex-wrap gap-2">{whatsAppUrl && <button onClick={()=>window.open(whatsAppUrl, '_blank')} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white">Abrir WhatsApp</button>}<button onClick={()=>printReceipt(lastSale)} className="inline-flex items-center gap-2 rounded-xl border border-emerald-700/30 px-3 py-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200"><Printer size={16}/>Imprimir recibo</button><button onClick={()=>setLastSale(null)} className="rounded-xl p-2 text-emerald-900 dark:text-emerald-200" aria-label="Cerrar"><X size={17}/></button></div></div>}
  </section>;
}
