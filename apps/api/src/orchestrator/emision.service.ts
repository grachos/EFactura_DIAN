/**
 * ════════════════════════════════════════════════════════════════════════════
 *  Orquestador del ciclo de vida del documento electrónico
 * ════════════════════════════════════════════════════════════════════════════
 *
 *   1. Reservar consecutivo (transaccional)      -> db/queries/facturas
 *   2. Calcular totales                          -> services/totales
 *   3. Calcular CUFE/CUDE y código de seguridad  -> services/cufe
 *   4. Persistir cabecera + ítems                -> db/queries/facturas
 *   5. Construir XML UBL 2.1                     -> services/xml/*
 *   6. Firmar XAdES-EPES + validar XSD           -> services/signature, services/xml
 *   7. Comprimir y enviar (SendBillSync)         -> services/dian/*
 *   8. Registrar veredicto                       -> db/queries/facturas
 *   9. AttachedDocument + PDF + correo           -> services/output/*
 *
 * Los pasos 1-4 son transaccionales. Los pasos 5-9 tienen efectos externos y se
 * ejecutan fuera de la transacción para no mantener bloqueos de fila durante la
 * latencia de red de la DIAN.
 */
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';
import { ESTADO, TIPO_DOC, USA_CUDE } from '../config/constants.js';
import { logger } from '../core/logger.js';
import {
  ValidationError, NotFoundError, DianTransportError, DeliveryError, mensajeDeError,
} from '../core/errors.js';
import { ahoraDian, sumarDias } from '../utils/datetime.js';

import * as facturas from '../db/queries/facturas.queries.js';
import * as clientes from '../db/queries/clientes.queries.js';
import { transaccion } from '../db/pool.js';
import { calcularTotales } from '../services/totales.service.js';
import {
  calcularCodigoUnico, calcularCodigoSeguridadSoftware, normalizarNit,
} from '../services/cufe.service.js';
import { construirFacturaXml } from '../services/xml/invoice.builder.js';
import { construirNotaXml } from '../services/xml/nota.builder.js';
import { construirAttachedDocument } from '../services/xml/attachedDocument.builder.js';
import { asegurarXsdValido } from '../services/xml/xsd.validator.js';
import { firmarXmlXades, verificarFirmaXades } from '../services/signature/xades.signer.js';
import { nombreArchivoXml, comprimirXmlBase64 } from '../services/dian/zip.service.js';
import type { ArchivoZip } from '../services/dian/zip.service.js';
import { enviarFacturaSincrona, enviarSetPruebas } from '../services/dian/dian.client.js';
import { resumirRespuesta } from '../services/dian/response.parser.js';
import { construirUrlQr, construirQrDataXml } from '../services/output/qr.service.js';
import { generarRepresentacionGrafica } from '../services/output/pdf.service.js';
import { enviarNotificacionAdquiriente } from '../services/output/mail.service.js';
import type {
  EntradaDocumento, EmisorCompleto, FacturaRow, Parte, ResolucionRow,
  RespuestaDian, ResultadoEmision, TipoDocumento, Totales, TipoCodigoUnico,
} from '../types/dian.js';

/** Identidad del operador que emite, para trazabilidad. */
export interface Actor {
  id: number;
  email: string;
}

export interface OpcionesEmision {
  notificar?: boolean;
  actor?: Actor | null;
  /**
   * Envía el documento con `SendTestSetAsync` en lugar de `SendBillSync`.
   * Es el método que exige el Anexo Técnico §7.9 para el set de pruebas de
   * habilitación: la DIAN sólo devuelve un TrackId (proceso asíncrono); el
   * veredicto real se obtiene después con `GetStatus`/`GetStatusZip`
   * (ruta POST /api/facturas/:id/consultar-dian, ya existente).
   */
  modoPrueba?: boolean;
}

