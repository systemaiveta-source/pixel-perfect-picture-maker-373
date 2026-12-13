import { useEffect, useState } from 'react';
import { UserPlus, Save, ShieldCheck, RefreshCw, UserMinus, Pencil } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Action = 'view' | 'create' | 'edit' | 'delete';
type Module = 'accounting' | 'sales' | 'inventory' | 'settings' | 'payroll';
type Role = { id: string; name: string; description: string; permissions: Record<string, Action[]>; is_active: boolean; store_id: string };
type Assignment = { id: string; user_id: string; role_id: string; user_email: string | null; user_display_name: string | null; is_active: boolean; assigned_at: string };
type Member = { user_id: string; email: string; display_name: string };

const MODULES: Array<{ key: Module; label: string }> = [
  { key: 'accounting', label: 'Contabilidad' },
  { key: 'payroll', label: 'Nóminas y planillas' },
  { key: 'sales', label: 'Ventas y pedidos' },
  { key: 'inventory', label: 'Productos e inventario' },
  { key: 'settings', label: 'Configuración de tienda' },
];
const ACTIONS: Array<{ key: Action; label: string }> = [
  { key: 'view', label: 'Ver' }, { key: 'create', label: 'Crear' },
  { key: 'edit', label: 'Editar' }, { key: 'delete', label: 'Eliminar' },
];

