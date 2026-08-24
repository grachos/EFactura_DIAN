/**
 * Descarga la política de firma vigente de la DIAN y calcula su digest.
 *
 * El valor resultante es el que debe ir en `ALGO.policyHash`
 * (xades:SigPolicyHash/ds:DigestValue). El Anexo Técnico no lo publica como
 * literal: hay que calcularlo sobre el PDF real, y cambia si la DIAN publica
 * una versión nueva de la política.
 *
 *   node scripts/verificar-politica-firma.js
 *   node scripts/verificar-politica-firma.js ./docs-dian/politicadefirmav2.pdf
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ALGO } from '../src/config/constants.js';

const [, , rutaLocal] = process.argv;

const obtenerPdf = async () => {
  if (rutaLocal) {
    console.log(`Leyendo copia local: ${rutaLocal}`);
    return readFile(rutaLocal);
  }
  console.log(`Descargando: ${ALGO.policyId}`);
  const respuesta = await fetch(ALGO.policyId, { redirect: 'follow' });
  if (!respuesta.ok) {
    throw new Error(`HTTP ${respuesta.status} al descargar la política de firma.`);
  }
  return Buffer.from(await respuesta.arrayBuffer());
};

const pdf = await obtenerPdf();

// Comprobación de integridad: un HTML de error o una descarga truncada
// producirían un hash plausible pero incorrecto.
const cabecera = pdf.subarray(0, 5).toString('latin1');
const cola = pdf.subarray(-1024).toString('latin1');
if (cabecera !== '%PDF-') {
  throw new Error(`El archivo descargado no es un PDF (empieza por "${cabecera}").`);
}
if (!cola.includes('%%EOF')) {
  throw new Error('El PDF está truncado: no se encontró el marcador %%EOF final.');
}

const sha256 = createHash('sha256').update(pdf).digest('base64');
const sha512 = createHash('sha512').update(pdf).digest('base64');

console.log(`\nTamaño            : ${pdf.length} bytes`);
console.log(`SHA-256 (Base64)  : ${sha256}`);
console.log(`SHA-512 (Base64)  : ${sha512}`);
console.log(`\nValor en constants: ${ALGO.policyHash}`);

if (sha256 === ALGO.policyHash) {
  console.log('\n✓ ALGO.policyHash está actualizado.');
} else {
  console.log('\n✗ DESAJUSTE: actualice ALGO.policyHash en src/config/constants.js con:');
  console.log(`  policyHash: '${sha256}',`);
  process.exitCode = 1;
}
