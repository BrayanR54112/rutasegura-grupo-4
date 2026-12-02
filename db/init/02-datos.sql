-- Datos de ejemplo. Las fechas de los viajes son relativas al día en que se carga la base
-- (desde hoy hasta 60 días adelante). Si pasan varias semanas, ejecute: npm run db:reset

-- Usuarios con nombre conocido (clave de todos: Clave123*)
INSERT INTO usuarios (email, clave, nombre, tipo, fecha_nacimiento, rol) VALUES
  ('regular@rutasegura.test',      'Clave123*', 'Laura Regular',      'REGULAR',      '1990-05-10', 'CLIENTE'),
  ('estudiante@rutasegura.test',   'Clave123*', 'Andrés Estudiante',  'ESTUDIANTE',   '2004-03-15', 'CLIENTE'),
  ('adulto.mayor@rutasegura.test', 'Clave123*', 'Gloria Adulta',      'ADULTO_MAYOR', '1958-08-20', 'CLIENTE'),
  ('frecuente@rutasegura.test',    'Clave123*', 'Carlos Frecuente',   'FRECUENTE',    '1985-11-02', 'CLIENTE'),
  ('operador@rutasegura.test',     'Clave123*', 'Operador RutaSegura','REGULAR',      '1980-01-01', 'OPERADOR');

-- 1.000 usuarios para pruebas de carga y estrés: usuario1@rutasegura.test ... usuario1000@rutasegura.test
INSERT INTO usuarios (email, clave, nombre, tipo, fecha_nacimiento)
SELECT 'usuario' || i || '@rutasegura.test',
       'Clave123*',
       'Usuario ' || i,
       (ARRAY['REGULAR', 'ESTUDIANTE', 'ADULTO_MAYOR', 'FRECUENTE'])[1 + i % 4],
       DATE '1950-01-01' + ((i * 373) % 25000)
FROM generate_series(1, 1000) AS i;

-- 20 rutas (10 pares en ambos sentidos)
INSERT INTO rutas (origen, destino, tarifa_base)
SELECT o, d, t FROM (VALUES
  ('Medellín', 'Bogotá',      95000),
  ('Medellín', 'Cali',        88000),
  ('Medellín', 'Cartagena',  140000),
  ('Medellín', 'Manizales',   55000),
  ('Medellín', 'Pereira',     62000),
  ('Bogotá',   'Cali',        92000),
  ('Bogotá',   'Bucaramanga', 78000),
  ('Bogotá',   'Pereira',     70000),
  ('Cali',     'Pereira',     45000),
  ('Cartagena','Santa Marta', 38000)
) AS r(a, b, t)
CROSS JOIN LATERAL (VALUES (a, b), (b, a)) AS s(o, d);

-- 8 salidas diarias por ruta durante 61 días (hora de Colombia)
INSERT INTO viajes (ruta_id, fecha_salida, bus)
SELECT r.id,
       ((current_date + d)::timestamp + make_interval(hours => h)) AT TIME ZONE 'America/Bogota',
       'BUS-' || lpad(((r.id * 37 + d * 8 + h) % 400 + 1)::text, 3, '0')
FROM rutas r
CROSS JOIN generate_series(0, 60) AS d
CROSS JOIN unnest(ARRAY[5, 7, 9, 11, 13, 15, 18, 21]) AS h;

-- 40 asientos por viaje
INSERT INTO asientos (viaje_id, numero)
SELECT v.id, n FROM viajes v CROSS JOIN generate_series(1, 40) AS n;
