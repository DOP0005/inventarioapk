import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const migrationsDirectory = join(currentDirectory, '..', 'migrations');
const migrations = (await readdir(migrationsDirectory)).filter((file)=>/^\d{3}_.+\.sql$/.test(file)).sort();
const pool = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL ??
    'postgresql://inventario:inventario@localhost:5433/inventario',
});

try {
  for (const migration of migrations) {
    const sql = await readFile(
      join(migrationsDirectory, migration),
      'utf8',
    );
    await pool.query(sql);
    process.stdout.write(`Migración ${migration} aplicada\n`);
  }
} finally {
  await pool.end();
}
