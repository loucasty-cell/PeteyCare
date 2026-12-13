/**
 * PeteyCare Lab — Safe JSON HTTP Fetch & Non-JSON / HTML Interstitial Guard
 *
 * Prevents unhandled `SyntaxError: Unexpected token '<'` console errors when
 * Cloud Run cold-start pages ("Starting Server..."), proxy 502/503 HTML
 * interstitials, or SPA HTML fallbacks are returned for `/api/*` requests.
 *
 * Pure, framework-independent module shared across React views, contexts,
 * service clients, and unit tests.
 */

export type SafeFetchErrorCode =
  | 'SERVER_WARMING_OR_HTML_RESPONSE'
  | 'DATABASE_NOT_CONFIGURED'
  | 'DATABASE_UNAVAILABLE'
  | 'UNAUTHORIZED'
  | 'NON_JSON_RESPONSE'
  | 'NETWORK_ERROR'
  | 'SERVER_ERROR';

export type SafeJsonParseResult<T = unknown> =
  | {
      ok: true;
      kind: 'json';
      status: number;
      data: T;
    }
  | {
      ok: false;
      kind: 'html_interstitial' | 'empty' | 'invalid_json';
      status: number;
      code: 'SERVER_WARMING_OR_HTML_RESPONSE' | 'NON_JSON_RESPONSE';
      retryable: boolean;
      error: string;
    };

export type SafeFetchJsonResult<T = unknown> =
  | {
      ok: true;
      status: number;
      data: T;
    }
  | {
      ok: false;
      status: number;
      code: SafeFetchErrorCode;
      retryable: boolean;
      error: string;
      data: unknown;
    };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Detects Cloud Run cold-start interstitials ("Starting Server..."), proxy HTML
 * error pages, or SPA index.html fallbacks before JSON.parse() is ever called.
 */
export function looksLikeHtmlInterstitial(
  rawText: string,
  contentType?: string | null
): boolean {
  const ct = (contentType ?? '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml')) {
    return true;
  }
  const trimmed = rawText.trimStart();
  if (!trimmed) return false;
  if (trimmed.startsWith('<')) {
    return true;
  }
  const head = trimmed.slice(0, 64).toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html');
}

/**
 * Safely reads a Fetch Response as text, checks Content-Type and leading HTML
 * markers BEFORE attempting JSON.parse(), and never throws SyntaxError.
 */
export async function parseSafeJsonResponse<T = unknown>(
  res: Response
): Promise<SafeJsonParseResult<T>> {
  const contentType = res.headers.get('content-type');
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      kind: 'invalid_json',
      status: res.status,
      code: 'NON_JSON_RESPONSE',
      retryable: true,
      error: 'Unable to read response body from the PeteyCare server. Retry shortly.',
    };
  }

  if (looksLikeHtmlInterstitial(rawText, contentType)) {
    return {
      ok: false,
      kind: 'html_interstitial',
      status: res.status,
      code: 'SERVER_WARMING_OR_HTML_RESPONSE',
      retryable: true,
      error:
        'Server is warming up or returned an HTML interstitial instead of JSON. Real counts remain unavailable until the server responds — retry shortly.',
    };
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      kind: 'empty',
      status: res.status,
      code: 'NON_JSON_RESPONSE',
      retryable: res.status >= 500 || res.status === 200,
      error: `Server returned an empty response (HTTP ${res.status}).`,
    };
  }

  const ctLower = (contentType ?? '').toLowerCase();
  const isDeclaredJson =
    ctLower.includes('application/json') || ctLower.includes('+json');
  const startsLikeJson =
    trimmed.startsWith('{') ||
    trimmed.startsWith('[') ||
    trimmed.startsWith('"') ||
    trimmed === 'null' ||
    trimmed === 'true' ||
    trimmed === 'false' ||
    /^-?\d/.test(trimmed);

  if (!isDeclaredJson && !startsLikeJson) {
    return {
      ok: false,
      kind: 'invalid_json',
      status: res.status,
      code: 'NON_JSON_RESPONSE',
      retryable: res.status >= 500 || res.status === 200,
      error: `Server returned a non-JSON response (${contentType || 'unknown content-type'}).`,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      ok: true,
      kind: 'json',
      status: res.status,
      data: parsed,
    };
  } catch {
    return {
      ok: false,
      kind: 'invalid_json',
      status: res.status,
      code: 'NON_JSON_RESPONSE',
      retryable: res.status >= 500 || res.status === 200,
      error: 'Server returned invalid JSON. No placeholder data was invented.',
    };
  }
}

