import React, {
  ComponentRef,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  ContactShadows,
  Environment,
  Html,
  Lightformer,
  OrbitControls,
} from '@react-three/drei';
import {
  Activity,
  Camera,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Droplets,
  Eye,
  Layers,
  RotateCcw,
  RotateCw,
  Sparkles,
  Tag,
  Waves,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getSpeciesById } from '../engine/careEngine';
import {
  SubstrateEvaluationInput,
  SubstrateEvaluationResult,
} from '../engine/botanicalScience';
import {
  deriveSubstratePorosityModel,
  PoreNode,
  RootDepthTelemetryReading,
  RootPrimitiveArchitecture,
  SubstratePorosityModel,
} from '../engine/substratePorosityModel';
import {
  MappedSensorArray3DState,
  SoilHydraulicPresetId,
} from '../engine/sensorArrayMapper';
import {
  computeLocalTipUptakeEfficiency01,
  SoilNutrientUptakeEvaluation,
} from '../engine/soilNutrientModel';
import { CarbonMaterialType } from '../types/annotation';
import { LeafShape } from '../types/lab';
import { PlatformTelemetryRecord } from '../store/PlatformContext';
import { drawPeteyLogoOnCanvas } from './PeteyLogo';

export interface HydrologyChamber3DProps {
  speciesId: string;
  potHeightCm: number;
  stoneLayerCm: number;
  carbonLayerCm: number;
  carbonMaterial: CarbonMaterialType;
  hasDrainageHole: boolean;
  soilMixType: SubstrateEvaluationInput['soilMixType'];
  compactionLevel: SubstrateEvaluationInput['compactionLevel'];
  stratEval: SubstrateEvaluationResult;
  telemetryRecord?: PlatformTelemetryRecord | null;
  telemetryLabel?: string | null;
  sensorArrayState?: MappedSensorArray3DState | null;
  rootDepthReading?: RootDepthTelemetryReading | null;
  soilHydraulicPreset?: SoilHydraulicPresetId | null;
  /** Optional simulated moisture % (0-100) from the diffusion slider (inferred counterfactual). */
  simulatedMoisturePct?: number | null;
  /** Monotonic trigger incremented whenever the moisture slider moves to launch a GLSL diffusion wave. */
  moistureChangeNonce?: number;
  /** Optional simulated soil NPK nutrient uptake evaluation driving 3D root-tip shaders. */
  nutrientEvaluation?: SoilNutrientUptakeEvaluation | null;
  onSwitchTo2D?: () => void;
  onRequestSnapshot?: () => void;
}

export interface HydrologySnapshotResult {
  blob: Blob;
  width: number;
  height: number;
  filename: string;
  capturedAtIso: string;
}

export interface HydrologyChamber3DHandle {
  captureHighResSnapshot: (options?: {
    kewAcceptedName?: string;
    experimentLabel?: string | null;
    scaleFactor?: number;
  }) => Promise<HydrologySnapshotResult | null>;
}

type CameraPreset = 'cutaway' | 'porosity' | 'roots' | 'deepTip' | 'underside' | 'rim';

type CameraStepCommand = {
  type: 'zoomIn' | 'zoomOut' | 'orbitLeft' | 'orbitRight';
  nonce: number;
};

const ORBIT_MIN_DISTANCE = 1.15;
const ORBIT_MAX_DISTANCE = 8.5;
const ORBIT_DEFAULT_DISTANCE = 4.95;

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  cutaway: { pos: [3.2, 2.35, 3.65], target: [0, 0.96, 0] },
  porosity: { pos: [2.05, 1.38, 2.25], target: [0, 0.88, 0] },
  roots: { pos: [2.25, 0.96, 2.35], target: [0, 0.62, 0] },
  deepTip: { pos: [1.55, 0.68, 1.65], target: [0, 0.48, 0] },
  underside: { pos: [2.05, 0.24, 2.15], target: [0, 0.62, 0] },
  rim: { pos: [0.42, 3.95, 2.28], target: [0, 1.3, 0] },
};

// Module-scoped scratch instances — zero GC churn during matrix population, orbit math, or flow simulation
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _flowDir = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _orbitOffset = new THREE.Vector3();
const _orbitSpherical = new THREE.Spherical();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createProceduralSoilTexture(
  soilMixType: SubstrateEvaluationInput['soilMixType'],
  compactionLevel: SubstrateEvaluationInput['compactionLevel'],
  hasBiochar: boolean,
  soilHydraulicPreset: SoilHydraulicPresetId | null,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const baseHex =
      soilHydraulicPreset === 'clay'
        ? '#6B4837'
        : soilHydraulicPreset === 'sandy_loam'
          ? '#8A7659'
          : soilHydraulicPreset === 'bark_pumice'
            ? '#523C2B'
            : soilHydraulicPreset === 'loam'
              ? '#4D3B2C'
              : soilMixType === 'gritty-succulent'
                ? '#7D6A54'
                : soilMixType === 'chunky-aroid'
                  ? '#5A4331'
                  : soilMixType === 'moisture-aerated'
                    ? '#4E3C2D'
                    : '#3D2F23';
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);

    let seed = 4217;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const isClay = soilHydraulicPreset === 'clay';
    const isSandy = soilHydraulicPreset === 'sandy_loam' || soilMixType === 'gritty-succulent';
    const isChunky = soilHydraulicPreset === 'bark_pumice' || soilMixType === 'chunky-aroid';
    const grainCount = isClay ? 440 : compactionLevel === 'compacted' ? 540 : 920;

    for (let i = 0; i < grainCount; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = isClay
        ? 0.9 + rand() * 1.8
        : isChunky
          ? 2 + rand() * 5.2
          : isSandy
            ? 1.4 + rand() * 3.2
            : 1 + rand() * 2.4;
      const roll = rand();
      if (hasBiochar && roll < 0.22) {
        ctx.fillStyle = '#191D1B';
      } else if (isClay) {
        ctx.fillStyle = roll < 0.35 ? '#845944' : roll < 0.7 ? '#593A2B' : '#9B6F56';
      } else if (isSandy && roll < 0.58) {
        ctx.fillStyle = roll < 0.32 ? '#D5C7AE' : '#B19F82';
      } else if (isChunky && roll < 0.48) {
        ctx.fillStyle = roll < 0.24 ? '#8B6242' : '#DCD7CA';
      } else if (roll < 0.16) {
        ctx.fillStyle = '#D6D2C7';
      } else {
        ctx.fillStyle = roll < 0.5 ? '#35261A' : '#6A513C';
      }
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  texture.anisotropy = Math.max(1, maxAnisotropy);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Fixed-capacity InstancedMesh primitive for pebbles, carbon chunks, and pore-space fields.
 * Updates instance count, matrices, and colors in place without remounting GPU buffers
 * during rapid experimental timeline scrubbing.
 */
const NodeInstancedField: React.FC<{
  nodes: PoreNode[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  maxCapacity?: number;
  scaleStretch?: [number, number, number];
  renderOrder?: number;
}> = ({
  nodes,
  geometry,
  material,
  maxCapacity = 256,
  scaleStretch = [1, 1, 1],
  renderOrder = 0,
}) => {
  const meshRef = useRef<THREE.InstancedMesh | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  const stretchX = scaleStretch[0];
  const stretchY = scaleStretch[1];
  const stretchZ = scaleStretch[2];

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const count = Math.min(nodes.length, maxCapacity);
    mesh.count = count;

    for (let i = 0; i < count; i++) {
      const n = nodes[i];
      _pos.set(n.x, n.y, n.z);
      _euler.set(n.rotX, n.rotY, n.rotZ);
      _quat.setFromEuler(_euler);
      _scale.set(n.scale * stretchX, n.scale * stretchY, n.scale * stretchZ);
      _mat4.compose(_pos, _quat, _scale);
      mesh.setMatrixAt(i, _mat4);
      _color.setHex(n.colorHex);
      mesh.setColorAt(i, _color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (count > 0) {
      mesh.computeBoundingSphere();
    }
    invalidate();
  }, [nodes, maxCapacity, stretchX, stretchY, stretchZ, invalidate]);

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, maxCapacity]}
      visible={nodes.length > 0}
      frustumCulled={false}
      renderOrder={renderOrder}
    />
  );
};

/**
 * 270-degree cutaway terracotta container with open drainage collar or sealed base cue.
 */
const TerracottaCutawayPot: React.FC<{
  model: SubstratePorosityModel;
  hasDrainageHole: boolean;
  castShadow: boolean;
}> = ({ model, hasDrainageHole, castShadow }) => {
  const potGeometry = useMemo(() => {
    const drainR = hasDrainageHole ? 0.16 : 0.01;
    const pts = [
      new THREE.Vector2(drainR, 0),
      new THREE.Vector2(model.outerBottomR, 0),
      new THREE.Vector2(model.outerTopR, model.potH - 0.11),
      new THREE.Vector2(model.outerTopR + 0.055, model.potH - 0.09),
      new THREE.Vector2(model.outerTopR + 0.055, model.potH),
      new THREE.Vector2(model.innerTopR, model.potH),
      new THREE.Vector2(model.innerTopR, model.potH - 0.06),
      new THREE.Vector2(model.innerBottomR, model.baseFloorY),
      new THREE.Vector2(drainR, model.baseFloorY),
    ];
    return new THREE.LatheGeometry(pts, 44, model.cutawayStart, model.cutawayLength);
  }, [
    hasDrainageHole,
    model.outerBottomR,
    model.outerTopR,
    model.innerBottomR,
    model.innerTopR,
    model.potH,
    model.baseFloorY,
    model.cutawayStart,
    model.cutawayLength,
  ]);

  useEffect(() => () => potGeometry.dispose(), [potGeometry]);

  return (
    <group>
      <mesh geometry={potGeometry} castShadow={castShadow} receiveShadow={castShadow}>
        <meshStandardMaterial
          color="#C27757"
          roughness={0.78}
          metalness={0.02}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, model.baseFloorY + 0.004, 0]}>
        {hasDrainageHole ? (
          <ringGeometry
            args={[0.16, model.innerBottomR, 32, 1, model.cutawayStart, model.cutawayLength]}
          />
        ) : (
          <circleGeometry
            args={[model.innerBottomR, 32, model.cutawayStart, model.cutawayLength]}
          />
        )}
        <meshStandardMaterial
          color={hasDrainageHole ? '#9B5A3F' : '#6B2822'}
          roughness={0.86}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
};

/**
 * Cutaway substrate matrix column + cross-section faces with optional X-Ray translucency
 * so interior porosity pores and root branches remain clearly inspectable.
 */
const SubstrateMatrixColumn: React.FC<{
  model: SubstratePorosityModel;
  soilMixType: SubstrateEvaluationInput['soilMixType'];
  compactionLevel: SubstrateEvaluationInput['compactionLevel'];
  hasBiochar: boolean;
  soilHydraulicPreset: SoilHydraulicPresetId | null;
  soilXRay: boolean;
  receiveShadow: boolean;
}> = ({
  model,
  soilMixType,
  compactionLevel,
  hasBiochar,
  soilHydraulicPreset,
  soilXRay,
  receiveShadow,
}) => {
  const gl = useThree((s) => s.gl);
  const maxAniso = gl.capabilities.getMaxAnisotropy();

  const soilTexture = useMemo(
    () =>
      createProceduralSoilTexture(
        soilMixType,
        compactionLevel,
        hasBiochar,
        soilHydraulicPreset,
        maxAniso
      ),
    [soilMixType, compactionLevel, hasBiochar, soilHydraulicPreset, maxAniso]
  );

  useEffect(() => () => soilTexture.dispose(), [soilTexture]);

  const rBot = model.radiusAtY(model.soilBottomY);
  const rTop = model.radiusAtY(model.soilTopY);

  const cutFaceGeometry = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, model.soilBottomY);
    shape.lineTo(rBot, model.soilBottomY);
    shape.lineTo(rTop, model.soilTopY);
    shape.lineTo(0, model.soilTopY);
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  }, [model.soilBottomY, model.soilTopY, rBot, rTop]);

  useEffect(() => () => cutFaceGeometry.dispose(), [cutFaceGeometry]);

  const matrixOpacity = soilXRay ? 0.24 : 0.96;

  return (
    <group>
      <mesh
        position={[0, model.soilBottomY + model.soilH / 2, 0]}
        receiveShadow={receiveShadow}
      >
        <cylinderGeometry
          args={[rTop, rBot, model.soilH, 36, 1, false, model.cutawayStart, model.cutawayLength]}
        />
        <meshStandardMaterial
          map={soilTexture}
          roughness={0.94}
          metalness={0}
          transparent={soilXRay}
          opacity={matrixOpacity}
          depthWrite={!soilXRay}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Two cutaway wedge cross-section faces */}
      <mesh
        geometry={cutFaceGeometry}
        rotation={[0, model.cutawayStart - Math.PI / 2, 0]}
      >
        <meshStandardMaterial
          map={soilTexture}
          roughness={0.95}
          transparent={soilXRay}
          opacity={matrixOpacity}
          depthWrite={!soilXRay}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh
        geometry={cutFaceGeometry}
        rotation={[0, model.cutawayStart + model.cutawayLength - Math.PI / 2, 0]}
      >
        <meshStandardMaterial
          map={soilTexture}
          roughness={0.95}
          transparent={soilXRay}
          opacity={matrixOpacity}
          depthWrite={!soilXRay}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Perimeter Watering Ring (keeps stem crown dry) */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, model.soilTopY + 0.014, 0]}
      >
        <ringGeometry args={[rTop * 0.56, rTop * 0.84, 36]} />
        <meshBasicMaterial
          color="#1E4332"
          transparent
          opacity={0.28}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
};

