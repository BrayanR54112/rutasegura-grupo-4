import { Pool } from 'pg';
import { calcularReembolso } from '../dominio/reembolsos';
import { ErrorNegocio } from '../errores';
import { GeneradorBonos } from '../integraciones/generadorBonos';
import { PasarelaReembolsos } from '../integraciones/pasarelaReembolsos';
import { AsientosRepo } from '../repositorios/asientosRepo';
import { ReservasRepo } from '../repositorios/reservasRepo';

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

  async cancelar(s: SolicitudCancelacion): Promise<ResultadoCancelacion> {
    if (!s.idempotencyKey) throw new ErrorNegocio(400, 'Falta la cabecera Idempotency-Key');

    // Si la solicitud ya se procesó con esta llave, se devuelve el mismo resultado.
    const previo = await this.pool.query(
      'SELECT reserva_id, valor, estado FROM reembolsos WHERE idempotency_key = $1',
      [s.idempotencyKey],
    );
    if (previo.rowCount && previo.rowCount > 0) {
      const p = previo.rows[0];
      return { reservaId: p.reserva_id, reembolso: { valor: p.valor, estado: p.estado }, bono: null };
    }

    // 1. Validar existencia y permisos
    const reserva = await this.reservas.obtener(this.pool, s.reservaId);
    if (!reserva) throw new ErrorNegocio(404, 'Reserva no encontrada');
    if (reserva.usuarioId !== s.usuarioId && s.rol !== 'OPERADOR') {
      throw new ErrorNegocio(403, 'La reserva no pertenece al usuario');
    }
    if (s.porEmpresa && s.rol !== 'OPERADOR') {
      throw new ErrorNegocio(403, 'Solo un operador puede registrar cancelaciones de la empresa');
    }

    // 2. Calcular el reembolso
    const calculo = calcularReembolso(
      { valorPagado: reserva.valor, salida: reserva.fechaSalida, usado: reserva.estado === 'USADA' },
      new Date(),
      s.porEmpresa,
    );

    // 3. Registrar la cancelación en una transacción
    const client = await this.pool.connect();
    let reembolsoId: number;
    try {
      await client.query('BEGIN');
      await this.reservas.actualizarEstado(client, reserva.id, 'CANCELADA');
      await this.asientos.actualizarEstado(client, reserva.viajeId, reserva.asiento, 'LIBRE');
      const r = await client.query(
        `INSERT INTO reembolsos (reserva_id, valor, estado, idempotency_key)
         VALUES ($1, $2, 'SOLICITADO', $3) RETURNING id`,
        [reserva.id, Math.round(calculo.valor), s.idempotencyKey],
      );
      reembolsoId = r.rows[0].id;
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }

    // 4. Solicitar el reembolso a la pasarela
    let estado: 'PAGADO' | 'PENDIENTE';
    try {
      await this.pasarela.reembolsar(reserva.id, Math.round(calculo.valor), s.idempotencyKey);
      estado = 'PAGADO';
    } catch {
      estado = 'PENDIENTE';
    }
    await this.pool.query('UPDATE reembolsos SET estado = $2 WHERE id = $1', [reembolsoId, estado]);

    // 5. Bono, si aplica
    let bono: ResultadoCancelacion['bono'] = null;
    if (calculo.bono > 0) {
      bono = await this.bonos.crear(this.pool, reserva.usuarioId, reserva.id, Math.round(calculo.bono));
    }

    return { reservaId: reserva.id, reembolso: { valor: Math.round(calculo.valor), estado }, bono };
  }
}
