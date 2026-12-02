// Recrea el esquema y los datos de ejemplo en la base indicada por DATABASE_URL.
// Uso:  npm run db:reset
//       DATABASE_URL=postgres://ruta:ruta@localhost:5432/rutasegura_test npm run db:reset
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { config } from '../src/config';

async function main(): Promise<void> {
  const client = new Client({ connectionString: config.databaseUrl });
  await client.connect();
  for (const archivo of ['01-esquema.sql', '02-datos.sql']) {
    await client.query(readFileSync(join(__dirname, '..', 'db', 'init', archivo), 'utf8'));
    console.log(`Aplicado ${archivo}`);
  }
  await client.end();
  console.log(`Base lista: ${config.databaseUrl.replace(/:[^:@/]+@/, ':****@')}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
