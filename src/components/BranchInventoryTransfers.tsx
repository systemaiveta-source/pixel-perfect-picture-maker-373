import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, RefreshCw, XCircle, CheckSquare, Square, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface BranchOption { id:string; groupId:string; primaryStoreId:string; branchName:string; branchStoreId:string; status:string; isPrimary:boolean; }
interface ProductOption { id:string; primaryProductId:string; name:string; category:string; stockQuantity:number; }
interface TransferRow { id:string; sourceBranchId:string; destinationBranchId:string; primaryProductId:string; productName:string; quantity:number; status:string; notes:string; createdAt:string; }
interface Props { branches:BranchOption[]; groupId:string; }

export function BranchInventoryTransfers({branches,groupId}:Props){
 const active=useMemo(()=>branches.filter(b=>b.status==='active'),[branches]);
 const [sourceId,setSourceId]=useState(''); const [destinationId,setDestinationId]=useState('');
 const [products,setProducts]=useState<ProductOption[]>([]); const [categories,setCategories]=useState<string[]>([]); const [categoryFilter,setCategoryFilter]=useState(''); const [search,setSearch]=useState('');
 const [selectedIds,setSelectedIds]=useState<string[]>([]);
 const [quantities,setQuantities]=useState<Record<string,string>>({});
 const [notes,setNotes]=useState(''); const [transfers,setTransfers]=useState<TransferRow[]>([]);
 const [publishToStorefront,setPublishToStorefront]=useState(false); const [storefrontCategory,setStorefrontCategory]=useState(''); const [destinationCategories,setDestinationCategories]=useState<string[]>([]);
 const [historyStatus,setHistoryStatus]=useState<''|'pending'|'approved'|'rejected'|'cancelled'>(''); const [historyProduct,setHistoryProduct]=useState(''); const [historySearch,setHistorySearch]=useState('');
 const [transferView,setTransferView]=useState<'new'|'history'>('new');
 const [busy,setBusy]=useState(false); const [error,setError]=useState(''); const [message,setMessage]=useState('');
 const loadTransfers=useCallback(async()=>{
  const {data,error:e}=await supabase.from('business_branch_inventory_transfers').select('*').eq('group_id',groupId).order('created_at',{ascending:false}).limit(100);
  if(e)throw e;
  const ids=Array.from(new Set((data||[]).map((x:any)=>x.primary_product_id)));
  const primaryStoreId=branches[0]?.primaryStoreId; let productNames:Record<string,string>={};
  if(ids.length&&primaryStoreId){const result=await supabase.from('products').select('id,name').eq('store_id',primaryStoreId).in('id',ids);if(!result.error)for(const p of result.data||[])productNames[p.id]=p.name;}
  setTransfers((data||[]).map((x:any)=>({id:x.id,sourceBranchId:x.source_branch_id,destinationBranchId:x.destination_branch_id,primaryProductId:x.primary_product_id,productName:productNames[x.primary_product_id]||x.primary_product_id,quantity:x.quantity,status:x.status,notes:x.notes,createdAt:x.created_at})));
 },[groupId,branches]);
 useEffect(()=>{if(!sourceId&&active[0])setSourceId(active[0].id);if(!destinationId&&active[1])setDestinationId(active[1].id);},[sourceId,destinationId,active]);
 const loadDestinationCategories=useCallback(async()=>{const destination=active.find(b=>b.id===destinationId);if(!destination){setDestinationCategories([]);setStorefrontCategory('');return;}const {data,error:e}=await supabase.from('categories').select('name').eq('store_id',destination.branchStoreId).order('sort_order').order('name');if(e)throw e;const names=(data||[]).map((x:any)=>String(x.name||'').trim()).filter(Boolean);setDestinationCategories(Array.from(new Set(names)));setStorefrontCategory(current=>current&&names.includes(current)?current:(names[0]||''));},[destinationId,active]);
 const loadProducts=useCallback(async()=>{
  const source=active.find(b=>b.id===sourceId); if(!source){setProducts([]);return;}
  const [productResult,categoryResult]=await Promise.all([
   supabase.from('products').select('id,primary_product_id,name,category,category_data,stock_quantity').eq('store_id',source.branchStoreId).not('stock_quantity','is',null).gt('stock_quantity',0).order('name'),
   supabase.from('categories').select('id,name,sort_order').eq('store_id',source.branchStoreId).order('sort_order').order('name')
  ]);
  if(productResult.error)throw productResult.error;
  if(categoryResult.error)throw categoryResult.error;
  const rows=(productResult.data||[]).map((x:any)=>({id:x.id,primaryProductId:x.primary_product_id||x.id,name:x.name,category:String(x.category||x.category_data?.menuSection||'Sin categoría'),stockQuantity:Number(x.stock_quantity||0)}));
  const names=[...(categoryResult.data||[]).map((x:any)=>String(x.name||'').trim()),...rows.map(p=>p.category)].filter(Boolean);
  setCategories(Array.from(new Set(names)).sort((a,b)=>a.localeCompare(b,'es')));
  setProducts(rows);setSelectedIds([]);setQuantities(Object.fromEntries(rows.map(p=>[p.primaryProductId,'1'])));
 },[sourceId,active]);
 useEffect(()=>{void loadTransfers().catch(e=>setError(e instanceof Error?e.message:'No se pudieron cargar las transferencias.'));},[loadTransfers]);
 useEffect(()=>{void loadProducts().catch(e=>setError(e instanceof Error?e.message:'No se pudo cargar el inventario de origen.'));},[loadProducts]);
 useEffect(()=>{void loadDestinationCategories().catch(e=>setError(e instanceof Error?e.message:'No se pudieron cargar las categorías de destino.'));},[loadDestinationCategories]);
 const names=(id:string)=>{const branch=branches.find(b=>b.id===id);return branch?`${branch.branchName}${branch.isPrimary?' (Tienda principal)':''}`:'Sucursal';};
 const historyReady=Boolean(historyStatus&&historyProduct);
 const historyProducts=Array.from(new Map(transfers.map(t=>[t.primaryProductId,t.productName])).entries());
 const filteredTransfers=transfers.filter(t=>(!historyStatus||t.status===historyStatus)&&(!historyProduct||t.primaryProductId===historyProduct)&&(!historySearch.trim()||[names(t.sourceBranchId),names(t.destinationBranchId),t.productName,t.notes,t.status,new Date(t.createdAt).toLocaleString()].some(value=>value.toLocaleLowerCase().includes(historySearch.trim().toLocaleLowerCase()))));
 const toggleProduct=(id:string)=>setSelectedIds(current=>current.includes(id)?current.filter(x=>x!==id):[...current,id]);
 const selectAll=()=>{const visibleIds=filteredProducts.map(p=>p.primaryProductId);const allVisible=visibleIds.length>0&&visibleIds.every(id=>selectedIds.includes(id));setSelectedIds(current=>allVisible?current.filter(id=>!visibleIds.includes(id)):Array.from(new Set([...current,...visibleIds])));};
 const selectAllStock=()=>{const visibleIds=filteredProducts.map(p=>p.primaryProductId);setSelectedIds(current=>Array.from(new Set([...current,...visibleIds])));setQuantities(current=>({...current,...Object.fromEntries(filteredProducts.map(p=>[p.primaryProductId,String(p.stockQuantity)]))}));};
 const filteredProducts=products.filter(p=>(!categoryFilter||p.category===categoryFilter)&&(!search.trim()||p.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())||p.primaryProductId.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())));
 const selectedProducts=products.filter(p=>selectedIds.includes(p.primaryProductId));
 const selectedQuantity=selectedProducts.reduce((sum,p)=>sum+Math.max(0,Number(quantities[p.primaryProductId]||0)),0);
 const request=async()=>{
  if(!sourceId||!destinationId||sourceId===destinationId||!selectedProducts.length){setError('Selecciona las sucursales y al menos un artículo.');return;}
  if(publishToStorefront&&!storefrontCategory.trim()){setError('Selecciona la categoría donde se mostrarán los artículos en la tienda virtual.');return;}
  const items=selectedProducts.map(p=>({primary_product_id:p.primaryProductId,quantity:Number(quantities[p.primaryProductId]||0)}));
  const invalid=items.find(item=>!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>(products.find(p=>p.primaryProductId===item.primary_product_id)?.stockQuantity||0));
  if(invalid){setError('Revisa las cantidades: deben ser enteras, mayores que cero y no superar las existencias disponibles.');return;}
  setBusy(true);setError('');setMessage('');
  try{
   const {data,error:e}=await supabase.rpc('request_business_branch_inventory_transfers',{p_source_branch_id:sourceId,p_destination_branch_id:destinationId,p_items:items,p_notes:notes,p_publish_to_storefront:publishToStorefront,p_storefront_category:publishToStorefront?storefrontCategory:null});
   if(e)throw e;
   const count=Array.isArray(data)?data.length:items.length;
   setMessage(`${count} artículo(s) enviados para aprobación. ${publishToStorefront?'Se intentarán publicar en la categoría seleccionada, respetando el límite del plan de destino.':'Se transferirán solo al inventario, sin mostrarse en la tienda virtual.'}`);
   setSelectedIds([]);setNotes('');setPublishToStorefront(false);await loadTransfers();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo solicitar la transferencia.');}
  finally{setBusy(false);}
 };
 const review=async(id:string,decision:'approved'|'rejected')=>{
  setBusy(true);setError('');setMessage('');
  try{const {error:e}=await supabase.rpc('review_business_branch_inventory_transfer',{p_transfer_id:id,p_decision:decision,p_notes:decision==='approved'?'Transferencia aprobada':'Transferencia rechazada'});if(e)throw e;setMessage(decision==='approved'?'Inventario transferido y registrado en la contabilidad de ambas sucursales.':'Transferencia rechazada.');await Promise.all([loadTransfers(),loadProducts()]);}
  catch(e){setError(e instanceof Error?e.message:'No se pudo procesar la transferencia.');}
  finally{setBusy(false);}
 };
 return <section className="space-y-4 rounded-xl border border-border p-4">
  <div className="flex items-center gap-2"><ArrowLeftRight size={19} className="text-primary"/><h3 className="font-semibold">Transferencias entre sucursales</h3></div>
  <p className="text-xs text-muted-foreground">Selecciona uno o varios artículos, define cuánto enviar de cada uno o incluye todas las existencias. La solicitud se registra en un solo paso y conserva la aprobación y el registro contable de cada artículo.</p>
  <nav aria-label="Secciones de transferencias" className="grid grid-cols-2 gap-2">
   <button type="button" onClick={()=>setTransferView('new')} aria-current={transferView==='new'?'page':undefined} className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${transferView==='new'?'border-primary bg-primary text-primary-foreground':'border-border bg-background hover:bg-muted'}`}><ArrowLeftRight size={15}/>Nueva transferencia</button>
   <button type="button" onClick={()=>setTransferView('history')} aria-current={transferView==='history'?'page':undefined} className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${transferView==='history'?'border-primary bg-primary text-primary-foreground':'border-border bg-background hover:bg-muted'}`}><Search size={15}/>Historial</button>
  </nav>
  {transferView==='new'&&<div className="space-y-4">{active.length<2?<p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">Necesitas al menos dos sucursales activas para transferir inventario.</p>:<>
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-xs font-medium">Sucursal de origen<select value={sourceId} onChange={e=>{const nextSource=e.target.value;setSourceId(nextSource);if(destinationId===nextSource){const alternate=active.find(branch=>branch.id!==nextSource);if(alternate)setDestinationId(alternate.id);}setSelectedIds([]);}} className="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">{active.map(b=><option key={b.id} value={b.id}>{b.branchName}{b.isPrimary?' · Tienda principal':''}</option>)}</select></label>
    <label className="text-xs font-medium">Sucursal de destino<select value={destinationId} onChange={e=>setDestinationId(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">{active.filter(b=>b.id!==sourceId).map(b=><option key={b.id} value={b.id}>{b.branchName}{b.isPrimary?' · Tienda principal':''}</option>)}</select></label>
   </div>
   <div className="space-y-3 rounded-lg border border-border p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-sm font-semibold">Artículos disponibles</h4><p className="text-[11px] text-muted-foreground">{selectedIds.length} seleccionados · {selectedQuantity} unidades a transferir</p></div>
     <div className="flex flex-wrap gap-2"><button type="button" disabled={!filteredProducts.length} onClick={selectAll} className="rounded-lg border px-3 py-2 text-[11px] font-semibold">Seleccionar categoría/resultados</button><button type="button" disabled={!filteredProducts.length} onClick={selectAllStock} className="rounded-lg border px-3 py-2 text-[11px] font-semibold">Todas las existencias visibles</button></div>
    </div>
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
     <label className="text-xs font-medium">Filtrar por categoría<select value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"><option value="">Todas las categorías</option>{categories.map(category=><option key={category} value={category}>{category}</option>)}</select></label>
     <label className="text-xs font-medium">Buscar producto<div className="relative mt-1"><Search size={15} className="absolute left-3 top-3 text-muted-foreground"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nombre o código del producto" className="min-h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm"/></div></label>
    </div>
    <p className="text-[11px] text-muted-foreground">Mostrando {filteredProducts.length} de {products.length} artículos con existencias. La categoría de origen se conservará en el inventario de destino.</p>
    {!products.length?<p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">No hay artículos con existencias disponibles en la sucursal de origen.</p>:<div className="max-h-80 space-y-2 overflow-y-auto pr-1">
     {filteredProducts.map(p=>{const checked=selectedIds.includes(p.primaryProductId);return <div key={p.primaryProductId} className={`grid grid-cols-[auto_minmax(0,1fr)_100px] items-center gap-3 rounded-lg border p-2.5 ${checked?'border-primary/50 bg-primary/5':'border-border'}`}>
      <button type="button" onClick={()=>toggleProduct(p.primaryProductId)} aria-label={checked?'Quitar artículo':'Seleccionar artículo'} aria-pressed={checked} className="grid h-9 w-9 place-items-center rounded-md text-primary">{checked?<CheckSquare size={19}/>:<Square size={19}/>}</button>
      <button type="button" onClick={()=>toggleProduct(p.primaryProductId)} className="min-w-0 text-left"><span className="block truncate text-xs font-semibold">{p.name}</span><span className="text-[11px] text-muted-foreground">{p.category} · {p.stockQuantity} disponibles</span></button>
      <label className="text-[10px] font-medium text-muted-foreground">Cantidad<input type="number" min="1" max={p.stockQuantity} step="1" value={quantities[p.primaryProductId]||'1'} disabled={!checked||busy} onChange={e=>setQuantities(current=>({...current,[p.primaryProductId]:e.target.value}))} className="mt-1 min-h-9 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:opacity-50"/></label>
     </div>;})}
    </div>}
    {products.length>0&&!filteredProducts.length&&<p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">No hay artículos que coincidan con la categoría o búsqueda seleccionada.</p>}
   </div>
   <div className="space-y-3 rounded-lg border border-border p-3">
    <label className="flex cursor-pointer items-start gap-3 text-sm"><input type="checkbox" checked={publishToStorefront} onChange={e=>setPublishToStorefront(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary"/><span><span className="block text-xs font-semibold">También mostrar los artículos en la tienda virtual / app de destino</span><span className="mt-1 block text-[11px] text-muted-foreground">Si el plan de la tienda destino tiene espacios disponibles, se publicarán al aprobar la transferencia. Si no tiene espacio, quedarán guardados únicamente en el inventario.</span></span></label>
    {publishToStorefront&&<label className="block text-xs font-medium">Categoría de la tienda destino<select value={storefrontCategory} onChange={e=>setStorefrontCategory(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"><option value="">Seleccionar categoría</option>{Array.from(new Set([...destinationCategories,...categories])).map(category=><option key={category} value={category}>{category}</option>)}</select><span className="mt-1 block text-[11px] text-muted-foreground">Si la categoría aún no existe en la tienda destino, se creará automáticamente.</span></label>}
   </div>
   <label className="block text-xs font-medium">Nota (opcional)<input value={notes} onChange={e=>setNotes(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm" placeholder="Motivo del traslado"/></label>
   <button
    type="button"
    disabled={busy||selectedProducts.length===0||sourceId===destinationId}
    onClick={()=>void request()}
    aria-label={busy?'Procesando transferencia':`Transferir ${selectedProducts.length} artículos seleccionados`}
    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-primary bg-primary px-5 py-3 text-sm font-bold text-primary-foreground shadow-md shadow-primary/20 transition-all hover:bg-primary/90 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:border-muted disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none"
   >
    {busy?<RefreshCw size={18} className="animate-spin"/>:<ArrowLeftRight size={18}/>}
    {busy?'Procesando transferencia…':selectedProducts.length>0?`Transferir productos · ${selectedProducts.length} seleccionados`:'Selecciona productos para transferir'}
   </button>
  </>}</div>}
  {transferView==='history'&&<div className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-sm font-semibold">Historial de transferencias</h4><p className="text-[11px] text-muted-foreground">Las solicitudes aprobadas y rechazadas permanecen guardadas para consulta.</p></div><button type="button" onClick={()=>void loadTransfers()} className="text-xs text-primary"><RefreshCw size={13} className="mr-1 inline"/>Actualizar</button></div>
   <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3"><label className="text-xs font-medium">Artículo<select value={historyProduct} onChange={e=>setHistoryProduct(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"><option value="">Selecciona un artículo</option>{historyProducts.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label><label className="text-xs font-medium">Estado<select value={historyStatus} onChange={e=>setHistoryStatus(e.target.value as typeof historyStatus)} className="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"><option value="">Selecciona un estado</option><option value="pending">Pendientes</option><option value="approved">Aprobadas</option><option value="rejected">Rechazadas</option><option value="cancelled">Canceladas</option></select></label><label className="text-xs font-medium">Buscar en el historial<div className="relative mt-1"><Search size={15} className="absolute left-3 top-3 text-muted-foreground"/><input value={historySearch} onChange={e=>setHistorySearch(e.target.value)} placeholder="Producto, sucursal, nota o fecha" className="min-h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm"/></div></label></div>
   {!historyReady?<p className="rounded-lg border border-dashed border-border bg-muted/40 p-4 text-center text-xs text-muted-foreground">Selecciona un artículo y un estado para consultar sus transferencias. No se mostrarán registros hasta completar ambos filtros.</p>:<><p className="text-[11px] text-muted-foreground">{filteredTransfers.length} registro(s) encontrados</p>
   {filteredTransfers.length?filteredTransfers.map(t=><article key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"><div className="min-w-0"><p className="text-xs font-semibold">{names(t.sourceBranchId)} → {names(t.destinationBranchId)}</p><p className="mt-1 text-[11px] text-muted-foreground">{t.productName} · {t.quantity} unidad(es) · {new Date(t.createdAt).toLocaleString()} · {t.status==='pending'?'Pendiente':t.status==='approved'?'Aprobada':t.status==='rejected'?'Rechazada':'Cancelada'}</p>{t.notes&&<p className="mt-1 text-[11px] text-muted-foreground">{t.notes}</p>}</div>{t.status==='pending'&&<div className="flex gap-2"><button type="button" disabled={busy} onClick={()=>void review(t.id,'approved')} className="rounded-lg bg-emerald-700 px-3 py-2 text-[11px] font-bold text-white"><CheckCircle2 size={13} className="mr-1 inline"/>Aprobar</button><button type="button" disabled={busy} onClick={()=>void review(t.id,'rejected')} className="rounded-lg border border-red-300 px-3 py-2 text-[11px] font-semibold text-red-700"><XCircle size={13} className="mr-1 inline"/>Rechazar</button></div>}</article>):<p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">{transfers.length?'No hay transferencias que coincidan con esos filtros.':'Aún no hay transferencias registradas.'}</p>}</>}
  </div>}
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</p>}{message&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{message}</p>}
 </section>;
}
