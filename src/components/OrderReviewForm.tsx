import { CheckCircle2, Loader2, Star } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  getOrderReviewContext,
  submitOrderReviews,
  type OrderReviewContext,
} from '../lib/catalogService';
import type { CatalogConfig } from '../types/catalog';
import { getRadiusClass } from '../utils/catalogHelpers';
import { ResilientImage } from './ResilientImage';

interface OrderReviewFormProps {
  trackingCode: string;
  config: CatalogConfig;
}

function StarPicker({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (rating: number) => void;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      {[1, 2, 3, 4, 5].map((rating) => (
        <button
          key={rating}
          type="button"
          onClick={() => onChange(rating)}
          aria-label={`${rating} de 5 estrellas`}
          aria-pressed={value === rating}
          className="p-1 rounded hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
        >
          <Star
            className={`w-6 h-6 ${rating <= value ? 'fill-amber-400 text-amber-500' : 'text-[var(--ink-muted)]'}`}
          />
        </button>
      ))}
    </div>
  );
}

export function OrderReviewForm({ trackingCode, config }: OrderReviewFormProps) {
  const [context, setContext] = useState<OrderReviewContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [storeRating, setStoreRating] = useState(0);
  const [storeComment, setStoreComment] = useState('');
  const [productRatings, setProductRatings] = useState<Record<string, number>>({});
  const [productComments, setProductComments] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [skipped, setSkipped] = useState(false);

  const radius = getRadiusClass(config.cardRadius);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    getOrderReviewContext(trackingCode)
      .then((result) => {
        if (active) setContext(result);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'No se pudo cargar la reseña.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [trackingCode]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const products = context?.products || [];
    if (storeRating < 1 || products.some((product) => !productRatings[product.productId])) {
      setError('Califica la tienda y cada producto para continuar.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await submitOrderReviews(
        trackingCode,
        storeRating,
        storeComment,
        products.map((product) => ({
          productId: product.productId,
          rating: productRatings[product.productId],
          comment: productComments[product.productId] || '',
        }))
      );
      setSubmitted(true);
      setContext((previous) => previous ? { ...previous, alreadyReviewed: true } : previous);
      const reviewText = [
        `Hola ${config.storeName}, ya envié mi calificación de mi pedido.`,
        `Calificación de la tienda: ${storeRating}/5`,
        ...products.map((product) => `${product.productName}: ${productRatings[product.productId]}/5`),
        storeComment.trim() ? `Comentario: ${storeComment.trim()}` : '',
        'Gracias.',
      ].filter(Boolean).join('\\n');
      const phone = (config.whatsappNumber || '').replace(/[^0-9]/g, '');
      if (phone) window.location.assign(`https://wa.me/${phone}?text=${encodeURIComponent(reviewText)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar tu calificación.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className={`p-4 border border-[var(--hairline)] bg-[var(--canvas)] text-xs text-[var(--ink-muted)] ${radius}`}>
        Cargando opción para calificar tu compra...
      </div>
    );
  }

  if (error && !context) {
    return (
      <div className={`p-4 border border-[var(--hairline)] bg-[var(--canvas)] text-xs text-[var(--ink-muted)] ${radius}`}>
        {error}
      </div>
    );
  }

  if (!context?.eligible) {
    return (
      <div className={`p-4 border border-[var(--hairline)] bg-[var(--canvas)] text-xs text-[var(--ink-muted)] ${radius}`}>
        {context?.message || 'La calificación estará disponible cuando el pedido esté entregado.'}
      </div>
    );
  }

  if (skipped) return null;

  if (context.alreadyReviewed || submitted) {
    return (
      <div className={`p-4 border border-[var(--hairline)] bg-[var(--surface-muted)] flex items-center gap-2 text-sm ${radius}`}>
        <CheckCircle2 className="w-5 h-5 text-[var(--accent)] shrink-0" />
        <span>¡Gracias! Tu calificación verificada ya fue registrada.</span>
      </div>
    );
  }

  const products = context.products || [];

  return (
    <form onSubmit={handleSubmit} className={`p-4 border border-[var(--hairline)] bg-[var(--canvas)] space-y-4 ${radius}`}>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Califica tu compra</h3>
        <p className="text-xs text-[var(--ink-muted)]">
          Tu pedido fue entregado. Califica cada artículo y tu experiencia con la tienda.
        </p>
      </div>

      <div className="space-y-3">
        {products.map((product) => (
          <div key={product.productId} className="flex items-start gap-3">
            <div className={`w-14 h-14 shrink-0 overflow-hidden border border-[var(--hairline)] bg-[var(--surface-muted)] ${radius}`}>
              <ResilientImage
                src={product.imageUrl}
                alt={product.productName}
                fallbackTitle={product.productName}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs font-medium">{product.productName}</p>
              <StarPicker
                value={productRatings[product.productId] || 0}
                onChange={(rating) => setProductRatings((previous) => ({ ...previous, [product.productId]: rating }))}
                label={`Calificación de ${product.productName}`}
              />
              <textarea
                value={productComments[product.productId] || ''}
                onChange={(event) => setProductComments((previous) => ({ ...previous, [product.productId]: event.target.value.slice(0, 1000) }))}
                rows={2}
                placeholder="Comentario opcional sobre este producto"
                className={`w-full px-3 py-2 text-xs bg-[var(--surface)] border border-[var(--hairline)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${radius}`}
              />
            </div>
          </div>
        ))}
      </div>

      <div className="pt-3 border-t border-[var(--hairline)] space-y-2">
        <div>
          <p className="text-xs font-semibold">¿Cómo calificas a {context.storeName || config.storeName}?</p>
          <StarPicker value={storeRating} onChange={setStoreRating} label="Calificación de la tienda" />
        </div>
        <textarea
          value={storeComment}
          onChange={(event) => setStoreComment(event.target.value.slice(0, 1000))}
          rows={2}
          placeholder="Comentario opcional sobre la atención y el servicio"
          className={`w-full px-3 py-2 text-xs bg-[var(--surface)] border border-[var(--hairline)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${radius}`}
        />
      </div>

      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}

      <button
        type="button"
        onClick={() => setSkipped(true)}
        className={`w-full min-h-[40px] px-4 py-2 text-xs font-medium border border-[var(--hairline)] bg-[var(--surface)] ${radius}`}
      >
        Omitir calificación
      </button>

      <button
        type="submit"
        disabled={submitting}
        className={`w-full min-h-[42px] px-4 py-2 inline-flex items-center justify-center gap-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-60 cursor-pointer ${radius}`}
      >
        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Star className="w-4 h-4" />}
        {submitting ? 'Guardando calificación...' : 'Enviar calificación'}
      </button>
    </form>
  );
}
