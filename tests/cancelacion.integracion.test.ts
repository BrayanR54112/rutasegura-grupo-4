import nock from 'nock';
import { Pool } from 'pg';
import request from 'supertest';
import { Express } from 'express';
import { crearApp } from '../src/app';
import { crearPool } from '../src/db';
import { HttpPagoGateway } from '../src/integraciones/pagoGateway';
import { HttpPasarelaReembolsos } from '../src/integraciones/pasarelaReembolsos';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://ruta:ruta@localhost:5432/rutasegura_test';
const PASARELA_URL = 'http://pasarela.test';
const JWT_SECRET = 'secreto-pruebas-grupo-4';
const TIMEOUT_PASARELA_MS = 5000;

function validarBaseDePruebas(url: string): void {
  const nombreDb = new URL(url).pathname.replace(/^\//, '');
  if (!nombreDb.endsWith('_test')) {
    throw new Error(
      `Se bloqueó la ejecución: la base "${nombreDb}" no termina en "_test". Use rutasegura_test.`,
    );
  }
}

interface ReservaSembrada {
  reservaId: string;
  viajeId: number;
  asiento: number;
  usuarioId: number;
  valor: number;
}

describe('Integración API de cancelaciones - POST /reservas/:id/cancelacion', () => {
  let pool: Pool;
  let app: Express;
  let rutaBaseId: number;
  let tokenCliente: string;
  let tokenOtroCliente: string;
  let tokenOperador: string;
  let clienteId: number;
  const viajesCreados: number[] = [];

  async function obtenerToken(email: string): Promise<string> {
    const res = await request(app)
      .post('/auth/login')
      .send({ email, clave: 'Clave123*' });
    expect(res.status).toBe(200);
    return res.body.token as string;
  }

  async function sembrarReserva(opciones?: {
    horasHastaSalida?: number;
    valor?: number;
    estadoReserva?: 'CONFIRMADA' | 'CANCELADA' | 'USADA' | 'PENDIENTE';
    estadoAsiento?: 'VENDIDO' | 'LIBRE' | 'BLOQUEADO';
    usuarioId?: number;
  }): Promise<ReservaSembrada> {
    const horas = opciones?.horasHastaSalida ?? 48;
    const valor = opciones?.valor ?? 95000;
    const estadoReserva = opciones?.estadoReserva ?? 'CONFIRMADA';
    const estadoAsiento = opciones?.estadoAsiento ?? 'VENDIDO';
    const usuarioId = opciones?.usuarioId ?? clienteId;
    const asiento = 1;

    const fechaSalida = new Date(Date.now() + horas * 3600 * 1000);
    const viajeRes = await pool.query(
      `INSERT INTO viajes (ruta_id, fecha_salida, bus, estado)
       VALUES ($1, $2, 'BUS-TEST', 'PROGRAMADO')
       RETURNING id`,
      [rutaBaseId, fechaSalida],
    );
    const viajeId = viajeRes.rows[0].id as number;
    viajesCreados.push(viajeId);

    await pool.query(
      `INSERT INTO asientos (viaje_id, numero, estado)
       VALUES ($1, $2, $3)`,
      [viajeId, asiento, estadoAsiento],
    );

    const reservaRes = await pool.query(
      `INSERT INTO reservas (usuario_id, viaje_id, asiento, valor, estado)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [usuarioId, viajeId, asiento, valor, estadoReserva],
    );

    return {
      reservaId: reservaRes.rows[0].id as string,
      viajeId,
      asiento,
      usuarioId,
      valor,
    };
  }

  async function consultarEstadoBD(reservaId: string, viajeId: number, asiento: number) {
    const [reserva, asientoDb, reembolsos, bonos] = await Promise.all([
      pool.query('SELECT estado FROM reservas WHERE id = $1', [reservaId]),
      pool.query('SELECT estado FROM asientos WHERE viaje_id = $1 AND numero = $2', [
        viajeId,
        asiento,
      ]),
      pool.query(
        'SELECT id, reserva_id, valor, estado, idempotency_key FROM reembolsos WHERE reserva_id = $1 ORDER BY id',
        [reservaId],
      ),
      pool.query(
        `SELECT id, usuario_id, reserva_id, valor, to_char(vence_en, 'YYYY-MM-DD') AS vence_en
         FROM bonos WHERE reserva_id = $1 ORDER BY id`,
        [reservaId],
      ),
    ]);

    return {
      estadoReserva: reserva.rows[0]?.estado as string | undefined,
      estadoAsiento: asientoDb.rows[0]?.estado as string | undefined,
      reembolsos: reembolsos.rows,
      bonos: bonos.rows,
    };
  }

  async function limpiarDatosDePrueba(): Promise<void> {
    if (!pool) return;
    await pool.query('TRUNCATE TABLE bonos, reembolsos, reservas RESTART IDENTITY CASCADE');
    if (viajesCreados.length > 0) {
      await pool.query('DELETE FROM asientos WHERE viaje_id = ANY($1::int[])', [viajesCreados]);
      await pool.query('DELETE FROM viajes WHERE id = ANY($1::int[])', [viajesCreados]);
      viajesCreados.length = 0;
    }
  }

  beforeAll(async () => {
    validarBaseDePruebas(TEST_DATABASE_URL);
    nock.disableNetConnect();
    nock.enableNetConnect(/^(127\.0\.0\.1|localhost)(:\d+)?$/);

    pool = crearPool(TEST_DATABASE_URL, 10);
    app = crearApp({
      pool,
      pagos: new HttpPagoGateway(PASARELA_URL, TIMEOUT_PASARELA_MS),
      reembolsos: new HttpPasarelaReembolsos(PASARELA_URL, TIMEOUT_PASARELA_MS),
      notificador: { enviarConfirmacion: async () => {} },
      jwtSecret: JWT_SECRET,
    });

    const usuarioRes = await pool.query(
      "SELECT id FROM usuarios WHERE email = 'regular@rutasegura.test'",
    );
    clienteId = usuarioRes.rows[0].id as number;

    const rutaRes = await pool.query('SELECT id FROM rutas ORDER BY id LIMIT 1');
    rutaBaseId = rutaRes.rows[0].id as number;

    tokenCliente = await obtenerToken('regular@rutasegura.test');
    tokenOtroCliente = await obtenerToken('estudiante@rutasegura.test');
    tokenOperador = await obtenerToken('operador@rutasegura.test');
  });

  beforeEach(async () => {
    nock.cleanAll();
    await limpiarDatosDePrueba();
  });

  afterEach(async () => {
    nock.abortPendingRequests();
    nock.cleanAll();
    await limpiarDatosDePrueba();
  });

  afterAll(async () => {
    nock.enableNetConnect();
    if (pool) await pool.end();
  });

  test('TC-01: cancelación exitosa con reembolso aprobado actualiza reserva, asiento y reembolso en BD', async () => {
    const reserva = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });
    const idempotencyKey = 'cancel-tc01-ok';

    const scope = nock(PASARELA_URL)
      .matchHeader('idempotency-key', idempotencyKey)
      .post('/reembolsos', { reservaId: reserva.reservaId, valor: 92000 })
      .reply(200, { estado: 'PAGADO' });

    const res = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      reservaId: reserva.reservaId,
      reembolso: { valor: 92000, estado: 'PAGADO' },
      bono: null,
    });
    expect(scope.isDone()).toBe(true);

    const bd = await consultarEstadoBD(reserva.reservaId, reserva.viajeId, reserva.asiento);
    expect(bd.estadoReserva).toBe('CANCELADA');
    expect(bd.estadoAsiento).toBe('LIBRE');
    expect(bd.reembolsos).toHaveLength(1);
    expect(bd.reembolsos[0]).toMatchObject({
      reserva_id: reserva.reservaId,
      valor: 92000,
      estado: 'PAGADO',
      idempotency_key: idempotencyKey,
    });
    expect(bd.bonos).toHaveLength(0);
  });

  test('TC-02: cancelar una reserva inexistente (UUID no registrado) responde 404 sin crear registros', async () => {
    const idInexistente = '00000000-0000-0000-0000-000000000000';

    const res = await request(app)
      .post(`/reservas/${idInexistente}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', 'cancel-tc02-404')
      .send({});

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Reserva no encontrada' });

    const reembolsos = await pool.query('SELECT count(*)::int AS total FROM reembolsos');
    const bonos = await pool.query('SELECT count(*)::int AS total FROM bonos');
    expect(reembolsos.rows[0].total).toBe(0);
    expect(bonos.rows[0].total).toBe(0);
  });

  test('TC-03: cancelar una reserva con ID de formato no-UUID responde 404 y no 500', async () => {
    const res = await request(app)
      .post('/reservas/reserva-que-no-existe/cancelacion')
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', 'cancel-tc03-no-uuid')
      .send({});

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Reserva no encontrada' });

    const reembolsos = await pool.query('SELECT count(*)::int AS total FROM reembolsos');
    expect(reembolsos.rows[0].total).toBe(0);
  });

  test('TC-04: cancelar una reserva de otro usuario responde 403 y mantiene intacta la BD', async () => {
    const reserva = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });

    const res = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenOtroCliente}`)
      .set('Idempotency-Key', 'cancel-tc04-403')
      .send({});

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'La reserva no pertenece al usuario' });

    const bd = await consultarEstadoBD(reserva.reservaId, reserva.viajeId, reserva.asiento);
    expect(bd.estadoReserva).toBe('CONFIRMADA');
    expect(bd.estadoAsiento).toBe('VENDIDO');
    expect(bd.reembolsos).toHaveLength(0);
    expect(bd.bonos).toHaveLength(0);
  });

  test('TC-05: token JWT ausente o inválido responde 401 sin modificar la reserva ni el asiento', async () => {
    const reserva = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });

    const resSinToken = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Idempotency-Key', 'cancel-tc05-sin-token')
      .send({});

    expect(resSinToken.status).toBe(401);
    expect(resSinToken.body).toEqual({ error: 'Token requerido' });

    const resTokenInvalido = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', 'Bearer token.jwt.invalido')
      .set('Idempotency-Key', 'cancel-tc05-token-invalido')
      .send({});

    expect(resTokenInvalido.status).toBe(401);
    expect(resTokenInvalido.body).toEqual({ error: 'Token inválido o vencido' });

    const bd = await consultarEstadoBD(reserva.reservaId, reserva.viajeId, reserva.asiento);
    expect(bd.estadoReserva).toBe('CONFIRMADA');
    expect(bd.estadoAsiento).toBe('VENDIDO');
    expect(bd.reembolsos).toHaveLength(0);
    expect(bd.bonos).toHaveLength(0);
  });

  test('TC-06: solicitud sin cabecera Idempotency-Key o vacía responde 400 sin alterar la BD', async () => {
    const reserva = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });

    const res = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Falta la cabecera Idempotency-Key' });

    const resEspacios = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', '   ')
      .send({});

    expect(resEspacios.status).toBe(400);
    expect(resEspacios.body).toEqual({ error: 'Falta la cabecera Idempotency-Key' });

    const bd = await consultarEstadoBD(reserva.reservaId, reserva.viajeId, reserva.asiento);
    expect(bd.estadoReserva).toBe('CONFIRMADA');
    expect(bd.estadoAsiento).toBe('VENDIDO');
    expect(bd.reembolsos).toHaveLength(0);
    expect(bd.bonos).toHaveLength(0);
  });

  test('TC-07: rechazo de la pasarela (HTTP 422) deja la reserva CANCELADA, asiento LIBRE y reembolso PENDIENTE', async () => {
    const reserva = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });
    const idempotencyKey = 'cancel-tc07-rechazo';

    const scope = nock(PASARELA_URL)
      .post('/reembolsos', { reservaId: reserva.reservaId, valor: 92000 })
      .reply(422, { error: 'Reembolso rechazado' });

    const res = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      reservaId: reserva.reservaId,
      reembolso: { valor: 92000, estado: 'PENDIENTE' },
      bono: null,
    });
    expect(scope.isDone()).toBe(true);

    const bd = await consultarEstadoBD(reserva.reservaId, reserva.viajeId, reserva.asiento);
    expect(bd.estadoReserva).toBe('CANCELADA');
    expect(bd.estadoAsiento).toBe('LIBRE');
    expect(bd.reembolsos).toHaveLength(1);
    expect(bd.reembolsos[0].estado).toBe('PENDIENTE');
    expect(bd.bonos).toHaveLength(0);
  });

  test('TC-08: error HTTP 500 de la pasarela deja el reembolso en estado PENDIENTE y el asiento LIBRE', async () => {
    const reserva = await sembrarReserva({ horasHastaSalida: 10, valor: 80000 });
    const idempotencyKey = 'cancel-tc08-500';

    const scope = nock(PASARELA_URL)
      .post('/reembolsos', { reservaId: reserva.reservaId, valor: 40000 })
      .reply(500, { error: 'Error interno de la pasarela' });

    const res = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      reservaId: reserva.reservaId,
      reembolso: { valor: 40000, estado: 'PENDIENTE' },
      bono: null,
    });
    expect(scope.isDone()).toBe(true);

    const bd = await consultarEstadoBD(reserva.reservaId, reserva.viajeId, reserva.asiento);
    expect(bd.estadoReserva).toBe('CANCELADA');
    expect(bd.estadoAsiento).toBe('LIBRE');
    expect(bd.reembolsos).toHaveLength(1);
    expect(bd.reembolsos[0]).toMatchObject({
      valor: 40000,
      estado: 'PENDIENTE',
      idempotency_key: idempotencyKey,
    });
    expect(bd.bonos).toHaveLength(0);
  });

  test(
    'TC-09: timeout de la pasarela (> 5 s) deja el reembolso en PENDIENTE sin bloquear la cancelación',
    async () => {
      const reserva = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });
      const idempotencyKey = 'cancel-tc09-timeout';

      const scope = nock(PASARELA_URL)
        .post('/reembolsos', { reservaId: reserva.reservaId, valor: 92000 })
        .delayConnection(5500)
        .reply(200, { estado: 'PAGADO' });

      const res = await request(app)
        .post(`/reservas/${reserva.reservaId}/cancelacion`)
        .set('Authorization', `Bearer ${tokenCliente}`)
        .set('Idempotency-Key', idempotencyKey)
        .send({});

      expect(res.status).toBe(200);
      expect(scope.isDone()).toBe(true);
      expect(res.body).toEqual({
        reservaId: reserva.reservaId,
        reembolso: { valor: 92000, estado: 'PENDIENTE' },
        bono: null,
      });

      const bd = await consultarEstadoBD(reserva.reservaId, reserva.viajeId, reserva.asiento);
      expect(bd.estadoReserva).toBe('CANCELADA');
      expect(bd.estadoAsiento).toBe('LIBRE');
      expect(bd.reembolsos).toHaveLength(1);
      expect(bd.reembolsos[0].estado).toBe('PENDIENTE');
      expect(bd.bonos).toHaveLength(0);
    },
    15000,
  );

  test('TC-10: cancelación por la empresa (operador) genera bono en BD mediante GeneradorBonos', async () => {
    const reserva = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });
    const idempotencyKey = 'cancel-tc10-empresa-bono';

    // Un cliente regular no puede marcar porEmpresa = true
    const resCliente = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', 'cancel-tc10-cliente-prohibido')
      .send({ porEmpresa: true });
    expect(resCliente.status).toBe(403);

    const scope = nock(PASARELA_URL)
      .post('/reembolsos', { reservaId: reserva.reservaId, valor: 92000 })
      .reply(200, { estado: 'PAGADO' });

    const res = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenOperador}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({ porEmpresa: true });

    expect(res.status).toBe(200);
    expect(scope.isDone()).toBe(true);
    expect(res.body.reservaId).toBe(reserva.reservaId);
    expect(res.body.reembolso).toEqual({ valor: 92000, estado: 'PAGADO' });
    expect(res.body.bono).not.toBeNull();
    expect(res.body.bono.valor).toBe(19000);
    expect(res.body.bono.venceEn).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const bd = await consultarEstadoBD(reserva.reservaId, reserva.viajeId, reserva.asiento);
    expect(bd.estadoReserva).toBe('CANCELADA');
    expect(bd.estadoAsiento).toBe('LIBRE');
    expect(bd.reembolsos).toHaveLength(1);
    expect(bd.reembolsos[0].estado).toBe('PAGADO');
    expect(bd.bonos).toHaveLength(1);
    expect(bd.bonos[0]).toMatchObject({
      usuario_id: reserva.usuarioId,
      reserva_id: reserva.reservaId,
      valor: 19000,
      vence_en: res.body.bono.venceEn,
    });
  });

  test('TC-11: repetir la solicitud con la misma Idempotency-Key tras fallo previo o con bono mantiene consistencia', async () => {
    // Subcaso A: reintento después de fallo 500 de la pasarela (reembolso en PENDIENTE)
    const reservaFallo = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });
    const keyFallo = 'cancel-tc11-reintento-fallo';

    const scopeFallo = nock(PASARELA_URL)
      .post('/reembolsos', { reservaId: reservaFallo.reservaId, valor: 92000 })
      .reply(500, { error: 'Fallo temporal' });

    const primera = await request(app)
      .post(`/reservas/${reservaFallo.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', keyFallo)
      .send({});

    const segunda = await request(app)
      .post(`/reservas/${reservaFallo.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', keyFallo)
      .send({});

    expect(primera.status).toBe(200);
    expect(segunda.status).toBe(200);
    expect(segunda.body).toEqual(primera.body);
    expect(scopeFallo.isDone()).toBe(true);

    const bdFallo = await consultarEstadoBD(
      reservaFallo.reservaId,
      reservaFallo.viajeId,
      reservaFallo.asiento,
    );
    expect(bdFallo.estadoReserva).toBe('CANCELADA');
    expect(bdFallo.estadoAsiento).toBe('LIBRE');
    expect(bdFallo.reembolsos).toHaveLength(1);
    expect(bdFallo.reembolsos[0].estado).toBe('PENDIENTE');

    // Subcaso B: reintento idempotente de una cancelación con bono devuelve el mismo bono sin duplicarlo
    const reservaBono = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });
    const keyBono = 'cancel-tc11-reintento-bono';

    nock(PASARELA_URL)
      .post('/reembolsos', { reservaId: reservaBono.reservaId, valor: 92000 })
      .reply(200, { estado: 'PAGADO' });

    const primeraBono = await request(app)
      .post(`/reservas/${reservaBono.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenOperador}`)
      .set('Idempotency-Key', keyBono)
      .send({ porEmpresa: true });

    const segundaBono = await request(app)
      .post(`/reservas/${reservaBono.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenOperador}`)
      .set('Idempotency-Key', keyBono)
      .send({ porEmpresa: true });

    expect(primeraBono.status).toBe(200);
    expect(segundaBono.status).toBe(200);
    expect(segundaBono.body).toEqual(primeraBono.body);
    expect(segundaBono.body.bono).not.toBeNull();

    const bdBono = await consultarEstadoBD(
      reservaBono.reservaId,
      reservaBono.viajeId,
      reservaBono.asiento,
    );
    expect(bdBono.reembolsos).toHaveLength(1);
    expect(bdBono.bonos).toHaveLength(1);
  });

  test('TC-12: dos solicitudes simultáneas con la misma Idempotency-Key generan un único reembolso', async () => {
    const reserva = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });
    const idempotencyKey = 'cancel-tc12-concurrencia';
    let llamadasPasarela = 0;

    nock(PASARELA_URL)
      .post('/reembolsos', { reservaId: reserva.reservaId, valor: 92000 })
      .times(2)
      .delay(100)
      .reply(() => {
        llamadasPasarela += 1;
        return [200, { estado: 'PAGADO' }];
      });

    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/reservas/${reserva.reservaId}/cancelacion`)
        .set('Authorization', `Bearer ${tokenCliente}`)
        .set('Idempotency-Key', idempotencyKey)
        .send({}),
      request(app)
        .post(`/reservas/${reserva.reservaId}/cancelacion`)
        .set('Authorization', `Bearer ${tokenCliente}`)
        .set('Idempotency-Key', idempotencyKey)
        .send({}),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res1.body.reservaId).toBe(reserva.reservaId);
    expect(res2.body.reservaId).toBe(reserva.reservaId);
    expect(res1.body.reembolso.valor).toBe(92000);
    expect(res2.body.reembolso.valor).toBe(92000);

    const bd = await consultarEstadoBD(reserva.reservaId, reserva.viajeId, reserva.asiento);
    expect(bd.estadoReserva).toBe('CANCELADA');
    expect(bd.estadoAsiento).toBe('LIBRE');
    expect(bd.reembolsos).toHaveLength(1);
    expect(bd.bonos).toHaveLength(0);
    expect(llamadasPasarela).toBe(1);
  });

  test('TC-13: intentar cancelar una reserva ya CANCELADA con una nueva Idempotency-Key responde 409 sin duplicar reembolsos', async () => {
    const reserva = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });

    nock(PASARELA_URL)
      .post('/reembolsos', { reservaId: reserva.reservaId, valor: 92000 })
      .reply(200, { estado: 'PAGADO' });

    const primera = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', 'cancel-tc13-primera')
      .send({});
    expect(primera.status).toBe(200);

    // Simula que otro pasajero ya compró el asiento liberado
    await pool.query(
      "UPDATE asientos SET estado = 'VENDIDO' WHERE viaje_id = $1 AND numero = $2",
      [reserva.viajeId, reserva.asiento],
    );

    const segunda = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', 'cancel-tc13-segunda-llave')
      .send({});

    expect(segunda.status).toBe(409);

    const bd = await consultarEstadoBD(reserva.reservaId, reserva.viajeId, reserva.asiento);
    expect(bd.estadoReserva).toBe('CANCELADA');
    expect(bd.estadoAsiento).toBe('VENDIDO');
    expect(bd.reembolsos).toHaveLength(1);
  });

  test('TC-14: reutilizar Idempotency-Key en usuario ajeno responde 403 y en otra reserva responde 409', async () => {
    const reserva = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });
    const otraReserva = await sembrarReserva({ horasHastaSalida: 48, valor: 95000 });
    const idempotencyKey = 'cancel-tc14-llave-ajena';

    nock(PASARELA_URL)
      .post('/reembolsos', { reservaId: reserva.reservaId, valor: 92000 })
      .reply(200, { estado: 'PAGADO' });

    const propia = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({});
    expect(propia.status).toBe(200);

    const ajena = await request(app)
      .post(`/reservas/${reserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenOtroCliente}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({});

    expect(ajena.status).toBe(403);
    expect(ajena.body).toEqual({ error: 'La reserva no pertenece al usuario' });

    const otra = await request(app)
      .post(`/reservas/${otraReserva.reservaId}/cancelacion`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({});

    expect(otra.status).toBe(409);
    const bdOtra = await consultarEstadoBD(
      otraReserva.reservaId,
      otraReserva.viajeId,
      otraReserva.asiento,
    );
    expect(bdOtra.estadoReserva).toBe('CONFIRMADA');
    expect(bdOtra.estadoAsiento).toBe('VENDIDO');
    expect(bdOtra.reembolsos).toHaveLength(0);
  });
});
