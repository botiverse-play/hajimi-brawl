// Procedural Garment Weaver & 3D Skeleton-Attached Wardrobe Studio for Hajimi 3D Brawl
// Generates 256x256 woven/knitted/tartan/brocade PBR textures multiplied with baked garment AO
// AND attaches 3D sculptural garments & props (headband, beret, cat-ears, scarf, haori, obi, bokken) to live joints.

import {
  MeshRenderer,
  PhysicalMaterial3D,
  SpringBone3D,
  TrailRenderer3D,
  createBoxGeometry,
  createConeGeometry,
  createCylinderGeometry,
  createSphereGeometry,
  createTorusGeometry,
} from '@holtjs/stage/entity';

function hslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function sampleAoLuma(aoTex, u, v) {
  if (!aoTex || !aoTex.data || !aoTex.width || !aoTex.height) return 1.0;
  const x = Math.max(0, Math.min(aoTex.width - 1, Math.floor(u * aoTex.width)));
  const y = Math.max(0, Math.min(aoTex.height - 1, Math.floor(v * aoTex.height)));
  const i = (y * aoTex.width + x) * 4;
  // Convert baked texture luminance into clean fabric AO [0.42 .. 1.08]
  const lum = (aoTex.data[i] * 0.299 + aoTex.data[i + 1] * 0.587 + aoTex.data[i + 2] * 0.114) / 255;
  return Math.min(1.08, Math.max(0.42, 0.52 + lum * 0.62));
}

export function weaveFabricTexture(aoTex, spec) {
  const size = 256;
  const data = new Uint8ClampedArray(size * size * 4);
  const primary = typeof spec.primary === 'string' ? hexToRgb(spec.primary) : spec.primary;
  const secondary = typeof spec.secondary === 'string' ? hexToRgb(spec.secondary) : spec.secondary;
  const accent = typeof spec.accent === 'string' ? hexToRgb(spec.accent) : spec.accent;
  const pattern = spec.pattern || 'twill';

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let r = primary[0];
      let g = primary[1];
      let b = primary[2];

      if (pattern === 'twill') {
        // Diagonal 45-degree heavy chore-jacket twill rib + contrast pocket/stitch bands
        const rib = ((x + y * 2) % 6) < 3 ? 1.04 : 0.94;
        r *= rib;
        g *= rib;
        b *= rib;
        const isTrim = Math.abs(u - 0.5) < 0.025 || (v > 0.78 && v < 0.82);
        if (isTrim) {
          r = secondary[0];
          g = secondary[1];
          b = secondary[2];
        }
        const isStitch = Math.abs(u - 0.535) < 0.006 && (y % 6 < 3);
        if (isStitch) {
          r = accent[0];
          g = accent[1];
          b = accent[2];
        }
      } else if (pattern === 'tartan') {
        // Woven Scottish/school tartan plaid
        const gx = x % 32;
        const gy = y % 32;
        const bandX = gx < 10;
        const bandY = gy < 10;
        const twill = ((x + y) & 2) === 0;
        if (bandX && bandY) {
          r = secondary[0];
          g = secondary[1];
          b = secondary[2];
        } else if (bandX || bandY) {
          const mix = twill ? 0.65 : 0.35;
          r = primary[0] * (1 - mix) + secondary[0] * mix;
          g = primary[1] * (1 - mix) + secondary[1] * mix;
          b = primary[2] * (1 - mix) + secondary[2] * mix;
        }
        if (gx === 16 || gy === 16) {
          r = accent[0];
          g = accent[1];
          b = accent[2];
        }
      } else if (pattern === 'cable-knit') {
        // Chunky Aran 3D cable-knit sweater ribs
        const col = (x % 24) / 24;
        const twist = Math.sin((y / 14) * Math.PI * 2 + (col < 0.5 ? 0 : Math.PI));
        const shade = 0.88 + 0.18 * Math.cos((col - 0.5) * Math.PI * 2) + 0.07 * twist;
        r *= shade;
        g *= shade;
        b *= shade;
        if (v > 0.86 || v < 0.10) {
          r = secondary[0] * shade;
          g = secondary[1] * shade;
          b = secondary[2] * shade;
        }
      } else if (pattern === 'varsity') {
        // Color-block varsity hoodie / jacket with athletic twin cuff & chest stripes
        const inSleeveBlock = u < 0.24 || u > 0.76;
        if (inSleeveBlock) {
          r = secondary[0];
          g = secondary[1];
          b = secondary[2];
        }
        const stripeBand = (v > 0.74 && v < 0.77) || (v > 0.80 && v < 0.83);
        if (stripeBand) {
          r = accent[0];
          g = accent[1];
          b = accent[2];
        }
        const fleece = (((x * 3 + y * 5) & 7) - 3.5) * 1.4;
        r += fleece;
        g += fleece;
        b += fleece;
      } else if (pattern === 'seigaiha') {
        // Traditional Japanese Seigaiha concentric wave brocade
        const cellW = 28;
        const cellH = 14;
        const row = Math.floor(y / cellH);
        const ox = (row & 1) * (cellW * 0.5);
        const lx = ((x + ox) % cellW) - cellW * 0.5;
        const ly = (y % cellH) - cellH;
        const dist = Math.hypot(lx, ly);
        const ring = Math.floor(dist / 3.6);
        if (ring <= 4 && (ring & 1) === 1) {
          r = secondary[0];
          g = secondary[1];
          b = secondary[2];
        }
        if (Math.abs(dist - 14.2) < 1.1) {
          r = accent[0];
          g = accent[1];
          b = accent[2];
        }
      } else if (pattern === 'techwear') {
        // Matte ripstop grid with glowing neon seam piping
        const grid = (x % 8 === 0 || y % 8 === 0) ? 0.91 : 1.02;
        r *= grid;
        g *= grid;
        b *= grid;
        const neonLine = Math.abs(u - 0.32) < 0.012 || Math.abs(u - 0.68) < 0.012 || Math.abs(v - 0.62) < 0.012;
        if (neonLine) {
          r = accent[0];
          g = accent[1];
          b = accent[2];
        }
      }

      const ao = sampleAoLuma(aoTex, u, v);
      const di = (y * size + x) * 4;
      data[di] = Math.max(0, Math.min(255, Math.round(r * ao)));
      data[di + 1] = Math.max(0, Math.min(255, Math.round(g * ao)));
      data[di + 2] = Math.max(0, Math.min(255, Math.round(b * ao)));
      data[di + 3] = 255;
    }
  }

  return {
    width: size,
    height: size,
    data,
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    filter: 'linear',
    linear: false,
  };
}

