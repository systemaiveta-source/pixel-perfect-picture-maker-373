import { Loader2, MessageSquareText, Save, Star, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  getStoreReviewManagementData,
  saveStoreReviewResponse,
  type ManagedReview,
} from '../lib/catalogService';
import type { CatalogProduct } from '../types/catalog';

interface StoreReviewsManagerProps {
  storeId: string;
  ownerUid: string;
  products: CatalogProduct[];
  onClose: () => void;
}

function ReviewCard({
  review,
  kind,
  storeId,
  ownerUid,
}: {
  review: ManagedReview;
  kind: 'product' | 'store';
  storeId: string;
  ownerUid: string;
}) {
  const [response, setResponse] = useState(review.response);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!response.trim()) {
      setError('Escribe una respuesta antes de guardar.');
      return;
    }
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      await saveStoreReviewResponse(kind, review.id, storeId, ownerUid, response);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la respuesta.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <article className="p-4 border border-[var(--hairline)] bg-[var(--canvas)] rounded-xl space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold">{kind === 'product' ? review.productName : 'Experiencia con la tienda'}</p>
          <p className="text-[10px] text-[var(--ink-muted)] mt-0.5">
            {new Date(review.createdAt).toLocaleDateString('es', { year: 'numeric', month: 'short', day: 'numeric' })}
          </p>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-semibold shrink-0">
          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
          {review.rating}/5
        </span>
      </div>
      <p className="text-xs text-[var(--ink-muted)] whitespace-pre-wrap">
        {review.comment || 'El comprador no dejó un comentario.'}
      </p>
      <div className="space-y-2">
        <label className="block text-[11px] font-medium">Respuesta de la tienda</label>
        <textarea
          value={response}
          onChange={(event) => {
            setResponse(event.target.value.slice(0, 1000));
            setSaved(false);
          }}
          rows={2}
          placeholder="Responde de forma pública y profesional..."
          className="w-full px-3 py-2 text-xs bg-[var(--surface)] border border-[var(--hairline)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
        />
        {error && <p role="alert" className="text-[11px] text-red-600">{error}</p>}
        <div className="flex items-center justify-between gap-2">
          {saved ? <span className="text-[11px] text-[var(--ink-muted)]">Respuesta publicada</span> : <span />}
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="min-h-[36px] px-3 py-1.5 inline-flex items-center gap-1.5 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-lg disabled:opacity-60 cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            {saving ? 'Guardando...' : 'Publicar respuesta'}
          </button>
        </div>
      </div>
    </article>
  );
}

export function StoreReviewsManager({
  storeId,
  ownerUid,
  products,
  onClose,
}: StoreReviewsManagerProps) {
  const [productReviews, setProductReviews] = useState<ManagedReview[]>([]);
  const [storeReviews, setStoreReviews] = useState<ManagedReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    getStoreReviewManagementData(storeId, products)
      .then((data) => {
        if (!active) return;
        setProductReviews(data.productReviews);
        setStoreReviews(data.storeReviews);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'No se pudieron cargar las reseñas.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [storeId, products]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-5 bg-black/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="store-reviews-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-[var(--surface)] text-[var(--ink)] border border-[var(--hairline)] shadow-2xl rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="sticky top-0 z-10 px-5 py-4 flex items-center justify-between gap-3 bg-[var(--surface)] border-b border-[var(--hairline)]">
          <div>
            <h2 id="store-reviews-title" className="text-base font-semibold">Reseñas de compradores</h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">Solo compras entregadas · Respuestas públicas</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar reseñas" className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[var(--surface-muted)] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="p-5 space-y-6">
          {loading && <p className="text-xs text-[var(--ink-muted)] py-8 text-center">Cargando reseñas...</p>}
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          {!loading && !error && productReviews.length === 0 && storeReviews.length === 0 && (
            <div className="py-10 text-center space-y-2">
              <MessageSquareText className="w-8 h-8 mx-auto text-[var(--ink-muted)]" />
              <p className="text-sm font-medium">Aún no hay reseñas</p>
              <p className="text-xs text-[var(--ink-muted)]">Las reseñas aparecerán aquí cuando los compradores califiquen pedidos entregados.</p>
            </div>
          )}
          {storeReviews.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">Experiencia con la tienda ({storeReviews.length})</h3>
              {storeReviews.map((review) => <ReviewCard key={review.id} review={review} kind="store" storeId={storeId} ownerUid={ownerUid} />)}
            </section>
          )}
          {productReviews.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">Productos ({productReviews.length})</h3>
              {productReviews.map((review) => <ReviewCard key={review.id} review={review} kind="product" storeId={storeId} ownerUid={ownerUid} />)}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
