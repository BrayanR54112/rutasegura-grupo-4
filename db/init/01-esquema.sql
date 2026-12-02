DROP TABLE IF EXISTS bonos, reembolsos, reservas, asientos, viajes, rutas, usuarios CASCADE;

CREATE TABLE usuarios (
  id               SERIAL PRIMARY KEY,
  email            TEXT NOT NULL UNIQUE,
  clave            TEXT NOT NULL,
  nombre           TEXT NOT NULL,
  tipo             TEXT NOT NULL CHECK (tipo IN ('REGULAR', 'ESTUDIANTE', 'ADULTO_MAYOR', 'FRECUENTE')),
  fecha_nacimiento DATE NOT NULL,
  rol              TEXT NOT NULL DEFAULT 'CLIENTE' CHECK (rol IN ('CLIENTE', 'OPERADOR'))
);

CREATE TABLE rutas (
  id          SERIAL PRIMARY KEY,
  origen      TEXT NOT NULL,
  destino     TEXT NOT NULL,
  tarifa_base INTEGER NOT NULL CHECK (tarifa_base > 0)
);

CREATE TABLE viajes (
  id           SERIAL PRIMARY KEY,
  ruta_id      INTEGER NOT NULL REFERENCES rutas(id),
  fecha_salida TIMESTAMPTZ NOT NULL,
  bus          TEXT NOT NULL,
  estado       TEXT NOT NULL DEFAULT 'PROGRAMADO' CHECK (estado IN ('PROGRAMADO', 'CANCELADO', 'FINALIZADO'))
);

CREATE TABLE asientos (
  viaje_id        INTEGER NOT NULL REFERENCES viajes(id),
  numero          INTEGER NOT NULL,
  estado          TEXT NOT NULL DEFAULT 'LIBRE' CHECK (estado IN ('LIBRE', 'BLOQUEADO', 'VENDIDO')),
  bloqueado_hasta TIMESTAMPTZ,
  PRIMARY KEY (viaje_id, numero)
);

CREATE TABLE reservas (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  viaje_id   INTEGER NOT NULL,
  asiento    INTEGER NOT NULL,
  valor      INTEGER NOT NULL,
  cupon      TEXT,
  estado     TEXT NOT NULL CHECK (estado IN ('PENDIENTE', 'CONFIRMADA', 'RECHAZADA', 'EN_VERIFICACION', 'CANCELADA', 'USADA')),
  creada_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (viaje_id, asiento) REFERENCES asientos(viaje_id, numero)
);

CREATE TABLE reembolsos (
  id              SERIAL PRIMARY KEY,
  reserva_id      UUID NOT NULL UNIQUE REFERENCES reservas(id),
  valor           INTEGER NOT NULL,
  estado          TEXT NOT NULL CHECK (estado IN ('SOLICITADO', 'PAGADO', 'PENDIENTE')),
  idempotency_key TEXT NOT NULL UNIQUE,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE bonos (
  id         SERIAL PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  reserva_id UUID NOT NULL UNIQUE REFERENCES reservas(id),
  valor      INTEGER NOT NULL,
  vence_en   DATE NOT NULL,
  creado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);