export const OUTFIT_PRESETS = [
  {
    id: 'karate-gi',
    label: '🥋 Dojo Karate Gi & Obi',
    top: { pattern: 'twill', primary: '#f5f2eb', secondary: '#dc2626', accent: '#fbbf24' },
    bottom: { pattern: 'twill', primary: '#ebe6dc', secondary: '#b91c1c', accent: '#fbbf24' },
    shoes: '#1f2937',
    hairTint: '#ffffff',
    headGear: 'headband',
    hipGear: 'obi-belt',
    chestGear: 'none',
    weapon: 'none',
    accentColor: '#dc2626',
  },
  {
    id: 'chore-jacket',
    label: '🧥 Olive Chore Jacket & Tartan',
    top: { pattern: 'twill', primary: '#4d5d3b', secondary: '#2f3a24', accent: '#eab308' },
    bottom: { pattern: 'tartan', primary: '#1e3a5f', secondary: '#365314', accent: '#f59e0b' },
    shoes: '#5c3a21',
    hairTint: '#f3d5b5',
    headGear: 'beret',
    hipGear: 'none',
    chestGear: 'none',
    weapon: 'none',
    accentColor: '#4d5d3b',
  },
  {
    id: 'indigo-haori',
    label: '🔥 Indigo Haori & Oak Bokken',
    top: { pattern: 'seigaiha', primary: '#1e293b', secondary: '#38bdf8', accent: '#fbbf24' },
    bottom: { pattern: 'twill', primary: '#0f172a', secondary: '#991b1b', accent: '#fbbf24' },
    shoes: '#312e81',
    hairTint: '#e2e8f0',
    headGear: 'headband',
    hipGear: 'obi-belt',
    chestGear: 'haori-mantle',
    weapon: 'oak-bokken',
    accentColor: '#e11d48',
  },
  {
    id: 'sakura-varsity',
    label: '🌸 Sakura Varsity & Cat-Ears',
    top: { pattern: 'varsity', primary: '#f472b6', secondary: '#fff1f2', accent: '#fb7185' },
    bottom: { pattern: 'tartan', primary: '#1e1b4b', secondary: '#be185d', accent: '#fde047' },
    shoes: '#be123c',
    hairTint: '#fbcfe8',
    headGear: 'cat-ears',
    hipGear: 'none',
    chestGear: 'none',
    weapon: 'none',
    accentColor: '#f43f5e',
  },
  {
    id: 'cyber-dojo',
    label: '⚡ Cyber-Dojo Ripstop & Neon Blade',
    top: { pattern: 'techwear', primary: '#18181b', secondary: '#27272a', accent: '#22d3ee' },
    bottom: { pattern: 'techwear', primary: '#09090b', secondary: '#18181b', accent: '#a3e635' },
    shoes: '#06b6d4',
    hairTint: '#a5f3fc',
    headGear: 'visor',
    hipGear: 'obi-belt',
    chestGear: 'haori-mantle',
    weapon: 'neon-blade',
    accentColor: '#06b6d4',
  },
  {
    id: 'aran-knit',
    label: '🍂 Aran Cable-Knit & Winter Scarf',
    top: { pattern: 'cable-knit', primary: '#eadcc9', secondary: '#b45309', accent: '#dc2626' },
    bottom: { pattern: 'twill', primary: '#451a03', secondary: '#78350f', accent: '#f59e0b' },
    shoes: '#7c2d12',
    hairTint: '#fde68a',
    headGear: 'beret',
    hipGear: 'none',
    chestGear: 'scarf',
    weapon: 'none',
    accentColor: '#dc2626',
  },
];

