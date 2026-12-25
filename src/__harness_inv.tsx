// TEMPORARY browser-check harness. Deleted after the check; never imported by the app.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './dashboard-theme.css';
import { AccountingDashboard } from './components/AccountingDashboard';
import { StudioEditor } from './components/StudioEditor';
import { getPlanLimits, getProductRecord, recordToCatalogProduct, storeToCatalogConfig, upsertProductRecord } from './lib/catalogService';
import type { CatalogProduct, ProductRecord, StoreRecord, StoreSettingsRecord, UserProfile, CategoryRecord } from './types/catalog';

const store = { id: 'store-1', ownerUid: 'owner-1', storeName: 'Tienda Demo', slug: 'tienda-demo', countryCode: 'NI', whatsappNumber: '50588888888', tagline: '', storeCategory: 'tienda', logoUrl: '', published: new URLSearchParams(location.search).get('unpublished') !== '1', status: 'active', plan: 'free' } as unknown as StoreRecord;
const settings = { storeId: 'store-1', ownerUid: 'owner-1', currency: 'NIO' } as unknown as StoreSettingsRecord;
const profile = { uid: 'owner-1', email: 'o@x.test', ownerName: 'Dueña', countryCode: 'NI', whatsappNumber: '', whatsappVerified: true, plan: 'free', status: 'active', storageUsedBytes: 0 } as UserProfile;
const categories: CategoryRecord[] = [
  { id: 'c1', storeId: 'store-1', ownerUid: 'owner-1', isPublic: true, name: 'Bebidas', sortOrder: 0 },
  { id: 'c2', storeId: 'store-1', ownerUid: 'owner-1', isPublic: true, name: 'Postres', sortOrder: 1 },
] as CategoryRecord[];

function Harness() {
  const [records, setRecords] = useState<ProductRecord[]>([]);
  const [editId, setEditId] = useState('');
  const [entry, setEntry] = useState({ tab: 'inventory' as const, notice: '' });
  const back = (notice = '') => { setEditId(''); setEntry({ tab: 'inventory', notice }); };
  if (editId) return <StudioEditor store={store} profile={profile} config={storeToCatalogConfig(store, settings)} products={records.map(recordToCatalogProduct)} categories={categories}
    planLimits={getPlanLimits('free')} saveStatus="idle" initialTab="products" allowAdvanced={false} onUpdateConfig={() => {}}
    onSaveProduct={async (product: CatalogProduct, isNew: boolean) => { const saved = await upsertProductRecord(store, product, isNew); setRecords((c) => c.map((r) => r.id === saved.id ? saved : r)); }}
    onToggleProductPublication={async () => {}} onDeleteProduct={async () => {}} onDuplicateProduct={async () => {}} onImportProducts={async () => {}} onApplyCsvProducts={async () => {}}
    onSaveCategory={async () => {}} onDeleteCategory={async () => {}} onStorageAdded={() => {}} onExportStoreJson={() => {}} onImportStoreJson={async () => {}} onOpenPublicStore={() => {}}
    onExitStudio={() => back()} focusProductId={editId}
    onFocusSaved={(product, published) => back(`«${product.name}» se guardó correctamente. ${published ? 'Está publicado en la tienda con los datos actualizados.' : 'Queda solo en inventario / POS, sin publicar en la tienda.'}`)} />;
  return <div className="p-4"><AccountingDashboard store={store} settings={settings} orders={[]} isPlatformAdmin onExit={() => {}} initialTab={entry.tab} initialNotice={entry.notice}
    onEditProduct={async (id) => { const fresh = await getProductRecord(store, id); if (!fresh) throw new Error('Este producto ya no existe en el inventario de esta tienda.'); setRecords((c) => c.some((r) => r.id === id) ? c.map((r) => r.id === id ? fresh : r) : [fresh, ...c]); setEditId(id); }} /></div>;
}
createRoot(document.getElementById('root')!).render(<Harness />);
