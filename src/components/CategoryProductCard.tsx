import { CalendarDays, MapPin, Share2, BedDouble, Clock3, Ruler, Users } from 'lucide-react';
import type { CatalogConfig, CatalogProduct, StorefrontLayoutId } from '../types/catalog';
import { formatPrice, getStockLabel } from '../utils/catalogHelpers';
import { ResilientImage } from './ResilientImage';

interface Props {
  product: CatalogProduct;
  config: CatalogConfig;
  categoryId?: string;
  layout: StorefrontLayoutId;
  radius: string;
  categoryAction: string;
  requestOnly: boolean;
  onOpen: (product: CatalogProduct) => void;
  onQuickAdd: (product: CatalogProduct) => void;
  onShare: (product: CatalogProduct) => void;
}

const value = (product: CatalogProduct, key: string) => String(product.categoryData?.[key] || '').trim();
const fieldLabels: Record<string, string> = {
  active_ingredient:'Principio activo', concentration:'Concentración', presentation:'Presentación', laboratory:'Laboratorio',
  prescription:'Condición de venta', sizes:'Tallas / porciones', colors:'Colores', material:'Material', specifications:'Especificaciones',
  warranty:'Garantía', dimensions:'Medidas', author:'Autor', publisher:'Editorial', isbn:'ISBN', measure:'Medida', unit:'Unidad',
  species:'Especie', age_weight:'Edad / peso', vehicle_compatibility:'Compatibilidad', part_number:'N.º de parte',
  condition:'Condición', nightly_rate:'Tarifa por noche', room_size:'Tamaño de habitación', room_rules:'Reglas de habitación', meal_plan:'Plan de alimentación', price_per_person:'Precio por viajero', travel_type:'Tipo de viaje', group_size:'Tamaño del grupo', accommodation:'Hospedaje', itinerary:'Itinerario', booking_requirements:'Requisitos de reserva', construction_year:'Año de construcción', property_reference:'Código de propiedad', financing:'Financiamiento', daily_rate:'Tarifa por día', deposit:'Depósito', mileage_policy:'Kilometraje incluido', insurance:'Seguro', pickup_location:'Lugar de entrega', rental_requirements:'Requisitos de alquiler', passengers:'Pasajeros', skin_type:'Tipo de piel', shade:'Tono', volume:'Contenido', origin:'Origen', cut:'Corte',
  cleaning:'Preparación', purity:'Pureza', sport:'Disciplina', age:'Edad recomendada', safety:'Seguridad',
  flowers:'Flores incluidas', occasion:'Ocasión', destination:'Destino', duration:'Duración', includes:'Incluye',
  departure:'Salida', travel_dates:'Fechas', operation:'Operación', property_type:'Tipo de propiedad', area:'Área',
  location:'Ubicación', crop:'Cultivo', technical:'Ficha técnica', model:'Modelo', year:'Año', mileage:'Kilometraje',
  transmission:'Transmisión', fuel:'Combustible', room_type:'Habitación', capacity:'Capacidad', beds:'Camas',
  amenities:'Servicios', availability:'Disponibilidad', specialty:'Especialidad', professional:'Profesional',
  lens_type:'Tipo de lente', frame:'Montura', service_type:'Servicio', turnaround:'Entrega', coverage:'Cobertura',
  flavor:'Sabor', quality:'Calidad', season:'Temporada', customization:'Personalización', lead_time:'Preparación',
  finishing:'Acabado', deliverables:'Entregables', equipment:'Equipo', problem:'Diagnóstico', project_type:'Proyecto',
  materials:'Materiales', level:'Nivel', modality:'Modalidad', certificate:'Certificación', brand:'Marca'
};
const labelFor = (key: string) => fieldLabels[key] || key.replace(/_/g, ' ').replace(/^./, (letter) => letter.toUpperCase());

