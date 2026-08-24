/**
 * Rutas de emisión y consulta de documentos electrónicos.
 *
 * Emitir (POST) exige rol `admin` u `operador`; las operaciones destructivas o
 * de configuración quedan reservadas a `admin`.
 */
import { Router } from 'express';
import { asyncHandler } from '../middlewares/errorHandler.js';
import { requiereAuth, requiereRol, actorDe, ipDe } from '../middlewares/auth.middleware.js';
import {
  facturaSchema, notaCreditoSchema, notaDebitoSchema,
  filtroFacturasSchema, idParamSchema,
} from '../schemas.js';
import { TIPO_DOC } from '../../config/constants.js';
import { NotFoundError, ValidationError } from '../../core/errors.js';
import * as facturas from '../../db/queries/facturas.queries.js';
import * as usuarios from '../../db/queries/usuarios.queries.js';
import {
  emitirFactura, emitirNotaAjuste, entregarAlAdquiriente, reintentarPendientes,
  emisorDesdeConfig,
} from '../../orchestrator/emision.service.js';
import { consultarEstado } from '../../services/dian/dian.client.js';
import { resumirRespuesta } from '../../services/dian/response.parser.js';
import {
  generarRepresentacionGrafica, conAutoImpresion, hayChrome,
} from '../../services/output/pdf.service.js';
import type { EntradaDocumento, TipoDocumento } from '../../types/dian.js';

export const router = Router();

router.use(requiereAuth);

const staff = requiereRol('admin', 'operador');

const cargarDocumento = async (idCrudo: unknown) => {
  const { id } = idParamSchema.parse({ id: idCrudo });
  const documento = await facturas.obtenerPorId(id);
  if (!documento) throw new NotFoundError(`No existe el documento ${id}.`);
  return documento;
};

// ─── Emisión ────────────────────────────────────────────────────────────────

/** POST /api/facturas — emite una factura electrónica de venta (tipo 01). */
router.post('/', staff, asyncHandler(async (req, res) => {
  const datos = facturaSchema.parse(req.body);
  const resultado = await emitirFactura(datos as unknown as EntradaDocumento, {
    notificar: datos.notificar,
    actor: actorDe(req),
    modoPrueba: datos.modoPrueba,
  });

  await usuarios.registrarAuditoria({
    usuarioId: req.usuario!.id, usuarioEmail: req.usuario!.email,
    accion: 'EMITIR_FACTURA', entidad: 'factura', entidadId: resultado.id,
    detalle: `${resultado.numeroDocumento} — ${resultado.estado}`, ip: ipDe(req),
  });

  res.status(resultado.estado === 'APROBADO' ? 201 : 202).json(resultado);
}));

/** POST /api/facturas/notas-credito — emite una nota crédito (tipo 91). */
router.post('/notas-credito', staff, asyncHandler(async (req, res) => {
  const datos = notaCreditoSchema.parse(req.body);
  const resultado = await emitirNotaAjuste(
    TIPO_DOC.NOTA_CREDITO as TipoDocumento,
    datos as unknown as EntradaDocumento,
    { notificar: datos.notificar, actor: actorDe(req), modoPrueba: datos.modoPrueba },
  );
  await usuarios.registrarAuditoria({
    usuarioId: req.usuario!.id, usuarioEmail: req.usuario!.email,
    accion: 'EMITIR_NOTA_CREDITO', entidad: 'factura', entidadId: resultado.id,
    detalle: `${resultado.numeroDocumento} — ${resultado.estado}`, ip: ipDe(req),
  });
  res.status(resultado.estado === 'APROBADO' ? 201 : 202).json(resultado);
}));

/** POST /api/facturas/notas-debito — emite una nota débito (tipo 92). */
router.post('/notas-debito', staff, asyncHandler(async (req, res) => {
  const datos = notaDebitoSchema.parse(req.body);
  const resultado = await emitirNotaAjuste(
    TIPO_DOC.NOTA_DEBITO as TipoDocumento,
    datos as unknown as EntradaDocumento,
    { notificar: datos.notificar, actor: actorDe(req), modoPrueba: datos.modoPrueba },
  );
  await usuarios.registrarAuditoria({
    usuarioId: req.usuario!.id, usuarioEmail: req.usuario!.email,
    accion: 'EMITIR_NOTA_DEBITO', entidad: 'factura', entidadId: resultado.id,
    detalle: `${resultado.numeroDocumento} — ${resultado.estado}`, ip: ipDe(req),
  });
  res.status(resultado.estado === 'APROBADO' ? 201 : 202).json(resultado);
}));

// ─── Consulta ───────────────────────────────────────────────────────────────

/** GET /api/facturas — listado paginado con filtros. */
router.get('/', asyncHandler(async (req, res) => {
  res.json(await facturas.listar(filtroFacturasSchema.parse(req.query)));
}));

