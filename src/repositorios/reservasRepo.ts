import { Db } from '../db';

export type EstadoReserva = 'PENDIENTE' | 'CONFIRMADA' | 'RECHAZADA' | 'EN_VERIFICACION' | 'CANCELADA' | 'USADA';

export interface Reserva {
  id: string;
  usuarioId: number;
  viajeId: number;
  asiento: number;
  valor: number;
  cupon: string | null;
  estado: EstadoReserva;
  fechaSalida: Date;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ReservasRepo {
  async crear(db: Db, r: { usuarioId: number; viajeId: number; asiento: number; valor: number; cupon?: string; estado: EstadoReserva }): Promise<string> {
    const res = await db.query(
      `INSERT INTO reservas (usuario_id, viaje_id, asiento, valor, cupon, estado)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [r.usuarioId, r.viajeId, r.asiento, r.valor, r.cupon ?? null, r.estado],
    );
    return res.rows[0].id;
  }

  async actualizarEstado(db: Db, id: string, estado: EstadoReserva): Promise<void> {
    await db.query('UPDATE reservas SET estado = $2 WHERE id = $1', [id, estado]);
  }

  async obtener(db: Db, id: string): Promise<Reserva | null> {
    if (!UUID_REGEX.test(id)) return null;
    const r = await db.query(
      `SELECT r.id, r.usuario_id, r.viaje_id, r.asiento, r.valor, r.cupon, r.estado, v.fecha_salida
       FROM reservas r JOIN viajes v ON v.id = r.viaje_id
       WHERE r.id = $1`,
      [id],
    );
    if (r.rowCount === 0) return null;
    const f = r.rows[0];
    return {
      id: f.id, usuarioId: f.usuario_id, viajeId: f.viaje_id, asiento: f.asiento,
      valor: f.valor, cupon: f.cupon, estado: f.estado, fechaSalida: f.fecha_salida,
    };
  }

  async obtenerParaActualizar(db: Db, id: string): Promise<Reserva | null> {
    if (!UUID_REGEX.test(id)) return null;
    const r = await db.query(
      `SELECT r.id, r.usuario_id, r.viaje_id, r.asiento, r.valor, r.cupon, r.estado, v.fecha_salida
       FROM reservas r JOIN viajes v ON v.id = r.viaje_id
       WHERE r.id = $1
       FOR UPDATE OF r`,
      [id],
    );
    if (r.rowCount === 0) return null;
    const f = r.rows[0];
    return {
      id: f.id, usuarioId: f.usuario_id, viajeId: f.viaje_id, asiento: f.asiento,
      valor: f.valor, cupon: f.cupon, estado: f.estado, fechaSalida: f.fecha_salida,
    };
  }
}
