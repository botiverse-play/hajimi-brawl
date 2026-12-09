// Hajimi 3D Brawl — Interactive WebGPU 3D Chibi Mocap Sparring, Tree-Smashing & Procedural Wardrobe Demo
// Powered by @holtjs/stage (WebGPU PBR, GPU Skinning, Dual-Cascade Shadows, HitReaction3D, ProceduralTreeRenderer3D & ParticleSystem3D)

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
  createPlaneGeometry,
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

const MOVES = {
  punch: { clip: 'KOF_08_JabCrossCombo', label: 'Jab-Cross Combo', dmg: 11, duration: 1.55, knock: 1.9, limb: 'hand' },
  hook: { clip: 'KOF_09_HeavyHookKO', label: 'Heavy KO Hook', dmg: 16, duration: 1.65, knock: 2.8, limb: 'hand' },
  kick: { clip: 'KOF_06_KarateRoundhouse', label: 'Karate Roundhouse', dmg: 14, duration: 1.50, knock: 2.5, limb: 'foot' },
  sideKick: { clip: 'KOF_07_KarateSideKick', label: 'Karate Side Kick', dmg: 13, duration: 1.45, knock: 2.3, limb: 'foot' },
  highKick: { clip: 'KOF_10_FightingHighKick', label: 'High Snap Kick', dmg: 15, duration: 1.50, knock: 2.4, limb: 'foot' },
  tornado: { clip: 'KOF_01_WushuTornado360', label: 'Wushu Tornado 360°', dmg: 18, duration: 1.75, knock: 3.1, limb: 'foot' },
  whirlwind: { clip: 'KOF_04_Whirlwind720Spin', label: 'Whirlwind 720° Spin', dmg: 20, duration: 1.85, knock: 3.3, limb: 'foot' },
  sword: { clip: 'KOF_11_SwordSlashFlurry', label: 'Bokken Slash Flurry', dmg: 17, duration: 1.80, knock: 2.6, limb: 'hand' },
  super: { clip: 'KOF_00_SuperCombo_Reel', label: '5-Stage Super Finisher!', dmg: 26, duration: 2.60, knock: 3.8, limb: 'both' },
  roll: { clip: 'KOF_05_FlyingLeapRoll', label: 'Evasive Leap Roll', dmg: 8, duration: 1.30, knock: 1.5, limb: 'foot' },
};

const AI_MOVE_KEYS = ['punch', 'kick', 'hook', 'tornado', 'sideKick', 'highKick', 'whirlwind', 'sword', 'super'];

