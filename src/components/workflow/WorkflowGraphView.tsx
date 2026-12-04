import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  Eye,
  Layers,
  Loader2,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import type {
  WorkflowActionTarget,
  WorkflowEdgeId,
  WorkflowGraphModel,
  WorkflowNodeId,
  WorkflowReleaseSummary,
} from '../../engine/workflowGraph';
import { WorkflowNodeCard } from './WorkflowNodeCard';
import {
  buildBezierPath,
  WorkflowEdgeLayer,
  type MeasuredEdgeGeometry,
} from './WorkflowEdgeLayer';
import { WorkflowInspector } from './WorkflowInspector';

// Lazy-loaded ONLY when desktop + enhancedVisuals + depthEnabled + WebGL2 available
const LazyWorkflowDepthCanvas = lazy(() => import('./WorkflowDepthCanvas'));

interface WorkflowGraphViewProps {
  graph: WorkflowGraphModel;
  frozenReleases: readonly WorkflowReleaseSummary[];
  selectedReleaseId: string | null;
  onSelectReleaseId: (releaseId: string | null) => void;
  selectedNodeId: WorkflowNodeId;
  onSelectNodeId: (nodeId: WorkflowNodeId) => void;
  onAction: (target: WorkflowActionTarget) => void;
}

const NODE_NAV_ORDER: WorkflowNodeId[] = [
  'import',
  'rights-dedupe',
  'human-label',
  'review-split',
  'train-calibrate',
  'locked-holdout',
  'evaluate',
  'release',
];

