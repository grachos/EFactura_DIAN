-- ═══════════════════════════════════════════════════════════════════════════
--  FactElecCOL — Esquema de Facturación Electrónica DIAN (Colombia)
--  Motor: MySQL 8.0+ / InnoDB / utf8mb4
-- ═══════════════════════════════════════════════════════════════════════════

CREATE DATABASE IF NOT EXISTS factelec_col
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE factelec_col;

-- ───────────────────────────────────────────────────────────────────────────
-- 1. Resoluciones de facturación (rangos autorizados por la DIAN)
--    La "clave técnica" sólo existe para resoluciones de FACTURA DE VENTA y
--    es insumo obligatorio del CUFE (Anexo Técnico 1.9).
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS resoluciones (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  numero_resolucion  VARCHAR(30)     NOT NULL,
  prefijo            VARCHAR(10)     NOT NULL DEFAULT '',
  rango_desde        BIGINT UNSIGNED NOT NULL,
  rango_hasta        BIGINT UNSIGNED NOT NULL,
  consecutivo_actual BIGINT UNSIGNED NOT NULL,
  clave_tecnica      VARCHAR(120)    NULL,
  fecha_desde        DATE            NOT NULL,
  fecha_hasta        DATE            NOT NULL,
  tipo_documento     CHAR(2)         NOT NULL DEFAULT '01',
  activa             TINYINT(1)      NOT NULL DEFAULT 1,
  creado_en          DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_resolucion (numero_resolucion, prefijo),
  KEY ix_res_activa (activa, tipo_documento, prefijo)
) ENGINE=InnoDB;

-- ───────────────────────────────────────────────────────────────────────────
-- 2. Adquirientes (clientes)
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS adquirientes (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tipo_identificacion CHAR(2)      NOT NULL DEFAULT '31',
  numero_documento    VARCHAR(20)  NOT NULL,
  digito_verificacion CHAR(1)      NULL,
  razon_social        VARCHAR(255) NOT NULL,
  tipo_persona        CHAR(1)      NOT NULL DEFAULT '2',
  regimen_fiscal      CHAR(2)      NOT NULL DEFAULT '49',
  responsabilidades   VARCHAR(120) NOT NULL DEFAULT 'R-99-PN',
  direccion           VARCHAR(255) NULL,
  municipio_dane      CHAR(5)      NULL,
  departamento_dane   CHAR(2)      NULL,
  pais                CHAR(2)      NOT NULL DEFAULT 'CO',
  email               VARCHAR(150) NULL,
  telefono            VARCHAR(40)  NULL,
  creado_en           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_adq_doc (tipo_identificacion, numero_documento),
  KEY ix_adq_email (email)
) ENGINE=InnoDB;

