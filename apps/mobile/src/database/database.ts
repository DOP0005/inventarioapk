import * as SQLite from 'expo-sqlite';

import { schema } from './schema';

let databasePromise: Promise<SQLite.SQLiteDatabase> | undefined;

export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  databasePromise ??= openDatabase();
  return databasePromise;
}

async function openDatabase(): Promise<SQLite.SQLiteDatabase> {
  const database = await SQLite.openDatabaseAsync('inventario.db');
  await database.execAsync(schema);
  await ensureColumn(database, 'products', 'category', 'text');
  await ensureColumn(database, 'products', 'image_uri', 'text');
  await ensureColumn(database, 'products', 'unit_kind', "text not null default 'unit'");
  await ensureColumn(database, 'products', 'attributes', "text not null default '{}'");
  await ensureColumn(database, 'products', 'units_per_package', "text not null default '1'");
  await ensureColumn(database, 'products', 'parent_product_id', 'text');
  await ensureColumn(database, 'products', 'version', 'integer not null default 1');
  await ensureColumn(database, 'inventory_movements', 'related_device_id', 'text');
  return database;
}

async function ensureColumn(
  database: SQLite.SQLiteDatabase,
  table: string,
  column: string,
  definition: string,
): Promise<void> {
  const columns = await database.getAllAsync<{ name: string }>(`pragma table_info(${table})`);
  if (!columns.some((item) => item.name === column)) {
    await database.execAsync(`alter table ${table} add column ${column} ${definition}`);
  }
}
