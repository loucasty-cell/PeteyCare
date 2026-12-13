import React, { useEffect, useState } from 'react';
import { Check, Copy, Play, RefreshCw, Terminal } from 'lucide-react';
import {
  MCP_PROMPTS,
  MCP_RESOURCES,
  MCP_TOOLS,
} from '../mcp/mcpServerCore';
import { parseSafeJsonResponse } from '../lib/safeJsonFetch';

interface McpHealthState {
  ok: boolean;
  protocolVersion: string;
  authProtected: boolean;
  toolCount: number;
  resourceCount: number;
  promptCount: number;
  syncedTaskCount: number;
  updatedAt: string;
}

const DEFAULT_ARGS_BY_TOOL: Record<string, Record<string, unknown>> = {
  evaluate_care_decision: {
    speciesId: 'monstera',
    moisture: 26,
    temp: 22,
    humidity: 48,
    potSize: 'medium',
    light: 'medium',
    ruleVersion: 'baseline',
  },
  compare_rule_versions: {
    speciesId: 'fiddle-leaf-fig',
    moisture: 29,
    temp: 23,
    humidity: 44,
    potSize: 'medium',
  },
  get_species_botanical_profile: {
    speciesId: 'monstera',
  },
  evaluate_substrate_stratigraphy: {
    speciesId: 'snake-plant',
    potHeightCm: 18,
    hasDrainageHole: true,
    stoneLayerCm: 0,
    carbonLayerCm: 0,
    carbonMaterial: 'none',
    soilMixType: 'gritty-succulent',
    compactionLevel: 'loose',
  },
  diagnose_plant_disease: {
    speciesId: 'monstera',
    symptoms: ['yellow lower leaves', 'mushy dark roots', 'sour odor'],
    moisturePct: 82,
    hasStandingWater: true,
  },
  run_hybrid_multimodal_evaluation: {
    speciesId: 'fiddle-leaf-fig',
    visionPredictedSpeciesId: 'fiddle-leaf-fig',
    visionConfidencePct: 91,
    detectedDiseaseId: 'edema-mesophyll',
    moisture: 30,
    temp: 21,
    humidity: 64,
    potSize: 'medium',
    hasStoneLayer: false,
    carbonMaterial: 'none',
    hasDrainageHole: true,
    soilMixType: 'chunky-aroid',
  },
  list_status_rules: { urgency: 'Emergency' },
  list_annotation_tasks: { sortBy: 'lowest-confidence', limit: 10 },
  upsert_annotation_task: {
    sampleId: 'petey-agent-001',
    proposedSpeciesId: 'monstera',
    proposedByAgent: 'mcp-console-test',
    diseaseLabel: 'healthy',
    status: 'review',
    split: 'train',
    hasStoneLayer: false,
    carbonMaterial: 'none',
    soilMixType: 'chunky-aroid',
    annotatorNote: 'Agent proposal submitted for mandatory human adjudication',
  },
  bulk_update_tasks: {
    taskIds: ['petey-agent-001'],
    split: 'val',
  },
  generate_fixture_batch: { count: 100 },
  apply_stratified_split: { trainRatio: 0.7, valRatio: 0.15 },
  get_dataset_analytics: { gateThreshold: 70 },
  audit_peteyplant_release_manifest: {},
  run_data_quality_audit: { limit: 25 },
  export_training_dataset: { format: 'hybrid-multimodal-jsonl', maxRows: 5 },
};

interface McpConsolePanelProps {
  onDatasetMutatedByMcp?: () => void;
}

