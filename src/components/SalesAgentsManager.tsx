import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, RefreshCw, UserPlus, KeyRound, Link as LinkIcon } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Agent = { id: string; user_id: string; name: string; email: string; phone: string; referral_code: string; referral_url: string | null; status: 'active' | 'blocked' | 'disabled' | 'deleted'; created_at: string };
type Commission = { id: string; agent_id: string; plan: string; commission_percent: number };
type Withdrawal = { id: string; agent_id: string; amount_usd: number; status: string; bank_name_snapshot: string; account_holder_snapshot: string; account_number_snapshot: string; created_at: string };
type CredentialNotice = { email: string; password: string; url?: string };
const PLANS = ['free', 'pro', 'business', 'enterprise'];

export function SalesAgentsManager() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [commissions, setCommissions] = useState<Commission[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [rates, setRates] = useState<Record<string, number>>({ free: 30, pro: 30, business: 30, enterprise: 30 });
  const [createdCredential, setCreatedCredential] = useState<CredentialNotice | null>(null);
  const [resetCredential, setResetCredential] = useState<CredentialNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setBusy(true);
    setMessage('');
    try {
      const [a, c, w] = await Promise.all([
        supabase.from('sales_agents').select('id,user_id,name,email,phone,referral_code,referral_url,status,created_at').order('created_at', { ascending: false }),
        supabase.from('sales_agent_plan_commissions').select('id,agent_id,plan,commission_percent'),
        supabase.from('sales_agent_withdrawals').select('id,agent_id,amount_usd,status,bank_name_snapshot,account_holder_snapshot,account_number_snapshot,created_at').order('created_at', { ascending: false }),
      ]);
      if (a.error) throw a.error;
      if (c.error) throw c.error;
      if (w.error) throw w.error;
      setAgents((a.data || []) as Agent[]);
      setCommissions((c.data || []) as Commission[]);
      setWithdrawals((w.data || []) as Withdrawal[]);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'No se pudo cargar la gestión de promotores.');
    } finally { setBusy(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const createAgent = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setMessage(''); setCreatedCredential(null);
    try {
      const { data, error } = await supabase.functions.invoke('admin-create-sales-agent', {
        body: { name, email, phone, commissions: rates },
      });
      if (error) {
        const context = (error as { context?: Response }).context;
        if (context) {
          const payload = await context.clone().json().catch(() => null) as { error?: string } | null;
          if (payload?.error) throw new Error(payload.error);
        }
        throw error;
      }
      if (data?.error) throw new Error(data.error);
      if (!data?.agent || typeof data?.temporary_password !== 'string' || !data.temporary_password) {
        throw new Error('El servidor no confirmó la creación del promotor. Actualiza la lista antes de volver a intentarlo.');
      }
      setCreatedCredential({ email: data.agent.email, password: data.temporary_password, url: data.referral_url });
      setName(''); setEmail(''); setPhone('');
      await load();
      setMessage('Promotor creado. La contraseña se muestra ahora; guárdala o cámbiala desde su ficha.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'No se pudo crear el promotor.');
    } finally { setBusy(false); }
  };

  const resetPassword = async (agent: Agent) => {
    const chosen = window.prompt(`Nueva contraseña para ${agent.email}. Déjala vacía para generar una contraseña segura automáticamente. Mínimo 10 caracteres si la escribes:`);
    if (chosen === null) return;
    if (chosen && chosen.length < 10) { setMessage('La contraseña debe tener al menos 10 caracteres.'); return; }
    setBusy(true); setMessage(''); setResetCredential(null);
    try {
      const { data, error } = await supabase.functions.invoke('admin-reset-sales-agent-password', {
        body: { agent_id: agent.id, new_password: chosen || undefined },
      });
      if (error) throw error;
      if (data?.success !== true || typeof data?.temporary_password !== 'string' || !data.temporary_password) {
        throw new Error(data?.error || 'Supabase no confirmó el cambio de contraseña.');
      }
      setResetCredential({ email: agent.email, password: data.temporary_password });
      setMessage(`Supabase confirmó que la contraseña se actualizó para ${agent.name}. Copia y entrega la nueva contraseña al promotor.`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'No se pudo cambiar la contraseña.');
    } finally { setBusy(false); }
  };

  const changeStatus = async (agent: Agent, status: Agent['status']) => {
    if (status === 'deleted' && !window.confirm('¿Marcar este promotor como eliminado? Se conservará su historial de comisiones.')) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('sales_agents').update({ status, updated_at: new Date().toISOString() }).eq('id', agent.id);
      if (error) throw error;
      setMessage(`Estado de ${agent.name} actualizado a ${status}.`);
      await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : 'No se pudo actualizar el estado.'); }
    finally { setBusy(false); }
  };

  const saveRates = async (agent: Agent) => {
    setBusy(true);
    try {
      const rows = PLANS.map((plan) => ({ agent_id: agent.id, plan, commission_percent: Number(rates[`${agent.id}:${plan}`] ?? commissions.find((c) => c.agent_id === agent.id && c.plan === plan)?.commission_percent ?? 0) }));
      const { error } = await supabase.from('sales_agent_plan_commissions').upsert(rows, { onConflict: 'agent_id,plan' });
      if (error) throw error;
      setMessage(`Comisiones actualizadas para ${agent.name}.`);
      await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : 'No se pudieron guardar las comisiones.'); }
    finally { setBusy(false); }
  };

  const reviewWithdrawal = async (id: string, decision: 'approved' | 'rejected' | 'paid') => {
    const note = decision === 'rejected' ? window.prompt('Motivo del rechazo (opcional):') || '' : '';
    const reference = decision === 'paid' ? window.prompt('Referencia del pago (opcional):') || '' : '';
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_review_sales_agent_withdrawal', { p_withdrawal_id: id, p_decision: decision, p_note: note, p_payment_reference: reference });
      if (error) throw error;
      setMessage('Solicitud de retiro actualizada.');
      await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : 'No se pudo procesar el retiro.'); }
    finally { setBusy(false); }
  };

  const copyCredentials = (credential: CredentialNotice) => void navigator.clipboard.writeText(
    `Correo: ${credential.email}\nContraseña nueva: ${credential.password}${credential.url ? `\nEnlace: ${credential.url}` : ''}`
  );

  return <section className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-base font-semibold">Promotores comerciales</h2><p className="text-xs text-[#5C5B57]">Crea enlaces exclusivos, define comisiones por plan y administra accesos y retiros.</p></div>
      <button type="button" onClick={() => void load()} disabled={busy} className="min-h-9 rounded-lg border border-black/15 bg-white px-3 text-xs inline-flex items-center gap-2"><RefreshCw className="h-3.5 w-3.5"/>Actualizar</button>
    </div>
    {message && <p role="status" className="rounded-lg border border-black/10 bg-white p-3 text-xs">{message}</p>}
    <form onSubmit={createAgent} className="rounded-xl border border-black/10 bg-white p-4 sm:p-5 space-y-3">
      <h3 className="text-sm font-semibold inline-flex items-center gap-2"><UserPlus className="h-4 w-4"/>Agregar promotor</h3>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="text-xs">Nombre<input required minLength={2} value={name} onChange={e=>setName(e.target.value)} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"/></label>
        <label className="text-xs">Correo electrónico<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"/></label>
        <label className="text-xs">Teléfono<input required value={phone} onChange={e=>setPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"/></label>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">{PLANS.map(plan=><label key={plan} className="text-[11px] capitalize">{plan}<span className="flex items-center gap-1 mt-1"><input type="number" min="0" max="100" step="0.01" value={rates[plan]} onChange={e=>setRates(s=>({...s,[plan]:Number(e.target.value)}))} className="w-full min-w-0 rounded border border-black/15 px-2 py-2 text-xs"/><span>%</span></span></label>)}</div>
      <button disabled={busy} className="min-h-10 rounded-lg bg-[#1B5E3A] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{busy ? 'Procesando…' : 'Crear promotor y enlace'}</button>
    </form>
    {createdCredential && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2 text-xs">
      <p className="font-semibold text-emerald-900">Cuenta creada · credenciales iniciales</p>
      <p>Correo: <strong>{createdCredential.email}</strong></p>
      <p>Contraseña temporal: <code className="select-all">{createdCredential.password}</code></p>
      {createdCredential.url && <p className="break-all">Enlace exclusivo: <a className="underline" href={createdCredential.url} target="_blank" rel="noreferrer">{createdCredential.url}</a></p>}
      <button type="button" onClick={()=>copyCredentials(createdCredential)} className="inline-flex items-center gap-2 rounded border border-emerald-300 px-3 py-2"><Copy className="h-3.5 w-3.5"/>Copiar datos</button>
    </div>}
    {resetCredential && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2 text-xs">
      <p className="font-semibold">Nueva contraseña generada</p>
      <p>Cuenta: <strong>{resetCredential.email}</strong></p>
      <p>Contraseña: <code className="select-all">{resetCredential.password}</code></p>
      <p>Guárdala ahora. Por seguridad no se almacena ni se puede recuperar después.</p>
      <button type="button" onClick={()=>copyCredentials(resetCredential)} className="inline-flex items-center gap-2 rounded border border-amber-300 px-3 py-2"><Copy className="h-3.5 w-3.5"/>Copiar contraseña</button>
    </div>}
    <div className="rounded-xl border border-black/10 bg-white p-4 space-y-3">
      <h3 className="text-sm font-semibold">Promotores registrados ({agents.length})</h3>
      {agents.length === 0 ? <p className="text-xs text-[#5C5B57]">Todavía no hay promotores.</p> : agents.map(agent=><article key={agent.id} className="rounded-lg border border-black/10 p-3 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-semibold">{agent.name}</p><p className="text-xs text-[#5C5B57]">{agent.email} · {agent.phone}</p><p className="text-[11px] mt-1 break-all">Código: <strong>{agent.referral_code}</strong> · {agent.status}</p></div>
          <select aria-label={`Estado de ${agent.name}`} value={agent.status} disabled={busy} onChange={e=>void changeStatus(agent,e.target.value as Agent['status'])} className="rounded-lg border border-black/15 bg-white px-2 py-2 text-xs"><option value="active">Activo</option><option value="blocked">Bloqueado</option><option value="disabled">Desactivado</option><option value="deleted">Eliminado (histórico)</option></select>
        </div>
        <div className="rounded-lg bg-[#F7F7F5] p-3 space-y-2">
          <p className="text-xs font-semibold inline-flex items-center gap-2"><LinkIcon className="h-3.5 w-3.5"/>Enlace permanente del promotor</p>
          <p className="break-all text-xs">{agent.referral_url || `https://whatsshop.lovable.app/crear?ref=${agent.referral_code}`}</p>
          <button type="button" onClick={()=>void navigator.clipboard.writeText(agent.referral_url || `https://whatsshop.lovable.app/crear?ref=${agent.referral_code}`)} className="inline-flex items-center gap-2 rounded border border-black/15 bg-white px-3 py-2 text-xs"><Copy className="h-3.5 w-3.5"/>Copiar enlace</button>
        </div>
        <button type="button" disabled={busy} onClick={()=>void resetPassword(agent)} className="inline-flex items-center gap-2 rounded-lg border border-black/15 px-3 py-2 text-xs"><KeyRound className="h-3.5 w-3.5"/>Cambiar / restablecer contraseña</button>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">{PLANS.map(plan=>{const current=commissions.find(c=>c.agent_id===agent.id&&c.plan===plan)?.commission_percent??0;return <label key={plan} className="text-[11px] capitalize">{plan}<span className="flex items-center gap-1 mt-1"><input type="number" min="0" max="100" step="0.01" defaultValue={current} onChange={e=>setRates(s=>({...s,[`${agent.id}:${plan}`]:Number(e.target.value)}))} className="w-full min-w-0 rounded border border-black/15 px-2 py-2 text-xs"/><span>%</span></span></label>})}</div>
        <button type="button" disabled={busy} onClick={()=>void saveRates(agent)} className="rounded-lg border border-black/15 px-3 py-2 text-xs">Guardar comisiones</button>
        <p className="text-[11px] text-[#5C5B57]">Registrado: {new Date(agent.created_at).toLocaleDateString()}</p>
      </article>)}
    </div>
    <div className="rounded-xl border border-black/10 bg-white p-4 space-y-3">
      <h3 className="text-sm font-semibold">Solicitudes de retiro ({withdrawals.length})</h3>
      {withdrawals.length===0?<p className="text-xs text-[#5C5B57]">No hay solicitudes.</p>:withdrawals.map(w=><article key={w.id} className="rounded-lg border border-black/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs"><p className="font-semibold">{agents.find(a=>a.id===w.agent_id)?.name||'Promotor'} · ${Number(w.amount_usd).toFixed(2)} USD</p><p>{w.bank_name_snapshot} · {w.account_holder_snapshot} · {w.account_number_snapshot}</p><p className="text-[#5C5B57]">{w.status} · {new Date(w.created_at).toLocaleString()}</p></div>
        {w.status==='pending'?<div className="flex gap-2"><button type="button" disabled={busy} onClick={()=>void reviewWithdrawal(w.id,'approved')} className="rounded-lg bg-[#1B5E3A] px-3 py-2 text-xs text-white">Aprobar</button><button type="button" disabled={busy} onClick={()=>void reviewWithdrawal(w.id,'rejected')} className="rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700">Rechazar</button></div>:w.status==='approved'?<button type="button" disabled={busy} onClick={()=>void reviewWithdrawal(w.id,'paid')} className="rounded-lg bg-[#171716] px-3 py-2 text-xs text-white">Marcar pagado</button>:null}
      </article>)}
    </div>
  </section>;
}
