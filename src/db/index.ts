import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const parsedMax = Number(process.env.PG_POOL_MAX || 25);
    const maxConnections =
      Number.isFinite(parsedMax) && parsedMax >= 5 && parsedMax <= 100
        ? Math.floor(parsedMax)
        : 25;

    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: maxConnections,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 8000,
      statement_timeout: 15000,
      query_timeout: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: false,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });

function isTransientDbError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string; cause?: unknown };
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();

  if (
    code === 'ECONNRESET' ||
    code === 'ECONNREFUSED' ||
    code === 'ECONNABORTED' ||
    code === 'ENOENT' ||
    code === 'ETIMEDOUT' ||
    code === 'EPIPE' ||
    code === '57P01' ||
    code === '57P02' ||
    code === '57P03' ||
    code === '57014' ||
    code === '53300' ||
    code === '08000' ||
    code === '08001' ||
    code === '08003' ||
    code === '08004' ||
    code === '08006'
  ) {
    return true;
  }

  if (
    msg.includes('connection terminated') ||
    msg.includes('client has encountered a connection error') ||
    msg.includes('terminating connection') ||
    msg.includes('server closed the connection unexpectedly') ||
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('starting up') ||
    msg.includes('socket hang up')
  ) {
    return true;
  }

  return err.cause ? isTransientDbError(err.cause) : false;
}

/**
 * Retries transient Cloud SQL cold-start / scale-to-zero wake-up errors automatically.
 */
export async function withDbRetry<T>(operation: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !isTransientDbError(err)) {
        throw err;
      }
      const delayMs = attempt * 600;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

export async function checkDbHealth(): Promise<boolean> {
  try {
    await withDbRetry(() => pool.query('SELECT 1'), 2);
    return true;
  } catch (err) {
    console.error('Database health check failed:', err);
    return false;
  }
}
