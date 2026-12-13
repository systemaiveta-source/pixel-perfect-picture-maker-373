# Formatos de importación contable de WhatsShop

Los importadores actuales aceptan archivos CSV UTF-8 (separador coma, punto y coma o tabulador). El archivo debe tener una fila de encabezados. No se aceptan archivos XLS/XLSX directamente.

## Inventario

Encabezados reconocidos (español o inglés):

`Nombre;SKU;Categoría;Descripción;Precio;Costo;Existencias;Unidad;Impuesto;Stock mínimo;Marca;Imagen`

- `Nombre` es obligatorio.
- Si el SKU ya existe en la tienda, el producto se actualiza por SKU; si no existe, se agrega.
- Si no se proporciona SKU, se agrega un producto nuevo.
- Los campos numéricos deben ser mayores o iguales a cero; existencias y stock mínimo deben ser enteros.
- La importación no elimina productos ni movimientos históricos.
- Los productos nuevos se crean como no publicados en el catálogo; el propietario decide cuándo publicarlos.

## Libro diario

Encabezados recomendados:

`Fecha;Asiento;Descripción;Referencia;Código de cuenta;Débito;Crédito;Moneda`

- Cada asiento se agrupa por el identificador de Asiento (o Referencia cuando no exista).
- Cada línea debe usar una cuenta existente del plan contable.
- Cada asiento debe tener al menos dos líneas y débitos iguales a créditos.
- Las fechas dentro de períodos cerrados se rechazan.

## Balance de comprobación

Encabezados recomendados:

`Código;Cuenta;Débitos;Créditos;Saldo`

- Se importa como un asiento de saldos iniciales con fecha actual.
- Débitos y créditos deben cuadrar.
- El código de cuenta debe existir en el plan contable.

## Resumen financiero

El resumen agregado (por ejemplo, ingresos, gastos y utilidad neta) no basta para crear asientos contables. Para incorporarlo al libro diario se requiere el detalle por cuenta:

`Código de cuenta;Cuenta;Débito;Crédito;Fecha;Descripción;Moneda`

- Cada cuenta debe existir en el plan contable.
- Los importes deben cuadrar y usar la moneda configurada en la tienda.
- No se hace conversión automática entre monedas.

## Exportaciones

El inventario, libro diario, balance de comprobación y resumen financiero se exportan como CSV compatible con hojas de cálculo. El resumen financiero de WhatsShop incluye detalle por cuenta para permitir su posterior importación.
