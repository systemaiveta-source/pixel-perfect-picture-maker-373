# Supabase — WhatsShop

## Arquitectura
Supabase es el único backend y base de datos de WhatsShop. GitHub conserva el código y las migraciones; Lovable construye y aloja la aplicación sincronizada con Git.

- Proyecto Supabase: `uozukxwezkqpfhjlzwjz` (PostgreSQL 17, estado activo).
- URL: `https://uozukxwezkqpfhjlzwjz.supabase.co`.
- 13 tablas inspeccionadas, con RLS habilitada.
- Migraciones registradas hasta `20261125082004_secure_public_catalog_checkout_policies`.
- Funciones Edge: `phone-otp`, `create-device-link`, `social-preview` y `store-pwa-manifest`.
- `social-preview` entrega Open Graph/Twitter Cards en HTML sin JavaScript y redirige a las personas a la URL pública de la tienda.
- `store-pwa-manifest` genera el manifiesto y los iconos PNG independientes de cada tienda desde su logo público.
- No se importaron datos de Firebase.

## Código
El cliente está en `src/lib/supabase.ts`; las operaciones de catálogo están en `src/lib/catalogService.ts`. El servidor Express valida JWT de Supabase. La función `supabase/functions/phone-otp/index.ts` implementa el servicio de verificación telefónica.

## Variables
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

Nunca publicar claves `service_role` o secret en frontend ni en GitHub.

## Seguridad y validación
Las tablas expuestas deben conservar RLS y políticas de autorización por propietario. Ejecutar pruebas con cuentas distintas y revisar los asesores de Supabase después de cambios de esquema. Validar `npm run lint` y `npm run build` antes de producción.

Firebase Authentication, Cloud Firestore, Firebase Storage, sus reglas, configuraciones y paquetes están retirados del repositorio.