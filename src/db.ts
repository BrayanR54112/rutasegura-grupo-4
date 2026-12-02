import { Pool, PoolClient } from 'pg';
import { config } from './config';

/** Cualquier objeto capaz de ejecutar consultas: el pool o un cliente dentro de una transacción. */
export type Db = Pool | PoolClient;

export function crearPool(url = config.databaseUrl, max = config.poolMax): Pool {
  return new Pool({ connectionString: url, max });
}