/** Datos del emisor tomados de la configuración, en el shape que consume el XML. */
export const emisorDesdeConfig = (): EmisorCompleto => ({
  tipoIdentificacion: '31',
  numeroDocumento: normalizarNit(config.emisor.nit),
  digitoVerificacion: config.emisor.dv,
  razonSocial: config.emisor.razonSocial,
  nombreComercial: config.emisor.nombreComercial,
  tipoPersona: config.emisor.tipoPersona,
  regimenFiscal: config.emisor.regimenFiscal,
  responsabilidades: config.emisor.responsabilidades,
  matricula: config.emisor.matricula,
  direccion: config.emisor.direccion,
  municipio: config.emisor.municipio,
  municipioNombre: null,
  departamento: config.emisor.departamento,
  departamentoNombre: null,
  pais: config.emisor.pais,
  email: config.emisor.email,
  telefono: config.emisor.telefono,
  nit: normalizarNit(config.emisor.nit),
  dv: config.emisor.dv,
});

/** Escribe un artefacto en `storage/` sin interrumpir el flujo si falla. */
const persistirArtefacto = async (
  subcarpeta: string, nombre: string, contenido: string | Buffer,
): Promise<string | null> => {
  try {
    const carpeta = path.join(config.storage, subcarpeta);
    await mkdir(carpeta, { recursive: true });
    const destino = path.join(carpeta, nombre);
    await writeFile(destino, contenido);
    return destino;
  } catch (error) {
    logger.warn('No se pudo persistir el artefacto en disco', {
      subcarpeta, nombre, error: mensajeDeError(error),
    });
    return null;
  }
};

interface ContextoEmision {
  facturaId: number;
  numeroDocumento: string;
  consecutivo: number;
  resolucion: ResolucionRow;
  totales: Totales;
  cufe: string;
  tipoCodigoUnico: TipoCodigoUnico;
  codigoSeguridadSw: string;
  fechaEmision: string;
  horaEmision: string;
  fechaVencimiento: string | null;
  nombreXml: string;
  tipoDocumento: TipoDocumento;
}

/**
 * Pasos 1-4: reserva el número, calcula el código único y persiste el
 * documento en una sola transacción.
 */
