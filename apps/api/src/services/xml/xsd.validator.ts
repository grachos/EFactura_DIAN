/**
 * ════════════════════════════════════════════════════════════════════════════
 *  Validación XSD contra los esquemas oficiales UBL 2.1 / DIAN
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La DIAN valida el esquema ANTES que cualquier regla de negocio: un fallo de
 * XSD produce el rechazo "Regla: ZB01 Fallo en el Schema XML del documento" y
 * consume un consecutivo. Validar localmente cuesta unos milisegundos.
 *
 * Los esquemas viven en `schemas/XSD/` y provienen de la Caja de Herramientas
 * de Facturación Electrónica v1.9 de la DIAN (ver `scripts/sincronizar-esquemas.js`).
 *
 * Implementación: `xmllint-wasm` (libxml2 compilado a WebAssembly). Se eligió
 * frente a `libxmljs2` porque no requiere toolchain nativo — relevante en
 * Windows y en imágenes Docker slim — y frente a `xsd-schema-validator` porque
 * no depende de una JVM instalada.
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateXML } from 'xmllint-wasm';
import { XmlBuildError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ_ESQUEMAS = path.resolve(AQUI, '../../../schemas/XSD');

/** Esquema principal por elemento raíz del documento. */
const ESQUEMA_POR_RAIZ: Readonly<Record<string, string>> = Object.freeze({
  Invoice: 'UBL-Invoice-2.1.xsd',
  CreditNote: 'UBL-CreditNote-2.1.xsd',
  DebitNote: 'UBL-DebitNote-2.1.xsd',
  AttachedDocument: 'UBL-AttachedDocument-2.1.xsd',
  ApplicationResponse: 'UBL-ApplicationResponse-2.1.xsd',
});

/**
 * Los esquemas se cargan una sola vez: son ~3,5 MB de XSD y libxml2 tiene que
 * reconstruir el modelo en cada llamada si no se cachean.
 */
interface ArchivoEsquema { fileName: string; contents: string }

let preloadPromesa: Promise<ArchivoEsquema[]> | null = null;

/**
 * Carga `common/` y `maindoc/` en el sistema de archivos virtual de
 * xmllint-wasm, preservando los nombres relativos que usan los
 * `xsd:import schemaLocation="../common/..."`.
 */
const cargarPreload = async () => {
  const leerCarpeta = async (subcarpeta: string): Promise<ArchivoEsquema[]> => {
    const dir = path.join(RAIZ_ESQUEMAS, subcarpeta);
    const entradas = await readdir(dir);
    return Promise.all(
      entradas
        .filter((n) => n.endsWith('.xsd'))
        .map(async (n) => ({
          fileName: `${subcarpeta}/${n}`,
          contents: await readFile(path.join(dir, n), 'utf8'),
        })),
    );
  };

  try {
    const [common, maindoc] = await Promise.all([
      leerCarpeta('common'),
      leerCarpeta('maindoc'),
    ]);
    logger.debug('Esquemas XSD cargados', { archivos: common.length + maindoc.length });
    return [...common, ...maindoc];
  } catch (error) {
    throw new XmlBuildError(
      `No se pudieron leer los esquemas XSD en ${RAIZ_ESQUEMAS}. ` +
      'Ejecute `node scripts/sincronizar-esquemas.js` para descargarlos.',
      error,
    );
  }
};

const obtenerPreload = () => {
  preloadPromesa ??= cargarPreload().catch((error) => {
    preloadPromesa = null;
    throw error;
  });
  return preloadPromesa;
};

/** Extrae el nombre del elemento raíz sin parsear todo el documento. */
export const detectarRaiz = (xml: string): string | null => {
  const coincidencia = xml.match(/<(?:[\w.-]+:)?([A-Za-z][\w.-]*)[\s>]/);
  // Se salta la declaración XML y los comentarios iniciales.
  const sinPrologo = xml.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const raiz = sinPrologo.match(/<(?:[\w.-]+:)?([A-Za-z][\w.-]*)[\s>]/);
  return (raiz ?? coincidencia)?.[1] ?? null;
};

/**
 * Valida un XML contra su esquema UBL 2.1 correspondiente.
 *
 * @param {string} xml
 * @param {{ raiz?: string }} [opciones]  Fuerza el esquema en vez de detectarlo
 * @returns {Promise<{ valido: boolean, errores: Array<{linea:number|null, mensaje:string}>, esquema: string }>}
 */
export interface ResultadoXsd {
  valido: boolean;
  errores: Array<{ linea: number | null; mensaje: string }>;
  esquema: string;
}

export const validarXsd = async (
  xml: string, opciones: { raiz?: string } = {},
): Promise<ResultadoXsd> => {
  const raiz = opciones.raiz ?? detectarRaiz(xml);
  const esquema = raiz ? ESQUEMA_POR_RAIZ[raiz] : undefined;

  if (!esquema) {
    throw new XmlBuildError(
      `No hay esquema XSD asociado al elemento raíz "${raiz}". ` +
      `Esperado uno de: ${Object.keys(ESQUEMA_POR_RAIZ).join(', ')}.`,
    );
  }

  const preload = await obtenerPreload();
  const xsd = preload.find((f) => f.fileName === `maindoc/${esquema}`);
  if (!xsd) throw new XmlBuildError(`Falta el esquema ${esquema} en ${RAIZ_ESQUEMAS}/maindoc.`);

  const resultado = await validateXML({
    xml: [{ fileName: `${raiz}.xml`, contents: xml }],
    schema: [xsd.contents],
    preload,
  });

  const errores = ((resultado as unknown as { errors?: Array<{ loc?: { lineNumber?: number }; message?: string }> }).errors ?? [])
    .map((e) => ({
      linea: e.loc?.lineNumber ?? null,
      mensaje: (e.message ?? String(e)).trim(),
    }));

  return { valido: Boolean(resultado.valid), errores, esquema };
};

/**
 * Variante que lanza en vez de devolver el veredicto. Pensada como puerta de
 * calidad en el pipeline de emisión, justo antes de firmar.
 *
 * @param {string} xml
 * @param {{ raiz?: string, contexto?: string }} [opciones]
 */
export const asegurarXsdValido = async (
  xml: string, opciones: { raiz?: string; contexto?: string } = {},
): Promise<boolean> => {
  const { valido, errores, esquema } = await validarXsd(xml, opciones);
  if (valido) return true;

  const detalle = errores.slice(0, 10).map((e) =>
    e.linea ? `línea ${e.linea}: ${e.mensaje}` : e.mensaje);

  throw new XmlBuildError(
    `El XML${opciones.contexto ? ` de ${opciones.contexto}` : ''} no cumple el esquema ` +
    `${esquema} (${errores.length} error${errores.length === 1 ? '' : 'es'}):\n  ` +
    detalle.join('\n  '),
  );
};

/** Libera la caché de esquemas (útil tras sincronizarlos en caliente). */
export const limpiarCacheEsquemas = (): void => { preloadPromesa = null; };
