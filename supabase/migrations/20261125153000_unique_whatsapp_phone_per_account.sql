-- One WhatsApp number can belong to only one WhatsShop profile.
-- Normalize formatting so differently formatted versions of the same number collide.
create unique index if not exists profiles_whatsapp_number_unique_digits
on public.profiles (regexp_replace(whatsapp_number, '[^0-9]', '', 'g'))
where whatsapp_number is not null
  and regexp_replace(whatsapp_number, '[^0-9]', '', 'g') <> '';
