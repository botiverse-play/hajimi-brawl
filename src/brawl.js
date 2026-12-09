// Hajimi 3D Brawl — Mobile & Desktop Hardware-Accelerated (WebGPU PBR + WebGL2 GPU Skinning Fallback)
// Q-Chibi Mocap Sparring, Tree-Smashing & Procedural Garment Weaver Demo powered by @holtjs/stage

import {
  Camera,
  DirectLight,
  HitReaction3D,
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
import {
  OUTFIT_PRESETS,
  applyOutfitToFighter,
  generateRandomOutfitSpec,
  prepareFighterWardrobe,
} from './outfits.js';
import { createWebGl2SceneRenderer } from './webgl2-renderer.js';

const GLB_FALLBACK_BYTES = 9_676_604;

const MOVES = {
  punch: { clip: 'KOF_08_JabCrossCombo', label: '直摆组合拳', dmg: 11, duration: 1.55, knock: 1.9, limb: 'hand' },
  hook: { clip: 'KOF_09_HeavyHookKO', label: '重勾拳 KO', dmg: 16, duration: 1.65, knock: 2.8, limb: 'hand' },
  kick: { clip: 'KOF_06_KarateRoundhouse', label: '空手道回旋踢', dmg: 14, duration: 1.50, knock: 2.5, limb: 'foot' },
  sideKick: { clip: 'KOF_07_KarateSideKick', label: '侧踹重击', dmg: 13, duration: 1.45, knock: 2.3, limb: 'foot' },
  highKick: { clip: 'KOF_10_FightingHighKick', label: '高位劈腿', dmg: 15, duration: 1.50, knock: 2.4, limb: 'foot' },
  tornado: { clip: 'KOF_01_WushuTornado360', label: '360° 旋风腿', dmg: 18, duration: 1.75, knock: 3.1, limb: 'foot' },
  whirlwind: { clip: 'KOF_04_Whirlwind720Spin', label: '720° 疾风连旋', dmg: 20, duration: 1.85, knock: 3.3, limb: 'foot' },
  sword: { clip: 'KOF_11_SwordSlashFlurry', label: '木刀疾风连斩', dmg: 17, duration: 1.80, knock: 2.6, limb: 'hand' },
  super: { clip: 'KOF_00_SuperCombo_Reel', label: '五段必杀终结技!', dmg: 26, duration: 2.60, knock: 3.8, limb: 'both' },
  roll: { clip: 'KOF_05_FlyingLeapRoll', label: '飞身翻滚闪避', dmg: 8, duration: 1.30, knock: 1.5, limb: 'foot' },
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
  const dpr = isSwAdapter ? 1.0 : Math.min(rawDpr, isMobile ? 1.65 : 2.0);
  const maxLongEdge = isSwAdapter ? 960 : (isMobile ? 1280 : 1920);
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
    totalMB: '9.2',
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
      enabled: true,
      coverage: 0.36,
      speed: 0.015,
      altitude: 1.0,
    },
  };
  scene.bloom = {
    enabled: true,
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

  // Interactive Punchable / Kickable 3D Trees around the Dojo Perimeter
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

    return {
      ...ts,
      pivot,
      body,
      renderer: tr,
      tiltX: 0,
      tiltZ: 0,
      velX: 0,
      velZ: 0,
      hitCooldown: 0,
      hitCount: 0,
    };
  });

  // Particle Systems: Combat Hit-Sparks, Falling Petals/Leaves, and Wood Chips
  const sparkEnt = scene.createRootEntity('CombatHitSparks');
  const sparkPs = sparkEnt.addComponent(ParticleSystem3D);
  sparkPs.maxParticles = 320;
  sparkPs.emissionRate = 0;
  sparkPs.simulationSpace = 'world';
  sparkPs.startLifetime = [0.22, 0.48];
  sparkPs.startSpeed = [2.6, 6.4];
  sparkPs.startSize = [0.06, 0.14];
  sparkPs.endSize = [0.01, 0.02];
  sparkPs.gravity = [0, -7.5, 0];
  sparkPs.startColor = [1.0, 0.82, 0.24, 1.0];
  sparkPs.endColor = [1.0, 0.25, 0.12, 0.0];
  sparkPs.coneAngleRad = Math.PI;
  sparkPs.play();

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
      oldest.ent.destroy();
    }
    const ent = scene.createRootEntity('DojoApple');
    const angle = Math.random() * Math.PI * 2;
    const sx = tx + Math.cos(angle) * 0.45;
    const sz = tz + Math.sin(angle) * 0.45;
    ent.transform.setPosition(sx, 2.05, sz);
    const mr = ent.addComponent(MeshRenderer);
    mr.geometry = fruitGeom;
    mr.material = fruitMat;
    mr.castShadows = true;
    droppedFruits.push({
      ent,
      x: sx,
      y: 2.05,
      z: sz,
      vx: Math.cos(angle) * (0.9 + Math.random() * 1.1),
      vy: 1.2 + Math.random() * 1.2,
      vz: Math.sin(angle) * (0.9 + Math.random() * 1.1),
      age: 0,
    });
  }

  // Stream cozy28_combat_stage.glb with live MB/% progress bar!
  ui.setStatus('正在下载 Q 版动捕模型 (9.2 MB)…');
  const glbBytes = await fetchGlbWithProgress('./assets/cozy28_combat_stage.glb', (prog) => {
    ui.onLoadProgress?.(prog);
  });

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

    const wardrobe = prepareFighterWardrobe(loaded);
    applyOutfitToFighter(wardrobe, initialOutfit);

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
      wardrobe,
      currentOutfit: initialOutfit,
      x,
      z,
      vx: 0,
      vz: 0,
      yaw,
      hp: 100,
      maxHp: 100,
      combo: 0,
      comboTimer: 0,
      activeMove: null,
      moveTimer: 0,
      moveDidHitFighter: false,
      aiDecisionTimer: 0.35,
      treeTarget: null,
    };
  }

  ui.onLoadProgress?.({
    percent: 91,
    loadedMB: '9.2',
    totalMB: '9.2',
    stage: '正在织造双人服装纹理与装配 18 骨骼蒙皮…',
  });
  const fighterA = await spawnFighter('A', '哈基米 A', -1.05, 0.25, Math.PI * 0.5, OUTFIT_PRESETS[2]);
  ui.onLoadProgress?.({
    percent: 96,
    loadedMB: '9.2',
    totalMB: '9.2',
    stage: '正在首帧预热道场光影…',
  });
  const fighterB = await spawnFighter('B', '哈基米 B', 1.05, 0.25, -Math.PI * 0.5, OUTFIT_PRESETS[1]);

  let autoSpar = true;
  let hitStopTimer = 0;
  let shakeTrauma = 0;
  let treeHitsTotal = 0;
  let koCountA = 0;
  let koCountB = 0;

  function performMove(fighter, moveKey) {
    const spec = MOVES[moveKey] || MOVES.punch;
    fighter.activeMove = { key: moveKey, ...spec };
    fighter.moveTimer = spec.duration;
    fighter.moveDidHitFighter = false;
    if (fighter.animator) {
      fighter.animator.crossFadeTo(spec.clip, 0.18, false);
    }
    fighter.vx += Math.sin(fighter.yaw) * 1.65;
    fighter.vz += Math.cos(fighter.yaw) * 1.65;
    ui.onMoveBanner(`⚔️ ${fighter.displayName}：${spec.label}`);
  }

  function strikeTree(tree, attacker, impactStrength = 1.0) {
    if (tree.hitCooldown > 0) return;
    tree.hitCooldown = 0.42;
    tree.hitCount++;
    treeHitsTotal++;

    const dx = tree.x - attacker.x;
    const dz = tree.z - attacker.z;
    const len = Math.hypot(dx, dz) || 1;
    tree.velZ -= (dx / len) * 4.2 * impactStrength;
    tree.velX += (dz / len) * 4.2 * impactStrength;

    petalPs.startColor = [...tree.leafColor, 1.0];
    petalPs.burst(48, [tree.x, 2.15, tree.z]);
    woodPs.burst(20, [tree.x - (dx / len) * 0.28, 0.95, tree.z - (dz / len) * 0.28]);
    sparkPs.burst(18, [tree.x - (dx / len) * 0.30, 1.0, tree.z - (dz / len) * 0.30]);
    spawnTreeFruit(tree.x, tree.z);
    spawnTreeFruit(tree.x, tree.z);

    shakeTrauma = Math.min(1.0, shakeTrauma + 0.38);
    // Kung-fu rebound toward center ring after tree kick so fighters don't camp on the perimeter
    const tr = Math.hypot(tree.x, tree.z) || 1;
    attacker.vx -= (tree.x / tr) * 1.75;
    attacker.vz -= (tree.z / tr) * 1.75;
    ui.onMoveBanner(`🌲 ${attacker.displayName} 踢震 ${tree.name}！落叶飞果 ×${treeHitsTotal}`);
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
    if (k === 'j') { autoSpar = false; ui.syncAutoBtn(autoSpar); performMove(fighterA, 'punch'); }
    else if (k === 'k') { autoSpar = false; ui.syncAutoBtn(autoSpar); performMove(fighterA, 'kick'); }
    else if (k === 'l') { autoSpar = false; ui.syncAutoBtn(autoSpar); performMove(fighterA, 'super'); }
    else if (k === 'u') { autoSpar = false; ui.syncAutoBtn(autoSpar); performMove(fighterA, 'tornado'); }
    else if (k === 'e') { commandTreeRaid(fighterA); }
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

    if (f.moveTimer > 0) {
      f.moveTimer -= dt;
      const elapsed = f.activeMove ? f.activeMove.duration - f.moveTimer : 0;
      if (f.activeMove && elapsed >= 0.22 && elapsed <= 1.15) {
        scene.updateWorldMatrices();
        const sp = getStrikeWorldPoint(f);
        const distToOpp = Math.hypot(opp.x - f.x, opp.z - f.z);
        const limbToOpp = Math.hypot(opp.x - sp[0], opp.z - sp[2]);

        if (!f.moveDidHitFighter && (distToOpp < 1.38 || limbToOpp < 0.95)) {
          f.moveDidHitFighter = true;
          f.combo++;
          f.comboTimer = 2.8;
          opp.hp = Math.max(0, opp.hp - f.activeMove.dmg);

          const dx = opp.x - f.x;
          const dz = opp.z - f.z;
          const len = Math.hypot(dx, dz) || 1;
          opp.vx += (dx / len) * f.activeMove.knock;
          opp.vz += (dz / len) * f.activeMove.knock;

          const hitPt = [(f.x + opp.x) * 0.5, 0.92, (f.z + opp.z) * 0.5];
          opp.hitReaction.applyHit({
            direction: [dx / len, 0.18, dz / len],
            strength: 9.5,
            hitPoint: hitPt,
          });
          sparkPs.burst(28, hitPt);
          hitStopTimer = 0.042;
          shakeTrauma = Math.min(1.0, shakeTrauma + 0.42);

          if (opp.hp <= 0) {
            if (f.id === 'A') koCountA++;
            else koCountB++;
            ui.onMoveBanner(`🏆 KO！${f.displayName} 拿下本局！重置血量…`);
            opp.hp = opp.maxHp;
            f.hp = Math.min(f.maxHp, f.hp + 35);
          }
        }

        for (const tree of trees) {
          if (Math.hypot(tree.x - f.x, tree.z - f.z) < 1.55 || Math.hypot(tree.x - sp[0], tree.z - sp[2]) < 1.25) {
            strikeTree(tree, f, 1.1);
            f.treeTarget = null;
          }
        }
      }
      if (f.moveTimer <= 0) {
        f.activeMove = null;
        if (f.animator) f.animator.crossFadeTo('KOF_08_JabCrossCombo', 0.25, true);
      }
    }

    if (isManualPlayer) {
      let mx = 0;
      let mz = 0;
      if (keys.has('w') || keys.has('arrowup')) mz -= 1;
      if (keys.has('s') || keys.has('arrowdown')) mz += 1;
      if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
      if (keys.has('d') || keys.has('arrowright')) mx += 1;
      if (mx !== 0 || mz !== 0) {
        autoSpar = false;
        ui.syncAutoBtn(autoSpar);
        const ml = Math.hypot(mx, mz);
        f.vx += (mx / ml) * 14 * dt;
        f.vz += (mz / ml) * 14 * dt;
        f.yaw = Math.atan2(mx, mz);
      }
    }

    if (!isManualPlayer || autoSpar) {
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

        if (dist > 1.22) {
          f.vx += (dx / dist) * 8.5 * dt;
          f.vz += (dz / dist) * 8.5 * dt;
        } else if (dist < 0.72) {
          f.vx -= (dx / dist) * 5.0 * dt;
          f.vz -= (dz / dist) * 5.0 * dt;
        } else {
          const side = f.id === 'A' ? 1 : -1;
          f.vx += (-dz / dist) * side * 2.2 * dt;
          f.vz += (dx / dist) * side * 2.2 * dt;
        }

        // Gentle dojo-center pull so skirmishes naturally drift back onto the tatami stage after tree raids
        const rFromCenter = Math.hypot(f.x, f.z);
        if (rFromCenter > 1.35) {
          f.vx -= (f.x / rFromCenter) * 2.35 * dt;
          f.vz -= (f.z / rFromCenter) * 2.35 * dt;
        }

        if (f.aiDecisionTimer <= 0 && !f.activeMove) {
          if (Math.random() < 0.22) {
            commandTreeRaid(f);
            f.aiDecisionTimer = 1.45;
          } else if (dist < 1.65) {
            const pickMove = AI_MOVE_KEYS[Math.floor(Math.random() * AI_MOVE_KEYS.length)];
            performMove(f, pickMove);
            f.aiDecisionTimer = 0.85 + Math.random() * 0.65;
          } else {
            f.aiDecisionTimer = 0.25;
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

    const r = Math.hypot(f.x, f.z);
    if (r > 3.85) {
      f.x = (f.x / r) * 3.85;
      f.z = (f.z / r) * 3.85;
    }

    f.anchor.transform.setPosition(f.x, 0, f.z);
    f.anchor.transform.setRotationEuler(0, f.yaw, 0);
  }

  function stepWorld(rawDt) {
    const dt = Math.min(0.05, rawDt);
    if (hitStopTimer > 0) {
      hitStopTimer -= dt;
      return;
    }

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

    for (let i = droppedFruits.length - 1; i >= 0; i--) {
      const fr = droppedFruits[i];
      fr.age += dt;
      fr.vy -= 9.8 * dt;
      fr.x += fr.vx * dt;
      fr.y += fr.vy * dt;
      fr.z += fr.vz * dt;
      if (fr.y < 0.12) {
        fr.y = 0.12;
        fr.vy = Math.abs(fr.vy) * 0.46;
        fr.vx *= 0.78;
        fr.vz *= 0.78;
      }
      fr.ent.transform.setPosition(fr.x, fr.y, fr.z);
    }

    // Smash-Bros style dual-fighter midpoint tracking + separation-adaptive auto-zoom framing
    if (userZoomHoldTimer > 0) {
      userZoomHoldTimer = Math.max(0, userZoomHoldTimer - dt);
    }
    const midX = (fighterA.x + fighterB.x) * 0.5;
    const midZ = (fighterA.z + fighterB.z) * 0.5;
    const baseY = viewSize.isPortrait ? 0.88 : 1.05;
    const trackAlpha = 1 - Math.exp(-5.2 * dt);
    trackedCenter[0] += (midX - trackedCenter[0]) * trackAlpha;
    trackedCenter[1] += (baseY - trackedCenter[1]) * trackAlpha;
    trackedCenter[2] += (midZ - 0.12 - trackedCenter[2]) * trackAlpha;

    const sep3D = Math.hypot(fighterA.x - fighterB.x, fighterA.z - fighterB.z);
    const tanV = Math.tan(camera.fovY * 0.5);
    const tanH = tanV * Math.max(0.36, viewSize.aspect);
    const halfSpan = sep3D * 0.5 + (viewSize.isPortrait ? 1.58 : 1.85);
    const reqDist = Math.max(halfSpan / tanH, (halfSpan * 0.72 + 0.9) / tanV);
    const minBaseDist = viewSize.isPortrait ? 9.6 : 7.0;
    const autoGoalDist = Math.min(20.0, Math.max(minBaseDist, reqDist));

    if (userZoomHoldTimer <= 0 && activePointers.size < 2) {
      orbit.focusOn(trackedCenter, autoGoalDist, false);
    } else {
      orbit.focusOn(trackedCenter, undefined, false);
    }

    if (shakeTrauma > 0) {
      shakeTrauma = Math.max(0, shakeTrauma - dt * 2.4);
      const amt = shakeTrauma * shakeTrauma * 0.08;
      orbit.target[0] = trackedCenter[0] + (Math.random() - 0.5) * amt;
      orbit.target[1] = trackedCenter[1] + (Math.random() - 0.5) * amt;
      orbit.target[2] = trackedCenter[2];
    }

    orbit.update(dt);
    engine.update(dt);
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
    loadedMB: '9.2',
    totalMB: '9.2',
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
      pushHudUpdate();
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
    strikeNearestTree: (who) => commandTreeRaid(who === 'B' ? fighterB : fighterA),
    toggleAutoSpar: () => {
      autoSpar = !autoSpar;
      ui.syncAutoBtn(autoSpar);
      return autoSpar;
    },
    setPresetOutfit: (who, index) => {
      const f = who === 'B' ? fighterB : fighterA;
      const outfit = OUTFIT_PRESETS[index % OUTFIT_PRESETS.length];
      f.currentOutfit = outfit;
      applyOutfitToFighter(f.wardrobe, outfit);
      ui.onMoveBanner(`👕 ${f.displayName} 换上 ${outfit.label}`);
      return outfit;
    },
    generateNewOutfit: (who, seed) => {
      const f = who === 'B' ? fighterB : fighterA;
      const outfit = generateRandomOutfitSpec(seed);
      f.currentOutfit = outfit;
      applyOutfitToFighter(f.wardrobe, outfit);
      ui.onMoveBanner(`✨ 为 ${f.displayName} 实时织造 ${outfit.label}`);
      return outfit;
    },
  };

  window.__HAJIMI_BRAWL__ = api;
  ui.setStatus('Ready');
  return api;
}