/**
 * Shared fail-closed JSON fetch helper for Lab API endpoints.
 * Surfaces structured error codes (`SERVER_WARMING_OR_HTML_RESPONSE`,
 * `DATABASE_NOT_CONFIGURED`, `DATABASE_UNAVAILABLE`, `UNAUTHORIZED`,
 * `NON_JSON_RESPONSE`, `NETWORK_ERROR`, `SERVER_ERROR`) without ever letting
 * an HTML interstitial trigger `SyntaxError: Unexpected token '<'`.
 */
export async function safeFetchJson<T = unknown>(
  url: string,
  init: RequestInit = {},
  fetchImpl: typeof fetch = fetch
): Promise<SafeFetchJsonResult<T>> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      cache: 'no-store',
      ...init,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      retryable: true,
      error: 'Unable to reach the PeteyCare server. Check your connection and retry.',
      data: null,
    };
  }

  const parsed = await parseSafeJsonResponse<T>(res);

  if (!parsed.ok) {
    if (parsed.kind === 'html_interstitial') {
      return {
        ok: false,
        status: res.status,
        code: 'SERVER_WARMING_OR_HTML_RESPONSE',
        retryable: true,
        error: parsed.error,
        data: null,
      };
    }

    if (res.status === 503) {
      return {
        ok: false,
        status: 503,
        code: 'DATABASE_UNAVAILABLE',
        retryable: true,
        error: 'Server or database persistence is currently unavailable (HTTP 503).',
        data: null,
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status: res.status,
        code: 'UNAUTHORIZED',
        retryable: false,
        error: 'Authentication is required or has expired.',
        data: null,
      };
    }

    return {
      ok: false,
      status: res.status,
      code: res.ok ? 'NON_JSON_RESPONSE' : 'SERVER_ERROR',
      retryable: parsed.retryable,
      error: parsed.error,
      data: null,
    };
  }

  const body = parsed.data;
  const obj: Record<string, unknown> = isPlainRecord(body) ? body : {};

  if (res.status === 503) {
    const code =
      obj.code === 'DATABASE_NOT_CONFIGURED'
        ? 'DATABASE_NOT_CONFIGURED'
        : 'DATABASE_UNAVAILABLE';
    const message =
      typeof obj.error === 'string' && obj.error.trim()
        ? obj.error
        : 'Database persistence is currently unavailable (HTTP 503).';
    return {
      ok: false,
      status: 503,
      code,
      retryable: true,
      error: message,
      data: body,
    };
  }

  if (res.status === 401 || res.status === 403) {
    const message =
      typeof obj.error === 'string' && obj.error.trim()
        ? obj.error
        : 'Authentication expired or unauthorized.';
    return {
      ok: false,
      status: res.status,
      code: 'UNAUTHORIZED',
      retryable: false,
      error: message,
      data: body,
    };
  }

  if (!res.ok) {
    const message =
      typeof obj.error === 'string' && obj.error.trim()
        ? obj.error
        : `Request failed (HTTP ${res.status}).`;
    return {
      ok: false,
      status: res.status,
      code: 'SERVER_ERROR',
      retryable: res.status >= 500,
      error: message,
      data: body,
    };
  }

  return {
    ok: true,
    status: res.status,
    data: body,
  };
}
