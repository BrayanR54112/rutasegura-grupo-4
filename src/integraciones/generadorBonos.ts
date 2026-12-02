import { Db } from '../db';

export class GeneradorBonos {
  async crear(db: Db, usuarioId: number, reservaId: string, valor: number, vigenciaDias = 60): Promise<{ valor: number; venceEn: string }> {
    const r = await db.query(
      `INSERT INTO bonos (usuario_id, reserva_id, valor, vence_en)
       VALUES ($1, $2, $3, current_date + $4::int)
       RETURNING valor, to_char(vence_en, 'YYYY-MM-DD') AS vence_en`,
      [usuarioId, reservaId, valor, vigenciaDias],
    );
    return { valor: r.rows[0].valor, venceEn: r.rows[0].vence_en };
  }
}
