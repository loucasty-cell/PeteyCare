import type {
  BotanySymptomDecisionResult,
  BotanySymptomTriageRequestPayload,
  DatasetTriageDecisionResult,
  DatasetTriageRequestPayload,
  DecisionApiErrorResponse,
} from '../types/decisions';
import { parseSafeJsonResponse } from '../lib/safeJsonFetch';

export class DecisionsClientError extends Error {
  readonly code:
    | DecisionApiErrorResponse['code']
    | 'NETWORK_ERROR'
    | 'SERVER_WARMING_OR_HTML_RESPONSE';
  readonly status: number;

  constructor(
    message: string,
    code:
      | DecisionApiErrorResponse['code']
      | 'NETWORK_ERROR'
      | 'SERVER_WARMING_OR_HTML_RESPONSE',
    status: number
  ) {
    super(message);
    this.name = 'DecisionsClientError';
    this.code = code;
    this.status = status;
  }
}

async function postDecisionJson<TReq, TRes>(
  endpoint: string,
  payload: TReq,
  signal?: AbortSignal
): Promise<TRes> {
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new DecisionsClientError(
      'Unable to reach the PeteyCare Lab Decisions server. Check connectivity and try again.',
      'NETWORK_ERROR',
      0
    );
  }

  const parsedRes = await parseSafeJsonResponse(response);
  if (!parsedRes.ok && parsedRes.kind === 'html_interstitial') {
    throw new DecisionsClientError(
      parsedRes.error,
      'SERVER_WARMING_OR_HTML_RESPONSE',
      response.status
    );
  }
  const data: unknown = parsedRes.ok ? parsedRes.data : null;

  if (!response.ok) {
    const errPayload = data as Partial<DecisionApiErrorResponse> | null;
    throw new DecisionsClientError(
      errPayload?.error || `Calibrated decision check failed (HTTP ${response.status}).`,
      errPayload?.code || 'UPSTREAM_ERROR',
      response.status
    );
  }

  const parsed = data as { ok?: boolean; result?: TRes } | null;
  if (!parsed?.ok || !parsed.result) {
    throw new DecisionsClientError(
      'Malformed response received from the Decisions API server.',
      'UPSTREAM_ERROR',
      response.status
    );
  }

  return parsed.result;
}

export function requestDatasetTaskDecisionTriage(
  payload: DatasetTriageRequestPayload,
  signal?: AbortSignal
): Promise<DatasetTriageDecisionResult> {
  return postDecisionJson<DatasetTriageRequestPayload, DatasetTriageDecisionResult>(
    '/api/decisions/dataset-triage',
    payload,
    signal
  );
}

export function requestBotanySymptomDecisionTriage(
  payload: BotanySymptomTriageRequestPayload,
  signal?: AbortSignal
): Promise<BotanySymptomDecisionResult> {
  return postDecisionJson<BotanySymptomTriageRequestPayload, BotanySymptomDecisionResult>(
    '/api/decisions/botany-triage',
    payload,
    signal
  );
}