const registrarDocumento = async (
  entrada: EntradaDocumento, actor?: Actor | null,
): Promise<ContextoEmision> => {
  const tipoDocumento = entrada.tipoDocumento ?? (TIPO_DOC.FACTURA_VENTA as TipoDocumento);
  const totales = calcularTotales(entrada.items, {
    descuentosGlobales: entrada.descuentosGlobales,
    cargosGlobales: entrada.cargosGlobales,
    anticipos: entrada.anticipos,
    totalIca: entrada.totalIca,
  });

  const { fecha, hora } = ahoraDian();
  const fechaEmision = entrada.fechaEmision ?? fecha;
  const horaEmision = entrada.horaEmision ?? hora;

  // Completa las coordenadas del adquiriente desde el catálogo DANE para que
  // el mapa de cobertura funcione sin pedirlas en el formulario.
  const geo = await clientes.coordenadasDeMunicipio(entrada.adquiriente.municipio);

  return transaccion(async (conn) => {
    const { resolucion, consecutivo } = await facturas.reservarConsecutivo(conn, {
      tipoDocumento,
      prefijo: entrada.prefijo ?? null,
    });

    const numeroDocumento = `${resolucion.prefijo}${consecutivo}`;
    const docAdquiriente = normalizarNit(entrada.adquiriente.numeroDocumento);

    const { codigo, tipo, cadena } = calcularCodigoUnico({
      tipoDocumento,
      numeroDocumento,
      fechaEmision,
      horaEmision,
      subtotal: totales.subtotal,
      totalIva: totales.totalIva,
      totalInc: totales.totalImpoconsumo,
      totalIca: totales.totalIca,
      totalAPagar: totales.totalAPagar,
      nitEmisor: config.emisor.nit,
      docAdquiriente,
      claveTecnica: resolucion.clave_tecnica,
      softwarePin: config.dian.softwarePin,
      ambiente: config.dian.ambiente,
    });

    const codigoSeguridadSw = calcularCodigoSeguridadSoftware({
      softwareId: config.dian.softwareId,
      softwarePin: config.dian.softwarePin,
      numeroDocumento,
    });

    const adquirienteId = await clientes.upsertAdquirienteEn(conn, {
      ...entrada.adquiriente,
      latitud: geo.latitud,
      longitud: geo.longitud,
    });

    const fechaVencimiento = entrada.fechaVencimiento
      ?? (entrada.pago?.formaPago === '2'
        ? sumarDias(fechaEmision, entrada.pago.diasPlazo ?? 30)
        : null);

    const nombreXml = nombreArchivoXml({
      tipoDocumento, nitEmisor: config.emisor.nit, consecutivo,
    });

    const facturaId = await facturas.crearDocumento(conn, {
      tipoDocumento,
      prefijo: resolucion.prefijo,
      consecutivo,
      numeroDocumento,
      resolucionId: resolucion.id,
      cufe: codigo,
      tipoCodigoUnico: tipo,
      cadenaCufe: cadena,
      codigoSeguridadSw,
      // sts:QRCode — en nota crédito el anexo (CAB36) apunta al documento
      // referenciado, no al CUDE propio. Ver qr.service.codigoParaQrXml.
      qrData: construirQrDataXml({
        tipoDocumento,
        cufe: codigo,
        cufeReferencia: entrada.referencia?.cufe ?? null,
      }),
      emisorNit: normalizarNit(config.emisor.nit),
      adquirienteId,
      adquirienteDoc: docAdquiriente,
      adquirienteNombre: entrada.adquiriente.razonSocial,
      adquirienteEmail: entrada.adquiriente.email ?? null,
      fechaEmision,
      horaEmision,
      fechaVencimiento,
      moneda: entrada.moneda ?? 'COP',
      subtotal: totales.subtotal,
      totalDescuentos: totales.totalDescuentos,
      totalCargos: totales.totalCargos,
      totalBaseImponible: totales.totalBaseImponible,
      totalIva: totales.totalIva,
      totalImpoconsumo: totales.totalImpoconsumo,
      totalIca: totales.totalIca,
      totalImpuestos: totales.totalImpuestos,
      totalConImpuestos: totales.totalConImpuestos,
      totalAnticipos: totales.totalAnticipos,
      totalAPagar: totales.totalAPagar,
      nombreArchivoXml: nombreXml,
      documentoReferenciaId: entrada.referencia?.id ?? null,
      cufeReferencia: entrada.referencia?.cufe ?? null,
      codigoCorreccion: entrada.codigoCorreccion ?? null,
      razonNota: entrada.razonNota ?? null,
      creadoPorId: actor?.id ?? null,
      creadoPorEmail: actor?.email ?? null,
    });

    await facturas.crearItems(conn, facturaId, totales.lineas);

    return {
      facturaId, numeroDocumento, consecutivo, resolucion, totales,
      cufe: codigo, tipoCodigoUnico: tipo, codigoSeguridadSw,
      fechaEmision, horaEmision, fechaVencimiento, nombreXml, tipoDocumento,
    };
  });
};

