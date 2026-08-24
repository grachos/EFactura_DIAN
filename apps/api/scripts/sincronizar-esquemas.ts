/**
 * Descarga los esquemas XSD y Schematron de la Caja de Herramientas de
 * Facturación Electrónica v1.9 de la DIAN a `schemas/`.
 *
 * La DIAN publica la caja de herramientas como un ZIP tras un formulario, lo
 * que impide automatizarla. Este script usa un espejo público en GitHub que
 * republica los mismos archivos. Cada descarga se verifica: debe ser XML y
 * superar un tamaño mínimo, para que un 404 o una página de error no queden
 * guardados como si fueran un esquema.
 *
 *   node scripts/sincronizar-esquemas.js
 *
 * ⚠️ Compare los archivos con la caja de herramientas oficial antes de
 *    producción: el espejo es un tercero, no la DIAN.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'Kreo-one/dian_toolkit';
const PREFIJO = 'Caja-de-herramientas-FE-V1-9/';
const SUBCARPETAS = ['XSD/', 'Schemes/'];
const TAMANO_MINIMO = 300;

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESTINO = path.join(RAIZ, 'schemas');

const listarArbol = async () => {
  const url = `https://api.github.com/repos/${REPO}/git/trees/HEAD?recursive=1`;
  const respuesta = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'FactElecCOL' },
  });
  if (!respuesta.ok) throw new Error(`GitHub API HTTP ${respuesta.status}`);
  const { tree } = await respuesta.json();
  if (!Array.isArray(tree)) throw new Error('Respuesta inesperada de la API de GitHub.');
  return tree;
};

const descargar = async (rutaRepo) => {
  const url = `https://raw.githubusercontent.com/${REPO}/HEAD/${rutaRepo.split('/').map(encodeURIComponent).join('/')}`;
  const respuesta = await fetch(url);
  if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
  const texto = await respuesta.text();

  if (texto.length < TAMANO_MINIMO) throw new Error(`archivo sospechosamente corto (${texto.length} bytes)`);
  const inicio = texto.trimStart().slice(0, 200);
  if (!inicio.startsWith('<?xml') && !inicio.startsWith('<xsd:') && !inicio.startsWith('<schema')) {
    throw new Error('el contenido no parece XML');
  }
  return texto;
};

const arbol = await listarArbol();
const objetivos = arbol.filter((n) =>
  n.type === 'blob'
  && n.path.startsWith(PREFIJO)
  && SUBCARPETAS.some((s) => n.path.startsWith(PREFIJO + s))
  && /\.(xsd|sch)$/i.test(n.path));

console.log(`Esquemas encontrados: ${objetivos.length}\nDestino: ${DESTINO}\n`);

let ok = 0;
const fallos = [];

for (const nodo of objetivos) {
  const relativo = nodo.path.slice(PREFIJO.length);
  const destino = path.join(DESTINO, relativo);
  try {
    const contenido = await descargar(nodo.path);
    await mkdir(path.dirname(destino), { recursive: true });
    await writeFile(destino, contenido, 'utf8');
    console.log(`  ✓ ${relativo} (${contenido.length} bytes)`);
    ok += 1;
  } catch (error) {
    console.log(`  ✗ ${relativo} — ${error.message}`);
    fallos.push({ relativo, error: error.message });
  }
}

console.log(`\nDescargados ${ok}/${objetivos.length}.`);
if (fallos.length) {
  console.log('Fallos:');
  fallos.forEach((f) => console.log(`  ${f.relativo}: ${f.error}`));
  process.exitCode = 1;
} else {
  console.log('Verifique con: npm test');
}
