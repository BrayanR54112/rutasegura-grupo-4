// Pasarela de pagos y reembolsos simulada (sin dependencias). Uso: node pasarela-mock/server.js
//
// POST /pagos       { reservaId, valor, tarjeta }  →  200 { resultado: "APROBADO" | "RECHAZADO" }
// POST /reembolsos  { reservaId, valor }           →  200 { estado: "PAGADO" }   (cabecera Idempotency-Key)
// GET  /_registro                                  →  solicitudes recibidas (evidencia para las pruebas)
// DELETE /_registro                                →  limpia el registro
// GET  /salud
//
// Comportamiento:
//   Tarjetas de prueba:  4111111111111111 aprobada · 4000000000000002 rechazada
//                        4000000000000119 sin respuesta (8 s) · 4000000000000127 error 500
//   Cualquier otra tarjeta se aprueba.
//   La cabecera X-Simular (aprobado | rechazado | timeout | error) fuerza el resultado de /pagos o /reembolsos.
//   Variables de entorno: PORT (4000), LATENCIA_MS (150), MODO_REEMBOLSO (aprobado)
const http = require('node:http');

const PUERTO = Number(process.env.PORT || 4000);
const LATENCIA_MS = Number(process.env.LATENCIA_MS || 150);
const MODO_REEMBOLSO = process.env.MODO_REEMBOLSO || 'aprobado';
const TARJETAS = {
  '4111111111111111': 'aprobado',
  '4000000000000002': 'rechazado',
  '4000000000000119': 'timeout',
  '4000000000000127': 'error',
};

const registro = [];
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const latencia = () => Math.round(LATENCIA_MS * (0.5 + Math.random()));

function responder(res, status, cuerpo) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(cuerpo));
}

function leerCuerpo(req) {
  return new Promise((resolve) => {
    let crudo = '';
    req.on('data', (p) => { crudo += p; });
    req.on('end', () => {
      try { resolve(crudo ? JSON.parse(crudo) : {}); } catch { resolve({}); }
    });
  });
}

async function procesar(modo, res, exito, rechazo) {
  if (modo === 'timeout') { await esperar(8000); return responder(res, 504, { error: 'timeout' }); }
  await esperar(latencia());
  if (modo === 'error') return responder(res, 500, { error: 'Error interno de la pasarela' });
  if (modo === 'rechazado') return rechazo();
  return exito();
}

const servidor = http.createServer(async (req, res) => {
  const ruta = new URL(req.url, 'http://localhost').pathname;
  try {
    if (req.method === 'GET' && ruta === '/salud') return responder(res, 200, { estado: 'ok' });
    if (req.method === 'GET' && ruta === '/_registro') return responder(res, 200, registro);
    if (req.method === 'DELETE' && ruta === '/_registro') { registro.length = 0; return responder(res, 204, {}); }

    if (req.method === 'POST' && ruta === '/pagos') {
      const cuerpo = await leerCuerpo(req);
      const modo = req.headers['x-simular'] || TARJETAS[cuerpo.tarjeta] || 'aprobado';
      registro.push({ tipo: 'pago', modo, reservaId: cuerpo.reservaId, valor: cuerpo.valor, en: new Date().toISOString() });
      return procesar(modo, res,
        () => responder(res, 200, { resultado: 'APROBADO' }),
        () => responder(res, 200, { resultado: 'RECHAZADO' }));
    }

    if (req.method === 'POST' && ruta === '/reembolsos') {
      const cuerpo = await leerCuerpo(req);
      const modo = req.headers['x-simular'] || MODO_REEMBOLSO;
      registro.push({
        tipo: 'reembolso', modo, reservaId: cuerpo.reservaId, valor: cuerpo.valor,
        idempotencyKey: req.headers['idempotency-key'] || null, en: new Date().toISOString(),
      });
      return procesar(modo, res,
        () => responder(res, 200, { estado: 'PAGADO' }),
        () => responder(res, 422, { error: 'Reembolso rechazado' }));
    }

    responder(res, 404, { error: 'Ruta no encontrada' });
  } catch (e) {
    responder(res, 500, { error: String(e) });
  }
});

servidor.listen(PUERTO, () => console.log(`Pasarela simulada en http://localhost:${PUERTO}`));