const WATER_DIFFUSION_VERTEX_SHADER = /* glsl */ `
  uniform float uSoilTopY;
  uniform float uSoilBottomY;
  uniform float uOuterR;

  varying float vDepth01;
  varying float vRadial01;
  varying float vAngle;

  void main() {
    // Local Y is aligned to [uSoilBottomY, uSoilTopY] for both cylinder & cutaway faces,
    // keeping vDepth01 exact even when Explode Layers translates soilGroupRef along Y.
    float colH = max(0.05, uSoilTopY - uSoilBottomY);
    vDepth01 = clamp((uSoilTopY - position.y) / colH, 0.0, 1.0);
    vRadial01 = clamp(length(position.xz) / max(0.1, uOuterR), 0.0, 1.0);

    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vAngle = atan(worldPos.z, worldPos.x);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WATER_DIFFUSION_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uFrontDepth;
  uniform float uMoisture01;
  uniform float uPulseStrength;
  uniform float uPulseDirection;
  uniform float uLateralSpread;
  uniform float uRootZoneBottom01;
  uniform float uSpeed;
  uniform float uSurfaceRingBoost;

  varying float vDepth01;
  varying float vRadial01;
  varying float vAngle;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
  }

  float fbm2(vec2 p) {
    float n = valueNoise(p) * 0.65;
    n += valueNoise(p * 2.15 + vec2(3.7, 1.9)) * 0.35;
    return n;
  }

  void main() {
    // Capillary fingering noise: coarse high-K_sat media forms deeper narrow fingers,
    // low-K_sat clay forms smoother wide lateral wetting bulbs.
    float fingerFreq = mix(7.5, 3.2, uLateralSpread);
    float fingerAmp = mix(0.15, 0.055, uLateralSpread);
    vec2 noiseCoord = vec2(
      vAngle * fingerFreq + vRadial01 * 2.6,
      vDepth01 * 6.0 - uTime * uSpeed * 0.55
    );
    float n = fbm2(noiseCoord);
    float nFine = valueNoise(vec2(vAngle * 11.0 + vRadial01 * 5.0, vDepth01 * 12.0 - uTime * uSpeed * 1.1));

    // Perimeter watering ring entry profile: enters primarily around outer ring (0.35..0.92),
    // keeping central stem crown dry at top, then diffusing laterally inward with depth.
    float crownDryness = smoothstep(0.06, 0.24 + (1.0 - vDepth01) * 0.16, vRadial01 + vDepth01 * (0.28 + uLateralSpread * 0.34));
    float perimeterEntry = mix(0.62, 1.12, crownDryness);

    float distortedDepth = vDepth01 + (n - 0.5) * fingerAmp;

    // 1. Advancing wetting front body (from surface 0.0 down to uFrontDepth)
    float bodyMask = 1.0 - smoothstep(uFrontDepth - 0.065, uFrontDepth + 0.035, distortedDepth);

    // 2. Luminous hydraulic head meniscus right along the descending diffusion front
    float frontBand = exp(-pow((distortedDepth - uFrontDepth) / 0.058, 2.0));

    // 3. Harmonic downward capillary seepage waves traveling behind the wetting front
    float rippleWave = 0.5 + 0.5 * sin(vDepth01 * 30.0 - uTime * (2.6 + uSpeed * 2.4) + n * 4.5);
    float fineVeins = smoothstep(0.46, 0.84, nFine) * bodyMask;

    // 4. Root-zone arrival zone (highlights rhizosphere contact when front reaches root depth)
    float rootBand = exp(-pow((vDepth01 - uRootZoneBottom01) / 0.13, 2.0));
    float rootReached = smoothstep(uRootZoneBottom01 - 0.12, uRootZoneBottom01 + 0.04, uFrontDepth);
    float rootAbsorption = rootBand * rootReached * uMoisture01;

    // 5. Surface watering-rim splash sheen during active moisture increase
    float surfaceSheen = exp(-vDepth01 * 9.5) * uSurfaceRingBoost * crownDryness;

    // Physical botanical palette (cerulean capillary water, bright aqua wetting meniscus,
    // emerald-teal rhizosphere uptake glow, or warm ochre evaporative drying wave)
    vec3 deepWaterCol = vec3(0.11, 0.44, 0.62);
    vec3 brightFrontCol = vec3(0.24, 0.74, 0.88);
    vec3 rootUptakeCol = vec3(0.18, 0.68, 0.52);
    vec3 dryRecedeCol = vec3(0.76, 0.55, 0.30);

    float isWetting = step(0.0, uPulseDirection);
    vec3 activeFrontCol = mix(dryRecedeCol, brightFrontCol, isWetting);

    vec3 col = mix(deepWaterCol, activeFrontCol, clamp(frontBand * 0.85 + rippleWave * 0.22, 0.0, 1.0));
    col = mix(col, rootUptakeCol, clamp(rootAbsorption * 0.78, 0.0, 0.72));
    col += activeFrontCol * surfaceSheen * 0.45;
    col += vec3(0.16, 0.48, 0.58) * fineVeins * 0.24;

    // Opacity calibrated to stay vivid yet keep interior root branches & pores legible
    float steadyAlpha = bodyMask * (0.14 + uMoisture01 * 0.28) * perimeterEntry;
    float pulseAlpha = frontBand * (0.28 + uPulseStrength * 0.48) * perimeterEntry;
    float rootAlpha = rootAbsorption * (0.18 + uPulseStrength * 0.22);
    float rippleAlpha = bodyMask * rippleWave * (0.04 + uPulseStrength * 0.09) * uMoisture01;

    float alpha = clamp(steadyAlpha + pulseAlpha + rootAlpha + rippleAlpha + surfaceSheen * 0.34, 0.0, 0.76);
    if (alpha < 0.015) discard;

    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Custom GLSL ShaderMaterial animation visualizing capillary water diffusion
 * descending from the perimeter watering surface down to the root zone whenever
 * the moisture slider is moved, modulated by active soil K_sat hydraulic conductivity.
 */
const WaterDiffusionShaderOverlay3D: React.FC<{
  model: SubstratePorosityModel;
  sensorArrayState: MappedSensorArray3DState | null;
  targetMoisture01: number;
  moistureChangeNonce: number;
  visible: boolean;
  isSoftwareGl: boolean;
}> = ({
  model,
  sensorArrayState,
  targetMoisture01,
  moistureChangeNonce,
  visible,
  isSoftwareGl,
}) => {
  const invalidate = useThree((s) => s.invalidate);

  const rBot = model.radiusAtY(model.soilBottomY);
  const rTop = model.radiusAtY(model.soilTopY);
  const soilColumnH = Math.max(0.1, model.soilTopY - model.soilBottomY);
  const rootZoneBottom01 = THREE.MathUtils.clamp(
    (model.soilTopY - model.rootArchitecture.deepestTipY) / soilColumnH,
    0.18,
    0.94
  );

  // Target steady diffusion penetration depth scales with moisture level & root depth
  const targetPenetrationDepth = THREE.MathUtils.clamp(
    Math.max(rootZoneBottom01 * 0.65, targetMoisture01 * 1.02),
    0.14,
    0.98
  );
  const infiltrationSpeed = sensorArrayState
    ? 0.42 + sensorArrayState.infiltrationVelocity01 * 0.95
    : 0.78;
  const lateralSpread = sensorArrayState ? sensorArrayState.lateralSpread01 : 0.52;

  const animRef = useRef({
    time: 0,
    frontDepth: targetPenetrationDepth,
    moisture01: targetMoisture01,
    pulseStrength: 0.2,
    pulseDirection: 1,
    surfaceRingBoost: 0,
    prevMoisture01: targetMoisture01,
    lastNonce: moistureChangeNonce,
    frameAcc: 0,
  });

  const shaderMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uSoilTopY: { value: model.soilTopY },
          uSoilBottomY: { value: model.soilBottomY },
          uOuterR: { value: Math.max(rTop, rBot) },
          uFrontDepth: { value: targetPenetrationDepth },
          uMoisture01: { value: targetMoisture01 },
          uPulseStrength: { value: 0.2 },
          uPulseDirection: { value: 1.0 },
          uLateralSpread: { value: lateralSpread },
          uRootZoneBottom01: { value: rootZoneBottom01 },
          uSpeed: { value: infiltrationSpeed },
          uSurfaceRingBoost: { value: 0.0 },
        },
        vertexShader: WATER_DIFFUSION_VERTEX_SHADER,
        fragmentShader: WATER_DIFFUSION_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    // Recreate shader only once; update physical uniforms smoothly in effects / useFrame
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const shellGeometry = useMemo(() => {
    const geo = new THREE.CylinderGeometry(
      rTop + 0.008,
      rBot + 0.008,
      model.soilH,
      40,
      1,
      false,
      model.cutawayStart,
      model.cutawayLength
    );
    geo.translate(0, model.soilBottomY + model.soilH / 2, 0);
    return geo;
  }, [rTop, rBot, model.soilH, model.soilBottomY, model.cutawayStart, model.cutawayLength]);

  const cutFaceGeometry = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, model.soilBottomY);
    shape.lineTo(rBot - 0.004, model.soilBottomY);
    shape.lineTo(rTop - 0.004, model.soilTopY);
    shape.lineTo(0, model.soilTopY);
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  }, [model.soilBottomY, model.soilTopY, rBot, rTop]);

  useEffect(() => {
    return () => {
      shaderMaterial.dispose();
    };
  }, [shaderMaterial]);

  useEffect(() => {
    return () => {
      shellGeometry.dispose();
    };
  }, [shellGeometry]);

  useEffect(() => {
    return () => {
      cutFaceGeometry.dispose();
    };
  }, [cutFaceGeometry]);

  // Keep geometric & hydraulic uniforms synchronized without recreating the shader program
  useEffect(() => {
    shaderMaterial.uniforms.uSoilTopY.value = model.soilTopY;
    shaderMaterial.uniforms.uSoilBottomY.value = model.soilBottomY;
    shaderMaterial.uniforms.uOuterR.value = Math.max(rTop, rBot);
    shaderMaterial.uniforms.uLateralSpread.value = lateralSpread;
    shaderMaterial.uniforms.uRootZoneBottom01.value = rootZoneBottom01;
    shaderMaterial.uniforms.uSpeed.value = infiltrationSpeed;
    invalidate();
  }, [
    shaderMaterial,
    model.soilTopY,
    model.soilBottomY,
    rTop,
    rBot,
    lateralSpread,
    rootZoneBottom01,
    infiltrationSpeed,
    invalidate,
  ]);

  // Launch a crisp surface-to-root diffusion wave whenever the moisture slider moves
  useEffect(() => {
    const state = animRef.current;
    const delta = targetMoisture01 - state.prevMoisture01;
    const nonceTriggered = moistureChangeNonce !== state.lastNonce;

    if (nonceTriggered || Math.abs(delta) > 0.015) {
      const wetting = delta >= -0.005;
      state.pulseDirection = wetting ? 1.0 : -1.0;
      if (wetting) {
        // Restart wetting front right below the watering surface so user watches it
        // diffuse downward through the soil column into the root zone
        state.frontDepth = Math.min(state.frontDepth, 0.05);
        state.surfaceRingBoost = 1.0;
      } else {
        state.surfaceRingBoost = 0.25;
      }
      state.pulseStrength = 1.0;
      state.prevMoisture01 = targetMoisture01;
      state.lastNonce = moistureChangeNonce;
      invalidate();
    }
  }, [targetMoisture01, moistureChangeNonce, invalidate]);

  useFrame((_state, rawDelta) => {
    if (!visible) return;
    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    const st = animRef.current;

    if (isSoftwareGl) {
      st.frameAcc += dt;
      if (st.frameAcc < 0.045) {
        invalidate();
        return;
      }
      st.time += st.frameAcc;
      const stepDt = st.frameAcc;
      st.frameAcc = 0;

      const frontRate = st.pulseDirection > 0 ? 0.55 * infiltrationSpeed : 0.45 * infiltrationSpeed;
      if (st.frontDepth < targetPenetrationDepth) {
        st.frontDepth = Math.min(targetPenetrationDepth, st.frontDepth + stepDt * frontRate);
      } else {
        st.frontDepth = THREE.MathUtils.damp(st.frontDepth, targetPenetrationDepth, 2.4, stepDt);
      }
      st.moisture01 = THREE.MathUtils.damp(st.moisture01, targetMoisture01, 4.5, stepDt);
      st.pulseStrength = THREE.MathUtils.damp(st.pulseStrength, 0.14, 1.35, stepDt);
      st.surfaceRingBoost = THREE.MathUtils.damp(st.surfaceRingBoost, 0.0, 2.2, stepDt);
    } else {
      st.time += dt;
      const frontRate = st.pulseDirection > 0 ? 0.55 * infiltrationSpeed : 0.45 * infiltrationSpeed;
      if (st.frontDepth < targetPenetrationDepth) {
        st.frontDepth = Math.min(targetPenetrationDepth, st.frontDepth + dt * frontRate);
      } else {
        st.frontDepth = THREE.MathUtils.damp(st.frontDepth, targetPenetrationDepth, 2.4, dt);
      }
      st.moisture01 = THREE.MathUtils.damp(st.moisture01, targetMoisture01, 4.5, dt);
      st.pulseStrength = THREE.MathUtils.damp(st.pulseStrength, 0.14, 1.35, dt);
      st.surfaceRingBoost = THREE.MathUtils.damp(st.surfaceRingBoost, 0.0, 2.2, dt);
    }

    shaderMaterial.uniforms.uTime.value = st.time;
    shaderMaterial.uniforms.uFrontDepth.value = st.frontDepth;
    shaderMaterial.uniforms.uMoisture01.value = st.moisture01;
    shaderMaterial.uniforms.uPulseStrength.value = st.pulseStrength;
    shaderMaterial.uniforms.uPulseDirection.value = st.pulseDirection;
    shaderMaterial.uniforms.uSurfaceRingBoost.value = st.surfaceRingBoost;

    invalidate();
  });

  if (!visible) return null;

  return (
    <group renderOrder={4}>
      {/* Curved cutaway soil surface diffusion shell */}
      <mesh geometry={shellGeometry} material={shaderMaterial} renderOrder={4} />

      {/* Two exposed cutaway cross-section planes showing interior surface-to-root diffusion */}
      <mesh
        geometry={cutFaceGeometry}
        material={shaderMaterial}
        rotation={[0, model.cutawayStart - Math.PI / 2, 0]}
        renderOrder={4}
      />
      <mesh
        geometry={cutFaceGeometry}
        material={shaderMaterial}
        rotation={[0, model.cutawayStart + model.cutawayLength - Math.PI / 2, 0]}
        renderOrder={4}
      />
    </group>
  );
};

/**
 * Dual InstancedMesh field rendering air-filled macro-pores (emerald oxygen voids)
 * and capillary water-filled pores (cerulean moisture pockets).
 */
const PorosityPoreCloud: React.FC<{
  model: SubstratePorosityModel;
  visible: boolean;
}> = ({ model, visible }) => {
  const resources = useMemo(() => {
    const airGeo = new THREE.IcosahedronGeometry(0.036, 1);
    const waterGeo = new THREE.SphereGeometry(0.038, 10, 8);
    const airMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.02,
      transparent: true,
      opacity: 0.78,
    });
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.14,
      metalness: 0.0,
      transparent: true,
      opacity: 0.76,
    });
    return { airGeo, waterGeo, airMat, waterMat };
  }, []);

  useEffect(
    () => () => {
      resources.airGeo.dispose();
      resources.waterGeo.dispose();
      resources.airMat.dispose();
      resources.waterMat.dispose();
    },
    [resources]
  );

  if (!visible) return null;

  return (
    <group>
      <NodeInstancedField
        nodes={model.airPores}
        geometry={resources.airGeo}
        material={resources.airMat}
        maxCapacity={256}
        renderOrder={3}
      />
      <NodeInstancedField
        nodes={model.waterPores}
        geometry={resources.waterGeo}
        material={resources.waterMat}
        maxCapacity={256}
        renderOrder={3}
      />
    </group>
  );
};

const MAX_PROBE_INSTANCES = 6;
const MAX_DRAINAGE_INSTANCES = 24;

/**
 * GPU-instanced experimental moisture probe array & drainage outflow overlay.
 * Updates fixed-capacity InstancedMesh buffers in-place on timeline scrub with
 * zero per-update geometry allocation.
 */
const SensorArray3DOverlay: React.FC<{
  model: SubstratePorosityModel;
  sensorArrayState: MappedSensorArray3DState;
  visible: boolean;
}> = ({ model, sensorArrayState, visible }) => {
  const probeMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const drainageMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const invalidate = useThree((s) => s.invalidate);

  const assets = useMemo(() => {
    const rodGeo = new THREE.CylinderGeometry(0.016, 0.014, 1, 10);
    const rodMat = new THREE.MeshStandardMaterial({
      color: '#4E5B54',
      roughness: 0.34,
      metalness: 0.62,
    });
    const probeRingGeo = new THREE.TorusGeometry(0.056, 0.017, 10, 20);
    probeRingGeo.rotateX(Math.PI / 2);
    const probeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.12,
    });
    const dropGeo = new THREE.SphereGeometry(0.032, 10, 8);
    const dropMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.16,
      metalness: 0.04,
      transparent: true,
      opacity: 0.86,
    });
    return { rodGeo, rodMat, probeRingGeo, probeMat, dropGeo, dropMat };
  }, []);

  useEffect(
    () => () => {
      assets.rodGeo.dispose();
      assets.rodMat.dispose();
      assets.probeRingGeo.dispose();
      assets.probeMat.dispose();
      assets.dropGeo.dispose();
      assets.dropMat.dispose();
    },
    [assets]
  );

  // Anchor vertical sensor rod cleanly inside the front-right cutaway edge
  const probeRadial = Math.max(0.24, model.radiusAtY(model.soilTopY) * 0.56);
  const probeAngle = 0.06; // Front-center cutaway meridian
  const probeX = Math.sin(probeAngle) * probeRadial;
  const probeZ = Math.cos(probeAngle) * probeRadial;
  const rodHeight = model.soilH + 0.16;
  const rodCenterY = model.soilBottomY + rodHeight / 2;

  useEffect(() => {
    if (!visible) return;
    const mesh = probeMeshRef.current;
    if (!mesh) return;
    const probes = sensorArrayState.depthProbes;
    const count = Math.min(probes.length, MAX_PROBE_INSTANCES);
    mesh.count = count;

    for (let i = 0; i < count; i++) {
      const probe = probes[i];
      const y = model.soilTopY - probe.depthFraction * model.soilH;
      const pulseScale = probe.isPrimarySensor ? 1.22 : 0.92;
      _pos.set(probeX, y, probeZ);
      _quat.identity();
      _scale.set(pulseScale, pulseScale, pulseScale);
      _mat4.compose(_pos, _quat, _scale);
      mesh.setMatrixAt(i, _mat4);
      _color.setHex(probe.colorHex);
      mesh.setColorAt(i, _color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    invalidate();
  }, [
    visible,
    sensorArrayState.depthProbes,
    model.soilTopY,
    model.soilH,
    probeX,
    probeZ,
    invalidate,
  ]);

  useEffect(() => {
    if (!visible) return;
    const mesh = drainageMeshRef.current;
    if (!mesh) return;
    const markers = sensorArrayState.drainageMarkers;
    const count = Math.min(markers.length, MAX_DRAINAGE_INSTANCES);
    mesh.count = count;

    for (let i = 0; i < count; i++) {
      const m = markers[i];
      _pos.set(m.offsetX, m.dropY, m.offsetZ);
      _quat.identity();
      _scale.set(m.scale, m.scale * 1.18, m.scale);
      _mat4.compose(_pos, _quat, _scale);
      mesh.setMatrixAt(i, _mat4);
      _color.setHex(m.colorHex);
      mesh.setColorAt(i, _color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    invalidate();
  }, [visible, sensorArrayState.drainageMarkers, invalidate]);

  if (!visible) return null;

  return (
    <group>
      {/* Multi-depth capacitive / VWC probe housing rod */}
      <mesh
        geometry={assets.rodGeo}
        material={assets.rodMat}
        position={[probeX, rodCenterY, probeZ]}
        scale={[1, rodHeight, 1]}
        renderOrder={5}
      />
      {/* Top sensor telemetry cap */}
      <mesh
        position={[probeX, model.soilTopY + 0.17, probeZ]}
        material={assets.rodMat}
        renderOrder={5}
      >
        <boxGeometry args={[0.09, 0.045, 0.09]} />
      </mesh>
      {/* Fixed-capacity instanced depth sensor rings */}
      <instancedMesh
        ref={probeMeshRef}
        args={[assets.probeRingGeo, assets.probeMat, MAX_PROBE_INSTANCES]}
        frustumCulled={false}
        renderOrder={6}
      />
      {/* Fixed-capacity instanced drainage outflow / sealed stagnation markers */}
      <instancedMesh
        ref={drainageMeshRef}
        args={[assets.dropGeo, assets.dropMat, MAX_DRAINAGE_INSTANCES]}
        visible={sensorArrayState.drainageMarkers.length > 0}
        frustumCulled={false}
        renderOrder={5}
      />
    </group>
  );
};

const MAX_ROOT_SEGMENTS = 240;
const MAX_ROOT_JOINTS = 160;
const MAX_ROOT_TIPS = 96;

/**
 * Species-specific branching root archetypes built purely from GPU-instanced primitive
 * meshes (tapered CylinderGeometry internodes, SphereGeometry nodal junctions & tubers,
 * ConeGeometry apical root tips), scaled proportionally to experimental root-depth telemetry.
 *
 * Uses custom GLSL PBR shader extensions (`onBeforeCompile`) and a per-instance
 * `InstancedBufferAttribute` (`aTipMetrics`) to colorize apical root tips spatially
 * according to soil NPK nutrient uptake efficiency, osmotic EC stress, and hypoxia.
 */
const RootArchitectureNetwork: React.FC<{
  architecture: RootPrimitiveArchitecture;
  model: SubstratePorosityModel;
  nutrientEvaluation: SoilNutrientUptakeEvaluation | null;
  animatePulse: boolean;
  isSoftwareGl: boolean;
}> = ({ architecture, model, nutrientEvaluation, animatePulse, isSoftwareGl }) => {
  const segmentMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const jointMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const tipMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const throttleRef = useRef(0);
  const invalidate = useThree((s) => s.invalidate);

  const assets = useMemo(() => {
    const segmentGeo = new THREE.CylinderGeometry(0.8, 1.0, 1.0, 8);
    const jointGeo = new THREE.SphereGeometry(1.0, 10, 8);
    const tipGeo = new THREE.ConeGeometry(1.12, 1.18, 10);

    // Per-instance apical tip metrics: x = local uptake efficiency [0..1], y = isHypoxic [0|1], z = phase [0..1]
    const tipMetricsArray = new Float32Array(MAX_ROOT_TIPS * 3);
    const tipMetricsAttr = new THREE.InstancedBufferAttribute(tipMetricsArray, 3);
    tipMetricsAttr.setUsage(THREE.DynamicDrawUsage);
    tipGeo.setAttribute('aTipMetrics', tipMetricsAttr);

    // Shared reactive uniform references for zero-allocation updates across frames
    const cortexUniforms = {
      uGlobalUptake: { value: 0.85 },
      uOsmoticStress: { value: 0.0 },
    };

    const tipUniforms = {
      uTime: { value: 0.0 },
      uGlobalUptake: { value: 0.85 },
      uOsmoticStress: { value: 0.0 },
    };

    // Root internodes & nodal junctions: PBR MeshStandardMaterial extended with subtle
    // nutrient vitality shader modulation so transitions into apical tips stay organic.
    const rootMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.02,
    });
    rootMat.customProgramCacheKey = () => 'petey-root-cortex-npk-v1';
    rootMat.onBeforeCompile = (shader) => {
      shader.uniforms.uGlobalUptake = cortexUniforms.uGlobalUptake;
      shader.uniforms.uOsmoticStress = cortexUniforms.uOsmoticStress;
      shader.fragmentShader =
        `uniform float uGlobalUptake;\nuniform float uOsmoticStress;\n` +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 cortexTint = mix(vec3(0.95, 0.86, 0.72), vec3(0.94, 1.04, 0.96), smoothstep(0.35, 0.85, uGlobalUptake));
          cortexTint = mix(cortexTint, vec3(0.92, 0.78, 0.80), clamp(uOsmoticStress * 0.45, 0.0, 0.45));
          diffuseColor.rgb *= cortexTint;`
        );
    };

    // Apical root tips: PBR MeshStandardMaterial extended with custom GLSL shader
    // colorizing each meristem cone by spatial nutrient uptake efficiency, osmotic stress & hypoxia.
    const tipMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.04,
    });
    tipMat.customProgramCacheKey = () => 'petey-root-tip-npk-uptake-v1';
    tipMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = tipUniforms.uTime;
      shader.uniforms.uGlobalUptake = tipUniforms.uGlobalUptake;
      shader.uniforms.uOsmoticStress = tipUniforms.uOsmoticStress;

      shader.vertexShader =
        `attribute vec3 aTipMetrics;\nvarying vec3 vTipMetrics;\nvarying float vTipAxial;\nuniform float uTime;\nuniform float uOsmoticStress;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vTipMetrics = aTipMetrics;
          vTipAxial = clamp(position.y / 1.18 + 0.5, 0.0, 1.0);
          float meristemPulse = 0.5 + 0.5 * sin(uTime * 2.4 + aTipMetrics.z * 6.28318);
          float activeVitality = clamp(aTipMetrics.x, 0.0, 1.0) * (1.0 - aTipMetrics.y);
          float turgorScale = 1.0 + activeVitality * (0.14 + 0.08 * meristemPulse) * smoothstep(0.15, 0.92, vTipAxial);
          transformed.xz *= turgorScale;`
        );

      shader.fragmentShader =
        `varying vec3 vTipMetrics;\nvarying float vTipAxial;\nuniform float uTime;\nuniform float uOsmoticStress;\nuniform float uGlobalUptake;\n` +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            float eff = clamp(vTipMetrics.x, 0.0, 1.0);
            float hypoxic = clamp(vTipMetrics.y, 0.0, 1.0);

            // Calibrated botanical nutrient-uptake efficiency color ramp (linear space):
            // Low/Deficient (ochre-coral) -> Moderate (warm amber) -> High (vivid emerald) -> Peak (mint-emerald)
            vec3 colDeficient = vec3(0.76, 0.23, 0.12);
            vec3 colModerate  = vec3(0.86, 0.56, 0.09);
            vec3 colOptimal   = vec3(0.05, 0.58, 0.36);
            vec3 colPeak      = vec3(0.09, 0.78, 0.54);
            vec3 colOsmotic   = vec3(0.48, 0.11, 0.28);
            vec3 colHypoxic   = vec3(0.46, 0.08, 0.06);

            vec3 uptakeColor = mix(colDeficient, colModerate, smoothstep(0.22, 0.54, eff));
            uptakeColor = mix(uptakeColor, colOptimal, smoothstep(0.52, 0.78, eff));
            uptakeColor = mix(uptakeColor, colPeak, smoothstep(0.76, 0.95, eff));

            // Excess NPK / high EC osmotic scorch concentrated at the distal apical cap
            float apexCapMask = smoothstep(0.40, 0.95, vTipAxial);
            uptakeColor = mix(uptakeColor, colOsmotic, clamp(uOsmoticStress * 0.90 * apexCapMask, 0.0, 0.86));

            // Submerged perched-water-table tips preserve hypoxic anaerobic signal
            uptakeColor = mix(uptakeColor, colHypoxic, hypoxic * 0.88);

            // Smooth anatomical transition from cortex base (0) to colorized meristem apex (1)
            float axialBlend = smoothstep(0.05, 0.52, vTipAxial);
            diffuseColor.rgb = mix(diffuseColor.rgb, uptakeColor, 0.38 + 0.62 * axialBlend);`
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
            float shimmer = 0.76 + 0.24 * sin(uTime * 2.8 + vTipMetrics.z * 6.28318);
            float apexZone = smoothstep(0.26, 0.98, vTipAxial);
            float activeEff = clamp(vTipMetrics.x, 0.0, 1.0) * (1.0 - vTipMetrics.y);
            vec3 glowHue = mix(vec3(0.64, 0.24, 0.08), vec3(0.06, 0.68, 0.44), smoothstep(0.32, 0.78, vTipMetrics.x));
            glowHue = mix(glowHue, vec3(0.56, 0.12, 0.30), clamp(uOsmoticStress * 0.75, 0.0, 0.75));
            totalEmissiveRadiance += glowHue * apexZone * (0.14 + 0.36 * activeEff * shimmer);`
          );
    };

    return {
      segmentGeo,
      jointGeo,
      tipGeo,
      tipMetricsArray,
      tipMetricsAttr,
      rootMat,
      tipMat,
      cortexUniforms,
      tipUniforms,
    };
  }, []);

  useEffect(
    () => () => {
      assets.segmentGeo.dispose();
      assets.jointGeo.dispose();
      assets.tipGeo.dispose();
      assets.rootMat.dispose();
      assets.tipMat.dispose();
    },
    [assets]
  );

  // Synchronize scalar NPK shader uniforms whenever nutrient evaluation updates
  useEffect(() => {
    const globalEff = nutrientEvaluation ? nutrientEvaluation.uptakeEfficiency01 : 0.84;
    const osmotic = nutrientEvaluation ? nutrientEvaluation.osmoticStress01 : 0.0;
    assets.cortexUniforms.uGlobalUptake.value = globalEff;
    assets.cortexUniforms.uOsmoticStress.value = osmotic;
    assets.tipUniforms.uGlobalUptake.value = globalEff;
    assets.tipUniforms.uOsmoticStress.value = osmotic;
    invalidate();
  }, [assets, nutrientEvaluation, invalidate]);

  useFrame((_state, rawDelta) => {
    if (!animatePulse) return;
    const dt = Math.min(rawDelta, 0.05);
    if (isSoftwareGl) {
      throttleRef.current += dt;
      if (throttleRef.current < 0.1) return;
      assets.tipUniforms.uTime.value += throttleRef.current;
      throttleRef.current = 0;
    } else {
      assets.tipUniforms.uTime.value += dt;
    }
    invalidate();
  });

  useEffect(() => {
    const segMesh = segmentMeshRef.current;
    const jointMesh = jointMeshRef.current;
    const tipMesh = tipMeshRef.current;
    if (!segMesh || !jointMesh || !tipMesh) return;

    const segs = architecture.segments;
    const segCount = Math.min(segs.length, MAX_ROOT_SEGMENTS);
    segMesh.count = segCount;
    for (let i = 0; i < segCount; i++) {
      const s = segs[i];
      _pos.set(s.x, s.y, s.z);
      _quat.set(s.qx, s.qy, s.qz, s.qw);
      _scale.set(s.radius, s.length, s.radius);
      _mat4.compose(_pos, _quat, _scale);
      segMesh.setMatrixAt(i, _mat4);
      _color.setHex(s.colorHex);
      segMesh.setColorAt(i, _color);
    }
    segMesh.instanceMatrix.needsUpdate = true;
    if (segMesh.instanceColor) segMesh.instanceColor.needsUpdate = true;

    const joints = architecture.joints;
    const jointCount = Math.min(joints.length, MAX_ROOT_JOINTS);
    jointMesh.count = jointCount;
    for (let i = 0; i < jointCount; i++) {
      const j = joints[i];
      _pos.set(j.x, j.y, j.z);
      _quat.identity();
      _scale.set(j.scaleX, j.scaleY, j.scaleZ);
      _mat4.compose(_pos, _quat, _scale);
      jointMesh.setMatrixAt(i, _mat4);
      _color.setHex(j.colorHex);
      jointMesh.setColorAt(i, _color);
    }
    jointMesh.instanceMatrix.needsUpdate = true;
    if (jointMesh.instanceColor) jointMesh.instanceColor.needsUpdate = true;

    const tips = architecture.apicalTips;
    const tipCount = Math.min(tips.length, MAX_ROOT_TIPS);
    tipMesh.count = tipCount;
    const metricsBuf = assets.tipMetricsArray;

    for (let i = 0; i < tipCount; i++) {
      const t = tips[i];
      _pos.set(t.x, t.y, t.z);
      _quat.set(t.qx, t.qy, t.qz, t.qw);
      _scale.set(t.radius, t.length, t.radius);
      _mat4.compose(_pos, _quat, _scale);
      tipMesh.setMatrixAt(i, _mat4);
      _color.setHex(t.colorHex);
      tipMesh.setColorAt(i, _color);

      const localEff = nutrientEvaluation
        ? computeLocalTipUptakeEfficiency01(t, model, nutrientEvaluation)
        : t.isHypoxic
          ? 0.2
          : 0.84;
      const baseIdx = i * 3;
      metricsBuf[baseIdx] = localEff;
      metricsBuf[baseIdx + 1] = t.isHypoxic ? 1.0 : 0.0;
      metricsBuf[baseIdx + 2] = (i * 0.6180339) % 1.0;
    }
    tipMesh.instanceMatrix.needsUpdate = true;
    if (tipMesh.instanceColor) tipMesh.instanceColor.needsUpdate = true;
    assets.tipMetricsAttr.needsUpdate = true;

    invalidate();
  }, [architecture, model, nutrientEvaluation, assets, invalidate]);

  const depthRingR = Math.max(0.18, model.radiusAtY(architecture.deepestTipY) - 0.03);
  const depthRingColor =
    architecture.depthReading.kind === 'telemetry_measured'
      ? '#1E4332'
      : architecture.depthReading.kind === 'sandbox_override'
        ? '#78490B'
        : '#6B746C';

  return (
    <group>
      <instancedMesh
        ref={segmentMeshRef}
        args={[assets.segmentGeo, assets.rootMat, MAX_ROOT_SEGMENTS]}
        frustumCulled={false}
        renderOrder={2}
      />
      <instancedMesh
        ref={jointMeshRef}
        args={[assets.jointGeo, assets.rootMat, MAX_ROOT_JOINTS]}
        frustumCulled={false}
        renderOrder={2}
      />
      <instancedMesh
        ref={tipMeshRef}
        args={[assets.tipGeo, assets.tipMat, MAX_ROOT_TIPS]}
        frustumCulled={false}
        renderOrder={3}
      />

      {/* Proportional Root-Depth Caliper Horizon Ring */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, architecture.deepestTipY, 0]}
        renderOrder={5}
      >
        <ringGeometry
          args={[
            Math.max(0.08, depthRingR - 0.025),
            depthRingR,
            36,
            1,
            model.cutawayStart,
            model.cutawayLength,
          ]}
        />
        <meshBasicMaterial
          color={depthRingColor}
          transparent
          opacity={0.55}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
};