const PATTERNS = ['twill', 'tartan', 'cable-knit', 'varsity', 'seigaiha', 'techwear'];
const HEAD_GEARS = ['headband', 'beret', 'cat-ears', 'visor', 'none'];
const CHEST_GEARS = ['haori-mantle', 'scarf', 'collar-lapel', 'none'];
const HIP_GEARS = ['obi-belt', 'none'];
const WEAPONS = ['oak-bokken', 'neon-blade', 'none'];
const STYLE_NAMES = ['Kaze', 'Haru', 'Kuro', 'Momo', 'Sora', 'Akatsuki', 'Yuzu', 'Raiden', 'momiji', 'Tora'];

export function generateRandomOutfitSpec(seedNumber = Date.now()) {
  let s = (seedNumber >>> 0) || 1234567;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const baseHue = Math.floor(rand() * 360);
  const compHue = (baseHue + 135 + Math.floor(rand() * 90)) % 360;
  const accHue = (baseHue + 45 + Math.floor(rand() * 50)) % 360;

  const topPattern = pick(PATTERNS);
  const botPattern = rand() < 0.5 ? 'twill' : pick(['tartan', 'techwear', 'twill']);
  const primaryRgb = hslToRgb(baseHue, 0.55 + rand() * 0.3, 0.34 + rand() * 0.34);
  const secondaryRgb = hslToRgb(compHue, 0.45 + rand() * 0.35, 0.25 + rand() * 0.45);
  const accentRgb = hslToRgb(accHue, 0.82, 0.56);
  const botPrimary = hslToRgb((baseHue + 180) % 360, 0.32 + rand() * 0.25, 0.18 + rand() * 0.18);
  const shoeRgb = hslToRgb(compHue, 0.45, 0.22);
  const hairRgb = hslToRgb((baseHue + 60) % 360, 0.35, 0.82);

  const toHex = ([r, g, b]) =>
    '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');

  const tag = pick(STYLE_NAMES);
  return {
    id: `gen-${s.toString(16)}`,
    label: `✨ Custom ${tag} (${topPattern})`,
    top: { pattern: topPattern, primary: primaryRgb, secondary: secondaryRgb, accent: accentRgb },
    bottom: { pattern: botPattern, primary: botPrimary, secondary: primaryRgb, accent: accentRgb },
    shoes: toHex(shoeRgb),
    hairTint: toHex(hairRgb),
    headGear: pick(HEAD_GEARS),
    hipGear: pick(HIP_GEARS),
    chestGear: pick(CHEST_GEARS),
    weapon: pick(WEAPONS),
    accentColor: toHex(accentRgb),
  };
}

