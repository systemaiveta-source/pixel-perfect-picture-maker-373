import { CheckCircle2, Loader2, Star } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';

interface OberDriverRatingFormProps {
  trackingCode: string;
  storeId: string;
  driverName: string;
  alreadyRated?: boolean;
}

export function OberDriverRatingForm({
  trackingCode,
  storeId,
  driverName,
  alreadyRated = false,
}: OberDriverRatingFormProps) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(alreadyRated);
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (rating < 1 || submitting || submitted) return;
    setSubmitting(true);
    setError('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('get-ober-order-tracking', {
        body: {
          tracking_code: trackingCode,
          store_id: storeId,
          action: 'rate',
          rating,
          comment: comment.trim().slice(0, 500),
        },
      });
      if (invokeError) throw new Error(invokeError.message);
      if (data?.error) throw new Error(String(data.error));
      if (data?.success || data?.already_rated) {
        setSubmitted(true);
      } else {
        throw new Error('Ober no confirmó el registro de tu calificación. Inténtalo nuevamente.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar tu calificación.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)] p-3 text-sm">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--accent)]" />
        <span>¡Gracias! Tu calificación del conductor {driverName} fue registrada.</span>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-[var(--hairline)] p-3">
      <div>
        <h3 className="text-sm font-semibold">¿Cómo estuvo tu entrega?</h3>
        <p className="text-xs text-[var(--ink-muted)]">Califica al conductor {driverName} de Ober.</p>
      </div>
      <div className="flex items-center gap-1" role="group" aria-label="Calificación del conductor">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setRating(value)}
            aria-label={`${value} de 5 estrellas`}
            aria-pressed={rating === value}
            className="rounded p-1 hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <Star className={`h-7 w-7 ${value <= rating ? 'fill-amber-400 text-amber-500' : 'text-[var(--ink-muted)]'}`} />
          </button>
        ))}
      </div>
      <textarea
        value={comment}
        onChange={(event) => setComment(event.target.value.slice(0, 500))}
        rows={2}
        maxLength={500}
        placeholder="Comentario opcional sobre el servicio"
        className="w-full rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
      />
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={rating < 1 || submitting}
        className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Star className="h-4 w-4" />}
        {submitting ? 'Enviando calificación...' : 'Enviar calificación'}
      </button>
    </form>
  );
}
