import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { CatalogProduct, CategoryRecord, CurrencyCode } from '../types/catalog';
import { formatPrice } from '../utils/catalogHelpers';
import { ResilientImage } from './ResilientImage';
import {
  ALL_COMPLEMENT_CATEGORIES, filterComplementsByCategory, getComplementCandidates, getComplementCategoryOptions,
  getMissingComplementIds, isComplementAvailable, isStarterExampleProduct, parseLinkedComplementIds, setComplementLinked,
} from '../utils/linkedComplements';

interface DishComplementsPickerProps {
  /** Products and categories of the store being edited; the same lists the catalog editor shows. */
  products: CatalogProduct[];
  categories: CategoryRecord[];
  dishId: string;
  currency: CurrencyCode;
  value: string | undefined;
  onChange: (linkedExtraProductIds: string) => void;
}

export function DishComplementsPicker({ products, categories, dishId, currency, value, onChange }: DishComplementsPickerProps) {
  const [category, setCategory] = useState(ALL_COMPLEMENT_CATEGORIES);
  const linkedIds = useMemo(() => parseLinkedComplementIds(value), [value]);
  const candidates = useMemo(() => getComplementCandidates(products, dishId, linkedIds), [products, dishId, linkedIds]);
  const categoryOptions = useMemo(() => getComplementCategoryOptions(categories.map((item) => item.name), candidates), [categories, candidates]);
  const activeCategory = category === ALL_COMPLEMENT_CATEGORIES || categoryOptions.some((option) => option.name === category) ? category : ALL_COMPLEMENT_CATEGORIES;
  const visible = filterComplementsByCategory(candidates, activeCategory);
  const linkedProducts = linkedIds.map((id) => products.find((product) => product.id === id)).filter((product): product is CatalogProduct => Boolean(product) && product!.id !== dishId);
  const missingIds = getMissingComplementIds(linkedIds, products);
  const hiddenExamples = products.filter((product) => product.id !== dishId && isStarterExampleProduct(product) && !linkedIds.includes(product.id)).length;
  const toggle = (id: string, linked: boolean) => onChange(setComplementLinked(value, id, linked));

  return (
    <section className="rounded-xl border-2 border-orange-300 bg-white p-4 sm:p-5 space-y-4 shadow-sm" data-testid="dish-complements">
      <div className="space-y-1.5">
        <h3 className="text-base font-bold text-neutral-950">Complementos del plato desde tu catálogo</h3>
        <p className="text-sm leading-relaxed text-neutral-800">Elige una categoría y marca los productos de tu catálogo que el cliente podrá agregar a este plato. El precio y la disponibilidad se toman siempre del producto original.</p>
      </div>

      <div className="rounded-lg border border-orange-200 bg-orange-50/60 p-3 space-y-2">
        <p className="text-xs font-bold text-neutral-900">Complementos vinculados ({linkedProducts.length})</p>
        {linkedProducts.length === 0 && <p className="text-xs text-neutral-700">Todavía no has vinculado ningún producto a este plato.</p>}
        {linkedProducts.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {linkedProducts.map((product) => (
              <li key={product.id} className="inline-flex max-w-full items-center gap-2 rounded-full border border-orange-300 bg-white py-1 pl-3 pr-1 text-xs text-neutral-950">
                <span className="min-w-0 truncate font-semibold">{product.name}</span>
                <span className="shrink-0 font-bold text-orange-800">{formatPrice(product.price, currency)}</span>
                {!isComplementAvailable(product) && <span className="shrink-0 rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">Agotado</span>}
                <button type="button" onClick={() => toggle(product.id, false)} aria-label={`Quitar ${product.name}`} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-neutral-700 hover:bg-orange-100 cursor-pointer"><X className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
        {missingIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-900">
            <span>{missingIds.length === 1 ? 'Un complemento vinculado ya no existe en tu catálogo.' : `${missingIds.length} complementos vinculados ya no existen en tu catálogo.`}</span>
            <button type="button" onClick={() => onChange(JSON.stringify(linkedIds.filter((id) => !missingIds.includes(id))))} className="min-h-8 rounded-md border border-rose-300 bg-white px-2 font-semibold cursor-pointer">Quitar</button>
          </div>
        )}
      </div>

      {candidates.length === 0 ? (
        <p className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm text-neutral-800">
          Tu catálogo todavía no tiene otros productos para vincular. Crea primero tus bebidas, extras o postres como productos con su propio precio y aparecerán aquí.
        </p>
      ) : (
        <>
          <label className="block space-y-1 text-sm font-semibold text-neutral-900">Categoría
            <select value={activeCategory} onChange={(event) => setCategory(event.target.value)} aria-label="Filtrar complementos por categoría" className="w-full min-h-11 rounded-lg border-2 border-neutral-400 bg-white px-3 py-2.5 text-sm font-medium text-neutral-950 focus:outline-none focus:ring-2 focus:ring-orange-600">
              <option value={ALL_COMPLEMENT_CATEGORIES}>Todas las categorías ({candidates.length})</option>
              {categoryOptions.map((option) => <option key={option.name} value={option.name}>{option.name} ({option.count})</option>)}
            </select>
          </label>
          {visible.length === 0 ? (
            <p className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm text-neutral-800">La categoría «{activeCategory}» todavía no tiene productos. Elige otra categoría o agrega productos a esta.</p>
          ) : (
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" aria-label="Productos disponibles como complemento">
              {visible.map((product) => {
                const checked = linkedIds.includes(product.id);
                const available = isComplementAvailable(product);
                return (
                  <li key={product.id}>
                    <label className={`flex min-w-0 min-h-[64px] items-center gap-3 rounded-lg border p-2.5 text-sm shadow-sm focus-within:ring-2 focus-within:ring-orange-500 ${checked ? 'border-orange-500 bg-orange-50' : 'border-neutral-300 bg-white'} ${available || checked ? 'cursor-pointer hover:border-orange-500' : 'opacity-70'}`}>
                      <input type="checkbox" checked={checked} disabled={!available && !checked} onChange={(event) => toggle(product.id, event.target.checked)} className="h-5 w-5 shrink-0 accent-orange-700" />
                      {product.imageUrl
                        ? <ResilientImage src={product.imageUrl} alt="" className="h-11 w-11 shrink-0 rounded-md object-cover" />
                        : <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-neutral-100 text-sm font-bold text-neutral-500">{product.name.trim().charAt(0).toUpperCase()}</span>}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-neutral-950">{product.name}</span>
                        <span className="block truncate text-xs text-neutral-700">{product.category}</span>
                        <span className={`text-[11px] font-semibold ${available ? 'text-emerald-800' : 'text-rose-800'}`}>{available ? (product.stockStatus === 'preorder' ? 'Por encargo' : 'Disponible') : 'Agotado'}</span>
                      </span>
                      <span className="shrink-0 text-sm font-bold text-orange-800">{formatPrice(product.price, currency)}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {hiddenExamples > 0 && <p className="text-xs text-neutral-700">No se muestran {hiddenExamples === 1 ? 'el producto de ejemplo' : `los ${hiddenExamples} productos de ejemplo`} que venían con la tienda. Cámbiales el nombre en tu inventario para usarlos como complementos.</p>}
      <p className="text-xs text-orange-900">Si cambias el precio de un producto, el complemento usa automáticamente el precio nuevo. Los productos agotados no se ofrecen al cliente.</p>
    </section>
  );
}
