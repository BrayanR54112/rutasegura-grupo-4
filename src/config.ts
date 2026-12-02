export const config = {
  puerto: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://ruta:ruta@localhost:5432/rutasegura',
  poolMax: Number(process.env.DB_POOL_MAX ?? 10),
  pagosUrl: process.env.PAGOS_URL ?? 'http://localhost:4000',
  timeoutPagoMs: Number(process.env.TIMEOUT_PAGO_MS ?? 5000),
  jwtSecret: process.env.JWT_SECRET ?? 'cambiar-en-produccion',
};
