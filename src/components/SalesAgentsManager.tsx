import { useCallback, useEffect, useState } from 'react';
import { Copy, RefreshCw, UserCheck, UserMinus, Link as LinkIcon } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { AdminStoreAttribution } from './AdminStoreAttribution';
import { PromoterLocationTrackingAdmin } from './PromoterLocationTrackingAdmin';
import { AdminSalesAgentDashboardView } from './AdminSalesAgentDashboardView';

type Agent = { id:string; user_id:string; name:string; email:string; phone:string; referral_code:string; referral_url:string|null; status:'active'|'blocked'|'disabled'|'deleted'; directory_access_enabled:boolean; created_at:string };
type Withdrawal = { id:string; agent_id:string; amount_usd:number; status:string; bank_name_snapshot:string; account_holder_snapshot:string; account_number_snapshot:string; created_at:string };
type Account = { uid:string; email:string; owner_name:string; whatsapp_number:string|null };
type CloserAccess = { id:string; user_id:string; status:'active'|'paused'|'disabled' };
const PLANS = ['free','pro','business','enterprise'] as const;
const PLAN_LABELS: Record<(typeof PLANS)[number], string> = { free: 'Inicial', pro: 'Pro', business: 'Empresarial', enterprise: 'Corporativo' };

export function SalesAgentsManager() {
  const [agents,setAgents]=useState<Agent[]>([]);
  const [accounts,setAccounts]=useState<Account[]>([]);
  const [withdrawals,setWithdrawals]=useState<Withdrawal[]>([]);
  const [closerAccess,setCloserAccess]=useState<CloserAccess[]>([]);
  const [directoryAccessOnAssign,setDirectoryAccessOnAssign]=useState<Record<string,boolean>>({});
  const [search,setSearch]=useState('');
  const [globalRates,setGlobalRates]=useState<Record<string,number>>({free:30,pro:30,business:30,enterprise:30});
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [selectedAgentPanel,setSelectedAgentPanel]=useState<string|null>(null);

  const load=useCallback(async()=>{
    setBusy(true);setMessage('');
    try {
      const [a,u,w,g,c]=await Promise.all([
        supabase.from('sales_agents').select('id,user_id,name,email,phone,referral_code,referral_url,status,directory_access_enabled,created_at').order('created_at',{ascending:false}),
        supabase.from('profiles').select('uid,email,owner_name,whatsapp_number').order('created_at',{ascending:false}),
        supabase.from('sales_agent_withdrawals').select('id,agent_id,amount_usd,status,bank_name_snapshot,account_holder_snapshot,account_number_snapshot,created_at').order('created_at',{ascending:false}),
        supabase.from('sales_agent_default_commissions').select('plan,commission_percent'),
        supabase.from('whatsapp_closers').select('id,user_id,status'),
      ]);
      if(a.error) throw a.error;if(u.error) throw u.error;if(w.error) throw w.error;if(g.error) throw g.error;if(c.error) throw c.error;
      setAgents((a.data||[]) as Agent[]);setAccounts((u.data||[]) as Account[]);setWithdrawals((w.data||[]) as Withdrawal[]);setCloserAccess((c.data||[]) as CloserAccess[]);
      setGlobalRates({free:30,pro:30,business:30,enterprise:30,...Object.fromEntries((g.data||[]).map(row=>[row.plan,Number(row.commission_percent)]))});
    } catch(e) {setMessage(e instanceof Error?e.message:'No se pudo cargar la gestión de promotores.');}
    finally{setBusy(false);}
  },[]);
  useEffect(()=>{void load();},[load]);

  // La comisión es una configuración global: mantener todos los paneles administrativos
  // abiertos sincronizados cuando otro administrador la modifica.
  useEffect(()=>{
    const channel=supabase.channel('sales-agent-default-commissions-live')
      .on('postgres_changes',{event:'*',schema:'public',table:'sales_agent_default_commissions'},()=>{void load();})
      .on('postgres_changes',{event:'*',schema:'public',table:'whatsapp_closers'},()=>{void load();})
      .subscribe();
    return ()=>{void supabase.removeChannel(channel);};
  },[load]);

  const setRole=async(userId:string,enabled:boolean,grantDirectoryAccess=false)=>{
    setBusy(true);setMessage('');
    try{
      const {data,error}=await supabase.rpc('admin_set_sales_agent_role',{p_user_id:userId,p_enabled:enabled});
      if(error) throw error;
      if(data?.enabled!==enabled) throw new Error('La base de datos no confirmó el cambio de rol.');
      if(enabled && grantDirectoryAccess){
        const {data:directoryResult,error:directoryError}=await supabase.rpc('admin_set_directory_promoter_access',{p_user_id:userId,p_enabled:true});
        if(directoryError) throw new Error('El rol de promotor se asignó, pero no se pudo habilitar el Directorio: '+directoryError.message);
        if(directoryResult?.enabled!==true) throw new Error('El rol se asignó, pero la base de datos no confirmó el acceso al Directorio.');
      }
      setMessage(enabled?(grantDirectoryAccess?'Promotor asignado con acceso exclusivo al registro del Directorio.':'Rol de promotor asignado. Se generó su enlace y se configuraron las comisiones iniciales.'):'Rol de promotor retirado. Su historial y comisiones se conservaron.');
      await load();
    }catch(e){setMessage(e instanceof Error?e.message:'No se pudo cambiar el rol.');}
    finally{setBusy(false);}
  };

  const setDirectoryAccess=async(agent:Agent,enabled:boolean)=>{
    setBusy(true);setMessage('');
    try{
      const {data,error}=await supabase.rpc('admin_set_directory_promoter_access',{p_user_id:agent.user_id,p_enabled:enabled});
      if(error) throw error;
      if(data?.enabled!==enabled) throw new Error('La base de datos no confirmó el permiso del Directorio.');
      setMessage(enabled?'Acceso exclusivo al registro del Directorio habilitado para '+agent.name+'.':'Acceso al registro del Directorio retirado a '+agent.name+'.');
      await load();
    }catch(e){setMessage(e instanceof Error?e.message:'No se pudo actualizar el acceso al Directorio.');}
    finally{setBusy(false);}
  };

  const setCloserRole=async(agent:Agent,enabled:boolean)=>{
    setBusy(true);setMessage('');
    try{
      const {data,error}=await supabase.rpc('admin_set_whatsapp_closer_for_promoter',{p_user_id:agent.user_id,p_enabled:enabled,p_categories:[],p_departments:[]});
      if(error) throw error;
      if(data?.enabled!==enabled) throw new Error('La base de datos no confirmó el cambio de acceso Closer Digital.');
      setMessage(enabled?agent.name+' ya tiene habilitado Closer Digital.':'Se retiró el acceso Closer Digital de '+agent.name+'.');
      await load();
    }catch(e){setMessage(e instanceof Error?e.message:'No se pudo actualizar el acceso Closer Digital.');}
    finally{setBusy(false);}
  };

  const changeStatus=async(agent:Agent,status:Agent['status'])=>{
    setBusy(true);
    try{
      const {error}=await supabase.from('sales_agents').update({status,updated_at:new Date().toISOString()}).eq('id',agent.id);
      if(error) throw error;setMessage('Estado actualizado.');await load();
    }catch(e){setMessage(e instanceof Error?e.message:'No se pudo actualizar el estado.');}
    finally{setBusy(false);}
  };

  const saveGlobalRates=async()=>{
    setBusy(true);setMessage('');
    try{
      const normalized=Object.fromEntries(PLANS.map(plan=>[plan,Number(globalRates[plan])]));
      if(PLANS.some(plan=>!Number.isFinite(normalized[plan])||normalized[plan]<0||normalized[plan]>100)){
        throw new Error('Cada comisión debe estar entre 0% y 100%.');
      }
      const {data,error}=await supabase.rpc('admin_save_sales_agent_default_commissions',{p_rates:normalized});
      if(error) throw error;
      if(Number(data?.saved)!==PLANS.length) throw new Error('La base de datos no confirmó los cuatro porcentajes. No se mostrará como guardado.');
      const {data:verified,error:verifyError}=await supabase.from('sales_agent_default_commissions').select('plan,commission_percent');
      if(verifyError) throw verifyError;
      const saved=Object.fromEntries((verified||[]).map(row=>[row.plan,Number(row.commission_percent)]));
      const mismatched=PLANS.filter(plan=>saved[plan]!==normalized[plan]);
      if(mismatched.length) throw new Error(`No se confirmó el porcentaje de ${mismatched.map(plan=>PLAN_LABELS[plan]).join(', ')}. Revisa los permisos e inténtalo de nuevo.`);
      setGlobalRates(saved);
      setMessage('Comisiones guardadas y verificadas. Los cambios se aplican a las próximas membresías aprobadas; las comisiones ya generadas conservan su porcentaje original.');
      await load();
    }catch(e){setMessage(e instanceof Error?e.message:'No se pudieron guardar las comisiones generales.');}
    finally{setBusy(false);}
  };

  const reviewWithdrawal=async(id:string,decision:'approved'|'rejected'|'paid')=>{
    const note=decision==='rejected'?window.prompt('Motivo del rechazo (opcional):')||'':'';
    const reference=decision==='paid'?window.prompt('Referencia del pago (opcional):')||'':'';
    setBusy(true);
    try{
      const {error}=await supabase.rpc('admin_review_sales_agent_withdrawal',{p_withdrawal_id:id,p_decision:decision,p_note:note,p_payment_reference:reference});
      if(error) throw error;setMessage('Solicitud de retiro actualizada.');await load();
    }catch(e){setMessage(e instanceof Error?e.message:'No se pudo procesar el retiro.');}
    finally{setBusy(false);}
  };

  const filtered=accounts.filter(a=>`${a.owner_name} ${a.email}`.toLowerCase().includes(search.trim().toLowerCase()));
  const linkFor=(agent:Agent)=>`${window.location.origin}/crear?ref=${agent.referral_code}`;

  return <section className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-semibold">Promotores comerciales</h2><p className="text-xs text-[#5C5B57]">Los promotores se registran como usuarios normales. Aquí el administrador les asigna o retira el rol.</p></div><div className="flex flex-wrap gap-2"><a href="/admin/closer-workspace" className="min-h-9 rounded-lg bg-[#1B5E3A] px-3 py-2 text-xs font-semibold text-white inline-flex items-center gap-2">Abrir panel administrador Closer</a><button type="button" onClick={()=>void load()} disabled={busy} className="min-h-9 rounded-lg border border-black/15 bg-white px-3 text-xs inline-flex items-center gap-2"><RefreshCw className="h-3.5 w-3.5"/>Actualizar</button></div></div>
    {message&&<p role="status" className="rounded-lg border border-black/10 bg-white p-3 text-xs">{message}</p>}
    <AdminStoreAttribution />
    <PromoterLocationTrackingAdmin />
    {selectedAgentPanel && <AdminSalesAgentDashboardView userId={selectedAgentPanel} onClose={() => setSelectedAgentPanel(null)} />}
    <section className="rounded-xl border border-emerald-800/20 bg-white p-4 space-y-3">
      <div><h3 className="text-sm font-semibold">Comisiones generales por plan</h3><p className="mt-1 text-xs text-[#5C5B57]">Estos porcentajes se aplican a todos los promotores cuando el administrador general confirma el pago de una membresía. Puedes cambiarlos cuando quieras; no alteran comisiones ya generadas.</p></div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {PLANS.map((plan)=>{return <label key={plan} className="text-xs"><span className="font-medium">{PLAN_LABELS[plan]}</span><span className="mt-1 flex items-center gap-1"><input type="number" min="0" max="100" step="0.01" value={globalRates[plan]??30} disabled={busy} onChange={e=>setGlobalRates(current=>({...current,[plan]:Number(e.target.value)}))} className="w-full min-w-0 rounded-lg border border-black/15 px-3 py-2 text-sm"/><span>%</span></span></label>})}
      </div>
      <button type="button" disabled={busy} onClick={()=>void saveGlobalRates()} className="min-h-10 rounded-lg bg-[#1B5E3A] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">Guardar porcentajes generales</button>
    </section>
    <section className="rounded-xl border border-black/10 bg-white p-4 space-y-3">
      <h3 className="text-sm font-semibold">Asignar rol a una cuenta registrada</h3>
      <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar usuario por nombre o correo" className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm"/>
      <div className="divide-y divide-black/10">
      {filtered.map(account=>{
        const agent=agents.find(a=>a.user_id===account.uid);
        const enabled=Boolean(agent&&agent.status!=='disabled'&&agent.status!=='deleted');
        return <article key={account.uid} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3">
          <div className="min-w-0"><p className="text-sm font-medium">{account.owner_name||'Usuario'}</p><p className="text-xs text-[#5C5B57] break-all">{account.email||'Sin correo'}</p>{agent&&<p className="text-[11px] text-[#5C5B57]">Promotor · {agent.status} · {agent.referral_code}</p>}</div>
          {!enabled&&<label className="flex items-center gap-2 text-[11px] text-[#31543B]"><input type="checkbox" checked={directoryAccessOnAssign[account.uid]===true} onChange={e=>setDirectoryAccessOnAssign(current=>({...current,[account.uid]:e.target.checked}))} />Habilitar también el registro exclusivo en el Directorio</label>}
          {enabled?<button type="button" disabled={busy} onClick={()=>void setRole(account.uid,false)} className="min-h-9 shrink-0 rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700 inline-flex items-center gap-2"><UserMinus className="h-3.5 w-3.5"/>Quitar rol</button>:<button type="button" disabled={busy||agent?.status==='deleted'} onClick={()=>void setRole(account.uid,true,directoryAccessOnAssign[account.uid]===true)} className="min-h-9 shrink-0 rounded-lg bg-[#1B5E3A] px-3 py-2 text-xs text-white inline-flex items-center gap-2"><UserCheck className="h-3.5 w-3.5"/>Asignar promotor</button>}
        </article>;
      })}
      {!filtered.length&&<p className="py-4 text-xs text-[#5C5B57]">No hay cuentas que coincidan con la búsqueda.</p>}
      </div>
    </section>

    <section className="rounded-xl border border-black/10 bg-white p-4 space-y-3">
      <h3 className="text-sm font-semibold">Promotores y comisiones ({agents.length})</h3>
      {!agents.length?<p className="text-xs text-[#5C5B57]">Todavía no hay promotores asignados.</p>:agents.map(agent=><article key={agent.id} className="rounded-lg border border-black/10 p-3 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-semibold">{agent.name}</p><p className="text-xs text-[#5C5B57]">{agent.email} · {agent.phone||'Sin teléfono'}</p><p className="text-[11px] mt-1">{agent.status} · Código: <strong>{agent.referral_code}</strong></p></div>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setSelectedAgentPanel(agent.user_id)} className="min-h-9 rounded-lg border border-emerald-800/30 bg-white px-3 py-2 text-xs font-semibold text-emerald-900">Ver panel del agente</button><select aria-label={`Estado de ${agent.name}`} value={agent.status} disabled={busy} onChange={e=>void changeStatus(agent,e.target.value as Agent['status'])} className="rounded-lg border border-black/15 bg-white px-2 py-2 text-xs"><option value="active">Activo</option><option value="blocked">Bloqueado</option><option value="disabled">Desactivado</option><option value="deleted">Archivado</option></select></div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1B5E3A]/20 bg-[#F7F7F5] p-3"><div><p className="text-xs font-semibold">Acceso exclusivo al Directorio Nacional</p><p className="text-[11px] text-[#5C5B57]">{agent.directory_access_enabled?'Puede registrar comercios independientes.':'No tiene permiso para registrar comercios.'}</p></div><label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={agent.directory_access_enabled} disabled={busy||agent.status!=='active'} onChange={e=>void setDirectoryAccess(agent,e.target.checked)} />Habilitar acceso</label></div>
        <div className="rounded-lg bg-[#F7F7F5] p-3 space-y-2"><p className="text-xs font-semibold inline-flex items-center gap-2"><LinkIcon className="h-3.5 w-3.5"/>Enlace exclusivo</p><p className="break-all text-xs">{linkFor(agent)}</p><button type="button" onClick={()=>void navigator.clipboard.writeText(linkFor(agent))} className="inline-flex items-center gap-2 rounded border border-black/15 bg-white px-3 py-2 text-xs"><Copy className="h-3.5 w-3.5"/>Copiar enlace</button></div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1B5E3A]/20 bg-[#F7F7F5] p-3"><div><p className="text-xs font-semibold">Acceso Closer Digital</p><p className="text-[11px] text-[#5C5B57]">{closerAccess.some(c=>c.user_id===agent.user_id&&c.status==='active')?'Panel de closer habilitado para este promotor.':'El panel de closer está deshabilitado.'}</p></div><div className="flex flex-wrap gap-2">{closerAccess.some(c=>c.user_id===agent.user_id&&c.status==='active')?<><a href={'/admin/closer-workspace?closer='+closerAccess.find(c=>c.user_id===agent.user_id)?.id} className="min-h-9 rounded-lg bg-[#1B5E3A] px-3 py-2 text-xs text-white">Ver panel de este Closer</a><button type="button" disabled={busy} onClick={()=>void setCloserRole(agent,false)} className="min-h-9 rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700">Desactivar closer</button></>:<span className="text-[11px] text-[#5C5B57]">Para agregarlo, utiliza el buscador en Closers Digital.</span>}</div></div>
        <p className="text-xs text-[#5C5B57]">Comisiones aplicadas según la configuración general por plan indicada arriba.</p>
      </article>)}
    </section>
    <section className="rounded-xl border border-black/10 bg-white p-4 space-y-3"><h3 className="text-sm font-semibold">Solicitudes de retiro ({withdrawals.length})</h3>
      {!withdrawals.length?<p className="text-xs text-[#5C5B57]">No hay solicitudes.</p>:withdrawals.map(w=><article key={w.id} className="rounded-lg border border-black/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs"><p className="font-semibold">{agents.find(a=>a.id===w.agent_id)?.name||'Promotor'} · ${Number(w.amount_usd).toFixed(2)} USD</p><p>{w.bank_name_snapshot} · {w.account_holder_snapshot} · {w.account_number_snapshot}</p><p className="text-[#5C5B57]">{w.status} · {new Date(w.created_at).toLocaleString()}</p></div>
        {w.status==='pending'?<div className="flex gap-2"><button type="button" disabled={busy} onClick={()=>void reviewWithdrawal(w.id,'approved')} className="rounded-lg bg-[#1B5E3A] px-3 py-2 text-xs text-white">Aprobar</button><button type="button" disabled={busy} onClick={()=>void reviewWithdrawal(w.id,'rejected')} className="rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700">Rechazar</button></div>:w.status==='approved'?<button type="button" disabled={busy} onClick={()=>void reviewWithdrawal(w.id,'paid')} className="rounded-lg bg-[#171716] px-3 py-2 text-xs text-white">Marcar pagado</button>:null}
      </article>)}
    </section>
  </section>;
}