const MAX_WATER_FLOW_PARTICLES = 64;
const MAX_ROOT_FLOW_PARTICLES = 56;

/**
 * GPU-instanced Darcy water percolation & drainage streamline pattern driven by K_sat.
 * Low K_sat (clay) produces slow lateral capillary spreading & perched pooling;
 * high K_sat (sandy loam / bark-pumice) produces fast vertical channeling through the drain.
 * Zero per-frame allocations inside useFrame.
 */
const WaterPercolationFlow3D: React.FC<{
  model: SubstratePorosityModel;
  sensorArrayState: MappedSensorArray3DState | null;
  hasDrainageHole: boolean;
  stoneLayerCm: number;
  visible: boolean;
  isSoftwareGl: boolean;
}> = ({ model, sensorArrayState, hasDrainageHole, stoneLayerCm, visible, isSoftwareGl }) => {
  const meshRef = useRef<THREE.InstancedMesh | null>(null);
  const phaseRef = useRef(0);
  const throttleRef = useRef(0);
  const invalidate = useThree((s) => s.invalidate);

  const assets = useMemo(() => {
    const geo = new THREE.ConeGeometry(0.021, 0.082, 6);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.18,
      metalness: 0.05,
      transparent: true,
      opacity: 0.86,
    });
    return { geo, mat };
  }, []);

  useEffect(
    () => () => {
      assets.geo.dispose();
      assets.mat.dispose();
    },
    [assets]
  );

  // Pre-baked flat TypedArray stream seeds (angle, radialFrac, phaseOffset, lateralJitter)
  const streamSeeds = useMemo(() => {
    const buf = new Float32Array(MAX_WATER_FLOW_PARTICLES * 4);
    let state = 7719;
    const rng = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    for (let i = 0; i < MAX_WATER_FLOW_PARTICLES; i++) {
      const base = i * 4;
      buf[base] = model.cutawayStart + 0.14 + rng() * (model.cutawayLength - 0.28);
      buf[base + 1] = 0.28 + rng() * 0.56;
      buf[base + 2] = rng();
      buf[base + 3] = (rng() - 0.5) * 2;
    }
    return buf;
  }, [model.cutawayStart, model.cutawayLength]);

  useEffect(() => {
    if (visible) invalidate();
  }, [visible, sensorArrayState, model, invalidate]);

  useFrame((_state, rawDelta) => {
    if (!visible) return;
    const mesh = meshRef.current;
    if (!mesh) return;

    const dt = Math.min(0.05, Math.max(0.004, rawDelta));
    if (isSoftwareGl) {
      throttleRef.current += dt;
      if (throttleRef.current < 0.045) {
        invalidate();
        return;
      }
      throttleRef.current = 0;
    }

    const vel01 = sensorArrayState ? sensorArrayState.infiltrationVelocity01 : 0.52;
    const spread01 = sensorArrayState ? sensorArrayState.lateralSpread01 : 0.54;
    const drainFlux01 = sensorArrayState ? sensorArrayState.effectiveDrainageFlux01 : 0.5;

    // Velocity directly scales with soil K_sat (clay slow crawl vs bark-pumice rapid flow)
    const cycleRate = 0.14 + vel01 * 0.62;
    phaseRef.current = (phaseRef.current + dt * cycleRate) % 1000;
    const globalPhase = phaseRef.current;

    const activeCount = Math.min(
      MAX_WATER_FLOW_PARTICLES,
      Math.max(24, Math.round(28 + vel01 * 28 + spread01 * 10))
    );
    mesh.count = activeCount;

    const topY = model.soilTopY;
    const exitBottomY = hasDrainageHole ? model.baseFloorY - 0.14 : model.fringeBottomY + 0.03;
    const totalSpanY = Math.max(0.2, topY - exitBottomY);
    const fringeNorm = THREE.MathUtils.clamp((topY - model.fringeTopY) / totalSpanY, 0.12, 0.92);

    for (let i = 0; i < activeCount; i++) {
      const base = i * 4;
      const baseAngle = streamSeeds[base];
      const baseRadFrac = streamSeeds[base + 1];
      const offset = streamSeeds[base + 2];
      const jitter = streamSeeds[base + 3];

      const u = (globalPhase + offset) % 1;

      // Non-linear vertical travel: slows inside capillary perched fringe, pools above stone/sealed base
      let verticalFrac = u;
      let lateralBias = 0;
      if (u > fringeNorm) {
        const sub = (u - fringeNorm) / Math.max(0.08, 1 - fringeNorm);
        const holdFactor = !hasDrainageHole ? 0.34 : stoneLayerCm > 0 ? 0.62 : 0.85;
        verticalFrac = fringeNorm + sub * (1 - fringeNorm) * (0.45 + drainFlux01 * 0.55) * holdFactor;
        lateralBias = Math.sin(sub * Math.PI) * spread01 * 0.24;
      }

      const y = topY - verticalFrac * totalSpanY;
      const maxR = Math.max(0.14, model.radiusAtY(Math.max(model.baseFloorY, y)) - 0.07);

      // In open drainage pots with high K_sat, lower streamlines converge toward center drain collar
      let radialFrac = baseRadFrac + Math.sin(u * Math.PI) * spread01 * 0.22 + lateralBias;
      if (hasDrainageHole && u > 0.78) {
        const funnel = (u - 0.78) / 0.22;
        radialFrac = THREE.MathUtils.lerp(radialFrac, 0.14, funnel * (0.5 + drainFlux01 * 0.45));
      }
      const r = THREE.MathUtils.clamp(radialFrac, 0.05, 0.92) * maxR;
      const angle = baseAngle + jitter * spread01 * 0.32 * Math.sin(u * Math.PI);

      const x = Math.sin(angle) * r;
      const z = Math.cos(angle) * r;

      // Directional tangent pointing downward (or flaring laterally in clay/perched fringe)
      const lateralSlope = (u > fringeNorm && (!hasDrainageHole || spread01 > 0.6)) ? 0.65 : spread01 * 0.25;
      _flowDir
        .set(
          Math.sin(angle) * lateralSlope * jitter,
          -(0.45 + vel01 * 0.85),
          Math.cos(angle) * lateralSlope * jitter
        )
        .normalize();
      _quat.setFromUnitVectors(_upAxis, _flowDir);

      const fade = Math.sin(u * Math.PI);
      const scaleLen = (0.62 + vel01 * 0.72) * (0.55 + fade * 0.65);
      const scaleRad = (0.75 + spread01 * 0.28) * (0.55 + fade * 0.55);
      _pos.set(x, y, z);
      _scale.set(scaleRad, scaleLen, scaleRad);
      _mat4.compose(_pos, _quat, _scale);
      mesh.setMatrixAt(i, _mat4);

      // Cerulean infiltration above fringe -> deep sapphire inside perched zone -> crimson-tinted stall if sealed
      const hex =
        !hasDrainageHole && u > fringeNorm
          ? 0x8f241e
          : u > fringeNorm
            ? 0x165a78
            : 0x3ba6d1;
      _color.setHex(hex);
      mesh.setColorAt(i, _color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    invalidate();
  });

  if (!visible) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[assets.geo, assets.mat, MAX_WATER_FLOW_PARTICLES]}
      frustumCulled={false}
      renderOrder={6}
    />
  );
};

