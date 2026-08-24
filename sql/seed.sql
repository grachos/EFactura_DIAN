-- ═══════════════════════════════════════════════════════════════════════════
--  Datos iniciales de ejemplo — AMBIENTE DE HABILITACIÓN
--
--  Sustituya numero_resolucion, rangos, fechas y clave_tecnica por los valores
--  EXACTOS de su resolución de numeración. La clave técnica se obtiene en el
--  portal de la DIAN (Habilitación > Rangos de numeración) y cualquier
--  diferencia de un carácter invalida todos los CUFE calculados.
-- ═══════════════════════════════════════════════════════════════════════════
USE factelec_col;

-- Resolución de facturación de venta (tipo 01) para el set de pruebas
INSERT INTO resoluciones (
  numero_resolucion, prefijo, rango_desde, rango_hasta, consecutivo_actual,
  clave_tecnica, fecha_desde, fecha_hasta, tipo_documento, activa
) VALUES (
  '18760000001', 'SETP', 990000000, 995000000, 989999999,
  'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c', '2026-01-01', '2026-12-31', '01', 1
) ON DUPLICATE KEY UPDATE activa = VALUES(activa);

-- Las notas de ajuste no requieren resolución con clave técnica: usan CUDE.
-- Aun así necesitan su propio control de consecutivos.
INSERT INTO resoluciones (
  numero_resolucion, prefijo, rango_desde, rango_hasta, consecutivo_actual,
  clave_tecnica, fecha_desde, fecha_hasta, tipo_documento, activa
) VALUES
  ('NC-INTERNA', 'NC', 1, 9999999, 0, NULL, '2026-01-01', '2030-12-31', '91', 1),
  ('ND-INTERNA', 'ND', 1, 9999999, 0, NULL, '2026-01-01', '2030-12-31', '92', 1)
ON DUPLICATE KEY UPDATE activa = VALUES(activa);

-- Adquiriente de ejemplo
INSERT INTO adquirientes (
  tipo_identificacion, numero_documento, digito_verificacion, razon_social,
  tipo_persona, regimen_fiscal, responsabilidades, direccion,
  municipio_dane, departamento_dane, pais, email, telefono
) VALUES (
  '31', '900123456', '1', 'CLIENTE DE PRUEBAS SAS',
  '1', '48', 'O-13', 'CRA 5 # 10-20',
  '11001', '11', 'CO', 'cliente@ejemplo.com', '6011234567'
) ON DUPLICATE KEY UPDATE razon_social = VALUES(razon_social);
