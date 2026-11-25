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
- El código fuente original ya fue importado desde `catalogo-studio-whatsapp-corregido.zip` mediante GitHub Actions (ejecución 45549927526, resultado `success`).
- La aplicación todavía NO está conectada a Supabase ni se ha publicado.
- Se corrigió la política `consultations_insert_public_store`: ahora exige que `owner_uid` coincida con el propietario real de la tienda publicada y activa.
- La validación automática de Node.js completó correctamente `npm install`, `npm run lint` y `npm run build` en GitHub Actions (ejecución 45550728166, `success`).
- Se corrigió la incompatibilidad entre Vite 8 y la versión declarada de esbuild; el typecheck excluye archivos sobrantes de la plantilla Lovable que no pertenecen a esta aplicación.

## Esquema creado

Perfiles, roles, tiendas, ajustes de tienda, categorías, productos, pedidos, artículos de pedido, seguimiento, registros de actividad, configuración de plataforma, consultas y solicitudes de pago.

Las tablas tienen RLS habilitada. Esto confirma que la protección está activada, pero no sustituye las pruebas de autorización con dos cuentas distintas. No considerar la aplicación lista para producción hasta completar esas pruebas.

## Código fuente integrado

El código del ZIP `catalogo-studio-whatsapp-corregido.zip` ya está integrado en esta rama. La aplicación es React 19 + Vite + Express y su capa de autenticación/datos todavía usa Firebase Authentication y Cloud Firestore.

Se conservaron los componentes de catálogo, panel de comercio, administración, tienda pública, editor, pedidos y publicación por WhatsApp. La integración a Supabase debe hacerse por etapas; no se ha reemplazado Firebase todavía.

## Próximas etapas obligatorias

1. Integrar el código fuente completo del ZIP en esta rama, preservando la versión original como referencia.
2. Configurar Supabase Auth (el inicio de sesión Google requiere habilitar Google como proveedor en Supabase y configurar sus credenciales OAuth; todavía no está configurado).
3. Adaptar autenticación Firebase a Supabase Auth.
4. Reemplazar las operaciones Firestore por consultas Supabase y adaptar los nombres/campos al esquema existente.
5. Migrar carga de imágenes a Storage y revisar las políticas del bucket.
6. Revisar el servidor Express: actualmente valida Firebase ID Tokens; deberá validar sesiones/JWT de Supabase.
7. Verificar que cada usuario solo pueda abrir y modificar su propia tienda y datos.
8. Verificar que los datos bancarios y solicitudes de pago no sean visibles públicamente.
9. Probar registro, inicio de sesión, creación de tienda, productos, pedidos, seguimiento y administración.
10. Ejecutar lint, pruebas y build de producción.

## Configuración

URL del proyecto:
`https://uozukxwezkqpfhjlzwjz.supabase.co`

La clave publicable/anon puede estar en el frontend. Nunca colocar una clave `service_role` o secreto en el navegador, archivos públicos ni GitHub.

Variables sugeridas para el frontend:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

No se debe configurar ni publicar la aplicación hasta terminar la integración y las pruebas. Los cambios de trabajo permanecen en la rama `supabase-catalog-foundation`; no modificar `main` ni desplegar sin autorización.