/**
 * GPU-instanced root water-uptake & xylem sap flow along the primitive-mesh branching
 * root archetype. Healthy oxygenated branches pulse upward toward the stem crown;
 * submerged hypoxic branches show suppressed/stalled amber-rust pulses.
 */
const RootUptakeFlow3D: React.FC<{
  architecture: RootPrimitiveArchitecture;
  rootUptakeFlux01: number;
  visible: boolean;
  isSoftwareGl: boolean;
}> = ({ architecture, rootUptakeFlux01, visible, isSoftwareGl }) => {
  const meshRef = useRef<THREE.InstancedMesh | null>(null);
  const phaseRef = useRef(0);
  const throttleRef = useRef(0);
  const invalidate = useThree((s) => s.invalidate);

  const assets = useMemo(() => {
    const geo = new THREE.SphereGeometry(0.022, 8, 6);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.24,
      metalness: 0.04,
      emissive: '#14442E',
      emissiveIntensity: 0.25,
    });
    return { geo, mat };
  }, []);

  useEffect(
    () => () => {
      assets.geo.dispose();
      assets.mat.dispose();
    },
    [assets]
  );

  // Pre-compute flat TypedArray endpoints for up to MAX_ROOT_FLOW_PARTICLES root segments:
  // [bottomX, bottomY, bottomZ, topX, topY, topZ, isHypoxic, phaseOffset]
  const packedSegments = useMemo(() => {
    const segs = architecture.segments;
    const count = Math.min(segs.length, MAX_ROOT_FLOW_PARTICLES);
    const data = new Float32Array(count * 8);
    const stride = count > 0 ? segs.length / count : 1;
    const localUp = new THREE.Vector3();
    const localQuat = new THREE.Quaternion();

    for (let i = 0; i < count; i++) {
      const seg = segs[Math.min(segs.length - 1, Math.floor(i * stride))];
      localQuat.set(seg.qx, seg.qy, seg.qz, seg.qw);
      localUp.set(0, seg.length * 0.5, 0).applyQuaternion(localQuat);

      // Ensure flow endpoint goes from lower (deeper) node -> upper (crownward) node
      const aY = seg.y - localUp.y;
      const bY = seg.y + localUp.y;
      const flip = aY > bY;
      const startX = flip ? seg.x + localUp.x : seg.x - localUp.x;
      const startY = flip ? bY : aY;
      const startZ = flip ? seg.z + localUp.z : seg.z - localUp.z;
      const endX = flip ? seg.x - localUp.x : seg.x + localUp.x;
      const endY = flip ? aY : bY;
      const endZ = flip ? seg.z - localUp.z : seg.z + localUp.z;

      const base = i * 8;
      data[base] = startX;
      data[base + 1] = startY;
      data[base + 2] = startZ;
      data[base + 3] = endX;
      data[base + 4] = endY;
      data[base + 5] = endZ;
      data[base + 6] = seg.isHypoxic ? 1 : 0;
      data[base + 7] = (i * 0.37) % 1;
    }

    return { count, data };
  }, [architecture.segments]);

  useEffect(() => {
    if (visible) invalidate();
  }, [visible, packedSegments, rootUptakeFlux01, invalidate]);

  useFrame((_state, rawDelta) => {
    if (!visible) return;
    const mesh = meshRef.current;
    if (!mesh) return;

    const dt = Math.min(0.05, Math.max(0.004, rawDelta));
    if (isSoftwareGl) {
      throttleRef.current += dt;
      if (throttleRef.current < 0.045) {
        invalidate();
        return;
      }
      throttleRef.current = 0;
    }

    const rate = 0.22 + rootUptakeFlux01 * 0.85;
    phaseRef.current = (phaseRef.current + dt * rate) % 1000;
    const globalPhase = phaseRef.current;

    const { count, data } = packedSegments;
    mesh.count = count;

    for (let i = 0; i < count; i++) {
      const base = i * 8;
      const sx = data[base];
      const sy = data[base + 1];
      const sz = data[base + 2];
      const ex = data[base + 3];
      const ey = data[base + 4];
      const ez = data[base + 5];
      const isHypoxic = data[base + 6] > 0.5;
      const offset = data[base + 7];

      // Healthy roots actively draw water upward; hypoxic roots stall near mid-segment
      const t = isHypoxic
        ? 0.45 + Math.sin(globalPhase * 1.4 + offset * 6.28) * 0.08
        : (globalPhase + offset) % 1;

      const x = sx + (ex - sx) * t;
      const y = sy + (ey - sy) * t;
      const z = sz + (ez - sz) * t;

      _flowDir.set(ex - sx, ey - sy, ez - sz);
      if (_flowDir.lengthSq() > 1e-6) {
        _flowDir.normalize();
        _quat.setFromUnitVectors(_upAxis, _flowDir);
      } else {
        _quat.identity();
      }

      const pulse = isHypoxic ? 0.72 : 0.75 + Math.sin(t * Math.PI) * 0.55;
      _pos.set(x, y, z);
      _scale.set(pulse * 0.85, pulse * (isHypoxic ? 0.9 : 1.45), pulse * 0.85);
      _mat4.compose(_pos, _quat, _scale);
      mesh.setMatrixAt(i, _mat4);

      _color.setHex(isHypoxic ? 0xd96b38 : 0x30b880);
      mesh.setColorAt(i, _color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    invalidate();
  });

  if (!visible) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[assets.geo, assets.mat, MAX_ROOT_FLOW_PARTICLES]}
      frustumCulled={false}
      renderOrder={6}
    />
  );
};

