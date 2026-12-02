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

---

## Grupo 4 · Pruebas de integración de la API de cancelación

- **Integrantes:** Brayan Rivera y Juan José Pulido
- **Rama de trabajo:** `feature/grupo-4-integracion-cancelaciones`
- **Endpoint bajo prueba:** `POST /reservas/:id/cancelacion`
- **Suite implementada:** `tests/cancelacion.integracion.test.ts` (14 casos de integración)
- **Informes:** `docs/Informe_Grupo4_Integracion_Cancelaciones.pdf` y `docs/Informe_Grupo4_Integracion_Cancelaciones.docx`

### 1. Requisitos e instalación

- Node.js 20 o superior
- npm 10 o superior
- Docker Desktop o Docker Engine con Docker Compose v2

Instale las dependencias del proyecto desde la raíz del repositorio:

```bash
npm install
```

### 2. Variables de entorno

El proyecto incluye `.env.example` como plantilla (no suba archivos `.env` con credenciales al repositorio). Las variables relevantes son:

| Variable | Valor por defecto | Uso |
|---|---|---|
| `DATABASE_URL` | `postgres://ruta:ruta@localhost:5432/rutasegura` | Base principal de la API y del script `db:reset` |
| `TEST_DATABASE_URL` | `postgres://ruta:ruta@localhost:5432/rutasegura_test` | Base exclusiva usada por la suite de integración |
| `PAGOS_URL` | `http://localhost:4000` | URL de la pasarela externa en ejecución normal |
| `TIMEOUT_PAGO_MS` | `5000` | Tiempo máximo de espera (ms) hacia la pasarela |
| `JWT_SECRET` | `cambiar-en-produccion` | Secreto para firmar y verificar tokens JWT |

> La suite de integración valida automáticamente que el nombre de la base en `TEST_DATABASE_URL` termine en `_test`. Si se intenta ejecutar contra `rutasegura` u otra base sin sufijo `_test`, la ejecución se bloquea antes de abrir conexiones.

### 3. Levantar Docker y preparar PostgreSQL (`rutasegura_test`)

1. Inicie el contenedor de PostgreSQL (o toda la pila si desea levantar también la API y la pasarela):

   ```bash
   docker compose up -d --wait db
   ```

   Para levantar todos los servicios (base de datos, pasarela simulada y API):

   ```bash
   docker compose up -d --build
   ```

2. Cargue el esquema (incluidas las restricciones `UNIQUE` de `reembolsos` y `bonos`) y los datos iniciales en la base de pruebas `rutasegura_test`:

   **Linux / macOS (Bash):**
   ```bash
   DATABASE_URL=postgres://ruta:ruta@localhost:5432/rutasegura_test npm run db:reset
   ```

   **Windows (PowerShell):**
   ```powershell
   $env:DATABASE_URL="postgres://ruta:ruta@localhost:5432/rutasegura_test"
   npm run db:reset
   ```

### 4. Ejecutar las pruebas de integración

Ejecutar toda la suite del proyecto:

```bash
npm test
```

Ejecutar únicamente la suite de integración de cancelaciones con detalle por caso:

```bash
npx jest tests/cancelacion.integracion.test.ts --verbose
```

Ejecutar una prueba individual (por ejemplo, el caso de concurrencia e idempotencia `TC-12`):

```bash
npx jest tests/cancelacion.integracion.test.ts -t "TC-12" --verbose
```

Verificar independencia de orden ejecutando los casos en orden aleatorio:

```bash
npx jest tests/cancelacion.integracion.test.ts --randomize --verbose
```

Ejecutar con reporte de cobertura:

```bash
npx jest tests/cancelacion.integracion.test.ts --coverage
```

### 5. Interpretación de los resultados

- Cada caso (`TC-01` a `TC-14`) siembra su propio viaje, asiento y reserva en `rutasegura_test`, ejecuta la API real en proceso con `Supertest` sobre `crearApp(...)`, intercepta las llamadas HTTP hacia la pasarela externa con `nock` y limpia sus datos en `beforeEach` y `afterEach`.
- **Resultados HTTP `200` con `reembolso.estado: "PAGADO"`** (`TC-01`, `TC-10`): indican que la transacción de PostgreSQL liberó el asiento (`LIBRE`), marcó la reserva como `CANCELADA`, registró el reembolso y la pasarela aprobó el pago (además de generar el registro en `bonos` cuando `porEmpresa: true`).
- **Resultados HTTP `200` con `reembolso.estado: "PENDIENTE"`** (`TC-07`, `TC-08`, `TC-09`): confirman que, ante rechazo (`422`), error `500` o timeout de `5 s` en la pasarela externa, la cancelación queda registrada en base de datos, el asiento pasa a `LIBRE` y el reembolso permanece en `PENDIENTE` para reintento posterior sin perder la operación.
- **Resultados `400`, `401`, `403`, `404` y `409`** (`TC-02` a `TC-06`, `TC-13`, `TC-14`): verifican validaciones de cabecera `Idempotency-Key`, autenticación JWT, autorización por propietario/rol, manejo de IDs inexistentes o no-UUID y rechazo de re-cancelaciones sobre reservas ya canceladas.
- **Concurrencia e idempotencia (`TC-11`, `TC-12`)**: confirman que tanto en reintentos secuenciales como en dos solicitudes simultáneas con la misma `Idempotency-Key`, PostgreSQL conserva exactamente **1** registro en `reembolsos`, la pasarela recibe **1** única llamada HTTP y el bono (si existe) se devuelve de forma consistente sin duplicarse.