/** Pasos 5-6: construye el XML, lo firma y lo somete a las puertas de calidad. */
const generarXmlFirmado = async (
  ctx: ContextoEmision, entrada: EntradaDocumento,
): Promise<string> => {
  const emisor = emisorDesdeConfig();
  const comun = {
    numeroDocumento: ctx.numeroDocumento,
    fechaEmision: ctx.fechaEmision,
    horaEmision: ctx.horaEmision,
    moneda: entrada.moneda ?? 'COP',
    ambiente: config.dian.ambiente,
    emisor,
    adquiriente: entrada.adquiriente,
    totales: ctx.totales,
    software: { id: config.dian.softwareId, securityCode: ctx.codigoSeguridadSw },
    qrData: construirQrDataXml({
      tipoDocumento: ctx.tipoDocumento,
      cufe: ctx.cufe,
      cufeReferencia: entrada.referencia?.cufe ?? null,
    }),
  };

  const xml = USA_CUDE.has(ctx.tipoDocumento)
    ? construirNotaXml({
        ...comun,
        tipoDocumento: ctx.tipoDocumento,
        cude: ctx.cufe,
        referencia: entrada.referencia ?? null,
        codigoCorreccion: entrada.codigoCorreccion ?? '',
        razonNota: entrada.razonNota ?? '',
      })
    : construirFacturaXml({
        ...comun,
        cufe: ctx.cufe,
        fechaVencimiento: ctx.fechaVencimiento,
        resolucion: {
          numero: ctx.resolucion.numero_resolucion,
          prefijo: ctx.resolucion.prefijo,
          desde: ctx.resolucion.rango_desde,
          hasta: ctx.resolucion.rango_hasta,
          fechaDesde: ctx.resolucion.fecha_desde,
          fechaHasta: ctx.resolucion.fecha_hasta,
        },
        pago: entrada.pago,
        notas: entrada.notas,
        tipoOperacion: entrada.tipoOperacion,
      });

  const { xmlFirmado } = await firmarXmlXades(xml);

  // ─── Puertas de calidad antes de gastar un viaje de red ───────────────────
  // 1. Firma: una firma rota es rechazo garantizado de la DIAN.
  const verificacion = verificarFirmaXades(xmlFirmado);
  if (!verificacion.valida) {
    throw new ValidationError(
      'La verificación local de la firma XAdES falló; no se envía a la DIAN.',
      verificacion.detalles,
    );
  }

  // 2. Esquema: la DIAN valida el XSD antes que cualquier regla de negocio
  //    (rechazo ZB01). Se valida el XML FIRMADO porque ext:ExtensionContent
  //    exige contenido: el documento sin firmar nunca cumple el esquema.
  await asegurarXsdValido(xmlFirmado, { contexto: ctx.numeroDocumento });

  await facturas.guardarXmlGenerado(ctx.facturaId, xmlFirmado);
  await persistirArtefacto('xml', ctx.nombreXml, xmlFirmado);

  return xmlFirmado;
};