/**
 * Multi-part procedural botanical canopy (3+ parts) driven by species LeafShape and stress state.
 */
const BotanicalCanopy: React.FC<{
  leafShape: LeafShape;
  rimY: number;
  isStressed: boolean;
  castShadow: boolean;
}> = ({ leafShape, rimY, isStressed, castShadow }) => {
  const canopyAssets = useMemo(() => {
    const disposables: THREE.BufferGeometry[] = [];
    const items: Array<{
      key: string;
      geometry: THREE.BufferGeometry;
      position: [number, number, number];
      rotation: [number, number, number];
      scale: number;
      variant: 'stem' | 'primary' | 'accent';
    }> = [];

    const crownGeo = new THREE.CylinderGeometry(0.08, 0.11, 0.22, 14);
    disposables.push(crownGeo);
    items.push({
      key: 'crown',
      geometry: crownGeo,
      position: [0, rimY + 0.09, 0],
      rotation: [0, 0, 0],
      scale: 1,
      variant: 'stem',
    });

    if (leafShape === 'spear') {
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.quadraticCurveTo(0.11, 0.55, 0, 1.32);
      s.quadraticCurveTo(-0.11, 0.55, 0, 0);
      const bladeGeo = new THREE.ExtrudeGeometry(s, {
        depth: 0.024,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.006,
        bevelSegments: 2,
      });
      disposables.push(bladeGeo);
      [0, 0.95, 2.05, 3.25, 4.3, 5.4].forEach((ang, idx) => {
        items.push({
          key: `spear-${idx}`,
          geometry: bladeGeo,
          position: [Math.cos(ang) * 0.14, rimY + 0.02, Math.sin(ang) * 0.14],
          rotation: [idx % 2 === 0 ? 0.1 : -0.08, ang, 0.08],
          scale: 0.8 + (idx % 3) * 0.14,
          variant: idx % 2 === 0 ? 'primary' : 'accent',
        });
      });
    } else if (leafShape === 'rosette') {
      const petalGeo = new THREE.SphereGeometry(0.24, 14, 12);
      petalGeo.scale(1.1, 0.34, 1.6);
      disposables.push(petalGeo);
      for (let ring = 0; ring < 2; ring++) {
        const count = ring === 0 ? 7 : 5;
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2 + ring * 0.35;
          const rad = ring === 0 ? 0.32 : 0.18;
          items.push({
            key: `ros-${ring}-${i}`,
            geometry: petalGeo,
            position: [Math.cos(ang) * rad, rimY + 0.14 + ring * 0.12, Math.sin(ang) * rad],
            rotation: [0.26 - ring * 0.12, -ang + Math.PI / 2, 0],
            scale: 1,
            variant: ring === 0 ? 'primary' : 'accent',
          });
        }
      }
    } else {
      const leafCount = leafShape === 'ribbon' || leafShape === 'palm' ? 7 : 5;
      const shape2D = new THREE.Shape();
      if (leafShape === 'ribbon' || leafShape === 'palm') {
        shape2D.moveTo(0, 0);
        shape2D.quadraticCurveTo(0.08, 0.45, 0, 0.95);
        shape2D.quadraticCurveTo(-0.08, 0.45, 0, 0);
      } else {
        shape2D.moveTo(0, 0);
        shape2D.bezierCurveTo(0.28, 0.12, 0.34, 0.56, 0, 0.74);
        shape2D.bezierCurveTo(-0.34, 0.56, -0.28, 0.12, 0, 0);
      }
      const bladeGeo = new THREE.ExtrudeGeometry(shape2D, {
        depth: 0.018,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.005,
        bevelSegments: 2,
      });
      disposables.push(bladeGeo);

      for (let i = 0; i < leafCount; i++) {
        const ang = (i / leafCount) * Math.PI * 2 + 0.3;
        const height = 0.65 + (i % 3) * 0.2;
        const reach = 0.42 + (i % 2) * 0.16;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, rimY + 0.12, 0),
          new THREE.Vector3(
            Math.cos(ang) * reach * 0.45,
            rimY + height * 0.68,
            Math.sin(ang) * reach * 0.45
          ),
          new THREE.Vector3(Math.cos(ang) * reach, rimY + height, Math.sin(ang) * reach),
        ]);
        const petioleGeo = new THREE.TubeGeometry(curve, 12, 0.022, 7, false);
        disposables.push(petioleGeo);

        items.push({
          key: `petiole-${i}`,
          geometry: petioleGeo,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: 1,
          variant: 'stem',
        });
        items.push({
          key: `blade-${i}`,
          geometry: bladeGeo,
          position: [Math.cos(ang) * reach, rimY + height, Math.sin(ang) * reach],
          rotation: [0.68, -ang + Math.PI / 2, 0],
          scale: leafShape === 'split' || leafShape === 'fiddle' ? 1.05 : 0.88,
          variant: i % 2 === 0 ? 'primary' : 'accent',
        });
      }
    }

    return { items, disposables };
  }, [leafShape, rimY]);

  useEffect(
    () => () => {
      for (const geo of canopyAssets.disposables) geo.dispose();
    },
    [canopyAssets]
  );

  const materials = useMemo(
    () => ({
      stem: new THREE.MeshStandardMaterial({ color: '#2D533C', roughness: 0.72 }),
      primary: new THREE.MeshStandardMaterial({
        color: isStressed ? '#5D7A42' : '#2C6044',
        roughness: 0.44,
        metalness: 0.02,
        side: THREE.DoubleSide,
      }),
      accent: new THREE.MeshStandardMaterial({
        color: isStressed ? '#7B8F47' : '#3B7B56',
        roughness: 0.48,
        metalness: 0.02,
        side: THREE.DoubleSide,
      }),
    }),
    [isStressed]
  );

  useEffect(
    () => () => {
      materials.stem.dispose();
      materials.primary.dispose();
      materials.accent.dispose();
    },
    [materials]
  );

  return (
    <group>
      {canopyAssets.items.map((item) => (
        <mesh
          key={item.key}
          geometry={item.geometry}
          material={materials[item.variant]}
          position={item.position}
          rotation={item.rotation}
          scale={item.scale}
          castShadow={castShadow}
        />
      ))}
    </group>
  );
};

/**
 * Inner declarative R3F scene handling damped camera presets, exploded-layer kinematics,
 * studio Lightformer environment, porosity cloud, perched water fringe, and root network.
 */
const MAX_DEPTH_TICKS = 40;

/**
 * Procedural 3D centimeter depth calibration ruler mounted along the cutaway edge
 * plus an active depth horizon arc at the deepest modeled/measured root tip so
 * researchers can inspect root-depth telemetry quantitatively from any orbit angle.
 */
const RootDepthScale3D: React.FC<{
  model: SubstratePorosityModel;
  potHeightCm: number;
}> = ({ model, potHeightCm }) => {
  const ticksRef = useRef<THREE.InstancedMesh | null>(null);

  const assets = useMemo(() => {
    const tickGeo = new THREE.BoxGeometry(0.055, 0.009, 0.012);
    const tickMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.55,
      metalness: 0.15,
    });
    const rodGeo = new THREE.CylinderGeometry(0.006, 0.006, 1, 8);
    const rodMat = new THREE.MeshStandardMaterial({
      color: '#4B5950',
      roughness: 0.5,
      metalness: 0.25,
    });
    return { tickGeo, tickMat, rodGeo, rodMat };
  }, []);

  useEffect(
    () => () => {
      assets.tickGeo.dispose();
      assets.tickMat.dispose();
      assets.rodGeo.dispose();
      assets.rodMat.dispose();
    },
    [assets]
  );

  // Align ruler along the front-left cutaway rim angle
  const rulerAngle = model.cutawayStart - 0.05;
  const soilColumnH = Math.max(0.25, model.soilTopY - model.soilBottomY);
  const rodMidY = (model.soilTopY + model.soilBottomY) * 0.5;
  const rodRadius = model.outerTopR + 0.08;
  const rodX = Math.sin(rulerAngle) * rodRadius;
  const rodZ = Math.cos(rulerAngle) * rodRadius;

  useEffect(() => {
    const mesh = ticksRef.current;
    if (!mesh) return;

    const totalTicks = Math.min(MAX_DEPTH_TICKS, Math.max(2, Math.floor(potHeightCm) + 1));
    const stepCm = potHeightCm / Math.max(1, totalTicks - 1);
    const deepestCm = model.rootDepthReading.depthCm;

    for (let i = 0; i < totalTicks; i++) {
      const cm = i * stepCm;
      const frac = cm / Math.max(1, potHeightCm);
      const y = model.soilTopY - frac * soilColumnH;
      const isMajor = Math.round(cm) % 5 === 0 || i === 0 || i === totalTicks - 1;
      const isRootHorizon = deepestCm !== null && Math.abs(cm - deepestCm) <= stepCm * 0.55;

      const r = rodRadius - (isMajor ? 0.022 : 0.01);
      _pos.set(Math.sin(rulerAngle) * r, y, Math.cos(rulerAngle) * r);
      _euler.set(0, rulerAngle + Math.PI / 2, 0);
      _quat.setFromEuler(_euler);
      _scale.set(
        isRootHorizon ? 1.85 : isMajor ? 1.25 : 0.65,
        isRootHorizon ? 1.7 : 1,
        1
      );
      _mat4.compose(_pos, _quat, _scale);
      mesh.setMatrixAt(i, _mat4);

      if (isRootHorizon) {
        _color.set(model.hypoxicBranchCount > 0 ? '#B64A2D' : '#1E4332');
      } else if (isMajor) {
        _color.set('#2D3B32');
      } else {
        _color.set('#7C897E');
      }
      mesh.setColorAt(i, _color);
    }

    mesh.count = totalTicks;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [model, potHeightCm, rulerAngle, rodRadius, soilColumnH]);

  const depthRingR = model.radiusAtY(model.rootArchitecture.deepestTipY) + 0.032;
  const horizonColor = model.hypoxicBranchCount > 0 ? '#B64A2D' : '#1E4332';

  return (
    <group>
      {/* Vertical centimeter calibration spine */}
      <mesh
        geometry={assets.rodGeo}
        material={assets.rodMat}
        position={[rodX, rodMidY, rodZ]}
        scale={[1, soilColumnH, 1]}
      />
      {/* Instanced 1 cm / 5 cm depth ticks */}
      <instancedMesh
        ref={ticksRef}
        args={[assets.tickGeo, assets.tickMat, MAX_DEPTH_TICKS]}
        frustumCulled={false}
      />
      {/* Horizontal root-depth telemetry horizon arc aligned to deepest root tip */}
      <mesh
        position={[0, model.rootArchitecture.deepestTipY, 0]}
        rotation={[Math.PI / 2, 0, -model.cutawayStart + Math.PI / 2]}
      >
        <torusGeometry args={[depthRingR, 0.0085, 8, 40, model.cutawayLength]} />
        <meshStandardMaterial
          color={horizonColor}
          roughness={0.38}
          metalness={0.2}
          emissive={horizonColor}
          emissiveIntensity={0.18}
        />
      </mesh>
      {/* Reference tick pointer connecting ruler directly to active root-depth horizon */}
      <mesh
        position={[
          Math.sin(rulerAngle) * ((rodRadius + depthRingR) * 0.5),
          model.rootArchitecture.deepestTipY,
          Math.cos(rulerAngle) * ((rodRadius + depthRingR) * 0.5),
        ]}
        rotation={[0, rulerAngle, 0]}
      >
        <boxGeometry args={[0.012, 0.012, Math.abs(rodRadius - depthRingR) + 0.02]} />
        <meshStandardMaterial color={horizonColor} roughness={0.35} metalness={0.2} />
      </mesh>
    </group>
  );
};

