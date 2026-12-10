import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const REQUIRED_SQL_ENV_VARS = [
  'SQL_HOST',
  'SQL_USER',
  'SQL_PASSWORD',
  'SQL_DB_NAME',
] as const;

export type RequiredSqlEnvVar = (typeof REQUIRED_SQL_ENV_VARS)[number];

/**
 * Inspects required SQL environment variable names without reading or returning values.
 */
export function getMissingSqlEnvVars(env: NodeJS.ProcessEnv = process.env): RequiredSqlEnvVar[] {
  return REQUIRED_SQL_ENV_VARS.filter((name) => {
    const val = env[name];
    return typeof val !== 'string' || val.trim().length === 0;
  });
}

export function hasSqlEnvConfig(env: NodeJS.ProcessEnv = process.env): boolean {
  return getMissingSqlEnvVars(env).length === 0;
}

export type SqlErrorCategory =
  | 'missing_sql_config'
  | 'connection_refused'
  | 'connection_timeout'
  | 'dns_lookup_failed'
  | 'network_unreachable'
  | 'unix_socket_missing'
  | 'pg_connection_exception'
  | 'pg_server_unavailable'
  | 'pg_too_many_connections'
  | 'pool_connection_unavailable'
  | 'internal_database_error';

export interface SqlErrorClassification {
  isUnavailable: boolean;
  category: SqlErrorCategory;
  code: string | null;
}

const TRANSIENT_NODE_CODES: Readonly<Record<string, SqlErrorCategory>> = {
  ECONNREFUSED: 'connection_refused',
  ETIMEDOUT: 'connection_timeout',
  ENOTFOUND: 'dns_lookup_failed',
  EAI_AGAIN: 'dns_lookup_failed',
  ECONNRESET: 'network_unreachable',
  EPIPE: 'network_unreachable',
  EHOSTUNREACH: 'network_unreachable',
  ENETUNREACH: 'network_unreachable',
  ENOENT: 'unix_socket_missing',
};

const TRANSIENT_PG_CODES: Readonly<Record<string, SqlErrorCategory>> = {
  '08000': 'pg_connection_exception',
  '08001': 'pg_connection_exception',
  '08003': 'pg_connection_exception',
  '08004': 'pg_connection_exception',
  '08006': 'pg_connection_exception',
  '08007': 'pg_connection_exception',
  '08P01': 'pg_connection_exception',
  '57P01': 'pg_server_unavailable',
  '57P02': 'pg_server_unavailable',
  '57P03': 'pg_server_unavailable',
  '53300': 'pg_too_many_connections',
};

const TRANSIENT_MESSAGE_PATTERNS: ReadonlyArray<RegExp> = [
  /ECONNREFUSED/i,
  /connection terminated unexpectedly/i,
  /timeout exceeded when trying to connect/i,
  /client has encountered a connection error/i,
  /the database system is starting up/i,
  /the database system is shutting down/i,
  /cannot connect now/i,
];

function extractCauseChain(error: unknown, maxDepth = 6): unknown[] {
  const chain: unknown[] = [];
  let current: unknown = error;
  for (let i = 0; i < maxDepth && current !== undefined && current !== null; i += 1) {
    chain.push(current);
    if (typeof current === 'object' && 'cause' in current) {
      current = (current as { cause?: unknown }).cause;
    } else {
      break;
    }
  }
  return chain;
}

/**
 * Classifies database errors into known transient connection unavailability (HTTP 503)
 * vs non-connection internal faults (HTTP 500) without exposing secrets or row contents.
 */
export function classifySqlError(error: unknown): SqlErrorClassification {
  const chain = extractCauseChain(error);
  let fallbackCode: string | null = null;

  for (const item of chain) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { code?: unknown; errno?: unknown; message?: unknown };
    const code =
      typeof rec.code === 'string' && rec.code.trim().length > 0
        ? rec.code.trim()
        : typeof rec.errno === 'string' && rec.errno.trim().length > 0
          ? rec.errno.trim()
          : null;

    if (code && !fallbackCode) {
      fallbackCode = code;
    }

    if (code && code in TRANSIENT_NODE_CODES) {
      return {
        isUnavailable: true,
        category: TRANSIENT_NODE_CODES[code],
        code,
      };
    }

    if (code && code in TRANSIENT_PG_CODES) {
      return {
        isUnavailable: true,
        category: TRANSIENT_PG_CODES[code],
        code,
      };
    }

    if (code && code.startsWith('08')) {
      return {
        isUnavailable: true,
        category: 'pg_connection_exception',
        code,
      };
    }
  }

  for (const item of chain) {
    const message =
      item instanceof Error
        ? item.message
        : typeof item === 'object' && item !== null && 'message' in item
          ? String((item as { message?: unknown }).message ?? '')
          : '';
    if (message && TRANSIENT_MESSAGE_PATTERNS.some((re) => re.test(message))) {
      return {
        isUnavailable: true,
        category: 'pool_connection_unavailable',
        code: fallbackCode,
      };
    }
  }

  return {
    isUnavailable: false,
    category: 'internal_database_error',
    code: fallbackCode,
  };
}

/**
 * Logs sanitized database failure metadata server-side.
 * Never logs env values, credentials, connection strings, SQL queries, or row contents.
 */
export function logDatabaseRouteError(
  route: string,
  details: {
    category: SqlErrorCategory;
    code?: string | null;
    missingEnv?: readonly string[];
  }
): void {
  console.error(
    '[PeteyCare DB]',
    JSON.stringify({
      route,
      category: details.category,
      code: details.code ?? null,
      missingEnv: details.missingEnv ?? [],
    })
  );
}

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      const classified = classifySqlError(err);
      logDatabaseRouteError('pg.pool.idle', {
        category: classified.category,
        code: classified.code,
      });
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
