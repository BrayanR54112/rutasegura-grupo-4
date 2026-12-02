# RutaSegura · Código base del taller de pruebas (ASCAS12)

RutaSegura es una plataforma de venta de tiquetes de bus intermunicipal. Este repositorio es el **sistema bajo prueba** común para todos los grupos del taller. Ustedes **no tienen que construir la aplicación**: deben probarla según el enunciado que les correspondió.

> El código puede contener defectos. Encontrarlos, documentarlos y demostrarlos con pruebas es parte del trabajo.

## Requisitos

- Node.js 20 o superior
- Docker y Docker Compose
- [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) (solo grupos de carga y estrés)

## Puesta en marcha

```bash
npm install
docker compose up -d --build      # base de datos, pasarela simulada y API
curl http://localhost:3000/salud  # {"estado":"ok"}
```

| Servicio | URL | Descripción |
|---|---|---|
| API | http://localhost:3000 | Express + TypeScript |
| Pasarela simulada | http://localhost:4000 | Pagos y reembolsos de mentiras, sin dependencias |
| PostgreSQL | localhost:5432 | Usuario `ruta`, clave `ruta`, bases `rutasegura` y `rutasegura_test` |

Para desarrollar con recarga automática fuera de Docker: `docker compose up -d db pasarela` y luego `npm run dev`.

Las fechas de los viajes se generan desde el día en que se crea la base hasta 60 días después. Si pasa el tiempo y ya no hay viajes futuros, recree los datos con `npm run db:reset`.

## Estructura

```
src/
  dominio/          Lógica pura: tarifas.ts, reembolsos.ts, edad.ts
  repositorios/     Acceso a datos: asientosRepo.ts, reservasRepo.ts
  servicios/        Flujos de negocio: reservaService.ts, cancelacionService.ts
  integraciones/    Pasarela de pagos, pasarela de reembolsos, notificador, bonos
  rutas/            Endpoints de Express
  app.ts            crearApp(dependencias): arma la aplicación (útil para Supertest)
  server.ts         Arranque real con las dependencias HTTP
db/init/            Esquema y datos de ejemplo
pasarela-mock/      Pasarela simulada
tests/              Aquí van sus pruebas de Jest
k6/                 Aquí van sus scripts de k6 (incluye humo.js)
```

## API

| Método | Ruta | Autenticación | Descripción |
|---|---|---|---|
| POST | `/auth/login` | No | `{ email, clave }` → `{ token }` |
| GET | `/viajes?origen=&destino=&fecha=AAAA-MM-DD` | No | Viajes del día con asientos libres |
| GET | `/viajes/{id}/asientos` | No | Mapa de asientos del viaje |
| POST | `/reservas` | Bearer | `{ viajeId, asiento, tarjeta, cupon? }` → `201 { reservaId, estado, valor }` |
| GET | `/reservas/{id}` | Bearer | Detalle de la reserva |
| POST | `/reservas/{id}/cancelacion` | Bearer | Cabecera `Idempotency-Key` obligatoria. Cuerpo `{ porEmpresa? }` (solo operador) |

Ejemplo rápido:

```bash
TOKEN=$(curl -s -X POST localhost:3000/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"regular@rutasegura.test","clave":"Clave123*"}' | sed 's/.*"token":"\([^"]*\)".*/\1/')

# Use una fecha futura dentro de los próximos 60 días
curl "localhost:3000/viajes?origen=Medell%C3%ADn&destino=Bogot%C3%A1&fecha=2026-12-20"

# viajeId: tome un id de la respuesta anterior
curl -X POST localhost:3000/reservas -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"viajeId": 20, "asiento": 5, "tarjeta": "4111111111111111"}'
```

### Datos de prueba

**Usuarios** (clave de todos: `Clave123*`):

| Correo | Tipo | Rol |
|---|---|---|
| regular@rutasegura.test | REGULAR | CLIENTE |
| estudiante@rutasegura.test | ESTUDIANTE | CLIENTE |
| adulto.mayor@rutasegura.test | ADULTO_MAYOR | CLIENTE |
| frecuente@rutasegura.test | FRECUENTE | CLIENTE |
| operador@rutasegura.test | REGULAR | OPERADOR |
| usuario1@rutasegura.test … usuario1000@rutasegura.test | variado | CLIENTE |

