import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent, ChangeEvent } from 'react';
import { supabase } from '../lib/supabase';
import { MobileBarcodeScanner } from './MobileBarcodeScanner';
import { compressImageFile } from '../utils/catalogHelpers';
import { makeId } from '../lib/catalogService';
import type { StoreRecord, StoreSettingsRecord, OrderRecord } from '../types/catalog';

type Account = { id: string; account_code: string; name: string; account_type: string; normal_balance: string; is_system: boolean; is_active: boolean; parent_account_id?: string | null };
type Journal = { id: string; journal_date: string; description: string; reference: string; source_type: string; source_id: string | null; status: string; currency: string; total_debit: number; total_credit: number };
type JournalLine = { id: string; journal_id: string; account_id: string; debit: number; credit: number; description: string };
type Expense = { id: string; expense_date: string; vendor_name: string; description: string; amount: number; currency: string; reference: string; payment_method: string };
// Includes the contact and document metadata rendered on printable accounting documents.
type Contact = { id: string; contact_type: string; name: string; email: string; phone: string; tax_id: string; address: string; notes: string };
type AccountingDocument = { id: string; document_type: string; document_number: string; issue_date: string; due_date: string | null; currency: string; subtotal: number; tax_total: number; total: number; amount_paid: number; status: string; contact_id: string | null; notes: string };
type StoreCategory = { id: string; name: string };
type InventoryProduct = { id: string; name: string; sku: string; category: string; image_url: string; created_at: string; stock_quantity: number | null; cost_price: number; price: number; unit: string; tax_rate: number; reorder_level: number; stock_status: string; category_data?: Record<string, string> };
type InventoryMovement = { id: string; product_id: string; movement_type: string; movement_date: string; quantity: number; unit_cost: number; total_cost: number; reference: string; notes: string };
type BankReconciliation = { id: string; account_id: string; period_start: string; period_end: string; opening_balance: number; closing_balance: number; status: string };
type BankStatementLine = { id: string; reconciliation_id: string; transaction_date: string; description: string; reference: string; debit: number; credit: number; matched_journal_line_id: string | null };
type PeriodClosure = { id: string; period_start: string; period_end: string; closed_at: string };

const money = (amount: number, currency: string) => {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 2 }).format(Number(amount || 0)); }
  catch { return `${currency || 'USD'} ${Number(amount || 0).toFixed(2)}`; }
};
const accountTypeLabel = (type: string) => ({ asset: 'Activo', liability: 'Pasivo', equity: 'Patrimonio', income: 'Ingreso', cost_of_sales: 'Costo de ventas', expense: 'Gasto' }[type] || type);
const normalBalanceLabel = (balance: string) => ({ debit: 'Débito', credit: 'Crédito' }[balance] || balance);
const today = () => new Date().toISOString().slice(0, 10);
const dateLabel = (value: string) => value ? new Date(`${value}T12:00:00`).toLocaleDateString() : '—';

interface Props {
  store: StoreRecord;
  settings: StoreSettingsRecord | null;
  orders: OrderRecord[];
  onExit: () => void;
  isPlatformAdmin?: boolean;
}

