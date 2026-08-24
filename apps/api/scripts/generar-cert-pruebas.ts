/**
 * Genera un certificado autofirmado .p12 SÓLO para desarrollo local.
 * NO sirve para firmar ante la DIAN: allí se requiere un certificado emitido
 * por una Entidad de Certificación Digital acreditada por la ONAC.
 *
 *   node scripts/generar-cert-pruebas.js ./certs/certificado.p12 miclave
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import forge from 'node-forge';

const [, , salida = './certs/certificado.p12', password = 'cambieme'] = process.argv;

const keys = forge.pki.rsa.generateKeyPair(2048);
const cert = forge.pki.createCertificate();
cert.publicKey = keys.publicKey;
cert.serialNumber = '01' + forge.util.bytesToHex(forge.random.getBytesSync(8));
cert.validity.notBefore = new Date();
cert.validity.notAfter = new Date(Date.now() + 365 * 24 * 3600 * 1000);

const atributos = [
  { name: 'commonName', value: 'MI EMPRESA SAS' },
  { name: 'organizationName', value: 'MI EMPRESA SAS' },
  { shortName: 'OU', value: 'Facturacion Electronica' },
  { name: 'countryName', value: 'CO' },
];
cert.setSubject(atributos);
cert.setIssuer([{ name: 'commonName', value: 'AC DE PRUEBAS LOCAL' }, ...atributos.slice(1)]);
cert.setExtensions([
  { name: 'basicConstraints', cA: false },
  { name: 'keyUsage', digitalSignature: true, nonRepudiation: true, keyEncipherment: true },
  { name: 'extKeyUsage', clientAuth: true, emailProtection: true },
]);
cert.sign(keys.privateKey, forge.md.sha256.create());

const p12Asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, {
  algorithm: '3des',
  friendlyName: 'firma-pruebas',
});

mkdirSync(dirname(salida), { recursive: true });
writeFileSync(salida, Buffer.from(forge.asn1.toDer(p12Asn1).getBytes(), 'binary'));
console.log(`Certificado de pruebas generado en ${salida} (password: ${password})`);
