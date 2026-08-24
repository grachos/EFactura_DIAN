import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularTotales, calcularLinea, agruparImpuestos } from '../src/services/totales.service.js';
import { fmt, redondear } from '../src/utils/money.js';

test('una línea aplica descuento antes de calcular el IVA', () => {
  const l = calcularLinea(
    { descripcion: 'X', cantidad: 2, valorUnitario: 50000, descuento: 10000, porcentajeIva: 19 }, 0,
  );
  assert.equal(l.subtotal, 90000);
  assert.equal(l.valorIva, 17100);
  assert.equal(l.totalLinea, 107100);
});

test('los totales cuadran con LegalMonetaryTotal', () => {
  const t = calcularTotales([
    { descripcion: 'A', cantidad: 1, valorUnitario: 100000, porcentajeIva: 19 },
    { descripcion: 'B', cantidad: 3, valorUnitario: 20000, porcentajeIva: 5 },
  ]);

  assert.equal(t.subtotal, 160000);
  assert.equal(t.totalIva, 19000 + 3000);
  assert.equal(t.totalConImpuestos, 160000 + 22000);
  assert.equal(t.totalAPagar, 182000);
  // Invariante que la DIAN valida aritméticamente.
  assert.equal(t.totalConImpuestos, redondear(t.subtotal + t.totalImpuestos, 2));
});

test('descuentos, cargos y anticipos afectan sólo el total a pagar', () => {
  const t = calcularTotales(
    [{ descripcion: 'A', cantidad: 1, valorUnitario: 100000, porcentajeIva: 19 }],
    { descuentosGlobales: 5000, cargosGlobales: 2000, anticipos: 10000 },
  );
  assert.equal(t.totalConImpuestos, 119000);
  assert.equal(t.totalAPagar, 119000 + 2000 - 5000 - 10000);
});

test('agrupa un TaxSubtotal por tarifa de IVA', () => {
  const t = calcularTotales([
    { descripcion: 'A', cantidad: 1, valorUnitario: 100000, porcentajeIva: 19 },
    { descripcion: 'B', cantidad: 1, valorUnitario: 50000, porcentajeIva: 19 },
    { descripcion: 'C', cantidad: 1, valorUnitario: 30000, porcentajeIva: 5 },
  ]);

  assert.equal(t.impuestos.iva.length, 2);
  const tarifa19 = t.impuestos.iva.find((g) => g.porcentaje === 19);
  assert.equal(tarifa19.base, 150000);
  assert.equal(tarifa19.valor, 28500);
});

test('el impoconsumo se agrupa aparte del IVA', () => {
  const { iva, inc } = agruparImpuestos([
    { porcentajeIva: 19, valorIva: 1900, porcentajeInc: 8, valorInc: 800, subtotal: 10000, exento: false },
  ]);
  assert.equal(iva.length, 1);
  assert.equal(inc.length, 1);
  assert.equal(inc[0].valor, 800);
});

test('los bienes exentos generan TaxSubtotal con tarifa 0.00, no se omiten', () => {
  const t = calcularTotales([
    { descripcion: 'Exento', cantidad: 1, valorUnitario: 10000, porcentajeIva: 0, exento: true },
  ]);
  assert.equal(t.impuestos.iva.length, 1);
  assert.equal(t.impuestos.iva[0].porcentaje, 0);
  assert.equal(t.totalIva, 0);
});

test('rechaza entradas que producirían un rechazo de la DIAN', () => {
  assert.throws(() => calcularTotales([]), /al menos un ítem/i);
  assert.throws(
    () => calcularTotales([{ descripcion: 'A', cantidad: 0, valorUnitario: 100 }]),
    /cantidad/i,
  );
  assert.throws(
    () => calcularTotales([{ descripcion: 'A', cantidad: 1, valorUnitario: 100, descuento: 500 }]),
    /descuento/i,
  );
});

test('el formateo monetario usa punto decimal y siempre dos decimales', () => {
  assert.equal(fmt(1234.5), '1234.50');
  assert.equal(fmt(0), '0.00');
  assert.equal(fmt(19999.995), '20000.00');
});
