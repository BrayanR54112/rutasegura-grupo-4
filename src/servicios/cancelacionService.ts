import { Pool } from 'pg';
import { Db } from '../db';
import { calcularReembolso } from '../dominio/reembolsos';
import { ErrorNegocio } from '../errores';
import { GeneradorBonos } from '../integraciones/generadorBonos';
import { PasarelaReembolsos } from '../integraciones/pasarelaReembolsos';
import { AsientosRepo } from '../repositorios/asientosRepo';
import { Reserva, ReservasRepo } from '../repositorios/reservasRepo';

export interface SolicitudCancelacion {
  reservaId: string;
  usuarioId: number;
  rol: 'CLIENTE' | 'OPERADOR';
  porEmpresa: boolean;
  idempotencyKey?: string;
}

export interface ResultadoCancelacion {
  reservaId: string;
  reembolso: { valor: number; estado: 'SOLICITADO' | 'PAGADO' | 'PENDIENTE' };
  bono: { valor: number; venceEn: string } | null;
}

export class CancelacionService {
  constructor(
    private readonly pool: Pool,
    private readonly asientos: AsientosRepo,
    private readonly reservas: ReservasRepo,
    private readonly pasarela: PasarelaReembolsos,
    private readonly bonos: GeneradorBonos,
  ) {}

  private async buscarBono(db: Db, reservaId: string): Promise<ResultadoCancelacion['bono']> {
    const r = await db.query(
      `SELECT valor, to_char(vence_en, 'YYYY-MM-DD') AS vence_en
       FROM bonos WHERE reserva_id = $1`,
      [reservaId],
    );
    if (r.rowCount === 0) return null;
    return { valor: r.rows[0].valor, venceEn: r.rows[0].vence_en };
  }

  async cancelar(s: SolicitudCancelacion): Promise<ResultadoCancelacion> {
    const idempotencyKey = s.idempotencyKey?.trim();
    if (!idempotencyKey) throw new ErrorNegocio(400, 'Falta la cabecera Idempotency-Key');

    const client = await this.pool.connect();
    let reserva: Reserva;
    let valorReembolso: number;
    let valorBono: number;
    let reembolsoId: number;

    try {
      await client.query('BEGIN');

      // 1. Bloquear la reserva y validar existencia y permisos dentro de la transacción
      const encontrada = await this.reservas.obtenerParaActualizar(client, s.reservaId);
      if (!encontrada) throw new ErrorNegocio(404, 'Reserva no encontrada');
      if (encontrada.usuarioId !== s.usuarioId && s.rol !== 'OPERADOR') {
        throw new ErrorNegocio(403, 'La reserva no pertenece al usuario');
      }
      if (s.porEmpresa && s.rol !== 'OPERADOR') {
        throw new ErrorNegocio(403, 'Solo un operador puede registrar cancelaciones de la empresa');
      }
      reserva = encontrada;

      // Si la solicitud ya se procesó con esta llave, devolver el mismo resultado (incluyendo el bono).
      const previo = await client.query(
        'SELECT reserva_id, valor, estado FROM reembolsos WHERE idempotency_key = $1',
        [idempotencyKey],
      );
      if (previo.rowCount && previo.rowCount > 0) {
        const p = previo.rows[0];
        if (p.reserva_id !== reserva.id) {
          throw new ErrorNegocio(409, 'La cabecera Idempotency-Key ya fue utilizada en otra reserva');
        }
        const bonoPrevio = await this.buscarBono(client, reserva.id);
        await client.query('COMMIT');
        return {
          reservaId: p.reserva_id,
          reembolso: { valor: p.valor, estado: p.estado },
          bono: bonoPrevio,
        };
      }

      if (reserva.estado === 'CANCELADA') {
        throw new ErrorNegocio(409, 'La reserva ya fue cancelada');
      }
      if (reserva.estado === 'USADA') {
        throw new ErrorNegocio(409, 'La reserva ya fue usada y no se puede cancelar');
      }
      if (reserva.estado !== 'CONFIRMADA') {
        throw new ErrorNegocio(409, 'Solo se pueden cancelar reservas confirmadas');
      }

      // 2. Calcular el reembolso
      const calculo = calcularReembolso(
        { valorPagado: reserva.valor, salida: reserva.fechaSalida, usado: false },
        new Date(),
        s.porEmpresa,
      );
      valorReembolso = Math.max(0, Math.round(calculo.valor));
      valorBono = Math.max(0, Math.round(calculo.bono));

      // 3. Registrar la cancelación de forma atómica
      await this.reservas.actualizarEstado(client, reserva.id, 'CANCELADA');
      await this.asientos.actualizarEstado(client, reserva.viajeId, reserva.asiento, 'LIBRE');
      const r = await client.query(
        `INSERT INTO reembolsos (reserva_id, valor, estado, idempotency_key)
         VALUES ($1, $2, 'SOLICITADO', $3) RETURNING id`,
        [reserva.id, valorReembolso, idempotencyKey],
      );
      reembolsoId = r.rows[0].id;
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      const pgError = e as { code?: string };
      if (pgError.code === '23505') {
        throw new ErrorNegocio(409, 'La operación ya fue procesada o la Idempotency-Key ya fue utilizada');
      }
      throw e;
    } finally {
      client.release();
    }

    // 4. Solicitar el reembolso a la pasarela fuera de la transacción de BD
    let estado: 'PAGADO' | 'PENDIENTE';
    try {
      await this.pasarela.reembolsar(reserva.id, valorReembolso, idempotencyKey);
      estado = 'PAGADO';
    } catch {
      estado = 'PENDIENTE';
    }
    await this.pool.query('UPDATE reembolsos SET estado = $2 WHERE id = $1', [reembolsoId, estado]);

    // 5. Bono, si aplica
    let bono: ResultadoCancelacion['bono'] = null;
    if (valorBono > 0) {
      bono = await this.bonos.crear(this.pool, reserva.usuarioId, reserva.id, valorBono);
    }

    return { reservaId: reserva.id, reembolso: { valor: valorReembolso, estado }, bono };
  }
}
