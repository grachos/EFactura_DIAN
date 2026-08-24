# FactElecCOL — Facturación Electrónica DIAN (Software Propio)

Aplicación web completa para emitir facturas electrónicas y notas de ajuste,
firmar localmente con certificado digital y conectarse **directamente** al Web
Service de Validación Previa de la DIAN, sin proveedor tecnológico
intermediario.

```
Panel React ──► API Express ──► CUFE ──► XML UBL 2.1 ──► Firma XAdES-EPES
                                                    ──► Validación XSD
                                                    ──► ZIP + SOAP/WS-Security
                                                    ──► DIAN
                                                    ──► PDF + correo al adquiriente
```

---

## 1. Stack

| Capa | Tecnologías |
|---|---|
| **Frontend** | React 18 · TypeScript · Vite · TailwindCSS · Recharts · Zustand · Lucide · React-Leaflet |
| **Backend** | Node.js · Express · TypeScript (`strict`) · mysql2 (módulos de consulta tipados, sin ORM) · Zod |
| **Auth** | JWT para staff · roles `admin` / `operador` · bcrypt |
| **Documentos** | puppeteer-core (Chrome del sistema) → PDF, con respaldo HTML imprimible · qrcode |
| **Base de datos** | MariaDB 10.4 de XAMPP (compatible con MySQL 8) |

`react-router-dom` se añadió al listado original: una SPA con varias vistas lo
necesita y no hay alternativa razonable en el resto del stack.

---

## 2. Puesta en marcha

**Requisitos:** Node 20.11+, XAMPP con MySQL/MariaDB arrancado, Chrome
(opcional — sin él la representación gráfica se entrega como HTML imprimible).

```bash
npm install
cp .env.example apps/api/.env
npm run db:setup -w @factelec/api -- --seed
npm run dev
```

- Panel: **http://localhost:5173**
- API: **http://localhost:3000** · sonda: `/health`

El primer arranque crea el administrador de `ADMIN_EMAIL` / `ADMIN_PASSWORD`
**sólo si la tabla `usuarios` está vacía**. Cambie esa contraseña desde
*Mi cuenta* apenas entre.

### Comandos

```bash
npm run dev          # API (tsx watch) + panel (Vite) en paralelo
npm run build        # compila ambos
npm test             # 65 pruebas del backend
npm run typecheck    # TypeScript strict en API y panel
```

```bash
npm run esquemas:sync -w @factelec/api        # descarga los XSD oficiales
npm run politica:verificar -w @factelec/api   # recalcula el hash de la política de firma
npm run cert:pruebas -w @factelec/api         # certificado autofirmado local
npm run demo -w @factelec/api                 # pipeline completo sin base de datos
```

---

## 3. Arquitectura

```
apps/
├── api/
│   ├── src/
│   │   ├── config/        env.ts (validado, falla rápido) · constants.ts (catálogos DIAN)
│   │   ├── core/          errors.ts · logger.ts · xpath.ts (envoltorio tipado)
│   │   ├── types/         dian.ts — tipos del dominio y de las filas MySQL
│   │   ├── utils/         money.ts (half-up) · datetime.ts (zona -05:00)
│   │   ├── db/
│   │   │   ├── pool.ts            helpers tipados: query<T>, transaccion<T>
│   │   │   └── queries/           módulos de consulta (SQL a la vista, sin ORM)
│   │   │       ├── facturas.queries.ts
│   │   │       ├── clientes.queries.ts
│   │   │       ├── usuarios.queries.ts
│   │   │       └── dashboard.queries.ts
│   │   ├── services/
│   │   │   ├── cufe.service.ts        SHA-384 · CUFE / CUDE / SoftwareSecurityCode
│   │   │   ├── totales.service.ts     líneas, impuestos, LegalMonetaryTotal
│   │   │   ├── xml/                   builders UBL · AttachedDocument · validador XSD
│   │   │   ├── signature/             PKCS#12 · XAdES-EPES + verificación local
│   │   │   ├── dian/                  ZIP · WS-Security · sobres SOAP · cliente · parser
│   │   │   └── output/                QR · PDF (puppeteer-core) · plantilla · correo
│   │   ├── modules/auth/              JWT · bcrypt · bloqueo por intentos
│   │   ├── orchestrator/              ciclo de vida completo del documento
│   │   ├── http/                      app.ts · schemas.ts (Zod) · routes/ · middlewares/
│   │   └── index.ts                   arranque y apagado ordenado
│   ├── schemas/           XSD y Schematron oficiales (Caja de Herramientas 1.9)
│   ├── certs/             certificado .p12 (fuera de git)
│   └── test/              65 pruebas, incluidos los vectores oficiales del anexo
└── web/
    └── src/
        ├── lib/           api.ts (JWT, errores, descargas protegidas) · format.ts
        ├── store/         auth.ts · ui.ts (Zustand)
        ├── components/    Layout.tsx · ui.tsx
        ├── pages/         Login · Dashboard · Facturas · FacturaDetalle
        │                  Emitir · Clientes · Cobertura · Configuracion · Cuenta
        └── types.ts
```

