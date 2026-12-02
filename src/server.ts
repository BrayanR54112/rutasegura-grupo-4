import { crearApp } from './app';
import { config } from './config';
import { crearPool } from './db';
import { ConsolaNotificador } from './integraciones/notificador';
import { HttpPagoGateway } from './integraciones/pagoGateway';
import { HttpPasarelaReembolsos } from './integraciones/pasarelaReembolsos';

const app = crearApp({
  pool: crearPool(),
  pagos: new HttpPagoGateway(config.pagosUrl, config.timeoutPagoMs),
  reembolsos: new HttpPasarelaReembolsos(config.pagosUrl, config.timeoutPagoMs),
  notificador: new ConsolaNotificador(),
  jwtSecret: config.jwtSecret,
});

app.listen(config.puerto, () => {
  console.log(`RutaSegura API escuchando en http://localhost:${config.puerto}`);
});
