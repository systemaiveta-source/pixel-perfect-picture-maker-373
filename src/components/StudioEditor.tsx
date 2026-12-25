import {
  ArrowLeft,
  LogOut,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileUp,
  FileSpreadsheet,
  ImagePlus,
  Images,
  MessageCircle,
  Monitor,
  Palette,
  Pencil,
  Plus,
  Save,
  SlidersHorizontal,
  Smartphone,
  Store,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { productsInCategory, UNCATEGORIZED_LABEL } from '../utils/categoryDeletion';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { CURRENCY_OPTIONS } from '../data/currencies';
import {
  DEFAULT_CATALOG_STATE,
  FONT_PAIRINGS,
  STARTER_IMAGES,
  THEME_PALETTES,
} from '../data/defaultCatalog';
import { makeId, uploadValidatedImage } from '../lib/catalogService';
import type {
  CardRadiusId,
  CatalogConfig,
  CatalogProduct,
  CategoryRecord,
  FontPairingId,
  HeroLayoutId,
  ImageRatioId,
  StockStatus,
  StoreRecord,
  ThemePresetId,
  UserProfile,
} from '../types/catalog';
import {
  buildSocialPreviewUrl,
  buildWhatsAppCatalogUrl,
  compressImageFile,
  formatPrice,
  getStockLabel,
  parseBulkWhatsAppCatalogText,
} from '../utils/catalogHelpers';
import { ResilientImage } from './ResilientImage';
import { DishComplementsPicker } from './DishComplementsPicker';
import { StorefrontView } from './StorefrontView';
import { WhatsAppPublishPanel } from './WhatsAppPublishPanel';
import { getCategoryExperience } from '../data/categoryExperiences';
import { RESTAURANT_OPTIONS_EXAMPLE, readRestaurantOptionDraft, validateRestaurantOptionDraft } from '../utils/restaurantOptions';
import { productDraftKey, readPendingImages, writePendingImages } from '../utils/productDraft';
import { getPublicationBlockers, getPublicationHints, promoteGalleryImage, removePrimaryImage } from '../utils/inventoryProductEdit';

export type StudioTab = 'design' | 'hero' | 'carousel' | 'products' | 'whatsapp' | 'import' | 'brand';

interface StudioEditorProps {
  store: StoreRecord;
  profile: UserProfile;
  config: CatalogConfig;
  products: CatalogProduct[];
  categories: CategoryRecord[];
  planLimits: { maxProducts: number; maxStorageMb: number; maxImagesPerProduct: number };
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  initialTab?: StudioTab;
  allowAdvanced: boolean;
  onUpdateConfig: (patch: Partial<CatalogConfig>) => void;
  onSaveProduct: (product: CatalogProduct, isNew: boolean) => Promise<void>;
  onToggleProductPublication: (product: CatalogProduct) => Promise<void>;
  onDeleteProduct: (productId: string) => Promise<void>;
  onDuplicateProduct: (product: CatalogProduct) => Promise<void>;
  onImportProducts: (items: CatalogProduct[]) => Promise<void>;
  onApplyCsvProducts: (items: Array<{ product: CatalogProduct; isNew: boolean }>) => Promise<void>;
  onSaveCategory: (name: string, existingId?: string) => Promise<void>;
  onDeleteCategory: (categoryId: string) => Promise<void>;
  onStorageAdded: (addedBytes: number) => void;
  onExportStoreJson: () => void;
  onImportStoreJson: (data: {
    config?: Partial<CatalogConfig>;
    products?: CatalogProduct[];
  }) => Promise<void>;
  onOpenPublicStore: () => void;
  onExitStudio?: () => void;
  onSignOut?: () => Promise<void>;
  /** Opens the editor on this single product (edit from Inventory) instead of the whole studio. */
  focusProductId?: string;
  /** Called after the focused product was really saved. */
  onFocusSaved?: (product: CatalogProduct, published: boolean) => void;
}

function createEmptyProduct(): CatalogProduct {
  return {
    id: makeId('prod'),
    name: '',
    category: '',
    price: 0,
    costPrice: 0,
    unit: 'unidad',
    taxRate: 0,
    priceMode: 'fixed',
    marginPercentage: 0,
    description: '',
    imageUrl: '',
    galleryUrls: [],
    variants: ['Estándar'],
    sku: `CAT-${String(Math.floor(100 + Math.random() * 900))}`,
    stockStatus: 'available',
    featured: false,
    categoryData: {},
  };
}

export function StudioEditor({
  store,
  profile,
  config,
  products,
  categories,
  planLimits,
  saveStatus,
  initialTab = 'products',
  allowAdvanced,
  onUpdateConfig,
  onSaveProduct,
  onToggleProductPublication,
  onDeleteProduct,
  onDuplicateProduct,
  onImportProducts,
  onApplyCsvProducts,
  onSaveCategory,
  onDeleteCategory,
  onStorageAdded,
  onExportStoreJson,
  onImportStoreJson,
  onOpenPublicStore,
  onExitStudio,
  onSignOut,
  focusProductId,
  onFocusSaved,
}: StudioEditorProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>(allowAdvanced ? initialTab : initialTab === 'import' ? 'products' : initialTab);
  useEffect(() => {
    if (!allowAdvanced && activeTab === 'import') setActiveTab('products');
  }, [allowAdvanced, activeTab]);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [showMobilePreview, setShowMobilePreview] = useState(false);

  // Keep an in-progress product form recoverable if the browser suspends,
  // the admin switches apps/tabs, or the editor is temporarily unmounted.
  const productDraftStorageKey = productDraftKey(profile.uid, store.id);
  const [initialProductDraft] = useState(() => {
    try {
      let raw = window.localStorage.getItem(productDraftStorageKey);
      const legacyKey = `whatsshop:product-draft:${store.id}`;
      if (!raw && profile.uid === store.ownerUid) {
        raw = window.localStorage.getItem(legacyKey);
        if (raw) {
          window.localStorage.setItem(productDraftStorageKey, raw);
          window.localStorage.removeItem(legacyKey);
        }
      }
      return raw ? JSON.parse(raw) as { product?: CatalogProduct; isNew?: boolean; variants?: string } : null;
    } catch {
      return null;
    }
  });
  const [editingProduct, setEditingProduct] = useState<CatalogProduct | null>(initialProductDraft?.product || null);
  const [isNewProduct, setIsNewProduct] = useState(Boolean(initialProductDraft?.isNew));
  const [variantsInput, setVariantsInput] = useState(initialProductDraft?.variants || '');
  const [productSearch, setProductSearch] = useState('');
  const [inventoryPickerVisible, setInventoryPickerVisible] = useState(false);
  const [inventoryPickerSearch, setInventoryPickerSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageProgress, setImageProgress] = useState(0);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);
  const pendingProductUpload = useRef<{ files: File[]; mode: 'primary' | 'gallery' } | null>(null);
  const [uploadPreview, setUploadPreview] = useState('');
  const productSaveLock = useRef(false);
  const [editorVisible, setEditorVisible] = useState(true);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<CategoryRecord | null>(null);
  const [deletingCategory, setDeletingCategory] = useState(false);
  const [categoryDeleteError, setCategoryDeleteError] = useState<string | null>(null);

  const [bulkText, setBulkText] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const productFileInputRef = useRef<HTMLInputElement>(null);
  const galleryFileInputRef = useRef<HTMLInputElement>(null);
  const heroFileInputRef = useRef<HTMLInputElement>(null);
  const heroDesignFileInputRef = useRef<HTMLInputElement>(null);
  const carouselFileInputRef = useRef<HTMLInputElement>(null);
  const logoFileInputRef = useRef<HTMLInputElement>(null);
  const jsonImportInputRef = useRef<HTMLInputElement>(null);
  const csvImportInputRef = useRef<HTMLInputElement>(null);
  const [csvPreview, setCsvPreview] = useState<Array<{ line: number; product: CatalogProduct; isUpdate: boolean; error?: string }>>([]);
  const [csvMessage, setCsvMessage] = useState<string | null>(null);

  const isLaPasaditaCatalogOnly = store.id === 'la-psadita';
  const categoryExperience = getCategoryExperience(store.storeCategory);
  const isRestaurantStore = store.storeCategory === 'restaurante';
  const editableHeroCards = config.heroDesign?.cards ?? (isRestaurantStore ? [{ icon: '🍔', title: 'Favoritos de la casa', description: 'Hamburguesas y platos preparados al momento' }, { icon: '🍕', title: 'Arma tu pedido', description: 'Elige tamaños y agrega tus extras favoritos' }, { icon: '🛵', title: 'Entrega o retiro', description: 'Selecciona cómo quieres recibir tu pedido al finalizar' }] : store.storeCategory === 'supermercado' ? [{ icon: '🥬', title: 'Frescos del día', description: 'Frutas, verduras y productos seleccionados' }, { icon: '🏷️', title: 'Ofertas y ahorro', description: 'Promociones visibles en cada producto' }, { icon: '🚚', title: 'Entrega o retiro', description: 'Elige la modalidad disponible al finalizar tu compra' }] : [{ icon: '✦', title: 'Productos destacados', description: 'Conoce las novedades y selecciones de este comercio' }, { icon: '✦', title: 'Atención personalizada', description: 'Resuelve tus dudas directamente con el negocio' }, { icon: '✓', title: 'Compra con confianza', description: 'Consulta disponibilidad y detalles de cada artículo' }]);
  const publicUrl = buildSocialPreviewUrl(config);
  const publishedProductCount = products.filter((product) => product.isPublic === true).length;

  // Persist every edit immediately. The saved draft is scoped to this store
  // and is removed only after a successful save or an explicit cancel.
  useEffect(() => {
    try {
      if (!editingProduct) return;
      window.localStorage.setItem(productDraftStorageKey, JSON.stringify({
        product: editingProduct,
        isNew: isNewProduct,
        variants: variantsInput,
        savedAt: Date.now(),
      }));
    } catch {
      // Storage may be unavailable; keep the live form usable.
    }
  }, [productDraftStorageKey, editingProduct, isNewProduct, variantsInput]);

  const categoryFieldCoverage = useMemo(() => categoryExperience.fields.map((field) => {
    const completed = products.filter((product) => String(product.categoryData?.[field.key] || '').trim().length > 0).length;
    return { ...field, completed, total: products.length, percent: products.length ? Math.round((completed / products.length) * 100) : 0 };
  }), [categoryExperience.fields, products]);

  const categoryCatalogSummary = useMemo(() => ({
    available: products.filter((product) => product.stockStatus === 'available').length,
    preorder: products.filter((product) => product.stockStatus === 'preorder').length,
    outOfStock: products.filter((product) => product.stockStatus === 'out_of_stock').length,
    incomplete: products.filter((product) => categoryExperience.fields.some((field) => !String(product.categoryData?.[field.key] || '').trim())).length,
  }), [categoryExperience.fields, products]);

  const parsedBulkPreview = useMemo(() => {
    if (!bulkText.trim()) return [];
    return parseBulkWhatsAppCatalogText(bulkText, STARTER_IMAGES[0].url);
  }, [bulkText]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
    );
  }, [products, productSearch]);

  // The picker is an inventory browser, not a "hidden products only" list.
  // Include already-published and unpublished items so owners can find/edit
  // old products as well as publish newly-created inventory items.
  const filteredInventoryPickerProducts = useMemo(() => {
    const normalize = (value: unknown) => String(value || '')
      .normalize('NFD')
      .replace(/[\\u0300-\\u036f]/g, '')
      .toLocaleLowerCase();
    const query = normalize(inventoryPickerSearch.trim());
    return products.filter((product) => {
      if (!query) return true;
      return [
        product.name,
        product.sku,
        product.id,
        product.category,
        product.description,
        product.categoryData?.brand,
        product.unit,
      ].some((value) => normalize(value).includes(query));
    });
  }, [products, inventoryPickerSearch]);

  const discardProductDraft = () => {
    try { window.localStorage.removeItem(productDraftStorageKey); } catch { /* browser storage unavailable */ }
    setEditingProduct(null);
    setInventoryPickerVisible(false);
    pendingProductUpload.current = null;
    setUploadPreview('');
    setImageUploadError(null);
    void writePendingImages(productDraftStorageKey, null).catch(() => {});
  };

  useEffect(() => () => { if (uploadPreview) URL.revokeObjectURL(uploadPreview); }, [uploadPreview]);

  useEffect(() => {
    let active = true;
    void readPendingImages(productDraftStorageKey).then(pending => {
      if (!active || !pending || pending.productId !== initialProductDraft?.product?.id) return;
      pendingProductUpload.current = pending;
      const first = pending.files[0];
      if (first && pending.mode === 'primary') setUploadPreview(URL.createObjectURL(first));
      setImageUploadError('La carga anterior quedó pendiente. Puedes reintentar sin seleccionar la imagen otra vez.');
    }).catch(() => {});
    return () => { active = false; };
  }, [productDraftStorageKey, initialProductDraft]);

  const startNewProduct = () => {
    if (editingProduct) { setEditorVisible(true); return; }
    // Catalog products are created directly in the catalog. Accounting inventory
    // is an optional module and must never be a prerequisite for a new product.
    const draft = createEmptyProduct();
    draft.category = categories[0]?.name || '';
    setEditingProduct(draft);
    setIsNewProduct(true);
    setVariantsInput(draft.variants.join(', '));
    setInventoryPickerSearch('');
    setInventoryPickerVisible(false);
    setEditorVisible(true);
    setFeedback(null);
  };

  const selectInventoryProductForCatalog = (product: CatalogProduct) => {
    setEditingProduct({ ...product, galleryUrls: [...(product.galleryUrls || [])], categoryData: { ...(product.categoryData || {}) }, isPublic: product.isPublic === true });
    setIsNewProduct(false);
    setVariantsInput(product.variants?.join(', ') || 'Estándar');
    setInventoryPickerVisible(false);
    setEditorVisible(true);
    setFeedback('Producto cargado desde tu inventario. Solo necesitas agregar la fotografía y ajustar la descripción de la publicación.');
  };

  const startEditingProduct = (product: CatalogProduct) => {
    setInventoryPickerVisible(false);
    if (editingProduct?.id === product.id) { setEditorVisible(true); return; }
    if (editingProduct && editingProduct.id !== product.id) {
      setEditorVisible(true);
      setFeedback('Guarda o cancela el borrador actual antes de editar otro producto.');
      return;
    }
    setEditorVisible(true);
    setEditingProduct({
      ...product,
      galleryUrls: [...(product.galleryUrls || [])],
      categoryData: { ...(product.categoryData || {}) },
    });
    setIsNewProduct(false);
    setVariantsInput(product.variants.join(', '));
  };

  // Edit from Inventory: the editor shows one product and returns to the inventory when done.
  const focusMode = Boolean(focusProductId);
  const focusProduct = focusProductId ? products.find((product) => product.id === focusProductId) : undefined;
  const focusConflict = focusMode && Boolean(editingProduct) && editingProduct?.id !== focusProductId;
  const [focusSaveError, setFocusSaveError] = useState<string | null>(null);
  const openFocusProduct = () => {
    if (!focusProduct) return;
    try { window.localStorage.removeItem(productDraftStorageKey); } catch { /* browser storage unavailable */ }
    pendingProductUpload.current = null;
    setUploadPreview('');
    setImageUploadError(null);
    void writePendingImages(productDraftStorageKey, null).catch(() => {});
    setEditingProduct({ ...focusProduct, galleryUrls: [...(focusProduct.galleryUrls || [])], categoryData: { ...(focusProduct.categoryData || {}) }, isPublic: focusProduct.isPublic === true });
    setIsNewProduct(false);
    setVariantsInput(focusProduct.variants?.join(', ') || 'Estándar');
    setInventoryPickerVisible(false);
    setEditorVisible(true);
    setFeedback(null);
  };
  const focusOpened = useRef(false);
  useEffect(() => {
    if (!focusProductId || focusOpened.current) return;
    focusOpened.current = true;
    setActiveTab('products');
    setEditorVisible(true);
    setInventoryPickerVisible(false);
    if (!editingProduct) openFocusProduct();
    else if (editingProduct.id === focusProductId) setFeedback('Recuperamos los cambios que no habías guardado de este producto.');
    // Runs once per opened product; later renders must not reset the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusProductId]);
  const publicationBlockers = editingProduct ? getPublicationBlockers(editingProduct, {
    storePublished: store.published === true,
    storeActive: store.status === 'active',
    categoryNames: categories.map((category) => category.name),
  }) : [];
  const publicationHints = editingProduct ? getPublicationHints(editingProduct) : [];

  const handleSaveProductSubmit = async (publishIntent?: unknown) => {
    if (!editingProduct || !editingProduct.name.trim() || productSaveLock.current || uploadingImage) return;
    // true = show in the store, false = keep only in inventory, undefined = keep as it is.
    const intent = typeof publishIntent === 'boolean' ? publishIntent : undefined;
    setFocusSaveError(null);
    if (intent === true && publicationBlockers.length) {
      setFocusSaveError(`Todavía no se puede publicar. ${publicationBlockers.join(' ')}`);
      return;
    }
    const optionsError = isRestaurantStore ? validateRestaurantOptionDraft(editingProduct.categoryData?.optionGroups) : null;
    if (optionsError) { setFeedback(optionsError); return; }
    const selectedCategory = categories.find((category) => category.name.trim().toLocaleLowerCase() === editingProduct.category.trim().toLocaleLowerCase());
    if (!selectedCategory && isNewProduct) {
      setFeedback('Selecciona una categoría existente antes de guardar el artículo.');
      return;
    }
    productSaveLock.current = true;
    setSavingProduct(true);
    try {
      const parsedVariants = variantsInput
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);

      const maxGallerySlots = Math.max(0, planLimits.maxImagesPerProduct - 1);
      const normalized: CatalogProduct = {
        ...editingProduct,
        name: editingProduct.name.trim(),
        category: selectedCategory ? selectedCategory.name : editingProduct.category,
        price: Number.isFinite(editingProduct.price)
          ? Math.max(0, editingProduct.price)
          : 0,
        compareAtPrice:
          editingProduct.compareAtPrice && editingProduct.compareAtPrice > 0
            ? editingProduct.compareAtPrice
            : undefined,
        galleryUrls: (editingProduct.galleryUrls || []).slice(0, maxGallerySlots),
        variants: parsedVariants.length > 0 ? parsedVariants : ['Estándar'],
        ...(intent === undefined ? {} : { isPublic: intent }),
      };

      await onSaveProduct(normalized, isNewProduct);
      discardProductDraft();
      setIsNewProduct(false);
      if (focusMode) onFocusSaved?.(normalized, normalized.isPublic === true);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo guardar el producto.';
      setFeedback(message);
      if (focusMode) setFocusSaveError(`${message} Tus cambios siguen en pantalla: puedes intentarlo de nuevo.`);
    } finally {
      productSaveLock.current = false;
      setSavingProduct(false);
    }
  };

  const handleDuplicate = async (product: CatalogProduct) => {
    try {
      await onDuplicateProduct(product);
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudo duplicar el producto.'
      );
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await onDeleteProduct(id);
      setConfirmDeleteId(null);
      if (editingProduct?.id === id) {
        discardProductDraft();
      }
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudo eliminar el producto.'
      );
    }
  };

  const uploadProductFiles = async (files: File[], mode: 'primary' | 'gallery') => {
    if (!files.length || !editingProduct || uploadingImage) return;
    const productId = editingProduct.id;
    const maxGallerySlots = Math.max(0, planLimits.maxImagesPerProduct - 1);
    // The primary slot is always exactly one image. Extra selections belong in the gallery. 
    const availableSlots = mode === 'primary' ? 1 : maxGallerySlots - (editingProduct.galleryUrls?.length ?? 0);
    if (availableSlots <= 0) { setFeedback(`Tu plan permite hasta ${planLimits.maxImagesPerProduct} fotos por producto.`); return; }
    pendingProductUpload.current = { files: files.slice(0, availableSlots), mode };
    await writePendingImages(productDraftStorageKey, { productId, ...pendingProductUpload.current }).catch(() => {
      setFeedback('Este navegador no permite conservar la imagen pendiente al cerrarse. Los datos del producto se conservan.');
    });
    setUploadingImage(true);
    setImageUploadError(null);
    setImageProgress(0);
    if (mode === 'primary' && files[0]) setUploadPreview(URL.createObjectURL(files[0]));
    let addedBytes = 0;
    try {
      for (const [index, file] of files.slice(0, availableSlots).entries()) {
        const dataUrl = await compressImageFile(file, 960);
        const result = await uploadValidatedImage(dataUrl, profile.storageUsedBytes + addedBytes, planLimits.maxStorageMb);
        addedBytes += result.bytes;
        // Merge into the latest draft: typing during upload must not be overwritten.
        setEditingProduct(current => {
          if (!current || current.id !== productId) return current;
          return mode === 'primary' && index === 0
            ? { ...current, imageUrl: result.url }
            : { ...current, galleryUrls: [...(current.galleryUrls ?? []), result.url].slice(0, maxGallerySlots) };
        });
        pendingProductUpload.current = { files: files.slice(index + 1, availableSlots), mode: 'gallery' };
        await writePendingImages(productDraftStorageKey, pendingProductUpload.current.files.length
          ? { productId, ...pendingProductUpload.current } : null).catch(() => {});
        setImageProgress(Math.round((index + 1) / Math.min(files.length, availableSlots) * 100));
      }
      pendingProductUpload.current = null;
      setUploadPreview('');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo subir la imagen. Puedes reintentar.';
      setImageUploadError(message);
      setFeedback(message);
    } finally {
      if (addedBytes) onStorageAdded(addedBytes);
      setUploadingImage(false);
    }
  };

  const handleUploadPrimaryAndGallery = (event: ChangeEvent<HTMLInputElement>, mode: 'primary' | 'gallery') => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    void uploadProductFiles(files, mode);
  };

  const handleUploadCarouselImages = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const current = config.imageCarousel || { enabled: false, images: [], position: 'after-hero' as const, ratio: '16:7' as const, backgroundColor: '#f3f4f6', radius: 'medium' as const, autoplay: true };
    const slots = Math.max(0, 5 - current.images.length);
    if (!slots) { setFeedback('El carrusel admite un máximo de cinco imágenes. Elimina una para agregar otra.'); e.target.value = ''; return; }
    if (files.length > slots) setFeedback(`Solo se subirán ${slots} imagen(es): el máximo del carrusel es cinco.`);
    setUploadingImage(true);
    let bytesAdded = 0;
    try {
      const images = [...current.images];
      for (const file of files.slice(0, slots)) {
        const dataUrl = await compressImageFile(file, 1800);
        const uploaded = await uploadValidatedImage(dataUrl, profile.storageUsedBytes + bytesAdded, planLimits.maxStorageMb);
        images.push({ url: uploaded.url, alt: file.name.replace(/\.[^.]+$/, '').slice(0,100) });
        bytesAdded += uploaded.bytes;
      }
      if (bytesAdded) onStorageAdded(bytesAdded);
      onUpdateConfig({ imageCarousel: { ...current, enabled: true, images: images.slice(0,5) } });
      setFeedback('Imágenes agregadas al carrusel. Se guardarán automáticamente en esta tienda.');
    } catch (err) { setFeedback(err instanceof Error ? err.message : 'No se pudieron subir las imágenes del carrusel.'); }
    finally { setUploadingImage(false); e.target.value = ''; }
  };

  const handleUploadHeroSlides = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter(file => file.type.startsWith('image/'));
    if (!files.length) return;
    setUploadingImage(true);
    setFeedback(null);
    let bytesAdded = 0;
    try {
      const currentImages = config.heroDesign?.images?.length ? [...config.heroDesign.images] : (config.heroImageUrl ? [config.heroImageUrl] : []);
      const uploadedUrls: string[] = [];
      for (const file of files.slice(0, Math.max(0, 10 - currentImages.length))) {
        const dataUrl = await compressImageFile(file, 1600);
        const result = await uploadValidatedImage(dataUrl, profile.storageUsedBytes + bytesAdded, planLimits.maxStorageMb);
        uploadedUrls.push(result.url);
        bytesAdded += result.bytes;
      }
      if (!uploadedUrls.length) {
        setFeedback('La portada admite hasta diez imágenes. Elimina una para agregar otra.');
        return;
      }
      onUpdateConfig({
        heroImageUrl: currentImages[0] || uploadedUrls[0],
        heroDesign: { ...config.heroDesign, images: [...currentImages, ...uploadedUrls].slice(0, 10) }
      });
      setFeedback(`Se agregaron ${uploadedUrls.length} imagen(es) a la portada. La vista previa se actualiza automáticamente.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No se pudieron subir las imágenes de portada.');
    } finally {
      if (bytesAdded) onStorageAdded(bytesAdded);
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleUploadStoreAsset = async (
    e: ChangeEvent<HTMLInputElement>,
    target: 'hero' | 'logo'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Clear the previous hero immediately on selection. The public preview and
    // editor must never keep showing the old banner while its replacement uploads.
    if (target === 'hero') {
      onUpdateConfig({
        heroImageUrl: '',
        heroDesign: { ...config.heroDesign, images: [] },
      });
    }

    setUploadingImage(true);
    setFeedback(null);
    try {
      const dataUrl = await compressImageFile(file, target === 'hero' ? 1400 : 512);
      const result = await uploadValidatedImage(
        dataUrl,
        profile.storageUsedBytes,
        planLimits.maxStorageMb
      );
      onStorageAdded(result.bytes);
      if (target === 'hero') {
        onUpdateConfig({ heroImageUrl: result.url, heroDesign: { ...config.heroDesign, images: [result.url] } });
      } else {
        onUpdateConfig({ logoUrl: result.url });
      }
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudo subir la imagen.'
      );
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleImportParsedBulk = async () => {
    if (parsedBulkPreview.length === 0) return;
    const toImport = parsedBulkPreview;
    try {
      await onImportProducts(toImport);
      setBulkText('');
      setFeedback(
        `Se agregaron ${toImport.length} productos al inventario. La publicación se administra por separado.`
      );
      setActiveTab('products');
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Error al importar productos.'
      );
    }
  };


  const parseCsvLine = (line: string, delimiter: string): string[] => {
    const values: string[] = [];
    let value = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const char = line[i];
      if (char === '"') {
        if (quoted && line[i + 1] === '"') { value += '"'; i += 1; }
        else quoted = !quoted;
      } else if (char === delimiter && !quoted) {
        values.push(value.trim()); value = '';
      } else value += char;
    }
    values.push(value.trim());
    return values;
  };

  const handleCsvFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCsvMessage(null);
    setCsvPreview([]);
    try {
      if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') {
        throw new Error('Selecciona un archivo CSV. Puedes abrir y guardar hojas de Excel como CSV UTF-8.');
      }
      const raw = (await file.text()).replace(/^\uFEFF/, '');
      const lines = raw.split(/\r?\n/).filter((line) => line.trim().length > 0);
      if (lines.length < 2) throw new Error('El archivo debe incluir encabezados y al menos un producto.');
      const delimiter = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : ',';
      const headers = parseCsvLine(lines[0], delimiter).map((v) => v.toLowerCase().replace(/[áà]/g, 'a').replace(/[éè]/g, 'e').replace(/\s+/g, '_'));
      const required = ['name', 'category', 'price'];
      const aliases: Record<string, string> = { nombre: 'name', producto: 'name', categoria: 'category', precio: 'price', sku: 'sku', descripcion: 'description', stock: 'stock_quantity', existencias: 'stock_quantity', compare_at_price: 'compare_at_price', precio_anterior: 'compare_at_price', variantes: 'variants', variant: 'variants', estado: 'stock_status' };
      const keys = headers.map((h) => aliases[h] || h);
      const missing = required.filter((key) => !keys.includes(key));
      if (missing.length) throw new Error('Faltan columnas obligatorias: nombre, categoría y precio.');
      const existingBySku = new Map(products.filter((p) => p.sku.trim()).map((p) => [p.sku.trim().toLowerCase(), p]));
      const seenSkus = new Set<string>();
      const rows = lines.slice(1).map((line, index) => {
        const cells = parseCsvLine(line, delimiter);
        const row = Object.fromEntries(keys.map((key, i) => [key, cells[i] ?? '']));
        const name = String(row.name || '').trim();
        const category = String(row.category || '').trim();
        const price = Number(String(row.price || '').replace(/[^0-9,.-]/g, '').replace(',', '.'));
        const sku = String(row.sku || '').trim();
        const matched = sku ? existingBySku.get(sku.toLowerCase()) : undefined;
        let error: string | undefined;
        if (sku && seenSkus.has(sku.toLowerCase())) error = 'SKU duplicado dentro del archivo.';
        if (sku) seenSkus.add(sku.toLowerCase());
        if (!name) error = 'Falta el nombre.';
        else if (!category) error = 'Falta la categoría.';
        else if (!categories.some((item) => item.name.toLowerCase() === category.toLowerCase())) error = 'La categoría no existe en esta tienda.';
        else if (!Number.isFinite(price) || price < 0) error = 'Precio inválido.';
        const stockRaw = String(row.stock_quantity || '').trim();
        const stockQuantity = stockRaw ? Number(stockRaw) : null;
        if (!error && stockRaw && (!Number.isInteger(stockQuantity) || (stockQuantity as number) < 0)) error = 'Existencias inválidas.';
        const statusRaw = String(row.stock_status || '').trim();
        const stockStatus = (['available', 'preorder', 'out_of_stock'].includes(statusRaw) ? statusRaw : (stockQuantity === 0 ? 'out_of_stock' : 'available')) as CatalogProduct['stockStatus'];
        const product: CatalogProduct = {
          ...(matched || {}),
          id: matched?.id || makeId('prod'),
          name,
          category: categories.find((item) => item.name.toLowerCase() === category.toLowerCase())?.name || category,
          price,
          compareAtPrice: Number(row.compare_at_price) > 0 ? Number(row.compare_at_price) : undefined,
          description: String(row.description || ''),
          imageUrl: matched?.imageUrl || STARTER_IMAGES[0].url,
          galleryUrls: matched?.galleryUrls || [],
          variants: String(row.variants || '').split('|').map((v) => v.trim()).filter(Boolean).length ? String(row.variants).split('|').map((v) => v.trim()).filter(Boolean) : (matched?.variants || ['Estándar']),
          sku,
          stockQuantity,
          stockStatus,
          featured: String(row.featured || '').toLowerCase() === 'true' || String(row.featured || '') === '1',
          consultationsCount: matched?.consultationsCount || 0,
          isPublic: matched?.isPublic === true,
        };
        return { line: index + 2, product, isUpdate: Boolean(matched), error };
      });
      const valid = rows.filter((row) => !row.error);
      // CSV imports populate internal inventory; the public quota is separate.
      setCsvPreview(rows);
      setCsvMessage(`Vista previa: ${rows.filter((row) => !row.error).length} válidos, ${rows.filter((row) => row.error).length} con errores. Los SKU existentes se actualizarán.`);
    } catch (error) {
      setCsvMessage(error instanceof Error ? error.message : 'No se pudo procesar el CSV.');
    }
  };

  const handleApplyCsv = async () => {
    const valid = csvPreview.filter((row) => !row.error);
    if (!valid.length) return;
    setSavingProduct(true);
    setCsvMessage(null);
    try {
      await onApplyCsvProducts(valid.map(({ product, isUpdate }) => ({ product, isNew: !isUpdate })));
      setCsvMessage(`Importación terminada: ${valid.length} productos procesados; ${valid.filter((row) => row.isUpdate).length} actualizados y ${valid.filter((row) => !row.isUpdate).length} nuevos.`);
      setCsvPreview([]);
    } catch (error) {
      setCsvMessage(error instanceof Error ? error.message : 'La importación se detuvo por un error al guardar.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ['sku','name','category','price','compare_at_price','description','stock_quantity','stock_status','featured','variants'];
    const quote = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const rows = products.map((product) => [
      product.sku, product.name, product.category, product.price, product.compareAtPrice || '',
      product.description, product.stockQuantity ?? '', product.stockStatus, product.featured ? 'true' : 'false',
      (product.variants || []).join('|'),
    ].map(quote).join(';'));
    const content = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `whatsshop-${store.slug}-productos.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        config?: Partial<CatalogConfig>;
        products?: CatalogProduct[];
      };
      if (!parsed?.config && !Array.isArray(parsed?.products)) {
        setFeedback('El archivo JSON no corresponde a un respaldo de catálogo válido.');
        return;
      }
      await onImportStoreJson(parsed);
      setFeedback('Respaldo de tienda restaurado correctamente.');
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudo leer el archivo JSON.'
      );
    }
    e.target.value = '';
  };

  const handleAddCategory = async () => {
    const clean = newCategoryName.trim();
    if (!clean) return;
    try {
      await onSaveCategory(clean);
      setNewCategoryName('');
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudo crear la categoría.'
      );
    }
  };

  const handleEditCategory = async (category: CategoryRecord) => {
    const nextName = window.prompt('Editar nombre de categoría', category.name)?.trim();
    if (!nextName || nextName === category.name) return;
    try {
      await onSaveCategory(nextName, category.id);
      setFeedback('Categoría actualizada correctamente.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No se pudo editar la categoría.');
    }
  };

  const requestDeleteCategory = (category: CategoryRecord) => {
    setCategoryDeleteError(null);
    setCategoryToDelete(category);
  };

  const closeDeleteCategory = () => {
    if (deletingCategory) return;
    setCategoryToDelete(null);
    setCategoryDeleteError(null);
  };

  const confirmDeleteCategory = async () => {
    if (!categoryToDelete || deletingCategory) return;
    const moved = productsInCategory(products, categoryToDelete.name).length;
    setDeletingCategory(true);
    setCategoryDeleteError(null);
    try {
      await onDeleteCategory(categoryToDelete.id);
      setFeedback(moved
        ? `Categoría «${categoryToDelete.name}» eliminada. ${moved} ${moved === 1 ? 'artículo quedó' : 'artículos quedaron'} en «${UNCATEGORIZED_LABEL}».`
        : `Categoría «${categoryToDelete.name}» eliminada.`);
      setCategoryToDelete(null);
    } catch (err) {
      setCategoryDeleteError(err instanceof Error ? err.message : 'No se pudo eliminar la categoría.');
    } finally {
      setDeletingCategory(false);
    }
  };

  const handleCopyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const whatsappCatalogUrl = buildWhatsAppCatalogUrl(config);

  return (
    <div className="studio-editor-shell merchant-dashboard-shell min-h-screen flex flex-col bg-[#F5F5F4] text-[#171716]">
      {/* Studio Top Toolbar */}
      <div className="studio-editor-toolbar min-h-16 px-4 sm:px-6 bg-white border-b border-black/10 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {onExitStudio && (
            <button
              type="button"
              onClick={onExitStudio}
              className="min-h-[40px] px-3.5 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg border border-black/10 hover:bg-black/5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{focusMode ? 'Inventario' : 'Panel'}</span>
            </button>
          )}
          <div className="hidden sm:block h-5 w-px bg-black/10" />
          <div className="min-w-0">
            <h1 className="text-sm font-semibold truncate">
              {focusMode ? 'Editar producto' : 'Editor'} · {config.storeName}
            </h1>
            <p className="text-xs text-neutral-500 truncate">
              {saveStatus === 'saving'
                ? 'Guardando cambios en la nube...'
                : saveStatus === 'error'
                  ? 'No se pudieron sincronizar los últimos cambios'
                  : `Sincronizado · /tienda/${store.slug}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              className="min-h-[40px] px-3 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 bg-white hover:bg-neutral-50 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Cerrar sesión</span>
            </button>
          )}
          <div className="hidden lg:inline-flex items-center p-1 bg-neutral-100 rounded-lg border border-black/5">
            <button
              type="button"
              onClick={() => setPreviewViewport('desktop')}
              className={`px-3 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                previewViewport === 'desktop'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Escritorio</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewViewport('mobile')}
              className={`px-3 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                previewViewport === 'mobile'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Móvil</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowMobilePreview((v) => !v)}
            className="min-h-[40px] px-3 py-2 lg:hidden inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/10 hover:bg-neutral-50 cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>{showMobilePreview ? 'Editar' : 'Vista previa'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyShareUrl}
            className="min-h-[40px] px-3.5 py-2 hidden sm:inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/10 hover:bg-neutral-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedLink ? 'Enlace copiado' : 'Copiar enlace'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenPublicStore}
            className="min-h-[40px] px-4 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg bg-[#171716] text-white hover:bg-neutral-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Abrir tienda</span>
          </button>
        </div>
      </div>

      {/* Split Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left Controls Sidebar */}
        <aside
          className={`w-full lg:w-[440px] xl:w-[470px] bg-white border-r border-black/10 flex-col lg:h-[calc(100vh-4rem)] ${
            showMobilePreview ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Tab Strip */}
          <div style={focusMode ? { display: 'none' } : undefined} className="studio-editor-tabs px-3 sm:px-4 pt-3 pb-3 border-b border-neutral-200 grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-7 gap-2 bg-slate-100">
            {[
              { id: 'products' as StudioTab, label: 'Productos', icon: Store },
              { id: 'design' as StudioTab, label: 'Diseño', icon: Palette },
              { id: 'hero' as StudioTab, label: 'Portada', icon: ImagePlus },
              { id: 'carousel' as StudioTab, label: 'Carrusel', icon: Images },
              { id: 'brand' as StudioTab, label: 'Negocio', icon: SlidersHorizontal },
              { id: 'whatsapp' as StudioTab, label: 'Compartir', icon: MessageCircle },
              ...(allowAdvanced ? [{ id: 'import' as StudioTab, label: 'Administración avanzada', icon: FileSpreadsheet }] : []),
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    // Preserve the draft when switching sections.
                  }}
                  aria-label={tab.id === 'import' ? 'Administración avanzada' : tab.label}
                  title={tab.id === 'import' ? 'Administración avanzada' : tab.label}
                  className={`studio-editor-tab min-h-[68px] min-w-0 w-full px-2 py-2.5 flex flex-col items-center justify-center gap-2 text-xs leading-tight font-semibold border-2 rounded-xl transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-800 text-white border-emerald-800 shadow-sm'
                      : 'bg-white text-slate-800 border-slate-300 hover:border-emerald-700 hover:bg-emerald-50'
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  <span className="min-w-0 max-w-full text-center whitespace-normal break-words">{tab.id === 'import' ? 'Avanzado' : tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-6">
            {feedback && (
              <div className="p-3.5 rounded-lg bg-neutral-100 border border-black/10 text-xs flex items-start justify-between gap-3">
                <span>{feedback}</span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="text-neutral-500 hover:text-neutral-900 font-medium cursor-pointer shrink-0"
                >
                  Cerrar
                </button>
              </div>
            )}


            {activeTab === 'hero' && (
              <div className="space-y-5">
                <div><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-700">Constructor visual</p><h2 className="mt-1 text-lg font-semibold text-neutral-900">Diseña la portada de tu tienda</h2><p className="mt-1 text-xs text-neutral-600">Cada cambio se refleja en la vista previa y se guarda solo para esta tienda.</p></div>
                <section className="rounded-xl border border-black/10 p-3 space-y-3">
                  <h3 className="text-xs font-semibold text-neutral-900">Contenido del banner</h3>
                  <label className="block text-xs font-medium text-neutral-700">Ubicación del banner<select value={config.heroDesign?.position || 'after-header'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,position:e.target.value as NonNullable<typeof config.heroDesign>['position']}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="after-header">Debajo del encabezado</option><option value="before-categories">Antes de las categorías</option><option value="after-categories">Después de las categorías</option><option value="before-products">Antes de los productos</option><option value="after-products">Después de los productos</option><option value="bottom">Al final del catálogo</option></select></label>
                  <label className="block text-xs font-medium text-neutral-700">Etiqueta superior<input value={config.heroDesign?.eyebrow ?? ''} placeholder="Ej. RESTAURANTE · PEDIDOS EN LÍNEA" onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,eyebrow:e.target.value}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"/></label>
                  <label className="block text-xs font-medium text-neutral-700">Título principal<input value={config.heroDesign?.title ?? ''} placeholder={config.storyTitle || 'Título del banner'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,title:e.target.value}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"/></label>
                  <label className="block text-xs font-medium text-neutral-700">Descripción<textarea value={config.heroDesign?.description ?? ''} placeholder={config.tagline || 'Describe tu comercio'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,description:e.target.value}})} rows={3} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"/></label>
                  <label className="block text-xs font-medium text-neutral-700">Texto del botón<input value={config.heroDesign?.ctaLabel ?? ''} placeholder={config.heroCtaLabel || 'Ver catálogo'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,ctaLabel:e.target.value}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"/></label>
                  <label className="block text-xs font-medium text-neutral-700">Accesos rápidos (separados por coma)<input value={(config.heroDesign?.chips ?? []).join(', ')} placeholder="Novedades, Ofertas, Destacados" onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,chips:e.target.value.split(',').map(v=>v.trim()).filter(Boolean).slice(0,10)}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"/></label>
                  <button type="button" disabled={uploadingImage} onClick={()=>heroDesignFileInputRef.current?.click()} className="w-full rounded-lg bg-neutral-900 px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50 disabled:cursor-wait">{uploadingImage?'Subiendo imagen…':'Cambiar imagen de portada'}</button>
                  <input
                    ref={heroDesignFileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(event) => handleUploadStoreAsset(event, 'hero')}
                    className="hidden"
                  />
                  <label className="block text-xs font-medium text-neutral-700">Agregar imágenes a la portada (hasta 10)
                    <input type="file" accept="image/*" multiple disabled={uploadingImage} onChange={handleUploadHeroSlides} className="mt-1 block w-full text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-neutral-900 file:px-3 file:py-2 file:text-white"/>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-xs font-medium text-neutral-700">Transición entre imágenes
                      <select value={config.heroDesign?.transition || 'fade'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,transition:e.target.value as 'fade'|'slide'|'crossfade'|'zoom'}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm">
                        <option value="fade">Desvanecer</option><option value="slide">Deslizar lateralmente</option><option value="crossfade">Fundido cruzado</option><option value="zoom">Zoom suave</option>
                      </select>
                    </label>
                    <label className="block text-xs font-medium text-neutral-700">Tiempo por imagen
                      <select value={config.heroDesign?.intervalSeconds || 5} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,intervalSeconds:Number(e.target.value)}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm">
                        <option value={3}>3 segundos</option><option value={5}>5 segundos</option><option value={7}>7 segundos</option><option value={10}>10 segundos</option>
                      </select>
                    </label>
                  </div>
                  {(config.heroDesign?.images || []).length > 0 && <div className="grid grid-cols-3 gap-2">{config.heroDesign!.images!.map((url,index)=><div key={url} className="relative overflow-hidden rounded-lg border"><img src={url} alt={`Portada ${index+1}`} className="h-16 w-full object-cover"/><button type="button" onClick={()=>{const next=config.heroDesign!.images!.filter((_,i)=>i!==index);onUpdateConfig({heroImageUrl:next[0]||'',heroDesign:{...config.heroDesign,images:next}})}} className="absolute right-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white">Quitar</button></div>)}</div>}
                  {config.heroImageUrl && <div className="overflow-hidden rounded-lg border border-black/10 bg-neutral-100"><ResilientImage src={config.heroImageUrl} alt={`Vista previa del banner de ${config.storeName}`} fallbackTitle={config.storeName} className="h-36 w-full object-cover"/></div>}
                  <p className="text-[11px] leading-5 text-neutral-500">Selecciona una imagen desde tu dispositivo. WhatsShop la optimiza y la adapta al marco existente sin cambiar sus dimensiones. La vista previa se actualiza automáticamente y el cambio se guarda solo para esta tienda.</p>
                </section>
                <section className="rounded-xl border border-black/10 p-3 space-y-3">
                  <h3 className="text-xs font-semibold text-neutral-900">Tarjetas del banner (hasta 4)</h3>
                  {editableHeroCards.map((card, index) => <div key={index} className="rounded-lg border border-black/10 p-2.5 space-y-2">
                    <div className="flex items-center justify-between"><span className="text-[11px] font-semibold">Tarjeta {index+1}</span><button type="button" onClick={()=>onUpdateConfig({heroDesign:{...config.heroDesign,cards:editableHeroCards.filter((_,i)=>i!==index)}})} className="text-[11px] text-rose-700">Eliminar</button></div>
                    <div className="grid grid-cols-[64px_1fr] gap-2"><label className="text-[11px]">Icono<input value={card.icon || ''} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,cards:editableHeroCards.map((item,i)=>i===index?{...item,icon:e.target.value}:item)}})} className="mt-1 w-full rounded border px-2 py-2"/></label><label className="text-[11px]">Título<input value={card.title} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,cards:editableHeroCards.map((item,i)=>i===index?{...item,title:e.target.value}:item)}})} className="mt-1 w-full rounded border px-2 py-2"/></label></div>
                    <label className="block text-[11px]">Descripción<textarea rows={2} value={card.description} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,cards:editableHeroCards.map((item,i)=>i===index?{...item,description:e.target.value}:item)}})} className="mt-1 w-full rounded border px-2 py-2"/></label>
                  </div>)}
                  <button type="button" disabled={editableHeroCards.length>=4} onClick={()=>onUpdateConfig({heroDesign:{...config.heroDesign,cards:[...editableHeroCards,{icon:'✦',title:'Nueva tarjeta',description:'Describe un beneficio o característica'}]}})} className="w-full rounded-lg border border-dashed border-black/20 px-3 py-2 text-xs font-semibold disabled:opacity-40">+ Agregar tarjeta</button>
                </section>
                <section className="rounded-xl border border-black/10 p-3 space-y-3">
                  <h3 className="text-xs font-semibold text-neutral-900">Distribución y tamaño</h3>
                  <label className="block text-xs font-medium text-neutral-700">Ancho del banner<select value={config.heroDesign?.width || 'wide'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,width:e.target.value as 'standard'|'wide'|'full'}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="standard">Estándar</option><option value="wide">Amplio</option><option value="full">Todo el ancho disponible</option></select></label>
                  <label className="block text-xs font-medium text-neutral-700">Posición vertical del contenido<select value={config.heroDesign?.verticalPosition || 'center'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,verticalPosition:e.target.value as 'top'|'center'|'bottom'}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="top">Arriba</option><option value="center">Centro</option><option value="bottom">Abajo</option></select></label>
                  <label className="block text-xs font-medium text-neutral-700">Posición de las tarjetas<select value={config.heroDesign?.cardPosition || 'right'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,cardPosition:e.target.value as 'left'|'right'}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="left">Izquierda</option><option value="right">Derecha</option></select></label>
                  <div className="grid grid-cols-3 gap-2 text-[11px]">{[['showChips','Accesos'],['showCta','Botón'],['showCards','Tarjetas']].map(([key,label])=><label key={key} className="flex items-center gap-1"><input type="checkbox" checked={config.heroDesign?.[key as 'showChips'|'showCta'|'showCards'] !== false} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,[key]:e.target.checked}})}/>{label}</label>)}</div>
                  <label className="block text-xs font-medium text-neutral-700">Estilo<select value={config.heroLayout} onChange={e=>onUpdateConfig({heroLayout:e.target.value as HeroLayoutId})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="split">Imagen y texto dividido</option><option value="centered">Centrado</option><option value="compact">Compacto</option></select></label>
                  <label className="block text-xs font-medium text-neutral-700">Altura<select value={config.heroDesign?.height || 'large'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,height:e.target.value as 'small'|'medium'|'large'|'full'}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="small">Baja</option><option value="medium">Media</option><option value="large">Grande</option><option value="full">Pantalla completa</option></select></label>
                  <label className="block text-xs font-medium text-neutral-700">Alineación del texto<select value={config.heroDesign?.alignment || 'left'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,alignment:e.target.value as 'left'|'center'|'right'}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="left">Izquierda</option><option value="center">Centro</option><option value="right">Derecha</option></select></label>
                  <label className="block text-xs font-medium text-neutral-700">Posición de imagen<select value={config.heroDesign?.imagePosition || 'center'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,imagePosition:e.target.value as 'left'|'center'|'right'|'top'|'bottom'}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="left">Izquierda</option><option value="center">Centro</option><option value="right">Derecha</option><option value="top">Arriba</option><option value="bottom">Abajo</option></select></label>
                </section>
                <section className="rounded-xl border border-black/10 p-3 space-y-3">
                  <h3 className="text-xs font-semibold text-neutral-900">Marco de la portada</h3>
                  <label className="flex items-center justify-between gap-3 text-xs font-medium text-neutral-700"><span>Mostrar marco</span><input type="checkbox" checked={config.heroDesign?.frameEnabled !== false} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,frameEnabled:e.target.checked}})} className="h-4 w-4 accent-emerald-700"/></label>
                  <label className="block text-xs font-medium text-neutral-700">Diseño del marco<select value={config.heroDesign?.frameStyle || 'gradient'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,frameStyle:e.target.value as 'solid'|'gradient'|'double'|'dashed'|'dotted'}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="gradient">Degradado elegante</option><option value="solid">Color sólido</option></select></label>
                  <div className="grid grid-cols-2 gap-3"><label className="text-xs font-medium text-neutral-700">Color principal<input type="color" value={config.heroDesign?.frameColor || '#8B5E3C'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,frameColor:e.target.value}})} className="mt-1 h-10 w-full rounded border border-black/10"/></label><label className="text-xs font-medium text-neutral-700">Color del degradado<input type="color" value={config.heroDesign?.frameEndColor || '#D6B38A'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,frameEndColor:e.target.value}})} className="mt-1 h-10 w-full rounded border border-black/10"/></label></div>
                  <label className="block text-xs font-medium text-neutral-700">Grosor del marco exterior: {config.heroDesign?.frameWidth ?? 4}px<input type="range" min="0" max="40" step="1" value={config.heroDesign?.frameWidth ?? 4} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,frameWidth:Number(e.target.value),frameEnabled:Number(e.target.value)>0}})} className="mt-2 w-full"/></label>
                  <p className="text-[11px] leading-5 text-neutral-500">Estos controles modifican únicamente el marco exterior original de la portada. No se dibuja un borde adicional dentro de la imagen. Pon el grosor en 0 o desactiva «Mostrar marco» para retirarlo.</p>
                  <h3 className="text-xs font-semibold text-neutral-900">Apariencia</h3>
                  <div className="grid grid-cols-2 gap-3"><label className="text-xs font-medium">Fondo<input type="color" value={config.heroDesign?.backgroundColor || '#111827'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,backgroundColor:e.target.value}})} className="mt-1 h-10 w-full rounded border border-black/10"/></label><label className="text-xs font-medium">Texto<input type="color" value={config.heroDesign?.textColor || '#ffffff'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,textColor:e.target.value}})} className="mt-1 h-10 w-full rounded border border-black/10"/></label></div>
                  <div className="grid grid-cols-2 gap-3"><label className="text-xs font-medium">Color del botón<input type="color" value={config.heroDesign?.accentColor || '#34d399'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,accentColor:e.target.value}})} className="mt-1 h-10 w-full rounded border border-black/10"/></label><label className="text-xs font-medium">Fondo de tarjetas<input type="color" value={config.heroDesign?.cardBackgroundColor || '#202020'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,cardBackgroundColor:e.target.value}})} className="mt-1 h-10 w-full rounded border border-black/10"/></label></div>
                  <label className="block text-xs font-medium text-neutral-700">Esquinas<select value={config.heroDesign?.radius || 'large'} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,radius:e.target.value as 'none'|'small'|'medium'|'large'}})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="none">Rectas</option><option value="small">Pequeñas</option><option value="medium">Medias</option><option value="large">Redondeadas</option></select></label>
                  <label className="block text-xs font-medium text-neutral-700">Oscurecimiento: {config.heroDesign?.overlay ?? 35}%<input type="range" min="0" max="80" value={config.heroDesign?.overlay ?? 35} onChange={e=>onUpdateConfig({heroDesign:{...config.heroDesign,overlay:Number(e.target.value)}})} className="mt-2 w-full"/></label>
                </section>
                <div className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900">El banner es independiente para cada comercio y categoría. Puedes personalizar contenido, imagen, tarjetas, distribución y visibilidad. Usa Guardar para aplicar los cambios.</div>
              </div>
            )}

            

            {activeTab === 'carousel' && (() => {
              const carousel = config.imageCarousel || { enabled: true, images: [], position: 'after-hero' as const, ratio: '16:7' as const, backgroundColor: '#f3f4f6', radius: 'medium' as const, autoplay: true };
              const updateCarousel = (patch: Partial<typeof carousel>) => onUpdateConfig({ imageCarousel: { ...carousel, ...patch, images: (patch.images || carousel.images).slice(0,5) } });
              const positions = [{value:'after-hero',label:'Debajo de la portada'},{value:'before-categories',label:'Antes de las categorías'},{value:'after-categories',label:'Debajo de las categorías'},{value:'before-products',label:'Antes de los productos'},{value:'after-products',label:'Debajo de los productos'},{value:'bottom',label:'Al final de la tienda'}] as const;
              return <div className="space-y-5">
                <div><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-700">Galería promocional</p><h2 className="mt-1 text-lg font-semibold text-neutral-900">Carrusel de imágenes</h2><p className="mt-1 text-xs text-neutral-600">Disponible para todas las categorías de tiendas. Puedes subir hasta cinco imágenes y elegir exactamente dónde aparece.</p></div>
                <label className="flex items-center justify-between gap-3 rounded-xl border border-black/10 p-3 text-sm"><span className="font-medium">Mostrar carrusel en la tienda</span><input type="checkbox" checked={carousel.enabled} onChange={e=>updateCarousel({enabled:e.target.checked})} className="h-5 w-5 accent-emerald-700"/></label>
                <section className="rounded-xl border border-black/10 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-semibold">Imágenes ({carousel.images.length}/5)</h3><button type="button" disabled={uploadingImage || carousel.images.length >= 5} onClick={()=>carouselFileInputRef.current?.click()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-neutral-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"><Upload className="h-3.5 w-3.5"/>{uploadingImage?'Subiendo…':'Subir imágenes'}</button></div>
                  <input ref={carouselFileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleUploadCarouselImages}/>
                  <p className="text-[11px] text-neutral-500">Admite JPG, PNG, WebP y AVIF. Las imágenes se optimizan conservando su proporción original. No se recortan: se muestran completas dentro del marco.</p>
                  {carousel.images.length === 0 && <div className="rounded-lg border border-dashed border-black/20 p-6 text-center text-xs text-neutral-500">Todavía no hay imágenes. Sube hasta cinco imágenes promocionales.</div>}
                  <div className="grid grid-cols-2 gap-3">{carousel.images.map((image,index)=><div key={image.url} className="overflow-hidden rounded-lg border border-black/10 bg-neutral-100"><div className="flex w-full items-center justify-center overflow-hidden p-2 sm:p-3" style={{ aspectRatio: carousel.ratio.replace(':', ' / '), backgroundColor: carousel.backgroundColor || '#f3f4f6' }}><img src={image.url} alt={image.alt || 'Imagen del carrusel'} className="h-full w-full object-contain" loading="lazy"/></div><div className="flex items-center justify-between gap-2 p-2"><span className="truncate text-[10px] text-neutral-600">Imagen {index+1}</span><button type="button" onClick={()=>updateCarousel({images:carousel.images.filter((_,i)=>i!==index)})} className="rounded p-1 text-red-600" aria-label={`Eliminar imagen ${index+1}`}><Trash2 className="h-4 w-4"/></button></div></div>)}</div>
                </section>
                <section className="rounded-xl border border-black/10 p-3 space-y-3"><h3 className="text-xs font-semibold">Ubicación y diseño</h3>
                  <label className="block text-xs font-medium">Posición dentro de la tienda<select value={carousel.position} onChange={e=>updateCarousel({position:e.target.value as typeof carousel.position})} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm">{positions.map(p=><option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="text-xs font-medium">Proporción del carrusel<select value={carousel.ratio} onChange={e=>updateCarousel({ratio:e.target.value as typeof carousel.ratio})} className="mt-1 h-10 w-full rounded-lg border border-black/15 bg-white px-2"><option value="16:7">Panorámico 16:7</option><option value="16:9">Horizontal 16:9</option><option value="4:3">Clásico 4:3</option><option value="1:1">Cuadrado 1:1</option></select></label>
                    <label className="text-xs font-medium">Esquinas<select value={carousel.radius} onChange={e=>updateCarousel({radius:e.target.value as typeof carousel.radius})} className="mt-1 h-10 w-full rounded-lg border border-black/15 bg-white px-2"><option value="none">Rectas</option><option value="small">Pequeñas</option><option value="medium">Medias</option><option value="large">Redondas</option></select></label>
                    <label className="col-span-2 text-xs font-medium">Fondo de adaptación<input type="color" value={carousel.backgroundColor} onChange={e=>updateCarousel({backgroundColor:e.target.value})} className="mt-1 h-10 w-full rounded border border-black/10"/></label>
                  </div>
                  <p className="text-[11px] leading-5 text-neutral-500">El marco conserva esta proporción en móviles y computadoras. Cada foto se ajusta completa dentro del espacio, sin recortar su contenido.</p>
                  <p className="text-[11px] leading-5 text-neutral-500">{carousel.images.length > 2 ? "Con las imágenes que subas (hasta cinco), el carrusel avanza continuamente de derecha a izquierda." : "El carrusel se adapta automáticamente a la cantidad de imágenes que subas."}</p>
                </section>
                <p className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900">El carrusel ya aparece por defecto en todas las tiendas, incluso antes de subir imágenes. Al cargar fotos, se actualiza la vista previa en vivo y se publica automáticamente en esta tienda. El marco conserva su proporción y las imágenes se muestran completas.</p>
              </div>;
            })()}

            {/* TAB 1: DESIGN */}
            {activeTab === 'design' && (
              <div className="space-y-7">
                <section className="rounded-xl border border-emerald-900/15 bg-emerald-50/40 p-4 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-800">Operación de {categoryExperience.collectionLabel.toLocaleLowerCase()}</p>
                      <h2 className="mt-1 text-sm font-semibold text-neutral-900">Control de calidad del catálogo</h2>
                      <p className="mt-1 text-xs text-neutral-600">Revisa disponibilidad y qué tan completas están las fichas de tus {categoryExperience.itemLabel}s.</p>
                    </div>
                    <button type="button" onClick={() => setActiveTab('products')} className="min-h-[36px] rounded-lg bg-neutral-900 px-3 py-2 text-xs font-semibold text-white hover:bg-neutral-700">Revisar catálogo →</button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-lg border border-black/5 bg-white p-3"><p className="text-[10px] text-neutral-500">Total</p><p className="mt-1 text-xl font-semibold tabular-nums text-neutral-900">{products.length}</p></div>
                    <div className="rounded-lg border border-black/5 bg-white p-3"><p className="text-[10px] text-neutral-500">Disponibles</p><p className="mt-1 text-xl font-semibold tabular-nums text-emerald-700">{categoryCatalogSummary.available}</p></div>
                    <div className="rounded-lg border border-black/5 bg-white p-3"><p className="text-[10px] text-neutral-500">Agotados</p><p className="mt-1 text-xl font-semibold tabular-nums text-rose-700">{categoryCatalogSummary.outOfStock}</p></div>
                    <div className="rounded-lg border border-black/5 bg-white p-3"><p className="text-[10px] text-neutral-500">Fichas por completar</p><p className="mt-1 text-xl font-semibold tabular-nums text-amber-700">{categoryCatalogSummary.incomplete}</p></div>
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-semibold text-neutral-800">Datos propios de tu actividad</h3><span className="text-[10px] text-neutral-500">Completitud por campo</span></div>
                    {categoryFieldCoverage.map((field) => (
                      <div key={field.key} className="space-y-1">
                        <div className="flex items-center justify-between gap-3 text-[11px]"><span className="font-medium text-neutral-700">{field.label}</span><span className="tabular-nums text-neutral-500">{field.completed}/{field.total}</span></div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full bg-emerald-700 transition-all" style={{ width: field.percent + '%' }} /></div>
                      </div>
                    ))}
                    {products.length === 0 && <p className="text-[11px] text-neutral-500">Agrega tu primer {categoryExperience.itemLabel} para comenzar a medir la calidad de las fichas.</p>}
                  </div>
                </section>
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-neutral-900">
                      Paleta de colores
                    </h2>
                    {config.customAccent && (
                      <button
                        type="button"
                        onClick={() => onUpdateConfig({ customAccent: undefined })}
                        className="text-xs text-neutral-500 hover:text-neutral-900 underline cursor-pointer"
                      >
                        Restaurar acento
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(Object.keys(THEME_PALETTES) as ThemePresetId[]).map((presetKey) => {
                      const palette = THEME_PALETTES[presetKey];
                      const active = config.themePreset === presetKey;
                      return (
                        <button
                          key={presetKey}
                          type="button"
                          onClick={() =>
                            onUpdateConfig({ themePreset: presetKey, customAccent: undefined })
                          }
                          className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-[#171716] bg-neutral-50'
                              : 'border-black/10 hover:border-black/25'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-2">
                            <span
                              className="w-4 h-4 rounded-full border border-black/15"
                              style={{ backgroundColor: palette.canvas }}
                            />
                            <span
                              className="w-4 h-4 rounded-full border border-black/15"
                              style={{ backgroundColor: palette.ink }}
                            />
                            <span
                              className="w-4 h-4 rounded-full border border-black/15"
                              style={{ backgroundColor: palette.accent }}
                            />
                          </div>
                          <p className="text-xs font-semibold text-neutral-900">
                            {palette.name}
                          </p>
                          <p className="text-[11px] text-neutral-500 mt-0.5 line-clamp-2">
                            {palette.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-4 border-t border-black/5">
                    <label
                      htmlFor="custom-accent-picker"
                      className="text-xs font-medium text-neutral-700"
                    >
                      Color de acento personalizado
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono-num text-neutral-500">
                        {config.customAccent || THEME_PALETTES[config.themePreset].accent}
                      </span>
                      <input
                        id="custom-accent-picker"
                        type="color"
                        aria-label="Elegir color de acento de la tienda"
                        title="Elegir color de acento de la tienda"
                        value={config.customAccent || THEME_PALETTES[config.themePreset].accent}
                        onChange={(e) => onUpdateConfig({ customAccent: e.currentTarget.value })}
                        className="store-design-color-picker h-11 w-11 min-h-11 min-w-11 rounded-lg border border-black/20 cursor-pointer bg-transparent p-1 touch-manipulation"
                      />
                    </div>
                  </div>
                </section>

                <section className="space-y-3 pt-5 border-t border-black/10">
                  <h2 className="text-xs font-semibold text-neutral-900">Tipografía</h2>
                  <div className="space-y-2">
                    {(Object.keys(FONT_PAIRINGS) as FontPairingId[]).map((fontKey) => {
                      const pairing = FONT_PAIRINGS[fontKey];
                      const active = config.fontPairing === fontKey;
                      return (
                        <button
                          key={fontKey}
                          type="button"
                          onClick={() => onUpdateConfig({ fontPairing: fontKey })}
                          className={`w-full px-3.5 py-2.5 rounded-lg border text-left flex items-center justify-between transition-colors cursor-pointer ${
                            active
                              ? 'border-[#171716] bg-neutral-50'
                              : 'border-black/10 hover:border-black/25'
                          }`}
                        >
                          <div>
                            <p className="text-xs font-semibold text-neutral-900">
                              {pairing.name}
                            </p>
                            <p className="text-[11px] text-neutral-500">
                              {pairing.subtitle}
                            </p>
                          </div>
                          {active && <Check className="w-4 h-4 text-neutral-900" />}
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-4 pt-5 border-t border-black/10">
                  <h2 className="text-xs font-semibold text-neutral-900">
                    Estructura de la vitrina
                  </h2>

                  <div className="space-y-2 rounded-xl border border-emerald-900/15 bg-emerald-50/60 p-3">
                    <div>
                      <h3 className="text-xs font-semibold text-neutral-900">Experiencia de la tienda</h3>
                      <p className="mt-1 text-[11px] leading-relaxed text-neutral-600">Elige una estructura completa. En restaurantes, la portada es neutral: no impone platos, fotos ni promociones. Tú decides qué contenido e imagen mostrar.</p>
                    </div>
                    <select value={config.storefrontLayout || 'auto'} onChange={(e) => onUpdateConfig({ storefrontLayout: e.target.value as CatalogConfig['storefrontLayout'] })} className="w-full min-h-[42px] rounded-lg border border-black/15 bg-white px-3 py-2 text-xs">
                      <option value="auto">Automático según categoría</option>
                      <option value="grocery-market">Mercado / supermercado online</option>
                      <option value="restaurant-menu">Restaurante / menú digital</option>
                      <option value="property-portal">Portal inmobiliario</option>
                      <option value="vehicle-market">Concesionario / venta de vehículos</option>
                      <option value="rental-car-booking">Renta de autos / flota y reservas</option>
                      <option value="travel-booking">Agencia de viajes / paquetes</option>
                      <option value="hotel-booking">Hotel / reservas de hospedaje</option>
                      <option value="fashion-editorial">Moda / tienda editorial</option>
                      <option value="service-booking">Servicios / citas</option>
                      <option value="classic-store">Tienda clásica</option>
                    </select>
                    <p className="text-[10px] text-neutral-500">La selección se guarda en la configuración de esta tienda y no modifica los productos ni el inventario.</p>
                  </div>

                  <div className="space-y-2">
                    <div><span className="text-xs font-medium text-neutral-800">{isRestaurantStore ? "Estilo de portada del restaurante" : "Estilo de portada"}</span><p className="mt-1 text-[10px] text-neutral-500">Selecciona una variante y comprueba el resultado en la vista previa. La portada no incluye comidas ni promociones predeterminadas; usa únicamente el contenido y la foto que el restaurante configure. Se adapta a móvil, tablet y escritorio.</p></div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'split', label: 'Dividido' },
                          { id: 'centered', label: 'Centrado' },
                          { id: 'compact', label: 'Compacto' },
                        ] as { id: HeroLayoutId; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateConfig({ heroLayout: opt.id })}
                          className={`min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                            config.heroLayout === opt.id
                              ? 'bg-[#171716] text-white border-[#171716]'
                              : 'border-black/10 text-neutral-700 hover:bg-neutral-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs font-medium text-neutral-700">Presentación de productos</span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {([
                        { id: 'mosaic', label: 'Mosaico', hint: 'Destacados grandes' },
                        { id: 'grid', label: 'Cuadrícula', hint: 'Tarjetas equilibradas' },
                        { id: 'list', label: 'Lista', hint: 'Más detalles' },
                        { id: 'compact', label: 'Compacto', hint: 'Más productos' },
                      ] as const).map((mode) => (
                        <button key={mode.id} type="button" onClick={() => onUpdateConfig({ productDisplayMode: mode.id })}
                          aria-pressed={(config.productDisplayMode || 'grid') === mode.id}
                          className={`min-h-[58px] rounded-lg border px-2 py-2 text-left transition-colors cursor-pointer ${(config.productDisplayMode || 'grid') === mode.id ? 'border-[#171716] bg-[#171716] text-white' : 'border-black/10 text-neutral-700 hover:bg-neutral-50'}`}>
                          <span className="block text-xs font-semibold">{mode.label}</span>
                          <span className={`mt-1 block text-[9px] ${(config.productDisplayMode || 'grid') === mode.id ? 'text-white/70' : 'text-neutral-500'}`}>{mode.hint}</span>
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-neutral-500">Se guarda para esta tienda y se adapta a móviles y computadoras.</p>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <span className="text-xs text-neutral-600">Columnas</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {([3, 2] as const).map((cols) => (
                          <button
                            key={cols}
                            type="button"
                            onClick={() => onUpdateConfig({ gridColumns: cols })}
                            className={`min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                              config.gridColumns === cols
                                ? 'bg-[#171716] text-white border-[#171716]'
                                : 'border-black/10 text-neutral-700 hover:bg-neutral-50'
                            }`}
                          >
                            {cols} col
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <span className="text-xs text-neutral-600">Foto producto</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['4:3', '1:1'] as ImageRatioId[]).map((ratio) => (
                          <button
                            key={ratio}
                            type="button"
                            onClick={() => onUpdateConfig({ imageRatio: ratio })}
                            className={`min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                              config.imageRatio === ratio
                                ? 'bg-[#171716] text-white border-[#171716]'
                                : 'border-black/10 text-neutral-700 hover:bg-neutral-50'
                            }`}
                          >
                            {ratio}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs text-neutral-600">Bordes de tarjetas y botones</span>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'sharp', label: 'Recto' },
                          { id: 'soft', label: 'Suave' },
                          { id: 'rounded', label: 'Redondo' },
                        ] as { id: CardRadiusId; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateConfig({ cardRadius: opt.id })}
                          className={`min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                            config.cardRadius === opt.id
                              ? 'bg-[#171716] text-white border-[#171716]'
                              : 'border-black/10 text-neutral-700 hover:bg-neutral-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                <section className="space-y-3 pt-5 border-t border-black/10">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="announcement-toggle"
                      className="text-xs font-semibold text-neutral-900"
                    >
                      Cintillo superior de anuncio
                    </label>
                    <input
                      id="announcement-toggle"
                      type="checkbox"
                      checked={config.showAnnouncement}
                      onChange={(e) =>
                        onUpdateConfig({ showAnnouncement: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#171716] cursor-pointer"
                    />
                  </div>
                  {config.showAnnouncement && (
                    <input
                      type="text"
                      value={config.announcementText}
                      onChange={(e) =>
                        onUpdateConfig({ announcementText: e.target.value })
                      }
                      placeholder="Texto del anuncio superior..."
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                    />
                  )}
                </section>
              </div>
            )}

            {/* TAB 2: PRODUCTS & CATEGORIES */}
            {focusMode && activeTab === 'products' && (!editingProduct || !editorVisible) && (
              <div className="space-y-3 rounded-xl border border-black/10 bg-white p-4">
                <h2 className="text-base font-bold text-slate-900">{focusProduct ? focusProduct.name : 'Producto no disponible'}</h2>
                <p className="text-sm text-slate-600">{focusProduct ? 'El formulario de este producto está cerrado.' : 'Este producto ya no existe en el inventario de esta tienda.'}</p>
                <div className="flex flex-wrap gap-2">
                  {focusProduct && <button type="button" onClick={openFocusProduct} className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800">Editar producto</button>}
                  <button type="button" onClick={() => onExitStudio?.()} className="min-h-11 rounded-lg border border-black/15 bg-white px-4 text-sm font-semibold">Volver a Inventario</button>
                </div>
              </div>
            )}
            {!focusMode && activeTab === 'products' && (!editingProduct || !editorVisible) && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold">
                      {isLaPasaditaCatalogOnly ? 'Productos del catálogo' : 'Inventario'} ({products.length}) · Publicados ({publishedProductCount})
                    </h2>
                    {isLaPasaditaCatalogOnly && <p className="mt-1 text-[11px] text-emerald-800">Crea y publica productos directamente aquí. No necesitas Inventario, POS ni Contabilidad.</p>}
                    <p className="text-[11px] text-neutral-500 tabular-nums">
                      Plan {store.plan.toUpperCase()} · Almacenamiento{' '}
                      {(profile.storageUsedBytes / (1024 * 1024)).toFixed(1)} MB /{' '}
                      {planLimits.maxStorageMb} MB
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={startNewProduct}
                    disabled={categories.length === 0}
                    title={categories.length === 0 ? 'Crea primero una categoría' : 'Crear un producto directamente en el catálogo'}
                    className="min-h-[40px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg bg-[#171716] text-white hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Agregar producto</span>
                  </button>
                </div>

                <section className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 space-y-2">
                  <div><h3 className="text-xs font-bold text-indigo-950">Presentación del catálogo</h3><p className="text-[11px] text-indigo-800">Elige cómo se mostrarán los artículos en esta tienda, sin importar su categoría comercial.</p></div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {([{id:'mosaic',label:'Mosaico'},{id:'grid',label:'Cuadrícula'},{id:'list',label:'Lista'},{id:'compact',label:'Compacto'}] as const).map(mode => <button key={mode.id} type="button" aria-pressed={(config.productDisplayMode || 'grid') === mode.id} onClick={() => onUpdateConfig({productDisplayMode:mode.id})} className={`min-h-11 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${(config.productDisplayMode || 'grid') === mode.id ? 'border-indigo-900 bg-indigo-900 text-white' : 'border-indigo-200 bg-white text-indigo-950 hover:bg-indigo-100'}`}>{mode.label}</button>)}
                  </div>
                </section>
                {/* Category Manager Accordion */}
                <div className="border border-emerald-300 rounded-lg bg-emerald-50/80 shadow-sm">
                  <button
                    type="button"
                    onClick={() => setShowCategoryManager((v) => !v)}
                    className="w-full min-h-12 px-3.5 py-3 flex items-center justify-between text-sm font-bold text-emerald-950 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Tag className="w-4 h-4 text-emerald-800" />
                      <span>Categorías ({categories.length})</span>
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      {showCategoryManager ? 'Ocultar' : 'Administrar'}
                    </span>
                  </button>

                  {showCategoryManager && (
                    <div className="px-3.5 pb-3.5 pt-1 border-t border-black/10 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newCategoryName}
                          onChange={(e) => setNewCategoryName(e.target.value)}
                          placeholder="Escribe el nombre de la categoría..."
                          className="min-w-0 flex-1 px-3 py-2.5 text-sm rounded-lg border border-emerald-300 bg-white text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                        <button
                          type="button"
                          onClick={handleAddCategory}
                          disabled={!newCategoryName.trim()}
                          className="min-h-[40px] px-4 py-2 text-xs font-bold rounded-lg bg-emerald-700 text-white shadow-sm hover:bg-emerald-800 disabled:opacity-40 cursor-pointer shrink-0"
                        >
                          Agregar
                        </button>
                      </div>
                      <ul className="divide-y divide-black/10 bg-white border border-black/10 rounded-lg">
                        {categories.map((cat) => (
                          <li
                            key={cat.id}
                            className="px-3 py-2 flex items-center justify-between text-xs"
                          >
                            <span className="min-w-0">
                              <span className="block font-medium truncate">{cat.name}</span>
                              <span className="block text-[11px] text-neutral-500">{(() => { const count = productsInCategory(products, cat.name).length; return count === 1 ? '1 artículo' : `${count} artículos`; })()}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              <button type="button" onClick={() => void handleEditCategory(cat)} aria-label={`Editar categoría ${cat.name}`} className="p-1 text-neutral-500 hover:text-[#1B5E3A] cursor-pointer"><Pencil className="w-3.5 h-3.5" /></button>
                              <button type="button" onClick={() => requestDeleteCategory(cat)} aria-label={`Eliminar categoría ${cat.name}`} className="inline-flex min-h-[32px] items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /><span>Eliminar</span></button>
                            </span>
                          </li>
                        ))}
                        {categories.length === 0 && (
                          <li className="px-3 py-2.5 text-[11px] text-neutral-500">
                            Agrega categorías personalizadas para organizar tu tienda.
                          </li>
                        )}
                      </ul>
                    </div>
                  )}
                </div>

                <input
                  type="search"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Filtrar productos..."
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                />

                <ul className="divide-y divide-black/10 border border-black/10 rounded-lg overflow-hidden">
                  {filteredProducts.map((product) => (
                    <li
                      key={product.id}
                      className="p-3 bg-white flex items-center gap-3 hover:bg-neutral-50 transition-colors"
                    >
                      <div className="w-14 h-14 rounded-md overflow-hidden bg-neutral-100 shrink-0">
                        <ResilientImage
                          src={product.imageUrl}
                          alt={product.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold truncate">{product.name}</p>
                        <p className="text-[11px] text-neutral-500 truncate">
                          {categories.some((cat) => cat.name.trim().toLocaleLowerCase() === product.category.trim().toLocaleLowerCase()) ? product.category : UNCATEGORIZED_LABEL} · {getStockLabel(product.stockStatus)}
                        </p>
                        <p className="text-xs font-medium tabular-nums mt-0.5">
                          {formatPrice(product.price, config.currency)}
                        </p>
                        <p className={`text-[10px] font-semibold mt-1 ${product.isPublic ? 'text-emerald-700' : 'text-neutral-500'}`}>
                          {product.isPublic ? 'Visible en tienda virtual' : 'Solo inventario / POS'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setFeedback(null);
                            void onToggleProductPublication(product).then(() => {
                              setFeedback(product.isPublic ? 'Artículo oculto de la tienda virtual. Sigue disponible en el inventario y en el POS.' : 'Artículo publicado en la tienda virtual.');
                            }).catch((error) => {
                              setFeedback(error instanceof Error ? error.message : 'No se pudo cambiar la publicación del artículo.');
                            });
                          }}
                          className={`px-2 py-1.5 text-[10px] font-semibold rounded-md border cursor-pointer ${product.isPublic ? 'border-amber-300 text-amber-800 hover:bg-amber-50' : 'border-emerald-300 text-emerald-800 hover:bg-emerald-50'}`}
                          title={product.isPublic ? 'Ocultar de la tienda virtual; seguirá disponible en el POS' : 'Publicar en la tienda virtual'}
                        >
                          {product.isPublic ? 'Ocultar' : 'Publicar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditingProduct(product)}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-black/10 hover:bg-neutral-100 cursor-pointer"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicate(product)}
                          aria-label={`Duplicar ${product.name}`}
                          className="p-2 text-neutral-500 hover:text-neutral-900 rounded-md hover:bg-neutral-100 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {confirmDeleteId === product.id ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(product.id)}
                            className="px-2 py-1.5 text-[11px] font-medium rounded-md bg-red-600 text-white cursor-pointer"
                          >
                            Confirmar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(product.id)}
                            aria-label={`Eliminar ${product.name}`}
                            className="p-2 text-neutral-500 hover:text-red-600 rounded-md hover:bg-neutral-100 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                  {filteredProducts.length === 0 && (
                    <li className="p-6 text-center text-xs text-neutral-500">
                      {products.length === 0
                        ? 'Aún no tienes productos. Usa “Agregar producto” para crear artículos directamente en tu catálogo; no necesitas POS ni Contabilidad.'
                        : 'No hay productos que coincidan con tu búsqueda.'}
                    </li>
                  )}
                </ul>
              </div>
            )}

            {!focusMode && activeTab === 'products' && inventoryPickerVisible && editorVisible && (
              <section className="space-y-4 rounded-xl border border-emerald-900/15 bg-emerald-50/40 p-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Publicar un producto del inventario</h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">Busca por nombre, categoría, marca o SKU. Al seleccionarlo, WhatsShop recuperará automáticamente su descripción, precio, costo, IVA y existencias. No se crea otro producto.</p>
                </div>
                <input type="search" value={inventoryPickerSearch} onChange={(e) => setInventoryPickerSearch(e.target.value)} placeholder="Buscar producto, marca o SKU…" className="min-h-11 w-full rounded-lg border border-black/15 bg-white px-3 text-sm" />
                <div className="max-h-80 space-y-2 overflow-y-auto">
                  {filteredInventoryPickerProducts.map((product) => (
                    <button key={product.id} type="button" onClick={() => selectInventoryProductForCatalog(product)} className="flex w-full items-center gap-3 rounded-lg border border-black/10 bg-white p-3 text-left hover:border-emerald-700 hover:bg-emerald-50">
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md bg-neutral-100">{product.imageUrl ? <ResilientImage src={product.imageUrl} alt={product.name} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-[10px] text-neutral-400">Sin foto</div>}</div>
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{product.name}</span><span className="block truncate text-xs text-slate-600">{product.categoryData?.brand ? `${product.categoryData.brand} · ` : ''}{product.category} · SKU {product.sku || '—'}</span><span className="block text-xs font-semibold text-emerald-800">{formatPrice(product.price, config.currency)} · {product.stockQuantity ?? 'Existencias sin límite'} disponibles</span><span className="mt-0.5 block text-[10px] font-medium ${product.isPublic ? 'text-emerald-700' : 'text-slate-500'}">{product.isPublic ? 'Ya publicado · puedes editarlo' : 'Inventario · listo para publicar'}</span></span>
                      <span className="text-xs font-bold text-emerald-800">Seleccionar</span>
                    </button>
                  ))}
                  {filteredInventoryPickerProducts.length === 0 && <p className="rounded-lg bg-white p-4 text-sm text-slate-600">{products.length === 0 ? 'Todavía no hay productos en el inventario de esta tienda. Registra uno en Contabilidad → Inventario y aparecerá aquí automáticamente.' : 'No encontramos productos con esa búsqueda. Prueba con el nombre, SKU, código o marca.'}</p>}
                </div>
                <button type="button" onClick={() => setInventoryPickerVisible(false)} className="min-h-10 rounded-lg border border-black/15 bg-white px-4 text-sm font-semibold">Cancelar</button>
              </section>
            )}

            {/* PRODUCT CREATE / EDIT FORM */}
            {activeTab === 'products' && editingProduct && editorVisible && (
              <div className={focusMode ? 'space-y-4 pb-40 lg:pb-0' : 'space-y-4'}>
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => { if (focusMode) onExitStudio?.(); else setEditorVisible(false); }}
                    className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-900 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{focusMode ? 'Volver a Inventario (tus cambios se conservan)' : 'Volver a la lista'}</span>
                  </button>
                  <button
                    type="button"
                    style={focusMode ? { display: 'none' } : undefined}
                    onClick={handleSaveProductSubmit}
                    disabled={!editingProduct.name.trim() || (isNewProduct && !categories.some((category) => category.name.trim().toLocaleLowerCase() === editingProduct.category.trim().toLocaleLowerCase())) || savingProduct || uploadingImage || Boolean(imageUploadError)}
                    className="min-h-12 px-5 py-2.5 text-sm font-bold rounded-xl bg-emerald-700 text-white hover:bg-emerald-800 shadow-sm disabled:opacity-50 cursor-pointer"
                  >
                    {savingProduct ? 'Guardando...' : 'Guardar producto'}
                  </button>
                </div>

                {focusConflict && (
                  <div role="alert" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                    <p className="font-bold">Tienes cambios sin guardar de otro producto: «{editingProduct.name || 'sin nombre'}».</p>
                    <p>Guárdalo aquí abajo, o descártalo para editar «{focusProduct?.name || 'el producto elegido'}».</p>
                    {focusProduct && <button type="button" disabled={savingProduct || uploadingImage} onClick={openFocusProduct} className="min-h-10 rounded-lg border border-amber-400 bg-white px-3 font-semibold">Descartar ese borrador y editar «{focusProduct.name}»</button>}
                  </div>
                )}
                {focusMode ? (
                  <div className="rounded-xl border border-emerald-900/15 bg-emerald-50/50 p-3 text-xs text-slate-700">
                    <p className="font-bold text-slate-900">{editingProduct.isPublic === true ? 'Publicado en tu tienda' : 'Solo en inventario / POS (no publicado)'}</p>
                    <p className="mt-1">{editingProduct.isPublic === true ? 'Al guardar se actualiza este mismo producto en la tienda; no se crea una copia.' : 'Completa los datos y elige «Guardar y publicar» cuando quieras mostrarlo en la tienda.'}</p>
                    <p className="mt-1">SKU {editingProduct.sku || '—'}{editingProduct.categoryData?.brand ? ` · Marca ${editingProduct.categoryData.brand}` : ''}</p>
                  </div>
                ) : isNewProduct && isLaPasaditaCatalogOnly ? (
                  <div className="rounded-xl border border-emerald-900/15 bg-emerald-50/50 p-3 text-xs text-slate-700"><p className="font-bold text-slate-900">Producto nuevo del catálogo</p><p className="mt-1">Completa aquí el nombre, categoría, precio, descripción y fotografía. Se guardará directamente en el catálogo de La Pasadita, sin registrarlo en Inventario ni requerir POS o Contabilidad.</p></div>
                ) : (
                  <div className="rounded-xl border border-emerald-900/15 bg-emerald-50/50 p-3 text-xs text-slate-700"><p className="font-bold text-slate-900">Datos vinculados al inventario</p><p className="mt-1">{editingProduct.name} · {editingProduct.categoryData?.brand ? `${editingProduct.categoryData.brand} · ` : ''}{editingProduct.category} · SKU {editingProduct.sku || '—'}</p><p className="mt-1">Precio: {formatPrice(editingProduct.price, config.currency)} · Existencias: {editingProduct.stockQuantity ?? 'Sin límite'} · IVA: {Number(editingProduct.taxRate || 0)}%</p><p className="mt-1">La información comercial y las existencias se administran desde Inventario. Aquí puedes cargar la fotografía y editar la descripción que verá el cliente.</p></div>
                )}
                <button type="button" disabled={savingProduct || uploadingImage} onClick={() => { discardProductDraft(); if (focusMode) onExitStudio?.(); }} className="min-h-11 inline-flex items-center justify-center rounded-lg border-2 border-rose-300 bg-rose-50 px-4 text-sm font-semibold text-rose-800 hover:bg-rose-100">{focusMode ? 'Cancelar sin guardar' : 'Cancelar y descartar borrador'}</button>
                <div className="space-y-3.5">
                  {/* Multi-Photo Upload Section */}
                  <div className="space-y-3 pt-2 border-t border-black/10">
                    <div className="flex items-center justify-between">
                      <div className="min-w-0"><label className="text-sm font-bold text-slate-900">Imagen del producto (opcional)</label><p className="mt-1 text-[11px] text-slate-600">{isNewProduct && isLaPasaditaCatalogOnly ? 'Sube la fotografía que verán los clientes. Este producto se crea directamente en el catálogo.' : 'Sube la fotografía que verán los clientes. Los datos comerciales y las existencias se toman del inventario automáticamente.'}</p></div>
                      <button
                        type="button"
                        disabled={uploadingImage || savingProduct}
                        onClick={() => productFileInputRef.current?.click()}
                        className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-emerald-700 bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800 cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="w-4 h-4" />
                        <span>{uploadingImage ? `Subiendo imagen… ${imageProgress}%` : editingProduct.imageUrl ? 'Cambiar imagen desde dispositivo' : 'Cargar imagen desde dispositivo'}</span>
                      </button>
                      <input
                        ref={productFileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => handleUploadPrimaryAndGallery(e, 'primary')}
                        className="sr-only"
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="w-24 aspect-square sm:w-28 rounded-xl overflow-hidden bg-neutral-100 border border-black/10 shrink-0">
                        <ResilientImage
                          src={uploadPreview || editingProduct.imageUrl}
                          alt={editingProduct.name || 'Vista previa de imagen principal'}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <p className="text-xs font-semibold text-slate-800">Imagen principal</p>
                        <input
                          type="url"
                          value={editingProduct.imageUrl}
                          onChange={(e) =>
                            setEditingProduct({
                              ...editingProduct,
                              imageUrl: e.target.value,
                            })
                          }
                          placeholder="También puedes pegar una URL de imagen"
                          aria-label="URL alternativa de la imagen principal"
                          className="w-full min-w-0 min-h-11 px-3 py-2.5 text-sm rounded-lg border-2 border-slate-300 bg-white text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                        />
                        {editingProduct.imageUrl && <button type="button" disabled={uploadingImage || savingProduct} onClick={() => setEditingProduct({ ...editingProduct, ...removePrimaryImage(editingProduct.galleryUrls || []) })} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"><X className="h-3.5 w-3.5" />Quitar imagen principal</button>}
                        <p className="text-[11px] text-slate-600">Selecciona JPG, PNG o WebP desde tu teléfono o computadora. Los PDF se pueden adjuntar como documentos, pero no pueden mostrarse como imagen principal.</p>
                      </div>
                    </div>

                    <div role="status" aria-live="polite" className="text-xs text-muted-foreground">
                      {uploadingImage ? <progress aria-label="Carga de imagen" value={imageProgress} max={100} /> : !imageUploadError && editingProduct.imageUrl ? 'Imagen cargada y disponible para reutilizar' : 'Imagen opcional: puedes agregarla ahora o después'}
                    </div>
                    {imageUploadError && <div role="alert" className="text-xs text-destructive">{imageUploadError}<button type="button" onClick={() => { const pending = pendingProductUpload.current; if (pending) void uploadProductFiles(pending.files, pending.mode); }} className="ml-2 underline">Reintentar carga</button></div>}
                    {/* Galería adicional según plan (2, 3 o 5 imágenes totales por producto) */}
                    {(() => {
                      const maxTotal = Math.max(1, planLimits.maxImagesPerProduct);
                      const maxGallery = Math.max(0, maxTotal - 1);
                      const galleryList = (editingProduct.galleryUrls || []).slice(0, maxGallery);
                      const totalUsed = (editingProduct.imageUrl ? 1 : 0) + galleryList.length;

                      return (
                        <div className="space-y-2 pt-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-neutral-700 tabular-nums">
                              Fotos del producto ({Math.min(totalUsed, maxTotal)}/{maxTotal} según tu plan)
                            </span>
                            {galleryList.length < maxGallery && (
                              <button
                                type="button"
                                disabled={uploadingImage || savingProduct}
                                onClick={() => galleryFileInputRef.current?.click()}
                                className="inline-flex min-h-10 items-center justify-center gap-1 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-semibold text-neutral-800 hover:bg-neutral-50 cursor-pointer disabled:opacity-50"
                              >
                                <ImagePlus className="w-3.5 h-3.5" />
                                <span>Agregar fotos a la galería ({galleryList.length}/{maxGallery})</span>
                              </button>
                            )}
                            <input
                              ref={galleryFileInputRef}
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              multiple
                              onChange={(e) => handleUploadPrimaryAndGallery(e, 'gallery')}
                              className="hidden"
                            />
                          </div>

                          {galleryList.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {galleryList.map((url, idx) => (
                                <div key={`${url}-${idx}`} className="flex w-20 flex-col gap-1">
                                <div
                                  className="relative w-20 h-20 rounded-md overflow-hidden border border-black/15 bg-neutral-100"
                                >
                                  <ResilientImage
                                    src={url}
                                    alt={`Galería ${idx + 1}`}
                                    className="w-full h-full object-cover"
                                  />
                                  <button
                                    type="button"
                                    aria-label="Quitar foto de galería"
                                    onClick={() =>
                                      setEditingProduct({
                                        ...editingProduct,
                                        galleryUrls: galleryList.filter((_, i) => i !== idx),
                                      })
                                    }
                                    className="absolute top-0.5 right-0.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                                <button type="button" aria-label={`Usar la foto ${idx + 1} como principal`} disabled={uploadingImage || savingProduct} onClick={() => setEditingProduct({ ...editingProduct, ...promoteGalleryImage(editingProduct.imageUrl, galleryList, idx) })} className="min-h-8 rounded border border-black/15 bg-white px-1 text-[10px] font-semibold text-neutral-800 hover:bg-neutral-50 disabled:opacity-50">Principal</button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {STARTER_IMAGES.slice(0, 5).map((img) => (
                        <button
                          key={img.url}
                          type="button"
                          onClick={() =>
                            setEditingProduct({ ...editingProduct, imageUrl: img.url })
                          }
                          className={`px-2 py-1 text-[11px] rounded border cursor-pointer ${
                            editingProduct.imageUrl === img.url
                              ? 'border-[#171716] bg-neutral-100 font-medium'
                              : 'border-black/10 text-neutral-600 hover:bg-neutral-50'
                          }`}
                        >
                          {img.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Nombre del {categoryExperience.itemLabel}
                    </label>
                    <input
                      type="text"
                      value={editingProduct.name}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, name: e.target.value })
                      }
                      placeholder={store.storeCategory === 'restaurante' ? 'Ej. Hamburguesa especial' : store.storeCategory === 'inmobiliaria' ? 'Ej. Casa de 3 habitaciones' : `Nombre del ${categoryExperience.itemLabel}`}
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        Categoría
                      </label>
                      <select
                        required={isNewProduct}
                        value={categories.find((category) => category.name.trim().toLocaleLowerCase() === editingProduct.category.trim().toLocaleLowerCase())?.name ?? ''}
                        onChange={(e) => setEditingProduct({ ...editingProduct, category: e.target.value })}
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 bg-white focus:outline-none focus:ring-2 focus:ring-[#171716]"
                      >
                        <option value="">Selecciona una categoría</option>
                        {categories.map((category) => <option key={category.id} value={category.name}>{category.name}</option>)}
                      </select>
                      {categories.length === 0 && <p className="mt-1 text-[10px] text-red-600">Crea una categoría antes de subir artículos.</p>}
                      {!isNewProduct && categories.length > 0 && !categories.some((category) => category.name.trim().toLocaleLowerCase() === editingProduct.category.trim().toLocaleLowerCase()) && <p className="mt-1 text-[10px] text-amber-700">Este artículo está en «{UNCATEGORIZED_LABEL}». Elige una categoría para organizarlo.</p>}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        Código / SKU
                      </label>
                      <input
                        type="text"
                        value={editingProduct.sku}
                        onChange={(e) =>
                          setEditingProduct({ ...editingProduct, sku: e.target.value })
                        }
                        className="w-full px-3.5 py-2.5 text-sm font-mono-num rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                      />
                    </div>
                  </div>

                  <section className="rounded-xl border border-emerald-900/15 bg-emerald-50/50 p-4 space-y-3">
                    <div><h3 className="text-sm font-semibold text-neutral-900">{categoryExperience.headline}</h3><p className="text-[11px] text-neutral-600">Campos específicos para {categoryExperience.itemLabel} en esta categoría.</p></div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {categoryExperience.fields.map((field) => (
                        <label key={field.key} className="block text-xs font-medium text-neutral-700 space-y-1">
                          <span>{field.label}</span>
                          {field.kind === 'select' ? (
                            <select value={editingProduct.categoryData?.[field.key] || ''} onChange={(e) => setEditingProduct({ ...editingProduct, categoryData: { ...(editingProduct.categoryData || {}), [field.key]: e.target.value } })} className="w-full px-3 py-2.5 text-sm rounded-lg border border-black/15 bg-white focus:outline-none focus:ring-2 focus:ring-[#171716]">
                              <option value="">{field.placeholder}</option>
                              {(field.options || []).map((option) => <option key={option} value={option}>{option}</option>)}
                            </select>
                          ) : field.kind === 'textarea' ? (
                            <textarea rows={3} value={editingProduct.categoryData?.[field.key] || ''} onChange={(e) => setEditingProduct({ ...editingProduct, categoryData: { ...(editingProduct.categoryData || {}), [field.key]: e.target.value } })} placeholder={field.placeholder} className="w-full px-3 py-2.5 text-sm rounded-lg border border-black/15 bg-white focus:outline-none focus:ring-2 focus:ring-[#171716]" />
                          ) : (
                            <input type={field.kind === 'number' ? 'number' : 'text'} value={editingProduct.categoryData?.[field.key] || ''} onChange={(e) => setEditingProduct({ ...editingProduct, categoryData: { ...(editingProduct.categoryData || {}), [field.key]: e.target.value } })} placeholder={field.placeholder} className="w-full px-3 py-2.5 text-sm rounded-lg border border-black/15 bg-white focus:outline-none focus:ring-2 focus:ring-[#171716]" />
                          )}
                        </label>
                      ))}
                    </div>
                  </section>

                  {store.storeCategory === 'restaurante' && (
                    <section className="rounded-xl border border-orange-900/15 bg-orange-50/50 p-4 space-y-3">
                      <div><h3 className="text-sm font-semibold text-neutral-900">Organización del menú</h3><p className="text-[11px] text-neutral-600">Clasifica cada producto para que el cliente encuentre fácilmente lo que desea.</p></div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="space-y-1 text-xs font-medium text-neutral-700">Sección del menú
                          <select value={editingProduct.categoryData?.menuSection || editingProduct.category || 'Platos principales'} onChange={(e) => setEditingProduct({ ...editingProduct, categoryData: { ...(editingProduct.categoryData || {}), menuSection: e.target.value } })} className="w-full rounded-lg border border-black/15 bg-white px-3 py-2.5 text-sm">
                            {['Entradas','Platos principales','Menú del día','Combos','Bebidas','Acompañamientos','Postres','Promociones'].map((name) => <option key={name}>{name}</option>)}
                          </select>
                        </label>
                        <label className="space-y-1 text-xs font-medium text-neutral-700">Tipo de producto
                          <select value={editingProduct.categoryData?.menuItemType || 'dish'} onChange={(e) => setEditingProduct({ ...editingProduct, categoryData: { ...(editingProduct.categoryData || {}), menuItemType: e.target.value } })} className="w-full rounded-lg border border-black/15 bg-white px-3 py-2.5 text-sm">
                            <option value="dish">Plato individual</option><option value="combo">Combo / menú completo</option><option value="drink">Bebida</option><option value="side">Acompañamiento</option><option value="dessert">Postre</option>
                          </select>
                        </label>
                      </div>
                      <label className="block space-y-1 text-xs font-medium text-neutral-700">Qué incluye (especialmente para combos)
                        <textarea rows={2} value={editingProduct.categoryData?.comboIncludes || ''} onChange={(e) => setEditingProduct({ ...editingProduct, categoryData: { ...(editingProduct.categoryData || {}), comboIncludes: e.target.value } })} placeholder="Ej.: hamburguesa, papas medianas y bebida de  nuestro menú" className="w-full rounded-lg border border-black/15 bg-white px-3 py-2.5 text-sm"/>
                      </label>
                      <label className="block space-y-1 text-xs font-medium text-neutral-700">Disponibilidad / nota para el cliente
                        <input value={editingProduct.categoryData?.menuNote || ''} onChange={(e) => setEditingProduct({ ...editingProduct, categoryData: { ...(editingProduct.categoryData || {}), menuNote: e.target.value } })} placeholder="Ej.: Disponible todo el día" className="w-full rounded-lg border border-black/15 bg-white px-3 py-2.5 text-sm"/>
                      </label>
                    </section>
                  )}

                  {store.storeCategory === 'restaurante' && (
                    <DishComplementsPicker
                      products={products}
                      categories={categories}
                      dishId={editingProduct.id}
                      currency={config.currency}
                      value={editingProduct.categoryData?.linkedExtraProductIds}
                      onChange={(linkedExtraProductIds) => setEditingProduct({ ...editingProduct, categoryData: { ...(editingProduct.categoryData || {}), linkedExtraProductIds } })}
                    />
                  )}
                  {store.storeCategory === 'restaurante' && (
                    <section className="rounded-xl border border-orange-900/15 bg-orange-50/60 p-4 space-y-2.5">
                      <div>
                        <h3 className="text-sm font-semibold text-neutral-900">Configurador de opciones del plato</h3>
                        <p className="text-[11px] text-neutral-600">Define grupos de selección, tamaños, ingredientes, extras y precios. El cliente verá estas opciones al abrir el plato.</p>
                      </div>
                      {(() => {
                        const groups = readRestaurantOptionDraft(editingProduct.categoryData?.optionGroups ?? RESTAURANT_OPTIONS_EXAMPLE);
                        const saveGroups = (next: typeof groups) => setEditingProduct({ ...editingProduct, categoryData: { ...(editingProduct.categoryData || {}), optionGroups: JSON.stringify(next) } });
                        return <div className="space-y-3">
                          {groups.map((group, groupIndex) => <div key={group.id} className="rounded-lg border border-orange-900/15 bg-white p-3 space-y-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <input aria-label="Nombre del grupo" value={group.title} onChange={(e) => saveGroups(groups.map((g,i) => i === groupIndex ? {...g,title:e.target.value} : g))} className="min-w-0 flex-1 rounded-md border border-black/15 px-2.5 py-2 text-sm font-semibold" />
                              <select aria-label="Tipo de selección" value={group.mode} onChange={(e) => saveGroups(groups.map((g,i) => i === groupIndex ? {...g,mode:e.target.value as 'single'|'multiple',maxSelections:e.target.value === 'single' ? 1 : Math.max(2,g.options.length)} : g))} className="rounded-md border border-black/15 px-2 py-2 text-xs"><option value="single">Una opción</option><option value="multiple">Varias opciones</option></select>
                              <button type="button" onClick={() => saveGroups(groups.filter((_,i) => i !== groupIndex))} className="rounded-md px-2 py-2 text-xs text-red-700">Eliminar grupo</button>
                            </div>
                            <div className="rounded-md bg-orange-50 px-3 py-2 text-[11px] text-orange-950">Este grupo {group.pricingMode === 'replace' ? 'reemplaza el precio base' : 'se suma al precio base'}.</div>
                            <label className="flex flex-wrap items-center gap-2 text-xs font-medium">Cómo se calcula el precio
                              <select aria-label="Tipo de precio del grupo" value={group.pricingMode || 'add'} onChange={(e) => saveGroups(groups.map((g,i) => i === groupIndex ? {...g,pricingMode:e.target.value as 'add'|'replace',mode:e.target.value === 'replace' ? 'single' : g.mode,required:e.target.value === 'replace' ? true : g.required,minSelections:e.target.value === 'replace' ? 1 : g.minSelections,maxSelections:e.target.value === 'replace' ? 1 : g.maxSelections} : e.target.value === 'replace' && g.pricingMode === 'replace' ? {...g,pricingMode:'add' as const} : g))} className="rounded-md border border-black/15 px-2 py-2 text-xs"><option value="add">Sumar como adicional</option><option value="replace">Reemplazar precio base (tamaños)</option></select>
                            </label>
                            <div className="flex flex-wrap items-center gap-3 text-xs">
                              <label className="flex items-center gap-1.5"><input type="checkbox" checked={group.required} onChange={(e) => saveGroups(groups.map((g,i) => i === groupIndex ? {...g,required:e.target.checked,minSelections:e.target.checked ? Math.max(1,g.minSelections || 0) : 0} : g))}/> Obligatorio</label>
                              {group.mode === 'multiple' && <label className="flex items-center gap-2">Máximo <input type="number" min="1" max={group.options.length} value={Math.min(group.maxSelections || group.options.length,group.options.length)} onChange={(e) => saveGroups(groups.map((g,i) => i === groupIndex ? {...g,maxSelections:Math.max(1,Math.min(g.options.length,Number(e.target.value)||1))} : g))} className="w-16 rounded border border-black/15 px-2 py-1"/></label>}
                            </div>
                            {group.options.map((option, optionIndex) => <div key={option.id} className="grid grid-cols-[minmax(0,1fr)_88px_auto_auto] items-center gap-2">
                              <input aria-label="Nombre de opción" value={option.name} onChange={(e) => saveGroups(groups.map((g,i) => i === groupIndex ? {...g,options:g.options.map((o,j) => j === optionIndex ? {...o,name:e.target.value} : o)} : g))} className="min-w-0 rounded-md border border-black/15 px-2 py-2 text-xs"/>
                              <input aria-label={group.pricingMode === "replace" ? "Precio total de esta variante" : "Precio adicional"} placeholder={group.pricingMode === "replace" ? "Precio total" : "Extra"} type="number" min="0" step="any" value={option.price} onChange={(e) => saveGroups(groups.map((g,i) => i === groupIndex ? {...g,options:g.options.map((o,j) => j === optionIndex ? {...o,price:Math.max(0,Number(e.target.value)||0),included:Number(e.target.value)===0} : o)} : g))} className="w-full rounded-md border border-black/15 px-2 py-2 text-xs"/>
                              <label className="flex items-center gap-1 text-[10px]"><input type="checkbox" checked={option.available !== false} onChange={(e) => saveGroups(groups.map((g,i) => i === groupIndex ? {...g,options:g.options.map((o,j) => j === optionIndex ? {...o,available:e.target.checked} : o)} : g))}/> Activo</label>
                              <button type="button" aria-label="Eliminar opción" onClick={() => saveGroups(groups.map((g,i) => i === groupIndex ? {...g,options:g.options.filter((_,j) => j !== optionIndex)} : g))} className="px-1 text-xs text-red-700">✕</button>
                            </div>)}
                            <button type="button" onClick={() => saveGroups(groups.map((g,i) => i === groupIndex ? {...g,options:[...g.options,{id:'option-'+Date.now(),name:'Nueva opción',price:0,included:true,available:true}],maxSelections:g.mode === 'multiple' ? (g.maxSelections || g.options.length)+1 : 1} : g))} className="rounded-md border border-orange-900/20 px-3 py-2 text-xs font-medium text-orange-900">+ Agregar opción</button>
                          </div>)}
                          <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => saveGroups([...groups,{id:'group-'+Date.now(),title:'Nuevo grupo',mode:'single',required:false,minSelections:0,maxSelections:1,options:[{id:'option-'+Date.now(),name:'Nueva opción',price:0,included:true,available:true}]}])} className="rounded-md bg-orange-700 px-3 py-2 text-xs font-semibold text-white">+ Agregar grupo</button>
                            <button type="button" onClick={() => setEditingProduct({...editingProduct,categoryData:{...(editingProduct.categoryData || {}),optionGroups:RESTAURANT_OPTIONS_EXAMPLE}})} className="rounded-md border border-orange-900/20 px-3 py-2 text-xs font-medium text-orange-900">Restaurar ejemplo</button>
                          </div>
                          <p className="text-[10px] text-neutral-500">Configura tamaños y extras. Los grupos marcados como “Reemplazar” establecen el precio completo de la variante; los grupos “Sumar” agregan adicionales. Desactiva opciones agotadas sin borrarlas.</p>
                        </div>;
                      })()}
                    </section>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        Precio ({config.currency})
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        disabled={editingProduct.priceMode === 'margin'}
                        value={editingProduct.price ?? 0}
                        inputMode="decimal"
                        onChange={(e) => {
                          const rawPrice = e.target.value;
                          const nextPrice = rawPrice === '' ? 0 : Number(rawPrice);
                          setEditingProduct({
                            ...editingProduct,
                            // Keep zero as a valid, explicit price; never treat it as an empty value.
                            price: Number.isFinite(nextPrice) ? Math.max(0, nextPrice) : 0,
                          });
                        }}
                        onBlur={() =>
                          setEditingProduct((current) =>
                            current
                              ? {
                                  ...current,
                                  price: Number.isFinite(current.price)
                                    ? Math.max(0, current.price)
                                    : 0,
                                }
                              : current
                          )
                        }
                        className="w-full px-3.5 py-2.5 text-sm tabular-nums rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        Precio anterior (oferta)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={editingProduct.compareAtPrice ?? ''}
                        onChange={(e) =>
                          setEditingProduct({
                            ...editingProduct,
                            compareAtPrice: e.target.value
                              ? Number.parseFloat(e.target.value) || 0
                              : undefined,
                          })
                        }
                        placeholder="Para mostrar descuento"
                        className="w-full px-3.5 py-2.5 text-sm tabular-nums rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 rounded-xl border border-emerald-900/10 bg-emerald-50/40 p-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">Costo de compra ({config.currency})</label>
                      <input type="number" min="0" step="any" value={editingProduct.costPrice ?? 0} onChange={(e) => {
                        const costPrice = Math.max(0, Number(e.target.value) || 0);
                        setEditingProduct(current => current ? ({...current,costPrice,price:current.priceMode === 'margin' ? Number((costPrice*(1+(current.marginPercentage || 0)/100)).toFixed(2)) : current.price}) : current);
                      }} className="w-full rounded-lg border border-black/15 px-3 py-2.5 text-sm tabular-nums"/>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">Unidad de inventario</label>
                      <input value={editingProduct.unit || 'unidad'} onChange={(e) => setEditingProduct({...editingProduct,unit:e.target.value.slice(0,30)})} placeholder="unidad, kg, litro, caja…" className="w-full rounded-lg border border-black/15 px-3 py-2.5 text-sm"/>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">IVA / impuesto (%)</label>
                      <input type="number" min="0" max="100" step="0.01" value={editingProduct.taxRate ?? 0} onChange={(e) => setEditingProduct({...editingProduct,taxRate:Math.min(100,Math.max(0,Number(e.target.value)||0))})} className="w-full rounded-lg border border-black/15 px-3 py-2.5 text-sm tabular-nums"/>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">Cálculo del precio de venta</label>
                      <select value={editingProduct.priceMode || 'fixed'} onChange={(e) => {
                        const priceMode = e.target.value as 'fixed' | 'margin';
                        setEditingProduct({...editingProduct,priceMode,price:priceMode === 'margin' ? Number(((editingProduct.costPrice || 0)*(1+(editingProduct.marginPercentage || 0)/100)).toFixed(2)) : editingProduct.price});
                      }} className="w-full rounded-lg border border-black/15 bg-white px-3 py-2.5 text-sm">
                        <option value="fixed">Precio manual</option><option value="margin">Porcentaje sobre costo</option>
                      </select>
                    </div>
                    {editingProduct.priceMode === 'margin' && <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-neutral-700 mb-1">Margen sobre costo (%)</label>
                      <input type="number" min="0" max="10000" step="0.01" value={editingProduct.marginPercentage ?? 0} onChange={(e) => {
                        const marginPercentage = Math.max(0,Number(e.target.value)||0);
                        setEditingProduct({...editingProduct,marginPercentage,price:Number(((editingProduct.costPrice || 0)*(1+marginPercentage/100)).toFixed(2))});
                      }} className="w-full rounded-lg border border-black/15 px-3 py-2.5 text-sm tabular-nums"/>
                      <p className="mt-1 text-[10px] text-neutral-500">El precio de venta se calcula automáticamente a partir del costo y el margen.</p>
                    </div>}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        Existencias (opcional)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                                                value={editingProduct.stockQuantity ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const quantity = raw === '' ? null : Math.max(0, Math.floor(Number(raw) || 0));
                          setEditingProduct({
                            ...editingProduct,
                            stockQuantity: quantity,
                            stockStatus: quantity === null
                              ? editingProduct.stockStatus
                              : quantity === 0 ? 'out_of_stock' : 'available',
                          });
                        }}
                        placeholder="Sin control de cantidad"
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 bg-white focus:outline-none focus:ring-2 focus:ring-[#171716]"
                      />
                      <p className="mt-1 text-[10px] text-neutral-500">Si lo dejas vacío, no se controla la cantidad.</p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        Disponibilidad
                      </label>
                      <select
                                                value={editingProduct.stockStatus}
                        onChange={(e) =>
                          setEditingProduct({
                            ...editingProduct,
                            stockStatus: e.target.value as StockStatus,
                          })
                        }
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 bg-white focus:outline-none focus:ring-2 focus:ring-[#171716]"
                      >
                        <option value="available">Disponible</option>
                        <option value="preorder">Bajo pedido</option>
                        <option value="out_of_stock">Agotado</option>
                      </select>
                    </div>
                    <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingProduct.featured}
                        onChange={(e) =>
                          setEditingProduct({
                            ...editingProduct,
                            featured: e.target.checked,
                          })
                        }
                        className="w-4 h-4 accent-[#171716]"
                      />
                      <span>Destacado</span>
                    </label>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Opciones / Variantes (separadas por coma)
                    </label>
                    <input
                      type="text"
                      value={variantsInput}
                      onChange={(e) => setVariantsInput(e.target.value)}
                      placeholder="Ej. S, M, L o Negro, Blanco"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Descripción
                    </label>
                    <textarea
                      rows={3}
                      value={editingProduct.description}
                      onChange={(e) =>
                        setEditingProduct({
                          ...editingProduct,
                          description: e.target.value,
                        })
                      }
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                    />
                  </div>


                </div>
                {focusMode && (
                  <div className="fixed inset-x-0 bottom-0 z-30 space-y-2 border-t border-black/10 bg-white px-4 py-3 shadow-[0_-6px_16px_rgba(0,0,0,0.08)] lg:sticky lg:-mx-5 lg:-mb-5 lg:px-5">
                    {focusSaveError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs font-medium text-red-800">{focusSaveError}</p>}
                    {!focusSaveError && publicationBlockers.length > 0 && <p className="text-[11px] text-amber-800">Para publicar falta: {publicationBlockers.join(' ')}</p>}
                    {!focusSaveError && publicationBlockers.length === 0 && publicationHints.length > 0 && <p className="text-[11px] text-slate-600">Sugerencias (opcionales): {publicationHints.join(' ')}</p>}
                    <div className="grid gap-2 sm:grid-cols-2">
                      <button type="button" onClick={() => void handleSaveProductSubmit(false)} disabled={!editingProduct.name.trim() || savingProduct || uploadingImage || Boolean(imageUploadError)} className="min-h-12 rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold text-slate-900 hover:bg-slate-50 disabled:opacity-50">
                        {savingProduct ? 'Guardando…' : editingProduct.isPublic === true ? 'Guardar y quitar de la tienda' : 'Guardar como borrador'}
                      </button>
                      <button type="button" onClick={() => void handleSaveProductSubmit(true)} disabled={!editingProduct.name.trim() || publicationBlockers.length > 0 || savingProduct || uploadingImage || Boolean(imageUploadError)} className="min-h-12 rounded-xl bg-emerald-700 px-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50">
                        {savingProduct ? 'Guardando…' : uploadingImage ? 'Subiendo imagen…' : editingProduct.isPublic === true ? 'Guardar y actualizar la tienda' : 'Guardar y publicar en la tienda'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: PUBLISH & SHARE */}
            {activeTab === 'whatsapp' && (
              <WhatsAppPublishPanel
                config={config}
                products={products}
                readOnlyPublicUrl
                onUpdateConfig={onUpdateConfig}
              />
            )}

            {/* TAB 4: IMPORT & STORE BACKUP (NO PUBLIC SOURCE EXPORT) */}
            {activeTab === 'import' && allowAdvanced && (
              <div className="space-y-6">
                <header className="min-w-0 w-full max-w-full overflow-hidden rounded-xl border border-[#1B5E3A]/20 bg-[#F2F8F2] p-3 sm:p-4 space-y-1 break-words">
                  <h2 className="text-sm font-semibold text-[#1B5E3A]">Administración avanzada</h2>
                  <p className="min-w-0 text-xs leading-relaxed text-[#315B42] [overflow-wrap:anywhere]">Importa y exporta tu catálogo, actualiza productos en bloque mediante SKU y controla existencias y disponibilidad. Los cambios se aplican únicamente a esta tienda y respetan los límites de tu plan.</p>
                </header>
                <section className="p-4 rounded-lg bg-neutral-50 border border-black/10 space-y-3">
                  <h2 className="text-xs font-semibold text-neutral-900">
                    Tu catálogo en WhatsApp Business
                  </h2>
                  <p className="text-xs leading-relaxed text-neutral-600">
                    Consulta tu enlace de WhatsApp Business para traer tus productos aquí con el importador por texto.
                  </p>
                  <a
                    href={whatsappCatalogUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg bg-[#171716] text-white hover:bg-neutral-800 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Abrir catálogo {config.whatsappNumber}</span>
                  </a>
                </section>

                <section className="p-4 rounded-lg border border-black/10 bg-white space-y-3">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-[#1B5E3A]" />
                    <h2 className="text-xs font-semibold text-neutral-900">Importación y exportación avanzada (Excel / CSV)</h2>
                  </div>
                  <p className="text-xs leading-relaxed text-neutral-600">Exporta tu catálogo a CSV compatible con Excel, edita cientos de filas y vuelve a importarlo. Los SKU existentes se actualizan en bloque; los nuevos se agregan. Se validan categorías, precios, existencias y límites antes de guardar.</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={handleExportCsv} className="min-h-[40px] rounded-lg border border-black/15 px-3 py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5"><Download className="w-3.5 h-3.5" />Exportar CSV</button>
                    <button type="button" onClick={() => csvImportInputRef.current?.click()} className="min-h-[40px] rounded-lg bg-[#1B5E3A] text-white px-3 py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5"><Upload className="w-3.5 h-3.5" />Importar CSV</button>
                    <input ref={csvImportInputRef} type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="hidden" />
                  </div>
                  {csvMessage && <p role="status" className="text-xs text-neutral-700">{csvMessage}</p>}
                  {csvPreview.length > 0 && <div className="space-y-2">
                    <div className="flex justify-between text-xs font-medium"><span>Vista previa de {csvPreview.length} filas</span><span>{csvPreview.filter((row) => !row.error).length} listas</span></div>
                    <div className="max-h-56 overflow-auto rounded-lg border border-black/10 divide-y divide-black/5">
                      {csvPreview.map((row) => <div key={row.line} className="px-3 py-2 text-xs flex items-start justify-between gap-3">
                        <div className="min-w-0"><p className="font-medium truncate">Fila {row.line}: {row.product.name || 'Sin nombre'}</p><p className="text-neutral-500">{row.product.sku || 'Sin SKU'} · {row.product.category}</p>{row.error && <p className="text-red-600 mt-1">{row.error}</p>}</div>
                        <span className="shrink-0 tabular-nums">{row.error ? 'Error' : row.isUpdate ? 'Actualizar' : 'Nuevo'}</span>
                      </div>)}
                    </div>
                    <button type="button" disabled={savingProduct || !csvPreview.some((row) => !row.error)} onClick={() => void handleApplyCsv()} className="w-full min-h-[42px] rounded-lg bg-[#171716] text-white text-xs font-semibold disabled:opacity-50">{savingProduct ? 'Guardando productos…' : `Aplicar ${csvPreview.filter((row) => !row.error).length} filas válidas`}</button>
                  </div>}
                </section>

                <section className="space-y-3">
                  <h2 className="text-xs font-semibold text-neutral-900">
                    Importador rápido por texto
                  </h2>
                  <p className="text-xs text-neutral-600 leading-relaxed">
                    Pega una lista de tus productos (uno por línea). Puedes usar{' '}
                    <span className="font-mono-num">Nombre | Precio | Categoría | Descripción</span>{' '}
                    o líneas simples como <span className="font-mono-num">Camisa Polo Negra C$ 650</span>.
                  </p>

                  <textarea
                    rows={6}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder={`Ejemplo:\nTermo Térmico 500ml | 650 | Accesorios | Acero inoxidable\nMochila Urbana Negra | 1450 | Bolsos | Impermeable 15"\nGorra Clásica C$ 380`}
                    className="w-full p-3 text-xs font-mono-num rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                  />

                  {parsedBulkPreview.length > 0 && (
                    <div className="space-y-2.5">
                      <p className="text-xs font-medium text-neutral-700">
                        Vista previa detectada ({parsedBulkPreview.length} productos):
                      </p>
                      <ul className="max-h-40 overflow-y-auto divide-y divide-black/10 border border-black/10 rounded-lg text-xs">
                        {parsedBulkPreview.map((item) => (
                          <li
                            key={item.id}
                            className="px-3 py-2 flex items-center justify-between gap-2 bg-white"
                          >
                            <span className="truncate font-medium">{item.name}</span>
                            <span className="tabular-nums text-neutral-600 shrink-0">
                              {formatPrice(item.price, config.currency)}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        onClick={handleImportParsedBulk}
                        className="w-full min-h-[42px] px-4 py-2 text-xs font-medium rounded-lg bg-[#171716] text-white hover:bg-neutral-800 cursor-pointer"
                      >
                        Agregar al catálogo
                      </button>
                    </div>
                  )}
                </section>

                <section className="pt-5 border-t border-black/10 space-y-3">
                  <h2 className="text-xs font-semibold text-neutral-900">
                    Respaldo de mi tienda (JSON)
                  </h2>
                  <p className="text-xs text-neutral-600 leading-relaxed">
                    Exporta o restaura únicamente la configuración y productos de tu catálogo <span className="font-medium">{store.storeName}</span>.
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={onExportStoreJson}
                      className="min-h-[40px] px-3 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Exportar respaldo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => jsonImportInputRef.current?.click()}
                      className="min-h-[40px] px-3 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Restaurar JSON</span>
                    </button>
                    <input
                      ref={jsonImportInputRef}
                      type="file"
                      accept="application/json,.json"
                      onChange={handleImportJson}
                      className="hidden"
                    />
                  </div>
                </section>
              </div>
            )}

            {/* TAB 5: BRAND, LOGO & WHATSAPP */}
            {activeTab === 'brand' && (
              <div className="space-y-4">
                {/* Logo del negocio */}
                <div className="p-3.5 rounded-lg border border-black/10 bg-neutral-50/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-neutral-900">
                      Logotipo del negocio
                    </span>
                    <div className="flex items-center gap-3">
                      {config.logoUrl && (
                        <button
                          type="button"
                          onClick={() => onUpdateConfig({ logoUrl: '' })}
                          className="text-xs text-neutral-500 hover:text-red-600 underline cursor-pointer"
                        >
                          Quitar
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={uploadingImage}
                        onClick={() => logoFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#171716] hover:underline cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{uploadingImage ? 'Subiendo...' : 'Subir logo'}</span>
                      </button>
                    </div>
                    <input
                      ref={logoFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => handleUploadStoreAsset(e, 'logo')}
                      className="hidden"
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    {config.logoUrl ? (
                      <ResilientImage
                        src={config.logoUrl}
                        alt="Logo actual"
                        fallbackTitle={config.storeName}
                        className="w-12 h-12 rounded-lg object-contain p-1 border border-black/10 bg-white shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-lg border border-dashed border-black/20 flex items-center justify-center text-[10px] text-neutral-400 shrink-0">
                        Sin logo
                      </div>
                    )}
                    <input
                      type="url"
                      value={config.logoUrl || ''}
                      onChange={(e) => onUpdateConfig({ logoUrl: e.target.value })}
                      placeholder="URL del logotipo (opcional)"
                      className="flex-1 px-3 py-2 text-xs rounded-lg border border-black/15 bg-white"
                    />
                  </div>
                  <p className="text-[11px] text-neutral-500">
                    El logotipo se muestra a los clientes en la cabecera, portada y directorio público de tu tienda.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Nombre de tu tienda o negocio
                  </label>
                  <input
                    type="text"
                    value={config.storeName}
                    onChange={(e) => onUpdateConfig({ storeName: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Titular principal de portada
                  </label>
                  <input
                    type="text"
                    value={config.storyTitle}
                    onChange={(e) => onUpdateConfig({ storyTitle: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Descripción corta bajo el titular
                  </label>
                  <textarea
                    rows={2}
                    value={config.tagline}
                    onChange={(e) => onUpdateConfig({ tagline: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      WhatsApp de pedidos
                    </label>
                    <input
                      type="text"
                      value={config.whatsappNumber ?? ''}
                      onChange={(e) => onUpdateConfig({ whatsappNumber: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-sm font-mono-num rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Moneda
                    </label>
                    <select
                      value={config.currency}
                      onChange={(e) =>
                        onUpdateConfig({
                          currency: e.target.value as CatalogConfig['currency'],
                        })
                      }
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 bg-white focus:outline-none focus:ring-2 focus:ring-[#171716]"
                    >
                      {CURRENCY_OPTIONS.map((currency) => (
                        <option key={currency.code} value={currency.code}>
                          {currency.name} ({currency.code})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Ubicación y envíos
                  </label>
                  <input
                    type="text"
                    value={config.locationLine}
                    onChange={(e) => onUpdateConfig({ locationLine: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Horario de atención
                  </label>
                  <input
                    type="text"
                    value={config.hoursLine}
                    onChange={(e) => onUpdateConfig({ hoursLine: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Nota de entrega y pagos
                  </label>
                  <input
                    type="text"
                    value={config.deliveryNote}
                    onChange={(e) => onUpdateConfig({ deliveryNote: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Saludo automático en pedidos de WhatsApp
                  </label>
                  <input
                    type="text"
                    value={config.orderGreeting}
                    onChange={(e) => onUpdateConfig({ orderGreeting: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-black/15 focus:outline-none focus:ring-2 focus:ring-[#171716]"
                  />
                </div>

                <div className="space-y-2.5 pt-3 border-t border-black/10">
                  <label className="flex items-center justify-between text-xs font-medium text-neutral-700 cursor-pointer">
                    <span>Mostrar precios en tarjetas</span>
                    <input
                      type="checkbox"
                      checked={config.showPrices}
                      onChange={(e) => onUpdateConfig({ showPrices: e.target.checked })}
                      className="w-4 h-4 accent-[#171716]"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs font-medium text-neutral-700 cursor-pointer">
                    <span>Mostrar productos agotados</span>
                    <input
                      type="checkbox"
                      checked={config.showOutOfStock}
                      onChange={(e) =>
                        onUpdateConfig({ showOutOfStock: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#171716]"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs font-medium text-neutral-700 cursor-pointer">
                    <span>Mostrar código SKU</span>
                    <input
                      type="checkbox"
                      checked={config.showSku}
                      onChange={(e) => onUpdateConfig({ showSku: e.target.checked })}
                      className="w-4 h-4 accent-[#171716]"
                    />
                  </label>
                </div>

                <div className="p-3.5 rounded-lg border border-black/10 bg-neutral-50/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-neutral-900">
                      Imagen de portada de tu tienda
                    </span>
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => heroFileInputRef.current?.click()}
                      className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-[#171716] px-3 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingImage ? 'Subiendo...' : config.heroImageUrl ? 'Cambiar portada' : 'Subir desde dispositivo'}</span>
                    </button>
                    <input
                      ref={heroFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => handleUploadStoreAsset(e, 'hero')}
                      className="hidden"
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <ResilientImage
                      src={config.heroImageUrl}
                      alt={`Portada de ${config.storeName}`}
                      fallbackTitle={config.storeName}
                      className="w-20 h-12 rounded-lg object-cover border border-black/10 bg-white shrink-0"
                    />
                    <span className="min-w-0 flex-1 text-[11px] leading-5 text-neutral-500">La portada se carga directamente desde tu móvil o computadora.</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    {config.heroImageUrl && (
                      <button
                        type="button"
                        onClick={() => onUpdateConfig({ heroImageUrl: '' })}
                        className="min-h-9 text-[11px] font-medium text-red-600 hover:text-red-700 underline cursor-pointer"
                      >
                        Quitar portada
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConfig({
                          heroImageUrl: DEFAULT_CATALOG_STATE.config.heroImageUrl,
                        })
                      }
                      className="min-h-9 text-[11px] text-neutral-500 hover:text-neutral-900 underline cursor-pointer"
                    >
                      Usar foto editorial por defecto
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Right Live Preview Pane */}
        <section
          className={`flex-1 flex-col bg-neutral-200/70 p-4 sm:p-6 overflow-y-auto lg:h-[calc(100vh-4rem)] ${
            showMobilePreview ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="mb-3 flex items-center justify-between text-xs text-neutral-600">
            <span>Vista previa en tiempo real</span>
            <span>{previewViewport === 'mobile' ? '390px · Móvil' : 'Ancho completo · Escritorio'}</span>
          </div>

          <div
            className={`mx-auto w-full bg-[var(--canvas)] border border-black/10 rounded-xl shadow-lg overflow-hidden transition-all duration-200 ${
              previewViewport === 'mobile' ? 'max-w-[390px]' : 'max-w-full'
            }`}
          >
            <div className="max-h-[calc(100vh-9.5rem)] overflow-y-auto bg-white">
              <div className="border-b border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-900">
                Vista de cliente · Los cambios del editor se reflejan aquí al instante
              </div>
              <StorefrontView
                key={store.id}
                config={config}
                products={products}
                categoryNames={categories.map((category) => category.name)}
                cartCount={0}
                isPreview={true}
                isOwner={false}
                onSelectProduct={() => {}}
                onQuickAdd={() => {}}
                onOpenCart={() => {}}
              />
            </div>
          </div>
        </section>
      </div>
      {categoryToDelete && (() => {
        const affected = productsInCategory(products, categoryToDelete.name).length;
        return (
          <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 p-3 sm:items-center" onClick={closeDeleteCategory}>
            <div role="alertdialog" aria-modal="true" aria-labelledby="delete-category-title" aria-describedby="delete-category-description" onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-2xl bg-white p-5 text-neutral-900 shadow-xl">
              <h2 id="delete-category-title" className="text-base font-bold">Eliminar categoría</h2>
              <div id="delete-category-description" className="mt-2 space-y-2 text-sm text-neutral-700">
                <p>¿Seguro que quieres eliminar «{categoryToDelete.name}» de {store.storeName}?</p>
                {affected > 0
                  ? <p>{affected === 1 ? 'Tiene 1 artículo, que no se borrará. Conservará sus fotos, precio y existencias y quedará' : `Tiene ${affected} artículos, que no se borrarán. Conservarán sus fotos, precio y existencias y quedarán`} en «{UNCATEGORIZED_LABEL}» hasta que elijas otra categoría.</p>
                  : <p>No tiene artículos asignados.</p>}
              </div>
              {categoryDeleteError && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs font-medium text-red-800">{categoryDeleteError}</p>}
              <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button type="button" onClick={closeDeleteCategory} disabled={deletingCategory} className="min-h-[44px] rounded-lg border border-black/15 px-4 text-sm font-semibold text-neutral-800 hover:bg-neutral-50 disabled:opacity-50 cursor-pointer">Cancelar</button>
                <button type="button" onClick={() => void confirmDeleteCategory()} disabled={deletingCategory} className="min-h-[44px] rounded-lg bg-red-700 px-4 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-60 cursor-pointer">{deletingCategory ? 'Eliminando…' : categoryDeleteError ? 'Reintentar' : 'Eliminar categoría'}</button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
