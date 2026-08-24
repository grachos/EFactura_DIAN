# Contraste contra la documentación oficial de la DIAN

Fuente primaria: **Anexo Técnico de Factura Electrónica de Venta v1.9**,
adoptado por la **Resolución 000165 del 01/NOV/2023** (753 páginas).

```bash
curl -L -o docs-dian/anexo-tecnico-1.9.pdf \
  "https://www.dian.gov.co/impuestos/factura-electronica/Documents/Anexo-Tecnico-Factura-Electronica-de-Venta-vr-1-9.pdf"
```

Esquemas XSD y Schematron: Caja de Herramientas FE v1.9 (`npm run esquemas:sync`).

---

## 1. Confirmado correcto — sin cambios

| Punto | Referencia | Evidencia |
|---|---|---|
| Fórmula y orden del CUFE | §11.2 | Vector oficial reproducido **byte a byte** |
| Fórmula del CUDE (Software-PIN) | §11.4 | Vector oficial reproducido **byte a byte** |
| `SoftwareSecurityCode = SHA-384(Id + PIN + NroDoc)` | §11.8 | Redacción literal del anexo |
| Orden de impuestos `01`(IVA) `04`(INC) `03`(ICA) | §11.2 | Tabla CodImp1/2/3 |
| Impuesto no referenciado → `0.00` | §11.2 | Texto explícito |
| Canonicalización inclusiva `REC-xml-c14n-20010315` | §10.7 | Valor literal |
| Tres referencias en `ds:SignedInfo` (doc, KeyInfo, SignedProperties) | §10.9 | Ejemplo XML idéntico al generado |
| IDs `xmldsig-<uuid>-ref0 / -keyinfo / -signedprops` | §10.9 | Ejemplo XML |
| `rsa-sha256` + `xmlenc#sha256` | §10.6, §10.9 | Valores literales |
| Firma en `ext:UBLExtensions/…/ds:Signature` | §10.8 | XPath literal |
| `SignerRole/ClaimedRoles/ClaimedRole` = `supplier` | §10.12, campos DC54-DC56 | Tabla de campos |
| Identificador y descripción de la política de firma | §10.10 | Valores literales |
| Mínimo dos `ext:UBLExtension` (`2..N`) | FAC01, CAC01 | Tabla de campos |
| `sts:QRCode` contiene sólo la URL | §11.3.1, FAB36 | Tabla de campos |
| URLs del catálogo (hab. y prod.) | §11.7.1 | Valores literales |
| Las notas **no** llevan `sts:InvoiceControl` | FAB04 sólo existe con prefijo F | Ausencia de CAB/DAB |
| Endpoint y contrato `SendBillSync(fileName, contentFile)` | §7.10 | Ejemplo de petición |

## 2. Corregido

| # | Hallazgo | Antes | Ahora |
|---|---|---|---|
| 1 | **Hash de la política de firma** | `…XvqW2JI=` (valor que circula en foros) | `dMoMvtcG5aIzgYo0tIsSQeVJBDnUnfSOfBpxXrmor0Y=`, calculado sobre el PDF oficial |
| 2 | **Contenido del QR impreso** (§11.7) | Sólo la URL | Bloque `NumFac/FecFac/HorFac/NitFac/DocAdq/ValFac/ValIva/ValOtroIm/ValTolFac/CUFE` + URL |
| 3 | **`cbc:DebitNoteTypeCode`** | Se emitía | Eliminado: **UBL 2.1 no lo define**. Provocaba rechazo ZB01 |
| 4 | **Total de la nota débito** | `cac:LegalMonetaryTotal` | `cac:RequestedMonetaryTotal` (lo que exige el XSD) |
| 5 | **Tipos que usan CUDE** | 91, 92 | 91, 92 y **03** (contingencia/transmisión), §11.4 |
| 6 | **`sts:QRCode` en nota crédito** | CUDE propio | CUFE del documento referenciado (CAB36) |
| 7 | **Parseo de la respuesta** | Sensible a mayúsculas | Acepta `xmlDocumentKey` y `XmlDocumentKey` (§7.10.3 usa minúscula inicial) |

Los hallazgos 3 y 4 se detectaron **con los XSD oficiales**, no leyendo el PDF:
sin validación de esquema habrían llegado a producción como rechazos.

## 3. Punto que requiere confirmación en habilitación

**`sts:QRCode` de la nota crédito.** El anexo es asimétrico:

- **CAB36** (CreditNote): *«…reemplazada por el CUFE o CUDE **del documento
  referenciado** en el campo `//cac:BillingReference/cac:InvoiceDocumentReference/cbc:UUID`»*
- **DAB36** (DebitNote): *«…reemplazada por el CUFE o CUDE **del documento electrónico**»*

Se implementó **literalmente**. Si el validador de habilitación exige el CUDE
propio también en la nota crédito, use la escotilla de escape:

```js
codigoParaQrXml({ tipoDocumento: '91', cufe, cufeReferencia, forzarPropio: true })
```

## 4. Erratas detectadas en el propio anexo

No se replican, pero conviene conocerlas al comparar con el PDF:

1. **`ValTolFac`** (§11.7) — parece errata de `ValTotFac`, pero es la grafía del
   anexo en tabla y ejemplo. **Sí se reproduce literalmente**: es el literal
   contra el que se contrasta.
2. **`FecFac: 2019-16-01`** (§11.7) — mes 16. Se usa `YYYY-MM-DD`.
3. **CUFE del ejemplo del QR** de 64 caracteres hex (SHA-256) cuando el CUFE es
   SHA-384 de 96. Residuo de versiones anteriores.
4. Ejemplo de petición de **§7.10.2 (SendBillSync)** que muestra el cuerpo de
   `SendBillAsync`, con texto corrompido por la extracción del PDF.

## 5. Diferencia entre XSD y reglas de negocio

`cbc:UBLVersionID` es `minOccurs="0"` en UBL 2.1: quitarlo **no** rompe el
esquema, pero la DIAN lo rechaza (§7.10.1, *«Campo versión del UBL es
obligatorio "UBL 2.1"»*). La validación XSD es una puerta **necesaria pero no
suficiente**; las reglas de negocio (FAJ, FAD, AA, ZB…) sólo las aplica la DIAN.

Los Schematron oficiales están en `schemas/Schemes/` para quien quiera cubrir
también esa capa localmente.
