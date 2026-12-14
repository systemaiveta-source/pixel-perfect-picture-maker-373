import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Store, Users, UserRoundCheck, UserRoundX } from 'lucide-react';
import { supabase } from '../lib/supabase';

type StoreRow = { id:string; store_name:string; slug:string; owner_uid:string; created_at:string; status:string; plan:string };
type ReferralRow = { store_id:string; agent_id:string; referral_code:string; created_at:string };
type AgentRow = { id:string; name:string; email:string; referral_code:string };
type ProfileRow = { uid:string; owner_name:string|null; email:string|null };

async function fetchAll<T>(table:'stores'|'sales_agent_referrals'|'sales_agents'|'profiles', columns:string):Promise<T[]> {
  const rows:T[]=[];
  for(let from=0;from<50000;from+=1000){
    const {data,error}=await supabase.from(table).select(columns).order('created_at',{ascending:false}).range(from,from+999);
    if(error)throw error;
    rows.push(...((data||[]) as T[]));
    if(!data||data.length<1000)break;
  }
  return rows;
}

export function AdminStoreAttribution() {
  const [stores,setStores]=useState<StoreRow[]>([]);
  const [referrals,setReferrals]=useState<ReferralRow[]>([]);
  const [agents,setAgents]=useState<AgentRow[]>([]);
  const [profiles,setProfiles]=useState<ProfileRow[]>([]);
  const [search,setSearch]=useState('');
  const [closerFilter,setCloserFilter]=useState('all');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');

  const load=useCallback(async()=>{
    setBusy(true);setError('');
    try{
      const [storeRows,referralRows,agentRows,profileRows]=await Promise.all([
        fetchAll<StoreRow>('stores','id,store_name,slug,owner_uid,created_at,status,plan'),
        fetchAll<ReferralRow>('sales_agent_referrals','store_id,agent_id,referral_code,created_at'),
        fetchAll<AgentRow>('sales_agents','id,name,email,referral_code'),
        fetchAll<ProfileRow>('profiles','uid,owner_name,email'),
      ]);
      setStores(storeRows);setReferrals(referralRows);setAgents(agentRows);setProfiles(profileRows);
    }catch(e){setError(e instanceof Error?e.message:'No se pudo cargar la atribución de comercios.');}
    finally{setBusy(false);}
  },[]);

  useEffect(()=>{void load();const channel=supabase.channel('admin-store-referrals-live')
    .on('postgres_changes',{event:'*',schema:'public',table:'stores'},()=>void load())
    .on('postgres_changes',{event:'*',schema:'public',table:'sales_agent_referrals'},()=>void load())
    .on('postgres_changes',{event:'*',schema:'public',table:'sales_agents'},()=>void load())
    .subscribe();return()=>{void supabase.removeChannel(channel);};},[load]);

  const rows=useMemo(()=>stores.map(store=>{
    const referral=referrals.find(item=>item.store_id===store.id);
    const agent=referral?agents.find(item=>item.id===referral.agent_id):undefined;
    const owner=profiles.find(item=>item.uid===store.owner_uid);
    return {store,referral,agent,owner};
  }).filter(row=>{
    const query=search.trim().toLowerCase();
    const closerMatch=closerFilter==='all'||(closerFilter==='unattributed'?!row.referral:row.agent?.id===closerFilter);
    const textMatch=!query||[row.store.store_name,row.store.slug,row.owner?.owner_name,row.owner?.email,row.agent?.name,row.agent?.email,row.referral?.referral_code].some(value=>String(value||'').toLowerCase().includes(query));
    return closerMatch&&textMatch;
  }).sort((a,b)=>new Date(b.store.created_at).getTime()-new Date(a.store.created_at).getTime()),[stores,referrals,agents,profiles,search,closerFilter]);

  const attributed=stores.filter(store=>referrals.some(referral=>referral.store_id===store.id)).length;
  const options=[...agents].sort((a,b)=>a.name.localeCompare(b.name));

  return <section className="rounded-xl border border-black/10 bg-white p-4 space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="text-sm font-semibold">Atribución de comercios por Closer</h3><p className="mt-1 text-xs text-[#5C5B57]">Registro de las tiendas creadas mediante enlaces de referido. La atribución se conserva aunque el Closer cambie de estado.</p></div>
      <button type="button" onClick={()=>void load()} disabled={busy} className="min-h-9 rounded-lg border border-black/15 bg-white px-3 text-xs inline-flex items-center gap-2"><RefreshCw className={`h-3.5 w-3.5 ${busy?'animate-spin':''}`}/>Actualizar</button>
    </div>
    {error&&<p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</p>}
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
      <article className="rounded-lg border p-3"><p className="text-xs text-[#5C5B57] inline-flex items-center gap-1"><Store className="h-3.5 w-3.5"/>Comercios registrados</p><p className="mt-1 text-xl font-semibold tabular-nums">{stores.length}</p></article>
      <article className="rounded-lg border p-3"><p className="text-xs text-[#5C5B57] inline-flex items-center gap-1"><UserRoundCheck className="h-3.5 w-3.5"/>Con Closer identificado</p><p className="mt-1 text-xl font-semibold tabular-nums">{attributed}</p></article>
      <article className="rounded-lg border p-3"><p className="text-xs text-[#5C5B57] inline-flex items-center gap-1"><UserRoundX className="h-3.5 w-3.5"/>Sin atribución registrada</p><p className="mt-1 text-xl font-semibold tabular-nums">{Math.max(0,stores.length-attributed)}</p></article>
    </div>
    <div className="flex flex-col sm:flex-row gap-2">
      <div className="relative flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#888]"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar comercio, propietario, correo o Closer" className="w-full rounded-lg border border-black/15 py-2 pl-9 pr-3 text-xs"/></div>
      <select value={closerFilter} onChange={e=>setCloserFilter(e.target.value)} className="rounded-lg border border-black/15 bg-white px-3 py-2 text-xs sm:min-w-52">
        <option value="all">Todos los comercios</option><option value="unattributed">Sin atribución registrada</option>
        {options.map(agent=><option key={agent.id} value={agent.id}>{agent.name}</option>)}
      </select>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-xs">
        <thead><tr className="border-b text-[#5C5B57]"><th className="p-2">Comercio</th><th className="p-2">Propietario</th><th className="p-2">Closer responsable</th><th className="p-2">Código</th><th className="p-2">Registro</th><th className="p-2">Estado / plan</th></tr></thead>
        <tbody>{rows.map(({store,referral,agent,owner})=><tr key={store.id} className="border-b align-top">
          <td className="p-2"><a href={`/tienda/${store.slug}`} target="_blank" rel="noreferrer" className="font-semibold text-[#1B5E3A] underline">{store.store_name}</a><p className="text-[#777]">/{store.slug}</p></td>
          <td className="p-2">{owner?.owner_name||'Propietario'}<p className="text-[#777] break-all">{owner?.email||'—'}</p></td>
          <td className="p-2">{agent?<><span className="font-semibold">{agent.name}</span><p className="text-[#777]">{agent.email||'Promotor'}</p></>:<span className="text-[#777]">Sin atribución registrada</span>}</td>
          <td className="p-2 font-mono">{referral?.referral_code||'—'}</td>
          <td className="p-2 whitespace-nowrap">{new Date(referral?.created_at||store.created_at).toLocaleString()}</td>
          <td className="p-2">{store.status}<p className="text-[#777]">{store.plan}</p></td>
        </tr>)}</tbody>
      </table>
      {!busy&&!rows.length&&<p className="p-4 text-center text-xs text-[#777]">No hay comercios que coincidan con el filtro.</p>}
      {busy&&!stores.length&&<p className="p-4 text-center text-xs text-[#777]">Cargando comercios y referidos…</p>}
    </div>
    <p className="text-[11px] text-[#777] inline-flex items-center gap-1"><Users className="h-3 w-3"/>“Sin atribución registrada” no significa necesariamente que el comercio haya llegado directamente; puede ser un registro anterior al seguimiento por referido.</p>
  </section>;
}
