# Tareas actuales

## Perfil de comprador y contacto de pedidos
- [x] Editar y guardar nombre/teléfono opcionales en los campos existentes del perfil, con estados de carga, error y éxito.
- [x] Precargar el contacto del perfil en pedidos autenticados y conservar el flujo editable para invitados o datos incompletos.
- [x] Mostrar ID, correo, registro y actividad de compras en la tabla administrativa autorizada.
- [x] Añadir pruebas enfocadas, validar pedido móvil de invitado, tipos y compilación sin publicar.
- [ ] Validar guardado persistente y panel administrativo con una sesión real autorizada; no hay credenciales de la app disponibles en el entorno.

- [ ] Mantener la portada de tienda a cobertura total y altura estable, con contenido en una capa superpuesta independiente.
- [ ] Conectar desvanecer, fundido cruzado, desplazamiento y zoom a transiciones reales, solapadas y con precarga.
- [ ] Añadir pruebas enfocadas y verificar editor/tienda pública en móvil, tableta y escritorio, incluidos cambios de contenido y transición.
- [ ] Registrar la corrección sin publicar ni desplegar.

- [ ] Validar el alta real con Supabase: corregidos plan efectivo, bloqueo de doble envío y navegación; falta sesión autorizada de prueba.
- [x] Poner el logo primero, con vista previa, progreso por etapas, confirmación, error y reintento.
- [ ] Completar atomicidad de creación: cinco categorías/productos implementados solo para altas nuevas; requiere acceso de escritura autorizado a Supabase para una operación transaccional.
- [x] Reorganizar la imagen del producto al inicio y conservar datos/borrador e imágenes pendientes por cuenta/tienda hasta guardar o cancelar.
- [ ] Verificar extras y categorías en navegador: corregido filtrado destructivo y pérdida de categoryData al guardar; pruebas de extras pasan, comprobación de interacción incompleta.
- [ ] Terminar pruebas móvil/escritorio y persistencia: reglas locales y comprobación automática pasan; falta sesión de prueba, y se agotaron los créditos durante la prueba del navegador.
- [ ] Preparar publicación tras validación completa: conserva fallo anterior de test:catalog en enlaces compartidos; no publicar todavía.

- [x] Verificar mejoras de descubrimiento de WhatsShop: metadatos, categorías públicas del sitemap y comprobaciones de rastreo (7 pruebas y navegador sin errores).
- [ ] Confirmar acceso a Search Console para consultar indexación real (requiere conectar una cuenta autorizada).

- [x] Personalizar la instalación de cada tienda con su nombre y logo.
- [x] Eliminar el antiguo proxy externo, sus archivos, configuración y flujo de despliegue.
- [x] Servir metadatos de tienda y producto con la función Supabase `social-preview` para rastreadores sin JavaScript.
- [x] Conservar los manifiestos e iconos PNG generados por `store-pwa-manifest`.
- [x] Ejecutar pruebas de dos tiendas/productos, Chrome con emulación Android, tipos y compilación.
- [x] Registrar las mejoras de descubrimiento en GitHub.
- [ ] Publicar y confirmar las URLs públicas (bloqueado por la prueba preexistente de enlaces compartidos: destino esperado Supabase, destino actual media.whatsshop.app).

## Acceso de promotores / Closer Digital
- [x] «Olvidé mi contraseña» en el acceso de promotores, con enlace fijo al dominio oficial, y uso de ese acceso en /agente y /closer.
- [x] /restablecer espera la sesión del enlace, no redirige antes de guardar y avisa si el enlace venció.
- [x] Reintento sin cerrar sesión cuando falla la verificación de rol; dominios obsoletos eliminados.
- [ ] Confirmar en Supabase Auth → URL Configuration que `https://whatsshop.app/**` está en Redirect URLs y Site URL es `https://whatsshop.app` (sin acceso desde aquí).
- [ ] Desplegar las funciones `create-device-link` y `store-pwa-manifest` actualizadas en Supabase (sin credenciales de despliegue aquí).
- [ ] Probar el restablecimiento real con la cuenta de Vivaz Gregorio una vez confirmado lo anterior.
