import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type {
  WorkflowEdgeId,
  WorkflowEdgeModel,
  WorkflowNodeId,
} from '../../engine/workflowGraph';
import type { MeasuredEdgeGeometry } from './WorkflowEdgeLayer';

export interface WorkflowDepthCanvasProps {
  width: number;
  height: number;
  edges: WorkflowEdgeModel[];
  geometries: Partial<Record<WorkflowEdgeId, MeasuredEdgeGeometry>>;
  selectedNodeId: WorkflowNodeId;
  onWebGlUnavailable: () => void;
}

interface TraceCurveSpec {
  id: WorkflowEdgeId;
  points: THREE.Vector3[];
  colorHex: string;
  opacity: number;
}

function toSceneCoords(
  px: number,
  py: number,
  width: number,
  height: number,
  z: number
): THREE.Vector3 {
  return new THREE.Vector3(px - width / 2, height / 2 - py, z);
}

/**
 * Demand-rendered decorative Three.js layer aligned to the exact same measured DOM anchors
 * as the SVG edge layer. Zero per-frame React setState, zero post-processing, zero shadow maps,
 * zero GPU picking, capped DPR <= 1.5, and full resource disposal on unmount.
 */
const DepthTracesScene: React.FC<{
  width: number;
  height: number;
  edges: WorkflowEdgeModel[];
  geometries: Partial<Record<WorkflowEdgeId, MeasuredEdgeGeometry>>;
  selectedNodeId: WorkflowNodeId;
}> = ({ width, height, edges, geometries, selectedNodeId }) => {
  const { invalidate, camera } = useThree();

  // Keep orthographic camera matched 1:1 to DOM pixel space
  useEffect(() => {
    if (camera instanceof THREE.OrthographicCamera) {
      camera.left = -width / 2;
      camera.right = width / 2;
      camera.top = height / 2;
      camera.bottom = -height / 2;
      camera.near = -100;
      camera.far = 100;
      camera.position.set(0, 0, 20);
      camera.updateProjectionMatrix();
      invalidate();
    }
  }, [camera, width, height, invalidate]);

  const specs = useMemo<TraceCurveSpec[]>(() => {
    const out: TraceCurveSpec[] = [];
    for (const edge of edges) {
      if (!edge.visible) continue;
      const geom = geometries[edge.id];
      if (!geom) continue;
      if (edge.state === 'inactive') continue;

      const isHoldout = edge.lane === 'holdout';
      const isBlocked = edge.state === 'blocked';
      const isConnected = edge.from === selectedNodeId || edge.to === selectedNodeId;
      const z = isConnected ? 2 : 0;

      const dx = Math.max(40, Math.abs(geom.x2 - geom.x1) * 0.48);
      const p0 = toSceneCoords(geom.x1, geom.y1, width, height, z);
      const p1 = toSceneCoords(geom.x1 + dx, geom.y1, width, height, z);
      const p2 = toSceneCoords(geom.x2 - dx, geom.y2, width, height, z);
      const p3 = toSceneCoords(geom.x2, geom.y2, width, height, z);

      const curve = new THREE.CubicBezierCurve3(p0, p1, p2, p3);
      out.push({
        id: edge.id,
        points: curve.getPoints(24),
        colorHex: isBlocked ? '#F59E0B' : isHoldout ? '#60A5FA' : '#34D399',
        opacity: isConnected ? 0.32 : 0.16,
      });
    }
    return out;
  }, [edges, geometries, width, height, selectedNodeId]);

  const lineObjects = useMemo(() => {
    return specs.map((spec) => {
      const geometry = new THREE.BufferGeometry().setFromPoints(spec.points);
      const material = new THREE.LineBasicMaterial({
        color: spec.colorHex,
        transparent: true,
        opacity: spec.opacity,
        depthWrite: false,
      });
      const line = new THREE.Line(geometry, material);
      return { id: spec.id, line, geometry, material };
    });
  }, [specs]);

  // Explicit disposal whenever geometry/material set updates or unmounts
  useEffect(() => {
    invalidate();
    return () => {
      for (const item of lineObjects) {
        item.geometry.dispose();
        item.material.dispose();
      }
    };
  }, [lineObjects, invalidate]);

  return (
    <group>
      {lineObjects.map((item) => (
        <primitive key={item.id} object={item.line} />
      ))}
    </group>
  );
};

const WorkflowDepthCanvas: React.FC<WorkflowDepthCanvasProps> = ({
  width,
  height,
  edges,
  geometries,
  selectedNodeId,
  onWebGlUnavailable,
}) => {
  const lostListenerRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      lostListenerRef.current?.();
      lostListenerRef.current = null;
    };
  }, []);

  if (width <= 0 || height <= 0) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-0"
      aria-hidden="true"
      data-testid="workflow-depth-canvas"
    >
      <Canvas
        orthographic
        frameloop="demand"
        dpr={[1, 1.5]}
        gl={{
          alpha: true,
          antialias: true,
          depth: false,
          stencil: false,
          powerPreference: 'low-power',
          preserveDrawingBuffer: false,
        }}
        camera={{ position: [0, 0, 20], near: -100, far: 100 }}
        onCreated={({ gl }) => {
          const canvasEl = gl.domElement;
          const handleContextLost = (e: Event) => {
            e.preventDefault();
            onWebGlUnavailable();
          };
          canvasEl.addEventListener('webglcontextlost', handleContextLost, false);
          lostListenerRef.current = () => {
            canvasEl.removeEventListener('webglcontextlost', handleContextLost, false);
          };
        }}
        style={{ width: `${width}px`, height: `${height}px`, pointerEvents: 'none' }}
      >
        <DepthTracesScene
          width={width}
          height={height}
          edges={edges}
          geometries={geometries}
          selectedNodeId={selectedNodeId}
        />
      </Canvas>
    </div>
  );
};

export default WorkflowDepthCanvas;
