import { Router } from 'express';
import { Pool } from 'pg';
import { AsientosRepo } from '../repositorios/asientosRepo';

export function rutasViajes(pool: Pool, asientos: AsientosRepo): Router {
  const router = Router();

  // GET /viajes?origen=Medellín&destino=Bogotá&fecha=2026-12-20
  router.get('/', async (req, res, next) => {
    try {
      const { origen, destino, fecha } = req.query as Record<string, string | undefined>;
      if (!origen || !destino || !fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
        res.status(400).json({ error: 'Parámetros requeridos: origen, destino y fecha (AAAA-MM-DD)' });
        return;
      }
      const r = await pool.query(
        `SELECT v.id, v.fecha_salida, v.bus, r.origen, r.destino, r.tarifa_base
         FROM viajes v JOIN rutas r ON r.id = v.ruta_id
         WHERE lower(r.origen) = lower($1) AND lower(r.destino) = lower($2)
           AND (v.fecha_salida AT TIME ZONE 'America/Bogota')::date = $3::date
           AND v.estado = 'PROGRAMADO'
         ORDER BY v.fecha_salida`,
        [origen, destino, fecha],
      );
      const viajes = [];
      for (const v of r.rows) {
        const libres = await asientos.contarLibres(pool, v.id);
        viajes.push({
          id: v.id, origen: v.origen, destino: v.destino, fechaSalida: v.fecha_salida,
          bus: v.bus, tarifaBase: v.tarifa_base, asientosLibres: libres,
        });
      }
      res.json(viajes);
    } catch (e) { next(e); }
  });

  // GET /viajes/:id/asientos
  router.get('/:id/asientos', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) { res.status(400).json({ error: 'Id de viaje inválido' }); return; }
      const lista = await asientos.listar(pool, id);
      if (lista.length === 0) { res.status(404).json({ error: 'Viaje no encontrado' }); return; }
      res.json(lista);
    } catch (e) { next(e); }
  });

  return router;
}