/** Pasos 7-8: comprime, envía a validación previa y registra el veredicto. */
const enviarADian = async (
  ctx: Pick<ContextoEmision, 'facturaId' | 'numeroDocumento' | 'cufe' | 'nombreXml'>,
  xmlFirmado: string,
  modoPrueba = false,
): Promise<RespuestaDian> => {
  const { zipBase64, nombreZip, zipBuffer } = comprimirXmlBase64(xmlFirmado, ctx.nombreXml);
  await persistirArtefacto('zip', nombreZip, zipBuffer);
  await facturas.marcarEnviado(ctx.facturaId);

  try {
    if (modoPrueba) {
      // SendTestSetAsync sólo confirma la recepción del ZIP y devuelve un
      // TrackId (Anexo Técnico §7.9.1): no hay veredicto todavía. El
      // documento queda en ENVIADO hasta que se consulte GetStatus.
      const ack = await enviarSetPruebas({ nombreZip, zipBase64, facturaId: ctx.facturaId });

      await facturas.registrarRespuestaDian(ctx.facturaId, {
        estado: ESTADO.ENVIADO as RespuestaDian['estado'],
        codigo: ack.codigo,
        mensaje: ack.trackId
          ? `Recibido por la DIAN para el set de pruebas. TrackId: ${ack.trackId}. ` +
            'Consulte el estado en unos minutos con "Consultar DIAN".'
          : (resumirRespuesta(ack) || 'Enviado al set de pruebas de habilitación.'),
        esValida: false,
        applicationResponse: null,
        trackId: ack.trackId ?? ctx.cufe,
      });

      return { ...ack, aprobado: false, estado: ESTADO.ENVIADO as RespuestaDian['estado'] };
    }

    const respuesta = await enviarFacturaSincrona({
      nombreZip, zipBase64, facturaId: ctx.facturaId,
    });

    await facturas.registrarRespuestaDian(ctx.facturaId, {
      estado: respuesta.estado,
      codigo: respuesta.codigo,
      mensaje: resumirRespuesta(respuesta),
      esValida: respuesta.aprobado,
      applicationResponse: respuesta.applicationResponse,
      trackId: respuesta.trackId ?? ctx.cufe,
    });

    if (respuesta.applicationResponse) {
      await persistirArtefacto('xml', `AR_${ctx.nombreXml}`, respuesta.applicationResponse);
    }

    return respuesta;
  } catch (error) {
    if (error instanceof DianTransportError && error.recuperable) {
      // La DIAN no respondió: el documento pasa a contingencia y se reintenta
      // con `reintentarPendientes`. El consecutivo NO se descarta.
      await facturas.marcarContingencia(ctx.facturaId, error.message);
      logger.warn('Documento en contingencia por indisponibilidad de la DIAN', {
        numeroDocumento: ctx.numeroDocumento, motivo: error.message,
      });
      return {
        esValida: false, aprobado: false, estado: ESTADO.CONTINGENCIA as RespuestaDian['estado'],
        codigo: null, descripcion: null, mensaje: error.message, errores: [],
        cufe: ctx.cufe, nombreArchivo: null, applicationResponseBase64: null,
        applicationResponse: null, trackId: null, contingencia: true,
      };
    }

    // Fallo NO recuperable (SOAP Fault, token rechazado, XML mal formado).
    // El documento ya existe y consumió un consecutivo: no se lanza, se
    // devuelve en estado ERROR para que el operador pueda abrirlo, leer el
    // motivo y decidir. Lanzar aquí dejaría un documento huérfano en la base
    // sin que la interfaz supiera su identificador.
    const mensaje = mensajeDeError(error);
    await facturas.registrarRespuestaDian(ctx.facturaId, {
      estado: ESTADO.ERROR as RespuestaDian['estado'],
      codigo: error instanceof DianTransportError ? String(error.httpStatus ?? '') || null : null,
      mensaje,
      esValida: false,
      applicationResponse: null,
    });
    logger.error(`La DIAN rechazó ${ctx.numeroDocumento} de forma no recuperable`, error);

    return {
      esValida: false, aprobado: false, estado: ESTADO.ERROR as RespuestaDian['estado'],
      codigo: null, descripcion: null, mensaje, errores: [mensaje],
      cufe: ctx.cufe, nombreArchivo: null, applicationResponseBase64: null,
      applicationResponse: null, trackId: null,
    };
  }
};

const adquirienteDesdeFila = (documento: FacturaRow): Parte => ({
  tipoIdentificacion: '31',
  numeroDocumento: documento.adquiriente_doc,
  razonSocial: documento.adquiriente_nombre,
  tipoPersona: '1',
  regimenFiscal: '48',
  responsabilidades: 'O-13',
  email: documento.adquiriente_email,
});

export interface ResultadoNotificacion {
  messageId?: string;
  aceptados?: string[];
  adjuntoPdf?: boolean;
  motor?: 'pdf' | 'html';
  error?: string;
}

