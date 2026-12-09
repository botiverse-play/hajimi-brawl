// Hajimi 3D Brawl — Mobile & Desktop Hardware-Accelerated (WebGPU PBR + WebGL2 GPU Skinning Fallback)
// Q-Chibi Mocap Sparring, Tree-Smashing & Procedural Garment Weaver Demo powered by @holtjs/stage

import {
  Camera,
  DirectLight,
  HitReaction3D,
  LookAtIk3D,
  MeshRenderer,
  OrbitControls3D,
  ParticleSystem3D,
  PhysicalMaterial3D,
  PointLight,
  ProceduralPagodaRenderer3D,
  ProceduralTreeRenderer3D,
  createCylinderGeometry,
  createEngine,
  createSphereGeometry,
  createTorusGeometry,
} from '@holtjs/stage/entity';
import { loadGltfIntoScene, normalizeCharacterEntity3D } from '@holtjs/stage/gltf';
import { arcSweepTouches } from '@holtjs/stage/hit';
import { PhysicsWorld3D } from '@holtjs/stage/physics3d';
import {
  OUTFIT_PRESETS,
  applyOutfitToFighter,
  generateRandomOutfitSpec,
  prepareFighterWardrobe,
  syncFighterWeaponPose,
} from './outfits.js';
import { createWebGl2SceneRenderer } from './webgl2-renderer.js';
import { createDojoSfx } from './sfx.js';

const GLB_FALLBACK_BYTES = 1_717_376;

const MOVES = {
  punch: { clip: 'KOF_08_JabCrossCombo', label: '直摆组合拳', dmg: 14, hits: [0.20, 0.56], hitDmgs: [6, 8], duration: 1.50, knock: 2.2, reach: 1.48, arcDeg: 110, limb: 'hand' },
  hook: { clip: 'KOF_09_HeavyHookKO', label: '重勾拳 KO', dmg: 18, hits: [0.28], hitDmgs: [18], duration: 1.60, knock: 4.1, reach: 1.46, arcDeg: 120, limb: 'hand', heavy: true },
  kick: { clip: 'KOF_06_KarateRoundhouse', label: '空手道回旋踢', dmg: 15, hits: [0.26], hitDmgs: [15], duration: 1.45, knock: 3.6, reach: 1.56, arcDeg: 150, limb: 'foot', heavy: true, isSpinKick: true },
  sideKick: { clip: 'KOF_07_KarateSideKick', label: '侧踹重击', dmg: 14, hits: [0.25], hitDmgs: [14], duration: 1.40, knock: 3.4, reach: 1.54, arcDeg: 105, limb: 'foot' },
  highKick: { clip: 'KOF_10_FightingHighKick', label: '高位劈腿', dmg: 16, hits: [0.28], hitDmgs: [16], duration: 1.45, knock: 3.5, reach: 1.54, arcDeg: 115, limb: 'foot', heavy: true, isSpinKick: true },
  tornado: { clip: 'KOF_01_WushuTornado360', label: '360° 旋风腿', dmg: 20, hits: [0.25, 0.72], hitDmgs: [8, 12], duration: 1.70, knock: 4.0, reach: 1.64, arcDeg: 310, limb: 'foot', heavy: true, isSpinKick: true },
  whirlwind: { clip: 'KOF_04_Whirlwind720Spin', label: '720° 疾风连旋', dmg: 23, hits: [0.22, 0.62, 1.04], hitDmgs: [7, 7, 9], duration: 1.80, knock: 4.3, reach: 1.66, arcDeg: 330, limb: 'foot', heavy: true, isSpinKick: true },
  sword: { clip: 'KOF_11_SwordSlashFlurry', label: '居合拔刀连斩', dmg: 21, hits: [0.20, 0.55, 0.94], hitDmgs: [6, 6, 9], duration: 1.75, knock: 3.9, reach: 1.96, arcDeg: 170, limb: 'hand', isBlade: true, heavy: true },
  super: { clip: 'KOF_00_SuperCombo_Reel', label: '五段必杀终结技!', dmg: 35, hits: [0.18, 0.50, 0.86, 1.24, 1.68], hitDmgs: [5, 5, 6, 6, 13], duration: 2.45, knock: 5.0, reach: 1.74, arcDeg: 300, limb: 'both', heavy: true, isSuper: true },
  roll: { clip: 'KOF_05_FlyingLeapRoll', label: '飞身翻滚切入', dmg: 9, hits: [0.30], hitDmgs: [9], duration: 1.15, knock: 1.4, reach: 1.48, arcDeg: 120, limb: 'foot', isGapCloser: true },
};

const AI_MOVE_KEYS = ['punch', 'kick', 'hook', 'tornado', 'sideKick', 'highKick', 'whirlwind', 'sword', 'super'];

function reportDiagError(prefix, err) {
  try {
    if (typeof window !== 'undefined' && typeof window.reportError === 'function') {
      const msg = err && err.message ? err.message : String(err);
      window.reportError(new Error(`${prefix}: ${msg}`));
    }
  } catch {}
}

function computeViewportSize(isSwAdapter) {
  const cssW = Math.max(280, window.innerWidth || 1280);
  const cssH = Math.max(280, window.innerHeight || 720);
  const aspect = cssW / cssH;
  const isPortrait = aspect < 0.95;
  const isMobile = cssW < 768 || cssH < 520;
  const rawDpr = window.devicePixelRatio || 1;
  const dpr = isSwAdapter ? 1.0 : Math.min(rawDpr, isMobile ? 1.35 : 1.75);
  const maxLongEdge = isSwAdapter ? 960 : (isMobile ? 1080 : 1920);
  const scale = Math.min(dpr, maxLongEdge / Math.max(cssW, cssH));
  return {
    cssW,
    cssH,
    width: Math.max(64, Math.round(cssW * scale)),
    height: Math.max(64, Math.round(cssH * scale)),
    aspect,
    isPortrait,
    isMobile,
  };
}

