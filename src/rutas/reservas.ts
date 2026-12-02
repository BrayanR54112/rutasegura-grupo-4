import { Router } from 'express';
import { Pool } from 'pg';
import { UsuarioAutenticado } from '../auth';
import { ReservasRepo } from '../repositorios/reservasRepo';
import { CancelacionService } from '../servicios/cancelacionService';
import { ReservaService } from '../servicios/reservaService';

export function rutasReservas(pool: Pool, reservas: ReservasRepo,
    reservaService: ReservaService, cancelacionService: CancelacionService): Router {
  const router = Router();

  // POST /reservas  { viajeId, asiento, tarjeta, cupon? }
  router.post('/', async (req, res, next) => {
    try {
      const usuario = res.locals.usuario as UsuarioAutenticado;
      const { viajeId, asiento, tarjeta, cupon } = req.body ?? {};
      if (!Number.isInteger(viajeId) || !Number.isInteger(asiento) || typeof tarjeta !== 'string') {
        res.status(400).json({ error: 'Cuerpo requerido: viajeId (entero), asiento (entero), tarjeta (texto)' });
        return;
      }
      const r = await reservaService.reservar({ usuarioId: usuario.id, viajeId, asiento, tarjeta, cupon });
      res.status(201).json(r);
    } catch (e) { next(e); }
  });

  // GET /reservas/:id
  router.get('/:id', async (req, res, next) => {
    try {
      const usuario = res.locals.usuario as UsuarioAutenticado;
      const r = await reservas.obtener(pool, req.params.id);
      if (!r) { res.status(404).json({ error: 'Reserva no encontrada' }); return; }
      if (r.usuarioId !== usuario.id && usuario.rol !== 'OPERADOR') {
        res.status(403).json({ error: 'La reserva no pertenece al usuario' });
        return;
      }
      res.json(r);
    } catch (e) { next(e); }
  });

  // POST /reservas/:id/cancelacion  { porEmpresa? }  — cabecera Idempotency-Key obligatoria
  router.post('/:id/cancelacion', async (req, res, next) => {
    try {
      const usuario = res.locals.usuario as UsuarioAutenticado;
      const r = await cancelacionService.cancelar({
        reservaId: req.params.id,
        usuarioId: usuario.id,
        rol: usuario.rol,
        porEmpresa: req.body?.porEmpresa === true,
        idempotencyKey: req.header('Idempotency-Key'),
      });
      res.json(r);
    } catch (e) { next(e); }
  });

  return router;
}