**Separación de responsabilidades:** los servicios no escriben SQL, los módulos
de consulta no conocen reglas de la DIAN, el orquestador no construye XML y las
rutas no contienen lógica de negocio.

---

## 4. El panel

| Vista | Qué hace |
|---|---|
| **Panel** | Facturado, tasa de aprobación y documentos que requieren atención; serie diaria (Recharts), reparto por estado, clientes principales, motivos de rechazo y **consumo de los rangos de numeración** con alerta de agotamiento |
| **Documentos** | Listado paginado con filtros por estado, tipo, fechas y búsqueda por número/CUFE/NIT; descarga de XML y reenvío del correo |
| **Detalle** | Totales, ítems, CUFE, respuesta de la DIAN y **bitácora de cada llamada SOAP** con su duración; PDF, XML firmado y ApplicationResponse |
| **Emitir** | Factura de venta y notas crédito/débito, con buscador de clientes y totales en vivo |
| **Clientes** | Alta y edición de adquirientes; el municipio DANE completa las coordenadas solo |
| **Cobertura** | Mapa React-Leaflet donde el radio de cada círculo es proporcional a la facturación del cliente |
| **Configuración** | Estado de servicios, resoluciones, gestión de usuarios y bitácora de auditoría (sólo `admin`) |

---

## 5. Decisiones técnicas

### 5.1 Sin ORM: módulos de consulta tipados

`db/pool.ts` expone `query<T>`, `queryOne<T>`, `execute` y `transaccion<T>`.
Cada módulo de `db/queries/` declara el SQL que ejecuta y el tipo de fila que
devuelve. Los parámetros van siempre como placeholders; lo único interpolado es
`LIMIT`/`OFFSET`, forzado a entero.

El agregado del panel se hace **en SQL**: traer 50.000 facturas a memoria para
sumarlas sería el error obvio.

### 5.2 Dos puertas de calidad antes de enviar

Un rechazo consume un consecutivo y obliga a emitir una nota de ajuste, así que
el orquestador valida localmente antes de gastar el viaje de red:

1. **Firma** — recalcula los tres digests y verifica `SignatureValue` contra la
   clave pública incrustada.
2. **Esquema** — valida contra el XSD oficial (rechazo `ZB01` de la DIAN). Se
   valida el XML **firmado**: `ext:ExtensionContent` exige contenido, así que el
   documento sin firmar nunca cumple el esquema.

### 5.3 PDF con Chrome del sistema y respaldo HTML

Se usa `puppeteer-core`, no `puppeteer`: no descarga un Chromium de ~180 MB en
cada instalación. `CHROME_PATH` tiene prioridad; si falta, se autodetecta.

**Sin Chrome el sistema no falla:** `generarRepresentacionGrafica` devuelve el
HTML imprimible con `window.print()`, la ruta lo entrega marcado con la cabecera
`X-Motor-Representacion: html`, y el correo adjunta el HTML en lugar del PDF. El
documento ya es válido ante la DIAN; un fallo de renderizado no debe perderlo.

### 5.4 Ningún documento se queda huérfano

- El consecutivo se reserva con `SELECT … FOR UPDATE`: dos documentos con el
  mismo número son rechazo garantizado.
- Si la DIAN **no responde** (timeout, 5xx, DNS) el documento pasa a
  `CONTINGENCIA` conservando su número, y `reintentarPendientes()` lo reenvía.
- Si la DIAN **responde rechazando**, la emisión no lanza: devuelve el `id` en
  estado `ERROR` para que el operador pueda abrir el documento y leer el motivo.
  Lanzar dejaría un registro en la base sin que la interfaz supiera su
  identificador.

### 5.5 Autenticación

JWT firmado con `JWT_SECRET`, bcrypt coste 12, respuesta uniforme ante usuario
inexistente o contraseña incorrecta (no se filtra qué correos existen) y bloqueo
temporal tras `AUTH_MAX_INTENTOS` fallos. Un admin no puede desactivarse ni
degradarse a sí mismo. El guardia del cliente es comodidad: la API vuelve a
comprobar el rol en cada petición.

### 5.6 `crypto.pkcs12` no existe en Node.js

`node:crypto` no abre contenedores PKCS#12; sólo consume PEM/DER, y el único
punto donde Node procesa un `.pfx` es `tls.createSecureContext`, que no devuelve
la clave. Se usa `node-forge` para abrir el `.p12` y `node:crypto` nativo para la
firma RSA-SHA256. Alternativa sin dependencia:

