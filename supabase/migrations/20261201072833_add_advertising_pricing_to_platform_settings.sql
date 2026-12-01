ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS advertising_pricing jsonb NOT NULL
  DEFAULT '{"category":{"day":5,"week":15,"month":25},"homepage":{"day":10,"week":20,"month":50}}'::jsonb;

UPDATE public.platform_settings
SET advertising_pricing = COALESCE(
  advertising_pricing,
  '{"category":{"day":5,"week":15,"month":25},"homepage":{"day":10,"week":20,"month":50}}'::jsonb
)
WHERE id = 'plans';

COMMENT ON COLUMN public.platform_settings.advertising_pricing IS
  'USD pricing for category and homepage banner campaigns, editable by platform administrators.';
