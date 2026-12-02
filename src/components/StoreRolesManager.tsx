import { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, UserPlus, Plus, Save, Trash2, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { StoreRecord, UserProfile } from '../types/catalog';

type PermissionAction = 'view' | 'create' | 'edit' | 'delete';
type ModuleKey = 'accounting' | 'sales' | 'inventory' | 'settings';
type AccessRole = { id: string; name: string; description: string; permissions: Record<string, PermissionAction[]>; is_active: boolean };
type Assignment = { id: string; store_id: string; user_id: string; role_id: string; is_active: boolean };

const MODULES: Array<{ key: ModuleKey; label: string }> = [
  { key: 'accounting', label: 'Contabilidad' },
  { key: 'sales', label: 'Ventas y pedidos' },
  { key: 'inventory', label: 'Productos e inventario' },
  { key: 'settings', label: 'Configuración de tienda' },
];
const ACTIONS: Array<{ key: PermissionAction; label: string }> = [
  { key: 'view', label: 'Ver' }, { key: 'create', label: 'Crear' },
  { key: 'edit', label: 'Editar' }, { key: 'delete', label: 'Eliminar' },
];

export function StoreRolesManager({ profiles, stores }: { profiles: UserProfile[]; stores: StoreRecord[] }) {
  const [roles, setRoles] = useState<AccessRole[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [roleName, setRoleName] = useState('');
  const [description, setDescription] = useState('');
  const [permissions, setPermissions] = useState<Record<string, PermissionAction[]>>({});
  const [selectedRole, setSelectedRole] = useState('');
  const [selectedStore, setSelectedStore] = useState('');
  const [selectedUser, setSelectedUser] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = async () => {
    setLoading(true);
    const [roleResult, assignmentResult] = await Promise.all([
      supabase.from('store_access_roles').select('*').order('name'),
      supabase.from('store_user_role_assignments').select('*').order('assigned_at', { ascending: false }),
    ]);
    if (roleResult.error || assignmentResult.error) {
      setMessage(roleResult.error?.message || assignmentResult.error?.message || 'No se pudieron cargar los roles.');
    } else {
      setRoles((roleResult.data || []) as AccessRole[]);
      setAssignments((assignmentResult.data || []) as Assignment[]);
    }
    setLoading(false);
  };

  useEffect(() => { void load(); }, []);

  const selectedRoleRecord = useMemo(() => roles.find((role) => role.id === selectedRole), [roles, selectedRole]);

  const togglePermission = (module: ModuleKey, action: PermissionAction) => {
    setPermissions((current) => {
      const next = { ...current };
      const values = new Set(next[module] || []);
      if (values.has(action)) values.delete(action); else values.add(action);
      next[module] = Array.from(values);
      return next;
    });
  };

  const createRole = async () => {
    if (roleName.trim().length < 2) { setMessage('Escribe un nombre de rol válido.'); return; }
    setBusy(true); setMessage('');
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from('store_access_roles').insert({
      name: roleName.trim(), description: description.trim(), permissions, created_by: auth.user?.id,
    });
    if (error) setMessage(error.message);
    else {
      setRoleName(''); setDescription(''); setPermissions({});
      setMessage('Rol creado correctamente. Ahora puedes asignarlo a una tienda y usuario.');
      await load();
    }
    setBusy(false);
  };

  const assignRole = async () => {
    if (!selectedRole || !selectedStore || !selectedUser) { setMessage('Selecciona rol, tienda y usuario.'); return; }
    setBusy(true); setMessage('');
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from('store_user_role_assignments').upsert({
      store_id: selectedStore, user_id: selectedUser, role_id: selectedRole,
      assigned_by: auth.user?.id, is_active: true,
    }, { onConflict: 'store_id,user_id' });
    if (error) setMessage(error.message);
    else { setMessage('Rol asignado. El usuario tendrá acceso únicamente a los módulos autorizados de esa tienda.'); await load(); }
    setBusy(false);
  };

  const revoke = async (assignment: Assignment) => {
    setBusy(true);
    const { error } = await supabase.from('store_user_role_assignments').update({ is_active: false }).eq('id', assignment.id);
    setMessage(error?.message || 'Acceso revocado.');
    await load(); setBusy(false);
  };

  const profileLabel = (id: string) => {
    const profile = profiles.find((item) => item.uid === id);
    return profile ? (profile.ownerName || profile.email) + ' · ' + profile.email : id;
  };
  const storeLabel = (id: string) => stores.find((item) => item.id === id)?.storeName || id;

  if (loading) return <div className="rounded-xl border border-black/10 bg-white p-6 text-sm text-neutral-500">Cargando roles y permisos…</div>;

  return <section className="space-y-5">
    <div className="rounded-xl border border-black/10 bg-white p-5 sm:p-6 space-y-4">
      <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-emerald-700" /><h2 className="text-base font-semibold">Crear rol y definir permisos</h2></div>
      <p className="text-sm text-neutral-600">Cada rol controla qué partes del panel de una tienda puede consultar o modificar. No concede acceso de administrador general.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium">Nombre del rol<input value={roleName} onChange={(e) => setRoleName(e.target.value)} placeholder="Ej. Contador" className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2.5 text-sm" /></label>
        <label className="text-xs font-medium">Descripción<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Responsable de la contabilidad" className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2.5 text-sm" /></label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {MODULES.map((module) => <div key={module.key} className="rounded-lg border border-black/10 p-3">
          <h3 className="mb-2 text-sm font-semibold">{module.label}</h3>
          <div className="flex flex-wrap gap-x-4 gap-y-2">{ACTIONS.map((action) => <label key={action.key} className="inline-flex items-center gap-1.5 text-xs">
            <input type="checkbox" checked={(permissions[module.key] || []).includes(action.key)} onChange={() => togglePermission(module.key, action.key)} />{action.label}
          </label>)}</div>
        </div>)}
      </div>
      <button disabled={busy} onClick={() => void createRole()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#171716] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Plus className="h-4 w-4" />Crear rol</button>
    </div>

    <div className="rounded-xl border border-black/10 bg-white p-5 sm:p-6 space-y-4">
      <div className="flex items-center gap-2"><UserPlus className="h-5 w-5 text-emerald-700" /><h2 className="text-base font-semibold">Asignar rol a usuario registrado</h2></div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-medium">Tienda<select value={selectedStore} onChange={(e) => setSelectedStore(e.target.value)} className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2.5 text-sm"><option value="">Seleccionar tienda</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.storeName}</option>)}</select></label>
        <label className="text-xs font-medium">Usuario<select value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)} className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2.5 text-sm"><option value="">Seleccionar usuario</option>{profiles.map((profile) => <option key={profile.uid} value={profile.uid}>{profile.ownerName} · {profile.email}</option>)}</select></label>
        <label className="text-xs font-medium">Rol<select value={selectedRole} onChange={(e) => setSelectedRole(e.target.value)} className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2.5 text-sm"><option value="">Seleccionar rol</option>{roles.filter((role) => role.is_active).map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
      </div>
      {selectedRoleRecord && <p className="text-xs text-neutral-600">Permisos del rol: {MODULES.filter((module) => (selectedRoleRecord.permissions?.[module.key] || []).length).map((module) => module.label).join(', ') || 'Sin permisos asignados'}.</p>}
      <button disabled={busy || !roles.length || !stores.length || !profiles.length} onClick={() => void assignRole()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><UserPlus className="h-4 w-4" />Asignar acceso</button>
    </div>

    <div className="rounded-xl border border-black/10 bg-white p-5 sm:p-6 space-y-3">
      <div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold">Roles y accesos asignados</h2><button onClick={() => void load()} className="inline-flex items-center gap-1 text-xs text-neutral-600"><RefreshCw className="h-3.5 w-3.5" />Actualizar</button></div>
      {assignments.filter((item) => item.is_active).length === 0 ? <p className="py-5 text-center text-sm text-neutral-500">Todavía no hay roles asignados.</p> : assignments.filter((item) => item.is_active).map((item) => <div key={item.id} className="flex flex-col gap-2 border-t border-black/10 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0"><p className="text-sm font-semibold">{profileLabel(item.user_id)}</p><p className="text-xs text-neutral-500">{storeLabel(item.store_id)} · {roles.find((role) => role.id === item.role_id)?.name || 'Rol'}</p></div>
        <button disabled={busy} onClick={() => void revoke(item)} className="inline-flex min-h-9 items-center justify-center gap-1 self-start rounded-lg border border-red-200 px-3 text-xs text-red-700 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" />Revocar acceso</button>
      </div>)}
    </div>
    {message && <div role="status" className="rounded-lg border border-black/10 bg-white p-3 text-sm">{message}</div>}
  </section>;
}
