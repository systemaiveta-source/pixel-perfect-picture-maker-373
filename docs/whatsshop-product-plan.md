# WhatsShop — identidad y alcance del producto

## Nombre oficial
WhatsShop. Este nombre sustituye la denominación provisional “Catálogo Studio WhatsApp” en la experiencia del producto.

## Objetivo
Aplicación móvil-first para que cada comercio gestione su propia tienda, catálogo, pedidos y consultas, y para que sus clientes exploren y contacten al comercio.

## Requisitos funcionales
- PWA instalable en Android y otros dispositivos compatibles, con icono, nombre y experiencia standalone.
- Aislamiento estricto entre tiendas: cada usuario solo puede consultar y administrar los datos que le pertenecen.
- Catálogos públicos sin exponer información bancaria privada, datos internos de administración ni precios internos de planes.
- Notificaciones Web Push con texto, icono y miniatura opcional; entrega cuando la app está cerrada, sujeta a permisos del usuario, soporte del navegador y servicio push de backend.
- Integración WhatsApp para iniciar chats y compartir pedidos. Las llamadas de voz/video requieren una integración/API de WhatsApp Business compatible y habilitación de Meta; no se deben simular con enlaces de chat.
- Hosting previsto: Lovable, usando el proyecto GitHub conectado. Mantener GitHub como fuente de código y Supabase para la nueva capa de datos; evitar acciones que consuman créditos de IA de Lovable.

## Estado técnico
- Se incorpora manifest PWA y un service worker inicial.
- El service worker solo almacena en caché el manifest y el icono; no almacena páginas autenticadas, respuestas API ni datos privados.
- El manejador de push puede mostrar título, texto, icono y miniatura cuando el navegador lo soporte.
- Aún falta: suscripción push desde la interfaz, generación y custodia de claves VAPID, endpoint backend para guardar suscripciones, envío autenticado de notificaciones y pruebas reales en Android.
- La app todavía usa Firebase en su lógica principal. La migración a Supabase debe completarse y probarse antes de retirar Firebase.
- El icono SVG actual es una marca provisional de aplicación, no el logotipo maestro definitivo. La creación del logotipo final queda pendiente de generación gráfica y aprobación.

## Seguridad y privacidad
- No incluir claves privadas, service role keys, tokens de WhatsApp ni VAPID private keys en el frontend.
- No enviar notificaciones con información sensible ni datos bancarios.
- Validar en backend que el usuario que solicita un envío tiene permiso sobre la tienda y el evento.
- Las notificaciones son opcionales y solo se activan después de consentimiento explícito del usuario.