export const McpConsolePanel: React.FC<McpConsolePanelProps> = ({
  onDatasetMutatedByMcp,
}) => {
  const [health, setHealth] = useState<McpHealthState | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [selectedTool, setSelectedTool] = useState<string>('evaluate_substrate_stratigraphy');
  const [argsJson, setArgsJson] = useState<string>(
    JSON.stringify(DEFAULT_ARGS_BY_TOOL.evaluate_substrate_stratigraphy, null, 2)
  );
  const [rpcOutput, setRpcOutput] = useState<string>('');
  const [running, setRunning] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const mcpEndpoint = `${origin}/api/mcp`;

  const clientConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        'petey-plant-care-lab': {
          url: mcpEndpoint,
          transport: 'streamable-http',
          headers: {
            'Content-Type': 'application/json',
          },
        },
      },
    },
    null,
    2
  );

  const fetchHealth = async () => {
    setHealthError(null);
    try {
      const res = await fetch('/api/mcp/health', { cache: 'no-store' });
      const parsed = await parseSafeJsonResponse<McpHealthState>(res);
      if (!parsed.ok) throw new Error(`${parsed.code}: ${parsed.error}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setHealth(parsed.data);
    } catch (err) {
      setHealthError(
        err instanceof Error ? err.message : 'Unable to reach /api/mcp/health'
      );
    }
  };

  useEffect(() => {
    fetchHealth();
  }, []);

  const handleSelectTool = (name: string) => {
    setSelectedTool(name);
    setArgsJson(JSON.stringify(DEFAULT_ARGS_BY_TOOL[name] ?? {}, null, 2));
  };

  const handleExecuteTool = async () => {
    setRunning(true);
    try {
      const parsedArgs = JSON.parse(argsJson) as Record<string, unknown>;
      const payload = {
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: {
          name: selectedTool,
          arguments: parsedArgs,
        },
      };
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const parsed = await parseSafeJsonResponse(res);
      const data = parsed.ok ? parsed.data : { ok: false, code: parsed.code, error: parsed.error };
      setRpcOutput(JSON.stringify(data, null, 2));
      fetchHealth();
      if (
        [
          'upsert_annotation_task',
          'bulk_update_tasks',
          'generate_fixture_batch',
          'apply_stratified_split',
        ].includes(selectedTool)
      ) {
        onDatasetMutatedByMcp?.();
      }
    } catch (err) {
      setRpcOutput(
        JSON.stringify(
          { error: err instanceof Error ? err.message : 'Invalid JSON or network failure' },
          null,
          2
        )
      );
    } finally {
      setRunning(false);
    }
  };

  const handleReadResource = async (uri: string) => {
    setRunning(true);
    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now(),
          method: 'resources/read',
          params: { uri },
        }),
      });
      const parsed = await parseSafeJsonResponse(res);
      const data = parsed.ok ? parsed.data : { ok: false, code: parsed.code, error: parsed.error };
      setRpcOutput(JSON.stringify(data, null, 2));
    } catch (err) {
      setRpcOutput(String(err));
    } finally {
      setRunning(false);
    }
  };

  const handleCopyConfig = async () => {
    try {
      await navigator.clipboard.writeText(clientConfigSnippet);
      setCopiedConfig(true);
      window.setTimeout(() => setCopiedConfig(false), 1800);
    } catch {
      // Clipboard unavailable in restricted iframe
    }
  };

  const activeToolMeta = MCP_TOOLS.find((t) => t.name === selectedTool);

  return (
    <div className="space-y-6">
      {/* MCP Connection & Server Summary */}
      <section className="mac-panel p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#DBDCD3]">
          <div>
            <p className="type-meta font-semibold text-[#425048]">
              Model Context Protocol · JSON-RPC 2.0 (2024-11-05)
            </p>
            <h2 className="mt-0.5 type-section-title">
              Petey Plant Care Lab MCP Server
            </h2>
            <p className="type-body mt-1 max-w-2xl">
              Every Lab capability — 31-rule care decisions, container hydrology &amp; carbon
              audits, visual symptom hypotheses, hybrid simulation, proposal-only task annotation
              (human approval enforced via <span className="type-data text-[13px]">HUMAN_APPROVAL_REQUIRED</span>),
              data quality audits, and PeteyPlant release-gate inspection — is exposed over MCP
              JSON-RPC 2.0.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchHealth}
            className="mac-button-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg type-label cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Refresh status</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-6 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3]">
                <p className="type-meta font-semibold text-[#425048]">Tools</p>
                <p className="mt-1 type-kpi text-[22px] text-[#141E18]">
                  {health?.toolCount ?? MCP_TOOLS.length}
                </p>
              </div>
              <div className="p-3 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3]">
                <p className="type-meta font-semibold text-[#425048]">Resources</p>
                <p className="mt-1 type-kpi text-[22px] text-[#141E18]">
                  {health?.resourceCount ?? MCP_RESOURCES.length}
                </p>
              </div>
              <div className="p-3 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3]">
                <p className="type-meta font-semibold text-[#425048]">Prompts</p>
                <p className="mt-1 type-kpi text-[22px] text-[#141E18]">
                  {health?.promptCount ?? MCP_PROMPTS.length}
                </p>
              </div>
              <div className="p-3 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3]">
                <p className="type-meta font-semibold text-[#425048]">Synced tasks</p>
                <p className="mt-1 type-kpi text-[22px] text-[#1E4332]">
                  {health ? health.syncedTaskCount.toLocaleString() : '—'}
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-1">
              <p className="type-label text-[#141E18]">Endpoint URLs</p>
              <p className="type-data text-[13px] text-[#1E4332] break-all">
                POST {mcpEndpoint}
              </p>
              <p className="type-data text-[13px] text-[#425048] break-all">
                GET {origin}/api/mcp/manifest · GET {origin}/api/mcp/health
              </p>
              {healthError && (
                <p className="type-meta text-[#8F241E] font-semibold pt-1">
                  Server check warning: {healthError}
                </p>
              )}
              <p className="type-meta pt-1">
                Security: Set <span className="type-data text-[13px]">MCP_API_TOKEN</span> in environment
                secrets to enforce Bearer token auth before exposing externally.
              </p>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="type-label text-[#141E18]">
                Agent client config (Cursor / Claude Desktop / MCP HTTP)
              </span>
              <button
                type="button"
                onClick={handleCopyConfig}
                className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md type-meta font-semibold text-[#141E18] cursor-pointer whitespace-nowrap"
              >
                {copiedConfig ? (
                  <Check className="w-3.5 h-3.5 text-[#1E4332]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedConfig ? 'Copied' : 'Copy JSON'}</span>
              </button>
            </div>
            <pre className="p-3.5 rounded-[10px] bg-[#162019] text-[#E8EDE4] type-data text-[13px] overflow-x-auto leading-relaxed">
              {clientConfigSnippet}
            </pre>
          </div>
        </div>
      </section>

      {/* Interactive Live MCP Tool & Resource Playground */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="mac-panel p-5 lg:col-span-5 space-y-4">
          <div className="pb-3 border-b border-[#DBDCD3]">
            <h3 className="type-card-title inline-flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
              <span>Execute live MCP tool ({MCP_TOOLS.length})</span>
            </h3>
          </div>

          <div>
            <label htmlFor="mcp-tool-select" className="block type-label mb-1.5">
              MCP Tool
            </label>
            <select
              id="mcp-tool-select"
              value={selectedTool}
              onChange={(e) => handleSelectTool(e.target.value)}
              className="mac-input w-full px-3 py-2 type-data text-[13px] font-normal"
            >
              {MCP_TOOLS.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
            {activeToolMeta && (
              <p className="mt-1.5 type-meta leading-relaxed">
                {activeToolMeta.description}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="mcp-args-json" className="block type-label mb-1.5">
              Tool arguments (JSON)
            </label>
            <textarea
              id="mcp-args-json"
              rows={8}
              value={argsJson}
              onChange={(e) => setArgsJson(e.target.value)}
              className="mac-input w-full p-3 type-data text-[13px] font-normal"
            />
          </div>

          <button
            type="button"
            disabled={running}
            onClick={handleExecuteTool}
            className="mac-button-primary w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg type-label cursor-pointer disabled:opacity-50"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>{running ? 'Running MCP JSON-RPC…' : `Call ${selectedTool}`}</span>
          </button>

          <div className="pt-3 border-t border-[#ECECE5] space-y-2">
            <p className="type-meta font-semibold text-[#425048]">Quick-read MCP resources</p>
            <div className="flex flex-wrap gap-1.5">
              {MCP_RESOURCES.map((res) => (
                <button
                  key={res.uri}
                  type="button"
                  onClick={() => handleReadResource(res.uri)}
                  className="mac-button-secondary px-3 py-1.5 rounded-md type-data text-[13px] cursor-pointer"
                >
                  {res.uri.replace('petey://', '')}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="mac-panel p-5 lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between pb-3 border-b border-[#DBDCD3]">
            <h3 className="type-card-title">
              Live JSON-RPC 2.0 response
            </h3>
            <span className="type-data text-[13px] text-[#425048]">POST /api/mcp</span>
          </div>
          <pre className="p-4 rounded-[10px] bg-[#162019] text-[#E8EDE4] type-data text-[13px] leading-relaxed overflow-auto max-h-[520px] whitespace-pre-wrap break-words">
            {rpcOutput ||
              `// Select any of the ${MCP_TOOLS.length} PeteyCare Lab MCP tools or ${MCP_RESOURCES.length} resources on the left and click Call to inspect the live JSON-RPC 2.0 response.`}
          </pre>
        </section>
      </div>
    </div>
  );
};
