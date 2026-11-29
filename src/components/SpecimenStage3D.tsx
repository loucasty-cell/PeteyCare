import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RotateCcw } from 'lucide-react';
import { getSpeciesById } from '../engine/careEngine';
import { CareInput, LeafShape, UrgencyLevel } from '../types/lab';

export interface SpecimenStage3DProps {
  speciesId: string;
  input: CareInput;
  level: UrgencyLevel;
  ruleId: string;
  onSwitchTo2D?: () => void;
}

type SpecimenPreset = 'front' | 'canopy' | 'soil';

const PRESETS: Record<
  SpecimenPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  front: { pos: [2.7, 1.9, 3.2], target: [0, 0.95, 0] },
  canopy: { pos: [0.35, 3.3, 2.05], target: [0, 1.15, 0] },
  soil: { pos: [1.8, 1.4, 2.1], target: [0, 0.72, 0] },
};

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

function disposeGroup(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => m.dispose());
    }
  });
  while (group.children.length > 0) {
    group.remove(group.children[0]);
  }
}

function buildSpecimenFoliage(
  leafShape: LeafShape,
  rimY: number,
  droopFactor: number,
  isYellowing: boolean,
  isCold: boolean
): THREE.Group {
  const group = new THREE.Group();
  const primaryHex = isYellowing ? 0x99953c : isCold ? 0x3b6e68 : 0x2b6245;
  const secondaryHex = isYellowing ? 0xb49f46 : isCold ? 0x4d827a : 0x3c7d57;

  const stemMat = new THREE.MeshStandardMaterial({ color: 0x2a4f38, roughness: 0.75 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: primaryHex,
    roughness: 0.42,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const innerMat = new THREE.MeshStandardMaterial({
    color: secondaryHex,
    roughness: 0.46,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const crown = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.12, 0.18, 14),
    stemMat
  );
  crown.position.set(0, rimY + 0.07, 0);
  group.add(crown);

  if (leafShape === 'spear') {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(0.11, 0.56, 0, 1.38);
    s.quadraticCurveTo(-0.11, 0.56, 0, 0);
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 0.024,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.005,
      bevelSegments: 2,
    });
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * Math.PI * 2;
      const blade = new THREE.Mesh(geo, i % 2 === 0 ? leafMat : innerMat);
      blade.position.set(Math.cos(ang) * 0.15, rimY + 0.02, Math.sin(ang) * 0.15);
      blade.rotation.set(0.08 + droopFactor * 0.45, ang, 0.06);
      blade.scale.setScalar(0.78 + (i % 3) * 0.14);
      blade.castShadow = true;
      group.add(blade);
    }
    return group;
  }

  if (leafShape === 'rosette') {
    const petalGeo = new THREE.SphereGeometry(0.24, 14, 12);
    petalGeo.scale(1.15, 0.36, 1.55);
    for (let ring = 0; ring < 2; ring++) {
      const count = ring === 0 ? 8 : 5;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + ring * 0.35;
        const p = new THREE.Mesh(petalGeo, ring === 0 ? leafMat : innerMat);
        const rad = ring === 0 ? 0.33 : 0.17;
        p.position.set(Math.cos(ang) * rad, rimY + 0.12 + ring * 0.11, Math.sin(ang) * rad);
        p.rotation.set(0.22 + droopFactor * 0.32 - ring * 0.1, -ang + Math.PI / 2, 0);
        p.castShadow = true;
        group.add(p);
      }
    }
    return group;
  }

  const count = leafShape === 'ribbon' || leafShape === 'palm' ? 8 : 6;
  const s = new THREE.Shape();
  if (leafShape === 'ribbon' || leafShape === 'palm') {
    s.moveTo(0, 0);
    s.quadraticCurveTo(0.08, 0.48, 0, 1.0);
    s.quadraticCurveTo(-0.08, 0.48, 0, 0);
  } else {
    s.moveTo(0, 0);
    s.bezierCurveTo(0.29, 0.14, 0.34, 0.56, 0, 0.76);
    s.bezierCurveTo(-0.34, 0.56, -0.29, 0.14, 0, 0);
  }
  const bladeGeo = new THREE.ExtrudeGeometry(s, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
  });

  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + 0.25;
    const height = (0.7 + (i % 3) * 0.2) * (1 - droopFactor * 0.3);
    const reach = 0.42 + (i % 2) * 0.18 + droopFactor * 0.14;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, rimY + 0.1, 0),
      new THREE.Vector3(
        Math.cos(ang) * reach * 0.45,
        rimY + height * 0.72,
        Math.sin(ang) * reach * 0.45
      ),
      new THREE.Vector3(Math.cos(ang) * reach, rimY + height, Math.sin(ang) * reach),
    ]);
    const petiole = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 12, 0.022, 7, false),
      stemMat
    );
    petiole.castShadow = true;
    group.add(petiole);

    const blade = new THREE.Mesh(bladeGeo, i % 2 === 0 ? leafMat : innerMat);
    blade.position.set(Math.cos(ang) * reach, rimY + height, Math.sin(ang) * reach);
    blade.rotation.set(0.62 + droopFactor * 0.65, -ang + Math.PI / 2, 0);
    blade.scale.setScalar(leafShape === 'split' || leafShape === 'fiddle' ? 1.06 : 0.88);
    blade.castShadow = true;
    group.add(blade);
  }

  return group;
}

