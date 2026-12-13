# Nóminas y planillas configurables por empresa

WhatsShop usa una configuración de nómina aislada por tienda/empresa. No aplica por defecto porcentajes, topes, tramos fiscales ni reglas laborales de un país a otro.

## Configuración por empresa

- País, estado/provincia/región, moneda y zona horaria.
- Frecuencia de pago: semanal, quincenal (14 días), dos veces al mes, mensual o personalizada.
- Horas ordinarias por período, registro patronal y fecha de vigencia.
- Parámetros fiscales, seguridad social y otras obligaciones como JSON estructurado editable por empresa.
- Redondeo y moneda de la nómina.

## Empleados

El expediente permite código interno, datos de contacto, identificadores fiscales/laborales, cargo, departamento, fecha de contratación, tipo y frecuencia de salario, moneda, salario base, datos bancarios y perfiles fiscales y de seguridad social.

## Conceptos de nómina

Cada empresa crea sus propias percepciones, deducciones, aportes patronales y reembolsos. Un concepto puede ser manual, fijo, porcentual, por horas/tarifa o fórmula configurable. Se registra si es imponible, sujeto a seguridad social, recurrente y su período de vigencia.

## Historial y auditoría

La base de datos separa períodos de nómina, detalle por empleado y líneas por concepto. Cada corrida guarda una instantánea de la configuración para preservar el cálculo histórico aunque la empresa cambie sus tasas después.

## Reglas de seguridad y cumplimiento

Los datos están aislados por tienda y sujetos al permiso `payroll.view` o `payroll.edit`; el propietario conserva acceso completo. Los roles del equipo pueden recibir permisos de planilla independientes de contabilidad e inventario.

Las tasas, exenciones, límites y fórmulas deben ser confirmados por la empresa según su jurisdicción y fecha de vigencia. La configuración no sustituye la validación de un profesional local. No se debe aprobar ni pagar una nómina hasta completar la implementación y prueba de cálculo, recibos, aprobación, pago y contabilización.
