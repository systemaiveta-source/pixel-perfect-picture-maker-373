# Supabase — Catálogo Studio WhatsApp

## Estado real al 25 de noviembre de 2026

- Proyecto Supabase de destino: `uozukxwezkqpfhjlzwjz` (activo, PostgreSQL 17).
- Migración `initial_catalog_schema` aplicada y registrada.
- 13 tablas públicas verificadas con RLS activada.
- No se han importado datos de Firebase.
- Se añadieron 12 índices para claves foráneas señaladas por el asesor de rendimiento.
- Se optimizaron las expresiones RLS para evaluar `auth.uid()` una vez por sentencia; el aviso `auth_rls_initplan` dejó de aparecer en el asesor.
- Se añadió y aplicó `platform_settings_policy_cleanup`: separa las políticas administrativas de INSERT/UPDATE/DELETE y conserva la lectura pública existente. La advertencia de políticas permisivas SELECT duplicadas desapareció.
- Siguen apareciendo 21 avisos informativos de índices aún no utilizados (esperable antes de conectar la aplicación).
- La aplicación todavía NO está conectada a Supabase ni se ha publicado.

## Esquema creado

Perfiles, roles, tiendas, ajustes de tienda, categorías, productos, pedidos, artículos de pedido, seguimiento, registros de actividad, configuración de plataforma, consultas y solicitudes de pago.

Las tablas tienen RLS habilitada. Esto confirma que la protección está activada, pero no sustituye las pruebas de autorización con dos cuentas distintas. No considerar la aplicación lista para producción hasta completar esas pruebas.

## Código fuente pendiente de integrar

El repositorio de esta rama todavía contiene una plantilla TanStack Start de Lovable, no la aplicación Catálogo Studio WhatsApp. El ZIP principal fue inspeccionado: incluye 63 archivos, una interfaz React/Vite, servidor Express y servicios Firebase. La carga directa de todo el ZIP aún no se ha realizado.

El ZIP completo más reciente identificado es `catalogo-studio-whatsapp-corregido.zip`. Contiene la aplicación React 19 + Vite + Express, pero su capa de autenticación y datos sigue usando Firebase Authentication y Cloud Firestore. No debe copiarse encima de esta plantilla sin una migración controlada.

La aplicación del ZIP incluye componentes de catálogo, panel de comercio, administración, tienda pública, editor, pedidos y publicación por WhatsApp. También contiene ajustes multiusuario que deben conservarse al migrar.

## Próximas etapas obligatorias

1. Integrar el código fuente completo del ZIP en esta rama, preservando la versión original como referencia.
2. Adaptar autenticación Firebase a Supabase Auth.
3. Reemplazar las operaciones Firestore por consultas Supabase y adaptar los nombres/campos al esquema existente.
4. Migrar carga de imágenes a Storage y revisar las políticas del bucket.
5. Revisar el servidor Express: actualmente valida Firebase ID Tokens; deberá validar sesiones/JWT de Supabase.
6. Verificar que cada usuario solo pueda abrir y modificar su propia tienda y datos.
7. Verificar que los datos bancarios y solicitudes de pago no sean visibles públicamente.
8. Probar registro, inicio de sesión, creación de tienda, productos, pedidos, seguimiento y administración.
9. Ejecutar lint, pruebas y build de producción.

## Configuración

URL del proyecto:
`https://uozukxwezkqpfhjlzwjz.supabase.co`

La clave publicable/anon puede estar en el frontend. Nunca colocar una clave `service_role` o secreto en el navegador, archivos públicos ni GitHub.

Variables sugeridas para el frontend:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

No se debe configurar ni publicar la aplicación hasta terminar la integración y las pruebas. Los cambios de trabajo permanecen en la rama `supabase-catalog-foundation`; no modificar `main` ni desplegar sin autorización.
