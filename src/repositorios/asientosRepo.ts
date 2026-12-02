import { Db } from '../db';

export type EstadoAsiento = 'LIBRE' | 'BLOQUEADO' | 'VENDIDO';

export class AsientosRepo {
  /** Bloquea el asiento por 10 minutos. Devuelve false si el asiento no existe o no está libre. */
  async bloquear(db: Db, viajeId: number, numero: number): Promise<boolean> {
    const actual = await db.query(
      'SELECT estado FROM asientos WHERE viaje_id = $1 AND numero = $2',
      [viajeId, numero],
    );
    if (actual.rowCount === 0 || actual.rows[0].estado !== 'LIBRE') return false;
    await db.query(
      `UPDATE asientos SET estado = 'BLOQUEADO', bloqueado_hasta = now() + interval '10 minutes'
       WHERE viaje_id = $1 AND numero = $2`,
      [viajeId, numero],
    );
    return true;
  }

  async actualizarEstado(db: Db, viajeId: number, numero: number, estado: EstadoAsiento): Promise<void> {
    await db.query(
      `UPDATE asientos
       SET estado = $3::text,
           bloqueado_hasta = CASE WHEN $3::text = 'BLOQUEADO' THEN bloqueado_hasta ELSE NULL END
       WHERE viaje_id = $1 AND numero = $2`,
      [viajeId, numero, estado],
    );
  }

  async listar(db: Db, viajeId: number): Promise<{ numero: number; estado: EstadoAsiento }[]> {
    const r = await db.query('SELECT numero, estado FROM asientos WHERE viaje_id = $1 ORDER BY numero', [viajeId]);
    return r.rows;
  }

  async contarLibres(db: Db, viajeId: number): Promise<number> {
    const r = await db.query(
      `SELECT count(*)::int AS libres FROM asientos WHERE viaje_id = $1 AND estado = 'LIBRE'`,
      [viajeId],
    );
    return r.rows[0].libres;
  }
}