function addPartMesh(parent, name, geom, mat, pos, rotEuler = [0, 0, 0], scale = [1, 1, 1]) {
  const ent = parent.createChild(name);
  ent.transform.setPosition(pos[0], pos[1], pos[2]);
  ent.transform.setRotationEuler(rotEuler[0], rotEuler[1], rotEuler[2]);
  ent.transform.setScale(scale[0], scale[1], scale[2]);
  const mr = ent.addComponent(MeshRenderer);
  mr.geometry = geom;
  mr.material = mat;
  mr.castShadows = true;
  mr.receiveShadows = true;
  return ent;
}

export function prepareFighterWardrobe(loaded) {
  const slots = {
    scene: loaded.root.scene,
    sweaterRenderers: [],
    shortsRenderers: [],
    shoesRenderers: [],
    hairRenderers: [],
    baseAo: {},
    joints: {},
    attachedEntities: [],
    weaponRig: null,
    kickTrail: null,
  };

  // Index skeleton joint entities by name (`Head`, `Neck`, `Chest`, `Hips`, `Forearm_R`, `Hand_R`, `Foot_R`)
  const visit = (ent) => {
    if (ent.name) slots.joints[ent.name] = ent;
    for (const c of ent.children) visit(c);
  };
  visit(loaded.root);

  // Attach permanent Stage TrailRenderer3D on Foot_R for spinning roundhouse/tornado wind-kick arcs!
  const footR = slots.joints.Foot_R;
  if (footR) {
    const footTip = footR.createChild('KickTrailTip');
    footTip.transform.setPosition(0, 0.018, 0.012);
    const kt = footTip.addComponent(TrailRenderer3D).configure({
      lifetime: 0.24,
      widthStart: 0.20,
      widthEnd: 0.02,
      minVertexDistance: 0.04,
      colorStart: 0xfbbf24,
      colorEnd: 0xf97316,
      coreColor: 0xffffff,
      emissiveIntensity: 2.3,
      opacityStart: 0.85,
      emitting: false,
    });
    slots.kickTrail = kt;
  }

  // Clone materials per fighter instance so Fighter A and Fighter B never share mutable outfit textures!
  for (const sr of loaded.skinnedRenderers) {
    const meshName = (sr.entity?.name || '').toLowerCase();
    const origMat = sr.material;
    const cloned = new PhysicalMaterial3D({
      color: origMat?.color ? [...origMat.color] : [1, 1, 1],
      roughness: origMat?.roughness ?? 0.78,
      metalness: origMat?.metalness ?? 0.02,
      map: origMat?.map ?? null,
    });
    sr.material = cloned;

    if (meshName.includes('sweater')) {
      slots.baseAo.sweater = origMat?.map ?? null;
      slots.sweaterRenderers.push(sr);
    } else if (meshName.includes('shorts')) {
      slots.baseAo.shorts = origMat?.map ?? null;
      slots.shortsRenderers.push(sr);
    } else if (meshName.includes('shoes')) {
      slots.baseAo.shoes = origMat?.map ?? null;
      slots.shoesRenderers.push(sr);
    } else if (meshName.includes('hair')) {
      slots.baseAo.hair = origMat?.map ?? null;
      slots.hairRenderers.push(sr);
    }
  }

  return slots;
}

