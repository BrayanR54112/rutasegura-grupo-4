import { Pool } from 'pg';
import { calcularTarifa, TipoCliente } from '../dominio/tarifas';
import { calcularEdad } from '../dominio/edad';
import { ErrorNegocio } from '../errores';
import { PagoGateway } from '../integraciones/pagoGateway';
import { Notificador } from '../integraciones/notificador';
import { AsientosRepo } from '../repositorios/asientosRepo';
import { EstadoReserva, ReservasRepo } from '../repositorios/reservasRepo';

export interface SolicitudReserva {
  usuarioId: number;
  viajeId: number;
  asiento: number;
  tarjeta: string;
  cupon?: string;
}

export interface ResultadoReserva { reservaId: string; estado: EstadoReserva; valor: number; }

export class ReservaService {
  constructor(
    private readonly pool: Pool,
    private readonly asientos: AsientosRepo,
    private readonly reservas: ReservasRepo,
    private readonly pagos: PagoGateway,
    private readonly notificador: Notificador,
  ) {}

  async reservar(s: SolicitudReserva): Promise<ResultadoReserva> {
    const client = await this.pool.connect();
    let resultado: ResultadoReserva;
    try {
      await client.query('BEGIN');

      const viaje = await client.query(
        `SELECT v.fecha_salida, r.tarifa_base
         FROM viajes v JOIN rutas r ON r.id = v.ruta_id
         WHERE v.id = $1 AND v.estado = 'PROGRAMADO'`,
        [s.viajeId],
      );
      if (viaje.rowCount === 0) throw new ErrorNegocio(404, 'Viaje no encontrado');

      const usuario = await client.query('SELECT tipo, fecha_nacimiento FROM usuarios WHERE id = $1', [s.usuarioId]);
      if (usuario.rowCount === 0) throw new ErrorNegocio(404, 'Usuario no encontrado');

      // 1. Bloquear el asiento
      const bloqueado = await this.asientos.bloquear(client, s.viajeId, s.asiento);
      if (!bloqueado) throw new ErrorNegocio(409, 'El asiento no está disponible');

      // 2. Crear la reserva pendiente
      const hoy = new Date();
      const valor = calcularTarifa(
        viaje.rows[0].tarifa_base,
        usuario.rows[0].tipo as TipoCliente,
        calcularEdad(usuario.rows[0].fecha_nacimiento, hoy),
        viaje.rows[0].fecha_salida,
        s.cupon,
        hoy,
      );
      const reservaId = await this.reservas.crear(client, {
        usuarioId: s.usuarioId, viajeId: s.viajeId, asiento: s.asiento, valor, cupon: s.cupon, estado: 'PENDIENTE',
      });

      // 3. Cobrar y 4. actualizar estados según la respuesta de la pasarela
      let estado: EstadoReserva;
      try {
        const pago = await this.pagos.cobrar(reservaId, valor, s.tarjeta);
        if (pago === 'APROBADO') {
          estado = 'CONFIRMADA';
          await this.asientos.actualizarEstado(client, s.viajeId, s.asiento, 'VENDIDO');
        } else {
          estado = 'RECHAZADA';
          await this.asientos.actualizarEstado(client, s.viajeId, s.asiento, 'LIBRE');
        }
      } catch {
        estado = 'EN_VERIFICACION';
      }
      await this.reservas.actualizarEstado(client, reservaId, estado);

      await client.query('COMMIT');
      resultado = { reservaId, estado, valor };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }

    // 5. Notificar
    if (resultado.estado === 'CONFIRMADA') {
      await this.notificador.enviarConfirmacion(resultado.reservaId);
    }
    return resultado;
  }
}
