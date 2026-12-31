// Parameterised PostgreSQL helper using node-postgres (pg) with a small
// module-scoped pool attached to Neon Functions' lifecycle handler.
// Always use $1, $2, ... parameter placeholders — never concatenate user input.

import pg from 'pg';
import { attachDatabasePool } from '@neon/functions';

const { Pool } = pg;

let pool = null;
let poolConnectionString = '';

export function getPool(env) {
  const connectionString = env?.databaseUrl || process.env.DATABASE_URL || '';
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured.');
  }

  if (!pool || poolConnectionString !== connectionString) {
    pool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    poolConnectionString = connectionString;
    attachDatabasePool(pool);
  }

  return pool;
}

export async function query(sql, params = [], env) {
  const db = getPool(env);
  return db.query(sql, params);
}

export async function withTransaction(fn, env) {
  const client = await getPool(env).connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool() {
  if (pool) {
    const active = pool;
    pool = null;
    poolConnectionString = '';
    await active.end();
  }
}