/** Paso 9: AttachedDocument + representación gráfica + correo al adquiriente. */
export const entregarAlAdquiriente = async (
  facturaId: number,
  opciones: { entrada?: EntradaDocumento | null } = {},
): Promise<ResultadoNotificacion> => {
  const documento = await facturas.obtenerPorId(facturaId);
  if (!documento) throw new NotFoundError(`No existe el documento ${facturaId}.`);
  if (documento.estado_dian !== ESTADO.APROBADO) {
    throw new ValidationError(
      `El documento ${documento.numero_documento} está en estado ${documento.estado_dian}; ` +
      'sólo se notifica al adquiriente tras la aprobación de la DIAN.',
    );
  }

  const items = await facturas.obtenerItems(facturaId);
  const emisor = emisorDesdeConfig();
  const adquiriente = opciones.entrada?.adquiriente ?? adquirienteDesdeFila(documento);
  const resolucion = documento.resolucion_id
    ? await facturas.obtenerResolucion(documento.resolucion_id)
    : null;

  // ─── Representación gráfica (PDF, o HTML imprimible si no hay Chrome) ─────
  const { pdf, html, motor } = await generarRepresentacionGrafica({
    documento, items, emisor, adquiriente, resolucion,
  });
  if (pdf) {
    await persistirArtefacto('pdf', `${documento.numero_documento}.pdf`, pdf);
  } else {
    await persistirArtefacto('pdf', `${documento.numero_documento}.html`, html);
  }

  // ─── XML legal para el ZIP ───────────────────────────────────────────────
  const xmlLegales: ArchivoZip[] = [];
  const nombreBase = documento.nombre_archivo_xml ?? `${documento.numero_documento}.xml`;

  try {
    const attached = construirAttachedDocument({
      documento,
      xmlFactura: documento.xml_generado,
      applicationResponse: documento.xml_respuesta_dian,
      emisor,
      adquiriente,
      ambiente: config.dian.ambiente,
    });
    xmlLegales.push({ nombre: `ad${nombreBase}`, contenido: attached });
    await persistirArtefacto('xml', `ad${nombreBase}`, attached);
  } catch (error) {
    logger.warn('No se pudo construir el AttachedDocument; se adjuntan los XML sueltos', {
      numeroDocumento: documento.numero_documento, error: mensajeDeError(error),
    });
  }

  if (documento.xml_generado) {
    xmlLegales.push({ nombre: nombreBase, contenido: documento.xml_generado });
  }
  if (documento.xml_respuesta_dian) {
    xmlLegales.push({
      nombre: `ApplicationResponse_${documento.numero_documento}.xml`,
      contenido: documento.xml_respuesta_dian,
    });
  }

  // ─── Correo ──────────────────────────────────────────────────────────────
  try {
    const resultado = await enviarNotificacionAdquiriente({
      documento, emisor, pdf, html, xmlLegales,
    });
    await facturas.registrarEnvioEmail(facturaId, { exitoso: true });
    return { ...resultado, motor };
  } catch (error) {
    await facturas.registrarEnvioEmail(facturaId, {
      exitoso: false, error: mensajeDeError(error),
    });
    throw error instanceof DeliveryError
      ? error
      : new DeliveryError('Falló la entrega al adquiriente.', error);
  }
};

/** Emite un documento electrónico de principio a fin. */
export const emitirDocumento = async (
  entrada: EntradaDocumento, opciones: OpcionesEmision = {},
): Promise<ResultadoEmision> => {
  // Se valida ANTES de reservar el consecutivo: un problema de configuración
  // no debe gastar un número de la resolución.
  if (opciones.modoPrueba && !config.dian.testSetId) {
    throw new ValidationError(
      'DIAN_TEST_SET_ID no está configurado. Ese valor lo entrega la DIAN al ' +
      'registrarse como facturador con software propio en el portal de ' +
      'habilitación (MUISCA); sin él no se puede invocar SendTestSetAsync.',
    );
  }

  const inicio = Date.now();
  const ctx = await registrarDocumento(entrada, opciones.actor);

  logger.info('Documento registrado', {
    numeroDocumento: ctx.numeroDocumento,
    tipo: ctx.tipoDocumento,
    codigoUnico: ctx.cufe,
    por: opciones.actor?.email,
  });

  const xmlFirmado = await generarXmlFirmado(ctx, entrada);
  const respuesta = await enviarADian(ctx, xmlFirmado, opciones.modoPrueba);

  const resultado: ResultadoEmision = {
    id: ctx.facturaId,
    numeroDocumento: ctx.numeroDocumento,
    tipoDocumento: ctx.tipoDocumento,
    cufe: ctx.cufe,
    tipoCodigoUnico: ctx.tipoCodigoUnico,
    estado: respuesta.estado,
    codigoRespuesta: respuesta.codigo,
    mensaje: respuesta.aprobado ? resumirRespuesta(respuesta) : (respuesta.errores.join(' | ') || respuesta.mensaje),
    errores: respuesta.errores,
    qr: construirUrlQr(ctx.cufe),
    duracionMs: Date.now() - inicio,
    notificacion: null,
  };

  // La notificación no debe tumbar la emisión: el documento ya es válido.
  // En modo prueba nunca se notifica al adquiriente: es un documento de
  // habilitación, no una transacción real.
  if (respuesta.aprobado && opciones.notificar !== false && !opciones.modoPrueba) {
    try {
      resultado.notificacion = await entregarAlAdquiriente(ctx.facturaId, { entrada });
    } catch (error) {
      logger.error('Falló la notificación al adquiriente', error);
      resultado.notificacion = { error: mensajeDeError(error) };
    }
  }

  logger.info('Emisión finalizada', {
    numeroDocumento: ctx.numeroDocumento,
    estado: resultado.estado,
    duracionMs: resultado.duracionMs,
  });

  return resultado;
};

