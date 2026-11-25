# Migrar "Catálogo Studio WhatsApp" a Lovable

Recrear la plataforma completa: comerciantes crean su tienda/catálogo, los clientes piden por WhatsApp, y un administrador gestiona la plataforma. Base de datos, usuarios e imágenes pasan a Lovable Cloud.

## Qué se recrea
- Página de inicio (landing) con planes free / pro / business.
- Inicio de sesión con Google y correo.
- Onboarding del comerciante: datos, número de WhatsApp verificado con código, creación de tienda con enlace propio.
- Panel del comerciante: productos, categorías, diseño de la tienda (Studio), pedidos y su seguimiento, publicación y código QR para WhatsApp.
- Tienda pública por enlace: catálogo, detalle de producto, carrito y envío del pedido a WhatsApp, seguimiento del pedido.
- Panel de administrador: tiendas, usuarios, aprobaciones, suspensiones, consultas, solicitudes de pago, ajustes y registro de actividad.
- Imágenes de ejemplo incluidas en el archivo.

## Datos y usuarios
- Tablas: perfiles, roles, tiendas, ajustes de tienda, categorías, productos, pedidos y artículos, seguimiento, actividad, ajustes de plataforma, consultas y solicitudes de pago.
- Cada comerciante solo ve y edita lo suyo; las tiendas publicadas son visibles para todos; el rol de administrador se guarda aparte.
- El archivo no trae tus datos actuales. La vista previa empezará vacía; después te pediré la exportación de Firebase (tiendas, productos, pedidos y usuarios) para importarla.
- Los usuarios existentes conservarán sus perfiles; en su primer ingreso confirmarán su correo y elegirán una contraseña nueva.

## Verificación por WhatsApp
- Se mantiene el envío de código por WhatsApp Cloud API. Sin las claves funciona en modo de prueba (el código se muestra en pantalla), igual que hoy. Pediré las claves de forma segura al final.

## Detalles técnicos
- TanStack Start: rutas `/`, `/login`, `/onboarding`, `/dashboard/*`, `/admin/*`, `/tienda/$slug`.
- Firestore → Postgres con RLS + GRANTs; tabla `user_roles` con `has_role()`.
- Express (`server.ts`) → server functions: OTP (código con hash y expiración en tabla), subida de imágenes → Cloud Storage con validación de tipo y cuota por plan.
- Firebase Auth → Lovable Cloud Auth (Google + email); mapa de uid antiguo → nuevo para importar.
- Ledger de migración en `.lovable/migrate-external-project/ledger.json`.
- Se descartan Firebase, Express y la clave de Gemini (no hay uso en la app).
