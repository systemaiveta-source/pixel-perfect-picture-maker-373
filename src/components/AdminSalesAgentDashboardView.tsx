import { useCallback, useEffect, useState } from 'react';
import { Eye, RefreshCw, X } from 'lucide-react';
import { supabase } from '../lib/supabase';

type DashboardData = {
  agent: { id: string; name: string; email: string; phone: string; referral_code: string };
  referrals: { store_id: string; store_name: string; created_at: string }[];
  directory_entries: { id: string; business_name: string; city: string; membership_status: string; is_published: boolean; created_at: string }[];
  commissions: { id: string; store_id: string; store_name?: string | null; amount_usd: number; commission_percent: number; commission_amount_usd: number; commission_amount_nio?: number; commission_package_label?: string | null; status: string; created_at: string }[];
  bank_accounts: { id: string; bank_name: string; account_holder: string; account_number: string; currency: string }[];
  withdrawals: { id: string; amount_usd: number; amount_nio?: number | null; payout_type?: string; status: string; created_at: string; admin_note?: string; payment_reference?: string }[];
};

export function AdminSalesAgentDashboardView({ userId, onClose }: { userId: string; onClose: () => void }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [dashboardResult, directoryResult] = await Promise.all([
      supabase.rpc('admin_sales_agent_dashboard', { p_agent_user_id: userId }),
      supabase.from('business_directory_entries').select('id,business_name,city,membership_status,is_published,created_at').eq('created_by', userId).is('store_id', null).order('created_at', { ascending: false }).limit(100),
    ]);
    if (dashboardResult.error || directoryResult.error) setError(dashboardResult.error?.message || directoryResult.error?.message || 'No se pudo cargar el historial del Directorio.');
    else setData({ ...dashboardResult.data, directory_entries: directoryResult.data || [] } as DashboardData);
    setLoading(false);
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  const total = (data?.commissions || []).filter(item => item.status !== 'reversed')
    .reduce((sum, item) => sum + Number(item.commission_amount_usd || 0), 0);
  const totalNio = (data?.commissions || []).filter(item => item.status !== 'reversed')
    .reduce((sum, item) => sum + (Number(item.commission_amount_nio || 0) > 0 ? Number(item.commission_amount_nio) : Number(item.commission_amount_usd || 0) * 37), 0);
  const available = (data?.commissions || []).filter(item => item.status === 'available')
    .reduce((sum, item) => sum + Number(item.commission_amount_usd || 0), 0);
  const availableCommissionNio = (data?.commissions || []).filter(item => item.status === 'available')
    .reduce((sum, item) => sum + (Number(item.commission_amount_nio || 0) > 0 ? Number(item.commission_amount_nio) : Number(item.commission_amount_usd || 0) * 37), 0);
  const reservedNio = (data?.withdrawals || []).filter(item => ['pending', 'approved', 'paid'].includes(item.status) && item.payout_type !== 'goal_bonus')
    .reduce((sum, item) => sum + Number(item.amount_usd || 0) * 37, 0);
  const availableNio = Math.max(0, availableCommissionNio - reservedNio);

  return (
    <section className="rounded-xl border-2 border-emerald-800/20 bg-white p-4 sm:p-5 space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800 inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5"/>Vista administrativa · solo lectura</p>
          <h3 className="text-lg font-semibold">{data?.agent.name ? 'Panel de ' + data.agent.name : 'Panel del agente comercial'}</h3>
          <p className="text-xs text-[#5C5B57]">Consulta el panel del agente sin iniciar sesión como él ni modificar sus datos.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs"><RefreshCw className="h-3.5 w-3.5"/>Actualizar</button>
          <button type="button" onClick={onClose} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs"><X className="h-3.5 w-3.5"/>Cerrar</button>
        </div>
      </header>
      {loading && <p className="text-sm text-[#5C5B57]">Cargando panel del agente…</p>}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</p>}
      {data && <>
        <div className="rounded-lg bg-[#F7F7F5] p-3 text-xs space-y-1">
          <p><strong>{data.agent.name}</strong></p>
          <p>{data.agent.email} · {data.agent.phone || 'Sin teléfono'}</p>
          <p>Código de referido: {data.agent.referral_code}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <article className="rounded-lg border p-3"><p className="text-xs text-[#5C5B57]">Comisiones generadas</p><p className="mt-1 text-xl font-semibold tabular-nums">C${totalNio.toFixed(2)}</p><p className="text-[11px] text-[#5C5B57]">Equivalente de retiro: ${total.toFixed(2)} USD</p></article>
          <article className="rounded-lg border p-3"><p className="text-xs text-[#5C5B57]">Saldo disponible</p><p className="mt-1 text-xl font-semibold tabular-nums">C${availableNio.toFixed(2)}</p><p className="text-[11px] text-[#5C5B57]">Equivalente para retiro: ${available.toFixed(2)} USD</p></article>
          <article className="rounded-lg border p-3"><p className="text-xs text-[#5C5B57]">Tiendas referidas</p><p className="mt-1 text-xl font-semibold tabular-nums">{data.referrals.length}</p></article>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-lg border p-3 space-y-2">
            <h4 className="text-sm font-semibold">Tiendas registradas</h4>
            {!data.referrals.length ? <p className="text-xs text-[#5C5B57]">Todavía no tiene tiendas referidas.</p> : data.referrals.map(item => <div key={item.store_id} className="flex justify-between gap-2 border-b py-2 text-xs last:border-0"><span>{item.store_name || item.store_id}</span><span className="text-[#5C5B57]">{new Date(item.created_at).toLocaleDateString()}</span></div>)}
          </section>
          <section className="rounded-lg border p-3 space-y-2">
            <h4 className="text-sm font-semibold">Historial de registros del Directorio Nacional</h4>
            {!data.directory_entries.length ? <p className="text-xs text-[#5C5B57]">No tiene comercios registrados en el Directorio.</p> : data.directory_entries.map(item => <div key={item.id} className="flex justify-between gap-2 border-b py-2 text-xs last:border-0"><span><strong>{item.business_name}</strong><span className="mt-1 block text-[#5C5B57]">{item.city} · {new Date(item.created_at).toLocaleDateString()}</span></span><span className="text-[#5C5B57]">{item.is_published ? "Publicado" : item.membership_status === "pending" ? "Pendiente de revisión" : item.membership_status}</span></div>)}
          </section>
          <section className="rounded-lg border p-3 space-y-2">
            <h4 className="text-sm font-semibold">Historial de comisiones</h4>
            {!data.commissions.length ? <p className="text-xs text-[#5C5B57]">Aún no hay comisiones registradas.</p> : data.commissions.map(item => <div key={item.id} className="flex justify-between gap-2 border-b py-2 text-xs last:border-0"><span>Tienda {item.store_name || item.store_id} · {item.commission_package_label || 'Comisión por activación inicial'} · Activación inicial · {item.status === 'available' ? 'Disponible' : item.status === 'paid' ? 'Pagada' : item.status === 'reversed' ? 'Revertida' : item.status}</span><strong>C${Number(item.commission_amount_nio || 0).toFixed(2)}</strong></div>)}
          </section>
          <section className="rounded-lg border p-3 space-y-2">
            <h4 className="text-sm font-semibold">Cuentas bancarias</h4>
            {!data.bank_accounts.length ? <p className="text-xs text-[#5C5B57]">No tiene cuentas registradas.</p> : data.bank_accounts.map(item => <div key={item.id} className="border-b py-2 text-xs last:border-0"><p className="font-semibold">{item.bank_name} · {item.currency}</p><p>{item.account_holder} · {item.account_number}</p></div>)}
          </section>
          <section className="rounded-lg border p-3 space-y-2">
            <h4 className="text-sm font-semibold">Solicitudes de retiro</h4>
            {!data.withdrawals.length ? <p className="text-xs text-[#5C5B57]">No tiene solicitudes de retiro.</p> : data.withdrawals.map(item => <div key={item.id} className="border-b py-2 text-xs last:border-0"><p className="font-semibold">{item.payout_type==='goal_bonus' ? 'Bono de meta · C{new Date(item.created_at).toLocaleDateString()} {item.admin_note || ''} {item.payment_reference || ''}</p></div>)}
          </section>
        </div>
      </>}
    </section>
  );
}
+Number(item.amount_nio||0).toFixed(2):'<p>{new Date(item.created_at).toLocaleDateString()} {item.admin_note || ''} {item.payment_reference || ''}</p></div>)}
          </section>
        </div>
      </>}
    </section>
  );
}
+Number(item.amount_usd).toFixed(2)+' USD'} · {item.status}</p><p>{new Date(item.created_at).toLocaleDateString()} {item.admin_note || ''} {item.payment_reference || ''}</p></div>)}
          </section>
        </div>
      </>}
    </section>
  );
}
+Number(item.amount_nio||0).toFixed(2) : '{new Date(item.created_at).toLocaleDateString()} {item.admin_note || ''} {item.payment_reference || ''}</p></div>)}
          </section>
        </div>
      </>}
    </section>
  );
}
+Number(item.amount_nio||0).toFixed(2):'<p>{new Date(item.created_at).toLocaleDateString()} {item.admin_note || ''} {item.payment_reference || ''}</p></div>)}
          </section>
        </div>
      </>}
    </section>
  );
}
+Number(item.amount_usd).toFixed(2)+' USD'} · {item.status}</p><p>{new Date(item.created_at).toLocaleDateString()} {item.admin_note || ''} {item.payment_reference || ''}</p></div>)}
          </section>
        </div>
      </>}
    </section>
  );
}
+Number(item.amount_usd).toFixed(2)+' USD'} · {item.status}</p>{new Date(item.created_at).toLocaleDateString()} {item.admin_note || ''} {item.payment_reference || ''}</p></div>)}
          </section>
        </div>
      </>}
    </section>
  );
}
+Number(item.amount_nio||0).toFixed(2):'<p>{new Date(item.created_at).toLocaleDateString()} {item.admin_note || ''} {item.payment_reference || ''}</p></div>)}
          </section>
        </div>
      </>}
    </section>
  );
}
+Number(item.amount_usd).toFixed(2)+' USD'} · {item.status}</p><p>{new Date(item.created_at).toLocaleDateString()} {item.admin_note || ''} {item.payment_reference || ''}</p></div>)}
          </section>
        </div>
      </>}
    </section>
  );
}