```bash
openssl pkcs12 -in cert.p12 -nocerts -nodes -out clave.pem
openssl pkcs12 -in cert.p12 -clcerts -nokeys  -out cert.pem
```

### 5.7 Dos firmas, dos canonicalizaciones

| | XAdES-EPES | WS-Security |
|---|---|---|
| Qué firma | El documento UBL | El sobre SOAP |
| Para qué | Validez jurídica | Autenticación del canal |
| Canonicalización | C14N **inclusiva** | C14N **exclusiva** |
| Referencias | Documento + KeyInfo + SignedProperties | Timestamp + Body |

---

## 6. Contraste con la documentación oficial

Verificado contra el **Anexo Técnico v1.9** (Resolución 000165 del 01/NOV/2023)
y los **XSD oficiales**. Detalle completo en
[`docs-dian/HALLAZGOS.md`](docs-dian/HALLAZGOS.md).

Reproducido **byte a byte** contra los vectores del anexo: CUFE (§11.2.1), CUDE
(§11.4), `SoftwareSecurityCode` (§11.8), canonicalización (§10.7), estructura de
`ds:SignedInfo` (§10.9) y política de firma (§10.10).

Corregido tras leer la fuente: hash de la política de firma, contenido del QR
impreso (§11.7), `cbc:DebitNoteTypeCode` inexistente en UBL 2.1,
`cac:RequestedMonetaryTotal` en notas débito, tipo 03 con CUDE, `sts:QRCode` de
la nota crédito y el parseo de `xmlDocumentKey` en minúscula.

---

## 7. Estado verificado

- **65 pruebas del backend pasando**, incluidos los vectores oficiales del anexo
  y la validación XSD de factura, nota crédito, nota débito y AttachedDocument.
- **TypeScript `strict` sin errores** en API y panel.
- **Extremo a extremo contra la DIAN real:** el pipeline completo se ejecutó
  contra `vpfe-hab.dian.gov.co` — CUFE, XML firmado, XSD, ZIP, sobre SOAP
  firmado y respuesta recibida (HTTP 500 con SOAP Fault, lo esperado con un
  certificado autofirmado y un software no registrado).
- **PDF generado** con el Chrome del sistema vía puppeteer-core.

---

## 8. Lo que falta para producción

No se puede verificar desde la documentación: son credenciales propias de su
habilitación.

1. **Clave técnica** de su resolución (tabla `resoluciones`). Un carácter
   distinto invalida todos los CUFE.
2. **`DIAN_SOFTWARE_ID` y `DIAN_SOFTWARE_PIN`** del software registrado.
3. **Certificado digital** de una entidad acreditada por la ONAC, con
   `Digital Signature` y `Non Repudiation` en el Key Usage (§10.14). El de
   `npm run cert:pruebas` es autofirmado y sólo sirve localmente — es la razón
   del SOAP Fault en la prueba anterior.
4. **Set de pruebas de habilitación** vía `SendTestSetAsync`.
5. **Reglas de negocio** (FAJ, FAD, AA, ZB…): sólo las aplica la DIAN. El XSD
   local es una puerta necesaria pero no suficiente; los Schematron oficiales
   están en `apps/api/schemas/Schemes/`.
6. **`sts:QRCode` de la nota crédito**: ver el punto 3 de `HALLAZGOS.md`.

`DIAN_AMBIENTE=1` activa producción: los documentos tienen efectos fiscales
reales. El arranque avisa y el panel muestra una banda roja permanente.

### Antes de exponer el panel fuera de su red

- `JWT_SECRET` largo y aleatorio (el `.env.example` incluye el comando).
- `CORS_ORIGINS` con el dominio real, no `localhost`.
- HTTPS por delante (Apache de XAMPP o un proxy inverso).
- La contraseña del administrador inicial cambiada.

---

## 9. Fuentes

- [Anexo Técnico de Factura Electrónica de Venta v1.9](https://www.dian.gov.co/impuestos/factura-electronica/Documents/Anexo-Tecnico-Factura-Electronica-de-Venta-vr-1-9.pdf)
- [Documentación técnica DIAN](https://www.dian.gov.co/impuestos/factura-electronica/documentacion/Paginas/documentacion-tecnica.aspx)
- [Política de firma v2](https://facturaelectronica.dian.gov.co/politicadefirma/v2/politicadefirmav2.pdf)
- Caja de Herramientas FE v1.9 — espejo usado por `esquemas:sync`:
  [Kreo-one/dian_toolkit](https://github.com/Kreo-one/dian_toolkit). **Compárelo
  con la caja oficial antes de producción**: es un tercero, no la DIAN.