/**
 * Interactive Three.js 3D Stylized Botanical Specimen for the Care Sandbox Hub.
 * Scales pot geometry by container volume (L), adjusts soil moisture color and
 * standing-water cues, and reflects turgor droop / chlorosis / light intensity 1:1.
 */
export const SpecimenStage3D: React.FC<SpecimenStage3DProps> = ({
  speciesId,
  input,
  level,
  ruleId,
  onSwitchTo2D,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [preset, setPreset] = useState<SpecimenPreset>('front');

  const propsRef = useRef({ speciesId, input, level, ruleId });
  propsRef.current = { speciesId, input, level, ruleId };

  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const rebuildRef = useRef<(() => void) | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w0 = Math.max(container.clientWidth, 300);
    const h0 = Math.max(container.clientHeight, 300);
    renderer.setSize(w0, h0);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#E8EDE4');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(35, w0 / h0, 0.1, 35);
    camera.position.set(...PRESETS.front.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...PRESETS.front.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.8;
    controls.maxDistance = 6.5;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();

    const hemi = new THREE.HemisphereLight(0xf6faf4, 0xcac5b8, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e2, 1.5);
    keyLight.position.set(4.0, 5.8, 3.8);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd9ebe2, 0.6);
    rimLight.position.set(-3.8, 2.8, -3.2);
    scene.add(rimLight);

    // Subtle tabletop disc for grounding
    const tableDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 1.6, 0.05, 42),
      new THREE.MeshStandardMaterial({ color: 0xd9ddd3, roughness: 0.92 })
    );
    tableDisc.position.y = -0.025;
    tableDisc.receiveShadow = !isSoftwareGl;
    scene.add(tableDisc);

    const specimenGroup = new THREE.Group();
    scene.add(specimenGroup);

    const rebuild = () => {
      const { speciesId: spId, input: inp, level: lvl, ruleId: rId } = propsRef.current;
      const species = getSpeciesById(spId);
      disposeGroup(specimenGroup);

      // Background & light intensity reflect rule urgency and light input
      scene.background = new THREE.Color(lvl === 'Emergency' ? '#EFE8E3' : '#E8EDE4');
      keyLight.intensity =
        inp.light === 'direct' ? 1.95 : inp.light === 'low' ? 1.05 : 1.5;

      // Scale pot cleanly with real pot volume (Litres)
      const potL = Number(inp.pot);
      const scaleVol = Number.isFinite(potL) && potL > 0
        ? THREE.MathUtils.clamp(0.84 + Math.cbrt(potL) * 0.14, 0.85, 1.24)
        : 1.0;

      const potH = 0.88 * scaleVol;
      const rBot = 0.48 * scaleVol;
      const rTop = 0.66 * scaleVol;

      // Ceramic saucer (shows water cue when standing/flood)
      const isStanding = ['standing', 'flood', 'wet'].includes(rId) || inp.symptom === 'standing';
      const saucer = new THREE.Mesh(
        new THREE.CylinderGeometry(rBot + 0.14, rBot + 0.09, 0.08, 36),
        new THREE.MeshStandardMaterial({ color: 0xb66c4e, roughness: 0.78 })
      );
      saucer.position.y = 0.04;
      saucer.receiveShadow = !isSoftwareGl;
      specimenGroup.add(saucer);

      if (isStanding) {
        const waterPool = new THREE.Mesh(
          new THREE.RingGeometry(rBot - 0.02, rBot + 0.11, 36),
          new THREE.MeshPhysicalMaterial({
            color: 0x2a82a6,
            roughness: 0.12,
            transparent: true,
            opacity: 0.72,
          })
        );
        waterPool.rotation.x = -Math.PI / 2;
        waterPool.position.y = 0.086;
        specimenGroup.add(waterPool);
      }

      // Main planter shell (LatheGeometry)
      const pts = [
        new THREE.Vector2(0.01, 0.06),
        new THREE.Vector2(rBot, 0.06),
        new THREE.Vector2(rTop, potH - 0.06),
        new THREE.Vector2(rTop + 0.04, potH - 0.05),
        new THREE.Vector2(rTop + 0.04, potH + 0.04),
        new THREE.Vector2(rTop - 0.05, potH + 0.04),
        new THREE.Vector2(rTop - 0.05, potH - 0.05),
      ];
      const potMesh = new THREE.Mesh(
        new THREE.LatheGeometry(pts, 38),
        new THREE.MeshStandardMaterial({
          color: inp.drain === 'no' ? 0x62736d : 0xc77d5c,
          roughness: 0.74,
          metalness: 0.02,
        })
      );
      potMesh.castShadow = !isSoftwareGl;
      potMesh.receiveShadow = !isSoftwareGl;
      specimenGroup.add(potMesh);

      // Soil disc darkened proportionally by raw moisture %
      const moistNum = Number(inp.moisture);
      const moistFrac = Number.isFinite(moistNum)
        ? THREE.MathUtils.clamp(moistNum / 100, 0, 1)
        : 0.45;
      const soilColor = new THREE.Color('#8C745A').lerp(
        new THREE.Color('#2E2218'),
        moistFrac
      );
      const soilDisc = new THREE.Mesh(
        new THREE.CircleGeometry(rTop - 0.045, 32),
        new THREE.MeshStandardMaterial({ color: soilColor, roughness: 0.94 })
      );
      soilDisc.rotation.x = -Math.PI / 2;
      soilDisc.position.y = potH - 0.02;
      specimenGroup.add(soilDisc);

      // Foliage posture & coloration driven by ruleId / symptom
      const isWilting =
        ['rot', 'heat', 'wiltwet', 'drywilt', 'verydry', 'wilt'].includes(rId) ||
        inp.symptom === 'wilt' ||
        inp.symptom === 'rot';
      const isYellowing =
        ['yellow', 'burn', 'tips'].includes(rId) ||
        inp.symptom === 'yellow' ||
        inp.symptom === 'scorch' ||
        inp.symptom === 'tips';
      const isCold = rId === 'freeze' || rId === 'cool';
      const droopFactor = isWilting ? 0.85 : lvl === 'Today' ? 0.35 : 0;

      const foliage = buildSpecimenFoliage(
        species.leafShape,
        potH - 0.02,
        droopFactor,
        isYellowing,
        isCold
      );
      specimenGroup.add(foliage);
    };

    rebuildRef.current = rebuild;
    rebuild();

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;
    let lastTime = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        let needsMore = false;
        const goal = cameraGoalRef.current;
        if (goal) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, goal.pos.x, 7, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, goal.pos.y, 7, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, goal.pos.z, 7, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, goal.target.x, 7, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, goal.target.y, 7, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, goal.target.z, 7, dt);
          if (
            camera.position.distanceTo(goal.pos) < 0.015 &&
            controls.target.distanceTo(goal.target) < 0.015
          ) {
            camera.position.copy(goal.pos);
            controls.target.copy(goal.target);
            cameraGoalRef.current = null;
          } else {
            needsMore = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || needsMore)) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;
    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', () => {
      cameraGoalRef.current = null;
    });

    const handleLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleLost);

    const ro = new ResizeObserver(() => {
      if (disposed || !container) return;
      const w = Math.max(container.clientWidth, 260);
      const h = Math.max(container.clientHeight, 260);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    ro.observe(container);

    if (!isSoftwareGl) renderer.compile(scene, camera);
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleLost);
      disposeGroup(specimenGroup);
      tableDisc.geometry.dispose();
      (tableDisc.material as THREE.Material).dispose();
      envTex.dispose();
      renderer.dispose();
      if (container) container.innerHTML = '';
    };
  }, []);

  useEffect(() => {
    rebuildRef.current?.();
    requestRenderRef.current?.();
  }, [speciesId, input, level, ruleId]);

  const applyPreset = (next: SpecimenPreset) => {
    setPreset(next);
    const p = PRESETS[next];
    cameraGoalRef.current = {
      pos: new THREE.Vector3(...p.pos),
      target: new THREE.Vector3(...p.target),
    };
    requestRenderRef.current?.();
  };

  if (webglFailed) {
    return (
      <div className="p-6 text-center bg-[#E8EDE4] space-y-2">
        <p className="text-sm font-semibold text-[#162019]">3D WebGL unavailable</p>
        {onSwitchTo2D && (
          <button
            type="button"
            onClick={onSwitchTo2D}
            className="mac-button-primary px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
          >
            Switch to 2D Botanical Character
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="relative bg-[#E8EDE4]">
      <div
        ref={mountRef}
        className="w-full h-[300px]"
        role="img"
        aria-label={`Interactive 3D specimen preview for ${getSpeciesById(speciesId).commonName}`}
      />
      <div className="px-4 py-2 bg-[#FCFBF8] border-t border-[#D8DAD0] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'front', label: 'Front' },
              { id: 'canopy', label: 'Canopy' },
              { id: 'soil', label: 'Soil Rim' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => applyPreset(item.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer whitespace-nowrap shrink-0 ${
                preset === item.id
                  ? 'bg-[#1E4332] border-[#142C21] text-white'
                  : 'bg-white border-[#C4C8BA] text-[#162019] hover:bg-[#F4F3EE]'
              }`}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => applyPreset('front')}
            aria-label="Reset 3D specimen camera"
            className="mac-button-secondary p-1.5 rounded-md cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
        {onSwitchTo2D && (
          <button
            type="button"
            onClick={onSwitchTo2D}
            className="mac-button-secondary px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            2D Character
          </button>
        )}
      </div>
    </div>
  );
};