export function AccountingDashboard({ store, settings, orders, onExit, isPlatformAdmin = false }: Props) {
  const [tab, setTab] = useState<'overview' | 'expenses' | 'documents' | 'contacts' | 'inventory' | 'bank' | 'journal' | 'accounts' | 'reports' | 'receivables' | 'closing'>('overview');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [journals, setJournals] = useState<Journal[]>([]);
  const [lines, setLines] = useState<JournalLine[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [documents, setDocuments] = useState<AccountingDocument[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [inventoryProducts, setInventoryProducts] = useState<InventoryProduct[]>([]);
  const [productCategories, setProductCategories] = useState<StoreCategory[]>([]);
  const [newProductCategoryName, setNewProductCategoryName] = useState('');
  const [creatingProductCategory, setCreatingProductCategory] = useState(false);
  const [uploadingProductImage, setUploadingProductImage] = useState(false);
  const [editingInventoryProduct, setEditingInventoryProduct] = useState<InventoryProduct | null>(null);
  const [inventoryProductDraft, setInventoryProductDraft] = useState({ name:'', brand:'', sku:'', category:'', unit:'unidad', cost:'', price:'', tax:'0', stock:'', reorder:'0', description:'', imageUrl:'' });
  const [uploadingEditProductImage, setUploadingEditProductImage] = useState(false);

  const [newInventoryProduct, setNewInventoryProduct] = useState({name:'',brand:'',sku:'',category:'',unit:'unidad',cost:'',price:'',tax:'0',stock:'0',description:'',imageUrl:''});
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryDate, setInventoryDate] = useState('');
  const [inventoryMovements, setInventoryMovements] = useState<InventoryMovement[]>([]);
  const [bankReconciliations, setBankReconciliations] = useState<BankReconciliation[]>([]);
  const [bankStatementLines, setBankStatementLines] = useState<BankStatementLine[]>([]);
  const [periodClosures, setPeriodClosures] = useState<PeriodClosure[]>([]);
  const [costDrafts, setCostDrafts] = useState<Record<string, { cost: string; price: string; stock: string; unit: string; tax: string; reorder: string; brand: string; sku: string }>>({});
  const [inventoryForm, setInventoryForm] = useState({ productId: '', type: 'purchase', quantity: '', unitCost: '', offsetAccount: '', date: today(), reference: '', notes: '' });
  const [bankRecForm, setBankRecForm] = useState({ accountId: '', start: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0,10), end: today(), opening: '', closing: '' });
  const [bankLineForm, setBankLineForm] = useState({ date: today(), description: '', reference: '', debit: '', credit: '' });
  const [bankImporting, setBankImporting] = useState(false);
  const [fiscalCountry, setFiscalCountry] = useState('');
  const [legalName, setLegalName] = useState('');
  const [businessTaxId, setBusinessTaxId] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [taxRegime, setTaxRegime] = useState('');
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [selectedBankRecId, setSelectedBankRecId] = useState('');
  const [periodForm, setPeriodForm] = useState({ start: new Date(new Date().getFullYear(), 0, 1).toISOString().slice(0,10), end: today() });
  const [manualJournal, setManualJournal] = useState({ date: today(), description: '', reference: '', lines: [{ accountId: '', description: '', debit: '', credit: '' }, { accountId: '', description: '', debit: '', credit: '' }] });
  const [selectedDocumentId, setSelectedDocumentId] = useState('');
  const [documentForm, setDocumentForm] = useState({ type: 'sales_invoice', number: '', issueDate: today(), dueDate: '', contactId: '', productId: '', description: '', quantity: '1', unitPrice: '', taxRate: '0', notes: '' });
  const [contactForm, setContactForm] = useState({ type: 'both', name: '', email: '', phone: '', taxId: '' });
  const [paymentForm, setPaymentForm] = useState({ date: today(), method: 'cash', cashAccount: '', amount: '', reference: '', notes: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [period, setPeriod] = useState<'month' | 'quarter' | 'year' | 'all' | 'custom'>('month');
  const [reportRange, setReportRange] = useState({ start: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0,10), end: today() });
  const [expense, setExpense] = useState({ date: today(), vendor: '', description: '', amount: '', category: '', payment: '', reference: '', method: 'cash' });
  const [newAccount, setNewAccount] = useState({ code: '', name: '', type: 'expense', parentId: '' });
  const [currency, setCurrency] = useState(settings?.currency || 'USD');
  const [taxName, setTaxName] = useState('');
  const [taxRate, setTaxRate] = useState('0');
  const [invoicePrefix, setInvoicePrefix] = useState('FAC');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user || (!isPlatformAdmin && auth.user.id !== store.ownerUid)) throw new Error('No tienes permiso para acceder a la contabilidad de esta tienda.');
      const { error: setupError } = await supabase.from('accounting_settings').upsert({
        store_id: store.id, owner_uid: store.ownerUid, currency: settings?.currency || currency || 'USD',
      }, { onConflict: 'store_id', ignoreDuplicates: true });
      if (setupError) throw setupError;
      const [settingsResult, accountResult, journalResult, expenseResult, documentResult, contactResult, productResult, categoryResult, movementResult, bankRecResult, bankLineResult, closureResult] = await Promise.all([
        supabase.from('accounting_settings').select('*').eq('store_id', store.id).single(),
        supabase.from('accounting_accounts').select('*').eq('store_id', store.id).order('account_code'),
        supabase.from('accounting_journals').select('*').eq('store_id', store.id).order('journal_date', { ascending: false }).limit(2000),
        supabase.from('accounting_expenses').select('*').eq('store_id', store.id).order('expense_date', { ascending: false }).limit(500),
        supabase.from('accounting_documents').select('*').eq('store_id', store.id).order('issue_date', { ascending: false }).limit(500),
        supabase.from('accounting_contacts').select('*').eq('store_id', store.id).order('name'),
        supabase.from('products').select('id,name,sku,category,image_url,created_at,stock_quantity,cost_price,price,unit,tax_rate,reorder_level,stock_status,category_data').eq('store_id', store.id).order('name'),
        supabase.from('categories').select('id,name').eq('store_id', store.id).order('sort_order'),
        supabase.from('accounting_inventory_movements').select('*').eq('store_id', store.id).order('movement_date', { ascending: false }).limit(500),
        supabase.from('accounting_bank_reconciliations').select('*').eq('store_id', store.id).order('period_end', { ascending: false }),
        supabase.from('accounting_bank_statement_lines').select('*').eq('store_id', store.id).order('transaction_date', { ascending: false }).limit(1000),
        supabase.from('accounting_period_closures').select('*').eq('store_id', store.id).order('period_end', { ascending: false }),
      ]);
      if (settingsResult.error) throw settingsResult.error;
      if (accountResult.error) throw accountResult.error;
      if (journalResult.error) throw journalResult.error;
      if (expenseResult.error) throw expenseResult.error;
      if (documentResult.error) throw documentResult.error;
      if (contactResult.error) throw contactResult.error;
      if (productResult.error) throw productResult.error;
      if (categoryResult.error) throw categoryResult.error;
      if (movementResult.error) throw movementResult.error;
      if (bankRecResult.error) throw bankRecResult.error;
      if (bankLineResult.error) throw bankLineResult.error;
      if (closureResult.error) throw closureResult.error;
      const nextAccounts = (accountResult.data || []) as Account[];
      const nextJournals = (journalResult.data || []) as Journal[];
      setAccounts(nextAccounts);
      setJournals(nextJournals);
      setExpenses((expenseResult.data || []) as Expense[]);
      setDocuments((documentResult.data || []) as AccountingDocument[]);
      setContacts((contactResult.data || []) as Contact[]);
      const nextProducts = (productResult.data || []) as InventoryProduct[];
      const nextCategories = (categoryResult.data || []) as StoreCategory[];
      setProductCategories(nextCategories);
      // Keep the inventory form synchronized with the categories maintained in the catalog editor.
      // If its previous selection was removed or renamed, select a currently valid store category.
      setNewInventoryProduct((current) => ({
        ...current,
        category: nextCategories.some((category) => category.name === current.category)
          ? current.category
          : nextCategories[0]?.name || '',
      }));
      setInventoryProducts(nextProducts);
      setCostDrafts(Object.fromEntries(nextProducts.map((product) => [product.id, { cost: String(product.cost_price ?? 0), price: String(product.price ?? 0), stock: product.stock_quantity == null ? '' : String(product.stock_quantity), unit: String(product.unit || 'unidad'), tax: String(product.tax_rate ?? 0), reorder: String(product.reorder_level ?? 0), brand: String(product.category_data?.brand || ''), sku: String(product.sku || '') }])));
      setInventoryMovements((movementResult.data || []) as InventoryMovement[]);
      setBankReconciliations((bankRecResult.data || []) as BankReconciliation[]);
      setBankStatementLines((bankLineResult.data || []) as BankStatementLine[]);
      setPeriodClosures((closureResult.data || []) as PeriodClosure[]);
      if (nextProducts[0]) setInventoryForm((current) => current.productId ? current : ({ ...current, productId: nextProducts[0].id }));
      if (nextAccounts.find((account) => account.account_code === '1010')) setBankRecForm((current) => current.accountId ? current : ({ ...current, accountId: nextAccounts.find((account) => account.account_code === '1010')!.id }));
      setCurrency(settingsResult.data.currency || 'USD');
      setTaxName(settingsResult.data.tax_name || '');
      setTaxRate(String(settingsResult.data.tax_rate ?? 0));
      setDocumentForm((current) => ({ ...current, taxRate: current.taxRate === '0' ? String(settingsResult.data.tax_rate ?? 0) : current.taxRate }));
      setInvoicePrefix(settingsResult.data.invoice_prefix || 'FAC');
      setFiscalCountry(settingsResult.data.fiscal_country || '');
      setLegalName(settingsResult.data.legal_name || '');
      setBusinessTaxId(settingsResult.data.business_tax_id || '');
      setBusinessAddress(settingsResult.data.business_address || '');
      setTaxRegime(settingsResult.data.tax_regime || '');
      setTaxInclusive(Boolean(settingsResult.data.tax_inclusive));
      const ids = nextJournals.map((journal) => journal.id);
      if (ids.length) {
        const { data: lineRows, error: lineError } = await supabase.from('accounting_journal_lines').select('id,journal_id,account_id,debit,credit,description').eq('store_id', store.id).in('journal_id', ids);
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
  }, [store.id, store.ownerUid, settings?.currency, currency, isPlatformAdmin]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const channel = supabase.channel('accounting-live-' + store.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'accounting_journals', filter: 'store_id=eq.' + store.id }, () => { void load(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'accounting_journal_lines', filter: 'store_id=eq.' + store.id }, () => { void load(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'accounting_period_closures', filter: 'store_id=eq.' + store.id }, () => { void load(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'accounting_inventory_movements', filter: 'store_id=eq.' + store.id }, () => { void load(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products', filter: 'store_id=eq.' + store.id }, () => { void load(); })
      // Categories are edited in the catalog editor; refresh inventory choices immediately when they change.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories', filter: 'store_id=eq.' + store.id }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [store.id, load]);

  const filteredJournals = useMemo(() => {
    if (period === 'all') return journals;
    const now = new Date();
    const start = period === 'custom'
      ? new Date(`${reportRange.start}T00:00:00`)
      : new Date(now.getFullYear(), period === 'year' ? 0 : period === 'quarter' ? Math.floor(now.getMonth() / 3) * 3 : now.getMonth(), 1);
    const end = period === 'custom' ? new Date(`${reportRange.end}T23:59:59`) : now;
    return journals.filter((entry) => {
      const date = new Date(`${entry.journal_date}T12:00:00`);
      return date >= start && date <= end;
    });
  }, [journals, period, reportRange]);

  const totals = useMemo(() => {
    const reportCurrency = currency || settings?.currency || 'USD';
    const periodIds = new Set(filteredJournals.filter((entry) => entry.currency === reportCurrency && entry.status === 'posted' && entry.description !== 'Cierre de resultados del período').map((entry) => entry.id));
    const asOfDate = period === 'custom' ? reportRange.end : today();
    const allIds = new Set(journals.filter((entry) => entry.currency === reportCurrency && entry.status === 'posted' && entry.journal_date <= asOfDate).map((entry) => entry.id));
    const periodRows = lines.filter((line) => periodIds.has(line.journal_id));
    const allRows = lines.filter((line) => allIds.has(line.journal_id));
    const periodBalances = new Map(accounts.map((account) => [account.id, { account, debit: 0, credit: 0 }]));
    const allBalances = new Map(accounts.map((account) => [account.id, { account, debit: 0, credit: 0 }]));
    for (const line of periodRows) { const item = periodBalances.get(line.account_id); if (item) { item.debit += Number(line.debit); item.credit += Number(line.credit); } }
    for (const line of allRows) { const item = allBalances.get(line.account_id); if (item) { item.debit += Number(line.debit); item.credit += Number(line.credit); } }
    let income = 0, costs = 0, expensesTotal = 0, assets = 0, liabilities = 0, equity = 0;
    for (const item of periodBalances.values()) {
      const netDebit = item.debit - item.credit;
      if (item.account.account_type === 'income') income += -netDebit;
      if (item.account.account_type === 'cost_of_sales') costs += netDebit;
      if (item.account.account_type === 'expense') expensesTotal += netDebit;
    }
    let unclosedEarnings = 0;
    for (const item of allBalances.values()) {
      const netDebit = item.debit - item.credit;
      if (item.account.account_type === 'asset') assets += netDebit;
      if (item.account.account_type === 'liability') liabilities += -netDebit;
      if (item.account.account_type === 'equity') equity += -netDebit;
      if (item.account.account_type === 'income') unclosedEarnings -= netDebit;
      if (item.account.account_type === 'expense' || item.account.account_type === 'cost_of_sales') unclosedEarnings -= netDebit;
    }
    // Profit/loss in still-open periods is part of equity until the period is closed.
    equity += unclosedEarnings;
    return { income, costs, expenses: expensesTotal, profit: income - costs - expensesTotal, assets, liabilities, equity, debit: periodRows.reduce((sum, line) => sum + Number(line.debit), 0), credit: periodRows.reduce((sum, line) => sum + Number(line.credit), 0) };
  }, [filteredJournals, journals, lines, accounts, currency, settings?.currency, period, reportRange]);

  const filteredInventoryProducts = useMemo(() => {
    const term = inventorySearch.trim().toLocaleLowerCase();
    return inventoryProducts.filter((product) => {
      const matchesTerm = !term || product.name.toLocaleLowerCase().includes(term) || (product.sku || '').toLocaleLowerCase().includes(term);
      const productDate = product.created_at ? String(product.created_at).slice(0, 10) : '';
      return matchesTerm && (!inventoryDate || productDate === inventoryDate);
    });
  }, [inventoryProducts, inventorySearch, inventoryDate]);

  const pendingOrders = orders.filter((order) => order.status !== 'cancelled' && order.status !== 'completed' && order.paymentStatus !== 'verified');
  const outstanding = pendingOrders.reduce((sum, order) => sum + Number(order.totalAmount || 0), 0);
  const currentCurrency = currency || settings?.currency || 'USD';

  const saveManualJournal = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const rows = manualJournal.lines.map((line) => ({ account_id: line.accountId, description: line.description, debit: Number(line.debit || 0), credit: Number(line.credit || 0) }));
      const debit = rows.reduce((sum,line) => sum+line.debit,0);
      const credit = rows.reduce((sum,line) => sum+line.credit,0);
      if (rows.some((line) => !line.account_id || (line.debit>0)===(line.credit>0))) throw new Error('Cada línea debe tener una cuenta y un importe solo en débito o crédito.');
      if (debit<=0 || Math.round(debit*100)!==Math.round(credit*100)) throw new Error('El asiento debe cuadrar: débitos y créditos deben ser iguales.');
      const { error: rpcError } = await supabase.rpc('create_accounting_journal', {
        p_store_id: store.id, p_journal_date: manualJournal.date, p_description: manualJournal.description,
        p_reference: manualJournal.reference, p_lines: rows,
      });
      if (rpcError) throw rpcError;
      setManualJournal({ date: today(), description: '', reference: '', lines: [{ accountId: '', description: '', debit: '', credit: '' }, { accountId: '', description: '', debit: '', credit: '' }] });
      setNotice('Asiento manual contabilizado y validado por partida doble.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo crear el asiento manual.'); }
    finally { setSaving(false); }
  };

  const reverseJournal = async (entry: Journal) => {
    if (!window.confirm('¿Deseas crear un asiento de reversión para este movimiento? El asiento original no se borrará.')) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const { error: rpcError } = await supabase.rpc('reverse_accounting_journal', {
        p_store_id: store.id, p_journal_id: entry.id, p_reversal_date: today(), p_reason: 'Reversión autorizada por el propietario',
      });
      if (rpcError) throw rpcError;
      setNotice('Reversión contabilizada. El asiento original se conserva para auditoría.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo revertir el asiento.'); }
    finally { setSaving(false); }
  };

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
        parent_account_id: newAccount.parentId || null,
        normal_balance: ['liability','equity','income'].includes(type) ? 'credit' : 'debit',
        is_system: false, is_active: true,
      });
      if (insertError) throw insertError;
      setNewAccount({ code: '', name: '', type: 'expense', parentId: '' });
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
        invoice_prefix: invoicePrefix.trim().toUpperCase(),
        fiscal_country: fiscalCountry.trim().toUpperCase() || null,
        legal_name: legalName.trim() || null,
        business_tax_id: businessTaxId.trim() || null,
        business_address: businessAddress.trim() || null,
        tax_regime: taxRegime.trim() || null,
        tax_inclusive: taxInclusive,
        updated_at: new Date().toISOString(),
      }).eq('store_id', store.id).eq('owner_uid', store.ownerUid);
      if (updateError) throw updateError;
      setNotice('Configuración contable guardada.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo guardar la configuración.'); }
    finally { setSaving(false); }
  };

  const saveContact = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const { error: insertError } = await supabase.from('accounting_contacts').insert({
        store_id: store.id, owner_uid: store.ownerUid, contact_type: contactForm.type,
        name: contactForm.name.trim(), email: contactForm.email.trim(), phone: contactForm.phone.trim(), tax_id: contactForm.taxId.trim(),
      });
      if (insertError) throw insertError;
      setContactForm({ type: 'both', name: '', email: '', phone: '', taxId: '' });
      setNotice('Contacto guardado en el directorio contable.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo guardar el contacto.'); }
    finally { setSaving(false); }
  };

  const saveDocument = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      if (!documentForm.productId) throw new Error('Selecciona el producto de la factura.');
      const { error: rpcError } = await supabase.rpc('create_accounting_product_document', {
        p_store_id: store.id, p_contact_id: documentForm.contactId || null,
        p_document_type: documentForm.type, p_document_number: documentForm.number,
        p_issue_date: documentForm.issueDate, p_due_date: documentForm.dueDate || null,
        p_currency: currentCurrency, p_product_id: documentForm.productId,
        p_quantity: Number(documentForm.quantity), p_unit_price: Number(documentForm.unitPrice),
        p_tax_rate: Number(documentForm.taxRate), p_notes: documentForm.notes,
      });
      if (rpcError) throw rpcError;
      setDocumentForm({ type: 'sales_invoice', number: '', issueDate: today(), dueDate: '', contactId: '', productId: '', description: '', quantity: '1', unitPrice: '', taxRate, notes: '' });
      setNotice(documentForm.type === 'sales_invoice' ? 'Factura emitida y asiento contable creado.' : 'Factura de proveedor registrada y asiento contable creado.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo registrar el documento.'); }
    finally { setSaving(false); }
  };

  const saveDocumentPayment = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const { error: rpcError } = await supabase.rpc('register_accounting_document_payment', {
        p_store_id: store.id, p_document_id: selectedDocumentId, p_payment_date: paymentForm.date,
        p_payment_method: paymentForm.method, p_cash_account_id: paymentForm.cashAccount,
        p_amount: Number(paymentForm.amount), p_currency: currentCurrency,
        p_reference: paymentForm.reference, p_notes: paymentForm.notes,
      });
      if (rpcError) throw rpcError;
      setSelectedDocumentId('');
      setPaymentForm({ date: today(), method: 'cash', cashAccount: accounts.find((a) => a.account_code === '1000')?.id || '', amount: '', reference: '', notes: '' });
      setNotice('Cobro o pago aplicado; el saldo del documento fue actualizado.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo registrar el pago.'); }
    finally { setSaving(false); }
  };

  const handleInventoryCodeScanned = (raw: string) => {
    const scanned = raw.trim();
    if (!scanned) return;
    let code = scanned;
    try {
      if (/^https?:\/\//i.test(scanned)) {
        const url = new URL(scanned);
        code = url.searchParams.get('sku') || url.searchParams.get('code') || url.searchParams.get('barcode') || url.pathname.split('/').filter(Boolean).pop() || scanned;
      }
    } catch { /* Keep the scanned content as the product code. */ }
    code = code.trim();
    const normalized = code.replace(/\s+/g, '').toLocaleLowerCase();
    const existing = inventoryProducts.find((product) =>
      [product.sku, product.id].some((value) => String(value || '').replace(/\s+/g, '').toLocaleLowerCase() === normalized)
    );
    if (existing) {
      setInventorySearch(existing.name);
      setNotice('Este código ya pertenece a "' + existing.name + '". No se creará un duplicado; puedes localizarlo en el inventario y editarlo.');
      setError('');
      return;
    }
    setNewInventoryProduct((current) => ({ ...current, sku: code }));
    setNotice('Código leído: ' + code + '. Completa los datos del producto en el formulario y pulsa "Crear producto y sincronizar".');
    setError('');
    window.setTimeout(() => document.getElementById('whatsshop-new-inventory-product-name')?.focus(), 100);
  };

  const createInventoryCategory = async () => {
    const name = newProductCategoryName.trim().slice(0, 60);
    if (!name) { setError('Escribe el nombre de la categoría.'); return; }
    if (productCategories.some((category) => category.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setNewInventoryProduct((current) => ({ ...current, category: productCategories.find((category) => category.name.toLocaleLowerCase() === name.toLocaleLowerCase())!.name }));
      setNewProductCategoryName('');
      return;
    }
    setCreatingProductCategory(true); setError(''); setNotice('');
    try {
      const { data: auth } = await supabase.auth.getSession();
      if (!auth.session?.user) throw new Error('Inicia sesión nuevamente para crear la categoría.');
      const { error: insertError } = await supabase.from('categories').insert({
        id: makeId('cat'), store_id: store.id, owner_uid: store.ownerUid, is_public: false,
        name, sort_order: productCategories.length,
      });
      if (insertError) throw insertError;
      const { data, error: loadError } = await supabase.from('categories').select('id,name').eq('store_id', store.id).order('sort_order');
      if (loadError) throw loadError;
      const next = (data || []) as StoreCategory[];
      setProductCategories(next);
      setNewInventoryProduct((current) => ({ ...current, category: next.find((category) => category.name.toLocaleLowerCase() === name.toLocaleLowerCase())?.name || name }));
      setNewProductCategoryName('');
      setNotice('Categoría creada y disponible también en el editor de productos.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo crear la categoría.'); }
    finally { setCreatingProductCategory(false); }
  };

  const handleInventoryProductImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Selecciona una imagen JPG, PNG o WebP.'); return; }
    if (file.size > 8 * 1024 * 1024) { setError('La imagen debe pesar 8 MB o menos.'); return; }
    setUploadingProductImage(true); setError(''); setNotice('');
    try {
      const dataUrl = await compressImageFile(file, 960);
      const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([\s\S]+)$/);
      if (!match) throw new Error('Formato de imagen no válido. Usa JPG, PNG o WebP.');
      const binary = atob(match[2]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const { data: session } = await supabase.auth.getSession();
      if (!session.session?.user) throw new Error('Tu sesión no está disponible. Vuelve a iniciar sesión.');
      const extension = match[1] === 'image/jpeg' ? 'jpg' : match[1].split('/')[1];
      const filePath = `${session.session.user.id}/${makeId('image')}.${extension}`;
      const { error: uploadError } = await supabase.storage.from('catalog-media').upload(filePath, new Blob([bytes], { type: match[1] }), { contentType: match[1], cacheControl: '3600', upsert: false });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from('catalog-media').getPublicUrl(filePath);
      setNewInventoryProduct((current) => ({ ...current, imageUrl: data.publicUrl }));
      setNotice('Fotografía cargada desde el dispositivo.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo subir la fotografía.'); }
    finally { setUploadingProductImage(false); }
  };

  const createInventoryProduct = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      if (!newInventoryProduct.name.trim() || !newInventoryProduct.category) throw new Error('Completa el nombre y la categoría del producto.');
      const costRaw = String(newInventoryProduct.cost ?? '').trim();
      const cost = costRaw === '' ? null : Number(costRaw);
      const price=Number(newInventoryProduct.price), tax=Number(newInventoryProduct.tax), stock=Number(newInventoryProduct.stock);
      if ((cost !== null && (!Number.isFinite(cost) || cost < 0)) || ![price,tax,stock].every(Number.isFinite) || price<0 || tax<0 || tax>100 || stock<0 || !Number.isInteger(stock)) throw new Error('Revisa precio de venta, IVA y existencias. El costo es opcional.');
      if (newInventoryProduct.sku.trim()) {
        const { data: duplicate, error: duplicateError } = await supabase.from('products').select('id,name').eq('store_id', store.id).eq('sku', newInventoryProduct.sku.trim()).maybeSingle();
        if (duplicateError) throw duplicateError;
        if (duplicate) throw new Error('Este código ya está registrado en el producto "' + duplicate.name + '". Busca ese producto en el inventario para editarlo y evitar duplicados.');
      }
      const {data:auth,error:authError}=await supabase.auth.getUser();
      if(authError || !auth.user) throw new Error('Tu sesión no está disponible. Inicia sesión nuevamente para guardar el producto.');
      // Delegated store administrators are authorized by the products table RLS
      // policy (inventory.create); they are not required to be the store owner.
      const {error:insertError}=await supabase.from('products').insert({
        id: 'prod-'+crypto.randomUUID(),store_id:store.id,owner_uid:store.ownerUid,is_public:false,
        name:newInventoryProduct.name.trim(),category:newInventoryProduct.category,price,cost_price:cost,
        unit:newInventoryProduct.unit.trim() || 'unidad',tax_rate:tax,price_mode:'fixed',margin_percentage:0,
        sku:newInventoryProduct.sku.trim(),stock_quantity:stock,stock_status:stock===0?'out_of_stock':'in_stock',
        reorder_level:0,description:newInventoryProduct.description.trim(),image_url:newInventoryProduct.imageUrl.trim(),gallery_urls:[],variants:['Estándar'],featured:false,
        consultations_count:0,category_data:{brand:newInventoryProduct.brand.trim()},
      });
      if(insertError) throw insertError;
      setNewInventoryProduct({name:'',brand:'',sku:'',category:productCategories[0]?.name || '',unit:'unidad',cost:'',price:'',tax:'0',stock:'0',description:'',imageUrl:''});
      setNotice('Producto creado en el inventario contable. También queda disponible en el editor de catálogo y en el POS.');
      await load();
    } catch(cause) { setError(cause instanceof Error?cause.message:'No se pudo crear el producto.'); }
    finally { setSaving(false); }
  };


  const openInventoryProductEditor = (product: InventoryProduct) => {
    setEditingInventoryProduct(product);
    setInventoryProductDraft({name:product.name||'',brand:product.category_data?.brand||'',sku:product.sku||'',category:product.category||productCategories[0]?.name||'',unit:product.unit||'unidad',cost:String(product.cost_price??''),price:String(product.price??0),tax:String(product.tax_rate??0),stock:product.stock_quantity==null?'':String(product.stock_quantity),reorder:String(product.reorder_level??0),description:String((product as any).description||''),imageUrl:product.image_url||''});
    setError(''); setNotice('');
  };
  const handleEditInventoryProductImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file=event.target.files?.[0]; event.target.value=''; if(!file)return;
    setUploadingEditProductImage(true); setError(''); setNotice('');
    try {
      const dataUrl=await compressImageFile(file,960);
      const match=dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([\s\S]+)$/);
      if(!match)throw new Error('Formato de imagen no válido. Usa JPG, PNG o WebP.');
      const binary=atob(match[2]),bytes=new Uint8Array(binary.length);
      for(let i=0;i<binary.length;i+=1)bytes[i]=binary.charCodeAt(i);
      const {data:session}=await supabase.auth.getSession();
      if(!session.session?.user)throw new Error('Tu sesión no está disponible. Vuelve a iniciar sesión.');
      const extension=match[1]==='image/jpeg'?'jpg':match[1].split('/')[1],path=session.session.user.id+'/'+makeId('image')+'.'+extension;
      const {error:uploadError}=await supabase.storage.from('catalog-media').upload(path,new Blob([bytes],{type:match[1]}),{contentType:match[1],cacheControl:'3600',upsert:false});
      if(uploadError)throw uploadError;
      const {data}=supabase.storage.from('catalog-media').getPublicUrl(path);
      setInventoryProductDraft(current=>({...current,imageUrl:data.publicUrl}));
      setNotice('Imagen cargada. Guarda el producto para aplicar el cambio.');
    }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo subir la imagen.');}
    finally{setUploadingEditProductImage(false);}
  };
  const saveInventoryProductDetails = async (event: FormEvent) => {
    event.preventDefault(); if(!editingInventoryProduct)return;
    setSaving(true);setError('');setNotice('');
    try {
      const name=inventoryProductDraft.name.trim(),category=inventoryProductDraft.category.trim(),costRaw=inventoryProductDraft.cost.trim();
      const cost=costRaw===''?null:Number(costRaw),price=Number(inventoryProductDraft.price),tax=Number(inventoryProductDraft.tax);
      const stockRaw=inventoryProductDraft.stock.trim(),stock=stockRaw===''?null:Number(stockRaw),reorder=Number(inventoryProductDraft.reorder),sku=inventoryProductDraft.sku.trim().slice(0,120);
      if(!name||!category)throw new Error('El nombre y la categoría son obligatorios.');
      if((cost!==null&&(!Number.isFinite(cost)||cost<0))||!Number.isFinite(price)||price<0||!Number.isFinite(tax)||tax<0||tax>100||(stock!==null&&(!Number.isInteger(stock)||stock<0))||!Number.isInteger(reorder)||reorder<0)throw new Error('Revisa costo, precio, IVA, existencias y nivel mínimo.');
      if(sku){const duplicate=inventoryProducts.find(item=>item.id!==editingInventoryProduct.id&&String(item.sku||'').replace(/\s+/g,'').toLowerCase()===sku.replace(/\s+/g,'').toLowerCase());if(duplicate)throw new Error('Ese SKU ya pertenece a '+duplicate.name+'.');}
      const {data,error:updateError}=await supabase.from('products').update({name,category,sku,cost_price:cost,price,stock_quantity:stock,stock_status:stock===null?editingInventoryProduct.stock_status:stock===0?'out_of_stock':'in_stock',unit:inventoryProductDraft.unit.trim().slice(0,30)||'unidad',tax_rate:tax,reorder_level:reorder,description:inventoryProductDraft.description.trim(),image_url:inventoryProductDraft.imageUrl.trim(),category_data:{...(editingInventoryProduct.category_data||{}),brand:inventoryProductDraft.brand.trim().slice(0,100)},updated_at:new Date().toISOString()}).eq('id',editingInventoryProduct.id).eq('store_id',store.id).select('id').maybeSingle();
      if(updateError)throw updateError;if(!data)throw new Error('No se guardaron los cambios. Verifica tus permisos para editar este producto.');
      setNotice('Producto actualizado en el mismo registro. El catálogo y el POS recibirán los cambios sin crear duplicados.');
      setEditingInventoryProduct(null);await load();
    }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo actualizar el producto.');}
    finally{setSaving(false);}
  };

  const saveProductCost = async (productId: string) => {
    setSaving(true); setError(''); setNotice('');
    try {
      const draft = costDrafts[productId];
      const costRaw = String(draft?.cost ?? '').trim();
      const cost = costRaw === '' ? null : Number(costRaw);
      const price = Number(draft?.price);
      const stockRaw = String(draft?.stock ?? '').trim();
      const stock = stockRaw === '' ? null : Number(stockRaw);
      const tax = Number(draft?.tax);
      const unit = String(draft?.unit || '').trim().slice(0,30) || 'unidad';
      const reorder = Number(draft?.reorder);
      const brand = String(draft?.brand || '').trim().slice(0,100);
      const sku = String(draft?.sku || '').trim().slice(0,120);
      if ((cost !== null && (!Number.isFinite(cost) || cost < 0)) || !Number.isFinite(price) || price < 0 || !Number.isFinite(tax) || tax < 0 || tax > 100 || (stock !== null && (!Number.isInteger(stock) || stock < 0)) || !Number.isInteger(reorder) || reorder < 0) throw new Error('Revisa precio, existencias, unidad, IVA y nivel mínimo. El costo es opcional.');
      const current = inventoryProducts.find((product) => product.id === productId);
      if (sku) {
        const normalizedSku = sku.replace(/\s+/g, '').toLocaleLowerCase();
        const duplicate = inventoryProducts.find((product) => product.id !== productId && String(product.sku || '').replace(/\s+/g, '').toLocaleLowerCase() === normalizedSku);
        if (duplicate) throw new Error('El SKU "' + sku + '" ya pertenece al producto "' + duplicate.name + '". Usa un código diferente.');
      }
      const { error: updateError } = await supabase.from('products').update({ sku, cost_price: cost, price, stock_quantity: stock, stock_status: stock === null ? current?.stock_status || 'in_stock' : stock === 0 ? 'out_of_stock' : 'in_stock', unit, tax_rate: tax, reorder_level: reorder, category_data: { ...(current?.category_data || {}), brand }, updated_at: new Date().toISOString() }).eq('id', productId).eq('store_id', store.id).eq('owner_uid', store.ownerUid);
      if (updateError) throw updateError;
      setNotice('Inventario, costo, precio, unidad, IVA, SKU, marca y nivel mínimo actualizados.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo actualizar el producto.'); }
    finally { setSaving(false); }
  };

  const deleteInventoryProduct = async (product: InventoryProduct) => {
    if (!window.confirm('¿Eliminar definitivamente "' + product.name + '" del inventario de esta tienda? Esta acción no se puede deshacer.')) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const { error: deleteError } = await supabase.from('products')
        .delete()
        .eq('id', product.id)
        .eq('store_id', store.id)
        .eq('owner_uid', store.ownerUid);
      if (deleteError) throw deleteError;
      setNotice('Producto eliminado del inventario.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo eliminar el producto. Si tiene movimientos o documentos asociados, primero deben resolverse sus dependencias contables.');
    } finally { setSaving(false); }
  };

  const saveInventoryMovement = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const { error: rpcError } = await supabase.rpc('record_accounting_inventory_movement', {
        p_store_id: store.id, p_product_id: inventoryForm.productId, p_movement_type: inventoryForm.type,
        p_quantity: Number(inventoryForm.quantity), p_unit_cost: Number(inventoryForm.unitCost),
        p_offset_account_id: inventoryForm.offsetAccount, p_movement_date: inventoryForm.date,
        p_reference: inventoryForm.reference, p_notes: inventoryForm.notes,
      });
      if (rpcError) throw rpcError;
      setInventoryForm((current) => ({ ...current, quantity: '', unitCost: '', reference: '', notes: '' }));
      setNotice('Movimiento de inventario registrado y contabilizado.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo registrar el movimiento.'); }
    finally { setSaving(false); }
  };

  const createBankReconciliation = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const { data, error: insertError } = await supabase.from('accounting_bank_reconciliations').insert({
        store_id: store.id, owner_uid: store.ownerUid, account_id: bankRecForm.accountId,
        period_start: bankRecForm.start, period_end: bankRecForm.end,
        opening_balance: Number(bankRecForm.opening), closing_balance: Number(bankRecForm.closing),
      }).select('id').single();
      if (insertError) throw insertError;
      setSelectedBankRecId(data.id);
      setBankLineForm({ date: bankRecForm.start, description: '', reference: '', debit: '', credit: '' });
      setNotice('Conciliación bancaria creada. Ahora agrega los movimientos del estado de cuenta.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo crear la conciliación.'); }
    finally { setSaving(false); }
  };

  const saveBankStatementLine = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const rec = bankReconciliations.find((item) => item.id === selectedBankRecId);
      if (!rec) throw new Error('Selecciona una conciliación abierta.');
      const debit = Number(bankLineForm.debit || 0);
      const credit = Number(bankLineForm.credit || 0);
      if ((debit > 0) === (credit > 0)) throw new Error('Indica un importe en Débito o en Crédito, pero no en ambos.');
      if (bankLineForm.date < rec.period_start || bankLineForm.date > rec.period_end) throw new Error('La fecha está fuera del período conciliado.');
      const { error: insertError } = await supabase.from('accounting_bank_statement_lines').insert({
        reconciliation_id: rec.id, store_id: store.id, owner_uid: store.ownerUid,
        transaction_date: bankLineForm.date, description: bankLineForm.description.trim(),
        reference: bankLineForm.reference.trim(), debit, credit,
      });
      if (insertError) throw insertError;
      setBankLineForm((current) => ({ ...current, description: '', reference: '', debit: '', credit: '' }));
      setNotice('Movimiento del estado bancario agregado.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo agregar el movimiento bancario.'); }
    finally { setSaving(false); }
  };

  const importBankStatementCsv = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const rec = bankReconciliations.find((item) => item.id === selectedBankRecId);
    if (!rec || rec.status !== 'open') { setError('Selecciona primero una conciliación bancaria abierta.'); return; }
    setBankImporting(true); setError(''); setNotice('');
    try {
      const raw = await file.text();
      const firstLine = raw.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] || '';
      const delimiter = [',', ';', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
      const parseRows = (input: string) => {
        const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
        for (let i = 0; i < input.length; i++) {
          const ch = input[i];
          if (ch === '"' && quoted && input[i + 1] === '"') { cell += '"'; i++; }
          else if (ch === '"') quoted = !quoted;
          else if (ch === delimiter && !quoted) { row.push(cell.trim()); cell = ''; }
          else if ((ch === '\n' || ch === '\r') && !quoted) {
            if (ch === '\r' && input[i + 1] === '\n') i++;
            row.push(cell.trim()); if (row.some((value) => value !== '')) rows.push(row);
            row = []; cell = '';
          } else cell += ch;
        }
        row.push(cell.trim()); if (row.some((value) => value !== '')) rows.push(row);
        return rows;
      };
      const parsed = parseRows(raw.replace(/^\uFEFF/, ''));
      if (parsed.length < 2) throw new Error('El CSV no contiene filas de movimientos.');
      const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const headers = parsed[0].map(normalize);
      const findColumn = (aliases: string[]) => headers.findIndex((header) => aliases.includes(header));
      const dateIndex = findColumn(['date','fecha','transactiondate','postingdate','valuedate']);
      const descIndex = findColumn(['description','descripcion','concepto','detalle','memo','narrative']);
      const refIndex = findColumn(['reference','referencia','ref','cheque','checknumber']);
      const ledgerDebitIndex = findColumn(['accountdebit','ledgerdebit','debitaccount']);
      const ledgerCreditIndex = findColumn(['accountcredit','ledgercredit','creditaccount']);
      const bankDebitIndex = findColumn(['debit','debito','cargo','withdrawal','retiro','outflow']);
      const bankCreditIndex = findColumn(['credit','credito','abono','deposit','deposito','inflow']);
      if (dateIndex < 0 || descIndex < 0 || (bankDebitIndex < 0 && bankCreditIndex < 0 && ledgerDebitIndex < 0 && ledgerCreditIndex < 0)) {
        throw new Error('No reconocí las columnas. El CSV debe incluir fecha, descripción y débito o crédito.');
      }
      const parseAmount = (value: string) => {
        let clean = value.replace(/[^0-9,.-]/g, '').trim();
        if (!clean) return 0;
        if (clean.includes(',') && clean.includes('.')) clean = clean.lastIndexOf(',') > clean.lastIndexOf('.') ? clean.replace(/\./g, '').replace(',', '.') : clean.replace(/,/g, '');
        else if (clean.includes(',')) clean = /,\d{1,2}$/.test(clean) ? clean.replace(',', '.') : clean.replace(/,/g, '');
        const amount = Number(clean);
        if (!Number.isFinite(amount) || amount < 0) throw new Error('El archivo contiene un importe no válido.');
        return amount;
      };
      const toDate = (value: string) => {
        const text = value.trim();
        let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
        if (match) return `${match[1]}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`;
        match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text);
        if (match) return `${match[3]}-${match[2].padStart(2,'0')}-${match[1].padStart(2,'0')}`;
        return '';
      };
      const entries = parsed.slice(1).map((row, index) => {
        const date = toDate(row[dateIndex] || '');
        const description = row[descIndex] || '';
        // Los extractos bancarios estándar muestran débito = salida y crédito = depósito.
        // En el libro de la tienda (cuenta de activo) esos movimientos se invierten.
        const debit = ledgerDebitIndex >= 0 ? parseAmount(row[ledgerDebitIndex] || '') : bankCreditIndex >= 0 ? parseAmount(row[bankCreditIndex] || '') : 0;
        const credit = ledgerCreditIndex >= 0 ? parseAmount(row[ledgerCreditIndex] || '') : bankDebitIndex >= 0 ? parseAmount(row[bankDebitIndex] || '') : 0;
        if (!date || !description || (debit > 0) === (credit > 0)) throw new Error(`Fila ${index + 2}: fecha, descripción o importe incorrecto.`);
        if (date < rec.period_start || date > rec.period_end) throw new Error(`Fila ${index + 2}: la fecha queda fuera del período de conciliación.`);
        return { reconciliation_id: rec.id, store_id: store.id, owner_uid: store.ownerUid, transaction_date: date, description: description.slice(0,500), reference: refIndex >= 0 ? (row[refIndex] || '').slice(0,120) : '', debit, credit };
      });
      if (!entries.length) throw new Error('No hay movimientos válidos para importar.');
      for (let offset = 0; offset < entries.length; offset += 200) {
        const { error: insertError } = await supabase.from('accounting_bank_statement_lines').insert(entries.slice(offset, offset + 200));
        if (insertError) throw insertError;
      }
      setNotice(`Se importaron ${entries.length} movimientos bancarios. Revisa las coincidencias antes de cerrar la conciliación.`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo importar el CSV bancario.'); }
    finally { setBankImporting(false); }
  };

  const printAccountingDocument = (doc: AccountingDocument) => {
    const contact = contacts.find((item) => item.id === doc.contact_id);
    const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char] || char));
    const popup = window.open('', '_blank', 'width=900,height=720');
    if (!popup) { setError('El navegador bloqueó la ventana de impresión. Permite ventanas emergentes para imprimir el documento.'); return; }
    const title = doc.document_type === 'sales_invoice' ? 'Factura de venta' : 'Factura de proveedor';
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escapeHtml(doc.document_number)}</title><style>
      body{font:14px Arial,sans-serif;color:#171716;margin:36px}header{display:flex;justify-content:space-between;border-bottom:2px solid #222;padding-bottom:18px;margin-bottom:24px}h1{font-size:24px;margin:0 0 8px}.muted{color:#666;font-size:12px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:20px 0}.box{border:1px solid #ddd;padding:14px;border-radius:6px}table{width:100%;border-collapse:collapse;margin-top:28px}td,th{padding:12px;border-bottom:1px solid #ddd;text-align:left}.num{text-align:right}.total{font-size:18px;font-weight:bold}.notes{margin-top:24px;white-space:pre-wrap}@media print{body{margin:15mm}.no-print{display:none}}
    </style></head><body><header><div><h1>${escapeHtml(legalName || store.storeName)}</h1><div>${escapeHtml(businessAddress)}</div><div>${escapeHtml(fiscalCountry)} ${businessTaxId ? '· ID fiscal: '+escapeHtml(businessTaxId) : ''}</div><div class="muted">${escapeHtml(taxRegime)}</div></div><div><h1>${escapeHtml(title)}</h1><strong>${escapeHtml(doc.document_number)}</strong></div></header>
    <div class="meta"><div class="box"><strong>Cliente / proveedor</strong><p>${escapeHtml(contact?.name || 'No especificado')}</p><p>${escapeHtml(contact?.tax_id || '')}</p><p>${escapeHtml(contact?.address || '')}</p></div><div class="box"><strong>Fechas</strong><p>Emisión: ${escapeHtml(dateLabel(doc.issue_date))}</p><p>Vencimiento: ${escapeHtml(doc.due_date ? dateLabel(doc.due_date) : '—')}</p><p>Estado: ${escapeHtml(doc.status)}</p></div></div>
    <table><thead><tr><th>Concepto</th><th class="num">Subtotal</th><th class="num">Impuestos</th><th class="num">Total</th></tr></thead><tbody><tr><td>${escapeHtml(title)}</td><td class="num">${escapeHtml(money(doc.subtotal,doc.currency))}</td><td class="num">${escapeHtml(money(doc.tax_total,doc.currency))}</td><td class="num">${escapeHtml(money(doc.total,doc.currency))}</td></tr></tbody></table>
    <p class="total" style="text-align:right">Total: ${escapeHtml(money(doc.total,doc.currency))}</p><p>Pagado: ${escapeHtml(money(doc.amount_paid,doc.currency))} · Pendiente: ${escapeHtml(money(Number(doc.total)-Number(doc.amount_paid),doc.currency))}</p><div class="notes">${escapeHtml(doc.notes || '')}</div><p class="muted" style="margin-top:40px">Documento generado desde el sistema contable de ${escapeHtml(store.storeName)}. No sustituye una factura fiscal electrónica certificada cuando la legislación local la exige.</p><button class="no-print" onclick="window.print()">Imprimir / Guardar PDF</button><script>window.onload=()=>window.print()</script></body></html>`;
    popup.document.open(); popup.document.write(html); popup.document.close();
  };

  const matchBankLine = async (statementLineId: string, journalLineId: string) => {
    setSaving(true); setError(''); setNotice('');
    try {
      const { error: rpcError } = await supabase.rpc('match_accounting_bank_statement_line', { p_store_id: store.id, p_statement_line_id: statementLineId, p_journal_line_id: journalLineId });
      if (rpcError) throw rpcError;
      setNotice('Movimiento bancario conciliado.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo conciliar el movimiento.'); }
    finally { setSaving(false); }
  };

  const finishBankReconciliation = async () => {
    setSaving(true); setError(''); setNotice('');
    try {
      const { error: rpcError } = await supabase.rpc('complete_accounting_bank_reconciliation', { p_store_id: store.id, p_reconciliation_id: selectedBankRecId });
      if (rpcError) throw rpcError;
      setNotice('Conciliación bancaria completada y bloqueada.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo completar la conciliación.'); }
    finally { setSaving(false); }
  };

  const closePeriod = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const { error: rpcError } = await supabase.rpc('close_accounting_period', { p_store_id: store.id, p_period_start: periodForm.start, p_period_end: periodForm.end });
      if (rpcError) throw rpcError;
      setNotice('Período cerrado. Se generó el asiento de cierre y ya no admite nuevos movimientos.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo cerrar el período.'); }
    finally { setSaving(false); }
  };

  const exportCsv = (filename: string, rows: string[][]) => {
    const csv = '\uFEFF' + rows.map((row) => row.map((value) => '"' + String(value ?? '').replace(/"/g, '""') + '"').join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
  };


  const parseCsvRows = (source: string) => {
    const first=(source.replace(/^\\uFEFF/,'').split(/\\r?\\n/).find((line)=>line.trim())||'');
    const delimiter=(first.match(/;/g)||[]).length>(first.match(/,/g)||[]).length?';':',';
    const rows:string[][]=[];let row:string[]=[];let cell='';let quoted=false;
    const input=source.replace(/^\\uFEFF/,'');
    for(let i=0;i<input.length;i++){const ch=input[i];if(ch==='"'&&quoted&&input[i+1]==='"'){cell+='"';i++;}else if(ch==='"')quoted=!quoted;else if(ch===delimiter&&!quoted){row.push(cell.trim());cell='';}else if((ch==='\\n'||ch==='\\r')&&!quoted){if(ch==='\\r'&&input[i+1]==='\\n')i++;row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell='';}else cell+=ch;}
    row.push(cell.trim());if(row.some(Boolean))rows.push(row);if(rows.length<2)throw new Error('El archivo CSV no contiene datos.');
    const headers=rows[0].map(h=>h.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().trim());
    return rows.slice(1).map(values=>Object.fromEntries(headers.map((h,i)=>[h,values[i]||''])) as Record<string,string>);
  };
  const readCsv = async (file:File) => {if(!file.name.toLowerCase().endsWith('.csv'))throw new Error('Selecciona un archivo CSV UTF-8.');return parseCsvRows(await file.text());};
  const getCsv = (row:Record<string,string>,...keys:string[]) => {const key=keys.find(k=>row[k]!==undefined);return key?String(row[key]||'').trim():'';};
  const importInventoryFile = async (event:React.ChangeEvent<HTMLInputElement>) => {
    const file=event.target.files?.[0];event.target.value='';if(!file)return;setSaving(true);setError('');setNotice('');
    try{
      const rows=await readCsv(file);const seen=new Set<string>();let created=0,updated=0;
      for(const row of rows){
        const name=getCsv(row,'producto','nombre','name'),sku=getCsv(row,'sku','codigo','codigo de barras'),category=getCsv(row,'categoria','category')||productCategories[0]?.name||'General';
        const cost=Number(getCsv(row,'costo','cost_price')||0),price=Number(getCsv(row,'precio','price')||0),stock=Number(getCsv(row,'existencias','stock','cantidad')||0),tax=Number(getCsv(row,'iva','impuesto','tax_rate')||0),minimum=Number(getCsv(row,'minimo','nivel minimo','reorder_level')||0);
        if(!name||![cost,price,stock,tax,minimum].every(Number.isFinite)||cost<0||price<0||!Number.isInteger(stock)||stock<0||tax<0||tax>100||!Number.isInteger(minimum)||minimum<0)throw new Error('Fila de inventario inválida. Revisa nombre, costo, precio, existencias, IVA y mínimo.');
        const normalized=sku.toLowerCase();if(normalized&&seen.has(normalized))throw new Error('SKU duplicado en el archivo: '+sku);if(normalized)seen.add(normalized);
        const match=sku?inventoryProducts.find(p=>(p.sku||'').toLowerCase()===normalized):undefined;
        const payload={name,category,unit:getCsv(row,'unidad','unit')||'unidad',cost_price:cost,price,stock_quantity:stock,tax_rate:tax,reorder_level:minimum,stock_status:stock===0?'out_of_stock':'in_stock',description:getCsv(row,'descripcion','description'),category_data:{...(match?.category_data||{}),brand:getCsv(row,'marca','brand')}};
        if(match){const {error:e}=await supabase.from('products').update(payload).eq('id',match.id).eq('store_id',store.id);if(e)throw e;updated++;}
        else{const {error:e}=await supabase.from('products').insert({id:'prod-'+crypto.randomUUID(),store_id:store.id,owner_uid:store.ownerUid,is_public:false,...payload,sku,price_mode:'fixed',margin_percentage:0,image_url:'',gallery_urls:[],variants:['Estándar'],featured:false,consultations_count:0});if(e)throw e;created++;}
      }
      setNotice('Inventario importado: '+created+' productos nuevos y '+updated+' actualizados por SKU.');await load();
    }catch(e){setError(e instanceof Error?e.message:'No se pudo importar inventario.');}finally{setSaving(false);}
  };
  const importJournalFile = async (event:React.ChangeEvent<HTMLInputElement>) => {
    const file=event.target.files?.[0];event.target.value='';if(!file)return;setSaving(true);setError('');setNotice('');
    try{
      const rows=await readCsv(file);const groups=new Map<string,{date:string;description:string;reference:string;lines:{account_id:string;description:string;debit:number;credit:number}[]}>();
      for(const row of rows){const date=getCsv(row,'fecha','date'),description=getCsv(row,'descripcion','description'),label=getCsv(row,'cuenta','codigo','account'),code=label.split(/[ · ]/)[0],account=accounts.find(a=>a.account_code===code||a.name.toLowerCase()===label.toLowerCase()),debit=Number(getCsv(row,'debito','debit')||0),credit=Number(getCsv(row,'credito','credit')||0);
        if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)||!description||!account||!Number.isFinite(debit)||!Number.isFinite(credit)||debit<0||credit<0||(debit>0)===(credit>0))throw new Error('Libro diario inválido: usa Fecha, Asiento, Descripción, Cuenta, Débito y Crédito. La cuenta debe coincidir por código.');
        const key=getCsv(row,'asiento','id')||date+'|'+description+'|'+getCsv(row,'referencia');const group=groups.get(key)||{date,description,reference:getCsv(row,'referencia'),lines:[]};if(group.date!==date||group.description!==description)throw new Error('El mismo asiento contiene fechas o descripciones diferentes.');group.lines.push({account_id:account.id,description,debit,credit});groups.set(key,group);
      }
      for(const g of groups.values()){const d=g.lines.reduce((s,l)=>s+l.debit,0),cr=g.lines.reduce((s,l)=>s+l.credit,0);if(d<=0||Math.round(d*100)!==Math.round(cr*100))throw new Error('El asiento '+g.description+' no cuadra. No se importó ningún asiento.');}
      for(const g of groups.values()){const {error:e}=await supabase.rpc('create_accounting_journal',{p_store_id:store.id,p_journal_date:g.date,p_description:g.description,p_reference:g.reference,p_lines:g.lines});if(e)throw e;}
      setNotice('Libro diario importado: '+groups.size+' asientos balanceados.');await load();
    }catch(e){setError(e instanceof Error?e.message:'No se pudo importar el libro diario.');}finally{setSaving(false);}
  };
  const importTrialBalanceFile = async (event:React.ChangeEvent<HTMLInputElement>) => {
    const file=event.target.files?.[0];event.target.value='';if(!file)return;setSaving(true);setError('');setNotice('');
    try{const rows=await readCsv(file);const linesToPost:{account_id:string;description:string;debit:number;credit:number}[]=[];
      for(const row of rows){const code=getCsv(row,'codigo','codigo de cuenta','account_code'),account=accounts.find(a=>a.account_code===code);if(!account)throw new Error('No existe la cuenta contable '+code+'.');const dRaw=getCsv(row,'debito','debitos','debit'),cRaw=getCsv(row,'credito','creditos','credit'),saldo=getCsv(row,'saldo','balance');let debit=0,credit=0;if(saldo!==''){const n=Number(saldo);if(!Number.isFinite(n))throw new Error('Saldo inválido en '+code);debit=Math.max(n,0);credit=Math.max(-n,0);}else{debit=dRaw===''?0:Number(dRaw);credit=cRaw===''?0:Number(cRaw);}if(!Number.isFinite(debit)||!Number.isFinite(credit)||debit<0||credit<0||(debit>0&&credit>0))throw new Error('Débito o crédito inválido para '+code+'.');if(debit||credit)linesToPost.push({account_id:account.id,description:'Saldo importado '+code,debit,credit});}
      const d=linesToPost.reduce((s,l)=>s+l.debit,0),cr=linesToPost.reduce((s,l)=>s+l.credit,0);if(!linesToPost.length||Math.round(d*100)!==Math.round(cr*100))throw new Error('El balance debe cuadrar antes de importarse. No se modificó la contabilidad.');
      const {error:e}=await supabase.rpc('create_accounting_journal',{p_store_id:store.id,p_journal_date:today(),p_description:'Importación de balance de comprobación',p_reference:file.name,p_lines:linesToPost});if(e)throw e;setNotice('Balance de comprobación importado como asiento de apertura.');await load();
    }catch(e){setError(e instanceof Error?e.message:'No se pudo importar el balance.');}finally{setSaving(false);}
  };
  const importFinancialSummaryFile = async (event:React.ChangeEvent<HTMLInputElement>) => {
    const file=event.target.files?.[0];event.target.value='';if(!file)return;setSaving(true);setError('');setNotice('');
    try{const rows=await readCsv(file);const linesToPost:{account_id:string;description:string;debit:number;credit:number}[]=[];
      for(const row of rows){const concept=getCsv(row,'concepto','concept').toLowerCase(),amount=Number(getCsv(row,'importe','monto','amount')||0);if(!Number.isFinite(amount)||amount<0)throw new Error('Importe inválido en '+concept+'.');let type='';if(concept.includes('ingreso'))type='income';else if(concept.includes('costo'))type='cost_of_sales';else if(concept.includes('gasto'))type='expense';else if(concept.includes('activo'))type='asset';else if(concept.includes('pasivo'))type='liability';else if(concept.includes('patrimonio'))type='equity';if(!type||amount===0)continue;const account=accounts.find(a=>a.account_type===type&&a.is_active);if(!account)throw new Error('No hay cuenta activa de tipo '+type+'.');linesToPost.push({account_id:account.id,description:'Resumen importado · '+concept,debit:['cost_of_sales','expense','asset'].includes(type)?amount:0,credit:['income','liability','equity'].includes(type)?amount:0});}
      let d=linesToPost.reduce((s,l)=>s+l.debit,0),cr=linesToPost.reduce((s,l)=>s+l.credit,0);if(!linesToPost.length)throw new Error('El resumen financiero no contiene importes para importar.');if(Math.round(d*100)!==Math.round(cr*100)){const equity=accounts.find(a=>a.account_type==='equity'&&a.is_active);if(!equity)throw new Error('No existe una cuenta de patrimonio activa para cuadrar el resumen. No se modificó la contabilidad.');const difference=Math.round(Math.abs(d-cr)*100)/100;linesToPost.push({account_id:equity.id,description:'Ajuste de apertura del resumen financiero',debit:cr>d?difference:0,credit:d>cr?difference:0});d=linesToPost.reduce((s,l)=>s+l.debit,0);cr=linesToPost.reduce((s,l)=>s+l.credit,0);}if(Math.round(d*100)!==Math.round(cr*100))throw new Error('No fue posible cuadrar el resumen financiero.');
      const {error:e}=await supabase.rpc('create_accounting_journal',{p_store_id:store.id,p_journal_date:today(),p_description:'Importación de resumen financiero',p_reference:file.name,p_lines:linesToPost});if(e)throw e;setNotice('Resumen financiero importado como asiento contable.');await load();
    }catch(e){setError(e instanceof Error?e.message:'No se pudo importar el resumen.');}finally{setSaving(false);}
  };
  const exportInventory = () => exportCsv('inventario-whatsapp.csv',[['Producto','SKU','Categoría','Unidad','Costo','Precio','Existencias','IVA','Mínimo','Marca','Descripción'],...inventoryProducts.map(p=>[p.name,p.sku,p.category||'',p.unit,String(p.cost_price),String(p.price),String(p.stock_quantity??0),String(p.tax_rate),String(p.reorder_level),p.category_data?.brand||'',''])]);

  const exportJournal = () => {
    const journalRows = [['Fecha','Asiento','Descripción','Cuenta','Débito','Crédito','Moneda']];
    for (const entry of journals.filter((item) => item.currency === currentCurrency)) {
      for (const line of lines.filter((item) => item.journal_id === entry.id)) {
        const account = accounts.find((item) => item.id === line.account_id);
        journalRows.push([entry.journal_date, entry.id, entry.description, account ? account.account_code + ' ' + account.name : '', String(line.debit), String(line.credit), entry.currency]);
      }
    }
    exportCsv('libro-diario-whatsapp.csv', journalRows);
  };

  const exportFinancialSummary = () => {
    exportCsv('resumen-financiero-whatsapp.csv', [
      ['Informe','Concepto','Importe','Moneda'],
      ['Estado de resultados','Ingresos',totals.income.toFixed(2),currentCurrency],
      ['Estado de resultados','Costo de ventas',totals.costs.toFixed(2),currentCurrency],
      ['Estado de resultados','Gastos operativos',totals.expenses.toFixed(2),currentCurrency],
      ['Estado de resultados','Utilidad neta',totals.profit.toFixed(2),currentCurrency],
      ['Balance general','Activos',totals.assets.toFixed(2),currentCurrency],
      ['Balance general','Pasivos',totals.liabilities.toFixed(2),currentCurrency],
      ['Balance general','Patrimonio',totals.equity.toFixed(2),currentCurrency],
    ]);
  };

  const exportTrialBalance = () => {
    const journalIds = new Set(journals.filter((item) => item.currency === currentCurrency && item.status === 'posted').map((item) => item.id));
    const rows = [['Código','Cuenta','Tipo','Débitos','Créditos','Saldo']];
    for (const account of accounts) {
      const accountLines = lines.filter((line) => line.account_id === account.id && journalIds.has(line.journal_id));
      const debit = accountLines.reduce((sum,line) => sum + Number(line.debit),0);
      const credit = accountLines.reduce((sum,line) => sum + Number(line.credit),0);
      rows.push([account.account_code,account.name,account.account_type,debit.toFixed(2),credit.toFixed(2),(debit-credit).toFixed(2)]);
    }
    exportCsv('balance-comprobacion-whatsapp.csv',rows);
  };

  const nav = [
    ['overview','Resumen'],['expenses','Gastos'],['documents','Facturas y compras'],['contacts','Contactos'],['inventory','Inventario'],['bank','Flujo de caja'],['journal','Libro diario'],['accounts','Plan de cuentas'],['receivables','Por cobrar'],['closing','Cierres'],['reports','Informes'],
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
          <section className="rounded-xl border border-black/10 bg-white p-4"><h2 className="font-semibold">Últimos movimientos</h2><div className="mt-3 divide-y divide-black/10">{journals.slice().sort((a, b) => a.journal_date.localeCompare(b.journal_date) || a.reference.localeCompare(b.reference, undefined, { numeric: true, sensitivity: 'base' })).slice(-6).map((entry) => <div key={entry.id} className="flex justify-between gap-3 py-3 text-sm"><div className="min-w-0"><p className="font-medium">{entry.description}</p><p className="text-xs text-[#5C5B57]">{dateLabel(entry.journal_date)} · {entry.reference || entry.source_type}</p></div><strong className="shrink-0 tabular-nums">{money(entry.total_debit,entry.currency)}</strong></div>)}{journals.length === 0 && <p className="py-5 text-sm text-[#5C5B57]">Todavía no hay movimientos contabilizados.</p>}</div></section>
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
      {tab === 'documents' && <div className="space-y-4">
        <form onSubmit={saveDocument} className="grid gap-3 rounded-xl border border-black/10 bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
          <h2 className="font-semibold sm:col-span-2 xl:col-span-4">Emitir factura de venta o registrar factura de proveedor</h2>
          <label className="text-xs font-medium">Tipo<select value={documentForm.type} onChange={(e) => { const type=e.target.value; const product=inventoryProducts.find((item)=>item.id===documentForm.productId); setDocumentForm({...documentForm,type,unitPrice:String(type==='purchase_bill' ? product?.cost_price ?? 0 : product?.price ?? 0)}); }} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"><option value="sales_invoice">Factura de venta</option><option value="purchase_bill">Factura de proveedor</option></select></label>
          <label className="text-xs font-medium">Número de documento<input required value={documentForm.number} onChange={(e) => setDocumentForm({...documentForm,number:e.target.value})} placeholder="FAC-0001" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Fecha de emisión<input required type="date" value={documentForm.issueDate} onChange={(e) => setDocumentForm({...documentForm,issueDate:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Vencimiento<input type="date" value={documentForm.dueDate} onChange={(e) => setDocumentForm({...documentForm,dueDate:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium sm:col-span-2">Cliente / proveedor<select value={documentForm.contactId} onChange={(e) => setDocumentForm({...documentForm,contactId:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"><option value="">Sin contacto vinculado</option>{contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}</select></label>
          <label className="text-xs font-medium sm:col-span-2">Producto del inventario<select required value={documentForm.productId} onChange={(e) => { const product=inventoryProducts.find((item)=>item.id===e.target.value); setDocumentForm({...documentForm,productId:e.target.value,description:product?.name || '',unitPrice:String(documentForm.type==='purchase_bill' ? product?.cost_price ?? 0 : product?.price ?? 0),taxRate:String(product?.tax_rate ?? 0)}); }} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"><option value="">Seleccionar producto</option>{inventoryProducts.map((product)=><option key={product.id} value={product.id}>{product.name} · {product.sku || 'Sin SKU'}</option>)}</select></label>
          <label className="text-xs font-medium">Cantidad<input required type="number" min="1" step="1" value={documentForm.quantity} onChange={(e) => setDocumentForm({...documentForm,quantity:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Precio unitario {taxInclusive ? "(impuesto incluido)" : "(más impuesto)"}<input required type="number" min="0" step="0.01" value={documentForm.unitPrice} onChange={(e) => setDocumentForm({...documentForm,unitPrice:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Impuesto (%)<input type="number" min="0" max="100" step="0.0001" value={documentForm.taxRate} onChange={(e) => setDocumentForm({...documentForm,taxRate:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Notas<input value={documentForm.notes} onChange={(e) => setDocumentForm({...documentForm,notes:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <button disabled={saving} className="min-h-10 rounded-lg bg-[#1B5E3A] px-4 text-sm font-semibold text-white sm:col-span-2 xl:col-span-4">{saving ? 'Guardando…' : 'Guardar documento y contabilizar'}</button>
        </form>
        <section className="overflow-hidden rounded-xl border border-black/10 bg-white"><div className="border-b p-4"><h2 className="font-semibold">Facturas, compras y saldos</h2></div><div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-xs"><thead className="bg-neutral-50"><tr>{['Documento','Tipo','Fecha','Contacto','Total','Pendiente','Estado','Acción'].map((h) => <th key={h} className="px-3 py-3">{h}</th>)}</tr></thead><tbody>{documents.map((doc) => { const contact = contacts.find((item) => item.id === doc.contact_id); const due = Number(doc.total)-Number(doc.amount_paid); return <tr key={doc.id} className="border-t"><td className="px-3 py-3 font-medium">{doc.document_number}</td><td className="px-3 py-3">{doc.document_type === 'sales_invoice' ? 'Venta' : 'Compra'}</td><td className="px-3 py-3">{dateLabel(doc.issue_date)}</td><td className="px-3 py-3">{contact?.name || '—'}</td><td className="px-3 py-3">{money(doc.total,doc.currency)}</td><td className="px-3 py-3 font-semibold">{money(due,doc.currency)}</td><td className="px-3 py-3">{doc.status}</td><td className="px-3 py-3">{due > 0 ? <button type="button" onClick={() => { setSelectedDocumentId(doc.id); setPaymentForm({date:today(),method:'cash',cashAccount:accounts.find((a) => a.account_code==='1000')?.id || '',amount:due.toFixed(2),reference:'',notes:''}); }} className="rounded-md border px-3 py-2 font-semibold">Registrar {doc.document_type === 'sales_invoice' ? 'cobro' : 'pago'}</button> : null}<button type="button" onClick={() => printAccountingDocument(doc)} className="ml-1 rounded-md border px-3 py-2 font-semibold">Imprimir / PDF</button></td></tr>; })}</tbody></table>{documents.length===0 && <p className="p-5 text-sm text-[#5C5B57]">Todavía no has creado facturas ni registrado compras.</p>}</div></section>
        {selectedDocumentId && <form onSubmit={saveDocumentPayment} className="grid gap-3 rounded-xl border border-emerald-200 bg-white p-4 sm:grid-cols-3"><h3 className="font-semibold sm:col-span-3">Aplicar cobro / pago al documento seleccionado</h3><label className="text-xs font-medium">Fecha<input type="date" required value={paymentForm.date} onChange={(e) => setPaymentForm({...paymentForm,date:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">Importe<input type="number" required min="0.01" step="0.01" value={paymentForm.amount} onChange={(e) => setPaymentForm({...paymentForm,amount:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">Cuenta de caja/banco<select required value={paymentForm.cashAccount} onChange={(e) => setPaymentForm({...paymentForm,cashAccount:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm">{accounts.filter((a) => ['1000','1010'].includes(a.account_code)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label className="text-xs font-medium">Método<select value={paymentForm.method} onChange={(e) => setPaymentForm({...paymentForm,method:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"><option value="cash">Efectivo</option><option value="bank_transfer">Transferencia</option><option value="card">Tarjeta</option><option value="other">Otro</option></select></label><label className="text-xs font-medium">Referencia<input value={paymentForm.reference} onChange={(e) => setPaymentForm({...paymentForm,reference:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">Notas<input value={paymentForm.notes} onChange={(e) => setPaymentForm({...paymentForm,notes:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><div className="flex gap-2 sm:col-span-3"><button disabled={saving} className="min-h-10 rounded-lg bg-[#1B5E3A] px-4 text-sm font-semibold text-white">Confirmar movimiento</button><button type="button" onClick={() => setSelectedDocumentId('')} className="min-h-10 rounded-lg border px-4 text-sm">Cancelar</button></div></form>}
      </div>}
      {tab === 'contacts' && <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <form onSubmit={saveContact} className="space-y-3 rounded-xl border border-black/10 bg-white p-4"><h2 className="font-semibold">Nuevo cliente o proveedor</h2><label className="block text-xs font-medium">Tipo<select value={contactForm.type} onChange={(e) => setContactForm({...contactForm,type:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"><option value="customer">Cliente</option><option value="supplier">Proveedor</option><option value="both">Ambos</option></select></label><label className="block text-xs font-medium">Nombre<input required value={contactForm.name} onChange={(e) => setContactForm({...contactForm,name:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="block text-xs font-medium">Correo<input type="email" value={contactForm.email} onChange={(e) => setContactForm({...contactForm,email:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="block text-xs font-medium">Teléfono<input value={contactForm.phone} onChange={(e) => setContactForm({...contactForm,phone:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="block text-xs font-medium">Identificación fiscal<input value={contactForm.taxId} onChange={(e) => setContactForm({...contactForm,taxId:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><button disabled={saving} className="min-h-10 w-full rounded-lg bg-[#171716] px-4 text-sm font-semibold text-white">Guardar contacto</button></form>
        <section className="rounded-xl border border-black/10 bg-white p-4"><h2 className="font-semibold">Directorio de contactos</h2><div className="mt-3 divide-y">{contacts.map((contact) => <div key={contact.id} className="py-3"><p className="text-sm font-semibold">{contact.name}</p><p className="text-xs text-[#5C5B57]">{contact.contact_type} · {contact.email || 'Sin correo'} · {contact.phone || 'Sin teléfono'} · {contact.tax_id || 'Sin identificación fiscal'}</p></div>)}{contacts.length===0 && <p className="py-5 text-sm text-[#5C5B57]">Todavía no tienes contactos.</p>}</div></section>
      </div>}
      {tab === 'inventory' && <div className="space-y-4">
        <section className="flex flex-col gap-2 rounded-xl border border-emerald-900/10 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="font-semibold">Registrar producto escaneando su código</h2><p className="mt-1 text-xs text-[#5C5B57]">Escanea el código de barras, QR o SKU. Si no existe, el código se colocará automáticamente en el formulario para completar y guardar el producto.</p></div>
          <MobileBarcodeScanner onDetected={handleInventoryCodeScanned}/>
        </section>
        <form onSubmit={createInventoryProduct} className="grid gap-3 rounded-xl border border-emerald-900/10 bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
          <h2 className="font-semibold sm:col-span-2 xl:col-span-4">Agregar producto directamente al inventario contable</h2>
          <label className="text-xs font-medium">Nombre<input id="whatsshop-new-inventory-product-name" required value={newInventoryProduct.name} onChange={(e)=>setNewInventoryProduct({...newInventoryProduct,name:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Marca<input value={newInventoryProduct.brand} onChange={(e)=>setNewInventoryProduct({...newInventoryProduct,brand:e.target.value})} placeholder="Marca del producto" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <div className="text-xs font-medium">Categoría<select required value={newInventoryProduct.category} onChange={(e)=>setNewInventoryProduct({...newInventoryProduct,category:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"><option value="">Seleccionar categoría</option>{productCategories.map((category)=><option key={category.id} value={category.name}>{category.name}</option>)}</select><div className="mt-2 flex gap-2"><input value={newProductCategoryName} onChange={(e)=>setNewProductCategoryName(e.target.value)} placeholder="Nueva categoría" className="min-h-9 min-w-0 flex-1 rounded-lg border px-2 text-sm"/><button type="button" disabled={creatingProductCategory || !newProductCategoryName.trim()} onClick={()=>void createInventoryCategory()} className="rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white disabled:opacity-50">{creatingProductCategory?'Creando…':'Crear'}</button></div></div>
          <label className="text-xs font-medium">Código SKU / barras (manual)<input type="text" inputMode="text" autoComplete="off" autoCapitalize="none" spellCheck={false} value={newInventoryProduct.sku} onChange={(e)=>setNewInventoryProduct({...newInventoryProduct,sku:e.target.value})} placeholder="Escribe o pega el SKU" className="mt-1 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-base text-foreground placeholder:text-muted-foreground"/></label>
          <label className="text-xs font-medium sm:col-span-2">Descripción<input value={newInventoryProduct.description} onChange={(e)=>setNewInventoryProduct({...newInventoryProduct,description:e.target.value})} placeholder="Detalles del producto" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium sm:col-span-2">Fotografía del producto<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingProductImage} onChange={handleInventoryProductImage} className="mt-1 block min-h-10 w-full rounded-lg border px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-emerald-700 file:px-3 file:py-2 file:text-white"/>{uploadingProductImage ? <span className="mt-1 block text-emerald-700">Subiendo fotografía…</span> : newInventoryProduct.imageUrl ? <span className="mt-1 block text-emerald-700">Fotografía cargada correctamente.</span> : <span className="mt-1 block text-muted-foreground">Selecciona una imagen desde tu dispositivo (opcional).</span>}</label>
          <label className="text-xs font-medium">Unidad<input value={newInventoryProduct.unit} onChange={(e)=>setNewInventoryProduct({...newInventoryProduct,unit:e.target.value})} placeholder="unidad, kg, litro…" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Costo de compra (opcional)<input type="number" min="0" step="0.01" value={newInventoryProduct.cost} onChange={(e)=>setNewInventoryProduct({...newInventoryProduct,cost:e.target.value})} placeholder="Puedes dejarlo vacío" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Precio de venta<input required type="number" min="0" step="0.01" value={newInventoryProduct.price} onChange={(e)=>setNewInventoryProduct({...newInventoryProduct,price:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">IVA (%)<input type="number" min="0" max="100" step="0.01" value={newInventoryProduct.tax} onChange={(e)=>setNewInventoryProduct({...newInventoryProduct,tax:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Existencias iniciales<input type="number" min="0" step="1" value={newInventoryProduct.stock} onChange={(e)=>setNewInventoryProduct({...newInventoryProduct,stock:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <button disabled={saving || productCategories.length===0} className="min-h-10 rounded-lg bg-[#1B5E3A] px-4 text-sm font-semibold text-white sm:col-span-2 xl:col-span-4">{saving?'Guardando…':'Crear producto y sincronizar'}</button>
          {productCategories.length===0 && <p className="text-xs text-amber-700 sm:col-span-2 xl:col-span-4">Primero crea una categoría en el editor del catálogo.</p>}
        </form>
        <section className="rounded-xl border border-black/10 bg-white p-4">
          <h2 className="font-semibold">Inventario visual y búsqueda de productos</h2>
          <p className="mt-1 text-xs text-[#5C5B57]">Busca dinámicamente por nombre o SKU y filtra por fecha de registro. Cada resultado muestra su imagen y las unidades disponibles. Las compras y ajustes generan asientos automáticos y actualizan existencias.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_190px]"><label className="text-xs font-medium">Buscar por nombre o SKU<input type="search" inputMode="search" autoComplete="off" value={inventorySearch} onChange={(e) => setInventorySearch(e.target.value)} placeholder="Ej. llantas o WLA" className="mt-1 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-base text-foreground placeholder:text-muted-foreground" /></label><label className="text-xs font-medium">Fecha de registro<input type="date" value={inventoryDate} onChange={(e) => setInventoryDate(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm" /></label></div>
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[1120px] text-left text-xs"><thead className="bg-neutral-50"><tr>{['Producto','Marca','SKU','Existencia','Costo unitario','Precio de venta','Unidad','IVA','Mínimo','Acción'].map((h) => <th key={h} className="px-3 py-3">{h}</th>)}</tr></thead><tbody>{filteredInventoryProducts.map((product) => <tr key={product.id} className="border-t"><td className="px-3 py-3"><div className="flex items-center gap-3"><div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border bg-neutral-100">{product.image_url ? <img src={product.image_url} alt={product.name} loading="lazy" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-[10px] text-neutral-400">Sin foto</div>}</div><span className="font-medium">{product.name}</span></div></td><td className="px-3 py-3"><input aria-label="Marca del producto" value={costDrafts[product.id]?.brand ?? ''} onChange={(e) => setCostDrafts((current) => ({...current,[product.id]:{...current[product.id],brand:e.target.value}}))} placeholder="Marca" className="w-28 rounded-md border px-2 py-2"/></td><td className="px-3 py-3"><input aria-label={'Código SKU de ' + product.name} type="text" inputMode="text" autoComplete="off" autoCapitalize="none" spellCheck={false} value={costDrafts[product.id]?.sku ?? product.sku ?? ''} onChange={(e) => setCostDrafts((current) => ({...current,[product.id]:{...current[product.id],sku:e.target.value}}))} placeholder="Agregar SKU" className="w-36 min-h-10 rounded-md border border-input bg-background px-2 py-2 text-sm text-foreground placeholder:text-muted-foreground"/></td><td className="px-3 py-3"><input aria-label={'Existencias de ' + product.name} type="number" min="0" step="1" value={costDrafts[product.id]?.stock ?? ''} onChange={(e) => setCostDrafts((current) => ({...current,[product.id]:{...current[product.id],stock:e.target.value}}))} placeholder="Sin límite" className="w-24 min-h-10 rounded-md border bg-background px-2 py-2 text-sm"/></td><td className="px-3 py-3"><input aria-label="Costo unitario" type="number" min="0" step="0.01" value={costDrafts[product.id]?.cost ?? '0'} onChange={(e) => setCostDrafts((current) => ({...current,[product.id]:{...current[product.id],cost:e.target.value}}))} className="w-28 min-h-10 rounded-md border bg-background px-2 py-2 text-sm"/></td><td className="px-3 py-3"><input aria-label="Precio de venta" type="number" min="0" step="0.01" value={costDrafts[product.id]?.price ?? '0'} onChange={(e) => setCostDrafts((current) => ({...current,[product.id]:{...current[product.id],price:e.target.value}}))} className="w-28 min-h-10 rounded-md border bg-background px-2 py-2 text-sm"/></td><td className="px-3 py-3"><input aria-label="Unidad de inventario" value={costDrafts[product.id]?.unit ?? 'unidad'} onChange={(e) => setCostDrafts((current) => ({...current,[product.id]:{...current[product.id],unit:e.target.value}}))} className="w-24 min-h-10 rounded-md border bg-background px-2 py-2 text-sm"/></td><td className="px-3 py-3"><input aria-label="IVA del producto" type="number" min="0" max="100" step="0.01" value={costDrafts[product.id]?.tax ?? '0'} onChange={(e) => setCostDrafts((current) => ({...current,[product.id]:{...current[product.id],tax:e.target.value}}))} className="w-20 min-h-10 rounded-md border bg-background px-2 py-2 text-sm"/></td><td className="px-3 py-3"><input aria-label="Nivel mínimo" type="number" min="0" step="1" value={costDrafts[product.id]?.reorder ?? '0'} onChange={(e) => setCostDrafts((current) => ({...current,[product.id]:{...current[product.id],reorder:e.target.value}}))} className="w-20 rounded-md border px-2 py-2"/></td><td className="px-3 py-3"><div className="flex flex-wrap gap-2"><button type="button" disabled={saving} onClick={() => openInventoryProductEditor(product)} className="rounded-md border border-emerald-700 px-3 py-2 font-semibold text-emerald-800">Editar producto</button><button type="button" disabled={saving} onClick={() => void saveProductCost(product.id)} className="rounded-md border px-3 py-2 font-semibold">Guardar</button><button type="button" disabled={saving} onClick={() => void deleteInventoryProduct(product)} className="rounded-md border border-red-200 px-3 py-2 font-semibold text-red-700 hover:bg-red-50">Eliminar</button></div></td></tr>)}</tbody></table>{filteredInventoryProducts.length===0 && <p className="p-4 text-sm text-[#5C5B57]">{inventoryProducts.length===0 ? 'No hay productos en esta tienda.' : 'No se encontraron productos con esos criterios.'}</p>}</div>

          {editingInventoryProduct && <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="edit-inventory-product-title">
            <form onSubmit={saveInventoryProductDetails} className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:rounded-2xl sm:p-6">
              <div className="flex items-start justify-between gap-3"><div><h2 id="edit-inventory-product-title" className="text-lg font-bold text-slate-900">Editar producto del inventario</h2><p className="mt-1 text-xs text-slate-600">Edita aquí la información que también utiliza el catálogo y el POS.</p></div><button type="button" onClick={()=>setEditingInventoryProduct(null)} className="min-h-10 rounded-lg border px-3 text-sm">Cerrar</button></div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold">Nombre<input required value={inventoryProductDraft.name} onChange={e=>setInventoryProductDraft({...inventoryProductDraft,name:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm"/></label>
                <label className="text-xs font-semibold">Categoría<select required value={inventoryProductDraft.category} onChange={e=>setInventoryProductDraft({...inventoryProductDraft,category:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm">{productCategories.map(category=><option key={category.id} value={category.name}>{category.name}</option>)}</select></label>
                <label className="text-xs font-semibold">Precio de venta<input type="number" min="0" step="0.01" required value={inventoryProductDraft.price} onChange={e=>setInventoryProductDraft({...inventoryProductDraft,price:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm"/></label>
                <label className="text-xs font-semibold">SKU / código<input value={inventoryProductDraft.sku} onChange={e=>setInventoryProductDraft({...inventoryProductDraft,sku:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm"/></label>
                <label className="text-xs font-semibold sm:col-span-2">Descripción para el catálogo<textarea rows={3} value={inventoryProductDraft.description} onChange={e=>setInventoryProductDraft({...inventoryProductDraft,description:e.target.value})} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"/></label>
                <label className="text-xs font-semibold">Marca<input value={inventoryProductDraft.brand} onChange={e=>setInventoryProductDraft({...inventoryProductDraft,brand:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm"/></label>
                <label className="text-xs font-semibold">Unidad<input value={inventoryProductDraft.unit} onChange={e=>setInventoryProductDraft({...inventoryProductDraft,unit:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm"/></label>
                <label className="text-xs font-semibold">Costo unitario<input type="number" min="0" step="0.01" value={inventoryProductDraft.cost} onChange={e=>setInventoryProductDraft({...inventoryProductDraft,cost:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm"/></label>
                <label className="text-xs font-semibold">Existencias (vacío = sin límite)<input type="number" min="0" step="1" value={inventoryProductDraft.stock} onChange={e=>setInventoryProductDraft({...inventoryProductDraft,stock:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm"/></label>
                <label className="text-xs font-semibold">IVA (%)<input type="number" min="0" max="100" step="0.01" value={inventoryProductDraft.tax} onChange={e=>setInventoryProductDraft({...inventoryProductDraft,tax:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm"/></label>
                <label className="text-xs font-semibold">Nivel mínimo<input type="number" min="0" step="1" value={inventoryProductDraft.reorder} onChange={e=>setInventoryProductDraft({...inventoryProductDraft,reorder:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm"/></label>
                <div className="sm:col-span-2"><label className="text-xs font-semibold">Fotografía del producto<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingEditProductImage} onChange={handleEditInventoryProductImage} className="mt-1 block min-h-11 w-full rounded-lg border px-3 py-2 text-sm"/></label>{inventoryProductDraft.imageUrl&&<div className="mt-2 flex items-center gap-3"><img src={inventoryProductDraft.imageUrl} alt="Vista previa" className="h-20 w-20 rounded-lg border object-cover"/><button type="button" onClick={()=>setInventoryProductDraft({...inventoryProductDraft,imageUrl:''})} className="text-xs font-semibold text-red-700">Quitar imagen</button></div>}{uploadingEditProductImage&&<p className="mt-1 text-xs text-emerald-700">Subiendo imagen…</p>}</div>
              </div>
              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={()=>setEditingInventoryProduct(null)} className="min-h-11 rounded-lg border px-4 text-sm font-semibold">Cancelar</button><button type="submit" disabled={saving||uploadingEditProductImage} className="min-h-11 rounded-lg bg-[#1B5E3A] px-5 text-sm font-semibold text-white disabled:opacity-50">{saving?'Guardando…':'Guardar cambios'}</button></div>
            </form>
          </div>}
        </section>
        <form onSubmit={saveInventoryMovement} className="grid gap-3 rounded-xl border border-black/10 bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
          <h3 className="font-semibold sm:col-span-2 xl:col-span-4">Registrar compra o ajuste de existencias</h3>
          <label className="text-xs font-medium">Producto<select required value={inventoryForm.productId} onChange={(e) => setInventoryForm({...inventoryForm,productId:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm">{inventoryProducts.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label>
          <label className="text-xs font-medium">Movimiento<select value={inventoryForm.type} onChange={(e) => setInventoryForm({...inventoryForm,type:e.target.value,offsetAccount:''})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"><option value="purchase">Compra / entrada</option><option value="adjustment_in">Ajuste positivo</option><option value="adjustment_out">Merma / ajuste negativo</option></select></label>
          <label className="text-xs font-medium">Cantidad<input required type="number" min="1" step="1" value={inventoryForm.quantity} onChange={(e) => setInventoryForm({...inventoryForm,quantity:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Costo unitario<input required type="number" min="0" step="0.01" value={inventoryForm.unitCost} onChange={(e) => setInventoryForm({...inventoryForm,unitCost:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Contrapartida<select required value={inventoryForm.offsetAccount} onChange={(e) => setInventoryForm({...inventoryForm,offsetAccount:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"><option value="">Seleccionar cuenta</option>{accounts.filter((a) => a.is_active && (inventoryForm.type==='purchase' ? ['1000','1010','2000'].includes(a.account_code) : inventoryForm.type==='adjustment_in' ? ['income','equity'].includes(a.account_type) : ['expense','cost_of_sales'].includes(a.account_type))).map((a) => <option key={a.id} value={a.id}>{a.account_code} · {a.name}</option>)}</select></label>
          <label className="text-xs font-medium">Fecha<input type="date" required value={inventoryForm.date} onChange={(e) => setInventoryForm({...inventoryForm,date:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Referencia<input value={inventoryForm.reference} onChange={(e) => setInventoryForm({...inventoryForm,reference:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <label className="text-xs font-medium">Notas<input value={inventoryForm.notes} onChange={(e) => setInventoryForm({...inventoryForm,notes:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label>
          <button disabled={saving || inventoryProducts.length===0} className="min-h-10 rounded-lg bg-[#1B5E3A] px-4 text-sm font-semibold text-white sm:col-span-2 xl:col-span-4">{saving ? 'Guardando…' : 'Registrar movimiento y contabilizar'}</button>
        </form>
        <section className="rounded-xl border border-black/10 bg-white p-4"><h3 className="font-semibold">Movimientos recientes de inventario</h3><div className="mt-3 divide-y">{inventoryMovements.map((m) => <div key={m.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><div><p className="font-medium">{inventoryProducts.find((p) => p.id===m.product_id)?.name || (m.movement_type==='sale' ? 'Costo de artículos vendidos' : 'Producto')}</p><p className="text-xs text-[#5C5B57]">{dateLabel(m.movement_date)} · {m.movement_type} · {m.reference || 'Sin referencia'}</p></div><span className="font-semibold">{m.quantity} unidades · {money(m.total_cost,currentCurrency)}</span></div>)}{inventoryMovements.length===0 && <p className="py-4 text-sm text-[#5C5B57]">No hay movimientos de inventario.</p>}</div></section>
      </div>}
      {tab === 'bank' && <div className="space-y-4">
        {(() => {
          const cashBankParents = new Set(accounts.filter((account)=>['1000','1010'].includes(account.account_code)).map((account)=>account.id));
          const cashAccountIds = new Set(accounts.filter((account)=>account.account_type==='asset' && (cashBankParents.has(account.id) || cashBankParents.has(account.parent_account_id || ''))).map((account)=>account.id));
          const posted = new Map(journals.filter((entry)=>entry.status==='posted' && entry.currency===currentCurrency).map((entry)=>[entry.id,entry]));
          const entries = lines.filter((line)=>cashAccountIds.has(line.account_id) && posted.has(line.journal_id)).map((line)=>({line,journal:posted.get(line.journal_id)!})).sort((a,b)=>a.journal.journal_date.localeCompare(b.journal.journal_date) || a.journal.id.localeCompare(b.journal.id));
          const inflows=entries.reduce((sum,item)=>sum+Number(item.line.debit),0);
          const outflows=entries.reduce((sum,item)=>sum+Number(item.line.credit),0);
          const closing=inflows-outflows;
          return <>
            <div className="grid gap-3 sm:grid-cols-3">
              <section className="rounded-xl border bg-white p-4"><p className="text-xs text-[#5C5B57]">Entradas de efectivo y bancos</p><p className="mt-2 text-xl font-semibold">{money(inflows,currentCurrency)}</p></section>
              <section className="rounded-xl border bg-white p-4"><p className="text-xs text-[#5C5B57]">Salidas de efectivo y bancos</p><p className="mt-2 text-xl font-semibold">{money(outflows,currentCurrency)}</p></section>
              <section className="rounded-xl border bg-white p-4"><p className="text-xs text-[#5C5B57]">Flujo neto acumulado</p><p className="mt-2 text-xl font-semibold">{money(closing,currentCurrency)}</p></section>
            </div>
            <section className="overflow-hidden rounded-xl border bg-white">
              <div className="border-b p-4"><h2 className="font-semibold">Flujo de caja actualizado</h2><p className="mt-1 text-xs text-[#5C5B57]">Se alimenta de cada asiento contabilizado: ventas POS, cobros, pagos a proveedores, compras pagadas y gastos. Las facturas a crédito aparecen en caja cuando se registra su pago o cobro.</p></div>
              <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead className="bg-neutral-50"><tr>{['Fecha','Movimiento','Cuenta','Referencia','Entrada','Salida','Saldo acumulado'].map((h)=><th key={h} className="px-3 py-3">{h}</th>)}</tr></thead><tbody>
                {entries.map((item,index)=>{const account=accounts.find((a)=>a.id===item.line.account_id);const balance=entries.slice(0,index+1).reduce((sum,row)=>sum+Number(row.line.debit)-Number(row.line.credit),0);return <tr key={item.line.id} className="border-t"><td className="px-3 py-3">{dateLabel(item.journal.journal_date)}</td><td className="px-3 py-3 font-medium">{item.journal.description}</td><td className="px-3 py-3">{account?.name || 'Caja / banco'}</td><td className="px-3 py-3">{item.journal.reference || '—'}</td><td className="px-3 py-3">{Number(item.line.debit)>0 ? money(item.line.debit,currentCurrency) : '—'}</td><td className="px-3 py-3">{Number(item.line.credit)>0 ? money(item.line.credit,currentCurrency) : '—'}</td><td className="px-3 py-3 font-semibold">{money(balance,currentCurrency)}</td></tr>;})}
                {entries.length===0 && <tr><td colSpan={7} className="p-6 text-center text-sm text-[#5C5B57]">Aún no hay movimientos de caja o bancos contabilizados.</td></tr>}
              </tbody></table></div>
            </section>
          </>;
        })()}
      </div>}
      {tab === 'journal' && <div className="space-y-4">
        <form onSubmit={saveManualJournal} className="space-y-3 rounded-xl border border-black/10 bg-white p-4">
          <div><h2 className="font-semibold">Nuevo asiento contable manual</h2><p className="text-xs text-[#5C5B57]">Para saldos iniciales, ajustes, transferencias y otros movimientos. El sistema no permite guardar un asiento descuadrado.</p></div>
          <div className="grid gap-2 sm:grid-cols-3"><label className="text-xs font-medium">Fecha<input type="date" required value={manualJournal.date} onChange={(e) => setManualJournal({...manualJournal,date:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium sm:col-span-2">Descripción<input required value={manualJournal.description} onChange={(e) => setManualJournal({...manualJournal,description:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium sm:col-span-3">Referencia<input value={manualJournal.reference} onChange={(e) => setManualJournal({...manualJournal,reference:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label></div>
          <div className="space-y-2">{manualJournal.lines.map((line,index) => <div key={index} className="grid gap-2 rounded-lg bg-neutral-50 p-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_130px_130px_auto]"><label className="text-xs font-medium">Cuenta<select required value={line.accountId} onChange={(e) => setManualJournal((current) => ({...current,lines:current.lines.map((item,i) => i===index ? {...item,accountId:e.target.value} : item)}))} className="mt-1 min-h-10 w-full rounded-lg border px-2 text-sm"><option value="">Seleccionar cuenta</option>{accounts.filter((a) => a.is_active).map((a) => <option key={a.id} value={a.id}>{a.account_code} · {a.name}</option>)}</select></label><label className="text-xs font-medium">Detalle<input value={line.description} onChange={(e) => setManualJournal((current) => ({...current,lines:current.lines.map((item,i) => i===index ? {...item,description:e.target.value} : item)}))} className="mt-1 min-h-10 w-full rounded-lg border px-2 text-sm"/></label><label className="text-xs font-medium">Débito<input type="number" min="0" step="0.01" value={line.debit} onChange={(e) => setManualJournal((current) => ({...current,lines:current.lines.map((item,i) => i===index ? {...item,debit:e.target.value,credit:e.target.value ? '' : item.credit} : item)}))} className="mt-1 min-h-10 w-full rounded-lg border px-2 text-sm"/></label><label className="text-xs font-medium">Crédito<input type="number" min="0" step="0.01" value={line.credit} onChange={(e) => setManualJournal((current) => ({...current,lines:current.lines.map((item,i) => i===index ? {...item,credit:e.target.value,debit:e.target.value ? '' : item.debit} : item)}))} className="mt-1 min-h-10 w-full rounded-lg border px-2 text-sm"/></label><div className="flex items-end"><button type="button" disabled={manualJournal.lines.length<=2} onClick={() => setManualJournal((current) => ({...current,lines:current.lines.filter((_,i) => i!==index)}))} className="min-h-10 rounded-lg border px-3 text-xs disabled:opacity-40">Quitar</button></div></div>)}</div>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setManualJournal((current) => ({...current,lines:[...current.lines,{accountId:'',description:'',debit:'',credit:''}]}))} className="min-h-10 rounded-lg border px-3 text-xs font-semibold">Agregar línea</button><button disabled={saving} className="min-h-10 rounded-lg bg-[#1B5E3A] px-4 text-sm font-semibold text-white">Guardar asiento balanceado</button></div>
        </form>
        <section className="overflow-hidden rounded-xl border border-black/10 bg-white"><div className="border-b p-4"><h2 className="font-semibold">Libro diario · Partida doble</h2><p className="text-xs text-[#5C5B57]">Los asientos contabilizados son inmutables; las correcciones se hacen con una reversión.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[820px] text-left text-xs"><thead className="bg-neutral-50"><tr>{['Fecha','Descripción','Origen','Referencia','Débito','Crédito','Estado','Acción'].map((h) => <th key={h} className="px-3 py-3 font-semibold">{h}</th>)}</tr></thead><tbody>{journals.map((entry) => { const hasReversal=journals.some((j) => j.source_type==='reversal' && j.source_id===entry.id); return <tr key={entry.id} className="border-t"><td className="px-3 py-3">{dateLabel(entry.journal_date)}</td><td className="px-3 py-3 font-medium">{entry.description}</td><td className="px-3 py-3">{entry.source_type}</td><td className="px-3 py-3">{entry.reference || '—'}</td><td className="px-3 py-3 tabular-nums">{money(entry.total_debit,entry.currency)}</td><td className="px-3 py-3 tabular-nums">{money(entry.total_credit,entry.currency)}</td><td className="px-3 py-3">{entry.status}</td><td className="px-3 py-3">{hasReversal ? 'Reversado' : entry.status==='posted' && entry.source_type!=='reversal' && entry.description!=='Cierre de resultados del período' ? <button type="button" disabled={saving} onClick={() => void reverseJournal(entry)} className="rounded-md border px-3 py-2 font-semibold">Reversar</button> : '—'}</td></tr>; })}</tbody></table></div></section>
      </div>}
      {tab === 'accounts' && <div className="space-y-4">
        <form onSubmit={saveAccount} className="grid gap-2 rounded-xl border border-black/10 bg-white p-4 sm:grid-cols-2 xl:grid-cols-5"><input required placeholder="Código (ej. 6040)" value={newAccount.code} onChange={(e) => setNewAccount({...newAccount,code:e.target.value})} className="min-h-10 rounded-lg border px-3 text-sm"/><input required placeholder="Nombre de cuenta o subcuenta" value={newAccount.name} onChange={(e) => setNewAccount({...newAccount,name:e.target.value})} className="min-h-10 rounded-lg border px-3 text-sm"/><select value={newAccount.parentId} onChange={(e) => {const parent=accounts.find((a)=>a.id===e.target.value);setNewAccount({...newAccount,parentId:e.target.value,type:parent?.account_type || newAccount.type});}} className="min-h-10 rounded-lg border px-3 text-sm"><option value="">Cuenta principal</option>{accounts.filter((a)=>a.is_active).map((a)=><option key={a.id} value={a.id}>{a.account_code} · {a.name}</option>)}</select><select value={newAccount.type} onChange={(e) => setNewAccount({...newAccount,type:e.target.value})} disabled={Boolean(newAccount.parentId)} className="min-h-10 rounded-lg border px-3 text-sm"><option value="asset">Activo</option><option value="liability">Pasivo</option><option value="equity">Patrimonio</option><option value="income">Ingreso</option><option value="cost_of_sales">Costo de ventas</option><option value="expense">Gasto</option></select><button disabled={saving} className="min-h-10 rounded-lg bg-[#171716] px-3 text-sm font-semibold text-white">Agregar cuenta</button></form>
        <section className="overflow-hidden rounded-xl border border-black/10 bg-white"><div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead className="bg-neutral-50"><tr>{['Código','Cuenta','Tipo','Saldo normal','Clase'].map((h) => <th key={h} className="px-3 py-3">{h}</th>)}</tr></thead><tbody>{accounts.map((account) => <tr key={account.id} className="border-t"><td className="px-3 py-3 font-mono">{account.account_code}</td><td className="px-3 py-3 font-medium">{account.parent_account_id ? '↳ ' : ''}{account.name}</td><td className="px-3 py-3">{accountTypeLabel(account.account_type)}</td><td className="px-3 py-3">{normalBalanceLabel(account.normal_balance)}</td><td className="px-3 py-3">{account.is_system ? 'Sistema' : <button type="button" onClick={async()=>{const name=window.prompt('Nuevo nombre de la cuenta',account.name);if(!name?.trim())return;setSaving(true);setError('');try{const {error}=await supabase.from('accounting_accounts').update({name:name.trim()}).eq('id',account.id).eq('store_id',store.id);if(error)throw error;setNotice('Subcuenta actualizada.');await load();}catch(cause){setError(cause instanceof Error?cause.message:'No se pudo actualizar la cuenta.');}finally{setSaving(false);}}} className="rounded-md border px-2 py-1">Editar</button>}</td></tr>)}</tbody></table></div></section>
      </div>}
      {tab === 'receivables' && <section className="overflow-hidden rounded-xl border border-black/10 bg-white"><div className="border-b p-4"><h2 className="font-semibold">Pedidos pendientes de cobro</h2><p className="text-xs text-[#5C5B57]">Pedidos no cancelados ni entregados que todavía no figuran como pago verificado.</p></div><div className="divide-y">{pendingOrders.map((order) => <div key={order.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"><div><p className="font-medium">Pedido #{order.id.slice(-8).toUpperCase()} · {order.customerName}</p><p className="text-xs text-[#5C5B57]">{dateLabel(String(order.createdAt || '').slice(0,10))} · {order.paymentMethod || 'Pago por coordinar'} · {order.paymentStatus || 'Pendiente'}</p></div><strong>{money(order.totalAmount,order.currency)}</strong></div>)}{pendingOrders.length === 0 && <p className="p-5 text-sm text-[#5C5B57]">No hay pedidos pendientes de cobro.</p>}</div></section>}
      {tab === 'closing' && <div className="space-y-4">
        <section className="rounded-xl border border-black/10 bg-white p-4">
          <h2 className="font-semibold">Cerrar período contable</h2>
          <p className="mt-1 text-xs text-[#5C5B57]">Registra el cierre del rango seleccionado. El sistema genera el asiento de cierre y bloquea nuevos movimientos dentro del período.</p>
          <form onSubmit={closePeriod} className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium">Desde
              <input type="date" required value={periodForm.start} max={periodForm.end} onChange={(e) => setPeriodForm((current) => ({...current,start:e.target.value}))} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/>
            </label>
            <label className="text-xs font-medium">Hasta
              <input type="date" required value={periodForm.end} min={periodForm.start} max={today()} onChange={(e) => setPeriodForm((current) => ({...current,end:e.target.value}))} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/>
            </label>
            <button type="submit" disabled={saving || !periodForm.start || !periodForm.end || periodForm.start > periodForm.end || periodForm.end > today()} className="min-h-10 rounded-lg bg-[#1B5E3A] px-4 text-sm font-semibold text-white disabled:opacity-50 sm:col-span-2">{saving ? 'Procesando cierre…' : 'Ejecutar cierre del período'}</button>
          </form>
        </section>
        <section className="overflow-hidden rounded-xl border border-black/10 bg-white">
          <div className="border-b p-4"><h2 className="font-semibold">Historial de cierres contables</h2><p className="mt-1 text-xs text-[#5C5B57]">Cierres registrados para esta tienda, del más reciente al más antiguo.</p></div>
          {periodClosures.length > 0 ? <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs">
            <thead className="bg-neutral-50"><tr>{['Período desde','Período hasta','Fecha de cierre','Estado'].map((heading) => <th key={heading} className="px-3 py-3 font-semibold">{heading}</th>)}</tr></thead>
            <tbody>{periodClosures.slice().sort((a,b) => b.closed_at.localeCompare(a.closed_at) || b.id.localeCompare(a.id)).map((closure) => <tr key={closure.id} className="border-t">
              <td className="px-3 py-3">{dateLabel(closure.period_start)}</td>
              <td className="px-3 py-3">{dateLabel(closure.period_end)}</td>
              <td className="px-3 py-3">{closure.closed_at ? new Date(closure.closed_at).toLocaleString() : '—'}</td>
              <td className="px-3 py-3"><span className="rounded-full bg-emerald-50 px-2 py-1 font-semibold text-emerald-800">Cerrado</span></td>
            </tr>)}</tbody>
          </table></div> : <div className="p-6 text-center"><p className="text-sm font-medium">Todavía no hay cierres contables registrados.</p><p className="mt-1 text-xs text-[#5C5B57]">Cuando ejecutes el primer cierre, aparecerá aquí con su período y fecha de registro.</p></div>}
        </section>
      </div>}
      {tab === 'reports' && <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Informes financieros</h2><div className="flex flex-wrap gap-2"><button type="button" onClick={exportInventory} className="min-h-10 rounded-lg border px-3 text-xs font-semibold">Exportar inventario CSV</button><button type="button" onClick={exportJournal} className="min-h-10 rounded-lg border px-3 text-xs font-semibold">Exportar libro diario CSV</button><button type="button" onClick={exportTrialBalance} className="min-h-10 rounded-lg border px-3 text-xs font-semibold">Exportar balance de comprobación</button><button type="button" onClick={exportFinancialSummary} className="min-h-10 rounded-lg border px-3 text-xs font-semibold">Exportar resumen financiero</button><select value={period} onChange={(e) => setPeriod(e.target.value as typeof period)} className="min-h-10 rounded-lg border bg-white px-3 text-sm"><option value="month">Mes actual</option><option value="quarter">Trimestre actual</option><option value="year">Año actual</option><option value="custom">Rango personalizado</option><option value="all">Todo el historial</option></select></div></div>
        <section className="grid gap-3 rounded-xl border border-black/10 bg-white p-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><h3 className="font-semibold">Importar información al sistema contable</h3><p className="mt-1 text-xs text-[#5C5B57]">Selecciona un botón para elegir el archivo CSV UTF-8 que deseas importar. Los asientos se validan antes de registrarse y los balances deben cuadrar.</p></div>
          <label className="flex cursor-pointer flex-col gap-2 rounded-lg border border-dashed border-[#1B5E3A]/40 bg-[#F4F8F5] p-3 text-xs font-semibold text-[#174B30] transition hover:border-[#1B5E3A] hover:bg-[#EAF3ED] focus-within:ring-2 focus-within:ring-[#1B5E3A]">
            <span className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#1B5E3A] px-4 text-center text-sm font-semibold text-white shadow-sm"><span aria-hidden="true">↑</span> Importar inventario CSV</span>
            <span className="text-center font-normal text-[#5C5B57]">Seleccionar archivo de inventario</span>
            <input type="file" accept=".csv,text/csv" onChange={importInventoryFile} disabled={saving} className="sr-only"/>
          </label>
          <label className="flex cursor-pointer flex-col gap-2 rounded-lg border border-dashed border-[#1B5E3A]/40 bg-[#F4F8F5] p-3 text-xs font-semibold text-[#174B30] transition hover:border-[#1B5E3A] hover:bg-[#EAF3ED] focus-within:ring-2 focus-within:ring-[#1B5E3A]">
            <span className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#1B5E3A] px-4 text-center text-sm font-semibold text-white shadow-sm"><span aria-hidden="true">↑</span> Importar libro diario CSV</span>
            <span className="text-center font-normal text-[#5C5B57]">Seleccionar archivo del libro diario</span>
            <input type="file" accept=".csv,text/csv" onChange={importJournalFile} disabled={saving} className="sr-only"/>
          </label>
          <label className="flex cursor-pointer flex-col gap-2 rounded-lg border border-dashed border-[#1B5E3A]/40 bg-[#F4F8F5] p-3 text-xs font-semibold text-[#174B30] transition hover:border-[#1B5E3A] hover:bg-[#EAF3ED] focus-within:ring-2 focus-within:ring-[#1B5E3A]">
            <span className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#1B5E3A] px-4 text-center text-sm font-semibold text-white shadow-sm"><span aria-hidden="true">↑</span> Importar balance de comprobación CSV</span>
            <span className="text-center font-normal text-[#5C5B57]">Seleccionar archivo del balance</span>
            <input type="file" accept=".csv,text/csv" onChange={importTrialBalanceFile} disabled={saving} className="sr-only"/>
          </label>
          <label className="flex cursor-pointer flex-col gap-2 rounded-lg border border-dashed border-[#1B5E3A]/40 bg-[#F4F8F5] p-3 text-xs font-semibold text-[#174B30] transition hover:border-[#1B5E3A] hover:bg-[#EAF3ED] focus-within:ring-2 focus-within:ring-[#1B5E3A]">
            <span className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#1B5E3A] px-4 text-center text-sm font-semibold text-white shadow-sm"><span aria-hidden="true">↑</span> Importar resumen financiero CSV</span>
            <span className="text-center font-normal text-[#5C5B57]">Seleccionar archivo del resumen</span>
            <input type="file" accept=".csv,text/csv" onChange={importFinancialSummaryFile} disabled={saving} className="sr-only"/>
          </label>
          <p className="text-xs text-[#5C5B57] sm:col-span-2">Los SKU existentes se actualizan; los nuevos se crean. Los informes contables se importan como asientos, sin borrar movimientos previos.</p>
        </section>
        {period === 'custom' && <div className="grid gap-2 rounded-lg border bg-white p-3 sm:grid-cols-2"><label className="text-xs font-medium">Desde<input type="date" value={reportRange.start} onChange={(e) => setReportRange({...reportRange,start:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">Hasta<input type="date" value={reportRange.end} onChange={(e) => setReportRange({...reportRange,end:e.target.value})} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label></div>}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[['Ingresos',totals.income],['Costo de ventas',totals.costs],['Gastos operativos',totals.expenses],['Utilidad neta',totals.profit]].map(([label,value]) => <div key={String(label)} className="rounded-xl border bg-white p-4"><p className="text-xs text-[#5C5B57]">{label}</p><p className="mt-2 text-lg font-semibold">{money(Number(value),currentCurrency)}</p></div>)}</div>
        <section className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Estado de resultados</h3><dl className="mt-3 space-y-3 text-sm">{[['Ingresos operativos',totals.income],['(-) Costo de ventas',-totals.costs],['(-) Gastos operativos',-totals.expenses],['Utilidad / pérdida neta',totals.profit]].map(([label,value]) => <div key={String(label)} className="flex justify-between gap-3 border-b pb-2"><dt>{label}</dt><dd className="font-semibold tabular-nums">{money(Number(value),currentCurrency)}</dd></div>)}</dl></section>
        <section className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Balance de comprobación</h3><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs"><thead className="bg-neutral-50"><tr>{['Código','Cuenta','Débitos','Créditos','Saldo'].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead><tbody>{accounts.map((account) => { const ids=new Set(journals.filter((j) => j.currency===currentCurrency && j.status==='posted').map((j) => j.id)); const rows=lines.filter((line) => line.account_id===account.id && ids.has(line.journal_id)); const debit=rows.reduce((sum,line) => sum+Number(line.debit),0); const credit=rows.reduce((sum,line) => sum+Number(line.credit),0); return <tr key={account.id} className="border-t"><td className="px-2 py-2">{account.account_code}</td><td className="px-2 py-2">{account.name}</td><td className="px-2 py-2">{money(debit,currentCurrency)}</td><td className="px-2 py-2">{money(credit,currentCurrency)}</td><td className="px-2 py-2 font-semibold">{money(debit-credit,currentCurrency)}</td></tr>; })}</tbody></table></div></section><section className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Balance general resumido</h3><dl className="mt-3 grid gap-3 sm:grid-cols-3 text-sm">{[['Activos',totals.assets],['Pasivos',totals.liabilities],['Patrimonio registrado',totals.equity]].map(([label,value]) => <div key={String(label)}><dt className="text-xs text-[#5C5B57]">{label}</dt><dd className="mt-1 font-semibold">{money(Number(value),currentCurrency)}</dd></div>)}</dl><p className="mt-3 text-xs text-[#5C5B57]">Los informes se calculan a partir de los asientos contabilizados y de la moneda configurada para la tienda.</p></section>
        <form onSubmit={saveSettings} className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2"><h3 className="font-semibold sm:col-span-2">Configuración contable y fiscal</h3><label className="text-xs font-medium">Moneda ISO 4217<input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase().slice(0,3))} maxLength={3} required className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">Nombre del impuesto<input value={taxName} onChange={(e) => setTaxName(e.target.value)} placeholder="IVA / impuesto local" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">País fiscal (código ISO)<input value={fiscalCountry} onChange={(e) => setFiscalCountry(e.target.value.toUpperCase().slice(0,2))} maxLength={2} placeholder="NI, US, MX…" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">Razón social / nombre legal<input value={legalName} onChange={(e) => setLegalName(e.target.value)} placeholder="Nombre registrado del comercio" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">Identificación tributaria<input value={businessTaxId} onChange={(e) => setBusinessTaxId(e.target.value)} placeholder="RUC / NIF / VAT ID…" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">Régimen fiscal<input value={taxRegime} onChange={(e) => setTaxRegime(e.target.value)} placeholder="Régimen o categoría fiscal" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium sm:col-span-2">Dirección fiscal<input value={businessAddress} onChange={(e) => setBusinessAddress(e.target.value)} placeholder="Dirección registrada" className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="flex items-center gap-2 text-xs font-medium sm:col-span-2"><input type="checkbox" checked={taxInclusive} onChange={(e) => setTaxInclusive(e.target.checked)} className="h-4 w-4"/> Los precios de venta y compra ingresados ya incluyen el impuesto; el IVA se separa automáticamente en las facturas</label><label className="text-xs font-medium">Tasa fiscal (%)<input type="number" min="0" max="100" step="0.0001" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><label className="text-xs font-medium">Prefijo de facturas<input value={invoicePrefix} onChange={(e) => setInvoicePrefix(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border px-3 text-sm"/></label><button disabled={saving} className="min-h-10 rounded-lg bg-[#171716] px-4 text-sm font-semibold text-white sm:col-span-2">Guardar configuración</button></form>
      </div>}
    </>}
  </div>;
}
