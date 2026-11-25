# Supabase — Catálogo Studio WhatsApp

Esta carpeta contiene la base de datos inicial para sustituir Firebase por Supabase.

## Estado

- Migración SQL creada en `migrations/202611250001_initial_schema.sql`.
- Incluye perfiles, roles de administración, tiendas, ajustes, categorías, productos, pedidos, artículos de pedido, seguimiento, consultas, solicitudes de pago y auditoría.
- Row Level Security (RLS) separa los datos por propietario.
- Los catálogos publicados pueden consultarse públicamente; los paneles, pedidos y datos de contacto quedan restringidos al propietario y administradores.
- Las solicitudes de pago, incluidos los campos de banco y cuenta, solo pueden ser leídas por administradores.
- El bucket `catalog-media` permite lectura pública de imágenes y escritura solo bajo la carpeta del UID autenticado.

## Aplicación pendiente

Esta migración está guardada en GitHub, pero **todavía no se ha ejecutado en tu proyecto Supabase**. No se ha conectado ninguna cuenta ni se han migrado datos.

1. Conectar Supabase a ChatGPT para poder aplicar y verificar la migración directamente.
2. Confirmar el proyecto Supabase de destino antes de ejecutar SQL.
3. Registrar el primer administrador desde SQL Editor con el UUID de su usuario autenticado.
4. Implementar el RPC/Edge Function de creación de pedidos públicos y la integración del frontend.
5. Adaptar autenticación, consultas, carga de imágenes y seguimiento para usar Supabase.
6. Probar aislamiento entre dos cuentas distintas y verificar que ningún usuario pueda leer pedidos o paneles ajenos.

No pegues aquí claves secretas. La clave pública `anon` puede usarse en el frontend; la clave `service_role` nunca debe exponerse en el navegador ni en GitHub.
