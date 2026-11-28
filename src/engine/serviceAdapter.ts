import {
  CareInput,
  CareResult,
  EngineMode,
  RuleVersion,
  ServiceAdapterStatus,
} from '../types/lab';
import { evaluateCare } from './careEngine';

export const PETEY_ENGINE_CONTRACT = {
  method: 'evaluate(input: CareInput, version: "Baseline" | "Candidate") -> CareResult',
  expectedRequestFields: [
    'speciesId (or legacy index 0..7)',
    'moisture (%)',
    'temp (°C)',
    'humidity (%)',
    'light (bright | low | direct)',
    'mix (standard | airy | dense)',
    'pot (L)',
    'drain (yes | no)',
    'soil (dry | damp | wet)',
    'symptom',
    'age (hours)',
    'days (since watering)',
    'lens (confidence %)',
  ],
  expectedResponseFields: [
    'ruleId',
    'status',
    'level (Emergency | Today | Check | Monitor | Routine)',
    'action',
    'ml (number | null)',
    'threshold (%)',
    'missing[]',
    'flags[]',
    'certaintyLabel',
    'trace[]',
  ],
};

/**
 * Care Engine Service Adapter.
 * No live Python or HTTP Petey Plant service was supplied in the uploaded archive—
 * only the deterministic JavaScript rule engine (engine_affb2871.js).
 * Switching to Live Petey Service deliberately exposes the unavailability error
 * and exact missing dependency without silently falling back to simulation.
 */
export function getEngineAdapterStatus(mode: EngineMode): ServiceAdapterStatus {
  if (mode === 'local-simulation') {
    return {
      mode,
      available: true,
      label: 'Local deterministic simulation',
      sourceBadge: 'Simulation mode',
      contractSummary: PETEY_ENGINE_CONTRACT,
    };
  }

  return {
    mode,
    available: false,
    label: 'Live Petey Plant service',
    sourceBadge: 'Live service unavailable',
    errorTitle: 'No live Petey Plant engine is connected in Preview',
    errorMessage:
      'The supplied Care Lab archive contained only the deterministic client rule engine (engine_affb2871.js). Care Lab will not fabricate an endpoint or silently fall back to simulation while Live Service mode is selected.',
    missingDependency:
      'Required for live connection: a runnable Petey Plant care-engine service (Python/FastAPI or Node HTTP endpoint) exposing the documented CareInput -> CareResult contract and configured via server-side environment variables.',
    contractSummary: PETEY_ENGINE_CONTRACT,
  };
}

export interface AdapterEvaluationResponse {
  ok: boolean;
  result: CareResult | null;
  status: ServiceAdapterStatus;
}

export function runThroughEngineAdapter(
  mode: EngineMode,
  input: CareInput,
  version: RuleVersion
): AdapterEvaluationResponse {
  const status = getEngineAdapterStatus(mode);
  if (!status.available) {
    return {
      ok: false,
      result: null,
      status,
    };
  }

  const result = evaluateCare(input, version, `Local simulation · ${version}`);
  return {
    ok: true,
    result,
    status,
  };
}
