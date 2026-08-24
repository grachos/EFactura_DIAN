/**
 * Vectores de prueba tomados LITERALMENTE del Anexo Técnico de Factura
 * Electrónica de Venta v1.9 (Resolución 000165 del 01/NOV/2023).
 *
 * Estas pruebas son la red de seguridad más importante del proyecto: si el
 * cálculo del CUFE se desvía un solo carácter, la DIAN rechaza el 100 % de los
 * documentos con la regla "Valor del CUFE no está calculado correctamente".
 *
 * Fuente local: docs-dian/anexo-tecnico-1.9.pdf
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';

import { calcularCodigoUnico, calcularCodigoSeguridadSoftware } from '../src/services/cufe.service.js';
import { construirContenidoQr, construirUrlQr, codigoParaQrXml } from '../src/services/output/qr.service.js';
import { ALGO, USA_CUDE, TIPO_DOC } from '../src/config/constants.js';

// ─── §11.2.1 — CUFE de una factura electrónica de venta ─────────────────────
test('[Anexo 1.9 §11.2.1] CUFE de factura de venta reproduce el vector oficial', () => {
  const { codigo, cadena, tipo } = calcularCodigoUnico({
    tipoDocumento: TIPO_DOC.FACTURA_VENTA,
    numeroDocumento: '323200000129',
    fechaEmision: '2019-01-16',
    horaEmision: '10:53:10-05:00',
    subtotal: 1500000.00,
    totalIva: 285000.00,
    totalInc: 0.00,
    totalIca: 0.00,
    totalAPagar: 1785000.00,
    nitEmisor: '700085371',
    docAdquiriente: '800199436',
    claveTecnica: '693ff6f2a553c3646a063436fd4dd9ded0311471',
    ambiente: '1',
  });

  assert.equal(tipo, 'CUFE');
  assert.equal(
    cadena,
    '3232000001292019-01-1610:53:10-05:001500000.0001285000.00040.00030.00' +
    '1785000.00700085371800199436693ff6f2a553c3646a063436fd4dd9ded03114711',
  );
  assert.equal(
    codigo,
    '8bb918b19ba22a694f1da11c643b5e9de39adf60311cf179179e9b33381030bcd4c3c3f156c506ed5908f9276f5bd9b4',
  );
});

// ─── §11.4 — CUDE con Software-PIN ──────────────────────────────────────────
test('[Anexo 1.9 §11.4] CUDE con Software-PIN reproduce el vector oficial', () => {
  const { codigo, cadena, tipo } = calcularCodigoUnico({
    tipoDocumento: TIPO_DOC.FACTURA_CONTINGENCIA, // InvoiceTypeCode = 03
    numeroDocumento: '8110007871',
    fechaEmision: '2019-02-20',
    horaEmision: '16:46:55-05:00',
    subtotal: 235.28,
    totalIva: 19.00,
    totalInc: 0.00,
    totalIca: 8.28,
    totalAPagar: 262.56,
    nitEmisor: '900373076',
    docAdquiriente: '8355990',
    softwarePin: '12345',
    ambiente: '2',
  });

  assert.equal(tipo, 'CUDE');
  assert.equal(
    cadena,
    '81100078712019-02-2016:46:55-05:00235.280119.00040.00038.28262.569003730768355990123452',
  );
  assert.equal(
    codigo,
    '955327eb55f8bdf16d069358a063d87e1577a292cb088ec186ed60bbc38e750b7b3980659b278ead789b95f9c51a9ef7',
  );
});

test('[Anexo 1.9 §11.4] los tipos 91, 92 y 03 usan CUDE; 01 y 02 usan CUFE', () => {
  assert.ok(USA_CUDE.has('91'), 'nota crédito');
  assert.ok(USA_CUDE.has('92'), 'nota débito');
  assert.ok(USA_CUDE.has('03'), 'factura de contingencia / transmisión');
  assert.ok(!USA_CUDE.has('01'), 'factura de venta');
  assert.ok(!USA_CUDE.has('02'), 'factura de exportación');
});

// ─── §11.8 — Código de seguridad del software ───────────────────────────────
test('[Anexo 1.9 §11.8] SoftwareSecurityCode = SHA-384(IdSoftware + PIN + NroDocumento)', () => {
  const idSoftware = '2f4e5c9b-8a1d-4e2f-9c3b-7d6a5e4f3b2c';
  const pin = '12345';
  const numero = '323200000129';

  assert.equal(
    calcularCodigoSeguridadSoftware({
      softwareId: idSoftware, softwarePin: pin, numeroDocumento: numero,
    }),
    createHash('sha384').update(`${idSoftware}${pin}${numero}`, 'utf8').digest('hex'),
  );
});

// ─── §11.7.1 — URL del catálogo ─────────────────────────────────────────────
test('[Anexo 1.9 §11.7.1] URLs del catálogo por ambiente', () => {
  const cufe = 'a'.repeat(96);
  assert.equal(
    construirUrlQr(cufe, '2'),
    `https://catalogo-vpfe-hab.dian.gov.co/document/searchqr?documentkey=${cufe}`,
  );
  assert.equal(
    construirUrlQr(cufe, '1'),
    `https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=${cufe}`,
  );
});

// ─── §11.7 — Contenido del QR impreso ───────────────────────────────────────
test('[Anexo 1.9 §11.7] el QR impreso lleva el bloque de campos, no sólo la URL', () => {
  const cufe = 'e5bac48e354bc907bccff0ea7d45fbf784f0a8e7243b58337361e1fbd430489d';

  const contenido = construirContenidoQr({
    tipoDocumento: TIPO_DOC.FACTURA_VENTA,
    numeroDocumento: '323200000129',
    fechaEmision: '2019-01-16',
    horaEmision: '10:53:10-05:00',
    nitEmisor: '700085371',
    docAdquiriente: '800199436',
    subtotal: 1500000.00,
    totalIva: 285000.00,
    totalOtrosImpuestos: 0,
    totalAPagar: 1785000.00,
    cufe,
    urlCatalogo: `https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=${cufe}`,
  });

  assert.equal(contenido, [
    'NumFac: 323200000129',
    'FecFac: 2019-01-16',
    'HorFac: 10:53:10-05:00',
    'NitFac: 700085371',
    'DocAdq: 800199436',
    'ValFac: 1500000.00',
    'ValIva: 285000.00',
    'ValOtroIm: 0.00',
    'ValTolFac: 1785000.00',
    `CUFE: ${cufe}`,
    `https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=${cufe}`,
  ].join('\n'));
});

test('[Anexo 1.9 §11.7] las notas usan la etiqueta CUDE y suman los otros impuestos', () => {
  const contenido = construirContenidoQr({
    tipoDocumento: TIPO_DOC.NOTA_CREDITO,
    numeroDocumento: 'NC1',
    fechaEmision: '2026-08-24',
    horaEmision: '10:00:00-05:00',
    nitEmisor: '901.234.567',
    docAdquiriente: '900-123-456',
    subtotal: 1000,
    totalIva: 190,
    totalOtrosImpuestos: 80,
    totalAPagar: 1270,
    cufe: 'c'.repeat(96),
  });

  assert.match(contenido, /^CUDE: c{96}$/m);
  assert.match(contenido, /^ValOtroIm: 80\.00$/m);
  // Los identificadores van sin puntos ni guiones.
  assert.match(contenido, /^NitFac: 901234567$/m);
  assert.match(contenido, /^DocAdq: 900123456$/m);
});

// ─── FAB36 / CAB36 / DAB36 — qué código va en sts:QRCode ────────────────────
test('[Anexo 1.9 FAB36/CAB36/DAB36] sts:QRCode resuelve el código según el tipo', () => {
  const propio = 'a'.repeat(96);
  const referenciado = 'b'.repeat(96);

  // Factura: su propio CUFE.
  assert.equal(
    codigoParaQrXml({ tipoDocumento: '01', cufe: propio, cufeReferencia: referenciado }),
    propio,
  );
  // Nota débito (DAB36): el CUDE del propio documento.
  assert.equal(
    codigoParaQrXml({ tipoDocumento: '92', cufe: propio, cufeReferencia: referenciado }),
    propio,
  );
  // Nota crédito (CAB36): el CUFE del documento referenciado.
  assert.equal(
    codigoParaQrXml({ tipoDocumento: '91', cufe: propio, cufeReferencia: referenciado }),
    referenciado,
  );
  // Sin referencia disponible, cae al código propio.
  assert.equal(
    codigoParaQrXml({ tipoDocumento: '91', cufe: propio, cufeReferencia: null }),
    propio,
  );
  // Escotilla de escape si el validador exigiera el comportamiento simétrico.
  assert.equal(
    codigoParaQrXml({
      tipoDocumento: '91', cufe: propio, cufeReferencia: referenciado, forzarPropio: true,
    }),
    propio,
  );
});

// ─── §10.10 — Política de firma ─────────────────────────────────────────────
test('[Anexo 1.9 §10.10] identificador y descripción de la política de firma', () => {
  assert.equal(
    ALGO.policyId,
    'https://facturaelectronica.dian.gov.co/politicadefirma/v2/politicadefirmav2.pdf',
  );
  assert.equal(
    ALGO.policyDescription,
    'Política de firma para facturas electrónicas de la República de Colombia.',
  );
});

test('[Anexo 1.9 §10.10] el hash de la política corresponde al PDF oficial', (t) => {
  const ruta = '../../docs-dian/politicadefirmav2.pdf';
  if (!existsSync(ruta)) {
    t.skip('No hay copia local del PDF; ejecute scripts/verificar-politica-firma.js');
    return;
  }
  const pdf = readFileSync(ruta);
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-', 'la copia local debe ser un PDF');
  assert.ok(pdf.subarray(-1024).toString('latin1').includes('%%EOF'), 'el PDF no debe estar truncado');
  assert.equal(createHash('sha256').update(pdf).digest('base64'), ALGO.policyHash);
});

// ─── §10.7 — Canonicalización y algoritmos ──────────────────────────────────
test('[Anexo 1.9 §10.7] algoritmos declarados en la firma', () => {
  assert.equal(ALGO.c14n, 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315');
  assert.equal(ALGO.rsaSha256, 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256');
  assert.equal(ALGO.sha256, 'http://www.w3.org/2001/04/xmlenc#sha256');
  assert.equal(ALGO.envelopedSignature, 'http://www.w3.org/2000/09/xmldsig#enveloped-signature');
});