export function StoreTeamRolesManager({ storeId }: { storeId: string }) {
  const [roles, setRoles] = useState<Role[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [permissions, setPermissions] = useState<Record<string, Action[]>>({});
  const [editingRoleId, setEditingRoleId] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [member, setMember] = useState<Member | null>(null);
  const [roleToAssign, setRoleToAssign] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    const [roleResult, assignmentResult] = await Promise.all([
      supabase.from('store_access_roles').select('*').eq('store_id', storeId).order('name'),
      supabase.from('store_user_role_assignments')
        .select('id,user_id,role_id,user_email,user_display_name,is_active,assigned_at')
        .eq('store_id', storeId).order('assigned_at', { ascending: false }),
    ]);
    if (roleResult.error || assignmentResult.error) {
      setMessage(roleResult.error?.message || assignmentResult.error?.message || 'No se pudo cargar el equipo.');
    } else {
      setRoles((roleResult.data || []) as Role[]);
      setAssignments((assignmentResult.data || []) as Assignment[]);
    }
    setLoading(false);
  };

  useEffect(() => { void load(); }, [storeId]);

  const resetForm = () => { setEditingRoleId(''); setName(''); setDescription(''); setPermissions({}); };
  const toggle = (module: Module, action: Action) => setPermissions(current => {
    const values = new Set(current[module] || []);
    if (values.has(action)) values.delete(action); else values.add(action);
    return { ...current, [module]: Array.from(values) };
  });

  const saveRole = async () => {
    if (name.trim().length < 2) { setMessage('Escribe un nombre de rol válido.'); return; }
    setBusy(true); setMessage('');
    const { data: auth } = await supabase.auth.getUser();
    const payload = { name: name.trim(), description: description.trim(), permissions };
    const result = editingRoleId
      ? await supabase.from('store_access_roles').update(payload).eq('id', editingRoleId).eq('store_id', storeId)
      : await supabase.from('store_access_roles').insert({ ...payload, store_id: storeId, created_by: auth.user?.id });
    if (result.error) setMessage(result.error.message);
    else { setMessage(editingRoleId ? 'Permisos del rol actualizados.' : 'Rol creado para esta tienda.'); resetForm(); await load(); }
    setBusy(false);
  };

  const editRole = (role: Role) => {
    setEditingRoleId(role.id); setName(role.name); setDescription(role.description);
    setPermissions(role.permissions || {});
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const lookupMember = async () => {
    if (!memberEmail.trim()) { setMessage('Escribe el correo del usuario registrado.'); return; }
    setBusy(true); setMessage('Buscando cuenta registrada…'); setMember(null);
    const { data, error } = await supabase.rpc('lookup_store_team_member', {
      p_store_id: storeId, p_email: memberEmail.trim(),
    });
    const found = (data || [])[0] as Member | undefined;
    if (error) setMessage(error.message);
    else if (!found) setMessage('No encontramos una cuenta registrada con ese correo. Verifica el email.');
    else { setMember(found); setMessage('Cuenta encontrada. Selecciona el rol que deseas asignarle.'); }
    setBusy(false);
  };

  const assignRole = async () => {
    if (!member || !roleToAssign) { setMessage('Primero busca al usuario y selecciona un rol.'); return; }
    setBusy(true);
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from('store_user_role_assignments').upsert({
      store_id: storeId, user_id: member.user_id, role_id: roleToAssign,
      assigned_by: auth.user?.id, user_email: member.email,
      user_display_name: member.display_name, is_active: true,
    }, { onConflict: 'store_id,user_id' });
    if (error) setMessage(error.message);
    else { setMessage('Rol asignado. El usuario verá solo los módulos autorizados de esta tienda.'); setMember(null); setMemberEmail(''); await load(); }
    setBusy(false);
  };

  const revoke = async (assignment: Assignment) => {
    setBusy(true);
    const { error } = await supabase.from('store_user_role_assignments')
      .update({ is_active: false }).eq('id', assignment.id).eq('store_id', storeId);
    setMessage(error?.message || 'Acceso revocado.');
    await load(); setBusy(false);
  };

  const deactivateRole = async (role: Role) => {
    setBusy(true);
    const { error } = await supabase.from('store_access_roles')
      .update({ is_active: false }).eq('id', role.id).eq('store_id', storeId);
    setMessage(error?.message || 'Rol desactivado.');
    await load(); setBusy(false);
  };

  if (loading) return <div className="rounded-xl border border-black/10 bg-white p-5 text-sm text-neutral-500">Cargando equipo y permisos…</div>;

  return <section className="space-y-5">
    <div className="rounded-xl border border-black/10 bg-white p-5 sm:p-6 space-y-4">
      <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-emerald-700" /><h2 className="text-base font-semibold">{editingRoleId ? 'Editar rol de esta tienda' : 'Crear rol para mi equipo'}</h2></div>
      <p className="text-sm text-neutral-600">Como propietario puedes crear tus propios perfiles de acceso. Estos permisos solo aplican a { 'esta tienda' } y no dan acceso al panel de administrador general.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium">Nombre del rol<input value={name} onChange={e => setName(e.target.value)} placeholder="Ej. Contador" className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2.5 text-sm" /></label>
        <label className="text-xs font-medium">Descripción<input value={description} onChange={e => setDescription(e.target.value)} placeholder="Responsable de contabilidad" className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2.5 text-sm" /></label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {MODULES.map(module => <div key={module.key} className="rounded-lg border border-black/10 p-3">
          <h3 className="mb-2 text-sm font-semibold">{module.label}</h3>
          <div className="flex flex-wrap gap-x-4 gap-y-2">{ACTIONS.map(action => <label key={action.key} className="inline-flex items-center gap-1.5 text-xs"><input type="checkbox" checked={(permissions[module.key] || []).includes(action.key)} onChange={() => toggle(module.key, action.key)} />{action.label}</label>)}</div>
        </div>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy} onClick={() => void saveRole()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#171716] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Save className="h-4 w-4" />{editingRoleId ? 'Guardar cambios' : 'Crear rol'}</button>
        {editingRoleId && <button onClick={resetForm} className="min-h-10 rounded-lg border px-4 text-sm">Cancelar edición</button>}
      </div>
    </div>

    <div className="rounded-xl border border-black/10 bg-white p-5 sm:p-6 space-y-4">
      <div className="flex items-center gap-2"><UserPlus className="h-5 w-5 text-emerald-700" /><h2 className="text-base font-semibold">Asignar rol a un usuario registrado</h2></div>
      <p className="text-xs text-neutral-600">Busca por correo exacto. Solo se mostrarán cuentas que ya estén registradas en WhatsShop.</p>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <input type="email" value={memberEmail} onChange={e => { setMemberEmail(e.target.value); setMember(null); }} placeholder="correo@ejemplo.com" className="min-h-10 rounded-lg border border-black/15 px-3 text-sm" />
        <button disabled={busy} onClick={() => void lookupMember()} className="min-h-10 rounded-lg border px-4 text-sm font-semibold disabled:opacity-50">Buscar usuario</button>
      </div>
      {member && <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="text-sm"><strong>{member.display_name || member.email}</strong><p className="text-xs text-neutral-500">{member.email}</p></div>
        <label className="text-xs font-medium">Rol<select value={roleToAssign} onChange={e => setRoleToAssign(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-black/15 bg-white px-3 text-sm"><option value="">Seleccionar rol</option>{roles.filter(r => r.is_active).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <button disabled={busy || !roleToAssign} onClick={() => void assignRole()} className="min-h-10 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-50">Asignar</button>
      </div>}
    </div>

    <div className="rounded-xl border border-black/10 bg-white p-5 sm:p-6 space-y-3">
      <div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold">Roles creados</h2><button onClick={() => void load()} className="inline-flex items-center gap-1 text-xs text-neutral-600"><RefreshCw className="h-3.5 w-3.5" />Actualizar</button></div>
      {roles.length === 0 ? <p className="py-4 text-center text-sm text-neutral-500">Aún no has creado roles para esta tienda.</p> : roles.map(role => <div key={role.id} className="flex flex-col gap-2 border-t border-black/10 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div><p className="text-sm font-semibold">{role.name} {!role.is_active && <span className="text-xs text-red-600">· Desactivado</span>}</p><p className="text-xs text-neutral-500">{role.description || 'Sin descripción'} · {MODULES.filter(m => (role.permissions?.[m.key] || []).length).map(m => m.label).join(', ') || 'Sin módulos'}</p></div>
        <div className="flex gap-2"><button disabled={busy || !role.is_active} onClick={() => editRole(role)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs disabled:opacity-40"><Pencil className="h-3.5 w-3.5" />Editar</button><button disabled={busy || !role.is_active} onClick={() => void deactivateRole(role)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-red-200 px-3 text-xs text-red-700 disabled:opacity-40"><UserMinus className="h-3.5 w-3.5" />Desactivar</button></div>
      </div>)}
    </div>

    <div className="rounded-xl border border-black/10 bg-white p-5 sm:p-6 space-y-3">
      <h2 className="text-base font-semibold">Usuarios con acceso a esta tienda</h2>
      {assignments.filter(a => a.is_active).length === 0 ? <p className="py-4 text-center text-sm text-neutral-500">Todavía no hay miembros asignados.</p> : assignments.filter(a => a.is_active).map(a => <div key={a.id} className="flex flex-col gap-2 border-t border-black/10 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div><p className="text-sm font-semibold">{a.user_display_name || a.user_email || a.user_id}</p><p className="text-xs text-neutral-500">{a.user_email || 'Cuenta registrada'} · {roles.find(r => r.id === a.role_id)?.name || 'Rol'}</p></div>
        <button disabled={busy} onClick={() => void revoke(a)} className="inline-flex min-h-9 items-center justify-center gap-1 self-start rounded-lg border border-red-200 px-3 text-xs text-red-700 disabled:opacity-50"><UserMinus className="h-3.5 w-3.5" />Revocar acceso</button>
      </div>)}
    </div>
    {message && <div role="status" className="rounded-lg border border-black/10 bg-white p-3 text-sm">{message}</div>}
  </section>;
}