/** GET /api/facturas/:id — detalle con ítems y bitácora DIAN. */
router.get('/:id', asyncHandler(async (req, res) => {
  const documento = await cargarDocumento(req.params.id);
  // Los LONGTEXT del XML no viajan en el detalle: se piden aparte.
  const { xml_generado: _x, xml_respuesta_dian: _y, cadena_cufe: cadena, ...resumen } = documento;
  res.json({
    ...resumen,
    tieneXml: Boolean(_x),
    tieneApplicationResponse: Boolean(_y),
    cadenaCufe: cadena,
    items: await facturas.obtenerItems(documento.id),
    transacciones: await facturas.obtenerTransacciones(documento.id),
  });
}));

/** GET /api/facturas/:id/xml — XML UBL firmado. */
router.get('/:id/xml', asyncHandler(async (req, res) => {
  const documento = await cargarDocumento(req.params.id);
  if (!documento.xml_generado) throw new ValidationError('El documento no tiene XML generado.');
  res.type('application/xml')
    .setHeader('Content-Disposition', `attachment; filename="${documento.nombre_archivo_xml}"`);
  res.send(documento.xml_generado);
}));

/** GET /api/facturas/:id/application-response — XML devuelto por la DIAN. */
router.get('/:id/application-response', asyncHandler(async (req, res) => {
  const documento = await cargarDocumento(req.params.id);
  if (!documento.xml_respuesta_dian) {
    throw new ValidationError('El documento aún no tiene ApplicationResponse de la DIAN.');
  }
  res.type('application/xml').send(documento.xml_respuesta_dian);
}));

/**
 * GET /api/facturas/:id/pdf — representación gráfica.
 *
 * Si hay Chrome devuelve un PDF; si no, devuelve el HTML imprimible con
 * `window.print()` para que el usuario nunca se quede sin su documento.
 */
router.get('/:id/pdf', asyncHandler(async (req, res) => {
  const documento = await cargarDocumento(req.params.id);
  const resolucion = documento.resolucion_id
    ? await facturas.obtenerResolucion(documento.resolucion_id)
    : null;

  const { pdf, html, motor } = await generarRepresentacionGrafica({
    documento,
    items: await facturas.obtenerItems(documento.id),
    emisor: emisorDesdeConfig(),
    adquiriente: {
      tipoIdentificacion: '31',
      numeroDocumento: documento.adquiriente_doc,
      razonSocial: documento.adquiriente_nombre,
      tipoPersona: '1',
      regimenFiscal: '48',
      responsabilidades: 'O-13',
      email: documento.adquiriente_email,
    },
    resolucion,
  });

  res.setHeader('X-Motor-Representacion', motor);

  if (pdf) {
    res.type('application/pdf')
      .setHeader('Content-Disposition', `inline; filename="${documento.numero_documento}.pdf"`);
    res.send(pdf);
    return;
  }

  res.type('html').send(conAutoImpresion(html));
}));

/** GET /api/facturas/cufe/:cufe — búsqueda por código único. */
router.get('/cufe/:cufe', asyncHandler(async (req, res) => {
  const documento = await facturas.obtenerPorCufe(String(req.params.cufe));
  if (!documento) throw new NotFoundError('No existe un documento con ese CUFE/CUDE.');
  const { xml_generado: _x, xml_respuesta_dian: _y, ...resumen } = documento;
  res.json(resumen);
}));

// ─── Operaciones ────────────────────────────────────────────────────────────

/** POST /api/facturas/:id/consultar-dian — refresca el estado (GetStatus). */
router.post('/:id/consultar-dian', staff, asyncHandler(async (req, res) => {
  const documento = await cargarDocumento(req.params.id);

  const respuesta = await consultarEstado({
    trackId: documento.track_id ?? documento.cufe,
    facturaId: documento.id,
  });

  await facturas.registrarRespuestaDian(documento.id, {
    estado: respuesta.estado,
    codigo: respuesta.codigo,
    mensaje: resumirRespuesta(respuesta),
    esValida: respuesta.aprobado,
    applicationResponse: respuesta.applicationResponse,
    trackId: documento.track_id,
  });

  res.json(respuesta);
}));

/** POST /api/facturas/:id/reenviar-email — reintenta la notificación. */
router.post('/:id/reenviar-email', staff, asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse({ id: req.params.id });
  const resultado = await entregarAlAdquiriente(id);
  await usuarios.registrarAuditoria({
    usuarioId: req.usuario!.id, usuarioEmail: req.usuario!.email,
    accion: 'REENVIAR_EMAIL', entidad: 'factura', entidadId: id, ip: ipDe(req),
  });
  res.json(resultado);
}));

/** POST /api/facturas/reintentar-pendientes — procesa la cola de contingencia. */
router.post('/reintentar-pendientes', requiereRol('admin'), asyncHandler(async (req, res) => {
  const limite = Math.min(200, Number(req.query.limite) || 25);
  res.json({ resultados: await reintentarPendientes(limite) });
}));

/** GET /api/facturas/_meta/capacidades — qué puede hacer este despliegue. */
router.get('/_meta/capacidades', asyncHandler(async (_req, res) => {
  res.json({ pdf: hayChrome(), motorRepresentacion: hayChrome() ? 'pdf' : 'html' });
}));
