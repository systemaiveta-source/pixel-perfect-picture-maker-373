-- Restore read access required by the public advertising carousel and merchant agent dashboard.
-- Row-level security remains enabled and continues to restrict visible rows.
GRANT SELECT ON TABLE public.advertising_campaigns TO anon;
GRANT SELECT ON TABLE public.store_agents TO authenticated;
