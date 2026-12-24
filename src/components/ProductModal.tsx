import { isComplementAvailable, parseLinkedComplementIds } from '../utils/linkedComplements';
import { MessageCircle, Minus, Plus, ShoppingBag, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { CatalogConfig, CatalogProduct } from '../types/catalog';
import type { PublicRatingSummary } from '../lib/catalogService';
import {
  buildSingleProductWhatsAppUrl,
  formatPrice,
  getRadiusClass,
  getStockLabel,
  parseRestaurantExtras,
  isVeterinaryServiceProduct,
} from '../utils/catalogHelpers';
import { ResilientImage } from './ResilientImage';
import { getCategoryExperience } from '../data/categoryExperiences';
import { parseRestaurantOptionGroups, restaurantSelectionKey, validateRestaurantSelections, getRestaurantSelectionPrice, getRestaurantUnitBasePrice } from '../utils/restaurantOptions';

interface ProductModalProps {
  product: CatalogProduct | null;
  products: CatalogProduct[];
  ratingSummary?: PublicRatingSummary;
  config: CatalogConfig;
  onClose: () => void;
  onAddToCart: (product: CatalogProduct, variant: string, quantity: number, selectedExtras?: string[]) => void;
  onDirectWhatsAppClick?: (product: CatalogProduct) => void;
}

export function ProductModal({
  product,
  products,
  ratingSummary,
  config,
  onClose,
  onAddToCart,
  onDirectWhatsAppClick,
}: ProductModalProps) {
  const [selectedVariant, setSelectedVariant] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [activeImage, setActiveImage] = useState('');
  const [selectedExtras, setSelectedExtras] = useState<string[]>([]);

  const allImages = useMemo(() => {
    if (!product) return [];
    const list = [product.imageUrl, ...(product.galleryUrls || [])]
      .map((u) => u.trim())
      .filter(Boolean);
    return Array.from(new Set(list));
  }, [product]);

  useEffect(() => {
    if (product) {
      setSelectedVariant(product.variants[0] || '');
      setQuantity(1);
      setSelectedExtras([]);
      setActiveImage(product.imageUrl);
    }
  }, [product]);

  useEffect(() => {
    if (!product) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [product, onClose]);

  if (!product) return null;

  const radius = getRadiusClass(config.cardRadius);
  const categoryFields = getCategoryExperience(config.storeCategory).fields;
  const isOutOfStock = product.stockStatus === 'out_of_stock';
  const restaurantExtras = config.storeCategory === 'restaurante' ? parseRestaurantExtras(product.categoryData?.extras) : [];
  const linkedExtraIds = parseLinkedComplementIds(product.categoryData?.linkedExtraProductIds).filter(id => id !== product.id);
  const linkedExtras = linkedExtraIds.map(id => products.find(p => p.id === id)).filter((p): p is CatalogProduct => Boolean(p && isComplementAvailable(p)));
  const restaurantOptionGroups = config.storeCategory === 'restaurante' ? parseRestaurantOptionGroups(product.categoryData?.optionGroups) : [];
  const selectedOptionKeys = selectedExtras.filter((value) => value.startsWith('restaurant-option::')).map((value) => value.slice('restaurant-option::'.length));
  const selectedUnitBasePrice = getRestaurantUnitBasePrice(product?.price || 0, product?.categoryData?.optionGroups, selectedExtras);
  const extrasUnitPrice = restaurantExtras.filter((extra) => selectedExtras.includes(extra.name)).reduce((sum, extra) => sum + extra.price, 0) + getRestaurantSelectionPrice(restaurantOptionGroups, selectedOptionKeys) + linkedExtras.filter(extra => selectedExtras.includes('linked-product-extra::' + extra.id)).reduce((sum, extra) => sum + extra.price, 0);
  const requestOnlyCategories = new Set([
    'viajes', 'inmobiliaria', 'hoteles', 'vehiculos', 'servicios', 'clinicas', 'talleres',
    'construccion', 'transporte', 'educacion', 'eventos', 'fotografia',
    'lavanderia', 'opticas', 'imprenta',
  ]);
  const layoutRequestOnly = ['property-portal','vehicle-market','travel-booking','hotel-booking','service-booking'].includes(config.storefrontLayout || '');
  const isRequestOnly = requestOnlyCategories.has(config.storeCategory || '') || layoutRequestOnly || (config.storeCategory === 'mascotas' && isVeterinaryServiceProduct(product));
  const requestLabel = config.storeCategory === 'vehiculos' || config.storefrontLayout === 'vehicle-market'
    ? 'Consultar este vehículo'
    : config.storefrontLayout === 'property-portal' || config.storeCategory === 'inmobiliaria'
      ? 'Consultar esta propiedad'
      : config.storefrontLayout === 'hotel-booking' || config.storeCategory === 'hoteles'
        ? 'Consultar disponibilidad'
        : config.storefrontLayout === 'travel-booking' || config.storeCategory === 'viajes'
          ? 'Consultar este paquete'
      : config.storeCategory === 'clinicas'
        ? 'Solicitar cita o información'
        : config.storeCategory === 'talleres'
          ? 'Solicitar servicio'
          : config.storeCategory === 'mascotas'
            ? 'Solicitar atención'
            : 'Solicitar información';
  const directWhatsAppUrl = buildSingleProductWhatsAppUrl(
    config,
    product,
    selectedVariant,
    quantity,
    activeImage || product.imageUrl
  );

  return (
    <div
      className="product-detail-overlay fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/55 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
    >
      <div
        className={`product-detail-panel relative w-full max-w-5xl max-h-[92vh] overflow-hidden bg-[var(--surface)] text-[var(--ink)] border border-[var(--hairline)] shadow-2xl ${radius}`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar detalle del producto"
          className="absolute top-4 right-4 z-10 w-10 h-10 flex items-center justify-center rounded-full bg-[var(--surface)]/90 text-[var(--ink)] border border-[var(--hairline)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="product-detail-grid grid grid-cols-1 md:grid-cols-2 items-stretch">
          <div className="product-detail-media bg-[var(--surface-muted)] flex flex-col min-w-0">
            <div className="product-detail-main-image flex-1 min-h-0 min-w-0">
              <ResilientImage
                src={activeImage || product.imageUrl}
                alt={product.name}
                fallbackTitle={product.name}
                className="w-full h-full object-contain"
              />
            </div>

            {allImages.length > 1 && (
              <div className="p-3 bg-[var(--surface)] border-t border-[var(--hairline)] flex items-center gap-2 overflow-x-auto">
                {allImages.map((imgUrl, idx) => {
                  const selected = (activeImage || product.imageUrl) === imgUrl;
                  return (
                    <button
                      key={`${imgUrl}-${idx}`}
                      type="button"
                      onClick={() => setActiveImage(imgUrl)}
                      aria-label={`Ver imagen ${idx + 1} de ${product.name}`}
                      className={`w-14 h-14 shrink-0 overflow-hidden border transition-all cursor-pointer ${radius} ${
                        selected
                          ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30'
                          : 'border-[var(--hairline)] opacity-75 hover:opacity-100'
                      }`}
                    >
                      <ResilientImage
                        src={imgUrl}
                        alt={`${product.name} vista ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="product-detail-info p-4 sm:p-6 lg:p-8 flex flex-col justify-between gap-6 min-w-0">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
                <span>{product.category}</span>
                <span aria-hidden="true">·</span>
                <span>{getStockLabel(product.stockStatus)}</span>
                {config.showSku && product.sku && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{product.sku}</span>
                  </>
                )}
              </div>

              <h2
                id="pdp-title"
                className="text-2xl sm:text-3xl font-semibold tracking-tight text-balance"
              >
                {product.name}
              </h2>

              {ratingSummary && ratingSummary.count > 0 && (
                <div className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                  <span className="text-amber-500">★</span>
                  <strong className="text-[var(--ink)]">{ratingSummary.average.toFixed(1)}</strong>
                  <span>({ratingSummary.count} reseñas verificadas)</span>
                </div>
              )}

              {config.showPrices && (
                <div className="flex items-baseline gap-3">
                  <span className="text-2xl font-semibold tabular-nums text-[var(--ink)]">
                    {formatPrice(selectedUnitBasePrice, config.currency)}
                  </span>
                  {product.compareAtPrice && product.compareAtPrice > product.price && (
                    <span className="text-sm line-through tabular-nums text-[var(--ink-muted)]">
                      {formatPrice(product.compareAtPrice, config.currency)}
                    </span>
                  )}
                </div>
              )}

              <p className="text-[15px] leading-relaxed text-[var(--ink-muted)]">
                {product.description}
              </p>
              {product.categoryData && Object.entries(product.categoryData).filter(([key, value]) => !['optionGroups','extras','menuItemType','menuSection','linkedExtraProductIds'].includes(key) && String(value || '').trim()).length > 0 && (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)] p-3">
                  {Object.entries(product.categoryData).filter(([key, value]) => !['optionGroups','extras','menuItemType','menuSection','linkedExtraProductIds'].includes(key) && String(value || '').trim()).map(([key, value]) => (
                    <div key={key} className="min-w-0"><dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{key === 'comboIncludes' ? 'Este combo incluye' : key === 'menuNote' ? 'Información' : categoryFields.find((field) => field.key === key)?.label || key.replace(/_/g, ' ')}</dt><dd className="text-xs text-[var(--ink)] break-words whitespace-pre-line">{value}</dd></div>
                  ))}
                </dl>
              )}

              {linkedExtras.length > 0 && (
                <section className="space-y-3 pt-2">
                  <div><h3 className="text-sm font-semibold text-[var(--ink)]">Agrega bebidas, extras o postres</h3><p className="text-[11px] text-[var(--ink-muted)]">Complementos del menú. Cada precio se toma del artículo publicado por la tienda.</p></div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {linkedExtras.map(extra => {
                      const key = 'linked-product-extra::' + extra.id;
                      const checked = selectedExtras.includes(key);
                      return <label key={extra.id} className="flex items-center gap-3 rounded-xl border border-[var(--hairline)] p-2.5 cursor-pointer">
                        <input type="checkbox" checked={checked} onChange={e => setSelectedExtras(current => e.target.checked ? [...current,key] : current.filter(value => value !== key))} className="h-4 w-4 accent-[var(--accent)]"/>
                        <ResilientImage src={extra.imageUrl} alt={extra.name} className="h-12 w-12 rounded-lg object-cover"/>
                        <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{extra.name}</span><span className="block text-[10px] text-[var(--ink-muted)]">{extra.category}</span></span>
                        <strong className="shrink-0 text-xs">{formatPrice(extra.price,config.currency)}</strong>
                      </label>;
                    })}
                  </div>
                </section>
              )}
              {restaurantOptionGroups.length > 0 && (
                <section className="space-y-3 pt-2">
                  <div><h3 className="text-sm font-semibold text-[var(--ink)]">Personaliza tu pedido</h3><p className="text-[11px] text-[var(--ink-muted)]">Elige las opciones de este producto. Los tamaños reemplazan el precio base; los adicionales se suman automáticamente.</p></div>
                  {restaurantOptionGroups.map((group) => {
                    const groupKeys = group.options.map((option) => restaurantSelectionKey(group.id, option.id));
                    const currentKeys = selectedExtras.filter((value) => value.startsWith('restaurant-option::')).map((value) => value.slice('restaurant-option::'.length));
                    const groupSelected = currentKeys.filter((key) => groupKeys.includes(key));
                    return (
                      <fieldset key={group.id} className="space-y-2 rounded-xl border border-[var(--hairline)] p-3">
                        <legend className="px-1 text-xs font-semibold text-[var(--ink)]">{group.title} {group.required && <span className="text-red-600">*</span>}</legend>
                        <p className="text-[10px] text-[var(--ink-muted)]">{group.mode === 'single' ? 'Selecciona una opción' : 'Puedes elegir hasta ' + (group.maxSelections ?? group.options.length)}</p>
                        {group.options.filter((option) => option.available !== false).map((option) => {
                          const key = restaurantSelectionKey(group.id, option.id);
                          const checked = groupSelected.includes(key);
                          return (
                            <label key={option.id} className="flex min-h-9 items-center justify-between gap-3 text-xs cursor-pointer">
                              <span className="flex min-w-0 items-center gap-2"><input type={group.mode === 'single' ? 'radio' : 'checkbox'} name={group.id} checked={checked} onChange={(event) => {
                                const withoutCurrent = selectedExtras.filter((value) => value !== 'restaurant-option::' + key);
                                if (group.mode === 'single') {
                                  const withoutGroup = withoutCurrent.filter((value) => !value.startsWith('restaurant-option::') || !groupKeys.includes(value.slice('restaurant-option::'.length)));
                                  setSelectedExtras(event.target.checked ? [...withoutGroup, 'restaurant-option::' + key] : withoutGroup);
                                } else {
                                  const max = group.maxSelections ?? group.options.length;
                                  if (event.target.checked && groupSelected.length >= max) return;
                                  setSelectedExtras(event.target.checked ? [...withoutCurrent, 'restaurant-option::' + key] : withoutCurrent);
                                }
                              }} /><span>{option.name}{option.included ? ' · Incluido' : ''}</span></span>
                              <strong className="whitespace-nowrap tabular-nums">{group.pricingMode === 'replace' ? formatPrice(option.price, config.currency) : option.included || option.price === 0 ? 'Incluido' : '+' + formatPrice(option.price, config.currency)}</strong>
                            </label>
                          );
                        })}
                      </fieldset>
                    );
                  })}
                  <p className="text-xs font-semibold text-[var(--ink)]">Precio por unidad personalizado: {formatPrice(selectedUnitBasePrice + extrasUnitPrice, config.currency)}</p>
                </section>
              )}

              {restaurantExtras.length > 0 && (
                <section className="space-y-2 pt-2">
                  <h3 className="text-xs font-semibold text-[var(--ink)]">Personaliza tu plato · Extras</h3>
                  <div className="space-y-2 rounded-xl border border-[var(--hairline)] p-3">
                    {restaurantExtras.map((extra) => (
                      <label key={extra.name} className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                        <span className="flex items-center gap-2 min-w-0"><input type="checkbox" checked={selectedExtras.includes(extra.name)} onChange={(e) => setSelectedExtras((current) => e.target.checked ? [...current, extra.name] : current.filter((name) => name !== extra.name))} /><span>{extra.name}</span></span>
                        <strong className="tabular-nums whitespace-nowrap">+{formatPrice(extra.price, config.currency)}</strong>
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-[var(--ink-muted)]">Precio por unidad con extras: {formatPrice(selectedUnitBasePrice + extrasUnitPrice, config.currency)}</p>
                </section>
              )}

              {product.variants.length > 0 && (
                <div className="pt-2 space-y-2.5">
                  <div className="text-xs font-medium text-[var(--ink-muted)]">
                    Opciones disponibles
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {product.variants.map((variant) => {
                      const active = selectedVariant === variant;
                      return (
                        <button
                          key={variant}
                          type="button"
                          onClick={() => setSelectedVariant(variant)}
                          className={`px-3.5 py-2 text-xs font-medium transition-colors border whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] ${radius} ${
                            active
                              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                              : 'bg-transparent text-[var(--ink)] border-[var(--hairline)] hover:bg-[var(--surface-muted)]'
                          }`}
                        >
                          {variant}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="product-detail-actions space-y-3 pt-4 border-t border-[var(--hairline)]">
              <div className="flex items-center gap-3">
                <div
                  className={`inline-flex items-center border border-[var(--hairline)] bg-[var(--canvas)] ${radius}`}
                >
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    aria-label="Reducir cantidad"
                    className="w-10 h-11 flex items-center justify-center text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-10 text-center text-sm font-medium tabular-nums">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => q + 1)}
                    aria-label="Aumentar cantidad"
                    className="w-10 h-11 flex items-center justify-center text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {!isRequestOnly && (
                  <button
                    type="button"
                    disabled={isOutOfStock}
                    onClick={() => {
                      const selectionError = validateRestaurantSelections(restaurantOptionGroups, selectedOptionKeys);
                      if (selectionError) { window.alert(selectionError); return; }
                      const encodedOptions = selectedOptionKeys.map((key) => 'restaurant-option::' + key);
                      const linkedProductExtras = selectedExtras.filter(value => value.startsWith('linked-product-extra::'));
                      const legacyExtras = selectedExtras.filter((value) => !value.startsWith('restaurant-option::') && !value.startsWith('linked-product-extra::'));
                      onAddToCart(product, selectedVariant, quantity, [...legacyExtras, ...encodedOptions, ...linkedProductExtras]);
                      onClose();
                    }}
                    className={`flex-1 min-h-[44px] px-5 py-2.5 inline-flex items-center justify-center gap-2 text-sm font-medium transition-opacity cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${radius} bg-[var(--accent)] text-[var(--accent-ink)] hover:opacity-90`}
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span className="whitespace-nowrap">
                      {isOutOfStock ? 'Agotado' : 'Agregar a la bolsa'}
                    </span>
                  </button>
                )}
              </div>

              <a
                href={directWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onDirectWhatsAppClick?.(product)}
                className={`w-full min-h-[44px] px-5 py-2.5 inline-flex items-center justify-center gap-2 text-sm font-medium border border-[var(--hairline)] bg-[var(--surface-muted)] text-[var(--ink)] hover:opacity-85 transition-opacity ${radius}`}
              >
                <MessageCircle className="w-4 h-4" />
                <span>{isRequestOnly ? requestLabel : 'Pedir directo por WhatsApp'}</span>
              </a>

              {config.deliveryNote && (
                <p className="text-xs text-[var(--ink-muted)] pt-1">
                  {config.deliveryNote}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
