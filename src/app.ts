import express, { Express, NextFunction, Request, Response } from 'express';
import { Pool } from 'pg';
import { autenticar, firmarToken } from './auth';
import { ErrorNegocio } from './errores';
import { GeneradorBonos } from './integraciones/generadorBonos';
import { Notificador } from './integraciones/notificador';
import { PagoGateway } from './integraciones/pagoGateway';
import { PasarelaReembolsos } from './integraciones/pasarelaReembolsos';
import { AsientosRepo } from './repositorios/asientosRepo';
import { ReservasRepo } from './repositorios/reservasRepo';
import { rutasReservas } from './rutas/reservas';
import { rutasViajes } from './rutas/viajes';
import { CancelacionService } from './servicios/cancelacionService';
import { ReservaService } from './servicios/reservaService';

/**
 * Dependencias externas de la aplicación. Se reciben por parámetro para que las pruebas
 * puedan reemplazarlas (por ejemplo, una pasarela simulada o un notificador que falla).
 */
export interface Dependencias {
  pool: Pool;
  pagos: PagoGateway;
  reembolsos: PasarelaReembolsos;
  notificador: Notificador;
  jwtSecret: string;
}

export function crearApp(d: Dependencias): Express {
  const asientos = new AsientosRepo();
  const reservas = new ReservasRepo();
  const reservaService = new ReservaService(d.pool, asientos, reservas, d.pagos, d.notificador);
  const cancelacionService = new CancelacionService(d.pool, asientos, reservas, d.reembolsos, new GeneradorBonos());

  const app = express();
  app.use(express.json());

  app.get('/salud', (_req, res) => { res.json({ estado: 'ok' }); });

  // POST /auth/login  { email, clave }  →  { token }
  app.post('/auth/login', async (req, res, next) => {
    try {
      const { email, clave } = req.body ?? {};
      const r = await d.pool.query('SELECT id, clave, rol FROM usuarios WHERE email = $1', [email]);
      if (r.rowCount === 0 || r.rows[0].clave !== clave) {
        res.status(401).json({ error: 'Credenciales inválidas' });
        return;
      }
      res.json({ token: firmarToken({ id: r.rows[0].id, rol: r.rows[0].rol }, d.jwtSecret) });
    } catch (e) { next(e); }
  });

  app.use('/viajes', rutasViajes(d.pool, asientos));
  app.use('/reservas', autenticar(d.jwtSecret), rutasReservas(d.pool, reservas, reservaService, cancelacionService));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ErrorNegocio) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  });

  return app;
}
