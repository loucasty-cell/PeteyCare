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
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#14B8A6" />
        </linearGradient>
        <linearGradient id={iceVioletId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#8B5CF6" />
        </linearGradient>
        <linearGradient id={amberId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#FBBF24" />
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
            ? '#F59E0B'
            : isBlocked
              ? `url(#${amberId})`
              : isHoldout
                ? joinLegLit || isLit
                  ? `url(#${iceVioletId})`
                  : '#3B4C73'
                : joinLegLit || isLit
                  ? `url(#${mintTealId})`
                  : '#344A3F';

          const strokeWidth = isConnectedToSelection ? 2.5 : joinLegLit || isLit ? 2 : 1.5;
          const strokeDasharray = isFeedback
            ? '5 5'
            : !joinLegLit && !isLit && !isBlocked
              ? '4 4'
              : undefined;

          const shouldPulse =
            allowMotion &&
            (pulsingEdgeIds.has(edge.id) || (isJoinLeg && joinPulseActive && join.status === 'both-ready'));

          return (
            <g key={edge.id} data-edge-id={edge.id} data-edge-state={edge.state}>
              {/* Base static routed path */}
              <path
                d={geom.pathD}
                fill="none"
                stroke={strokePaint}
                strokeWidth={strokeWidth}
                strokeDasharray={strokeDasharray}
                strokeLinecap="round"
                opacity={isConnectedToSelection ? 1 : joinLegLit || isLit || isBlocked ? 0.9 : 0.55}
              />

              {/* One-shot directional light pulse on real state transition or evaluation join */}
              {shouldPulse && (
                <path
                  d={geom.pathD}
                  fill="none"
                  stroke={isHoldout ? '#93C5FD' : '#A7F3D0'}
                  strokeWidth={3}
                  strokeLinecap="round"
                  pathLength={100}
                  className="wf-edge-pulse"
                />
              )}

              {/* Subtle directional arrowhead at target port */}
              <circle
                cx={geom.x2}
                cy={geom.y2}
                r={isConnectedToSelection ? 3.5 : 2.5}
                fill={
                  isBlocked
                    ? '#FBBF24'
                    : isHoldout
                      ? joinLegLit || isLit
                        ? '#A78BFA'
                        : '#4B618F'
                      : joinLegLit || isLit
                        ? '#34D399'
                        : '#466154'
                }
              />

              {/* Lane label pill-free text */}
              {edge.label && (
                <text
                  x={geom.labelX}
                  y={geom.labelY}
                  textAnchor="middle"
                  className="fill-[#B7C9BE] font-mono text-[10px]"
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