export async function bootHajimiBrawl(ui) {
  const canvas = ui.canvas;
  let isSwAdapter = false;
  if (navigator.gpu) {
    try {
      const ad = await navigator.gpu.requestAdapter();
      const info = ad?.info || {};
      const desc = `${info.vendor || ''} ${info.architecture || ''} ${info.device || ''} ${info.description || ''}`.toLowerCase();
      isSwAdapter = Boolean(ad?.isFallbackAdapter) || /swiftshader|llvmpipe|lavapipe|software/i.test(desc);
    } catch {}
  }
  const aspect = Math.max(1.2, Math.min(2.2, (window.innerWidth || 1280) / Math.max(1, window.innerHeight || 720)));
  const initH = isSwAdapter ? 540 : 720;
  const initW = Math.round(initH * aspect);
  canvas.width = initW;
  canvas.height = initH;

  const engine = await createEngine({
    width: initW,
    height: initH,
    msaaSamples: 1,
    allowSoftwareFallback: true,
  });

  const scene = engine.activeScene;
  scene.showGrid = false;
  scene.grid = false;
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

  // Camera + smooth OrbitControls3D
  const camEnt = scene.createRootEntity('ArenaCamera');
  camEnt.transform.setPosition(0, 2.65, 6.65);
  const camera = camEnt.addComponent(Camera);
  camera.fovY = (44 * Math.PI) / 180;
  camera.near = 0.1;
  camera.far = 120;
  camera.lookAtTarget = [0, 1.08, -0.55];

  const orbit = new OrbitControls3D({
    camera: camEnt,
    target: [0, 1.08, -0.55],
    minDistance: 2.6,
    maxDistance: 12.5,
    maxPolarAngle: Math.PI * 0.485,
  });
  if (typeof orbit.attach === 'function') {
    orbit.attach(canvas);
  } else if (typeof orbit.bindDomElement === 'function') {
    orbit.bindDomElement(canvas);
  }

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

  // Interactive Punchable / Kickable 3D Trees around the Dojo Perimeter!
  const barkMat = new PhysicalMaterial3D({ color: [0.38, 0.26, 0.18], roughness: 0.88, metalness: 0.02 });
  const treeSpecs = [
    { name: 'SakuraWest', species: 'sakura', x: -3.25, z: 0.55, scale: 0.92, leafColor: [0.98, 0.65, 0.78] },
    { name: 'OakEast', species: 'oak', x: 3.25, z: 0.55, scale: 0.95, leafColor: [0.34, 0.74, 0.32] },
    { name: 'SakuraNorthWest', species: 'sakura', x: -2.55, z: -2.75, scale: 0.88, leafColor: [0.99, 0.70, 0.82] },
    { name: 'BirchNorthEast', species: 'birch', x: 2.55, z: -2.75, scale: 0.92, leafColor: [0.95, 0.76, 0.24] },
    { name: 'PineBack', species: 'pine', x: -4.45, z: -1.65, scale: 1.05, leafColor: [0.22, 0.55, 0.34] },
  ];

  const trees = treeSpecs.map((ts, idx) => {
    const pivot = scene.createRootEntity(`TreePivot_${ts.name}`);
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

  // Particle Systems:
  // 1) Golden/Crimson Combat Hit-Sparks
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

  // 2) Sakura Petals & Emerald Leaves Falling When Trees Are Struck!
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

  // 3) Wood Splinters & Bark Chips on Tree Impact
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

  // Bouncing Golden Dojo Apples knocked out of trees!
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

  // Load cozy28_combat_stage.glb once and instantiate BOTH Chibi Fighters!
  ui.setStatus('Loading Chibi Mocap Fighter (.glb, 12 optical combat clips)…');
  const resp = await fetch('./assets/cozy28_combat_stage.glb');
  if (!resp.ok) throw new Error(`Failed to fetch cozy28_combat_stage.glb: HTTP ${resp.status}`);
  const glbBytes = new Uint8Array(await resp.arrayBuffer());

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

  const fighterA = await spawnFighter('A', 'Hajimi A (Player / Auto)', -1.05, 0.25, Math.PI * 0.5, OUTFIT_PRESETS[2]);
  const fighterB = await spawnFighter('B', 'Hajimi B (Dojo Rival)', 1.05, 0.25, -Math.PI * 0.5, OUTFIT_PRESETS[1]);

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
    // Small forward lunge impulse
    fighter.vx += Math.sin(fighter.yaw) * 1.65;
    fighter.vz += Math.cos(fighter.yaw) * 1.65;
    ui.onMoveBanner(`${fighter.displayName}: ${spec.label}`);
  }

  function strikeTree(tree, attacker, impactStrength = 1.0) {
    if (tree.hitCooldown > 0) return;
    tree.hitCooldown = 0.42;
    tree.hitCount++;
    treeHitsTotal++;

    const dx = tree.x - attacker.x;
    const dz = tree.z - attacker.z;
    const len = Math.hypot(dx, dz) || 1;
    // Damped angular impulse tilts trunk away from kick/punch!
    tree.velZ -= (dx / len) * 4.2 * impactStrength;
    tree.velX += (dz / len) * 4.2 * impactStrength;

    // Burst fluttering petals/leaves from canopy + bark wood chips at trunk + 2 bouncing apples!
    petalPs.startColor = [...tree.leafColor, 1.0];
    petalPs.burst(48, [tree.x, 2.15, tree.z]);
    woodPs.burst(20, [tree.x - (dx / len) * 0.28, 0.95, tree.z - (dz / len) * 0.28]);
    sparkPs.burst(18, [tree.x - (dx / len) * 0.30, 1.0, tree.z - (dz / len) * 0.30]);
    spawnTreeFruit(tree.x, tree.z);
    spawnTreeFruit(tree.x, tree.z);

    shakeTrauma = Math.min(1.0, shakeTrauma + 0.38);
    ui.onMoveBanner(`🌲 ${attacker.displayName} smashed ${tree.name}! (Leaves & Apples ×${treeHitsTotal})`);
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

  // Keyboard state for direct manual play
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
      // Active hit window [0.22s .. 1.05s]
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
            ui.onMoveBanner(`🏆 KO! ${f.displayName} wins round! Resetting HP…`);
            opp.hp = opp.maxHp;
            f.hp = Math.min(f.maxHp, f.hp + 35);
          }
        }

        // Check tree strikes whenever attacking near any tree!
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

    // Movement & Steering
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
          // Subtle lateral footwork circle
          const side = f.id === 'A' ? 1 : -1;
          f.vx += (-dz / dist) * side * 2.2 * dt;
          f.vz += (dx / dist) * side * 2.2 * dt;
        }

        if (f.aiDecisionTimer <= 0 && !f.activeMove) {
          // Every ~5th action, dash to kick a nearby orchard tree!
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

    // Integrate velocity & clamp to Dojo + Orchard ring
    f.x += f.vx * dt;
    f.z += f.vz * dt;
    f.vx *= Math.exp(-6.5 * dt);
    f.vz *= Math.exp(-6.5 * dt);

    // Character-character soft capsule separation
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

    // Keep armature centered inside anchor even when spin/leap clips translate root bone slightly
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

    // Step damped spring-pendulum tree shudder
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

    // Step bouncing knocked-down apples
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

    // Camera impact trauma shake
    if (shakeTrauma > 0) {
      shakeTrauma = Math.max(0, shakeTrauma - dt * 2.4);
      const amt = shakeTrauma * shakeTrauma * 0.08;
      orbit.target = [
        (Math.random() - 0.5) * amt,
        1.08 + (Math.random() - 0.5) * amt,
        -0.55,
      ];
    }

    if (typeof orbit.update === 'function') orbit.update(dt);
    engine.update(dt);
  }

  // Setup zero-copy hardware WebGPU swapchain when on real GPU (skip on SwiftShader Linux VMs without SharedImage interop)
  let useZeroCopySwapchain = false;
  let wgpuCanvas = null;
  if (!engine.isSoftwareFallback && !isSwAdapter && navigator.gpu && canvas.parentNode) {
    try {
      const wc = document.createElement('canvas');
      wc.width = canvas.width;
      wc.height = canvas.height;
      wc.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;display:block;pointer-events:none;';
      canvas.parentNode.insertBefore(wc, canvas);
      engine.update(0.016);
      engine.renderToCanvas(wc);
      const probe = document.createElement('canvas');
      probe.width = 4;
      probe.height = 4;
      const pctx = probe.getContext('2d');
      pctx.drawImage(wc, 0, 0, 4, 4);
      const d = pctx.getImageData(0, 0, 4, 4).data;
      let ok = false;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 0 && (d[i] < 252 || d[i + 1] < 252 || d[i + 2] < 252)) { ok = true; break; }
      }
      if (ok) {
        useZeroCopySwapchain = true;
        wgpuCanvas = wc;
        canvas.style.opacity = '0';
      } else {
        wc.remove();
      }
    } catch {
      useZeroCopySwapchain = false;
    }
  }

  window.__FRAMES_RENDERED__ = 0;
  const ctx2d = useZeroCopySwapchain ? null : canvas.getContext('2d');

  let lastTs = performance.now();
  let readbackBusy = false;
  let manualStepping = false;

  async function renderReadbackToCanvas() {
    const rgba = await engine.renderFrameAsync();
    if (ctx2d && rgba) {
      const ew = engine.width || initW;
      const eh = engine.height || initH;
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
    ui.updateHud({
      fighterA,
      fighterB,
      treeHitsTotal,
      koCountA,
      koCountB,
      backend: engine.isSoftwareFallback ? 'Canvas2D Fallback' : 'WebGPU PBR',
      autoSpar,
    });
  }

  function frame(now) {
    if (manualStepping) return;
    const dt = Math.max(0.001, (now - lastTs) / 1000);
    lastTs = now;
    if (useZeroCopySwapchain && wgpuCanvas) {
      stepWorld(dt);
      engine.renderToCanvas(wgpuCanvas);
      window.__FRAMES_RENDERED__++;
      ui.updateHud({
        fighterA,
        fighterB,
        treeHitsTotal,
        koCountA,
        koCountB,
        backend: engine.isSoftwareFallback ? 'Canvas2D Fallback' : 'WebGPU PBR',
        autoSpar,
      });
    } else if (!readbackBusy) {
      readbackBusy = true;
      stepWorld(dt);
      renderReadbackToCanvas()
        .then(() => { readbackBusy = false; })
        .catch((e) => { console.error(e); readbackBusy = false; });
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
      if (useZeroCopySwapchain && wgpuCanvas) {
        engine.renderToCanvas(wgpuCanvas);
        window.__FRAMES_RENDERED__++;
        ui.updateHud({
          fighterA,
          fighterB,
          treeHitsTotal,
          koCountA,
          koCountB,
          backend: engine.isSoftwareFallback ? 'Canvas2D Fallback' : 'WebGPU PBR',
          autoSpar,
        });
      } else {
        await renderReadbackToCanvas();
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
      ui.onMoveBanner(`👕 ${f.displayName} equipped ${outfit.label}`);
      return outfit;
    },
    generateNewOutfit: (who, seed) => {
      const f = who === 'B' ? fighterB : fighterA;
      const outfit = generateRandomOutfitSpec(seed);
      f.currentOutfit = outfit;
      applyOutfitToFighter(f.wardrobe, outfit);
      ui.onMoveBanner(`✨ Tailored ${outfit.label} for ${f.displayName}!`);
      return outfit;
    },
  };

  window.__HAJIMI_BRAWL__ = api;
  ui.setStatus('Ready');
  return api;
}