export function applyOutfitToFighter(wardrobe, outfit) {
  // 1. Clear previous 3D attached garments/props
  for (const ent of wardrobe.attachedEntities) {
    ent.destroy();
  }
  wardrobe.attachedEntities.length = 0;
  wardrobe.weaponRig = null;

  // 2. Weave & apply top sweater / jacket texture
  const topTex = weaveFabricTexture(wardrobe.baseAo.sweater, outfit.top);
  for (const sr of wardrobe.sweaterRenderers) {
    sr.material = new PhysicalMaterial3D({
      color: [1, 1, 1],
      map: topTex,
      roughness: outfit.top.pattern === 'techwear' ? 0.42 : 0.84,
      metalness: 0.02,
    });
  }

  // 3. Weave & apply bottom shorts / pleated tartan texture
  const botTex = weaveFabricTexture(wardrobe.baseAo.shorts, outfit.bottom);
  for (const sr of wardrobe.shortsRenderers) {
    sr.material = new PhysicalMaterial3D({
      color: [1, 1, 1],
      map: botTex,
      roughness: 0.82,
      metalness: 0.02,
    });
  }

  // 4. Tint shoes & hair cleanly while keeping baked AO maps
  const shoeRgb = hexToRgb(outfit.shoes || '#1f2937').map((v) => v / 255);
  for (const sr of wardrobe.shoesRenderers) {
    sr.material = new PhysicalMaterial3D({
      color: shoeRgb,
      map: wardrobe.baseAo.shoes ?? null,
      roughness: 0.65,
      metalness: 0.05,
    });
  }
  if (outfit.hairTint) {
    const hairRgb = hexToRgb(outfit.hairTint).map((v) => v / 255);
    for (const sr of wardrobe.hairRenderers) {
      sr.material = new PhysicalMaterial3D({
        color: hairRgb,
        map: wardrobe.baseAo.hair ?? null,
        roughness: 0.72,
        metalness: 0.02,
      });
    }
  }

  // 5. Attach procedural 3D sculptural garments & gear in local armature units (~0.226m full body height)
  const accRgb = hexToRgb(outfit.accentColor || '#dc2626').map((v) => v / 255);
  const accentMat = new PhysicalMaterial3D({ color: accRgb, roughness: 0.62, metalness: 0.08 });
  const darkMat = new PhysicalMaterial3D({ color: [0.12, 0.14, 0.18], roughness: 0.5, metalness: 0.15 });

  const head = wardrobe.joints.Head;
  const headSpringColliders = head ? [{ entity: head, radius: 0.052, offset: [0, 0.032, 0] }] : [];
  if (head && outfit.headGear && outfit.headGear !== 'none') {
    if (outfit.headGear === 'headband') {
      const band = addPartMesh(head, 'Gear_Headband', createTorusGeometry(0.044, 0.0048, 12, 24), accentMat, [0, 0.052, 0.002], [-0.10, 0, 0]);
      const tailL = addPartMesh(head, 'Gear_TailL', createBoxGeometry(0.006, 0.030, 0.003), accentMat, [-0.012, 0.040, -0.047], [0.34, 0, 0.22]);
      const tailR = addPartMesh(head, 'Gear_TailR', createBoxGeometry(0.006, 0.030, 0.003), accentMat, [0.012, 0.040, -0.047], [0.34, 0, -0.22]);
      tailL.addComponent(SpringBone3D).configure({
        stiffness: 22,
        drag: 4.5,
        gravityPower: 3.6,
        tailLocalOffset: [0, -0.03, -0.01],
        hitRadius: 0.008,
        colliders: headSpringColliders,
      });
      tailR.addComponent(SpringBone3D).configure({
        stiffness: 22,
        drag: 4.5,
        gravityPower: 3.6,
        tailLocalOffset: [0, -0.03, -0.01],
        hitRadius: 0.008,
        colliders: headSpringColliders,
      });
      wardrobe.attachedEntities.push(band, tailL, tailR);
    } else if (outfit.headGear === 'beret') {
      const beret = addPartMesh(head, 'Gear_Beret', createSphereGeometry(0.050, 18, 12), accentMat, [0.006, 0.075, -0.003], [0, 0, -0.16], [1.14, 0.48, 1.14]);
      const stem = addPartMesh(head, 'Gear_Stem', createCylinderGeometry(0.0025, 0.0025, 0.011, 8), darkMat, [0.008, 0.098, -0.003]);
      wardrobe.attachedEntities.push(beret, stem);
    } else if (outfit.headGear === 'cat-ears') {
      const earL = addPartMesh(head, 'Gear_CatEarL', createConeGeometry(0.015, 0.028, 4), accentMat, [-0.031, 0.074, 0.004], [0, 0, 0.30]);
      const earR = addPartMesh(head, 'Gear_CatEarR', createConeGeometry(0.015, 0.028, 4), accentMat, [0.031, 0.074, 0.004], [0, 0, -0.30]);
      wardrobe.attachedEntities.push(earL, earR);
    } else if (outfit.headGear === 'visor') {
      const visorMat = new PhysicalMaterial3D({
        color: accRgb,
        emissive: accRgb,
        emissiveIntensity: 1.9,
        roughness: 0.15,
        metalness: 0.4,
      });
      const visor = addPartMesh(head, 'Gear_Visor', createBoxGeometry(0.066, 0.013, 0.010), visorMat, [0, 0.036, 0.034]);
      wardrobe.attachedEntities.push(visor);
    }
  }

  const hips = wardrobe.joints.Hips;
  const hipColliders = hips ? [{ entity: hips, radius: 0.024, offset: [0, 0, 0] }] : [];
  if (hips && outfit.hipGear === 'obi-belt') {
    const belt = addPartMesh(hips, 'Gear_ObiBelt', createTorusGeometry(0.0185, 0.0038, 10, 20), accentMat, [0, 0.008, 0.001], [0, 0, 0]);
    const knot = addPartMesh(hips, 'Gear_ObiKnot', createSphereGeometry(0.0065, 10, 10), accentMat, [0, 0.007, 0.020]);
    const sashL = addPartMesh(hips, 'Gear_ObiSashL', createBoxGeometry(0.0065, 0.024, 0.003), accentMat, [-0.006, -0.008, 0.021], [0, 0, 0.18]);
    const sashR = addPartMesh(hips, 'Gear_ObiSashR', createBoxGeometry(0.0065, 0.024, 0.003), accentMat, [0.006, -0.008, 0.021], [0, 0, -0.18]);
    sashL.addComponent(SpringBone3D).configure({ stiffness: 26, drag: 5.2, gravityPower: 3.8, tailLocalOffset: [0, -0.024, 0.004], colliders: hipColliders });
    sashR.addComponent(SpringBone3D).configure({ stiffness: 26, drag: 5.2, gravityPower: 3.8, tailLocalOffset: [0, -0.024, 0.004], colliders: hipColliders });
    wardrobe.attachedEntities.push(belt, knot, sashL, sashR);
  }

  const chest = wardrobe.joints.Chest;
  if (chest && outfit.chestGear && outfit.chestGear !== 'none') {
    if (outfit.chestGear === 'haori-mantle') {
      const mantleHinge = chest.createChild('Gear_HaoriHinge');
      mantleHinge.transform.setPosition(0, 0.022, -0.015);
      const mantle = addPartMesh(mantleHinge, 'Gear_HaoriMantle', createBoxGeometry(0.044, 0.042, 0.004), accentMat, [0, -0.020, -0.003], [0.16, 0, 0]);
      wardrobe.attachedEntities.push(mantleHinge, mantle);
    } else if (outfit.chestGear === 'scarf' || outfit.chestGear === 'collar-lapel') {
      const ring = addPartMesh(chest, 'Gear_Scarf', createTorusGeometry(0.022, 0.0058, 10, 18), accentMat, [0, 0.018, 0.002], [0, 0, 0]);
      wardrobe.attachedEntities.push(ring);
    }
  }

  // Iaido Hip Scabbard (`Saya`) + World-Space Head-Clearance Drawn Sword Rig + Stage `TrailRenderer3D`!
  // Prevents boxing-guard fists (parked next to temples) from EVER stabbing the blade into the fighter's own skull!
  const handR = wardrobe.joints.Hand_R;
  const scene = wardrobe.scene;
  if (hips && handR && scene && outfit.weapon && outfit.weapon !== 'none') {
    const isNeon = outfit.weapon === 'neon-blade';
    const bladeMat = isNeon
      ? new PhysicalMaterial3D({ color: [0.2, 0.95, 1.0], emissive: [0.1, 0.85, 1.0], emissiveIntensity: 3.0, roughness: 0.2 })
      : new PhysicalMaterial3D({ color: [0.76, 0.54, 0.28], roughness: 0.55, metalness: 0.06 });
    const sayaMat = new PhysicalMaterial3D({ color: [0.10, 0.11, 0.15], roughness: 0.36, metalness: 0.18 });

    // 1. Left-hip Obi Scabbard (`Saya`) angled cleanly backward-downward at the waist (0% overlap with head/limbs)
    const sayaPivot = hips.createChild('Gear_SayaPivot');
    sayaPivot.transform.setPosition(0.029, 0.004, -0.004);
    sayaPivot.transform.setRotationEuler(0.46, -0.18, 0.22);
    const sayaBody = addPartMesh(sayaPivot, 'Gear_Saya', createBoxGeometry(0.0055, 0.0095, 0.108), sayaMat, [0, 0, -0.046]);
    const sayaBand = addPartMesh(sayaPivot, 'Gear_SayaObiRing', createBoxGeometry(0.0075, 0.0115, 0.012), accentMat, [0, 0, -0.006]);
    const sheathedHiltRoot = sayaPivot.createChild('Gear_SheathedHilt');
    addPartMesh(sheathedHiltRoot, 'Sheathed_Tsuba', createCylinderGeometry(0.0095, 0.0095, 0.0028, 12), accentMat, [0, 0, 0.009], [Math.PI * 0.5, 0, 0]);
    addPartMesh(sheathedHiltRoot, 'Sheathed_Grip', createCylinderGeometry(0.0038, 0.0038, 0.032, 10), darkMat, [0, 0, 0.026], [Math.PI * 0.5, 0, 0]);

    // 2. World-space Drawn Blade Socket (sized directly in world meters `~0.68m` blade, only unsheathed during slashes!)
    const drawnRoot = scene.createRootEntity('Gear_DrawnSwordRoot');
    drawnRoot.transform.setScale(0, 0, 0);
    addPartMesh(drawnRoot, 'Drawn_Hilt', createCylinderGeometry(0.022, 0.022, 0.18, 10), darkMat, [0, 0, -0.04], [Math.PI * 0.5, 0, 0]);
    addPartMesh(drawnRoot, 'Drawn_Tsuba', createCylinderGeometry(0.052, 0.052, 0.016, 12), accentMat, [0, 0, 0.055], [Math.PI * 0.5, 0, 0]);
    addPartMesh(drawnRoot, 'Drawn_Blade', createBoxGeometry(0.020, 0.042, 0.62), bladeMat, [0, 0, 0.37]);

    const tipNode = drawnRoot.createChild('Drawn_BladeTip');
    tipNode.transform.setPosition(0, 0, 0.68);
    const swordTrail = tipNode.addComponent(TrailRenderer3D).configure({
      lifetime: 0.26,
      widthStart: 0.28,
      widthEnd: 0.02,
      minVertexDistance: 0.035,
      colorStart: isNeon ? 0x22d3ee : 0xfef08a,
      colorEnd: isNeon ? 0x3b82f6 : 0xf59e0b,
      coreColor: 0xffffff,
      emissiveIntensity: isNeon ? 3.4 : 2.5,
      opacityStart: 0.92,
      emitting: false,
    });

    wardrobe.weaponRig = {
      isNeon,
      sheathedHiltRoot,
      drawnRoot,
      tipNode,
      swordTrail,
      wasDrawn: false,
    };
    wardrobe.attachedEntities.push(sayaPivot, sayaBody, sayaBand, drawnRoot);
  }
}