const SubstratePorosityScene: React.FC<{
  model: SubstratePorosityModel;
  potHeightCm: number;
  sensorArrayState: MappedSensorArray3DState | null;
  soilHydraulicPreset: SoilHydraulicPresetId | null;
  leafShape: LeafShape;
  hasDrainageHole: boolean;
  stoneLayerCm: number;
  carbonMaterial: CarbonMaterialType;
  soilMixType: SubstrateEvaluationInput['soilMixType'];
  compactionLevel: SubstrateEvaluationInput['compactionLevel'];
  isStressed: boolean;
  isSoftwareGl: boolean;
  soilXRay: boolean;
  showPores: boolean;
  showSensors: boolean;
  showFlow: boolean;
  showDiffusion: boolean;
  showCallouts: boolean;
  targetMoisture01: number;
  moistureChangeNonce: number;
  nutrientEvaluation: SoilNutrientUptakeEvaluation | null;
  explodeTarget: number;
  cameraGoal: { pos: [number, number, number]; target: [number, number, number]; nonce: number } | null;
  cameraStep: CameraStepCommand | null;
  onCameraGoalArrived: () => void;
  onOrbitTelemetry?: (azimuthDeg: number, elevationDeg: number, zoomFactor: number) => void;
}> = ({
  model,
  potHeightCm,
  sensorArrayState,
  soilHydraulicPreset,
  leafShape,
  hasDrainageHole,
  stoneLayerCm,
  carbonMaterial,
  soilMixType,
  compactionLevel,
  isStressed,
  isSoftwareGl,
  soilXRay,
  showPores,
  showSensors,
  showFlow,
  showDiffusion,
  showCallouts,
  targetMoisture01,
  moistureChangeNonce,
  nutrientEvaluation,
  explodeTarget,
  cameraGoal,
  cameraStep,
  onCameraGoalArrived,
  onOrbitTelemetry,
}) => {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
  const stoneGroupRef = useRef<THREE.Group | null>(null);
  const carbonGroupRef = useRef<THREE.Group | null>(null);
  const soilGroupRef = useRef<THREE.Group | null>(null);
  const rootsGroupRef = useRef<THREE.Group | null>(null);
  const canopyGroupRef = useRef<THREE.Group | null>(null);

  const explodeCurrentRef = useRef(0);
  const activeGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  const { camera, invalidate } = useThree();

  const emitOrbitTelemetry = () => {
    const controls = controlsRef.current;
    if (!controls || !onOrbitTelemetry) return;
    _orbitOffset.copy(camera.position).sub(controls.target);
    _orbitSpherical.setFromVector3(_orbitOffset);
    const azimuthDeg = Math.round(THREE.MathUtils.radToDeg(_orbitSpherical.theta));
    const elevationDeg = Math.round(90 - THREE.MathUtils.radToDeg(_orbitSpherical.phi));
    const zoomFactor = Number((ORBIT_DEFAULT_DISTANCE / Math.max(0.5, _orbitSpherical.radius)).toFixed(1));
    onOrbitTelemetry(azimuthDeg, elevationDeg, zoomFactor);
  };

  // Emit initial camera readout once controls mount
  useEffect(() => {
    emitOrbitTelemetry();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Trigger camera transition whenever a preset button increments nonce
  useEffect(() => {
    if (!cameraGoal) return;
    activeGoalRef.current = {
      pos: new THREE.Vector3(...cameraGoal.pos),
      target: new THREE.Vector3(...cameraGoal.target),
    };
    invalidate();
  }, [cameraGoal, invalidate]);

  // Trigger smooth relative zoom / orbit step without fighting manual OrbitControls
  useEffect(() => {
    if (!cameraStep) return;
    const controls = controlsRef.current;
    if (!controls) return;

    const currentTarget = activeGoalRef.current ? activeGoalRef.current.target : controls.target;
    const currentPos = activeGoalRef.current ? activeGoalRef.current.pos : camera.position;
    _orbitOffset.copy(currentPos).sub(currentTarget);
    _orbitSpherical.setFromVector3(_orbitOffset);

    if (cameraStep.type === 'zoomIn') {
      _orbitSpherical.radius = Math.max(ORBIT_MIN_DISTANCE, _orbitSpherical.radius * 0.78);
    } else if (cameraStep.type === 'zoomOut') {
      _orbitSpherical.radius = Math.min(ORBIT_MAX_DISTANCE, _orbitSpherical.radius * 1.28);
    } else if (cameraStep.type === 'orbitLeft') {
      _orbitSpherical.theta -= Math.PI / 4;
    } else if (cameraStep.type === 'orbitRight') {
      _orbitSpherical.theta += Math.PI / 4;
    }

    _orbitOffset.setFromSpherical(_orbitSpherical).add(currentTarget);
    activeGoalRef.current = {
      pos: _orbitOffset.clone(),
      target: currentTarget.clone(),
    };
    invalidate();
  }, [cameraStep, camera, invalidate]);

  // Trigger demand frames when explode slider changes
  useEffect(() => {
    invalidate();
  }, [explodeTarget, invalidate]);

  // Shared procedural stone & carbon geometries + materials
  const layerAssets = useMemo(() => {
    const pebbleGeo = new THREE.DodecahedronGeometry(0.085, 1);
    const pebbleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.04,
    });
    const carbonGeo = new THREE.BoxGeometry(0.085, 0.065, 0.085);
    const carbonMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.08,
    });
    return { pebbleGeo, pebbleMat, carbonGeo, carbonMat };
  }, []);

  useEffect(
    () => () => {
      layerAssets.pebbleGeo.dispose();
      layerAssets.pebbleMat.dispose();
      layerAssets.carbonGeo.dispose();
      layerAssets.carbonMat.dispose();
    },
    [layerAssets]
  );

  // Frame-rate independent exponential damping; only invalidates while transitions are settling
  useFrame((_state, rawDelta) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    let keepRendering = false;

    const curExplode = explodeCurrentRef.current;
    if (Math.abs(curExplode - explodeTarget) > 0.002) {
      explodeCurrentRef.current = THREE.MathUtils.damp(curExplode, explodeTarget, 7, dt);
      keepRendering = true;
    } else {
      explodeCurrentRef.current = explodeTarget;
    }

    const e = explodeCurrentRef.current;
    if (stoneGroupRef.current) stoneGroupRef.current.position.y = -e * 0.22;
    if (carbonGroupRef.current) carbonGroupRef.current.position.y = -e * 0.08;
    if (soilGroupRef.current) soilGroupRef.current.position.y = e * 0.14;
    if (rootsGroupRef.current) rootsGroupRef.current.position.y = e * 0.36;
    if (canopyGroupRef.current) canopyGroupRef.current.position.y = e * 0.58;

    const goal = activeGoalRef.current;
    const controls = controlsRef.current;
    if (goal && controls) {
      camera.position.x = THREE.MathUtils.damp(camera.position.x, goal.pos.x, 7, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, goal.pos.y, 7, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, goal.pos.z, 7, dt);
      controls.target.x = THREE.MathUtils.damp(controls.target.x, goal.target.x, 7, dt);
      controls.target.y = THREE.MathUtils.damp(controls.target.y, goal.target.y, 7, dt);
      controls.target.z = THREE.MathUtils.damp(controls.target.z, goal.target.z, 7, dt);
      controls.update();

      if (
        camera.position.distanceTo(goal.pos) < 0.015 &&
        controls.target.distanceTo(goal.target) < 0.015
      ) {
        camera.position.copy(goal.pos);
        controls.target.copy(goal.target);
        controls.update();
        activeGoalRef.current = null;
        onCameraGoalArrived();
      } else {
        keepRendering = true;
      }
    }

    if (keepRendering) {
      invalidate();
    }
  });

  const fringeTopR = model.radiusAtY(model.fringeTopY) + 0.014;
  const fringeBotR = model.radiusAtY(model.fringeBottomY) + 0.014;

  return (
    <>
      <color attach="background" args={['#E8EDE4']} />
      <fog attach="fog" args={['#E8EDE4', 9, 19]} />

      {/* Procedural Studio IBL via Drei Environment + Lightformers (Zero external HDRI 404s) */}
      <Environment resolution={256} frames={1}>
        <Lightformer
          form="rect"
          intensity={1.6}
          color="#FFF7EA"
          position={[4, 6, 4]}
          scale={[6, 6, 1]}
          target={[0, 1, 0]}
        />
        <Lightformer
          form="ring"
          intensity={0.9}
          color="#DCECE2"
          position={[-4, 3, -3]}
          scale={[5, 5, 1]}
          target={[0, 1, 0]}
        />
        <Lightformer
          form="rect"
          intensity={0.5}
          color="#E7E3D8"
          position={[0, -3, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[10, 10, 1]}
        />
      </Environment>

      {/* 3-Point Warm Key / Cool Fill / Rim Rig */}
      <hemisphereLight args={['#F6FAF4', '#C9C4B6', 0.85]} />
      <directionalLight
        position={[4.5, 6.2, 4.0]}
        intensity={1.45}
        color="#FFF5E4"
        castShadow={!isSoftwareGl}
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
        shadow-camera-near={1}
        shadow-camera-far={16}
        shadow-camera-left={-2.6}
        shadow-camera-right={2.6}
        shadow-camera-top={3.2}
        shadow-camera-bottom={-1.2}
      />
      <directionalLight position={[-4.2, 3.0, -3.5]} intensity={0.62} color="#D9EBE2" />

      {/* Grounding Contact Shadow */}
      {isSoftwareGl ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.008, 0]}>
          <circleGeometry args={[1.25, 36]} />
          <meshBasicMaterial color="#162019" transparent opacity={0.14} depthWrite={false} />
        </mesh>
      ) : (
        <ContactShadows
          position={[0, -0.005, 0]}
          opacity={0.34}
          scale={4.2}
          blur={2.1}
          far={2.6}
          frames={1}
          color="#162019"
        />
      )}

      {/* Chamber Sub-Assemblies */}
      <group>
        <TerracottaCutawayPot
          model={model}
          hasDrainageHole={hasDrainageHole}
          castShadow={!isSoftwareGl}
        />

        <group ref={stoneGroupRef}>
          <NodeInstancedField
            nodes={model.stonePebbles}
            geometry={layerAssets.pebbleGeo}
            material={layerAssets.pebbleMat}
            maxCapacity={128}
            scaleStretch={[1.15, 0.78, 1]}
          />
        </group>

        <group ref={carbonGroupRef}>
          <NodeInstancedField
            nodes={model.carbonChunks}
            geometry={layerAssets.carbonGeo}
            material={layerAssets.carbonMat}
            maxCapacity={96}
            scaleStretch={[1, 0.8, 1]}
          />
        </group>

        <group ref={soilGroupRef}>
          <SubstrateMatrixColumn
            model={model}
            soilMixType={soilMixType}
            compactionLevel={compactionLevel}
            hasBiochar={carbonMaterial === 'biochar_amended'}
            soilHydraulicPreset={soilHydraulicPreset}
            soilXRay={soilXRay}
            receiveShadow={!isSoftwareGl}
          />
          <WaterDiffusionShaderOverlay3D
            model={model}
            sensorArrayState={sensorArrayState}
            targetMoisture01={targetMoisture01}
            moistureChangeNonce={moistureChangeNonce}
            visible={showDiffusion}
            isSoftwareGl={isSoftwareGl}
          />
          <PorosityPoreCloud model={model} visible={showPores} />
          <WaterPercolationFlow3D
            model={model}
            sensorArrayState={sensorArrayState}
            hasDrainageHole={hasDrainageHole}
            stoneLayerCm={stoneLayerCm}
            visible={showFlow}
            isSoftwareGl={isSoftwareGl}
          />
          {sensorArrayState && (
            <SensorArray3DOverlay
              model={model}
              sensorArrayState={sensorArrayState}
              visible={showSensors}
            />
          )}

          {/* WSU / Spomer Saturated Perched Water Table Fringe */}
          <mesh position={[0, model.fringeBottomY + model.fringeH / 2, 0]} renderOrder={4}>
            <cylinderGeometry
              args={[
                fringeTopR,
                fringeBotR,
                model.fringeH,
                36,
                1,
                false,
                model.cutawayStart,
                model.cutawayLength,
              ]}
            />
            <meshPhysicalMaterial
              color={stoneLayerCm > 0 || !hasDrainageHole ? '#1E6C8E' : '#2E86AB'}
              roughness={0.18}
              metalness={0}
              transparent
              opacity={isSoftwareGl ? 0.42 : 0.48}
              depthWrite={false}
              side={THREE.DoubleSide}
            />
          </mesh>
        </group>

        <group ref={rootsGroupRef}>
          <RootArchitectureNetwork
            architecture={model.rootArchitecture}
            model={model}
            nutrientEvaluation={nutrientEvaluation}
            animatePulse={showFlow}
            isSoftwareGl={isSoftwareGl}
          />
          <RootDepthScale3D model={model} potHeightCm={potHeightCm} />
          <RootUptakeFlow3D
            architecture={model.rootArchitecture}
            rootUptakeFlux01={sensorArrayState ? sensorArrayState.rootUptakeFlux01 : 0.55}
            visible={showFlow}
            isSoftwareGl={isSoftwareGl}
          />
        </group>

        <group ref={canopyGroupRef}>
          <BotanicalCanopy
            leafShape={leafShape}
            rimY={model.soilTopY}
            isStressed={isStressed}
            castShadow={!isSoftwareGl}
          />
        </group>

        {/* Optional Toggleable Drei <Html> Depth & Porosity Callout Pins */}
        {showCallouts && (
          <>
            <Html position={[model.outerTopR + 0.12, model.soilTopY - 0.14, 0.15]} center={false}>
              <div className="pointer-events-none px-2 py-1 rounded bg-[#FCFBF8] border border-[#BFD3BA] type-meta font-semibold text-[#1E4332] whitespace-nowrap shadow-xs">
                Air pores <span className="type-data text-[13px]">~{model.modeledAirPoreSharePct}%</span>
              </div>
            </Html>
            <Html
              position={[
                -model.outerTopR - 0.08,
                model.rootArchitecture.deepestTipY,
                0.15,
              ]}
              center={false}
            >
              <div className="pointer-events-none px-2 py-1 rounded bg-[#FCFBF8] border border-[#C4C8BA] type-meta font-semibold text-[#141E18] whitespace-nowrap shadow-xs">
                {model.rootDepthReading.depthCm !== null ? (
                  <>
                    Root depth:{' '}
                    <span className="type-data text-[13px]">
                      {model.rootDepthReading.depthCm} cm ({model.rootDepthReading.provenance})
                    </span>
                  </>
                ) : (
                  <>
                    Root depth: <span className="type-data text-[13px]">RT-02</span> pending
                  </>
                )}
              </div>
            </Html>
            <Html
              position={[
                model.outerTopR + 0.12,
                model.fringeBottomY + model.fringeH * 0.5,
                0.15,
              ]}
              center={false}
            >
              <div className="pointer-events-none px-2 py-1 rounded bg-[#FCFBF8] border border-[#C4C8BA] type-meta font-semibold text-[#1E6C8E] whitespace-nowrap shadow-xs">
                Perched fringe (
                <span className="type-data text-[13px]">
                  {model.hypoxicBranchCount}/{model.totalBranchCount}
                </span>{' '}
                tips submerged)
              </div>
            </Html>
            {sensorArrayState && showSensors && (
              <Html
                position={[0.14, 0.02, model.outerBottomR + 0.12]}
                center={false}
              >
                <div className="pointer-events-none px-2 py-1 rounded bg-[#FCFBF8] border border-[#C4C8BA] type-meta font-semibold text-[#29362E] whitespace-nowrap shadow-xs">
                  {sensorArrayState.drainageState.label}
                </div>
              </Html>
            )}
          </>
        )}
      </group>

      <OrbitControls
        ref={controlsRef}
        makeDefault
        target={CAMERA_PRESETS.cutaway.target}
        enableRotate
        enableZoom
        enablePan
        screenSpacePanning
        enableDamping={!isSoftwareGl}
        dampingFactor={0.075}
        rotateSpeed={0.82}
        zoomSpeed={0.95}
        panSpeed={0.75}
        minDistance={ORBIT_MIN_DISTANCE}
        maxDistance={ORBIT_MAX_DISTANCE}
        minPolarAngle={0.1}
        maxPolarAngle={Math.PI * 0.72}
        mouseButtons={{
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        }}
        touches={{
          ONE: THREE.TOUCH.ROTATE,
          TWO: THREE.TOUCH.DOLLY_PAN,
        }}
        onStart={() => {
          activeGoalRef.current = null;
        }}
        onChange={() => {
          emitOrbitTelemetry();
          invalidate();
        }}
      />
    </>
  );
};

/**
 * Interactive @react-three/fiber + @react-three/drei 3D Cutaway Chamber visualizing
 * Soil Substrate Porosity (air-filled vs capillary water pores), WSU/Spomer Perched
 * Water Table physics, and Species Root Architecture driven by Experiment Telemetry.
 */
export const HydrologyChamber3D = forwardRef<
  HydrologyChamber3DHandle,
  HydrologyChamber3DProps