-- ───────────────────────────────────────────────────────────────────────────
-- 3. Tabla maestra: facturas_electronicas
--    Cubre Factura de Venta (01), Nota Crédito (91) y Nota Débito (92).
--    Almacena el XML emitido y el ApplicationResponse de la DIAN en LONGTEXT.
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS facturas_electronicas (
  id                      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

  -- Identificación del documento -------------------------------------------
  tipo_documento          ENUM('01','91','92','02','03') NOT NULL DEFAULT '01',
  prefijo                 VARCHAR(10)     NOT NULL DEFAULT '',
  consecutivo             BIGINT UNSIGNED NOT NULL,
  numero_documento        VARCHAR(30)     NOT NULL,
  resolucion_id           BIGINT UNSIGNED NULL,

  -- Código Único (CUFE para facturas / CUDE para notas) --------------------
  cufe                    CHAR(96)        NULL,
  tipo_codigo_unico       ENUM('CUFE','CUDE') NOT NULL DEFAULT 'CUFE',
  cadena_cufe             TEXT            NULL,
  codigo_seguridad_sw     CHAR(96)        NULL,
  qr_data                 VARCHAR(512)    NULL,

  -- Partes -----------------------------------------------------------------
  emisor_nit              VARCHAR(20)     NOT NULL,
  adquiriente_id          BIGINT UNSIGNED NULL,
  adquiriente_doc         VARCHAR(20)     NOT NULL,
  adquiriente_nombre      VARCHAR(255)    NOT NULL,
  adquiriente_email       VARCHAR(150)    NULL,

  -- Fechas y moneda --------------------------------------------------------
  fecha_emision           DATE            NOT NULL,
  hora_emision            VARCHAR(14)     NOT NULL,
  fecha_vencimiento       DATE            NULL,
  moneda                  CHAR(3)         NOT NULL DEFAULT 'COP',

  -- Totales (LegalMonetaryTotal) -------------------------------------------
  subtotal                DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_descuentos        DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_cargos            DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_base_imponible    DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_iva               DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_impoconsumo       DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_ica               DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_impuestos         DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_con_impuestos     DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_anticipos         DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_a_pagar           DECIMAL(18,2)   NOT NULL DEFAULT 0,

  -- Estado frente a la DIAN ------------------------------------------------
  estado_dian             ENUM('PENDIENTE','ENVIADO','APROBADO','RECHAZADO','CONTINGENCIA','ERROR')
                          NOT NULL DEFAULT 'PENDIENTE',
  codigo_respuesta        VARCHAR(10)     NULL,
  mensaje_respuesta       TEXT            NULL,
  track_id                VARCHAR(120)    NULL,
  es_valida               TINYINT(1)      NOT NULL DEFAULT 0,
  fecha_envio_dian        DATETIME        NULL,
  fecha_respuesta_dian    DATETIME        NULL,
  intentos_envio          SMALLINT UNSIGNED NOT NULL DEFAULT 0,

  -- Contingencia -----------------------------------------------------------
  en_contingencia         TINYINT(1)      NOT NULL DEFAULT 0,
  motivo_contingencia     VARCHAR(255)    NULL,

  -- Artefactos XML ---------------------------------------------------------
  xml_generado            LONGTEXT        NULL,
  xml_respuesta_dian      LONGTEXT        NULL,
  nombre_archivo_xml      VARCHAR(120)    NULL,

  -- Notificación al adquiriente --------------------------------------------
  email_enviado           TINYINT(1)      NOT NULL DEFAULT 0,
  fecha_email             DATETIME        NULL,
  error_email             VARCHAR(500)    NULL,

  -- Referencia (notas de ajuste -> documento afectado) ---------------------
  documento_referencia_id BIGINT UNSIGNED NULL,
  cufe_referencia         CHAR(96)        NULL,
  codigo_correccion       CHAR(2)         NULL,
  razon_nota              VARCHAR(255)    NULL,

  creado_en               DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en          DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP
                                          ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_doc (tipo_documento, prefijo, consecutivo),
  UNIQUE KEY uq_cufe (cufe),
  KEY ix_estado (estado_dian, fecha_emision),
  KEY ix_adquiriente (adquiriente_doc),
  KEY ix_fecha (fecha_emision),
  KEY ix_track (track_id),
  CONSTRAINT fk_fe_adquiriente FOREIGN KEY (adquiriente_id)
    REFERENCES adquirientes (id) ON DELETE SET NULL,
  CONSTRAINT fk_fe_resolucion FOREIGN KEY (resolucion_id)
    REFERENCES resoluciones (id) ON DELETE SET NULL,
  CONSTRAINT fk_fe_referencia FOREIGN KEY (documento_referencia_id)
    REFERENCES facturas_electronicas (id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ───────────────────────────────────────────────────────────────────────────
-- 4. Ítems del documento
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS facturas_items (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  factura_id     BIGINT UNSIGNED NOT NULL,
  linea          INT UNSIGNED    NOT NULL,
  codigo         VARCHAR(60)     NULL,
  descripcion    VARCHAR(500)    NOT NULL,
  cantidad       DECIMAL(18,6)   NOT NULL DEFAULT 1,
  unidad_medida  VARCHAR(10)     NOT NULL DEFAULT '94',
  valor_unitario DECIMAL(18,6)   NOT NULL DEFAULT 0,
  descuento      DECIMAL(18,2)   NOT NULL DEFAULT 0,
  subtotal       DECIMAL(18,2)   NOT NULL DEFAULT 0,
  porcentaje_iva DECIMAL(6,2)    NOT NULL DEFAULT 0,
  valor_iva      DECIMAL(18,2)   NOT NULL DEFAULT 0,
  porcentaje_inc DECIMAL(6,2)    NOT NULL DEFAULT 0,
  valor_inc      DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_linea    DECIMAL(18,2)   NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_item_linea (factura_id, linea),
  CONSTRAINT fk_item_factura FOREIGN KEY (factura_id)
    REFERENCES facturas_electronicas (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ───────────────────────────────────────────────────────────────────────────
-- 5. Bitácora de transacciones con la DIAN (auditoría / soporte)
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS dian_transacciones (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  factura_id    BIGINT UNSIGNED NULL,
  operacion     VARCHAR(60)     NOT NULL,
  http_status   SMALLINT        NULL,
  exitosa       TINYINT(1)      NOT NULL DEFAULT 0,
  duracion_ms   INT UNSIGNED    NULL,
  request_soap  LONGTEXT        NULL,
  response_soap LONGTEXT        NULL,
  error_detalle TEXT            NULL,
  creado_en     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_tx_factura (factura_id, creado_en),
  CONSTRAINT fk_tx_factura FOREIGN KEY (factura_id)
    REFERENCES facturas_electronicas (id) ON DELETE CASCADE
) ENGINE=InnoDB;