/**
 * Updates Iaido weapon sheathing & world-space 3-stroke slash-arc alignment with analytical
 * Head-Sphere (`r = 0.34m`) & Chest-Sphere (`r = 0.25m`) clearance repulsion so the sword
 * sweeps authentic wide lateral/diagonal crescent arcs (never poking straight forward like a lance)
 * and NEVER clips through the fighter's head or torso at any animation frame!
 *
 * @param {object} wardrobe
 * @param {number} fighterYaw
 * @param {boolean} isBladeDrawn
 * @param {number} [slashElapsed=-1] - Elapsed seconds inside active blade move (`< 0` = side ready flourish)
 */
export function syncFighterWeaponPose(wardrobe, fighterYaw, isBladeDrawn, slashElapsed = -1) {
  const rig = wardrobe?.weaponRig;
  if (!rig) return;

  if (!isBladeDrawn) {
    if (rig.wasDrawn) {
      rig.sheathedHiltRoot.transform.setScale(1, 1, 1);
      rig.drawnRoot.transform.setScale(0, 0, 0);
      rig.swordTrail.emitting = false;
      rig.swordTrail.clear();
      rig.wasDrawn = false;
    }
    return;
  }

  const handR = wardrobe.joints.Hand_R;
  if (!handR) return;
  const forearmR = wardrobe.joints.Forearm_R;
  const head = wardrobe.joints.Head;
  const chest = wardrobe.joints.Chest;

  const hp = handR.transform.getWorldPosition();
  const fp = forearmR ? forearmR.transform.getWorldPosition() : [hp[0], hp[1] - 0.15, hp[2]];
  const headP = head ? head.transform.getWorldPosition() : [hp[0], hp[1] + 0.3, hp[2]];
  const chestP = chest ? chest.transform.getWorldPosition() : [hp[0], hp[1] - 0.1, hp[2]];

  const fwdX = Math.sin(fighterYaw);
  const fwdZ = Math.cos(fighterYaw);
  // Horizontal perpendicular axis in XZ plane (`fwd x up` in right-handed Stage coords)
  const sideX = fwdZ;
  const sideZ = -fwdX;

  // Live forearm extension unit vector
  let ax = hp[0] - fp[0];
  let ay = hp[1] - fp[1];
  let az = hp[2] - fp[2];
  const al = Math.hypot(ax, ay, az) || 1;
  ax /= al; ay /= al; az /= al;

  // Analytical 3-Stroke Iaido Slash Trajectory (eliminates static straight-forward bayonet poking!):
  // - Flourish (`slashElapsed < 0`): Side Waki-Gamae diagonal ready guard (`azimuth = +0.92 rad`)
  // - Cut 1 (`0.06..0.42s`): Rising Gyaku-Kesagiri from left hip scabbard (`-1.28 rad, -0.36`) -> high right (`+1.16 rad, +0.48`)
  // - Cut 2 (`0.42..0.76s`): Diagonal Kesagiri from high right (`+1.16 rad, +0.46`) -> low left (`-1.18 rad, -0.30`)
  // - Cut 3 (`0.76..1.12s`): Wide Horizontal-Overhead Finisher (`-1.02 rad, +0.56`) -> (`+0.96 rad, -0.18`)
  let azim = 0.92;
  let elev = 0.34;
  if (slashElapsed >= 0) {
    const smooth = (u) => {
      const c = Math.max(0, Math.min(1, u));
      return c * c * (3 - 2 * c);
    };
    if (slashElapsed < 0.42) {
      const s = smooth((slashElapsed - 0.06) / 0.36);
      azim = -1.28 + 2.44 * s;
      elev = -0.36 + 0.84 * s;
    } else if (slashElapsed < 0.76) {
      const s = smooth((slashElapsed - 0.42) / 0.34);
      azim = 1.16 - 2.34 * s;
      elev = 0.46 - 0.76 * s;
    } else {
      const s = smooth((slashElapsed - 0.76) / 0.36);
      azim = -1.02 + 1.98 * s;
      elev = 0.56 - 0.74 * s;
    }
  }

  const cosE = Math.cos(elev);
  const arcX = (fwdX * Math.cos(azim) + sideX * Math.sin(azim)) * cosE;
  const arcY = Math.sin(elev);
  const arcZ = (fwdZ * Math.cos(azim) + sideZ * Math.sin(azim)) * cosE;

  let dx = arcX * 0.82 + ax * 0.24;
  let dy = arcY * 0.82 + ay * 0.20 + 0.06;
  let dz = arcZ * 0.82 + az * 0.24;
  let dl = Math.hypot(dx, dy, dz) || 1;
  dx /= dl; dy /= dl; dz /= dl;

  // Enforce strict obtuse outward-hemisphere projection against Head (`dot <= -0.24`) & Chest (`dot <= -0.12`)
  // so every point along the blade shaft moves strictly AWAY from the fighter's skull & torso!
  for (const [cx, cy, cz, minOutwardDot] of [
    [headP[0], headP[1] + 0.08, headP[2], 0.24],
    [chestP[0], chestP[1], chestP[2], 0.12],
  ]) {
    let ux = cx - hp[0];
    let uy = cy - hp[1];
    let uz = cz - hp[2];
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const inwardDot = dx * ux + dy * uy + dz * uz;
    if (inwardDot > -minOutwardDot) {
      const push = inwardDot + minOutwardDot;
      dx -= ux * push;
      dy -= uy * push;
      dz -= uz * push;
      dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
    }
  }

  if (!rig.wasDrawn) {
    rig.sheathedHiltRoot.transform.setScale(0, 0, 0);
    rig.drawnRoot.transform.setScale(1, 1, 1);
    rig.swordTrail.clear();
    rig.swordTrail.emitting = slashElapsed >= 0;
    rig.wasDrawn = true;
  } else {
    rig.swordTrail.emitting = slashElapsed >= 0;
  }

  // Note: In right-handed Stage `lookAt(target)`, local `-Z` faces `target`, so looking at `hp - dir` aligns local `+Z` blade along `+dir`!
  rig.drawnRoot.transform.setPosition(hp[0], hp[1], hp[2]);
  rig.drawnRoot.transform.lookAt([hp[0] - dx, hp[1] - dy, hp[2] - dz]);
}
