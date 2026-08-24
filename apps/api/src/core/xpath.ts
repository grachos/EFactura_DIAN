/**
 * Envoltorio tipado sobre `xpath`.
 *
 * `xpath.select` declara un retorno unión (`string | number | boolean | Node |
 * Node[]`) porque una expresión XPath puede evaluar a cualquiera de esos
 * tipos. En este proyecto siempre sabemos cuál esperamos, así que la
 * conversión se concentra aquí en lugar de repartir aserciones por todos los
 * módulos de firma y de parseo.
 */
import xpath from 'xpath';
import type { Document, Element, Node } from '@xmldom/xmldom';

type ContextoXpath = Document | Element | Node;

/** Todos los elementos que casan con la expresión. */
export const nodos = (expresion: string, contexto: ContextoXpath): Element[] =>
  (xpath.select(expresion, contexto as never) ?? []) as unknown as Element[];

/** El primer elemento que casa, o null. */
export const nodo = (expresion: string, contexto: ContextoXpath): Element | null =>
  nodos(expresion, contexto)[0] ?? null;

/** Valor textual de la expresión (equivale a `string(...)` de XPath). */
export const texto = (expresion: string, contexto: ContextoXpath): string =>
  String(xpath.select(`string(${expresion})`, contexto as never) ?? '');

/** Texto de cada elemento que casa, descartando vacíos. */
export const textos = (expresion: string, contexto: ContextoXpath): string[] =>
  nodos(expresion, contexto)
    .map((n) => n.textContent?.trim() ?? '')
    .filter((v) => v.length > 0);

export type { Document, Element, Node };
