# Catálogo Studio WhatsApp — Plataforma Multiusuario

Plataforma multiusuario para que emprendedores, comercios y empresas creen su catálogo digital personalizado y reciban pedidos directamente por WhatsApp.

## Arquitectura
- **Frontend**: React 19 + Vite + TypeScript + Tailwind CSS v4.
- **Autenticación y Base de Datos**: Firebase Authentication + Cloud Firestore con reglas de aislamiento por propietario (`firestore.rules`).
- **Backend (`server.ts`)**: Express con verificación de ID Token de Firebase, límites de tasa (rate limiting), verificación OTP de WhatsApp/SMS y almacenamiento validado por bytes mágicos para imágenes (`/uploads/:uid/`).

## Scripts
- `npm run dev` — Servidor de desarrollo en puerto 3000.
- `npm run build` — Compilación de producción.
- `npm start` — Ejecución en producción.
- `npm run lint` — Verificación de tipos TypeScript.


## Actualización multiusuario y catálogo gratuito

- El registro de tiendas ya no requiere OTP de WhatsApp, token de Meta, plan de pago ni comprobante bancario. El propietario ingresa el número al que desea recibir pedidos.
- Los catálogos nuevos se crean activos y publicados con el plan interno `free`.
- La ruta `/panel/:slug` ahora valida que el slug pertenezca a la cuenta autenticada y muestra acceso denegado en lugar de abrir otra tienda.
- El directorio público elimina duplicados por slug y no vuelve a mostrar las tiendas propias en la misma sección donde aparecen los paneles del propietario.
- Se retiró el número bancario y los textos de precios/depósitos de las pantallas de registro y página principal.
- Se ajustaron reglas de Firestore para permitir la creación de tiendas gratuitas y sus ajustes públicos dentro del mismo lote de escritura.

### Antes de producción

1. Desplegar `firestore.rules` en el proyecto Firebase correcto.
2. Ejecutar las pruebas de reglas en el emulador de Firebase con dos usuarios distintos.
3. Revisar las tiendas antiguas que sigan en `pending_approval`: esta actualización no migra ni cambia datos existentes automáticamente.
4. Ejecutar `npm install`, `npm run lint` y `npm run build` en un entorno con dependencias disponibles. La compilación completa no se pudo verificar en este entorno porque la instalación de dependencias agotó el tiempo disponible.
