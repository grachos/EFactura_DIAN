/**
 * ════════════════════════════════════════════════════════════════════════════
 *  Carga del certificado digital PKCS#12 (.p12 / .pfx)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * ⚠️ NOTA TÉCNICA
 * Node.js **no expone** una API `crypto.pkcs12`. `node:crypto` no sabe abrir
 * contenedores PKCS#12: sólo consume claves en PEM/DER, y el único punto donde
 * Node procesa un `.pfx` es `tls.createSecureContext`, que no devuelve la clave.
 *
 * Por eso el contenedor se abre con `node-forge` (PKCS#12 en JS puro) y, una
 * vez extraída la clave en PEM, la firma RSA-SHA256 se hace con `node:crypto`
 * nativo — que es donde importan el rendimiento y la corrección criptográfica.
 *
 * Alternativa sin dependencia, si su política lo exige: convertir el .p12 a PEM
 * una sola vez con OpenSSL y cargar los PEM resultantes.
 */
import { readFile } from 'node:fs/promises';
import { createPrivateKey, createSign, createHash, type KeyObject } from 'node:crypto';
import forge from 'node-forge';
import { config } from '../../config/env.js';
import { SignatureError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';
import type { CertificadoCargado } from '../../types/dian.js';

/** Caché en memoria: abrir el PKCS#12 es costoso y el certificado no cambia. */
let cache: CertificadoCargado | null = null;

/**
 * Serializa un Name de forge (subject/issuer) al formato RFC 2253 que espera
 * `ds:X509IssuerName`, en orden inverso (del RDN más específico al país).
 */
const nombreRfc2253 = (name: forge.pki.Certificate['issuer']): string =>
  name.attributes
    .slice()
    .reverse()
    .map((attr) => {
      const tipo = attr.shortName || attr.name || attr.type;
      const valor = String(attr.value).replace(/([,+"\\<>;])/g, '\\$1');
      return `${tipo}=${valor}`;
    })
    .join(', ');

/** El serial en XMLDSig va en decimal, no en hexadecimal. */
const serialDecimal = (serialNumberHex: string): string =>
  BigInt(`0x${serialNumberHex}`).toString(10);

/** Módulo RSA en hexadecimal, para emparejar clave privada con certificado. */
const modulo = (clave: unknown): string | null => {
  const n = (clave as { n?: { toString(radix: number): string } } | null)?.n;
  return n ? n.toString(16) : null;
};

const aDerBase64 = (cert: forge.pki.Certificate): Buffer =>
  Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes(), 'binary');

export interface OpcionesCertificado {
  path?: string;
  password?: string;
  forzarRecarga?: boolean;
}

/**
 * Abre el PKCS#12 y extrae la pareja (clave privada, certificado) cuya clave
 * corresponde al certificado de firma.
 */
export const cargarCertificado = async (
  opciones: OpcionesCertificado = {},
): Promise<CertificadoCargado> => {
  const {
    path = config.cert.path,
    password = config.cert.password,
    forzarRecarga = false,
  } = opciones;

  if (cache && !forzarRecarga) return cache;

  let buffer: Buffer;
  try {
    buffer = await readFile(path);
  } catch (error) {
    throw new SignatureError(
      `No se pudo leer el certificado digital en "${path}". Verifique CERT_PATH.`,
      error,
    );
  }

  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const der = forge.util.createBuffer(buffer.toString('binary'));
    const asn1 = forge.asn1.fromDer(der);
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, password);
  } catch (error) {
    throw new SignatureError(
      'No se pudo abrir el contenedor PKCS#12. Contraseña incorrecta o archivo corrupto.',
      error,
    );
  }

  // ─── Clave privada ───────────────────────────────────────────────────────
  const bolsasClave = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ];
  const clavePrivada = bolsasClave.find((b) => b.key)?.key;
  if (!clavePrivada) {
    throw new SignatureError('El PKCS#12 no contiene una clave privada utilizable.');
  }

  // ─── Certificados ────────────────────────────────────────────────────────
  const bolsasCert = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
  const certificados = bolsasCert
    .map((b) => b.cert)
    .filter((c): c is forge.pki.Certificate => Boolean(c));

  if (certificados.length === 0) {
    throw new SignatureError('El PKCS#12 no contiene certificados.');
  }

  // El certificado de firma es aquel cuya clave pública corresponde a la privada.
  const moduloClave = modulo(clavePrivada);
  const cert = certificados.find((c) => modulo(c.publicKey) === moduloClave) ?? certificados[0]!;

  const privateKeyPem = forge.pki.privateKeyToPem(clavePrivada);
  const certificatePem = forge.pki.certificateToPem(cert);
  const certDer = aDerBase64(cert);

  const ahora = new Date();
  if (ahora < cert.validity.notBefore || ahora > cert.validity.notAfter) {
    logger.warn('El certificado digital está fuera de su periodo de validez', {
      notBefore: cert.validity.notBefore.toISOString(),
      notAfter: cert.validity.notAfter.toISOString(),
    });
  }

  cache = Object.freeze({
    privateKeyPem,
    privateKey: createPrivateKey(privateKeyPem),
    certificatePem,
    certificateDerBase64: certDer.toString('base64'),
    /** Cadena completa (hoja + intermedios) en Base64 DER. */
    cadenaDer: certificados.map((c) => aDerBase64(c).toString('base64')),
    issuerName: nombreRfc2253(cert.issuer),
    subjectName: nombreRfc2253(cert.subject),
    serialNumber: serialDecimal(cert.serialNumber),
    digestSha256Base64: createHash('sha256').update(certDer).digest('base64'),
    notBefore: cert.validity.notBefore,
    notAfter: cert.validity.notAfter,
  });

  logger.info('Certificado digital cargado', {
    subject: cache.subjectName,
    issuer: cache.issuerName,
    vence: cache.notAfter.toISOString(),
  });

  return cache;
};

/** Firma RSA-SHA256 con `node:crypto` nativo. Devuelve Base64. */
export const firmarRsaSha256 = (datos: Buffer | string, privateKey: KeyObject): string => {
  const sign = createSign('RSA-SHA256');
  sign.update(datos);
  sign.end();
  return sign.sign(privateKey, 'base64');
};

/** Digest SHA-256 en Base64 (el formato de `ds:DigestValue`). */
export const sha256Base64 = (datos: Buffer | string): string =>
  createHash('sha256').update(datos).digest('base64');

/** Limpia la caché (útil en pruebas o tras rotar el certificado). */
export const limpiarCacheCertificado = (): void => { cache = null; };
