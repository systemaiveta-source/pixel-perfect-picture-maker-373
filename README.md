# WhatsShop — Catálogos y tiendas por WhatsApp

Plataforma multiusuario para que emprendedores y comercios creen catálogos digitales, administren productos y reciban pedidos por WhatsApp.

## Arquitectura única
- **GitHub:** repositorio y código fuente.
- **Frontend:** React 19, TypeScript y Vite.
- **Backend y datos:** Supabase (PostgreSQL, Auth, Storage y Edge Functions).
- **Miniaturas sociales:** `social-preview` genera el HTML de cada tienda/producto para rastreadores sin JavaScript y redirige a las personas a `whatsshop.app/tienda/<slug>`.
- **Apps instalables:** `store-pwa-manifest` genera el manifiesto independiente y los iconos PNG de 192/512 px con el logo real de cada tienda.
- **Lovable:** constructor y alojamiento sincronizado con GitHub; los cambios de código se realizan en Git.

Firebase y Cloud Firestore no forman parte de esta arquitectura.

## Scripts
- `npm run dev` — servidor de desarrollo.
- `npm run build` — compilación de producción.
- `npm start` — ejecución del servidor en producción.
- `npm run lint` — verificación TypeScript.

## Supabase
La aplicación utiliza `@supabase/supabase-js` y `src/lib/supabase.ts`. Configurar:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

El servidor valida los access tokens de Supabase. La función Edge `phone-otp` gestiona el flujo de códigos telefónicos. Las políticas RLS de PostgreSQL son la frontera de autorización; nunca exponer claves secretas o `service_role` en el navegador.

## Migraciones
Las migraciones SQL versionadas están en `supabase/migrations`. No se importan datos de Firebase ni se depende de servicios Firebase.

## Validación
Ejecutar `npm install`, `npm run lint` y `npm run build` antes de publicar. Confirmar también registro/inicio de sesión, creación de tienda, productos, imágenes, pedidos, seguimiento y administración contra el proyecto Supabase configurado.
