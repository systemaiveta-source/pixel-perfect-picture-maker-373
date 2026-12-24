-- Store-specific weekly opening hours. NULL preserves legacy daily hours until a merchant saves a weekly schedule.
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS weekly_hours jsonb;

COMMENT ON COLUMN public.stores.weekly_hours IS
  'Per-store weekly opening schedule keyed by weekday; each value contains enabled, open, and close.';