function detectHardwareWebGl(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (/SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export const WorkflowGraphView: React.FC<WorkflowGraphViewProps> = ({
  graph,
  frozenReleases,
  selectedReleaseId,
  onSelectReleaseId,
  selectedNodeId,
  onSelectNodeId,
  onAction,
}) => {
  // Single flag to toggle enhanced visuals (motion + optional 3D depth) off without changing behavior
  const [enhancedVisuals, setEnhancedVisuals] = useState(true);
  const [depthRequested, setDepthRequested] = useState(false);
  const [webGlAvailable, setWebGlAvailable] = useState<boolean>(() => detectHardwareWebGl());
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.innerWidth >= 768;
  });
  const [isVisibleOnScreen, setIsVisibleOnScreen] = useState(true);
  const [tabHidden, setTabHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );
  const [zoom, setZoom] = useState(1);

  // Measured DOM anchor coordinates (recomputed ONLY on resize/layout change, never per frame)
  const stageOuterRef = useRef<HTMLDivElement | null>(null);
  const stageContentRef = useRef<HTMLDivElement | null>(null);
  const nodeButtonRefs = useRef<Partial<Record<WorkflowNodeId, HTMLButtonElement | null>>>({});
  const [canvasMetrics, setCanvasMetrics] = useState<{
    width: number;
    height: number;
    geometries: Partial<Record<WorkflowEdgeId, MeasuredEdgeGeometry>>;
  }>({ width: 0, height: 0, geometries: {} });

  // One-shot handoff & join pulse state (triggered strictly on real state transitions, never on rerender)
  const prevEdgeStatesRef = useRef<Partial<Record<WorkflowEdgeId, string>>>({});
  const prevJoinStatusRef = useRef<string>(graph.join.status);
  const [pulsingEdgeIds, setPulsingEdgeIds] = useState<Set<WorkflowEdgeId>>(new Set());
  const [joinPulseActive, setJoinPulseActive] = useState(false);

  // External synchronization: prefers-reduced-motion, viewport breakpoint, document visibility, IntersectionObserver
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMqChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onMqChange);

    const onResize = () => setIsDesktopViewport(window.innerWidth >= 768);
    window.addEventListener('resize', onResize);

    const onVisibility = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      mq.removeEventListener('change', onMqChange);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    const el = stageOuterRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setIsVisibleOnScreen(entry.isIntersecting);
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Trigger one-shot directional light pulse ONLY on genuine state transitions
  useEffect(() => {
    const newlyLit: WorkflowEdgeId[] = [];
    const prevMap = prevEdgeStatesRef.current;
    const hadPrior = Object.keys(prevMap).length > 0;

    for (const edge of graph.edges) {
      const prior = prevMap[edge.id];
      if (
        hadPrior &&
        prior !== edge.state &&
        (edge.state === 'active' || edge.state === 'ready')
      ) {
        newlyLit.push(edge.id);
      }
      prevMap[edge.id] = edge.state;
    }

    const joinedNow =
      hadPrior &&
      prevJoinStatusRef.current !== 'both-ready' &&
      graph.join.status === 'both-ready';
    prevJoinStatusRef.current = graph.join.status;

    if (newlyLit.length === 0 && !joinedNow) return;
    if (!enhancedVisuals || reducedMotion || tabHidden || !isVisibleOnScreen) return;

    if (newlyLit.length > 0) {
      setPulsingEdgeIds(new Set(newlyLit));
    }
    if (joinedNow) {
      setJoinPulseActive(true);
    }

    const timer = window.setTimeout(() => {
      setPulsingEdgeIds(new Set());
      setJoinPulseActive(false);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [graph.edges, graph.join.status, enhancedVisuals, reducedMotion, tabHidden, isVisibleOnScreen]);

  // Measure DOM port anchors in a single batched pass on layout/resize change (never per frame)
  const measureAnchors = useCallback(() => {
    const container = stageContentRef.current;
    if (!container) return;
    const containerRect = container.getBoundingClientRect();
    if (containerRect.width <= 0 || containerRect.height <= 0) return;

    const scale = zoom || 1;
    const width = container.offsetWidth;
    const height = container.offsetHeight;

    const inPorts = new Map<WorkflowNodeId, { x: number; y: number }>();
    const outPorts = new Map<WorkflowNodeId, { x: number; y: number }>();

    container.querySelectorAll<HTMLElement>('[data-port-in]').forEach((el) => {
      const id = el.dataset.portIn as WorkflowNodeId | undefined;
      if (!id) return;
      const r = el.getBoundingClientRect();
      inPorts.set(id, {
        x: (r.left + r.width / 2 - containerRect.left) / scale,
        y: (r.top + r.height / 2 - containerRect.top) / scale,
      });
    });

    container.querySelectorAll<HTMLElement>('[data-port-out]').forEach((el) => {
      const id = el.dataset.portOut as WorkflowNodeId | undefined;
      if (!id) return;
      const r = el.getBoundingClientRect();
      outPorts.set(id, {
        x: (r.left + r.width / 2 - containerRect.left) / scale,
        y: (r.top + r.height / 2 - containerRect.top) / scale,
      });
    });

    // Fallback to card edges if a port (like import's left edge for feedback loop) isn't rendered
    container.querySelectorAll<HTMLElement>('[data-workflow-node]').forEach((el) => {
      const id = el.dataset.workflowNode as WorkflowNodeId | undefined;
      if (!id) return;
      const r = el.getBoundingClientRect();
      if (!inPorts.has(id)) {
        inPorts.set(id, {
          x: (r.left - containerRect.left) / scale,
          y: (r.top + r.height / 2 - containerRect.top) / scale,
        });
      }
      if (!outPorts.has(id)) {
        outPorts.set(id, {
          x: (r.right - containerRect.left) / scale,
          y: (r.top + r.height / 2 - containerRect.top) / scale,
        });
      }
    });

    const geometries: Partial<Record<WorkflowEdgeId, MeasuredEdgeGeometry>> = {};
    for (const edge of graph.edges) {
      if (!edge.visible) continue;
      const start =
        edge.lane === 'feedback'
          ? {
              x: ((outPorts.get(edge.from)?.x ?? 0) + (inPorts.get(edge.from)?.x ?? 0)) / 2,
              y: (outPorts.get(edge.from)?.y ?? 0) + 46,
            }
          : outPorts.get(edge.from);
      const end =
        edge.lane === 'feedback'
          ? {
              x: ((outPorts.get(edge.to)?.x ?? 0) + (inPorts.get(edge.to)?.x ?? 0)) / 2,
              y: (inPorts.get(edge.to)?.y ?? 0) + 46,
            }
          : inPorts.get(edge.to);
      if (!start || !end) continue;
      const { pathD, labelX, labelY } = buildBezierPath(
        start.x,
        start.y,
        end.x,
        end.y,
        edge.lane,
        height
      );
      geometries[edge.id] = {
        id: edge.id,
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y,
        pathD,
        labelX,
        labelY,
      };
    }

    setCanvasMetrics({ width, height, geometries });
  }, [graph.edges, zoom]);

  useLayoutEffect(() => {
    measureAnchors();
    const el = stageContentRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      measureAnchors();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [measureAnchors, isDesktopViewport]);

  // Keyboard navigation across cards without stealing focus on background refreshes
  const handleNodeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, currentId: WorkflowNodeId) => {
      const idx = NODE_NAV_ORDER.indexOf(currentId);
      if (idx < 0) return;
      let nextIdx: number | null = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        nextIdx = (idx + 1) % NODE_NAV_ORDER.length;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        nextIdx = (idx - 1 + NODE_NAV_ORDER.length) % NODE_NAV_ORDER.length;
      } else if (e.key === 'Home') {
        nextIdx = 0;
      } else if (e.key === 'End') {
        nextIdx = NODE_NAV_ORDER.length - 1;
      }
      if (nextIdx !== null) {
        e.preventDefault();
        const nextId = NODE_NAV_ORDER[nextIdx];
        onSelectNodeId(nextId);
        nodeButtonRefs.current[nextId]?.focus();
      }
    },
    [onSelectNodeId]
  );

  const selectedNode = graph.nodesById[selectedNodeId] ?? graph.nodes[0];

  const shouldMountDepthCanvas = useMemo(
    () =>
      depthRequested &&
      enhancedVisuals &&
      !reducedMotion &&
      isDesktopViewport &&
      webGlAvailable &&
      isVisibleOnScreen &&
      !tabHidden &&
      canvasMetrics.width > 0 &&
      canvasMetrics.height > 0,
    [
      depthRequested,
      enhancedVisuals,
      reducedMotion,
      isDesktopViewport,
      webGlAvailable,
      isVisibleOnScreen,
      tabHidden,
      canvasMetrics.width,
      canvasMetrics.height,
    ]
  );

  const handleWebGlUnavailable = useCallback(() => {
    setWebGlAvailable(false);
    setDepthRequested(false);
  }, []);

  return (
    <section className="space-y-4" data-testid="workflow-graph-view">
      {/* Top control strip: Release selector + visual mode flag + zoom reset */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCDFD5] bg-[#FCFBF8] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div>
            <p className="text-xs font-semibold text-[#1A241D]">Botanical pipeline map</p>
            <p className="text-[11px] text-[#5A685E]">
              Read-only state map derived from persisted tasks, verified releases, and stored runs.
            </p>
          </div>

          {frozenReleases.length > 0 && (
            <label className="inline-flex items-center gap-1.5 text-xs text-[#334138]">
              <span className="text-[#5A685E]">Release:</span>
              <select
                value={selectedReleaseId ?? ''}
                onChange={(e) => onSelectReleaseId(e.target.value || null)}
                aria-label="Select frozen dataset release"
                className="rounded-md border border-[#DCDFD5] bg-white px-2.5 py-1 text-xs font-mono text-[#1A241D] focus:outline-none focus:border-[#1E4332]"
              >
                <option value="">Latest release ({graph.selectedRelease?.releaseTag ?? 'none'})</option>
                {frozenReleases.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.releaseTag} ({r.view.status})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Single flag to toggle enhanced visuals (motion + 3D) off without changing graph behavior */}
          <button
            type="button"
            data-testid="workflow-visuals-toggle"
            aria-pressed={enhancedVisuals}
            onClick={() => {
              setEnhancedVisuals((prev) => {
                const next = !prev;
                if (!next) setDepthRequested(false);
                return next;
              });
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
              enhancedVisuals
                ? 'border-[#1E4332] bg-[#E8F0EB] text-[#1E4332]'
                : 'border-[#DCDFD5] bg-white text-[#4F5D53] hover:bg-[#F4F3EE]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{enhancedVisuals ? 'Enhanced visuals' : 'Static SVG'}</span>
          </button>

          {/* Optional lazy-loaded Three.js depth toggle (desktop + WebGL + non-reduced-motion only) */}
          <button
            type="button"
            data-testid="workflow-depth-toggle"
            aria-pressed={depthRequested && shouldMountDepthCanvas}
            disabled={!enhancedVisuals || reducedMotion || !isDesktopViewport || !webGlAvailable}
            title={
              !webGlAvailable
                ? 'WebGL hardware acceleration unavailable — using SVG fallback'
                : reducedMotion
                  ? 'Disabled while prefers-reduced-motion is active'
                  : !isDesktopViewport
                    ? '3D depth layer is desktop-only'
                    : 'Toggle optional lazy-loaded Three.js depth traces'
            }
            onClick={() => setDepthRequested((d) => !d)}
            className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              depthRequested && shouldMountDepthCanvas
                ? 'border-[#1E4332] bg-[#1E4332] text-white'
                : 'border-[#DCDFD5] bg-white text-[#334138] hover:bg-[#F4F3EE]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{!webGlAvailable ? '3D unavailable (SVG)' : '3D depth'}</span>
          </button>

          {/* Zoom enhancement + Reset view (desktop graph) */}
          <div className="hidden md:inline-flex items-center rounded-lg border border-[#DCDFD5] bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.1).toFixed(2))))}
              aria-label="Zoom out workflow map"
              className="p-1.5 text-[#334138] hover:bg-[#F4F3EE] cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-mono text-[11px] text-[#4F5D53] tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.2, Number((z + 0.1).toFixed(2))))}
              aria-label="Zoom in workflow map"
              className="p-1.5 border-l border-[#DCDFD5] text-[#334138] hover:bg-[#F4F3EE] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="workflow-reset-view"
              onClick={() => setZoom(1)}
              className="inline-flex items-center gap-1 px-2 py-1.5 border-l border-[#DCDFD5] text-[11px] font-medium text-[#334138] hover:bg-[#F4F3EE] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Reset view
            </button>
          </div>
        </div>
      </div>

      {/* Explicit status notices for loading, offline/stale, synthetic-only, or unconfigured backend */}
      {graph.flags.loading && (
        <div className="rounded-lg border border-[#DCDFD5] bg-[#FCFBF8] px-3.5 py-2.5 text-xs text-[#4F5D53] flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#1E4332]" aria-hidden="true" />
          <span>Refreshing dataset, release, and model run records…</span>
        </div>
      )}

      {graph.flags.offlineOrStale && (
        <div className="rounded-lg border border-[#E6C7A8] bg-[#FAF4E4] px-3.5 py-2.5 text-xs text-[#5C3706] flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0 text-[#8A540E]" aria-hidden="true" />
          <span>
            Server state is offline or stale. Showing last known records; verified release freezes
            require live server connectivity.
          </span>
        </div>
      )}

      {graph.hasSyntheticOnly && (
        <div className="rounded-lg border border-[#E6C7A8] bg-[#FAF4E4] px-3.5 py-2.5 text-xs text-[#5C3706] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#8A540E]" aria-hidden="true" />
          <span>
            Only synthetic demo fixtures ({graph.syntheticCount}) are loaded. Browser demo data
            never marks a real pipeline stage ready or complete.
          </span>
        </div>
      )}

      {/* Main layout: Graphite-green Neon Botanical Instrument Panel + Contextual Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start">
        {/* Desktop Directed Graph Surface (hidden on narrow mobile in favor of full accessible waterfall list) */}
        <div
          ref={stageOuterRef}
          className="rounded-xl border border-[#22362C] bg-[#0B1410] text-[#EFF5F0] overflow-hidden"
        >
          {/* Instrument panel legend bar */}
          <div className="px-4 py-2.5 border-b border-[#1D2E25] bg-[#0E1914] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#A8BCB0]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-gradient-to-r from-[#34D399] to-[#14B8A6]" />
                Active / Development (train+val)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-gradient-to-r from-[#38BDF8] to-[#8B5CF6]" />
                Locked holdout (test)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#F59E0B]" />
                Blocker
              </span>
            </div>
            <span className="font-mono text-[11px] text-[#8DA597]">
              {!webGlAvailable
                ? 'Renderer: Static SVG (WebGL off)'
                : shouldMountDepthCanvas
                  ? 'Renderer: SVG + Demand 3D'
                  : reducedMotion
                    ? 'Renderer: Static SVG (Reduced motion)'
                    : 'Renderer: DOM + SVG'}
            </span>
          </div>

          {/* DESKTOP GRAPH (md+) */}
          <div className="hidden md:block overflow-x-auto wf-instrument-grid p-5">
            <div
              ref={stageContentRef}
              className="relative min-w-[980px] origin-top-left transition-transform duration-150"
              style={{ transform: `scale(${zoom})` }}
            >
              {/* Optional lazy-loaded Three.js depth layer (zero pointer events) */}
              {shouldMountDepthCanvas && (
                <Suspense fallback={null}>
                  <LazyWorkflowDepthCanvas
                    width={canvasMetrics.width}
                    height={canvasMetrics.height}
                    edges={graph.edges}
                    geometries={canvasMetrics.geometries}
                    selectedNodeId={selectedNodeId}
                    onWebGlUnavailable={handleWebGlUnavailable}
                  />
                </Suspense>
              )}

              {/* Crisp SVG connector layer */}
              <WorkflowEdgeLayer
                width={canvasMetrics.width}
                height={canvasMetrics.height}
                edges={graph.edges}
                geometries={canvasMetrics.geometries}
                selectedNodeId={selectedNodeId}
                join={graph.join}
                pulsingEdgeIds={pulsingEdgeIds}
                joinPulseActive={joinPulseActive}
                enhancedVisuals={enhancedVisuals}
                reducedMotion={reducedMotion}
                paused={tabHidden || !isVisibleOnScreen}
              />

              {/* Explicit directed split/join grid */}
              <div className="relative z-[2] grid grid-cols-[repeat(4,minmax(175px,1fr))_minmax(215px,1.15fr)_repeat(2,minmax(180px,1fr))] gap-x-7 gap-y-6 items-center py-4">
                {/* Col 1: Import */}
                <WorkflowNodeCard
                  node={graph.nodesById['import']}
                  selected={selectedNodeId === 'import'}
                  enhancedVisuals={enhancedVisuals}
                  onSelect={onSelectNodeId}
                  onKeyDown={handleNodeKeyDown}
                  buttonRef={(el) => {
                    nodeButtonRefs.current['import'] = el;
                  }}
                />

                {/* Col 2: Rights + dedupe */}
                <WorkflowNodeCard
                  node={graph.nodesById['rights-dedupe']}
                  selected={selectedNodeId === 'rights-dedupe'}
                  enhancedVisuals={enhancedVisuals}
                  onSelect={onSelectNodeId}
                  onKeyDown={handleNodeKeyDown}
                  buttonRef={(el) => {
                    nodeButtonRefs.current['rights-dedupe'] = el;
                  }}
                />

                {/* Col 3: Human labels */}
                <WorkflowNodeCard
                  node={graph.nodesById['human-label']}
                  selected={selectedNodeId === 'human-label'}
                  enhancedVisuals={enhancedVisuals}
                  onSelect={onSelectNodeId}
                  onKeyDown={handleNodeKeyDown}
                  buttonRef={(el) => {
                    nodeButtonRefs.current['human-label'] = el;
                  }}
                />

                {/* Col 4: Group review + split */}
                <WorkflowNodeCard
                  node={graph.nodesById['review-split']}
                  selected={selectedNodeId === 'review-split'}
                  enhancedVisuals={enhancedVisuals}
                  onSelect={onSelectNodeId}
                  onKeyDown={handleNodeKeyDown}
                  buttonRef={(el) => {
                    nodeButtonRefs.current['review-split'] = el;
                  }}
                />

                {/* Col 5: Parallel Split Lanes — Development (train/val) vs Locked holdout */}
                <div className="flex flex-col gap-6">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#6EE7B7] px-1">
                      <span>Development (train/val)</span>
                    </div>
                    <WorkflowNodeCard
                      node={graph.nodesById['train-calibrate']}
                      selected={selectedNodeId === 'train-calibrate'}
                      enhancedVisuals={enhancedVisuals}
                      onSelect={onSelectNodeId}
                      onKeyDown={handleNodeKeyDown}
                      buttonRef={(el) => {
                        nodeButtonRefs.current['train-calibrate'] = el;
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1 text-[10px] font-mono text-[#93C5FD] px-1">
                      <Lock className="w-3 h-3" aria-hidden="true" />
                      <span>Locked holdout (test)</span>
                    </div>
                    <WorkflowNodeCard
                      node={graph.nodesById['locked-holdout']}
                      selected={selectedNodeId === 'locked-holdout'}
                      enhancedVisuals={enhancedVisuals}
                      onSelect={onSelectNodeId}
                      onKeyDown={handleNodeKeyDown}
                      buttonRef={(el) => {
                        nodeButtonRefs.current['locked-holdout'] = el;
                      }}
                    />
                  </div>
                </div>

                {/* Col 6: Evaluate (True Join) */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-mono text-[#A8BCB0] px-1">
                    Join ({graph.join.devReady ? 'Dev ✓' : 'Dev ○'} +{' '}
                    {graph.join.holdoutReady ? 'Holdout ✓' : 'Holdout ○'})
                  </div>
                  <WorkflowNodeCard
                    node={graph.nodesById['evaluate']}
                    selected={selectedNodeId === 'evaluate'}
                    enhancedVisuals={enhancedVisuals}
                    onSelect={onSelectNodeId}
                    onKeyDown={handleNodeKeyDown}
                    buttonRef={(el) => {
                      nodeButtonRefs.current['evaluate'] = el;
                    }}
                  />
                </div>

                {/* Col 7: Release */}
                <WorkflowNodeCard
                  node={graph.nodesById['release']}
                  selected={selectedNodeId === 'release'}
                  enhancedVisuals={enhancedVisuals}
                  onSelect={onSelectNodeId}
                  onKeyDown={handleNodeKeyDown}
                  buttonRef={(el) => {
                    nodeButtonRefs.current['release'] = el;
                  }}
                />
              </div>

              {/* Subtle spacer for feedback arc when live */}
              {graph.feedbackQueueCount > 0 && <div className="h-7" aria-hidden="true" />}
            </div>
          </div>

          {/* MOBILE / COMPACT ORDERED WATERFALL LIST FALLBACK (<md, 390×844) */}
          <div className="md:hidden p-3.5 space-y-2.5" data-testid="workflow-mobile-list">
            <p className="text-[11px] font-mono text-[#9BB0A4] flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              Ordered pipeline stages (tap any stage to inspect below)
            </p>
            <ol className="space-y-2">
              {graph.nodes.map((node) => (
                <li key={node.id}>
                  {node.id === 'train-calibrate' && (
                    <p className="text-[10px] font-mono text-[#6EE7B7] mb-1 px-1">
                      Branch A · Development (train + val)
                    </p>
                  )}
                  {node.id === 'locked-holdout' && (
                    <p className="text-[10px] font-mono text-[#93C5FD] mb-1 px-1 flex items-center gap-1">
                      <Lock className="w-3 h-3" aria-hidden="true" />
                      Branch B · Locked holdout (test only)
                    </p>
                  )}
                  {node.id === 'evaluate' && (
                    <p className="text-[10px] font-mono text-[#A8BCB0] mb-1 px-1">
                      Join · {graph.join.explanation}
                    </p>
                  )}
                  <WorkflowNodeCard
                    node={node}
                    selected={selectedNodeId === node.id}
                    enhancedVisuals={enhancedVisuals}
                    onSelect={onSelectNodeId}
                    onKeyDown={handleNodeKeyDown}
                    compactMobile
                  />
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* Contextual Node Inspector */}
        <WorkflowInspector
          node={selectedNode}
          graph={graph}
          onAction={onAction}
          enhancedVisuals={enhancedVisuals && !reducedMotion}
        />
      </div>
    </section>
  );
};