>(
  (
    {
      speciesId,
      potHeightCm,
      stoneLayerCm,
      carbonLayerCm,
      carbonMaterial,
      hasDrainageHole,
      soilMixType,
      compactionLevel,
      stratEval,
      telemetryRecord = null,
      telemetryLabel = null,
      sensorArrayState = null,
      rootDepthReading = null,
      soilHydraulicPreset = null,
      simulatedMoisturePct = null,
      moistureChangeNonce = 0,
      nutrientEvaluation = null,
      onSwitchTo2D,
      onRequestSnapshot,
    },
    ref
  ) => {
    const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);
    const [webglUnavailable, setWebglUnavailable] = useState(false);
    const [activePreset, setActivePreset] = useState<CameraPreset>('cutaway');
    const [cameraGoal, setCameraGoal] = useState<{
      pos: [number, number, number];
      target: [number, number, number];
      nonce: number;
    } | null>(null);
    const [cameraStep, setCameraStep] = useState<CameraStepCommand | null>(null);
    const [explodeAmount, setExplodeAmount] = useState(0);
    const [soilXRay, setSoilXRay] = useState(true);
    const [showPores, setShowPores] = useState(true);
    const [showSensors, setShowSensors] = useState(true);
    const [showFlow, setShowFlow] = useState(true);
    const [showDiffusion, setShowDiffusion] = useState(true);
    const [showCallouts, setShowCallouts] = useState(false);
    const [dockCollapsed, setDockCollapsed] = useState(false);
    const orbitReadoutRef = useRef<HTMLSpanElement | null>(null);
    const r3fContextRef = useRef<{
      gl: THREE.WebGLRenderer;
      scene: THREE.Scene;
      camera: THREE.Camera;
    } | null>(null);

  const species = getSpeciesById(speciesId);

  const model = useMemo(
    () =>
      deriveSubstratePorosityModel({
        speciesId,
        leafShape: species.leafShape,
        potHeightCm,
        stoneLayerCm,
        carbonLayerCm,
        carbonMaterial,
        hasDrainageHole,
        soilMixType,
        compactionLevel,
        stratEval,
        telemetryRecord,
        rootDepthReading,
        soilHydraulicPreset,
        simulatedMoisturePct,
      }),
    [
      speciesId,
      species.leafShape,
      potHeightCm,
      stoneLayerCm,
      carbonLayerCm,
      carbonMaterial,
      hasDrainageHole,
      soilMixType,
      compactionLevel,
      stratEval,
      telemetryRecord,
      rootDepthReading,
      soilHydraulicPreset,
      simulatedMoisturePct,
    ]
  );

  const targetMoisture01 = THREE.MathUtils.clamp(
    (model.moistureReading.pct ?? (hasDrainageHole ? 44 : 78)) / 100,
    0.06,
    0.96
  );

  const handleOrbitTelemetry = (azimuthDeg: number, elevationDeg: number, zoomFactor: number) => {
    if (orbitReadoutRef.current) {
      orbitReadoutRef.current.textContent = `Az ${azimuthDeg}° · El ${elevationDeg}° · ${zoomFactor.toFixed(1)}×`;
    }
  };

  const applyCameraPreset = (preset: CameraPreset) => {
    setActivePreset(preset);
    const deepestY = model.rootArchitecture.deepestTipY;
    const rootMidY = (model.soilTopY + deepestY) * 0.5;
    let pos: [number, number, number] = CAMERA_PRESETS[preset].pos;
    let target: [number, number, number] = CAMERA_PRESETS[preset].target;

    if (preset === 'roots') {
      pos = [2.2, Math.max(0.55, rootMidY + 0.25), 2.3];
      target = [0, rootMidY, 0];
    } else if (preset === 'deepTip') {
      pos = [1.42, Math.max(0.32, deepestY + 0.16), 1.52];
      target = [0, deepestY, 0];
    } else if (preset === 'underside') {
      pos = [2.05, Math.max(0.18, deepestY - 0.18), 2.15];
      target = [0, Math.max(0.35, deepestY + 0.08), 0];
    }

    setCameraGoal((prev) => ({
      pos,
      target,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  };

  const triggerCameraStep = (type: CameraStepCommand['type']) => {
    setCameraStep((prev) => ({
      type,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  };

  useImperativeHandle(
    ref,
    () => ({
      async captureHighResSnapshot(options) {
        const ctx3d = r3fContextRef.current;
        if (!ctx3d || webglUnavailable) return null;

        const { gl, scene, camera } = ctx3d;
        const prevSize = new THREE.Vector2();
        gl.getSize(prevSize);
        const prevDpr = gl.getPixelRatio();

        const cssW = Math.max(320, prevSize.x);
        const cssH = Math.max(240, prevSize.y);
        const maxDpr = isSoftwareGl ? 2 : 3;
        const autoDpr = Math.min(maxDpr, Math.max(2, Math.ceil(2200 / cssW)));
        const targetDpr = options?.scaleFactor
          ? Math.min(maxDpr, Math.max(1.5, options.scaleFactor))
          : autoDpr;

        const outCanvas = document.createElement('canvas');
        let outW = 0;
        let outH = 0;

        try {
          // Temporarily render at high pixel ratio and call gl.render() right before copying
          // so the WebGL drawing buffer is crisp and never cleared.
          gl.setPixelRatio(targetDpr);
          gl.setSize(cssW, cssH, false);
          gl.render(scene, camera);

          const sceneW = gl.domElement.width;
          const sceneH = gl.domElement.height;
          const footerH = Math.round(Math.max(220, sceneW * 0.14));
          outW = sceneW;
          outH = sceneH + footerH;
          outCanvas.width = outW;
          outCanvas.height = outH;

          const ctx = outCanvas.getContext('2d');
          if (!ctx) return null;

          // 1. Base backdrop + high-res 3D WebGL chamber frame
          ctx.fillStyle = '#E8EDE4';
          ctx.fillRect(0, 0, outW, sceneH);
          ctx.drawImage(gl.domElement, 0, 0, sceneW, sceneH);

          const s = Math.max(1, outW / 1200);
          const pad = Math.round(22 * s);

          // 2. Top-left scientific overlay legend card (crisp vector typography on high-res plate)
          const legendText = [
            `Air pores ~${model.modeledAirPoreSharePct}%`,
            `Water pores ~${model.modeledWaterPoreSharePct}%`,
            `Hypoxic tips ${model.hypoxicBranchCount}/${model.totalBranchCount}`,
            nutrientEvaluation
              ? `NPK ${nutrientEvaluation.summaryCode} (${nutrientEvaluation.uptakeEfficiencyPct}%)`
              : null,
            sensorArrayState
              ? `${sensorArrayState.hydraulicPreset.shortLabel} (K_sat ${sensorArrayState.hydraulicPreset.kSatCmH} cm/h)`
              : null,
            showDiffusion ? 'GLSL Diffusion On' : null,
            showFlow ? 'Xylem & Percolation Flow On' : null,
          ]
            .filter(Boolean)
            .join('   ·   ');

          ctx.font = `600 ${Math.round(13 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
          const legendW = Math.min(outW - pad * 2, ctx.measureText(legendText).width + 36 * s);
          const legendH = Math.round(36 * s);
          ctx.fillStyle = 'rgba(252, 251, 248, 0.96)';
          ctx.strokeStyle = '#C4C8BA';
          ctx.lineWidth = Math.max(1, Math.round(1.2 * s));
          ctx.beginPath();
          ctx.roundRect(pad, pad, legendW, legendH, Math.round(8 * s));
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#162019';
          ctx.textBaseline = 'middle';
          ctx.fillText(legendText, pad + Math.round(16 * s), pad + legendH / 2);

          // Top-right camera angle readout badge
          const angleText = orbitReadoutRef.current?.textContent ?? '3D Cutaway';
          ctx.font = `600 ${Math.round(12 * s)}px "IBM Plex Mono", ui-monospace, monospace`;
          const angleW = ctx.measureText(angleText).width + 26 * s;
          if (pad + legendW + 16 * s + angleW < outW - pad) {
            ctx.fillStyle = 'rgba(252, 251, 248, 0.96)';
            ctx.beginPath();
            ctx.roundRect(outW - pad - angleW, pad, angleW, legendH, Math.round(8 * s));
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#334138';
            ctx.fillText(angleText, outW - pad - angleW + Math.round(13 * s), pad + legendH / 2);
          }

          // 3. Bottom Botanical Specimen & Telemetry Plate (branded with PeteyCare Lab emblem)
          const plateY = sceneH;
          ctx.fillStyle = '#FCFBF8';
          ctx.fillRect(0, plateY, outW, footerH);
          ctx.strokeStyle = '#C6D1C0';
          ctx.lineWidth = Math.max(1.5, 1.5 * s);
          ctx.beginPath();
          ctx.moveTo(0, plateY);
          ctx.lineTo(outW, plateY);
          ctx.stroke();

          const capturedAtIso = new Date().toISOString();
          const titleLine = `${species.commonName}${
            options?.kewAcceptedName ? ` (${options.kewAcceptedName})` : ''
          }`;
          const metaRight = [
            'PeteyCare Lab',
            telemetryLabel,
            options?.experimentLabel,
            `Captured ${capturedAtIso.slice(0, 19).replace('T', ' ')} UTC`,
          ]
            .filter(Boolean)
            .join('  ·  ');

          const logoSize = Math.round(30 * s);
          drawPeteyLogoOnCanvas(ctx, pad, plateY + Math.round(11 * s), logoSize);

          ctx.textBaseline = 'top';
          ctx.fillStyle = '#162019';
          ctx.font = `600 ${Math.round(20 * s)}px "Fraunces", Georgia, serif`;
          ctx.fillText(titleLine, pad + logoSize + Math.round(10 * s), plateY + Math.round(17 * s));

          ctx.fillStyle = '#4B5950';
          ctx.font = `500 ${Math.round(12 * s)}px "IBM Plex Mono", ui-monospace, monospace`;
          const rightMetrics = ctx.measureText(metaRight);
          ctx.fillText(
            metaRight,
            Math.max(pad + logoSize + Math.round(10 * s), outW - pad - rightMetrics.width),
            plateY + Math.round(22 * s)
          );

          // Divider under plate header
          const colsY = plateY + Math.round(54 * s);
          ctx.strokeStyle = '#E4E5DC';
          ctx.lineWidth = Math.max(1, s);
          ctx.beginPath();
          ctx.moveTo(pad, colsY - Math.round(8 * s));
          ctx.lineTo(outW - pad, colsY - Math.round(8 * s));
          ctx.stroke();

          const colGap = Math.round(22 * s);
          const colW = (outW - pad * 2 - colGap * 2) / 3;

          const drawColumn = (
            colIndex: number,
            heading: string,
            lines: Array<{ label: string; value: string; accent?: string }>
          ) => {
            const x = pad + colIndex * (colW + colGap);
            ctx.fillStyle = '#1E4332';
            ctx.font = `700 ${Math.round(12 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
            ctx.fillText(heading, x, colsY);

            lines.forEach((line, idx) => {
              const ly = colsY + Math.round((24 + idx * 22) * s);
              ctx.fillStyle = '#4B5950';
              ctx.font = `500 ${Math.round(12 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
              ctx.fillText(`${line.label}: `, x, ly);
              const lw = ctx.measureText(`${line.label}: `).width;
              ctx.fillStyle = line.accent ?? '#162019';
              ctx.font = `600 ${Math.round(12 * s)}px "IBM Plex Mono", ui-monospace, monospace`;
              ctx.fillText(line.value, x + lw, ly, Math.max(60, colW - lw));
            });
          };

          drawColumn(0, 'ROOT-DEPTH TELEMETRY (RT-02)', [
            {
              label: 'Depth',
              value:
                model.rootDepthReading.depthCm !== null
                  ? `${model.rootDepthReading.depthCm.toFixed(1)} cm / ${potHeightCm} cm (${model.rootDepthReading.provenance})`
                  : `Unmeasured (${Math.round(model.rootDepthReading.depthRatioOfPot * 100)}% baseline)`,
            },
            {
              label: 'Archetype',
              value: model.rootArchitecture.archetype.label,
            },
            {
              label: 'Root tips',
              value: nutrientEvaluation
                ? `${nutrientEvaluation.uptakeEfficiencyPct}% NPK eff (${nutrientEvaluation.summaryCode}) · ${model.hypoxicBranchCount}/${model.totalBranchCount} hypoxic`
                : `${model.hypoxicBranchCount}/${model.totalBranchCount} hypoxic (${model.hypoxicRootPct}%)`,
              accent: model.hypoxicBranchCount > 0 ? '#8F241E' : '#1E4332',
            },
          ]);

          drawColumn(1, 'SOIL HYDRATION & HYDRAULICS', [
            {
              label: 'Moisture',
              value: model.moistureReading.label,
              accent: '#1E6C8E',
            },
            {
              label: 'Conductivity',
              value: sensorArrayState
                ? `${sensorArrayState.hydraulicPreset.shortLabel} · K_sat ${sensorArrayState.hydraulicPreset.kSatCmH} cm/h`
                : soilMixType,
            },
            {
              label: 'Drainage',
              value: `${hasDrainageHole ? 'Open hole' : 'Sealed base'} · Stone ${stoneLayerCm.toFixed(1)} cm`,
              accent: !hasDrainageHole || stoneLayerCm > 0 ? '#8F241E' : '#1E4332',
            },
          ]);

          // Column 3: Phase Partition Bar + Sensor Probes
          const col3X = pad + 2 * (colW + colGap);
          ctx.fillStyle = '#1E4332';
          ctx.font = `700 ${Math.round(12 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
          ctx.fillText('SUBSTRATE PHASE PARTITION (INFERRED)', col3X, colsY);

          const barY = colsY + Math.round(24 * s);
          const barH = Math.round(14 * s);
          const airW = (colW * model.modeledAirPoreSharePct) / 100;
          const waterW = (colW * model.modeledWaterPoreSharePct) / 100;
          const solidW = Math.max(0, colW - airW - waterW);

          ctx.fillStyle = '#5FA882';
          ctx.fillRect(col3X, barY, airW, barH);
          ctx.fillStyle = '#2E86AB';
          ctx.fillRect(col3X + airW, barY, waterW, barH);
          ctx.fillStyle = '#7A634C';
          ctx.fillRect(col3X + airW + waterW, barY, solidW, barH);

          ctx.fillStyle = '#162019';
          ctx.font = `600 ${Math.round(12 * s)}px "IBM Plex Mono", ui-monospace, monospace`;
          ctx.fillText(
            `Air ${model.modeledAirPoreSharePct}% · Water ${model.modeledWaterPoreSharePct}% · Solid ${model.solidMatrixSharePct}%`,
            col3X,
            barY + Math.round(22 * s),
            colW
          );

          const probeSummary = sensorArrayState
            ? sensorArrayState.depthProbes
                .map((p) => `${p.depthLabel.slice(0, 3)} ${p.readingPct !== null ? `${p.readingPct}%` : '—'}`)
                .join(' · ')
            : `Aeration ${stratEval.aerationScore}/100 (${stratEval.breathingRating})`;
          ctx.fillStyle = '#4B5950';
          ctx.font = `500 ${Math.round(11.5 * s)}px "IBM Plex Mono", ui-monospace, monospace`;
          ctx.fillText(probeSummary, col3X, barY + Math.round(44 * s), colW);

          const blob = await new Promise<Blob | null>((resolve) =>
            outCanvas.toBlob(resolve, 'image/png')
          );
          if (!blob) return null;

          const speciesSlug = speciesId.toLowerCase().replace(/[^a-z0-9]+/g, '-');
          const stampSlug = capturedAtIso.slice(0, 19).replace(/[:T]/g, '-');
          return {
            blob,
            width: outW,
            height: outH,
            filename: `peteycare-3d-${speciesSlug}-${potHeightCm}cm-${stampSlug}.png`,
            capturedAtIso,
          };
        } finally {
          // Immediately restore live viewport resolution & re-render so the canvas never flickers
          gl.setPixelRatio(prevDpr);
          gl.setSize(prevSize.x, prevSize.y, false);
          gl.render(scene, camera);
        }
      },
    }),
    [
      webglUnavailable,
      isSoftwareGl,
      model,
      sensorArrayState,
      showDiffusion,
      showFlow,
      species.commonName,
      speciesId,
      telemetryLabel,
      potHeightCm,
      soilMixType,
      hasDrainageHole,
      stoneLayerCm,
      stratEval.aerationScore,
      stratEval.breathingRating,
      nutrientEvaluation,
    ]
  );

  if (webglUnavailable) {
    return (
      <div className="rounded-[12px] border border-[#D8DAD0] bg-[#E8EDE4] p-6 text-center space-y-3">
        <p className="type-card-title text-[#141E18]">
          3D WebGL context unavailable on this display
        </p>
        <p className="type-body text-[#425048]">
          Switch to the synchronized 2D schematic to inspect the perched water table and root layers.
        </p>
        {onSwitchTo2D && (
          <button
            type="button"
            onClick={onSwitchTo2D}
            className="mac-button-primary px-3.5 py-2 rounded-lg type-label whitespace-nowrap cursor-pointer"
          >
            Open 2D Hydrology Schematic
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="relative rounded-[12px] border border-[#D8DAD0] bg-[#E8EDE4] overflow-hidden">
      {/* Minimal Top-Left Legend Strip (Solid surface, zero backdrop-blur over WebGL) */}
      <div className="absolute top-3 left-3 z-10 pointer-events-none flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 rounded-lg bg-[#FCFBF8] border border-[#D8DAD0] type-meta text-[#29362E]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#8CC8A7]" aria-hidden="true" />
          <span>
            Air pores <span className="type-data text-[13px]">~{model.modeledAirPoreSharePct}%</span>
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#2E86AB]" aria-hidden="true" />
          <span>
            Water pores <span className="type-data text-[13px]">~{model.modeledWaterPoreSharePct}%</span>
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#B64A2D]" aria-hidden="true" />
          <span>
            Hypoxic tips (
            <span className="type-data text-[13px]">
              {model.hypoxicBranchCount}/{model.totalBranchCount}
            </span>
            )
          </span>
        </span>
        {showFlow && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#30B880]" aria-hidden="true" />
            <span>Xylem uptake ↑</span>
          </span>
        )}
        {nutrientEvaluation && (
          <span className="inline-flex items-center gap-1.5 text-[#141E18]">
            <span
              className="w-2.5 h-2.5 rounded-xs"
              style={{
                backgroundColor:
                  nutrientEvaluation.regime === 'high_efficiency'
                    ? '#18A974'
                    : nutrientEvaluation.regime === 'moderate_efficiency'
                      ? '#D99B2B'
                      : nutrientEvaluation.regime === 'excess_osmotic_stress'
                        ? '#8E3B56'
                        : '#C45335',
              }}
              aria-hidden="true"
            />
            <span>
              Tip uptake{' '}
              <span className="type-data text-[13px]">
                {nutrientEvaluation.uptakeEfficiencyPct}% ({nutrientEvaluation.summaryCode})
              </span>
            </span>
          </span>
        )}
        {sensorArrayState && (
          <span className="text-[#1E4332] font-semibold">
            · {sensorArrayState.hydraulicPreset.shortLabel} (
            <span className="type-data text-[13px]">
              K_sat {sensorArrayState.hydraulicPreset.kSatCmH} cm/h
            </span>
            )
          </span>
        )}
        {telemetryLabel && (
          <span className="type-data text-[13px] text-[#425048]">
            · {telemetryLabel}
          </span>
        )}
      </div>

      {/* Dedicated React Three Fiber Viewport with Interactive Mouse Orbit, Zoom, Pan & Keyboard Support */}
      <div
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            triggerCameraStep('orbitLeft');
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            triggerCameraStep('orbitRight');
          } else if (e.key === '+' || e.key === '=') {
            e.preventDefault();
            triggerCameraStep('zoomIn');
          } else if (e.key === '-' || e.key === '_') {
            e.preventDefault();
            triggerCameraStep('zoomOut');
          } else if (e.key === 'r' || e.key === 'R') {
            e.preventDefault();
            setExplodeAmount(0);
            applyCameraPreset('cutaway');
          }
        }}
        className="relative w-full h-[370px] sm:h-[410px] cursor-grab active:cursor-grabbing touch-none select-none focus-visible:outline-2 focus-visible:outline-[#1E4332] focus-visible:outline-offset-[-2px]"
        role="region"
        aria-label={`Interactive 3D substrate porosity and root architecture chamber for ${species.commonName}, pot height ${potHeightCm} cm, modeled air pore share ${model.modeledAirPoreSharePct}%. Drag to orbit, scroll to zoom, right-drag to pan, or use arrow keys, plus/minus, and R to reset.`}
      >
        <Canvas
          frameloop="demand"
          dpr={isSoftwareGl ? 1 : [1, 2]}
          shadows={!isSoftwareGl}
          camera={{ position: CAMERA_PRESETS.cutaway.pos, fov: 36, near: 0.1, far: 40 }}
          gl={{
            antialias: !isSoftwareGl,
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.08,
          }}
          onCreated={({ gl, scene, camera }) => {
            r3fContextRef.current = { gl, scene, camera };
            gl.outputColorSpace = THREE.SRGBColorSpace;
            const dom = gl.domElement;
            dom.addEventListener('webglcontextlost', (e) => {
              e.preventDefault();
              setWebglUnavailable(true);
            });
            dom.addEventListener('webglcontextrestored', () => {
              setWebglUnavailable(false);
            });
          }}
        >
          <SubstratePorosityScene
            model={model}
            potHeightCm={potHeightCm}
            sensorArrayState={sensorArrayState}
            soilHydraulicPreset={soilHydraulicPreset}
            leafShape={species.leafShape}
            hasDrainageHole={hasDrainageHole}
            stoneLayerCm={stoneLayerCm}
            carbonMaterial={carbonMaterial}
            soilMixType={soilMixType}
            compactionLevel={compactionLevel}
            isStressed={stratEval.breathingRating === 'Hypoxia Risk'}
            isSoftwareGl={isSoftwareGl}
            soilXRay={soilXRay}
            showPores={showPores}
            showSensors={showSensors}
            showFlow={showFlow}
            showDiffusion={showDiffusion}
            showCallouts={showCallouts}
            targetMoisture01={targetMoisture01}
            moistureChangeNonce={moistureChangeNonce}
            nutrientEvaluation={nutrientEvaluation}
            explodeTarget={explodeAmount}
            cameraGoal={cameraGoal}
            cameraStep={cameraStep}
            onCameraGoalArrived={() => setCameraGoal(null)}
            onOrbitTelemetry={handleOrbitTelemetry}
          />
        </Canvas>

        {/* Discreet Bottom-Right Orbit/Zoom Telemetry & Quick Step Bar (Zero center occlusion) */}
        <div className="absolute bottom-2.5 right-3 z-10 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FCFBF8] border border-[#D8DAD0] type-meta text-[#29362E]">
          <span className="hidden sm:inline text-[#425048]">
            Drag orbit · Scroll zoom · Right-drag pan
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-[#C4C8BA]">
            ·
          </span>
          <span
            ref={orbitReadoutRef}
            className="type-data text-[13px] font-semibold text-[#141E18] whitespace-nowrap"
          >
            Az 41° · El 16° · 1.0×
          </span>
          <span aria-hidden="true" className="text-[#C4C8BA]">
            |
          </span>
          <button
            type="button"
            onClick={() => triggerCameraStep('orbitLeft')}
            aria-label="Orbit camera left 45 degrees"
            title="Orbit left 45°"
            className="p-1 rounded hover:bg-[#E3ECE0] text-[#141E18] cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => triggerCameraStep('orbitRight')}
            aria-label="Orbit camera right 45 degrees"
            title="Orbit right 45°"
            className="p-1 rounded hover:bg-[#E3ECE0] text-[#141E18] cursor-pointer transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => triggerCameraStep('zoomIn')}
            aria-label="Zoom in toward root zone"
            title="Zoom in"
            className="p-1 rounded hover:bg-[#E3ECE0] text-[#141E18] cursor-pointer transition-colors"
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => triggerCameraStep('zoomOut')}
            aria-label="Zoom out from chamber"
            title="Zoom out"
            className="p-1 rounded hover:bg-[#E3ECE0] text-[#141E18] cursor-pointer transition-colors"
          >
            <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Modeled Porosity Partition Bar (Explicitly labeled as inferred from substrate + telemetry) */}
      <div className="px-4 py-2.5 bg-[#F4F3EE] border-t border-[#D8DAD0] space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 type-meta">
          <span className="font-semibold text-[#141E18]">
            3D Substrate Phase Partition{' '}
            <span className="font-normal text-[#425048]">
              (inferred · <span className="type-data text-[13px]">{model.moistureReading.label}</span>)
            </span>
          </span>
          <span className="type-data text-[13px] text-[#29362E]">
            Air {model.modeledAirPoreSharePct}% · Water {model.modeledWaterPoreSharePct}% · Solid{' '}
            {model.solidMatrixSharePct}%
          </span>
        </div>
        <div className="h-2 w-full rounded bg-[#D8DAD0] overflow-hidden flex" aria-hidden="true">
          <div
            style={{ width: `${model.modeledAirPoreSharePct}%` }}
            className="bg-[#5FA882]"
          />
          <div
            style={{ width: `${model.modeledWaterPoreSharePct}%` }}
            className="bg-[#2E86AB]"
          />
          <div
            style={{ width: `${model.solidMatrixSharePct}%` }}
            className="bg-[#7A634C]"
          />
        </div>
        <div className="pt-1 flex flex-wrap items-center justify-between gap-2 type-meta text-[#29362E]">
          <span>
            <strong className="text-[#141E18]">Root archetype:</strong>{' '}
            {model.rootArchitecture.archetype.label}
          </span>
          <span className="type-data text-[13px] text-[#1E4332]">
            {model.rootDepthReading.label} · {model.rootArchitecture.segments.length} segs /{' '}
            {model.rootArchitecture.apicalTips.length} tips
          </span>
        </div>
      </div>

      {/* Collapsible Bottom Control Dock (Zero Mid-Screen Occlusion) */}
      <div className="border-t border-[#D8DAD0] bg-[#FCFBF8] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setDockCollapsed((c) => !c)}
            className="inline-flex items-center gap-1.5 type-label text-[#141E18] hover:text-[#1E4332] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5 text-[#1E4332]" aria-hidden="true" />
            <span>3D Porosity &amp; Root Controls</span>
            {dockCollapsed ? (
              <ChevronUp className="w-3.5 h-3.5 text-[#425048]" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[#425048]" aria-hidden="true" />
            )}
          </button>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSoilXRay((v) => !v)}
              aria-pressed={soilXRay}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md type-label border cursor-pointer whitespace-nowrap shrink-0 ${
                soilXRay
                  ? 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332]'
                  : 'bg-white border-[#C4C8BA] text-[#29362E] hover:bg-[#F4F3EE]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Soil X-Ray</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPores((v) => !v)}
              aria-pressed={showPores}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md type-label border cursor-pointer whitespace-nowrap shrink-0 ${
                showPores
                  ? 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332]'
                  : 'bg-white border-[#C4C8BA] text-[#29362E] hover:bg-[#F4F3EE]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Pore Cloud</span>
            </button>
            <button
              type="button"
              onClick={() => setShowDiffusion((v) => !v)}
              aria-pressed={showDiffusion}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md type-label border cursor-pointer whitespace-nowrap shrink-0 ${
                showDiffusion
                  ? 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332]'
                  : 'bg-white border-[#C4C8BA] text-[#29362E] hover:bg-[#F4F3EE]'
              }`}
            >
              <Droplets className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Diffusion Shader</span>
            </button>
            <button
              type="button"
              onClick={() => setShowFlow((v) => !v)}
              aria-pressed={showFlow}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md type-label border cursor-pointer whitespace-nowrap shrink-0 ${
                showFlow
                  ? 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332]'
                  : 'bg-white border-[#C4C8BA] text-[#29362E] hover:bg-[#F4F3EE]'
              }`}
            >
              <Waves className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Water &amp; Root Flow</span>
            </button>
            {sensorArrayState && (
              <button
                type="button"
                onClick={() => setShowSensors((v) => !v)}
                aria-pressed={showSensors}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md type-label border cursor-pointer whitespace-nowrap shrink-0 ${
                  showSensors
                    ? 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332]'
                    : 'bg-white border-[#C4C8BA] text-[#29362E] hover:bg-[#F4F3EE]'
                }`}
              >
                <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sensors</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCallouts((v) => !v)}
              aria-pressed={showCallouts}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md type-label border cursor-pointer whitespace-nowrap shrink-0 ${
                showCallouts
                  ? 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332]'
                  : 'bg-white border-[#C4C8BA] text-[#29362E] hover:bg-[#F4F3EE]'
              }`}
            >
              <Tag className="w-3.5 h-3.5" aria-hidden="true" />
              <span>3D Pins</span>
            </button>
            {onRequestSnapshot && (
              <button
                type="button"
                onClick={onRequestSnapshot}
                className="mac-button-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md type-label cursor-pointer whitespace-nowrap shrink-0"
              >
                <Camera className="w-3.5 h-3.5 text-[#1E4332]" aria-hidden="true" />
                <span>HD Snapshot</span>
              </button>
            )}
            {onSwitchTo2D && (
              <button
                type="button"
                onClick={onSwitchTo2D}
                className="mac-button-secondary px-2.5 py-1.5 rounded-md type-label cursor-pointer whitespace-nowrap shrink-0"
              >
                2D Schematic
              </button>
            )}
          </div>
        </div>

        {!dockCollapsed && (
          <div className="mt-2.5 pt-2.5 border-t border-[#D8DAD0] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'cutaway', label: 'Cutaway' },
                  { id: 'porosity', label: 'Porosity' },
                  { id: 'roots', label: 'Root Zone' },
                  { id: 'deepTip', label: 'Deepest Tip' },
                  { id: 'underside', label: 'Drainage Angle' },
                  { id: 'rim', label: 'Watering Rim' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyCameraPreset(preset.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md type-label border cursor-pointer whitespace-nowrap shrink-0 ${
                    activePreset === preset.id
                      ? 'bg-[#1E4332] border-[#142C21] text-white'
                      : 'bg-white border-[#C4C8BA] text-[#141E18] hover:bg-[#F4F3EE]'
                  }`}
                >
                  {preset.id === 'deepTip' && (
                    <Crosshair className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{preset.label}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setExplodeAmount(0);
                  applyCameraPreset('cutaway');
                }}
                aria-label="Reset 3D view"
                className="mac-button-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md type-label cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>

            <label className="inline-flex items-center gap-2 type-label text-[#29362E] whitespace-nowrap">
              <span>Explode layers</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={explodeAmount}
                onChange={(e) => setExplodeAmount(Number(e.target.value))}
                className="w-24 accent-[#1E4332] cursor-pointer"
              />
              <span className="type-data text-[13px] text-[#425048] w-10 text-right">
                {Math.round(explodeAmount * 100)}%
              </span>
            </label>
          </div>
        )}
      </div>
    </div>
  );
  }
);

HydrologyChamber3D.displayName = 'HydrologyChamber3D';