/** Atajo tipado para facturas de venta. */
export const emitirFactura = (
  entrada: EntradaDocumento, opciones?: OpcionesEmision,
): Promise<ResultadoEmision> =>
  emitirDocumento({ ...entrada, tipoDocumento: TIPO_DOC.FACTURA_VENTA as TipoDocumento }, opciones);

/** Emite una nota de ajuste referenciando un documento existente. */
export const emitirNotaAjuste = async (
  tipo: TipoDocumento, entrada: EntradaDocumento, opciones?: OpcionesEmision,
): Promise<ResultadoEmision> => {
  let referencia = entrada.referencia ?? null;

  if (entrada.referenciaId) {
    const original = await facturas.obtenerPorId(entrada.referenciaId);
    if (!original) {
      throw new NotFoundError(`No existe el documento referenciado ${entrada.referenciaId}.`);
    }
    if (original.estado_dian !== ESTADO.APROBADO) {
      throw new ValidationError(
        `El documento ${original.numero_documento} no está aprobado por la DIAN; ` +
        'no se puede emitir una nota de ajuste sobre él.',
      );
    }
    referencia = {
      id: original.id,
      numeroDocumento: original.numero_documento,
      cufe: original.cufe,
      fechaEmision: original.fecha_emision,
    };
  }

  if (!referencia?.cufe) {
    throw new ValidationError(
      'La nota de ajuste requiere el documento referenciado (referenciaId o referencia.cufe).',
    );
  }
  if (!entrada.codigoCorreccion) {
    throw new ValidationError('La nota de ajuste requiere el código de corrección (Catálogo DIAN).');
  }

  return emitirDocumento({ ...entrada, tipoDocumento: tipo, referencia }, opciones);
};

export interface ResultadoReintento {
  numeroDocumento: string;
  estado?: string;
  codigo?: string | null;
  error?: string;
}

/**
 * Reintenta los documentos que quedaron en contingencia o error.
 * Pensado para un cron cada pocos minutos.
 */
export const reintentarPendientes = async (limite = 25): Promise<ResultadoReintento[]> => {
  const pendientes = await facturas.obtenerPendientesDeEnvio(limite);
  const resultados: ResultadoReintento[] = [];

  for (const doc of pendientes) {
    try {
      if (!doc.xml_generado) {
        logger.warn('Documento pendiente sin XML generado; requiere reemisión manual', {
          numeroDocumento: doc.numero_documento,
        });
        continue;
      }

      const respuesta = await enviarADian({
        facturaId: doc.id,
        numeroDocumento: doc.numero_documento,
        cufe: doc.cufe,
        nombreXml: doc.nombre_archivo_xml ?? `${doc.numero_documento}.xml`,
      }, doc.xml_generado);

      if (respuesta.aprobado) {
        await entregarAlAdquiriente(doc.id).catch((error: unknown) =>
          logger.error('Falló la notificación en el reintento', error));
      }

      resultados.push({
        numeroDocumento: doc.numero_documento,
        estado: respuesta.estado,
        codigo: respuesta.codigo,
      });
    } catch (error) {
      logger.error(`Reintento fallido para ${doc.numero_documento}`, error);
      resultados.push({
        numeroDocumento: doc.numero_documento, error: mensajeDeError(error),
      });
    }
  }

  return resultados;
};
