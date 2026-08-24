import test from 'node:test';
import assert from 'node:assert/strict';
import {
  construirCadenaCufe, calcularCodigoUnico, calcularCodigoSeguridadSoftware,
  verificarCodigoUnico, sha384Hex, normalizarNit,
} from '../src/services/cufe.service.js';

const base = {
  numeroDocumento: 'SETP990000001',
  fechaEmision: '2026-08-24',
  horaEmision: '10:30:00-05:00',
  subtotal: 245000,
  totalIva: 46550,
  totalInc: 0,
  totalIca: 0,
  totalAPagar: 291550,
  nitEmisor: '901234567',
  docAdquiriente: '900123456',
  claveTecnica: 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c',
  ambiente: '2',
};

test('la cadena del CUFE concatena en el orden del Anexo Técnico sin separadores', () => {
  const cadena = construirCadenaCufe({ ...base, claveTecnicaOPin: base.claveTecnica });

  assert.equal(
    cadena,
    'SETP990000001' + '2026-08-24' + '10:30:00-05:00' + '245000.00' +
    '01' + '46550.00' + '04' + '0.00' + '03' + '0.00' +
    '291550.00' + '901234567' + '900123456' +
    'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c' + '2',
  );
  assert.ok(!/\s/.test(cadena), 'la cadena no debe contener espacios');
});

test('los tres pares de impuestos siempre aparecen, con 0.00 cuando no aplican', () => {
  const cadena = construirCadenaCufe({ ...base, claveTecnicaOPin: 'X' });
  assert.match(cadena, /0146550\.00040\.00030\.00/);
});

test('el CUFE es un SHA-384 hexadecimal de 96 caracteres', () => {
  const { codigo, tipo } = calcularCodigoUnico({ ...base, tipoDocumento: '01' });
  assert.equal(tipo, 'CUFE');
  assert.equal(codigo.length, 96);
  assert.match(codigo, /^[0-9a-f]{96}$/);
});

test('el CUFE es determinista y coincide con el SHA-384 de su cadena', () => {
  const { codigo, cadena } = calcularCodigoUnico({ ...base, tipoDocumento: '01' });
  assert.equal(codigo, sha384Hex(cadena));
  assert.equal(codigo, calcularCodigoUnico({ ...base, tipoDocumento: '01' }).codigo);
});

test('cambiar un centavo cambia el CUFE por completo', () => {
  const a = calcularCodigoUnico({ ...base, tipoDocumento: '01' }).codigo;
  const b = calcularCodigoUnico({ ...base, tipoDocumento: '01', totalAPagar: 291550.01 }).codigo;
  assert.notEqual(a, b);
});

test('las notas de ajuste usan CUDE con el Software PIN en lugar de la clave técnica', () => {
  const { codigo, tipo, cadena } = calcularCodigoUnico({
    ...base, tipoDocumento: '91', softwarePin: '12345',
  });
  assert.equal(tipo, 'CUDE');
  assert.ok(cadena.includes('123452'), 'la cadena debe terminar en PIN + ambiente');
  assert.ok(!cadena.includes(base.claveTecnica));
  assert.equal(codigo.length, 96);
});

test('falta la clave técnica -> error explícito, nunca un hash silencioso', () => {
  assert.throws(
    () => calcularCodigoUnico({ ...base, tipoDocumento: '01', claveTecnica: undefined }),
    /clave técnica/i,
  );
});

test('el código de seguridad del software es SHA-384(ID + PIN + NumFac)', () => {
  const codigo = calcularCodigoSeguridadSoftware({
    softwareId: 'abc-123', softwarePin: '12345', numeroDocumento: 'SETP990000001',
  });
  assert.equal(codigo, sha384Hex('abc-12312345SETP990000001'));
});

test('verificarCodigoUnico detecta un CUFE alterado', () => {
  const { codigo } = calcularCodigoUnico({ ...base, tipoDocumento: '01' });
  assert.equal(verificarCodigoUnico(codigo, { ...base, tipoDocumento: '01' }).valido, true);
  assert.equal(
    verificarCodigoUnico('0'.repeat(96), { ...base, tipoDocumento: '01' }).valido, false,
  );
});

test('normalizarNit elimina puntos, guiones y espacios', () => {
  assert.equal(normalizarNit('901.234.567-8'), '9012345678');
  assert.equal(normalizarNit(' 900 123 456 '), '900123456');
});
