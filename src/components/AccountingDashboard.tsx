import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import type { StoreRecord, StoreSettingsRecord, OrderRecord } from '../types/catalog';

type Account = { id: string; account_code: string; name: string; account_type: string; normal_balance: string; is_system: boolean; is_active: boolean };
type Journal = { id: string; journal_date: string; description: string; reference: string; source_type: string; status: string; currency: string; total_debit: number; total_credit: number };
type JournalLine = { journal_id: string; account_id: string; debit: number; credit: number; description: string };
type Expense = { id: string; expense_date: string; vendor_name: string; description: string; amount: number; currency: string; reference: string; payment_method: string };

const money = (amount: number, currency: string) => {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 2 }).format(Number(amount || 0)); }
  catch { return `${currency || 'USD'} ${Number(amount || 0).toFixed(2)}`; }
};
const today = () => new Date().toISOString().slice(0, 10);
const dateLabel = (value: string) => value ? new Date(`${value}T12:00:00`).toLocaleDateString() : '—';

interface Props {
  store: StoreRecord;
  settings: StoreSettingsRecord | null;
  orders: OrderRecord[];
  onExit: () => void;
}

export function AccountingDashboard({ store, settings, orders, onExit }: Props) {
  const [tab, setTab] = useState<'overview' | 'expenses' | 'journal' | 'accounts' | 'reports' | 'receivables'>('overview');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [journals, setJournals] = useState<Journal[]>([]);
  const [lines, setLines] = useState<JournalLine[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [period, setPeriod] = useState<'month' | 'quarter' | 'year' | 'all'>('month');
  const [expense, setExpense] = useState({ date: today(), vendor: '', description: '', amount: '', category: '', payment: '', reference: '', method: 'cash' });
  const [newAccount, setNewAccount] = useState({ code: '', name: '', type: 'expense' });
  const [currency, setCurrency] = useState(settings?.currency || 'USD');
  const [taxName, setTaxName] = useState('');
  const [taxRate, setTaxRate] = useState('0');
  const [invoicePrefix, setInvoicePrefix] = useState('FAC');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user || auth.user.id !== store.ownerUid) throw new Error('No tienes permiso para acceder a la contabilidad de esta tienda.');
      const { error: setupError } = await supabase.from('accounting_settings').upsert({
        store_id: store.id, owner_uid: store.ownerUid, currency: settings?.currency || currency || 'USD',
      }, { onConflict: 'store_id', ignoreDuplicates: true });
      if (setupError) throw setupError;
      const [settingsResult, accountResult, journalResult, expenseResult] = await Promise.all([
        supabase.from('accounting_settings').select('*').eq('store_id', store.id).single(),
        supabase.from('accounting_accounts').select('*').eq('store_id', store.id).order('account_code'),
        supabase.from('accounting_journals').select('*').eq('store_id', store.id).order('journal_date', { ascending: false }).limit(500),
        supabase.from('accounting_expenses').select('*').eq('store_id', store.id).order('expense_date', { ascending: false }).limit(500),
      ]);
      if (settingsResult.error) throw settingsResult.error;
      if (accountResult.error) throw accountResult.error;
      if (journalResult.error) throw journalResult.error;
      if (expenseResult.error) throw expenseResult.error;
      const nextAccounts = (accountResult.data || []) as Account[];
      const nextJournals = (journalResult.data || []) as Journal[];
      setAccounts(nextAccounts);
      setJournals(nextJournals);
      setExpenses((expenseResult.data || []) as Expense[]);
      setCurrency(settingsResult.data.currency || 'USD');
      setTaxName(settingsResult.data.tax_name || '');
      setTaxRate(String(settingsResult.data.tax_rate ?? 0));
      setInvoicePrefix(settingsResult.data.invoice_prefix || 'FAC');
      const ids = nextJournals.map((journal) => journal.id);
      if (ids.length) {
        const { data: lineRows, error: lineError } = await supabase.from('accounting_journal_lines').select('journal_id,account_id,debit,credit,description').eq('store_id', store.id).in('journal_id', ids);
        if (lineError) throw lineError;
        setLines((lineRows || []) as JournalLine[]);
      } else setLines([]);
      setExpense((current) => ({
        ...current,
        category: current.category || nextAccounts.find((account) => account.account_type === 'expense' && account.is_active)?.id || '',
        payment: current.payment || nextAccounts.find((account) => account.account_code === '1000')?.id || '',
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cargar la contabilidad.');
    } finally { setLoading(false); }
  }, [store.id, store.ownerUid, settings?.currency, currency]);

  useEffect(() => { void load(); }, [load]);

  const filteredJournals = useMemo(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), period === 'year' ? 0 : period === 'quarter' ? Math.floor(now.getMonth() / 3) * 3 : now.getMonth(), 1);
    if (period === 'all') return journals;
    return journals.filter((entry) => new Date(`${entry.journal_date}T12:00:00`) >= start);
  }, [journals, period]);

  const totals = useMemo(() => {
    const ids = new Set(filteredJournals.map((entry) => entry.id));
    const rows = lines.filter((line) => ids.has(line.journal_id));
    const byAccount = new Map(accounts.map((account) => [account.id, { account, debit: 0, credit: 0 }]));
    for (const line of rows) {
      const item = byAccount.get(line.account_id);
      if (item) { item.debit += Number(line.debit); item.credit += Number(line.credit); }
    }
    let income = 0, costs = 0, expensesTotal = 0, assets = 0, liabilities = 0, equity = 0;
    for (const item of byAccount.values()) {
      const netDebit = item.debit - item.credit;
      if (item.account.account_type === 'income') income += -netDebit;
      if (item.account.account_type === 'cost_of_sales') costs += netDebit;
      if (item.account.account_type === 'expense') expensesTotal += netDebit;
      if (item.account.account_type === 'asset') assets += netDebit;
      if (item.account.account_type === 'liability') liabilities += -netDebit;
      if (item.account.account_type === 'equity') equity += -netDebit;
    }
    return { income, costs, expenses: expensesTotal, profit: income - costs - expensesTotal, assets, liabilities, equity, debit: rows.reduce((sum, line) => sum + Number(line.debit), 0), credit: rows.reduce((sum, line) => sum + Number(line.credit), 0) };
  }, [filteredJournals, lines, accounts]);

  const pendingOrders = orders.filter((order) => order.status !== 'cancelled' && order.status !== 'completed' && order.paymentStatus !== 'verified');
  const outstanding = pendingOrders.reduce((sum, order) => sum + Number(order.totalAmount || 0), 0);
  const currentCurrency = currency || settings?.currency || 'USD';

  const saveExpense = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true); setError(''); setNotice('');
    try {
      const amount = Number(expense.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Escribe un importe válido mayor que cero.');
      if (!expense.category || !expense.payment) throw new Error('Selecciona la categoría del gasto y la cuenta de pago.');
      const { error: rpcError } = await supabase.rpc('create_accounting_expense', {
        p_store_id: store.id, p_expense_date: expense.date, p_vendor_name: expense.vendor,
        p_category_account_id: expense.category, p_payment_account_id: expense.payment,
        p_description: expense.description, p_reference: expense.reference,
        p_amount: amount, p_currency: currentCurrency, p_payment_method: expense.method,
      });
      if (rpcError) throw rpcError;
      setExpense((current) => ({ ...current, vendor: '', description: '', amount: '', reference: '' }));
      setNotice('Gasto registrado y contabilizado mediante partida doble.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo registrar el gasto.'); }
    finally { setSaving(false); }
  };

  const saveAccount = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const type = newAccount.type;
      const { error: insertError } = await supabase.from('accounting_accounts').insert({
        store_id: store.id, owner_uid: store.ownerUid, account_code: newAccount.code.trim(),
        name: newAccount.name.trim(), account_type: type,
        normal_balance: ['liability','equity','income'].includes(type) ? 'credit' : 'debit',
        is_system: false, is_active: true,
      });
      if (insertError) throw insertError;
      setNewAccount({ code: '', name: '', type: 'expense' });
      setNotice('Cuenta contable creada.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo crear la cuenta.'); }
    finally { setSaving(false); }
  };

  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const { error: updateError } = await supabase.from('accounting_settings').update({
        currency: currency.toUpperCase(), tax_name: taxName, tax_rate: Number(taxRate || 0),
        invoice_prefix: invoicePrefix.trim().toUpperCase(), updated_at: new Date().toISOString(),
      }).eq('store_id', store.id).eq('owner_uid', store.ownerUid);
      if (updateError) throw updateError;
      setNotice('Configuración contable guardada.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo guardar la configuración.'); }
    finally { setSaving(false); }
  };

  const nav = [
    ['overview','Resumen'],['expenses','Gastos'],['journal','Libro diario'],['accounts','Plan de cuentas'],['receivables','Por cobrar'],['reports','Informes'],
  ] as const;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-xs font-semibold uppercase tracking-wide text-[#1B5E3A]">Finanzas de tu comercio</p><h1 className="text-2xl font-semibold">Sistema contable</h1><p className="text-sm text-[#5C5B57]">{store.storeName} · Libro contable independiente</p></div>
      <button type="button" onClick={onExit} className="min-h-10 rounded-lg border border-black/15 bg-white px-4 text-sm">Volver al panel</button>
    </div>
    <div className="flex flex-wrap gap-2 rounded-xl border border-black/10 bg-white p-2">
      {nav.map(([key,label]) => <button key={key} type="button" onClick={() => setTab(key)} className={`min-h-10 rounded-lg px-3 text-xs font-semibold ${tab === key ? 'bg-[#171716] text-white' : 'text-[#5C5B57] hover:bg-neutral-100'}`}>{label}</button>)}
      <button type="button" onClick={() => { setTab('reports'); void load(); }} className="ml-auto min-h-10 rounded-lg border px-3 text-xs">Actualizar</button>
    </div>
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {loading ? <div className="rounded-xl border bg-white p-8 text-center text-sm text-[#5C5B57]">Cargando libros y movimientos…</div> : <>
      {tab === 'overview' && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ['Ingresos contabilizados', money(totals.income,currentCurrency)],
            ['Gastos y costos', money(totals.expenses + totals.costs,currentCurrency)],
            ['Resultado neto', money(totals.profit,currentCurrency)],
            ['Pedidos pendientes de cobro', money(outstanding,currentCurrency)],
          ].map(([label,value]) => <section key={label} className="rounded-xl border border-black/10 bg-white p-4"><p className="text-xs text-[#5C5B57]">{label}</p><p className="mt-2 text-xl font-semibold tabular-nums">{value}</p></section>)}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-black/10 bg-white p-4"><h2 className="font-semibold">Últimos movimientos</h2><div className="mt-3 divide-y divide-black/10">{journals.slice(0,6).map((entry) => <div key={entry.id} className="flex justify-between gap-3 py-3 text-sm"><div className="min-w-0"><p className="font-medium">{entry.description}</p><p className="text-xs text-[#5C5B57]">{dateLabel(entry.journal_date)} · {entry.reference || entry.source_type}</p></div><strong className="shrink-0 tabular-nums">{money(entry.total_debit,entry.currency)}</strong></div>)}{journals.length === 0 && <p className="py-5 text-sm text-[#5C5B57]">Todavía no hay movimientos contabilizados.</p>}</div></section>
          <section className="rounded-xl border border-black/10 bg-white p-4"><h2 className="font-semibold">Estado contable</h2><dl className="mt-3 space-y-3 text-sm">{[['Activos',totals.assets],['Pasivos',totals.liabilities],['Patrimonio',totals.equity],['Débitos del período',totals.debit],['Créditos del período',totals.credit]].map(([label,value]) => <div key={String(label)} className="flex justify-between gap-3"><dt className="text-[#5C5B57]">{label}</dt><dd className="font-semibold tabular-nums">{money(Number(value),currentCurrency)}</dd></div>)}</dl></section>
        </div>
      </>}
      {tab === 'expenses' && <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <form onSubmit={saveExpense} className="space-y-3 rounded-xl border border-black/10 bg-white p-4">
          <h2 className="font-semibold">Registrar gasto</h2>
          <label className="block text-xs font-medium">Fecha<input required type="date" value={expense.date} onChange={(e) => setExpense({...expense,date:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="block text-xs font-medium">Proveedor<input value={expense.vendor} onChange={(e) => setExpense({...expense,vendor:e.target.value})} placeholder="Nombre del proveedor" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="block text-xs font-medium">Descripción<input required value={expense.description} onChange={(e) => setExpense({...expense,description:e.target.value})} placeholder="Ej. Compra de empaques" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="block text-xs font-medium">Importe ({currentCurrency})<input required type="number" min="0.01" step="0.01" value={expense.amount} onChange={(e) => setExpense({...expense,amount:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="block text-xs font-medium">Categoría contable<select required value={expense.category} onChange={(e) => setExpense({...expense,category:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm">{accounts.filter((a) => a.is_active && ['expense','cost_of_sales'].includes(a.account_type)).map((a) => <option key={a.id} value={a.id}>{a.account_code} · {a.name}</option>)}</select></label>
          <label className="block text-xs font-medium">Pagar desde<select required value={expense.payment} onChange={(e) => setExpense({...expense,payment:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm">{accounts.filter((a) => a.is_active && a.account_type === 'asset' && ['1000','1010'].includes(a.account_code)).map((a) => <option key={a.id} value={a.id}>{a.account_code} · {a.name}</option>)}</select></label>
          <label className="block text-xs font-medium">Método de pago<select value={expense.method} onChange={(e) => setExpense({...expense,method:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"><option value="cash">Efectivo</option><option value="bank_transfer">Transferencia</option><option value="card">Tarjeta</option><option value="other">Otro</option></select></label>
          <label className="block text-xs font-medium">Referencia / comprobante<input value={expense.reference} onChange={(e) => setExpense({...expense,reference:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <button disabled={saving} className="min-h-11 w-full rounded-lg bg-[#1B5E3A] px-4 text-sm font-semibold text-white disabled:opacity-60">{saving ? 'Guardando…' : 'Registrar y contabilizar gasto'}</button>
        </form>
        <section className="rounded-xl border border-black/10 bg-white p-4"><h2 className="font-semibold">Historial de gastos</h2><div className="mt-3 divide-y divide-black/10">{expenses.map((item) => <div key={item.id} className="flex justify-between gap-3 py-3 text-sm"><div className="min-w-0"><p className="font-medium">{item.description}</p><p className="text-xs text-[#5C5B57]">{dateLabel(item.expense_date)} · {item.vendor_name || 'Sin proveedor'} · {item.reference || 'Sin referencia'}</p></div><strong className="shrink-0">{money(item.amount,item.currency)}</strong></div>)}{expenses.length === 0 && <p className="py-5 text-sm text-[#5C5B57]">No hay gastos registrados.</p>}</div></section>
      </div>}
      {tab === 'journal' && <section className="overflow-hidden rounded-xl border border-black/10 bg-white"><div className="border-b p-4"><h2 className="font-semibold">Libro diario · Partida doble</h2><p className="text-xs text-[#5C5B57]">Cada asiento conserva el mismo total de débitos y créditos.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-xs"><thead className="bg-neutral-50"><tr>{['Fecha','Descripción','Origen','Referencia','Débito','Crédito','Estado'].map((h) => <th key={h} className="px-3 py-3 font-semibold">{h}</th>)}</tr></thead><tbody>{journals.map((entry) => <tr key={entry.id} className="border-t"><td className="px-3 py-3">{dateLabel(entry.journal_date)}</td><td className="px-3 py-3 font-medium">{entry.description}</td><td className="px-3 py-3">{entry.source_type}</td><td className="px-3 py-3">{entry.reference || '—'}</td><td className="px-3 py-3 tabular-nums">{money(entry.total_debit,entry.currency)}</td><td className="px-3 py-3 tabular-nums">{money(entry.total_credit,entry.currency)}</td><td className="px-3 py-3">{entry.status}</td></tr>)}</tbody></table></div></section>}
      {tab === 'accounts' && <div className="space-y-4">
        <form onSubmit={saveAccount} className="grid gap-2 rounded-xl border border-black/10 bg-white p-4 sm:grid-cols-4"><input required placeholder="Código (ej. 6040)" value={newAccount.code} onChange={(e) => setNewAccount({...newAccount,code:e.target.value})} className="min-h-10 rounded-lg border px-3 text-sm"/><input required placeholder="Nombre de cuenta" value={newAccount.name} onChange={(e) => setNewAccount({...newAccount,name:e.target.value})} className="min-h-10 rounded-lg border px-3 text-sm"/><select value={newAccount.type} onChange={(e) => setNewAccount({...newAccount,type:e.target.value})} className="min-h-10 rounded-lg border px-3 text-sm"><option value="asset">Activo</option><option value="liability">Pasivo</option><option value="equity">Patrimonio</option><option value="income">Ingreso</option><option value="cost_of_sales">Costo de ventas</option><option value="expense">Gasto</option></select><button disabled={saving} className="min-h-10 rounded-lg bg-[#171716] px-3 text-sm font-semibold text-white">Agregar cuenta</button></form>
        <section className="overflow-hidden rounded-xl border border-black/10 bg-white"><div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead className="bg-neutral-50"><tr>{['Código','Cuenta','Tipo','Saldo normal','Clase'].map((h) => <th key={h} className="px-3 py-3">{h}</th>)}</tr></thead><tbody>{accounts.map((account) => <tr key={account.id} className="border-t"><td className="px-3 py-3 font-mono">{account.account_code}</td><td className="px-3 py-3 font-medium">{account.name}</td><td className="px-3 py-3">{account.account_type}</td><td className="px-3 py-3">{account.normal_balance}</td><td className="px-3 py-3">{account.is_system ? 'Sistema' : 'Personalizada'}</td></tr>)}</tbody></table></div></section>
      </div>}
      {tab === 'receivables' && <section className="overflow-hidden rounded-xl border border-black/10 bg-white"><div className="border-b p-4"><h2 className="font-semibold">Pedidos pendientes de cobro</h2><p className="text-xs text-[#5C5B57]">Pedidos no cancelados ni entregados que todavía no figuran como pago verificado.</p></div><div className="divide-y">{pendingOrders.map((order) => <div key={order.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"><div><p className="font-medium">Pedido #{order.id.slice(-8).toUpperCase()} · {order.customerName}</p><p className="text-xs text-[#5C5B57]">{dateLabel(String(order.createdAt || '').slice(0,10))} · {order.paymentMethod || 'Pago por coordinar'} · {order.paymentStatus || 'Pendiente'}</p></div><strong>{money(order.totalAmount,order.currency)}</strong></div>)}{pendingOrders.length === 0 && <p className="p-5 text-sm text-[#5C5B57]">No hay pedidos pendientes de cobro.</p>}</div></section>}
      {tab === 'reports' && <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Informes financieros</h2><select value={period} onChange={(e) => setPeriod(e.target.value as typeof period)} className="min-h-10 rounded-lg border bg-white px-3 text-sm"><option value="month">Mes actual</option><option value="quarter">Trimestre actual</option><option value="year">Año actual</option><option value="all">Todo el historial</option></select></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[['Ingresos',totals.income],['Costo de ventas',totals.costs],['Gastos operativos',totals.expenses],['Utilidad neta',totals.profit]].map(([label,value]) => <div key={String(label)} className="rounded-xl border bg-white p-4"><p className="text-xs text-[#5C5B57]">{label}</p><p className="mt-2 text-lg font-semibold">{money(Number(value),currentCurrency)}</p></div>)}</div>
        <section className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Estado de resultados</h3><dl className="mt-3 space-y-3 text-sm">{[['Ingresos operativos',totals.income],['(-) Costo de ventas',-totals.costs],['(-) Gastos operativos',-totals.expenses],['Utilidad / pérdida neta',totals.profit]].map(([label,value]) => <div key={String(label)} className="flex justify-between gap-3 border-b pb-2"><dt>{label}</dt><dd className="font-semibold tabular-nums">{money(Number(value),currentCurrency)}</dd></div>)}</dl></section>
        <section className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Balance general resumido</h3><dl className="mt-3 grid gap-3 sm:grid-cols-3 text-sm">{[['Activos',totals.assets],['Pasivos',totals.liabilities],['Patrimonio registrado',totals.equity]].map(([label,value]) => <div key={String(label)}><dt className="text-xs text-[#5C5B57]">{label}</dt><dd className="mt-1 font-semibold">{money(Number(value),currentCurrency)}</dd></div>)}</dl><p className="mt-3 text-xs text-[#5C5B57]">Los informes se calculan a partir de los asientos contabilizados y de la moneda configurada para la tienda.</p></section>
        <form onSubmit={saveSettings} className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2"><h3 className="font-semibold sm:col-span-2">Configuración contable y fiscal</h3><label className="text-xs font-medium">Moneda ISO 4217<input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase().slice(0,3))} maxLength={3} required className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">Nombre del impuesto<input value={taxName} onChange={(e) => setTaxName(e.target.value)} placeholder="IVA / impuesto local" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">Tasa fiscal (%)<input type="number" min="0" max="100" step="0.0001" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">Prefijo de facturas<input value={invoicePrefix} onChange={(e) => setInvoicePrefix(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><button disabled={saving} className="min-h-10 rounded-lg bg-[#171716] px-4 text-sm font-semibold text-white sm:col-span-2">Guardar configuración</button></form>
      </div>}
    </>}
  </div>;
}
