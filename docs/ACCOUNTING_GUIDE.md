# Guía del módulo contable de WhatsShop

## Conciliación bancaria mediante CSV

1. Abre **Contabilidad → Conciliación bancaria**.
2. Crea o selecciona una conciliación abierta con el período y la cuenta bancaria correctos.
3. Importa un archivo CSV con encabezados reconocibles:
   - Fecha: `fecha`, `date` o `transaction_date`
   - Descripción: `descripción`, `description`, `concepto` o `detalle`
   - Referencia (opcional): `referencia`, `reference` o `cheque`
   - Débito y crédito: `debit` / `debito` / `cargo` y `credit` / `credito` / `abono`
4. El importador interpreta el extracto desde la perspectiva del banco: un débito bancario es una salida y se convierte en crédito de la cuenta de activo del comercio; un crédito bancario es un depósito y se convierte en débito de esa cuenta.
5. Revisa las coincidencias con el libro diario y completa la conciliación solo cuando todo esté conciliado.

Ejemplo:

```csv
Fecha;Descripción;Referencia;Débito;Crédito
2026-12-01;Compra de suministros;CH-001;125.50;0
2026-12-02;Depósito de ventas;DEP-002;0;350.00
```

Se aceptan fechas ISO (`YYYY-MM-DD`) y fechas `DD/MM/YYYY`, además de importes con separadores decimales habituales. Los movimientos deben pertenecer al período de la conciliación.

## Imprimir documentos y guardar como PDF

En **Facturas y compras**, usa **Imprimir / PDF** en el documento correspondiente. Desde el diálogo del navegador puedes imprimirlo o seleccionar **Guardar como PDF**. El documento muestra los datos fiscales del comercio, el contacto, las fechas, los importes, impuestos y saldo.

## Perfil fiscal de cada tienda

En **Informes → Configuración contable y fiscal**, cada comercio puede guardar su país (código ISO de dos letras), nombre legal, identificación tributaria, dirección, régimen, moneda y tasa fiscal.

Si activa **precios con impuesto incluido**, el importe introducido se interpreta como total bruto y el sistema separa la base y el impuesto para contabilizarlos. Si está desactivado, el impuesto se calcula adicionalmente sobre la base.

**Importante:** esta configuración y los documentos imprimibles son herramientas contables/comerciales. No constituyen certificación fiscal ni sustituyen la factura electrónica, numeración autorizada, retenciones, declaraciones u otros requisitos que exija la autoridad tributaria de cada país. Esos requisitos deben configurarse y validarse por jurisdicción antes de declarar el sistema fiscalmente conforme.
