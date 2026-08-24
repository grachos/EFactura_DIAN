/**
 * Punto de entrada de la API.
 *
 * Verifica las dependencias críticas antes de aceptar tráfico y gestiona el
 * apagado ordenado (pool MySQL, Chrome y SMTP).
 */
import { logger } from './core/logger.js';
import { config } from './config/env.js';
import { mensajeDeError } from './core/errors.js';
import { crearApp } from './http/app.js';
import { verificarConexion, cerrarPool } from './db/pool.js';
import { cargarCertificado } from './services/signature/certificate.js';
import { cerrarNavegador, hayChrome } from './services/output/pdf.service.js';
import { cerrarTransporte } from './services/output/mail.service.js';
import { asegurarAdminInicial } from './modules/auth/auth.service.js';

const DIAS_ALERTA_VENCIMIENTO = 30;

const verificarPrerrequisitos = async (): Promise<void> => {
  await verificarConexion();

  try {
    const cert = await cargarCertificado();
    const diasRestantes = Math.floor((cert.notAfter.getTime() - Date.now()) / 86_400_000);
    if (diasRestantes < 0) {
      throw new Error(
        `El certificado digital venció el ${cert.notAfter.toISOString().slice(0, 10)}. ` +
        'No es posible firmar documentos.',
      );
    }
    if (diasRestantes <= DIAS_ALERTA_VENCIMIENTO) {
      logger.warn('El certificado digital está próximo a vencer', { diasRestantes });
    }
  } catch (error) {
    // Sin certificado la API arranca igual: el panel debe poder mostrar el
    // problema en /health en vez de quedarse sin backend al que preguntar.
    logger.error('Certificado digital no disponible; la emisión fallará hasta corregirlo', error);
  }

  if (!hayChrome()) {
    logger.warn(
      'Sin Chrome: la representación gráfica se entregará como HTML imprimible. ' +
      'Defina CHROME_PATH para habilitar el PDF.',
    );
  }

  // Instalación nueva: crea el admin inicial para poder entrar al panel.
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    try {
      await asegurarAdminInicial(
        process.env.ADMIN_EMAIL,
        process.env.ADMIN_PASSWORD,
        process.env.ADMIN_NOMBRE,
      );
    } catch (error) {
      logger.error('No se pudo crear el administrador inicial', error);
    }
  }

  if (config.dian.ambiente === '1') {
    logger.warn('AMBIENTE DE PRODUCCIÓN: los documentos emitidos tienen efectos fiscales reales.');
  }
};

const main = async (): Promise<void> => {
  await verificarPrerrequisitos();

  const app = crearApp();
  const servidor = app.listen(config.port, () => {
    logger.info('API de facturación electrónica escuchando', {
      puerto: config.port,
      ambiente: config.dian.ambiente === '1' ? 'PRODUCCIÓN' : 'HABILITACIÓN',
      emisor: config.emisor.nit,
      cors: config.auth.corsOrigins,
    });
  });

  const apagar = async (senal: string): Promise<void> => {
    logger.info(`Señal ${senal} recibida: apagando de forma ordenada`);
    servidor.close();
    await Promise.allSettled([cerrarNavegador(), cerrarPool()]);
    cerrarTransporte();
    process.exit(0);
  };

  process.on('SIGTERM', () => { void apagar('SIGTERM'); });
  process.on('SIGINT', () => { void apagar('SIGINT'); });
  process.on('unhandledRejection', (razon: unknown) => {
    logger.error('Promesa rechazada sin manejar', razon);
  });
};

main().catch((error: unknown) => {
  logger.error(`Falló el arranque de la aplicación: ${mensajeDeError(error)}`, error);
  process.exit(1);
});
