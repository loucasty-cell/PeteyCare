import React, { useId } from 'react';
import type {
  WorkflowEdgeId,
  WorkflowEdgeModel,
  WorkflowJoinReadiness,
  WorkflowNodeId,
} from '../../engine/workflowGraph';

export interface MeasuredEdgeGeometry {
  id: WorkflowEdgeId;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  pathD: string;
  labelX: number;
  labelY: number;
}

interface WorkflowEdgeLayerProps {
  width: number;
  height: number;
  edges: WorkflowEdgeModel[];
  geometries: Partial<Record<WorkflowEdgeId, MeasuredEdgeGeometry>>;
  selectedNodeId: WorkflowNodeId;
  join: WorkflowJoinReadiness;
  pulsingEdgeIds: ReadonlySet<WorkflowEdgeId>;
  joinPulseActive: boolean;
  enhancedVisuals: boolean;
  reducedMotion: boolean;
  paused: boolean;
}

export function buildBezierPath(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  lane: WorkflowEdgeModel['lane'],
  canvasHeight: number
): { pathD: string; labelX: number; labelY: number } {
  if (lane === 'feedback') {
    const dipY = Math.max(fromY, toY, canvasHeight - 26) + 18;
    const midX = (fromX + toX) / 2;
    const pathD = `M ${fromX} ${fromY} C ${fromX} ${dipY}, ${toX} ${dipY}, ${toX} ${toY}`;
    return { pathD, labelX: midX, labelY: dipY - 6 };
  }

  const dx = Math.max(40, Math.abs(toX - fromX) * 0.48);
  const pathD = `M ${fromX} ${fromY} C ${fromX + dx} ${fromY}, ${toX - dx} ${toY}, ${toX} ${toY}`;
  return {
    pathD,
    labelX: (fromX + toX) / 2,
    labelY: (fromY + toY) / 2 - 8,
  };
}

export const WorkflowEdgeLayer: React.FC<WorkflowEdgeLayerProps> = ({
  width,
  height,
  edges,
  geometries,
  selectedNodeId,
  join,
  pulsingEdgeIds,
  joinPulseActive,
  enhancedVisuals,
  reducedMotion,
  paused,
}) => {
  const uid = useId().replace(/:/g, '');
  const mintTealId = `wf-grad-mint-${uid}`;
  const iceVioletId = `wf-grad-holdout-${uid}`;
  const amberId = `wf-grad-amber-${uid}`;
  const allowMotion = enhancedVisuals && !reducedMotion && !paused;

  if (width <= 0 || height <= 0) return null;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="pointer-events-none absolute inset-0 z-[1] overflow-visible"
      aria-hidden="true"
      data-testid="workflow-edge-svg"
    >
      <defs>
        <linearGradient id={mintTealId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#2D6A4F" />
          <stop offset="100%" stopColor="#4F9376" />
        </linearGradient>
        <linearGradient id={iceVioletId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#566894" />
          <stop offset="100%" stopColor="#7C8EB8" />
        </linearGradient>
        <linearGradient id={amberId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#C4781D" />
          <stop offset="100%" stopColor="#DF9C41" />
        </linearGradient>
      </defs>

      {edges
        .filter((e) => e.visible)
        .map((edge) => {
          const geom = geometries[edge.id];
          if (!geom) return null;

          const isConnectedToSelection =
            edge.from === selectedNodeId || edge.to === selectedNodeId;
          const isHoldout = edge.lane === 'holdout';
          const isFeedback = edge.lane === 'feedback';
          const isBlocked = edge.state === 'blocked';
          const isLit = edge.state === 'active' || edge.state === 'ready';

          // For evaluation join legs, respect partial-join illumination
          const isJoinLeg = edge.id === 'e-train-eval' || edge.id === 'e-holdout-eval';
          const joinLegLit =
            edge.id === 'e-train-eval'
              ? join.devReady
              : edge.id === 'e-holdout-eval'
                ? join.holdoutReady
                : isLit;

          const strokePaint = isFeedback
            ? '#C4781D'
            : isBlocked
              ? `url(#${amberId})`
              : isHoldout
                ? joinLegLit || isLit
                  ? `url(#${iceVioletId})`
                  : '#A7B1C6'
                : joinLegLit || isLit
                  ? `url(#${mintTealId})`
                  : '#BEBDB3';

          const strokeWidth = isConnectedToSelection ? 3 : joinLegLit || isLit ? 2.5 : 2;
          const strokeDasharray = isFeedback
            ? '6 5'
            : !joinLegLit && !isLit && !isBlocked
              ? '5 5'
              : undefined;

          const shouldPulse =
            allowMotion &&
            (pulsingEdgeIds.has(edge.id) || (isJoinLeg && joinPulseActive && join.status === 'both-ready'));

          return (
            <g key={edge.id} data-edge-id={edge.id} data-edge-state={edge.state}>
              {/* Subtle porcelain outline under-stroke for crisp 2D cartoon wire separation */}
              <path
                d={geom.pathD}
                fill="none"
                stroke="#FCFBF8"
                strokeWidth={strokeWidth + 2.5}
                strokeLinecap="round"
                opacity={0.75}
              />

              {/* Base static routed path */}
              <path
                d={geom.pathD}
                fill="none"
                stroke={strokePaint}
                strokeWidth={strokeWidth}
                strokeDasharray={strokeDasharray}
                strokeLinecap="round"
                opacity={isConnectedToSelection ? 1 : joinLegLit || isLit || isBlocked ? 0.92 : 0.78}
              />

              {/* One-shot directional light pulse on real state transition or evaluation join */}
              {shouldPulse && (
                <path
                  d={geom.pathD}
                  fill="none"
                  stroke={isHoldout ? '#697EB0' : '#2D6A4F'}
                  strokeWidth={3.5}
                  strokeLinecap="round"
                  pathLength={100}
                  className="wf-edge-pulse"
                />
              )}

              {/* Subtle directional arrowhead at target port */}
              <circle
                cx={geom.x2}
                cy={geom.y2}
                r={isConnectedToSelection ? 4 : 3}
                fill={
                  isBlocked
                    ? '#C4781D'
                    : isHoldout
                      ? joinLegLit || isLit
                        ? '#566894'
                        : '#9CA8BF'
                      : joinLegLit || isLit
                        ? '#2D6A4F'
                        : '#ACA99E'
                }
              />

              {/* Lane label pill-free text */}
              {edge.label && (
                <text
                  x={geom.labelX}
                  y={geom.labelY}
                  textAnchor="middle"
                  stroke="#FCFBF8"
                  strokeWidth={3.5}
                  paintOrder="stroke"
                  className="fill-[#35433B] font-sans text-[12px] font-semibold"
                >
                  {edge.label}
                </text>
              )}
            </g>
          );
        })}
    </svg>
  );
};