async function fetchGlbWithProgress(url, onProgress) {
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${resp.status}`);
  }
  const headerLen = Number(resp.headers.get('content-length')) || 0;
  const totalBytes = headerLen > 0 ? headerLen : GLB_FALLBACK_BYTES;
  const totalMB = (totalBytes / (1024 * 1024)).toFixed(1);

  if (!resp.body || typeof resp.body.getReader !== 'function') {
    onProgress({ percent: 45, loadedMB: (totalBytes * 0.45 / (1024 * 1024)).toFixed(1), totalMB, stage: '正在下载 Q 版动捕与格斗动作资源…' });
    const ab = await resp.arrayBuffer();
    const realMB = (ab.byteLength / (1024 * 1024)).toFixed(1);
    onProgress({ percent: 86, loadedMB: realMB, totalMB: realMB, stage: '动捕模型下载完成，正在解析骨骼…' });
    return new Uint8Array(ab);
  }

  const reader = resp.body.getReader();
  let cap = Math.max(totalBytes, 1024 * 1024);
  let buf = new Uint8Array(cap);
  let received = 0;
  let lastReportedPct = -1;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      if (received + value.byteLength > buf.byteLength) {
        let nextCap = buf.byteLength * 2;
        while (nextCap < received + value.byteLength) nextCap *= 2;
        const grown = new Uint8Array(nextCap);
        grown.set(buf.subarray(0, received));
        buf = grown;
      }
      buf.set(value, received);
      received += value.byteLength;
      const ratio = Math.min(1, received / Math.max(1, totalBytes));
      const pct = Math.round(8 + ratio * 78);
      if (pct !== lastReportedPct) {
        lastReportedPct = pct;
        const loadedMB = (received / (1024 * 1024)).toFixed(1);
        onProgress({
          percent: pct,
          loadedMB,
          totalMB,
          stage: `正在下载 Q 版动捕模型与 12 套格斗动作 (${loadedMB} / ${totalMB} MB)…`,
        });
      }
    }
  }

  const finalMB = (received / (1024 * 1024)).toFixed(1);
  onProgress({
    percent: 86,
    loadedMB: finalMB,
    totalMB: finalMB,
    stage: `下载完成 (${finalMB} MB)，正在装配 18 骨骼蒙皮…`,
  });
  return buf.subarray(0, received);
}

export async function bootHajimiBrawl(ui) {
  const canvas = ui.canvas;
  const params = new URLSearchParams(window.location.search);
  const forceBackend = (params.get('backend') || '').toLowerCase();

  ui.onLoadProgress?.({
    percent: 4,
    loadedMB: '0.0',
    totalMB: '1.6',
    stage: '正在初始化 3D 硬件渲染管线 (WebGPU / WebGL2)…',
  });

  let isSwAdapter = false;
  let hasWebGpuAdapter = false;
  if (forceBackend !== 'webgl2' && forceBackend !== 'software' && navigator.gpu) {
    try {
      const ad =
        (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null)) ||
        (await navigator.gpu.requestAdapter().catch(() => null));
      if (ad) {
        hasWebGpuAdapter = true;
        const info = ad.info || {};
        const desc = `${info.vendor || ''} ${info.architecture || ''} ${info.device || ''} ${info.description || ''}`.toLowerCase();
        isSwAdapter = Boolean(ad.isFallbackAdapter) || /swiftshader|llvmpipe|lavapipe|software/i.test(desc);
      }
    } catch {}
  }

  let viewSize = computeViewportSize(isSwAdapter);
  canvas.width = viewSize.width;
  canvas.height = viewSize.height;

  // Tier 1: Try hardware WebGPU PBR (or SwiftShader WebGPU in headless CI when not forcing WebGL2)
  // Tier 2: Seamless Hardware WebGL2 3D GPU Skinned + PCF-Shadowed PBR (100% of mobile WKWebViews & browsers!)
  // Tier 3: CPU Canvas2D Software Rasterizer (only when neither WebGPU nor WebGL2 exists)
  let engine = null;
  let gl2Renderer = null;
  let glCanvas = null;
  let wgpuCanvas = null;
  let renderMode = 'software'; // 'webgpu-swapchain' | 'webgpu-readback' | 'webgl2' | 'software'

  const activateWebGl2Tier = () => {
    if (forceBackend === 'software' || !canvas.parentNode) return false;
    try {
      const gc = document.createElement('canvas');
      gc.width = viewSize.width;
      gc.height = viewSize.height;
      gc.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:1;';
      canvas.parentNode.insertBefore(gc, canvas);
      const r = createWebGl2SceneRenderer(gc);
      if (!r) {
        gc.remove();
        return false;
      }
      glCanvas = gc;
      gl2Renderer = r;
      canvas.style.opacity = '0';
      renderMode = 'webgl2';
      return true;
    } catch (err) {
      reportDiagError('WebGL2 fallback init', err);
      return false;
    }
  };

  if (forceBackend !== 'webgl2' && forceBackend !== 'software' && hasWebGpuAdapter) {
    try {
      engine = await createEngine({
        width: viewSize.width,
        height: viewSize.height,
        msaaSamples: 1,
        allowSoftwareFallback: false,
      });
      if (!engine.isSoftwareFallback) {
        if (!isSwAdapter && canvas.parentNode) {
          const wc = document.createElement('canvas');
          wc.width = viewSize.width;
          wc.height = viewSize.height;
          wc.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:1;';
          canvas.parentNode.insertBefore(wc, canvas);
          wgpuCanvas = wc;
          canvas.style.opacity = '0';
          renderMode = 'webgpu-swapchain';
        } else {
          renderMode = 'webgpu-readback';
        }
      }
    } catch (err) {
      reportDiagError('WebGPU engine init', err);
      engine = null;
    }
  }

  if (!engine) {
    const okGl2 = activateWebGl2Tier();
    engine = await createEngine({
      width: viewSize.width,
      height: viewSize.height,
      msaaSamples: 1,
      initRenderer: false,
      allowSoftwareFallback: true,
    });
    engine.enableSoftwareFallback(okGl2 ? 'Using WebGL2 Hardware 3D tier' : 'WebGPU & WebGL2 unavailable');
    if (!okGl2) {
      renderMode = 'software';
    }
  }

  const scene = engine.activeScene;
  scene.showGrid = false;
  scene.grid = false;
  scene.floor = { ...(scene.floor || {}), enabled: false };
  scene.background = 0x87b8e8;
  scene.horizonColor = 0xdbeafe;
  scene.exposure = 1.08;
  scene.sky = {
    mode: 'physical',
    sunDirection: [0.48, 0.72, 0.49],
    rayleigh: 1.15,
    turbidity: 2.4,
    mieCoefficient: 0.004,
    mieDirectionalG: 0.80,
    clouds: {
      enabled: !viewSize.isMobile,
      coverage: 0.36,
      speed: 0.015,
      altitude: 1.0,
    },
  };
  scene.bloom = {
    enabled: !viewSize.isMobile,
    threshold: 1.05,
    intensity: 0.32,
  };
  scene.postProcessing = {
    toneMapping: 'agx',
    fxaa: true,
    vignette: { intensity: 0.16, smoothness: 0.7 },
  };

  // Camera + responsive portrait/landscape OrbitControls3D
  const camEnt = scene.createRootEntity('ArenaCamera');
  camEnt.transform.setPosition(0, 2.65, 7.25);
  const camera = camEnt.addComponent(Camera);
  camera.fovY = (44 * Math.PI) / 180;
  camera.near = 0.1;
  camera.far = 120;
  let baseOrbitTarget = [0, 1.08, -0.55];
  camera.lookAtTarget = [...baseOrbitTarget];

  const orbit = new OrbitControls3D({
    camera: camEnt,
    target: baseOrbitTarget,
    azimuthRad: 0,
    polarRad: 1.24,
    distance: 7.35,
    minDistance: 2.8,
    maxDistance: 21.0,
    minPolarAngle: 0.35,
    maxPolarAngle: Math.PI * 0.485,
  });

  let userZoomHoldTimer = 0;
  const trackedCenter = [...baseOrbitTarget];

  function applyResponsiveFraming(sz, immediate = false) {
    if (sz.isPortrait) {
      camera.fovY = (52 * Math.PI) / 180;
      baseOrbitTarget = [0, 0.88, -0.35];
      const portraitDist = Math.min(13.2, Math.max(9.0, 5.35 / Math.max(0.40, sz.aspect)));
      orbit.polarRad = 1.20;
      orbit.focusOn(baseOrbitTarget, portraitDist, immediate);
    } else {
      camera.fovY = (44 * Math.PI) / 180;
      baseOrbitTarget = [0, 1.08, -0.55];
      orbit.focusOn(baseOrbitTarget, 7.35, immediate);
    }
  }
  applyResponsiveFraming(viewSize, true);

  // Bind 1-finger touch/mouse drag orbit + 2-finger pinch zoom + wheel zoom onto `#arena-canvas` (`touch-action: none`)
  const activePointers = new Map();
  let lastPinchDist = 0;

  canvas.addEventListener('pointerdown', (e) => {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    if (activePointers.size === 1) {
      orbit.onPointerDown({ x: e.clientX, y: e.clientY, button: e.button ?? 0 });
    } else if (activePointers.size === 2) {
      orbit.onPointerUp();
      const pts = Array.from(activePointers.values());
      lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 1) {
      orbit.onPointerMove({ x: e.clientX, y: e.clientY, viewportHeight: window.innerHeight || 720 });
    } else if (activePointers.size >= 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (lastPinchDist > 8 && dist > 8) {
        orbit.dolly(lastPinchDist / dist);
        userZoomHoldTimer = 3.5;
      }
      lastPinchDist = dist;
    }
  });

  const endPointer = (e) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) lastPinchDist = 0;
    if (activePointers.size === 1) {
      const rem = Array.from(activePointers.values())[0];
      orbit.onPointerDown({ x: rem.x, y: rem.y, button: 0 });
    } else if (activePointers.size === 0) {
      orbit.onPointerUp();
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      orbit.onWheel(e.deltaY);
      userZoomHoldTimer = 3.5;
    },
    { passive: false },
  );

  let wasPortrait = viewSize.isPortrait;
  window.addEventListener('resize', () => {
    viewSize = computeViewportSize(isSwAdapter);
    canvas.width = viewSize.width;
    canvas.height = viewSize.height;
    if (glCanvas) {
      glCanvas.width = viewSize.width;
      glCanvas.height = viewSize.height;
    }
    if (wgpuCanvas) {
      wgpuCanvas.width = viewSize.width;
      wgpuCanvas.height = viewSize.height;
    }
    if (viewSize.isPortrait !== wasPortrait) {
      wasPortrait = viewSize.isPortrait;
      applyResponsiveFraming(viewSize, false);
    }
  });

  // Sun & warm dojo lanterns
  const sunEnt = scene.createRootEntity('SunLight');
  sunEnt.transform.setPosition(7, 11, 7).lookAt([0, 0, 0]);
  const sun = sunEnt.addComponent(DirectLight);
  sun.color = [1.0, 0.97, 0.91];
  sun.intensity = 3.1;
  sun.castShadows = true;
  sun.cascades = 1;
  sun.shadowMapSize = 1024;

  const fillEnt = scene.createRootEntity('SkyFill');
  fillEnt.transform.setPosition(-6, 5, -5).lookAt([0, 0.8, 0]);
  const fill = fillEnt.addComponent(DirectLight);
  fill.color = [0.68, 0.82, 1.0];
  fill.intensity = 0.85;
  fill.castShadows = false;

  // Meadow ground + Elevated Circular Wooden/Stone Dojo Ring
  const meadowEnt = scene.createRootEntity('MeadowGround');
  meadowEnt.transform.setPosition(0, -0.08, 0);
  const meadowMr = meadowEnt.addComponent(MeshRenderer);
  meadowMr.geometry = createCylinderGeometry(36, 36, 0.10, 48);
  meadowMr.material = new PhysicalMaterial3D({ color: [0.34, 0.56, 0.30], roughness: 0.92, metalness: 0.0 });
  meadowMr.castShadows = false;
  meadowMr.receiveShadows = true;

  const stoneBaseEnt = scene.createRootEntity('DojoStonePlinth');
  stoneBaseEnt.transform.setPosition(0, -0.07, 0);
  const stoneMr = stoneBaseEnt.addComponent(MeshRenderer);
  stoneMr.geometry = createCylinderGeometry(4.75, 5.05, 0.14, 48);
  stoneMr.material = new PhysicalMaterial3D({ color: [0.46, 0.48, 0.52], roughness: 0.82, metalness: 0.04 });
  stoneMr.receiveShadows = true;

  const tatamiEnt = scene.createRootEntity('DojoTatamiFloor');
  tatamiEnt.transform.setPosition(0, 0.005, 0);
  const tatamiMr = tatamiEnt.addComponent(MeshRenderer);
  tatamiMr.geometry = createCylinderGeometry(4.25, 4.30, 0.03, 48);
  tatamiMr.material = new PhysicalMaterial3D({ color: [0.82, 0.75, 0.56], roughness: 0.76, metalness: 0.02 });
  tatamiMr.receiveShadows = true;

  const borderRingEnt = scene.createRootEntity('DojoRingTrim');
  borderRingEnt.transform.setPosition(0, 0.026, 0);
  const ringMr = borderRingEnt.addComponent(MeshRenderer);
  ringMr.geometry = createTorusGeometry(3.85, 0.048, 10, 64);
  ringMr.material = new PhysicalMaterial3D({ color: [0.78, 0.18, 0.20], roughness: 0.55, metalness: 0.08 });

  // Torii Archway & Stone Lanterns framing the Dojo
  const crimsonWoodMat = new PhysicalMaterial3D({ color: [0.82, 0.18, 0.16], roughness: 0.52, metalness: 0.04 });
  const stoneLanternMat = new PhysicalMaterial3D({ color: [0.64, 0.65, 0.68], roughness: 0.84, metalness: 0.02 });
  const warmGlowMat = new PhysicalMaterial3D({ color: [1.0, 0.85, 0.55], emissive: [1.0, 0.72, 0.32], emissiveIntensity: 2.2, roughness: 0.35 });

  const toriiEnt = scene.createRootEntity('DojoTorii');
  toriiEnt.transform.setPosition(0, 0, -4.45);
  toriiEnt.addComponent(ProceduralPagodaRenderer3D).configure({
    preset: 'torii-archway',
    height: 3.6,
    radius: 2.1,
    primaryMaterial: crimsonWoodMat,
    secondaryMaterial: stoneLanternMat,
    buildBvh: true,
  });

  for (const lx of [-3.35, 3.35]) {
    const lantEnt = scene.createRootEntity(`StoneLantern_${lx}`);
    lantEnt.transform.setPosition(lx, 0, -3.75);
    lantEnt.addComponent(ProceduralPagodaRenderer3D).configure({
      preset: 'stone-lantern',
      height: 1.85,
      radius: 0.52,
      primaryMaterial: stoneLanternMat,
      secondaryMaterial: warmGlowMat,
      buildBvh: true,
    });
    const glow = lantEnt.createChild('LanternGlow');
    glow.transform.setPosition(0, 1.35, 0);
    const pl = glow.addComponent(PointLight);
    pl.color = [1.0, 0.76, 0.42];
    pl.intensity = 3.2;
    pl.range = 5.5;
  }

  // Stage 3D Physics World: Arena Floor + Static Tree Trunk Colliders + Dynamic RigidBody3D Bouncing Dojo Apples!
  const physicsWorld = new PhysicsWorld3D({ gravity: [0, -9.81, 0], substeps: 2, solverIterations: 6 });
  physicsWorld.addCollider({
    shape: { kind: 'box', halfExtents: [40, 0.5, 40] },
    position: [0, -0.5, 0],
    friction: 0.52,
    restitution: 0.45,
  });

  // Interactive Wall-Splat / Kickable 3D Trees around the Dojo Perimeter
  const barkMat = new PhysicalMaterial3D({ color: [0.38, 0.26, 0.18], roughness: 0.88, metalness: 0.02 });
  const treeSpecs = [
    { name: '西侧樱花树', species: 'sakura', x: -3.25, z: 0.55, scale: 0.92, leafColor: [0.98, 0.65, 0.78] },
    { name: '东侧青橡树', species: 'oak', x: 3.25, z: 0.55, scale: 0.95, leafColor: [0.34, 0.74, 0.32] },
    { name: '西北早樱', species: 'sakura', x: -2.55, z: -2.75, scale: 0.88, leafColor: [0.99, 0.70, 0.82] },
    { name: '东北金桦树', species: 'birch', x: 2.55, z: -2.75, scale: 0.92, leafColor: [0.95, 0.76, 0.24] },
    { name: '后山苍松', species: 'pine', x: -4.45, z: -1.65, scale: 1.05, leafColor: [0.22, 0.55, 0.34] },
  ];

  const trees = treeSpecs.map((ts, idx) => {
    const pivot = scene.createRootEntity(`TreePivot_${idx}`);
    pivot.transform.setPosition(ts.x, 0, ts.z);
    const body = pivot.createChild('TreeBody');
    body.transform.setRotationEuler(0, idx * 1.25, 0);
    const tr = body.addComponent(ProceduralTreeRenderer3D).configure({
      preset: ts.species,
      height: 3.35 * ts.scale,
      radius: 1.45 * ts.scale,
      seed: 101 + idx * 37,
      barkMaterial: barkMat,
      canopyMaterial: new PhysicalMaterial3D({
        color: ts.leafColor,
        roughness: 0.62,
        metalness: 0.02,
      }),
    });
    const trunkCollider = physicsWorld.addCollider({
      shape: { kind: 'capsule', radius: 0.34, halfHeight: 1.35 },
      position: [ts.x, 1.35, ts.z],
      restitution: 0.5,
      friction: 0.4,
    });

    return {
      ...ts,
      pivot,
      body,
      renderer: tr,
      trunkCollider,
      tiltX: 0,
      tiltZ: 0,
      velX: 0,
      velZ: 0,
      hitCooldown: 0,
      hitCount: 0,
    };
  });

  // Particle Systems: Combat Hit-Sparks, Sliding Foot Dust, Falling Petals/Leaves, and Wood Chips (mobile-friendly fill-rate budgets!)
  const sparkEnt = scene.createRootEntity('CombatHitSparks');
  const sparkPs = sparkEnt.addComponent(ParticleSystem3D);
  sparkPs.maxParticles = 200;
  sparkPs.emissionRate = 0;
  sparkPs.simulationSpace = 'world';
  sparkPs.startLifetime = [0.16, 0.36];
  sparkPs.startSpeed = [4.2, 10.2];
  sparkPs.startSize = [0.06, 0.14];
  sparkPs.endSize = [0.015, 0.03];
  sparkPs.gravity = [0, -8.5, 0];
  sparkPs.startColor = [1.0, 0.92, 0.36, 1.0];
  sparkPs.endColor = [1.0, 0.22, 0.08, 0.0];
  sparkPs.coneAngleRad = Math.PI;
  sparkPs.play();

  const dustEnt = scene.createRootEntity('FootSlideDust');
  const dustPs = dustEnt.addComponent(ParticleSystem3D);
  dustPs.maxParticles = 100;
  dustPs.emissionRate = 0;
  dustPs.simulationSpace = 'world';
  dustPs.startLifetime = [0.22, 0.44];
  dustPs.startSpeed = [1.1, 2.8];
  dustPs.startSize = [0.06, 0.13];
  dustPs.endSize = [0.12, 0.22];
  dustPs.gravity = [0, 0.65, 0];
  dustPs.startColor = [0.92, 0.86, 0.72, 0.68];
  dustPs.endColor = [0.85, 0.80, 0.68, 0.0];
  dustPs.coneAngleRad = Math.PI * 0.75;
  dustPs.play();

  // 3D Expanding Impact Shockwave Rings!
  const shockwaves = [];
  const ringShockGeom = createTorusGeometry(0.32, 0.026, 8, 28);
  function spawnShockwaveRing(pos, dirX, dirZ, isHeavy, rgb = [1.0, 0.78, 0.22]) {
    const ent = scene.createRootEntity('ImpactShockwave');
    ent.transform.setPosition(pos[0], pos[1], pos[2]);
    const yaw = Math.atan2(dirX, dirZ);
    ent.transform.setRotationEuler(Math.PI * 0.5, yaw, 0);
    ent.transform.setScale(0.42, 0.42, 0.42);
    const mat = new PhysicalMaterial3D({
      color: rgb,
      emissive: rgb,
      emissiveIntensity: isHeavy ? 3.4 : 2.2,
      opacity: 0.94,
      alphaMode: 'BLEND',
      unlit: true,
      cullMode: 'none',
    });
    const mr = ent.addComponent(MeshRenderer);
    mr.geometry = ringShockGeom;
    mr.material = mat;
    mr.castShadows = false;
    mr.receiveShadows = false;
    shockwaves.push({
      ent,
      mat,
      age: 0,
      maxAge: isHeavy ? 0.26 : 0.19,
      endScale: isHeavy ? 3.25 : 2.05,
    });
  }

  const petalEnt = scene.createRootEntity('TreePetalShower');
  const petalPs = petalEnt.addComponent(ParticleSystem3D);
  petalPs.maxParticles = 450;
  petalPs.emissionRate = 0;
  petalPs.simulationSpace = 'world';
  petalPs.startLifetime = [1.1, 2.4];
  petalPs.startSpeed = [0.8, 3.2];
  petalPs.startSize = [0.07, 0.13];
  petalPs.endSize = [0.04, 0.08];
  petalPs.gravity = [0.35, -1.85, 0.15];
  petalPs.startColor = [1.0, 0.68, 0.80, 1.0];
  petalPs.endColor = [0.96, 0.84, 0.42, 0.0];
  petalPs.coneAngleRad = Math.PI;
  petalPs.play();

  const woodEnt = scene.createRootEntity('TreeWoodChips');
  const woodPs = woodEnt.addComponent(ParticleSystem3D);
  woodPs.maxParticles = 220;
  woodPs.emissionRate = 0;
  woodPs.simulationSpace = 'world';
  woodPs.startLifetime = [0.35, 0.75];
  woodPs.startSpeed = [1.8, 4.8];
  woodPs.startSize = [0.045, 0.09];
  woodPs.endSize = [0.02, 0.04];
  woodPs.gravity = [0, -9.8, 0];
  woodPs.startColor = [0.76, 0.54, 0.28, 1.0];
  woodPs.endColor = [0.48, 0.32, 0.16, 0.0];
  woodPs.coneAngleRad = Math.PI * 0.85;
  woodPs.play();

  // Bouncing Dojo Apples knocked out of trees
  const droppedFruits = [];
  const fruitGeom = createSphereGeometry(0.11, 14, 10);
  const fruitMat = new PhysicalMaterial3D({
    color: [0.96, 0.24, 0.22],
    emissive: [0.35, 0.06, 0.02],
    emissiveIntensity: 0.4,
    roughness: 0.32,
    metalness: 0.05,
  });

  function spawnTreeFruit(tx, tz) {
    if (droppedFruits.length >= 14) {
      const oldest = droppedFruits.shift();
      physicsWorld.removeRigidBody(oldest.rb);
      oldest.ent.destroy();
    }
    const ent = scene.createRootEntity('DojoApple');
    const angle = Math.random() * Math.PI * 2;
    const sx = tx + Math.cos(angle) * 0.48;
    const sz = tz + Math.sin(angle) * 0.48;
    ent.transform.setPosition(sx, 2.05, sz);
    const mr = ent.addComponent(MeshRenderer);
    mr.geometry = fruitGeom;
    mr.material = fruitMat;
    mr.castShadows = true;
    const rb = physicsWorld.addRigidBody({
      shape: { kind: 'sphere', radius: 0.11 },
      mass: 0.35,
      position: [sx, 2.05, sz],
      velocity: [
        Math.cos(angle) * (1.1 + Math.random() * 1.4),
        1.4 + Math.random() * 1.2,
        Math.sin(angle) * (1.1 + Math.random() * 1.4),
      ],
      restitution: 0.54,
      friction: 0.36,
      linearDamping: 0.18,
      entity: ent,
    });
    droppedFruits.push({ ent, rb, age: 0 });
  }

  // Stream quantized 1.6MB cozy28_combat_stage.glb with live MB/% progress bar!
  ui.setStatus('正在下载 16-bit 量化 Q 版动捕模型 (1.6 MB)…');
  const glbBytes = await fetchGlbWithProgress('./assets/cozy28_combat_stage.glb', (prog) => {
    ui.onLoadProgress?.(prog);
  });

  const shieldDiscGeom = createCylinderGeometry(0.42, 0.42, 0.025, 24);
  const shieldRimGeom = createTorusGeometry(0.42, 0.024, 8, 28);

  async function spawnFighter(id, displayName, x, z, yaw, initialOutfit) {
    const anchor = scene.createRootEntity(`FighterAnchor_${id}`);
    anchor.transform.setPosition(x, 0, z);
    anchor.transform.setRotationEuler(0, yaw, 0);

    const loaded = await loadGltfIntoScene(scene, glbBytes, { autoPlay: true });
    normalizeCharacterEntity3D(loaded.root, { targetHeight: 1.42 });
    const baseOffset = [...loaded.root.transform.position];
    anchor.addChild(loaded.root);
    loaded.root.transform.setPosition(baseOffset[0], baseOffset[1], baseOffset[2]);

    const hitReaction = loaded.root.addComponent(HitReaction3D);
    hitReaction.configure({ stiffness: 105, damping: 14, maxAngleRad: 0.55 });
    hitReaction.autoDiscoverBones();

    const lookAtIk = loaded.root.addComponent(LookAtIk3D);
    lookAtIk.autoDiscoverHumanoidChain();
    lookAtIk.configure({
      weight: 0.48,
      trackSpeed: 10,
      targetOffsetWorld: [0, 0.95, 0],
    });

    const wardrobe = prepareFighterWardrobe(loaded);
    applyOutfitToFighter(wardrobe, initialOutfit);

    // 3D Energy Guard / Parry Shield attached in front of forearms!
    const shieldRoot = anchor.createChild(`GuardShield_${id}`);
    shieldRoot.transform.setPosition(0, 0.86, 0.44);
    shieldRoot.transform.setScale(0, 0, 0);
    const shieldDiscMat = new PhysicalMaterial3D({
      color: [0.22, 0.78, 1.0],
      emissive: [0.16, 0.68, 1.0],
      emissiveIntensity: 1.9,
      opacity: 0.40,
      alphaMode: 'BLEND',
      unlit: true,
      cullMode: 'none',
    });
    const shieldRimMat = new PhysicalMaterial3D({
      color: [0.55, 0.92, 1.0],
      emissive: [0.35, 0.88, 1.0],
      emissiveIntensity: 2.8,
      opacity: 0.90,
      alphaMode: 'BLEND',
      unlit: true,
      cullMode: 'none',
    });
    const sDisc = shieldRoot.createChild('ShieldDisc');
    sDisc.transform.setRotationEuler(Math.PI * 0.5, 0, 0);
    const sDiscMr = sDisc.addComponent(MeshRenderer);
    sDiscMr.geometry = shieldDiscGeom;
    sDiscMr.material = shieldDiscMat;
    sDiscMr.castShadows = false;
    const sRim = shieldRoot.createChild('ShieldRim');
    sRim.transform.setRotationEuler(Math.PI * 0.5, 0, 0);
    const sRimMr = sRim.addComponent(MeshRenderer);
    sRimMr.geometry = shieldRimGeom;
    sRimMr.material = shieldRimMat;
    sRimMr.castShadows = false;

    if (loaded.animator) {
      loaded.animator.play('KOF_08_JabCrossCombo', true);
    }

    return {
      id,
      displayName,
      anchor,
      loaded,
      animator: loaded.animator,
      hitReaction,
      lookAtIk,
      wardrobe,
      shieldRoot,
      shieldDiscMat,
      shieldRimMat,
      currentOutfit: initialOutfit,
      x,
      z,
      vx: 0,
      vz: 0,
      yaw,
      hp: 100,
      maxHp: 100,
      guardStamina: 100,
      guardTimer: 0,
      parryWindowTimer: 0,
      guardCooldown: 0,
      staggerTimer: 0,
      combo: 0,
      comboTimer: 0,
      activeMove: null,
      moveTimer: 0,
      nextHitIndex: 0,
      flashTimer: 0,
      squashTimer: 0,
      recoilPitch: 0,
      recoilVel: 0,
      recoilDirX: 0,
      recoilDirZ: 0,
      knockbackTimer: 0,
      drawFlourishTimer: 0,
      evadeCooldown: 0,
      swordCooldown: id === 'A' ? 0.35 : 1.25,
      punishCooldown: 0,
      cqcWindowTimer: 0,
      clashCooldown: 0,
      orbitDir: id === 'A' ? 1 : -1,
      orbitFlipTimer: 1.5,
      aiDecisionTimer: 0.35,
      treeTarget: null,
    };
  }

  ui.onLoadProgress?.({
    percent: 91,
    loadedMB: '1.6',
    totalMB: '1.6',
    stage: '正在织造双人服装纹理与装配 18 骨骼蒙皮…',
  });
  const fighterA = await spawnFighter('A', '哈基米 A', -1.05, 0.25, Math.PI * 0.5, OUTFIT_PRESETS[2]);
  ui.onLoadProgress?.({
    percent: 96,
    loadedMB: '1.6',
    totalMB: '1.6',
    stage: '正在首帧预热道场光影…',
  });
  const fighterB = await spawnFighter('B', '哈基米 B', 1.05, 0.25, -Math.PI * 0.5, OUTFIT_PRESETS[4]);
  fighterA.lookAtIk.targetEntity = fighterB.anchor;
  fighterB.lookAtIk.targetEntity = fighterA.anchor;

  const sfx = createDojoSfx();
  window.addEventListener('pointerdown', () => sfx.unlock(), { passive: true });

  function makeSpatialAudio(sourcePos) {
    const camPos = camEnt.transform.getWorldPosition();
    return {
      sourcePos,
      listenerPos: camPos,
      listenerFwd: [
        trackedCenter[0] - camPos[0],
        trackedCenter[1] - camPos[1],
        trackedCenter[2] - camPos[2],
      ],
    };
  }

  let autoSpar = true;
  let brawlSpeed = 1.0;
  let autoOrbit = false;
  let hudDirty = true;
  let hudRefreshTimer = 0;
  let hitStopTimer = 0;
  let hitStopVictim = null;
  let hitStopPhase = 0;
  let koSlowMoTimer = 0;
  let shakeTrauma = 0;
  let punchZoomOffset = 0;
  let treeHitsTotal = 0;
  let koCountA = 0;
  let koCountB = 0;

  function setFighterFlash(f, intensity) {
    const em = intensity > 0.01 ? [0.98, 0.36, 0.18] : [0, 0, 0];
    for (const sr of f.loaded.skinnedRenderers) {
      if (sr.material) {
        sr.material.emissive = em;
        sr.material.emissiveIntensity = intensity;
      }
    }
  }

  function emitFloatingPopup(worldPt, text, kind = 'hit') {
    if (!ui.spawnHitPopup) return;
    try {
      const cw = window.innerWidth || viewSize.cssW || 390;
      const ch = window.innerHeight || viewSize.cssH || 844;
      const proj = scene.projectWorldToScreen3D(worldPt, cw, ch);
      if (proj && proj.inFront !== false && Number.isFinite(proj.x) && Number.isFinite(proj.y)) {
        ui.spawnHitPopup({ x: proj.x, y: proj.y, text, kind });
      }
    } catch {}
  }

  function triggerGuard(fighter, duration = 0.68) {
    if (fighter.staggerTimer > 0 || fighter.guardStamina < 10) return false;
    fighter.activeMove = null;
    fighter.moveTimer = 0;
    if (fighter.wardrobe.kickTrail) {
      fighter.wardrobe.kickTrail.emitting = false;
      fighter.wardrobe.kickTrail.clear();
    }
    if (fighter.animator) {
      fighter.animator.crossFadeTo('KOF_08_JabCrossCombo', 0.08, true);
    }
    fighter.guardTimer = duration;
    fighter.parryWindowTimer = 0.20;
    fighter.guardCooldown = 1.15;
    sfx.playWhoosh(1.38, makeSpatialAudio([fighter.x, 1.0, fighter.z]));
    ui.onMoveBanner(`🛡️ ${fighter.displayName} 架起格挡护盾（前 0.20s 精准弹反窗！）`);
    return true;
  }

  function performMove(fighter, moveKey) {
    if (fighter.staggerTimer > 0) return;
    fighter.guardTimer = 0;
    fighter.parryWindowTimer = 0;
    const spec = MOVES[moveKey] || MOVES.punch;
    fighter.activeMove = { key: moveKey, ...spec };
    fighter.moveTimer = spec.duration;
    fighter.nextHitIndex = 0;
    if (fighter.animator) {
      fighter.animator.crossFadeTo(spec.clip, 0.12, false);
    }
    if (fighter.wardrobe.kickTrail) {
      fighter.wardrobe.kickTrail.clear();
      fighter.wardrobe.kickTrail.emitting = Boolean(spec.isSpinKick);
    }
    if (moveKey === 'sword') {
      fighter.swordCooldown = 2.65 + Math.random() * 0.95;
    } else if (spec.isGapCloser) {
      fighter.cqcWindowTimer = 2.15;
    }
    // Controlled Kendo step-in (`1.18`) for sword slashes so swordsmen hold mid-range spacing instead of ramming chest-to-chest;
    // crisp dash burst (`3.25`) on `roll` so fighters decisively slip under blade tips into close-quarters punch range!
    const lunge = spec.isGapCloser ? 3.25 : spec.isBlade ? 1.18 : spec.heavy ? 2.15 : 1.72;
    fighter.vx += Math.sin(fighter.yaw) * lunge;
    fighter.vz += Math.cos(fighter.yaw) * lunge;
    sfx.playWhoosh(spec.heavy ? 0.82 : 1.12, makeSpatialAudio([fighter.x, 1.0, fighter.z]));
    ui.onMoveBanner(`⚔️ ${fighter.displayName}：${spec.label}`);
  }

  function strikeTree(tree, attacker, impactStrength = 1.0, isWallSplat = false) {
    if (tree.hitCooldown > 0) return;
    tree.hitCooldown = 0.42;
    tree.hitCount++;
    treeHitsTotal++;

    const dx = tree.x - attacker.x;
    const dz = tree.z - attacker.z;
    const len = Math.hypot(dx, dz) || 1;
    tree.velZ -= (dx / len) * 5.8 * impactStrength;
    tree.velX += (dz / len) * 5.8 * impactStrength;

    const hitPos = [tree.x - (dx / len) * 0.34, 1.05, tree.z - (dz / len) * 0.34];
    petalPs.startColor = [...tree.leafColor, 1.0];
    petalPs.burst(68, [tree.x, 2.15, tree.z]);
    woodPs.burst(32, hitPos);
    sparkPs.burst(38, hitPos);
    spawnShockwaveRing(hitPos, dx / len, dz / len, true, isWallSplat ? [1.0, 0.52, 0.24] : [0.42, 0.96, 0.56]);
    spawnTreeFruit(tree.x, tree.z);
    spawnTreeFruit(tree.x, tree.z);

    sfx.playTreeHit(makeSpatialAudio([tree.x, 1.1, tree.z]));
    hitStopTimer = isWallSplat ? 0.095 : 0.065;
    hitStopVictim = isWallSplat ? attacker : null;
    punchZoomOffset = -0.48;
    shakeTrauma = Math.min(1.0, shakeTrauma + (isWallSplat ? 0.72 : 0.55));
    emitFloatingPopup(
      [tree.x, 1.72, tree.z],
      isWallSplat ? '💥 撞树崩飞! -8' : '🌲 轰树落果!',
      isWallSplat ? 'crit' : 'tree',
    );
    const tr = Math.hypot(tree.x, tree.z) || 1;
    attacker.vx = -(tree.x / tr) * 2.45;
    attacker.vz = -(tree.z / tr) * 2.45;
    ui.onMoveBanner(
      isWallSplat
        ? `💥 ${attacker.displayName} 被重击轰撞上 ${tree.name}！二段崩飞落果 ×${treeHitsTotal}`
        : `🌲 ${attacker.displayName} 重踢 ${tree.name}！落叶飞果 ×${treeHitsTotal}`,
    );
  }

  function getStrikeWorldPoint(fighter) {
    const joints = fighter.wardrobe.joints;
    const move = fighter.activeMove;
    const joint =
      move?.limb === 'foot'
        ? (joints.Foot_R || joints.Foot_L)
        : (joints.Hand_R || joints.Hand_L);
    if (joint && typeof joint.transform.getWorldPosition === 'function') {
      return joint.transform.getWorldPosition();
    }
    return [
      fighter.x + Math.sin(fighter.yaw) * 0.72,
      0.88,
      fighter.z + Math.cos(fighter.yaw) * 0.72,
    ];
  }

  const keys = new Set();
    window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    keys.add(k);
    if (k === 'e') { commandTreeRaid(fighterA); }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

  function commandTreeRaid(fighter) {
    let best = trees[0];
    let bestD = Infinity;
    for (const t of trees) {
      const d = Math.hypot(t.x - fighter.x, t.z - fighter.z);
      if (d < bestD) { bestD = d; best = t; }
    }
    fighter.treeTarget = best;
    const dx = best.x - fighter.x;
    const dz = best.z - fighter.z;
    fighter.yaw = Math.atan2(dx, dz);
    if (bestD < 1.55) {
      performMove(fighter, 'kick');
      strikeTree(best, fighter, 1.25);
      fighter.treeTarget = null;
    } else {
      fighter.vx = (dx / bestD) * 4.2;
      fighter.vz = (dz / bestD) * 4.2;
      performMove(fighter, 'tornado');
    }
  }

  function stepFighterPhysicsAndAi(f, opp, dt, isManualPlayer) {
    if (f.comboTimer > 0) {
      f.comboTimer -= dt;
      if (f.comboTimer <= 0) f.combo = 0;
    }
    if (f.knockbackTimer > 0) f.knockbackTimer = Math.max(0, f.knockbackTimer - dt);
    if (f.drawFlourishTimer > 0) f.drawFlourishTimer = Math.max(0, f.drawFlourishTimer - dt);
    if (f.evadeCooldown > 0) f.evadeCooldown = Math.max(0, f.evadeCooldown - dt);
    if (f.swordCooldown > 0) f.swordCooldown = Math.max(0, f.swordCooldown - dt);
    if (f.punishCooldown > 0) f.punishCooldown = Math.max(0, f.punishCooldown - dt);
    if (f.cqcWindowTimer > 0) f.cqcWindowTimer = Math.max(0, f.cqcWindowTimer - dt);
    if (f.clashCooldown > 0) f.clashCooldown = Math.max(0, f.clashCooldown - dt);
    if (f.guardCooldown > 0) f.guardCooldown = Math.max(0, f.guardCooldown - dt);
    if (f.staggerTimer > 0) f.staggerTimer = Math.max(0, f.staggerTimer - dt);
    if (f.parryWindowTimer > 0) f.parryWindowTimer = Math.max(0, f.parryWindowTimer - dt);
    if (f.guardTimer > 0) {
      f.guardTimer = Math.max(0, f.guardTimer - dt);
      const isParryWin = f.parryWindowTimer > 0;
      const pulse = isParryWin ? 1.06 : 0.96;
      f.shieldRoot.transform.setScale(pulse, pulse, pulse);
      if (f.shieldWasParry !== isParryWin) {
        f.shieldWasParry = isParryWin;
        f.shieldDiscMat.color = isParryWin ? [1.0, 0.88, 0.30] : [0.22, 0.78, 1.0];
        f.shieldDiscMat.emissive = isParryWin ? [1.0, 0.80, 0.20] : [0.16, 0.68, 1.0];
        f.shieldRimMat.color = isParryWin ? [1.0, 0.96, 0.55] : [0.55, 0.92, 1.0];
        f.shieldRimMat.emissive = isParryWin ? [1.0, 0.88, 0.32] : [0.35, 0.88, 1.0];
      }
    } else {
      if (f.shieldWasVisible) {
        f.shieldRoot.transform.setScale(0, 0, 0);
        f.shieldWasVisible = false;
      }
      f.guardStamina = Math.min(100, f.guardStamina + 18 * dt);
    }
    if (f.guardTimer > 0) f.shieldWasVisible = true;

    // Relax LookAtIk3D during spinning 360/720 flips so full-body spins stay unconstrained
    const isSpinning = Boolean(f.activeMove?.isSpinKick || f.activeMove?.isSuper);
    f.lookAtIk.weight = isSpinning ? 0.0 : 0.48;

    if (f.flashTimer > 0) {
      f.flashTimer = Math.max(0, f.flashTimer - dt);
      setFighterFlash(f, (f.flashTimer / 0.14) * 1.95);
    }
    if (f.squashTimer > 0) {
      f.squashTimer = Math.max(0, f.squashTimer - dt);
      const s = f.squashTimer / 0.18;
      const xz = 1 + 0.15 * s;
      const y = 1 - 0.13 * s;
      f.anchor.transform.setScale(xz, y, xz);
    } else {
      f.anchor.transform.setScale(1, 1, 1);
    }
    // Damped spring recoil tilt when struck
    f.recoilVel += (-135 * f.recoilPitch - 14 * f.recoilVel) * dt;
    f.recoilPitch += f.recoilVel * dt;

    if (f.moveTimer > 0) {
      f.moveTimer -= dt;
      const mv = f.activeMove;
      const elapsed = mv ? mv.duration - f.moveTimer : 0;
      const hitList = mv?.hits || [0.24];
      const dmgList = mv?.hitDmgs || [mv?.dmg || 12];

      if (mv && elapsed >= 0.16 && elapsed <= mv.duration - 0.22) {
        const sp = getStrikeWorldPoint(f);
        const distToOpp = Math.hypot(opp.x - f.x, opp.z - f.z);
        const limbToOpp = Math.hypot(opp.x - sp[0], opp.z - sp[2]);

        while (f.nextHitIndex < hitList.length && elapsed >= hitList[f.nextHitIndex]) {
          const hitIdx = f.nextHitIndex;
          // Stage `@holtjs/stage/hit` directional melee arc check: punches/kicks only connect inside forward strike cone!
          // Note: Stage XZ plane yaw `atan2(dx, dz)` maps to 2D `(X=z, Y=x)` angle `fighter.yaw`!
          const arcSpan = ((mv.arcDeg || 120) * Math.PI) / 180;
          const reach = mv.reach || 1.50;
          const inStrikeCone = arcSweepTouches(
            f.z,
            f.x,
            reach,
            f.yaw - arcSpan * 0.5,
            arcSpan,
            1,
            0.30 * 0.30,
            opp.z,
            opp.x,
            0.36,
          );
          // Blade strikes ONLY connect inside the directional forward slash sector (never from omni-directional body proximity!),
          // whereas close-quarters punches/kicks allow tight limb-contact inside the pocket.
          const hitConnects = mv.isBlade
            ? (inStrikeCone && distToOpp >= 0.72)
            : (inStrikeCone || limbToOpp < 0.88);
          if (hitConnects) {
            f.nextHitIndex++;
            const isFinalHit = hitIdx === hitList.length - 1;
            const hitDmg = dmgList[Math.min(hitIdx, dmgList.length - 1)] || 10;
            const isHeavyHit = Boolean((mv.heavy && isFinalHit) || hitDmg >= 14);
            const hasWeaponEquipped = Boolean(f.currentOutfit?.weapon && f.currentOutfit.weapon !== 'none');
            const isBladeStrike = Boolean(mv.isBlade || (mv.isSuper && hasWeaponEquipped && hitIdx >= 3));

            const dx = opp.x - f.x;
            const dz = opp.z - f.z;
            const len = Math.hypot(dx, dz) || 1;
            const hitPt = [
              f.x + (dx / len) * Math.min(0.72, distToOpp * 0.52),
              0.94,
              f.z + (dz / len) * Math.min(0.72, distToOpp * 0.52),
            ];

            // Check if defender (`opp`) is facing the attacker (`front-hemisphere`)
            const oppFwdX = Math.sin(opp.yaw);
            const oppFwdZ = Math.cos(opp.yaw);
            const facingAttacker = (oppFwdX * (-dx / len) + oppFwdZ * (-dz / len)) > -0.25;

            // 0) Simultaneous Blade-on-Blade Clash (`⚔️ 拼刀振飞!`):
            // Instead of mindlessly poking each other when both swing swords at once, blades deflect off each other with sparks & rebound to neutral spacing!
            const oppHasWeaponEq = Boolean(opp.currentOutfit?.weapon && opp.currentOutfit.weapon !== 'none');
            const oppElapsedNow = opp.activeMove ? opp.activeMove.duration - opp.moveTimer : -1;
            const oppAlsoSwingingBlade = Boolean(
              oppHasWeaponEq &&
              opp.activeMove?.isBlade &&
              oppElapsedNow >= 0.06 &&
              oppElapsedNow <= 1.08 &&
              facingAttacker,
            );
            if (mv.isBlade && oppAlsoSwingingBlade && f.clashCooldown <= 0 && opp.clashCooldown <= 0) {
              f.clashCooldown = 0.85;
              opp.clashCooldown = 0.85;
              f.activeMove = null;
              f.moveTimer = 0;
              opp.activeMove = null;
              opp.moveTimer = 0;
              f.staggerTimer = 0.26;
              opp.staggerTimer = 0.26;
              f.vx = -(dx / len) * 3.45;
              f.vz = -(dz / len) * 3.45;
              opp.vx = (dx / len) * 3.45;
              opp.vz = (dz / len) * 3.45;
              f.recoilDirX = -dx / len;
              f.recoilDirZ = -dz / len;
              f.recoilVel = 4.6;
              opp.recoilDirX = dx / len;
              opp.recoilDirZ = dz / len;
              opp.recoilVel = 4.6;
              f.aiDecisionTimer = 0.34 + Math.random() * 0.22;
              opp.aiDecisionTimer = 0.38 + Math.random() * 0.22;

              sparkPs.burst(34, hitPt);
              dustPs.burst(8, [f.x, 0.06, f.z]);
              dustPs.burst(8, [opp.x, 0.06, opp.z]);
              spawnShockwaveRing(hitPt, dx / len, dz / len, true, [1.0, 0.92, 0.32]);
              sfx.playParryBell(makeSpatialAudio(hitPt));
              hitStopTimer = 0.044;
              hitStopVictim = null;
              punchZoomOffset = -0.38;
              shakeTrauma = Math.min(1.0, shakeTrauma + 0.48);
              emitFloatingPopup([hitPt[0], 1.50, hitPt[2]], '⚔️ 拼刀振飞!', 'crit');
              ui.onMoveBanner('⚔️ 双刀交锋火花四溅！双方拼刀弹开重回剑道间合！');
              break;
            }

            if (opp.guardTimer > 0 && opp.staggerTimer <= 0 && facingAttacker) {
              // 1) Perfect Just-Guard Parry (`parryWindowTimer > 0`)!
              if (opp.parryWindowTimer > 0) {
                opp.parryWindowTimer = 0;
                opp.guardStamina = Math.min(100, opp.guardStamina + 30);
                f.combo = 0;
                f.activeMove = null;
                f.moveTimer = 0;
                f.staggerTimer = 0.62;
                if (f.wardrobe.kickTrail) { f.wardrobe.kickTrail.emitting = false; f.wardrobe.kickTrail.clear(); }
                f.vx -= (dx / len) * 3.1;
                f.vz -= (dz / len) * 3.1;
                f.recoilDirX = -dx / len;
                f.recoilDirZ = -dz / len;
                f.recoilVel = 6.2;
                f.flashTimer = 0.16;
                setFighterFlash(f, 2.1);

                sparkPs.burst(28, hitPt);
                spawnShockwaveRing(hitPt, -dx / len, -dz / len, true, [1.0, 0.90, 0.25]);
                sfx.playParryBell(makeSpatialAudio(hitPt));
                hitStopTimer = 0.048;
                hitStopVictim = f;
                hitStopPhase = 0;
                punchZoomOffset = -0.45;
                shakeTrauma = Math.min(1.0, shakeTrauma + 0.55);
                hudDirty = true;
                opp.aiDecisionTimer = 0.03; // Instant autonomous counter-punish!
                emitFloatingPopup([opp.x, 1.54, opp.z], '⚡ 精准弹反!', 'crit');
                ui.onMoveBanner(`⚡ ${opp.displayName} 自动看破弹反！震退 ${f.displayName} 顺势反击！`);
                break;
              }

              // 2) Standard Guard Block vs Guard Crush!
              const stamCost = isHeavyHit ? 38 : 18;
              opp.guardStamina = Math.max(0, opp.guardStamina - stamCost);
              if (opp.guardStamina <= 0) {
                // Guard Crush (`💔 破防!`)
                opp.guardTimer = 0;
                opp.guardStamina = 65;
                opp.staggerTimer = 0.72;
                const crushDmg = Math.max(4, Math.round(hitDmg * 0.65));
                opp.hp = Math.max(1, opp.hp - crushDmg);
                opp.vx += (dx / len) * mv.knock * 1.1;
                opp.vz += (dz / len) * mv.knock * 1.1;
                opp.recoilDirX = dx / len;
                opp.recoilDirZ = dz / len;
                opp.recoilVel = 6.0;
                opp.flashTimer = 0.16;
                setFighterFlash(opp, 2.0);
                sparkPs.burst(26, hitPt);
                spawnShockwaveRing(hitPt, dx / len, dz / len, true, [1.0, 0.28, 0.22]);
                sfx.playHit({ heavy: true, isBlade: isBladeStrike, spatial: makeSpatialAudio(hitPt) });
                hitStopTimer = 0.048;
                hitStopVictim = opp;
                shakeTrauma = Math.min(1.0, shakeTrauma + 0.55);
                hudDirty = true;
                emitFloatingPopup([opp.x, 1.54, opp.z], `💔 破防! -${crushDmg}`, 'crit');
                ui.onMoveBanner(`💔 ${f.displayName} 重击震碎护盾，${opp.displayName} 破防硬直！`);
                continue;
              }

              // Clean Guard Block (82% damage mitigation + sliding pushback + blue shield ripple)
              const chipDmg = Math.max(1, Math.round(hitDmg * 0.18));
              opp.hp = Math.max(1, opp.hp - chipDmg);
              opp.vx += (dx / len) * mv.knock * 0.55;
              opp.vz += (dz / len) * mv.knock * 0.55;
              dustPs.burst(8, [opp.x, 0.06, opp.z]);
              sparkPs.burst(14, hitPt);
              spawnShockwaveRing(hitPt, dx / len, dz / len, false, [0.28, 0.85, 1.0]);
              sfx.playGuardBlock(makeSpatialAudio(hitPt));
              hitStopTimer = 0.028;
              hitStopVictim = null;
              shakeTrauma = Math.min(1.0, shakeTrauma + 0.20);
              hudDirty = true;
              emitFloatingPopup([opp.x, 1.48, opp.z], `🛡️ 格挡 -${chipDmg}`, 'tree');
              continue;
            }

            f.combo++;
            f.comboTimer = 3.1;
            opp.hp = Math.max(0, opp.hp - hitDmg);

            const knockMul = isFinalHit ? 1.18 : 0.36;
            opp.vx += (dx / len) * mv.knock * knockMul;
            opp.vz += (dz / len) * mv.knock * knockMul;
            if (isHeavyHit) {
              opp.knockbackTimer = 0.52;
            }
            if (!isFinalHit) {
              f.vx += (dx / len) * mv.knock * 0.30;
              f.vz += (dz / len) * mv.knock * 0.30;
            }

            opp.hitReaction.applyHit({
              direction: [dx / len, 0.22, dz / len],
              strength: isHeavyHit ? 16.5 : 11.5,
              hitPoint: hitPt,
            });
            opp.flashTimer = 0.14;
            setFighterFlash(opp, 1.95);
            opp.squashTimer = 0.18;
            opp.recoilDirX = dx / len;
            opp.recoilDirZ = dz / len;
            opp.recoilVel = isHeavyHit ? 5.8 : 3.6;

            sparkPs.burst(isHeavyHit ? 28 : 16, hitPt);
            dustPs.burst(isHeavyHit ? 10 : 5, [opp.x, 0.08, opp.z]);
            spawnShockwaveRing(
              hitPt,
              dx / len,
              dz / len,
              isHeavyHit,
              mv.isSuper && isFinalHit
                ? [1.0, 0.35, 0.55]
                : isBladeStrike
                  ? [0.25, 0.92, 1.0]
                  : isHeavyHit
                    ? [1.0, 0.80, 0.22]
                    : [0.38, 0.88, 1.0],
            );
            sfx.playHit({
              heavy: isHeavyHit,
              isBlade: isBladeStrike,
              isFinisher: Boolean(mv.isSuper && isFinalHit),
              spatial: makeSpatialAudio(hitPt),
            });

            // Crisp micro hit-stop: punchy impact without interrupting frame smoothness!
            hitStopTimer = mv.isSuper && isFinalHit ? 0.065 : isHeavyHit ? 0.042 : 0.024;
            hitStopVictim = opp;
            hitStopPhase = 0;
            punchZoomOffset = isHeavyHit ? -0.52 : -0.22;
            shakeTrauma = Math.min(1.0, shakeTrauma + (isHeavyHit ? 0.52 : 0.28));
            hudDirty = true;

            const popLabel =
              opp.hp <= 0
                ? `💥 K.O.! -${hitDmg}`
                : f.combo >= 3
                  ? `-${hitDmg} · ${f.combo}连击!`
                  : isHeavyHit
                    ? `💥 -${hitDmg} 重击!`
                    : `-${hitDmg}`;
            emitFloatingPopup([opp.x, 1.48, opp.z], popLabel, isHeavyHit || opp.hp <= 0 ? 'crit' : 'hit');

            if (opp.hp <= 0) {
              if (f.id === 'A') koCountA++;
              else koCountB++;
              sfx.playKo();
              koSlowMoTimer = 0.26;
              ui.onMoveBanner(`🏆 K.O.！${f.displayName} 重击终结本局！自动开启下一局对决！`);
              opp.hp = opp.maxHp;
              f.hp = Math.min(f.maxHp, f.hp + 35);
            }
          } else if (elapsed > hitList[hitIdx] + 0.18) {
            f.nextHitIndex++;
          } else {
            break;
          }
        }

        // Only smash a tree during active attack if player explicitly targeted it (`f.treeTarget`)
        if (f.treeTarget && (Math.hypot(f.treeTarget.x - f.x, f.treeTarget.z - f.z) < 1.55 || Math.hypot(f.treeTarget.x - sp[0], f.treeTarget.z - sp[2]) < 1.25)) {
          strikeTree(f.treeTarget, f, 1.15, false);
          f.treeTarget = null;
        }
      }
      if (f.moveTimer <= 0) {
        f.activeMove = null;
        if (f.wardrobe.kickTrail) {
          f.wardrobe.kickTrail.emitting = false;
          f.wardrobe.kickTrail.clear();
        }
        if (f.animator) f.animator.crossFadeTo('KOF_08_JabCrossCombo', 0.22, true);
      }
    }

    if (autoSpar) {
      f.aiDecisionTimer -= dt;
      if (f.treeTarget) {
        const dx = f.treeTarget.x - f.x;
        const dz = f.treeTarget.z - f.z;
        const dist = Math.hypot(dx, dz) || 1;
        f.yaw = Math.atan2(dx, dz);
        if (dist > 1.25) {
          f.vx += (dx / dist) * 11.5 * dt;
          f.vz += (dz / dist) * 11.5 * dt;
        } else {
          performMove(f, 'kick');
          strikeTree(f.treeTarget, f, 1.2);
          f.treeTarget = null;
        }
      } else {
        const dx = opp.x - f.x;
        const dz = opp.z - f.z;
        const dist = Math.hypot(dx, dz) || 1;
        f.yaw = Math.atan2(dx, dz);

        // Weapon-Aware Fighting-Game Footsies AI (`间合 / Ma-ai`):
        // 1. Respects the 1.5m–2.08m sword threat zone (never walks blindly onto a drawn blade!).
        // 2. Separates mid-range Iaido blade control (`1.42m..2.02m`) from close-quarters sheathed boxing/kick CQC (`< 1.38m`).
        // 3. Unarmed / CQC-seeking fighters stalk outside blade-tip reach (`1.94m..2.22m`), parry/sidestep slashes, and roll-dive inside `< 1.25m` to punish with rapid punches!
        f.orbitFlipTimer -= dt;
        if (f.orbitFlipTimer <= 0) {
          f.orbitDir = Math.random() < 0.5 ? 1 : -1;
          f.orbitFlipTimer = 1.1 + Math.random() * 1.3;
        }

        const myHasWeapon = Boolean(f.currentOutfit?.weapon && f.currentOutfit.weapon !== 'none');
        const oppHasWeapon = Boolean(opp.currentOutfit?.weapon && opp.currentOutfit.weapon !== 'none');
        const oppElapsed = opp.activeMove ? opp.activeMove.duration - opp.moveTimer : 99;
        const oppSwingingBlade = Boolean(
          oppHasWeapon &&
          opp.activeMove &&
          (opp.activeMove.isBlade || (opp.activeMove.isSuper && oppElapsed >= 1.12)) &&
          oppElapsed < 1.10,
        );
        const oppSwordReady = Boolean(oppHasWeapon && opp.swordCooldown <= 0.45 && opp.staggerTimer <= 0);
        const mySwordReady = Boolean(myHasWeapon && f.swordCooldown <= 0.35 && f.cqcWindowTimer <= 0);
        const oppRecoveryOpen = Boolean(
          opp.staggerTimer > 0 ||
          (opp.activeMove && opp.moveTimer > 0 && opp.moveTimer < (opp.activeMove.isBlade ? 0.58 : 0.36)),
        );

        // Autonomous Cyber-Cricket Reflexes: Extended blade-threat recognition radius (`2.08m` vs blades, `1.76m` vs fists/kicks)!
        const dangerReach = oppSwingingBlade || opp.activeMove?.isBlade ? 2.10 : 1.76;
        if (
          !f.activeMove &&
          f.staggerTimer <= 0 &&
          f.guardTimer <= 0 &&
          dist < dangerReach &&
          opp.activeMove &&
          oppElapsed >= 0.03 &&
          oppElapsed < (opp.activeMove.isBlade ? 0.62 : 0.25)
        ) {
          const guardChance = opp.activeMove.isBlade ? 0.62 : 0.52;
          if (f.guardCooldown <= 0 && f.guardStamina >= 20 && Math.random() < guardChance) {
            triggerGuard(f, 0.56);
          } else if (f.evadeCooldown <= 0 && (opp.activeMove.heavy || opp.activeMove.isBlade) && Math.random() < 0.42) {
            f.evadeCooldown = 1.75;
            const sideX = (-dz / dist) * f.orbitDir;
            const sideZ = (dx / dist) * f.orbitDir;
            // Step outside the blade arc laterally + slight backstep so we never step onto the sword tip!
            f.vx += sideX * 4.35 - (dx / dist) * (opp.activeMove.isBlade ? 2.15 : 1.05);
            f.vz += sideZ * 4.35 - (dz / dist) * (opp.activeMove.isBlade ? 2.15 : 1.05);
            dustPs.burst(7, [f.x, 0.06, f.z]);
            sfx.playFootstep(makeSpatialAudio([f.x, 0.1, f.z]));
            emitFloatingPopup([f.x, 1.42, f.z], opp.activeMove.isBlade ? '💨 避开刀锋!' : '💨 自动侧闪!', 'tree');
          }
        }

        // Dynamic Tactical Spacing (`idealMin .. idealMax`) aware of both fighters' weapon ranges:
        let idealMin = 1.06;
        let idealMax = 1.40;
        let lateralSpeed = 2.9;
        if (!f.activeMove && f.guardTimer <= 0) {
          if (oppSwingingBlade) {
            // Respect live swinging blade arc (`2.12m`): back/orbit out of tip range instead of walking onto the blade!
            idealMin = 2.08;
            idealMax = 2.38;
            lateralSpeed = 4.1;
          } else if (f.cqcWindowTimer > 0 || oppRecoveryOpen) {
            // Punish / CQC rush window: press deep inside `< 1.18m` pocket where fast fists beat slow sword draws!
            idealMin = 0.84;
            idealMax = 1.18;
            lateralSpeed = 2.4;
          } else if (!mySwordReady && oppSwordReady) {
            // Unarmed (or sword-on-cooldown) vs armed swordsman: bait just outside the `1.96m` sword tip!
            idealMin = 1.92;
            idealMax = 2.18;
            lateralSpeed = 3.8;
          } else if (mySwordReady) {
            // Armed swordsman with Iaido ready: hold mid-range Kendo Ma-ai (`1.58m..1.90m`)!
            idealMin = 1.58;
            idealMax = 1.90;
            lateralSpeed = 3.2;
          }

          if (dist > idealMax) {
            f.vx += (dx / dist) * 8.4 * dt;
            f.vz += (dz / dist) * 8.4 * dt;
          } else if (dist < idealMin) {
            const retreatAccel = oppSwingingBlade ? 9.2 : 5.8;
            f.vx -= (dx / dist) * retreatAccel * dt;
            f.vz -= (dz / dist) * retreatAccel * dt;
          }
          if (dist >= idealMin - 0.18 && dist <= idealMax + 0.32) {
            f.vx += (-dz / dist) * f.orbitDir * lateralSpeed * dt;
            f.vz += (dx / dist) * f.orbitDir * lateralSpeed * dt;
          }
        }

        // Gentle center-ring pressure so neutral footsies naturally gravitate around the tatami centerpiece
        const rFromCenter = Math.hypot(f.x, f.z);
        if (rFromCenter > 2.25) {
          f.vx -= (f.x / rFromCenter) * 2.6 * dt;
          f.vz -= (f.z / rFromCenter) * 2.6 * dt;
        }

        const canWhiffPunish = oppRecoveryOpen && f.punishCooldown <= 0;
        if ((f.aiDecisionTimer <= 0 || canWhiffPunish) && !f.activeMove && f.guardTimer <= 0 && f.staggerTimer <= 0) {
          if (canWhiffPunish) {
            f.punishCooldown = 0.95;
          }

          if (dist < 1.38) {
            // 1) Inner CQC Pocket (`< 1.38m`): Keep sword sheathed and throw crisp close-quarters punches, hooks & kicks!
            const cqcPool = ['punch', 'hook', 'kick', 'sideKick', 'punch', 'highKick', 'super'];
            const pickCqc = canWhiffPunish
              ? (Math.random() < 0.55 ? 'punch' : 'hook')
              : cqcPool[Math.floor(Math.random() * cqcPool.length)];
            performMove(f, pickCqc);
            f.aiDecisionTimer = 0.62 + Math.random() * 0.48;
          } else if (dist <= 2.02) {
            // 2) Mid-Range Sword Ma-ai (`1.38m .. 2.02m`):
            if (myHasWeapon && f.swordCooldown <= 0 && !oppSwingingBlade && Math.random() < (canWhiffPunish ? 0.72 : 0.58)) {
              // Sweet-spot Iaido 3-cut draw slash!
              performMove(f, 'sword');
              f.aiDecisionTimer = 0.82 + Math.random() * 0.55;
            } else if (!oppSwingingBlade && (oppRecoveryOpen || !oppSwordReady || Math.random() < 0.52)) {
              // Close the gap past blade tip into CQC punch pocket (`roll`), or commit a long-reach spinning kick!
              const entryPool = dist > 1.66
                ? ['roll', 'roll', 'tornado', 'whirlwind']
                : ['roll', 'kick', 'tornado', 'sideKick', 'whirlwind'];
              const pickMid = entryPool[Math.floor(Math.random() * entryPool.length)];
              performMove(f, pickMid);
              f.aiDecisionTimer = pickMid === 'roll' ? 0.35 : 0.74 + Math.random() * 0.52;
            } else {
              // Hold footsies outside opponent's ready sword tip for a beat instead of throwing short punches at air!
              f.aiDecisionTimer = 0.24;
            }
          } else if (dist <= 2.52 && !oppSwingingBlade && (canWhiffPunish || Math.random() < 0.44)) {
            // 3) Outer Footsies Gap-Closer (`2.02m .. 2.52m`): Roll-dash inside!
            performMove(f, 'roll');
            f.aiDecisionTimer = 0.42;
          } else {
            f.aiDecisionTimer = 0.20;
          }
        }
      }
    }

    f.x += f.vx * dt;
    f.z += f.vz * dt;
    f.vx *= Math.exp(-6.5 * dt);
    f.vz *= Math.exp(-6.5 * dt);

    const sepX = f.x - opp.x;
    const sepZ = f.z - opp.z;
    const sepD = Math.hypot(sepX, sepZ);
    if (sepD > 1e-4 && sepD < 0.68) {
      const push = (0.68 - sepD) * 0.5;
      f.x += (sepX / sepD) * push;
      f.z += (sepZ / sepD) * push;
    }

    // Tree Trunk Obstacle Push-Out + Fighting-Game Environmental Wall-Splat (`💥 撞树崩飞!`)!
    const speed = Math.hypot(f.vx, f.vz);
    for (const tree of trees) {
      const tdx = f.x - tree.x;
      const tdz = f.z - tree.z;
      const td = Math.hypot(tdx, tdz);
      const minTreeDist = 0.82;
      if (td > 1e-4 && td < minTreeDist) {
        f.x = tree.x + (tdx / td) * minTreeDist;
        f.z = tree.z + (tdz / td) * minTreeDist;
        if (f.knockbackTimer > 0 && speed > 1.25 && tree.hitCooldown <= 0) {
          f.knockbackTimer = 0;
          f.hp = Math.max(1, f.hp - 8);
          f.flashTimer = 0.16;
          f.squashTimer = 0.20;
          strikeTree(tree, f, 1.35, true);
        }
      }
    }

    const r = Math.hypot(f.x, f.z);
    if (r > 3.85) {
      f.x = (f.x / r) * 3.85;
      f.z = (f.z / r) * 3.85;
    }

    f.anchor.transform.setPosition(f.x, 0, f.z);
    // Tilt backward along knockback vector on impact for visceral physical weight
    const tiltLocalX = -Math.cos(f.yaw - Math.atan2(f.recoilDirX || 0, f.recoilDirZ || 1)) * f.recoilPitch;
    f.anchor.transform.setRotationEuler(tiltLocalX, f.yaw, 0);
  }

  function stepWorld(rawDt) {
    const clampedRaw = Math.min(0.05, rawDt);

    // Step expanding 3D impact shockwave rings even during hit-stop!
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.age += clampedRaw;
      const t = Math.min(1, sw.age / sw.maxAge);
      const ease = 1 - Math.pow(1 - t, 2.4);
      const sc = 0.42 + (sw.endScale - 0.42) * ease;
      sw.ent.transform.setScale(sc, sc, sc);
      sw.mat.opacity = Math.max(0, (1 - t) * 0.92);
      if (sw.age >= sw.maxAge) {
        sw.ent.destroy();
        shockwaves.splice(i, 1);
      }
    }

    // Always keep camera tracking active even during hit-stop freeze so dashes never outrun framing!
    if (userZoomHoldTimer > 0) {
      userZoomHoldTimer = Math.max(0, userZoomHoldTimer - clampedRaw);
    }
    const midX = (fighterA.x + fighterB.x) * 0.5;
    const midZ = (fighterA.z + fighterB.z) * 0.5;
    const baseY = viewSize.isPortrait ? 0.88 : 1.05;
    const trackAlpha = 1 - Math.exp(-9.5 * clampedRaw);
    trackedCenter[0] += (midX - trackedCenter[0]) * trackAlpha;
    trackedCenter[1] += (baseY - trackedCenter[1]) * trackAlpha;
    trackedCenter[2] += (midZ - 0.12 - trackedCenter[2]) * trackAlpha;

    const sep3D = Math.hypot(fighterA.x - fighterB.x, fighterA.z - fighterB.z);
    const tanV = Math.tan(camera.fovY * 0.5);
    const tanH = tanV * Math.max(0.36, viewSize.aspect);
    const halfSpan = sep3D * 0.5 + (viewSize.isPortrait ? 1.58 : 1.85);
    const reqDist = Math.max(halfSpan / tanH, (halfSpan * 0.72 + 0.9) / tanV);
    const minBaseDist = viewSize.isPortrait ? 9.6 : 7.0;
    punchZoomOffset *= Math.exp(-7.5 * clampedRaw);
    const autoGoalDist = Math.min(20.0, Math.max(minBaseDist * 0.85, Math.max(minBaseDist, reqDist) + punchZoomOffset));

    if (userZoomHoldTimer <= 0 && activePointers.size < 2) {
      orbit.focusOn(trackedCenter, autoGoalDist, false);
    } else {
      orbit.focusOn(trackedCenter, undefined, false);
    }

    if (shakeTrauma > 0) {
      shakeTrauma = Math.max(0, shakeTrauma - clampedRaw * 3.1);
      const amt = shakeTrauma * shakeTrauma * 0.22;
      orbit.target[0] = trackedCenter[0] + (Math.random() - 0.5) * amt;
      orbit.target[1] = trackedCenter[1] + (Math.random() - 0.5) * amt;
      orbit.target[2] = trackedCenter[2];
    }

    if (autoOrbit && activePointers.size === 0) {
      orbit.azimuthRad += clampedRaw * 0.28;
    }
    orbit.update(clampedRaw);

    if (hitStopTimer > 0) {
      hitStopTimer -= clampedRaw;
      if (hitStopVictim) {
        hitStopPhase += clampedRaw * 210;
        const jit = Math.sin(hitStopPhase) * 0.055;
        hitStopVictim.anchor.transform.setPosition(
          hitStopVictim.x - hitStopVictim.recoilDirZ * jit,
          0,
          hitStopVictim.z + hitStopVictim.recoilDirX * jit,
        );
      }
      if (hitStopTimer <= 0 && hitStopVictim) {
        hitStopVictim.anchor.transform.setPosition(hitStopVictim.x, 0, hitStopVictim.z);
        hitStopVictim = null;
      }
      return;
    }

    let timeScale = brawlSpeed;
    if (koSlowMoTimer > 0) {
      koSlowMoTimer = Math.max(0, koSlowMoTimer - clampedRaw);
      timeScale = 0.42;
    }
    const dt = clampedRaw * timeScale;

    stepFighterPhysicsAndAi(fighterA, fighterB, dt, true);
    stepFighterPhysicsAndAi(fighterB, fighterA, dt, false);

    for (const t of trees) {
      if (t.hitCooldown > 0) t.hitCooldown = Math.max(0, t.hitCooldown - dt);
      const k = 92.0;
      const d = 8.5;
      t.velX += (-k * t.tiltX - d * t.velX) * dt;
      t.velZ += (-k * t.tiltZ - d * t.velZ) * dt;
      t.tiltX += t.velX * dt;
      t.tiltZ += t.velZ * dt;
      t.pivot.transform.setRotationEuler(t.tiltX, 0, t.tiltZ);
    }

    physicsWorld.step(dt);
    for (let i = droppedFruits.length - 1; i >= 0; i--) {
      const fr = droppedFruits[i];
      fr.age += dt;
      fr.ent.transform.setPosition(fr.rb.position[0], fr.rb.position[1], fr.rb.position[2]);
    }

    engine.update(dt);

    // Sync Iaido Hip-Scabbard Sheathing & 3-Stroke Slash-Arc Grip AFTER Animator + SpringBone3D + LookAtIk3D!
    // Blade is ONLY unsheathed during active cut windows (`0.06..1.10s` of `sword`, or final finisher `1.18..1.92s` of `super`)
    // and immediately re-sheathes into the hip `Saya` during recovery & close-quarters fist combat!
    scene.updateWorldMatrices();
    for (const f of [fighterA, fighterB]) {
      const hasWeapon = Boolean(f.currentOutfit?.weapon && f.currentOutfit.weapon !== 'none');
      const mv = f.activeMove;
      const elapsed = mv ? mv.duration - f.moveTimer : -1;
      let isBladeDrawn = false;
      let slashElapsed = -1;
      if (hasWeapon) {
        if (mv?.isBlade && elapsed >= 0.05 && elapsed <= 1.12) {
          isBladeDrawn = true;
          slashElapsed = elapsed;
        } else if (mv?.isSuper && elapsed >= 1.18 && elapsed <= 1.94) {
          isBladeDrawn = true;
          slashElapsed = ((elapsed - 1.18) / 0.76) * 1.06 + 0.06;
        } else if (!mv && f.drawFlourishTimer > 0) {
          isBladeDrawn = true;
          slashElapsed = -1;
        }
      }
      syncFighterWeaponPose(f.wardrobe, f.yaw, isBladeDrawn, slashElapsed);
    }
  }

  window.__FRAMES_RENDERED__ = 0;
  let ctx2d = renderMode === 'webgpu-readback' || renderMode === 'software' ? canvas.getContext('2d') : null;
  let smoothedFps = 60;

  function getBackendLabel() {
    if (renderMode === 'webgpu-swapchain' || (renderMode === 'webgpu-readback' && !engine.isSoftwareFallback)) {
      return 'WebGPU PBR';
    }
    if (renderMode === 'webgl2') {
      return 'WebGL2 GPU 3D';
    }
    return 'Canvas2D Software';
  }

  function pushHudUpdate() {
    ui.updateHud({
      fighterA,
      fighterB,
      treeHitsTotal,
      koCountA,
      koCountB,
      backend: getBackendLabel(),
      fps: Math.round(smoothedFps),
      autoSpar,
    });
  }

  function renderSyncHardwareFrame() {
    if (renderMode === 'webgpu-swapchain' && wgpuCanvas) {
      try {
        engine.renderToCanvas(wgpuCanvas);
        window.__FRAMES_RENDERED__++;
        return true;
      } catch (err) {
        reportDiagError('WebGPU swapchain renderToCanvas', err);
        wgpuCanvas.remove();
        wgpuCanvas = null;
        if (activateWebGl2Tier()) {
          const { scene3d, camera3d } = scene.toScene3D();
          gl2Renderer.render(scene3d, camera3d);
          window.__FRAMES_RENDERED__++;
          return true;
        }
        canvas.style.opacity = '1';
        ctx2d = canvas.getContext('2d');
        renderMode = 'webgpu-readback';
        return false;
      }
    }
    if (renderMode === 'webgl2' && gl2Renderer) {
      const { scene3d, camera3d } = scene.toScene3D();
      gl2Renderer.render(scene3d, camera3d);
      window.__FRAMES_RENDERED__++;
      return true;
    }
    return false;
  }

  async function renderReadbackToCanvas() {
    const rgba = await engine.renderFrameAsync();
    if (ctx2d && rgba) {
      const ew = engine.width || viewSize.width;
      const eh = engine.height || viewSize.height;
      if (canvas.width !== ew || canvas.height !== eh) {
        canvas.width = ew;
        canvas.height = eh;
      }
      ctx2d.putImageData(
        new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, ew * eh * 4), ew, eh),
        0,
        0,
      );
      window.__FRAMES_RENDERED__++;
    }
    pushHudUpdate();
  }

  // Warm up 1st frame before dismissing loading overlay so there is zero flash of blank canvas!
  stepWorld(1 / 60);
  if (!renderSyncHardwareFrame()) {
    await renderReadbackToCanvas();
  } else {
    pushHudUpdate();
  }

  ui.onLoadProgress?.({
    percent: 100,
    loadedMB: '1.6',
    totalMB: '1.6',
    stage: `就绪 (${getBackendLabel()})`,
  });
  ui.onReady?.(getBackendLabel());

  let lastTs = performance.now();
  let readbackBusy = false;
  let manualStepping = false;

  function frame(now) {
    if (manualStepping) return;
    const dt = Math.max(0.001, (now - lastTs) / 1000);
    lastTs = now;
    const instFps = Math.min(120, 1 / Math.max(0.004, dt));
    smoothedFps = smoothedFps * 0.9 + instFps * 0.1;

    if (renderMode === 'webgpu-swapchain' || renderMode === 'webgl2') {
      stepWorld(dt);
      renderSyncHardwareFrame();
      hudRefreshTimer += dt;
      if (hudDirty || hudRefreshTimer >= 0.16) {
        hudDirty = false;
        hudRefreshTimer = 0;
        pushHudUpdate();
      }
    } else if (!readbackBusy) {
      readbackBusy = true;
      stepWorld(dt);
      renderReadbackToCanvas()
        .then(() => { readbackBusy = false; })
        .catch((e) => {
          reportDiagError('Frame readback', e);
          readbackBusy = false;
        });
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  const api = {
    engine,
    scene,
    fighterA,
    fighterB,
    trees,
    getBackendLabel,
    stepWorld,
    setManualStepping: (flag) => {
      manualStepping = Boolean(flag);
    },
    stepAndRenderAsync: async (totalSeconds, subDt = 1 / 30) => {
      manualStepping = true;
      while (readbackBusy) {
        await new Promise((r) => setTimeout(r, 15));
      }
      const steps = Math.max(1, Math.round(totalSeconds / subDt));
      const dt = totalSeconds / steps;
      for (let i = 0; i < steps; i++) {
        stepWorld(dt);
      }
      if (!renderSyncHardwareFrame()) {
        await renderReadbackToCanvas();
      } else {
        pushHudUpdate();
      }
    },
    performMove: (who, moveKey) => performMove(who === 'B' ? fighterB : fighterA, moveKey),
    triggerGuard: (who, dur) => triggerGuard(who === 'B' ? fighterB : fighterA, dur),
    strikeNearestTree: (who) => commandTreeRaid(who === 'B' ? fighterB : fighterA),
    toggleAutoSpar: () => {
      autoSpar = !autoSpar;
      ui.syncAutoBtn?.(autoSpar);
      return autoSpar;
    },
    cycleBrawlSpeed: () => {
      brawlSpeed = brawlSpeed < 1.2 ? 1.45 : 1.0;
      hudDirty = true;
      return brawlSpeed;
    },
    toggleAutoOrbit: () => {
      autoOrbit = !autoOrbit;
      return autoOrbit;
    },
    triggerClashHype: () => {
      // Keep 100% autonomous AI active while sparking an instant high-intensity clash / parry showdown!
      autoSpar = true;
      const dx = fighterB.x - fighterA.x;
      const dz = fighterB.z - fighterA.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > 1.55) {
        fighterA.vx += (dx / d) * 3.6;
        fighterA.vz += (dz / d) * 3.6;
        fighterB.vx -= (dx / d) * 3.6;
        fighterB.vz -= (dz / d) * 3.6;
      }
      const hasBladeA = Boolean(fighterA.currentOutfit?.weapon && fighterA.currentOutfit.weapon !== 'none');
      const hasBladeB = Boolean(fighterB.currentOutfit?.weapon && fighterB.currentOutfit.weapon !== 'none');
      performMove(fighterA, hasBladeA ? 'sword' : 'super');
      if (Math.random() < 0.5) {
        triggerGuard(fighterB, 0.62);
      } else {
        performMove(fighterB, hasBladeB ? 'sword' : 'tornado');
      }
      ui.onMoveBanner('🔥 赛博斗蛐蛐催战！双方进入白热化对拼与自动弹反！');
    },
    toggleSound: () => {
      const muted = sfx.toggleMute();
      ui.syncSoundBtn?.(!muted);
      return !muted;
    },
    setPresetOutfit: (who, index) => {
      const f = who === 'B' ? fighterB : fighterA;
      const outfit = OUTFIT_PRESETS[index % OUTFIT_PRESETS.length];
      f.currentOutfit = outfit;
      applyOutfitToFighter(f.wardrobe, outfit);
      if (outfit.weapon && outfit.weapon !== 'none') {
        f.drawFlourishTimer = 0.65;
      }
      ui.onMoveBanner(`👕 ${f.displayName} 换上 ${outfit.label}`);
      return outfit;
    },
    generateNewOutfit: (who, seed) => {
      const f = who === 'B' ? fighterB : fighterA;
      const outfit = generateRandomOutfitSpec(seed);
      f.currentOutfit = outfit;
      applyOutfitToFighter(f.wardrobe, outfit);
      if (outfit.weapon && outfit.weapon !== 'none') {
        f.drawFlourishTimer = 0.65;
      }
      ui.onMoveBanner(`✨ 为 ${f.displayName} 实时织造 ${outfit.label}`);
      return outfit;
    },
  };

  window.__HAJIMI_BRAWL__ = api;
  pushHudUpdate();
  return api;
}