**Rutas** (ambos sentidos): Medellín–Bogotá, Medellín–Cali, Medellín–Cartagena, Medellín–Manizales, Medellín–Pereira, Bogotá–Cali, Bogotá–Bucaramanga, Bogotá–Pereira, Cali–Pereira, Cartagena–Santa Marta. Ocho salidas diarias (5, 7, 9, 11, 13, 15, 18 y 21 h) y 40 asientos por viaje.

**Tarjetas de la pasarela simulada**:

| Tarjeta | Resultado |
|---|---|
| 4111111111111111 | Aprobada |
| 4000000000000002 | Rechazada |
| 4000000000000119 | No responde (8 s) |
| 4000000000000127 | Error 500 |
| Cualquier otra | Aprobada |

La cabecera `X-Simular: aprobado | rechazado | timeout | error` fuerza el resultado de `/pagos` y `/reembolsos`. `GET http://localhost:4000/_registro` muestra las solicitudes que recibió la pasarela (sirve como evidencia) y `DELETE /_registro` lo limpia.

## Pruebas

```bash
npm test            # ejecuta tests/**/*.test.ts
npm run test:cov    # con reporte de cobertura en coverage/
```

### Pruebas unitarias

Las funciones de `src/dominio` son puras: no necesitan base de datos ni red. Impórtenlas directamente (vea `tests/ejemplo.test.ts`).

### Pruebas de integración

1. Prepare la base de pruebas (una sola vez, o cada vez que quiera dejarla limpia):
   ```bash
   DATABASE_URL=postgres://ruta:ruta@localhost:5432/rutasegura_test npm run db:reset
   ```
2. Arme la aplicación con `crearApp` y reemplace las dependencias que necesite simular:
   ```ts
   import request from 'supertest';
   import { crearApp } from '../src/app';
   import { crearPool } from '../src/db';
   import { HttpPagoGateway } from '../src/integraciones/pagoGateway';
   import { HttpPasarelaReembolsos } from '../src/integraciones/pasarelaReembolsos';

   const pool = crearPool('postgres://ruta:ruta@localhost:5432/rutasegura_test');
   const app = crearApp({
     pool,
     pagos: new HttpPagoGateway('http://pasarela.test', 5000),            // interceptada con nock
     reembolsos: new HttpPasarelaReembolsos('http://pasarela.test', 5000),
     notificador: { enviarConfirmacion: async () => {} },
     jwtSecret: 'pruebas',
   });
   afterAll(() => pool.end());
   ```
   Los clientes HTTP usan `node:http`, así que `nock` (incluido en las dependencias) o `msw` pueden interceptarlos. También pueden usar `ReservaService` o `CancelacionService` directamente, sin pasar por HTTP.

### Pruebas de carga y estrés

- Ejecuten siempre contra la API en Docker: tiene un límite fijo de **1 CPU y 512 MB** para que los resultados sean comparables entre equipos. Anoten además las características de su equipo.
- Verifiquen primero que todo funciona con `k6 run k6/humo.js`.
- Usen fechas futuras en las búsquedas y en las reservas.
- Para las compras, cada usuario virtual debe iniciar sesión (`usuario1` … `usuario1000`) y escoger viaje y asiento distintos; si no, la mayoría de las respuestas serán 409.
- Variables útiles para experimentar: `DB_POOL_MAX` (tamaño del pool, por defecto 10) y `LATENCIA_MS` de la pasarela (por defecto 150). Si las cambian, repórtenlo.
- Después de cada ejecución pueden revisar la integridad de los datos con SQL, por ejemplo:
  ```bash
  docker compose exec db psql -U ruta -d rutasegura
  ```

## Reglas del taller

- No modifiquen `src/` salvo para corregir defectos que hayan documentado, y solo si su enunciado lo pide.
- Las pruebas deben poder ejecutarse con los comandos de este README (o los que ustedes documenten en su propio README).