export function CategoryProductCard({ product, config, categoryId, layout, radius, categoryAction, requestOnly, onOpen, onQuickAdd, onShare }: Props) {
  const displayMode = config.productDisplayMode || 'grid';
  const isOut = product.stockStatus === 'out_of_stock';
  const discounted = typeof product.compareAtPrice === 'number' && product.compareAtPrice > product.price;
  const isFood = ['restaurante', 'panaderia'].includes(categoryId || '') || layout === 'restaurant-menu';
  const isProduce = categoryId === 'frutas-verduras';
  const isGrocery = ['supermercado','carniceria','frutas-verduras','bebidas','agropecuario'].includes(categoryId || '') || layout === 'grocery-market';
  const isVehicle = categoryId === 'vehiculos' || layout === 'vehicle-market';
  const isRentalCar = categoryId === 'renta-autos' || layout === 'rental-car-booking';
  const isStay = categoryId === 'hoteles' || layout === 'hotel-booking';
  const isTravel = categoryId === 'viajes' || layout === 'travel-booking';
  const isProperty = categoryId === 'inmobiliaria' || layout === 'property-portal';
  const isBook = categoryId === 'libreria';
  const isService = ['servicios', 'clinicas', 'talleres', 'educacion', 'fotografia', 'eventos', 'transporte', 'construccion', 'lavanderia', 'imprenta'].includes(categoryId || '');
  const action = isOut ? 'No disponible' : categoryAction;
  const preferredDetailKeys: Record<string, string[]> = {
    farmacia:['active_ingredient','concentration','presentation','laboratory','prescription'],
    ropa:['sizes','colors','material','brand'], tecnologia:['brand','model','specifications','warranty'],
    belleza:['skin_type','shade','volume','brand'], hogar:['dimensions','material','color','assembly'],
    libreria:['author','publisher','format','isbn'], ferreteria:['measure','unit','material','brand'],
    mascotas:['species','age_weight','presentation','service_duration'], automotriz:['vehicle_compatibility','part_number','condition','brand'],
    panaderia:['ingredients','size','customization','lead_time'], carniceria:['cut','origin','unit','cleaning'],
    'frutas-verduras':['origin','unit','quality','season'], bebidas:['brand','volume','flavor','packaging'],
    joyeria:['material','purity','size','warranty'], deportes:['sport','brand','size','material'],
    jugueteria:['age','safety','material','dimensions'], floreria:['flowers','size','occasion','lead_time'],
    transporte:['origin','destination','capacity','schedule'], educacion:['level','duration','modality','certificate'],
    agropecuario:['crop','brand','unit','technical'], industrial:['brand','model','specifications','warranty'],
    imprenta:['material','dimensions','finishing','turnaround'], fotografia:['duration','deliverables','location','delivery_time'],
    talleres:['equipment','problem','duration','warranty'], construccion:['project_type','area','materials','timeline'],
    clinicas:['specialty','professional','duration','appointment'], opticas:['lens_type','prescription','frame','brand'],
    lavanderia:['service_type','unit','turnaround','coverage'], eventos:['capacity','duration','includes','availability'],
    artesanias:['material','origin','dimensions','customization'], 'segunda-mano':['condition','brand','model','year'],
    mayorista:['brand','unit','packaging','minimum_order'], restaurante:['ingredients','sizes','sides','preparation'],
    supermercado:['brand','unit','origin','expiry'], tienda:['brand','material','model'], vehiculos:['brand','model','year','mileage','transmission','fuel','condition'],
    'renta-autos':['brand','model','year','transmission','fuel','passengers','daily_rate','deposit','mileage_policy','insurance','pickup_location','rental_requirements','availability'],
    viajes:['destination','travel_type','duration','price_per_person','travel_dates','departure','transport','includes','itinerary','group_size','accommodation','booking_requirements'], hoteles:['room_type','capacity','beds','nightly_rate','amenities','availability','checkin','meal_plan','room_rules'],
    inmobiliaria:['operation','property_type','bedrooms_bathrooms','area','location','price_conditions','parking','features','legal_status','availability','construction_year','financing'], servicios:['duration','delivery','requirements','coverage'],
    'otros':['brand','material','model']
  };
  // The preferred keys only determine ordering; they must never hide fields
  // that a merchant added or edited on a starter product.
  const preferredKeys = preferredDetailKeys[categoryId || ''] || [];
  const dedicatedKeys = new Set<string>([
    ...(isFood ? ['ingredients', 'sides', 'sizes'] : []),
    ...(isProduce ? ['origin', 'unit', 'freshness'] : []),
    ...(isStay ? ['capacity', 'beds', 'room_type', 'amenities'] : []),
    ...(isTravel ? ['destination', 'location', 'duration', 'departure', 'travel_dates', 'includes'] : []),
    ...(isProperty ? ['operation', 'property_type', 'bedrooms_bathrooms', 'area', 'location', 'availability'] : []),
    ...(isVehicle ? ['brand', 'model', 'year', 'mileage', 'transmission', 'fuel', 'condition'] : []),
    ...(isRentalCar ? ['brand', 'model', 'year', 'transmission', 'fuel', 'passengers', 'daily_rate', 'availability'] : []),
    ...(isBook ? ['author', 'publisher', 'format'] : []),
  ]);
  const availableKeys = Object.keys(product.categoryData || {}).filter((key) =>
    !['optionGroups', 'extras', 'linkedExtraProductIds'].includes(key) &&
    !dedicatedKeys.has(key) &&
    String(product.categoryData?.[key] || '').trim()
  );
  const orderedKeys = [
    ...preferredKeys.filter((key) => availableKeys.includes(key)),
    ...availableKeys.filter((key) => !preferredKeys.includes(key)),
  ];
  const detailFields = orderedKeys
    .map((key) => [key, product.categoryData?.[key]] as [string, string | undefined])
    .filter((entry): entry is [string, string] => Boolean(String(entry[1] || '').trim()))
    .slice(0, 4);

  return (
    <article className={`category-product-card category-product-card--${isProduce ? 'produce' : isFood ? 'food' : isGrocery ? 'grocery' : isStay ? 'stay' : isTravel ? 'travel' : isProperty ? 'property' : isRentalCar ? 'rental' : isVehicle ? 'vehicle' : isBook ? 'book' : isService ? 'service' : 'retail'} category-product-card--category-${(categoryId || 'otros').replace(/[^a-z0-9-]/g, '')} category-product-card--display-${displayMode} group ${displayMode === 'list' ? 'flex flex-row items-stretch' : 'flex flex-col'} min-w-0 bg-[var(--surface)] border border-[var(--hairline)] overflow-hidden transition-transform duration-200 hover:-translate-y-0.5 ${radius}`}>
      <button type="button" onClick={() => onOpen(product)} className={`relative block text-left overflow-hidden bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${displayMode === 'list' ? 'w-32 sm:w-52 shrink-0' : 'w-full'}`}>
        <div className={`category-product-card__media ${displayMode === 'list' ? 'w-32 sm:w-52 shrink-0 aspect-square' : displayMode === 'compact' ? 'aspect-square' : isBook ? 'aspect-[3/4]' : isFood ? 'aspect-[5/4]' : isStay || isTravel || isProperty || isVehicle || isRentalCar ? 'aspect-[16/10]' : 'aspect-[4/3]'}`}>
          <ResilientImage src={product.imageUrl} alt={product.name} fallbackTitle={product.name} className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.035]" />
        </div>
        {discounted && <span className="absolute top-3 left-3 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] px-3 py-1 text-[10px] font-semibold">Oferta</span>}
        {isVehicle && value(product, 'year') && <span className="absolute top-3 left-3 rounded-full bg-[var(--surface)]/95 px-3 py-1 text-[10px] font-semibold text-[var(--ink)]">{value(product, 'year')}</span>}
        {isProperty && value(product, 'operation') && <span className="absolute top-3 right-3 rounded-full bg-[var(--surface)]/95 px-3 py-1 text-[10px] font-semibold text-[var(--ink)]">{value(product, 'operation')}</span>}
      </button>

      <div className={`category-product-card__body ${displayMode === 'compact' ? 'p-2 sm:p-3 gap-2' : displayMode === 'list' ? 'p-3 sm:p-4 gap-2' : 'p-4 sm:p-5 gap-3'} flex-1 flex flex-col min-w-0 ${isBook ? 'text-center' : ''}`}>
        <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wide text-[var(--ink-muted)]">
          <span className="truncate">{product.category}</span>
          <span className="shrink-0">{getStockLabel(product.stockStatus)}</span>
        </div>
        <button type="button" onClick={() => onOpen(product)} className={`text-left ${isBook ? 'text-center' : ''}`}>
          <h3 className="text-base sm:text-lg font-semibold leading-snug text-[var(--ink)]">{product.name}</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)] line-clamp-3">{product.description}</p>
        </button>

        {isProduce && (value(product, 'origin') || value(product, 'unit') || value(product, 'freshness')) && <div className="flex flex-wrap gap-1.5 text-xs">{value(product, 'origin') && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">Origen: {value(product, 'origin')}</span>}{value(product, 'unit') && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">Por {value(product, 'unit')}</span>}{value(product, 'freshness') && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">{value(product, 'freshness')}</span>}</div>}
        {isFood && (value(product, 'ingredients') || value(product, 'sides') || value(product, 'sizes')) && (
          <div className="rounded-lg bg-[var(--surface-muted)] px-3 py-2 text-xs text-[var(--ink-muted)] space-y-1">
            {value(product, 'ingredients') && <p><strong className="text-[var(--ink)]">Ingredientes:</strong> {value(product, 'ingredients')}</p>}
            {value(product, 'sides') && <p><strong className="text-[var(--ink)]">Acompaña:</strong> {value(product, 'sides')}</p>}
            {value(product, 'sizes') && <p><strong className="text-[var(--ink)]">Porción:</strong> {value(product, 'sizes')}</p>}
          </div>
        )}
        {isStay && (
          <div className="grid grid-cols-2 gap-2 text-xs text-[var(--ink-muted)]">
            {value(product, 'capacity') && <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" />{value(product, 'capacity')}</span>}
            {value(product, 'beds') && <span className="inline-flex items-center gap-1"><BedDouble className="w-3.5 h-3.5" />{value(product, 'beds')}</span>}
            {value(product, 'room_type') && <span className="col-span-2">{value(product, 'room_type')}</span>}
            {value(product, 'amenities') && <span className="col-span-2 line-clamp-2">{value(product, 'amenities')}</span>}
          </div>
        )}
        {(isTravel || isProperty || isVehicle || isRentalCar) && (
          <div className="grid grid-cols-2 gap-2 text-xs text-[var(--ink-muted)]">
            {(value(product, 'destination') || value(product, 'location')) && <span className="col-span-2 inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5 shrink-0" />{value(product, 'destination') || value(product, 'location')}</span>}
            {(isVehicle || isRentalCar) && value(product, 'brand') && <span>{value(product, 'brand')}</span>}{(isVehicle || isRentalCar) && value(product, 'model') && <span>{value(product, 'model')}</span>}{isVehicle && value(product, 'mileage') && <span>{value(product, 'mileage')} km</span>}{(isVehicle || isRentalCar) && value(product, 'transmission') && <span>{value(product, 'transmission')}</span>}{(isVehicle || isRentalCar) && value(product, 'fuel') && <span>{value(product, 'fuel')}</span>}{isVehicle && value(product, 'condition') && <span>{value(product, 'condition')}</span>}
            {isRentalCar && value(product, 'passengers') && <span>{value(product, 'passengers')} pasajeros</span>}
            {isRentalCar && value(product, 'daily_rate') && <span>Por día: {value(product, 'daily_rate')}</span>}
            {isRentalCar && value(product, 'availability') && <span className="col-span-2 inline-flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5" />{value(product, 'availability')}</span>}
            {value(product, 'duration') && <span className="inline-flex items-center gap-1"><Clock3 className="w-3.5 h-3.5" />{value(product, 'duration')}</span>}{value(product, 'departure') && <span className="col-span-2">Salida: {value(product, 'departure')}</span>}{value(product, 'travel_dates') && <span className="col-span-2 inline-flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5" />{value(product, 'travel_dates')}</span>}{value(product, 'includes') && <span className="col-span-2 line-clamp-2">Incluye: {value(product, 'includes')}</span>}
            {value(product, 'bedrooms_bathrooms') && <span className="inline-flex items-center gap-1"><BedDouble className="w-3.5 h-3.5" />{value(product, 'bedrooms_bathrooms')}</span>}
            {value(product, 'area') && <span className="inline-flex items-center gap-1"><Ruler className="w-3.5 h-3.5" />{value(product, 'area')}</span>}
            {value(product, 'availability') && <span className="inline-flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5" />{value(product, 'availability')}</span>}
          </div>
        )}
        {isBook && (
          <div className="text-xs text-[var(--ink-muted)] space-y-1">
            {value(product, 'author') && <p>Por {value(product, 'author')}</p>}
            {value(product, 'publisher') && <p>{value(product, 'publisher')}</p>}
            {value(product, 'format') && <p>{value(product, 'format')}</p>}
          </div>
        )}
        {detailFields.length > 0 && (
          <dl className={`category-product-card__specs category-product-card__specs--${categoryId || 'otros'}`}>
            {detailFields.map(([key, fieldValue]) => <div key={key}><dt>{labelFor(key)}</dt><dd>{fieldValue}</dd></div>)}
          </dl>
        )}

        <div className="category-product-card__footer mt-auto pt-3 border-t border-[var(--hairline)] flex flex-col items-stretch gap-2">
          {config.showPrices ? <div className="category-product-card__price min-w-0 w-full text-left">
            <span className="text-base font-semibold tabular-nums text-[var(--ink)]">{formatPrice(product.price, config.currency)}</span>
            {discounted && product.compareAtPrice && <span className="ml-2 text-xs line-through text-[var(--ink-muted)]">{formatPrice(product.compareAtPrice, config.currency)}</span>}
          </div> : <span className="category-product-card__price text-xs text-[var(--ink-muted)]">Consultar precio</span>}
          <div className="category-product-card__actions flex w-full min-w-0 items-stretch gap-2">
            <button type="button" onClick={() => onShare(product)} aria-label={`Compartir ${product.name} por WhatsApp`} className={`min-h-[42px] min-w-[108px] shrink-0 inline-flex items-center justify-center gap-2 rounded-lg border border-[#25D366] bg-[#25D366] px-3 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1FBD5B] hover:border-[#1FBD5B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] focus-visible:ring-offset-2 ${radius}`}><Share2 className="h-4 w-4 shrink-0" /><span>Compartir</span></button>
            <button type="button" disabled={isOut} onClick={() => requestOnly ? onOpen(product) : onQuickAdd(product)} className={`category-product-card__add-button min-h-[42px] min-w-0 flex-1 inline-flex items-center justify-center text-center px-2 py-2 text-xs leading-tight font-semibold whitespace-normal break-words disabled:opacity-45 ${radius} bg-[var(--accent)] text-[var(--accent-ink)]`}>{action}</button>
          </div>
        </div>
        {isService && <p className="text-[10px] text-[var(--ink-muted)]">Atención bajo consulta · Contacta para coordinar</p>}
      </div>
    </article>
  );
}
