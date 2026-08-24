-- ═══════════════════════════════════════════════════════════════════════════
--  FactElecCOL — Extensión para el panel web
--  Usuarios/roles (JWT), geolocalización de adquirientes y catálogo DANE.
--  Compatible con MariaDB 10.4 (XAMPP) y MySQL 8.
-- ═══════════════════════════════════════════════════════════════════════════
USE factelec_col;

-- ───────────────────────────────────────────────────────────────────────────
-- 1. Usuarios del personal (staff). La autenticación es por JWT; aquí sólo
--    vive el hash bcrypt, nunca la contraseña.
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS usuarios (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email          VARCHAR(150)    NOT NULL,
  nombre         VARCHAR(150)    NOT NULL,
  password_hash  VARCHAR(255)    NOT NULL,
  rol            ENUM('admin','operador') NOT NULL DEFAULT 'operador',
  activo         TINYINT(1)      NOT NULL DEFAULT 1,
  ultimo_acceso  DATETIME        NULL,
  intentos_fallidos SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  bloqueado_hasta   DATETIME     NULL,
  creado_en      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP
                                 ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_usuario_email (email),
  KEY ix_usuario_activo (activo, rol)
) ENGINE=InnoDB;

-- ───────────────────────────────────────────────────────────────────────────
-- 2. Bitácora de acciones del personal (quién emitió/anuló qué).
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS auditoria (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  usuario_id  BIGINT UNSIGNED NULL,
  usuario_email VARCHAR(150)  NULL,
  accion      VARCHAR(60)     NOT NULL,
  entidad     VARCHAR(60)     NULL,
  entidad_id  VARCHAR(60)     NULL,
  detalle     TEXT            NULL,
  ip          VARCHAR(45)     NULL,
  creado_en   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_auditoria_usuario (usuario_id, creado_en),
  KEY ix_auditoria_entidad (entidad, entidad_id),
  CONSTRAINT fk_auditoria_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ───────────────────────────────────────────────────────────────────────────
-- 3. Catálogo DANE con coordenadas, para el mapa de cobertura.
--    Subconjunto de capitales y ciudades principales; amplíelo con el
--    catálogo DANE completo si necesita cobertura nacional.
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS municipios (
  codigo_dane     CHAR(5)      NOT NULL,
  nombre          VARCHAR(120) NOT NULL,
  departamento    CHAR(2)      NOT NULL,
  departamento_nombre VARCHAR(120) NOT NULL,
  latitud         DECIMAL(10,7) NULL,
  longitud        DECIMAL(10,7) NULL,
  PRIMARY KEY (codigo_dane),
  KEY ix_municipio_depto (departamento)
) ENGINE=InnoDB;

INSERT INTO municipios (codigo_dane, nombre, departamento, departamento_nombre, latitud, longitud) VALUES
  ('11001','Bogotá D.C.','11','Bogotá D.C.',4.7110000,-74.0721000),
  ('05001','Medellín','05','Antioquia',6.2442000,-75.5812000),
  ('76001','Cali','76','Valle del Cauca',3.4516000,-76.5320000),
  ('08001','Barranquilla','08','Atlántico',10.9685000,-74.7813000),
  ('13001','Cartagena','13','Bolívar',10.3910000,-75.4794000),
  ('68001','Bucaramanga','68','Santander',7.1193000,-73.1227000),
  ('66001','Pereira','66','Risaralda',4.8133000,-75.6961000),
  ('17001','Manizales','17','Caldas',5.0703000,-75.5138000),
  ('63001','Armenia','63','Quindío',4.5339000,-75.6811000),
  ('54001','Cúcuta','54','Norte de Santander',7.8939000,-72.5078000),
  ('73001','Ibagué','73','Tolima',4.4389000,-75.2322000),
  ('52001','Pasto','52','Nariño',1.2136000,-77.2811000),
  ('23001','Montería','23','Córdoba',8.7479000,-75.8814000),
  ('47001','Santa Marta','47','Magdalena',11.2408000,-74.1990000),
  ('44001','Riohacha','44','La Guajira',11.5444000,-72.9072000),
  ('20001','Valledupar','20','Cesar',10.4631000,-73.2532000),
  ('70001','Sincelejo','70','Sucre',9.3047000,-75.3978000),
  ('41001','Neiva','41','Huila',2.9273000,-75.2819000),
  ('19001','Popayán','19','Cauca',2.4448000,-76.6147000),
  ('50001','Villavicencio','50','Meta',4.1420000,-73.6266000),
  ('15001','Tunja','15','Boyacá',5.5353000,-73.3678000),
  ('81001','Arauca','81','Arauca',7.0847000,-70.7591000),
  ('85001','Yopal','85','Casanare',5.3378000,-72.3959000),
  ('27001','Quibdó','27','Chocó',5.6947000,-76.6611000),
  ('18001','Florencia','18','Caquetá',1.6144000,-75.6062000),
  ('86001','Mocoa','86','Putumayo',1.1472000,-76.6478000),
  ('91001','Leticia','91','Amazonas',-4.2153000,-69.9406000),
  ('88001','San Andrés','88','San Andrés y Providencia',12.5847000,-81.7006000),
  ('05266','Envigado','05','Antioquia',6.1667000,-75.5833000),
  ('05360','Itagüí','05','Antioquia',6.1719000,-75.5983000),
  ('05088','Bello','05','Antioquia',6.3378000,-75.5578000),
  ('25754','Soacha','25','Cundinamarca',4.5794000,-74.2169000),
  ('76520','Palmira','76','Valle del Cauca',3.5394000,-76.3036000),
  ('08758','Soledad','08','Atlántico',10.9172000,-74.7669000),
  ('68276','Floridablanca','68','Santander',7.0625000,-73.0864000),
  ('25473','Mosquera','25','Cundinamarca',4.7058000,-74.2306000),
  ('25286','Funza','25','Cundinamarca',4.7161000,-74.2119000),
  ('25269','Facatativá','25','Cundinamarca',4.8144000,-74.3550000),
  ('76109','Buenaventura','76','Valle del Cauca',3.8801000,-77.0313000),
  ('68081','Barrancabermeja','68','Santander',7.0653000,-73.8547000)
ON DUPLICATE KEY UPDATE nombre = VALUES(nombre), latitud = VALUES(latitud), longitud = VALUES(longitud);

-- ───────────────────────────────────────────────────────────────────────────
-- 4. Geolocalización del adquiriente (para el mapa de cobertura).
--    MariaDB 10.4 no soporta ADD COLUMN IF NOT EXISTS de forma portable en
--    todas las versiones, así que se usa un procedimiento idempotente.
-- ───────────────────────────────────────────────────────────────────────────
DROP PROCEDURE IF EXISTS agregar_columna_si_falta;
DELIMITER //
CREATE PROCEDURE agregar_columna_si_falta(
  IN p_tabla VARCHAR(64), IN p_columna VARCHAR(64), IN p_definicion TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_tabla AND COLUMN_NAME = p_columna
  ) THEN
    SET @ddl = CONCAT('ALTER TABLE `', p_tabla, '` ADD COLUMN `', p_columna, '` ', p_definicion);
    PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
  END IF;
END //
DELIMITER ;

CALL agregar_columna_si_falta('adquirientes', 'latitud',  'DECIMAL(10,7) NULL');
CALL agregar_columna_si_falta('adquirientes', 'longitud', 'DECIMAL(10,7) NULL');
CALL agregar_columna_si_falta('adquirientes', 'notas',    'VARCHAR(500) NULL');
CALL agregar_columna_si_falta('adquirientes', 'activo',   'TINYINT(1) NOT NULL DEFAULT 1');
CALL agregar_columna_si_falta('facturas_electronicas', 'creado_por_id', 'BIGINT UNSIGNED NULL');
CALL agregar_columna_si_falta('facturas_electronicas', 'creado_por_email', 'VARCHAR(150) NULL');

DROP PROCEDURE IF EXISTS agregar_columna_si_falta;

-- Rellena las coordenadas de los adquirientes existentes desde el catálogo.
UPDATE adquirientes a
  JOIN municipios m ON m.codigo_dane = a.municipio_dane
   SET a.latitud = m.latitud, a.longitud = m.longitud
 WHERE a.latitud IS NULL;
