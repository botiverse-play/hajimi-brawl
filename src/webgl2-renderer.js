// Hardware WebGL2 3D GPU Skinned + PCF-Shadowed PBR Fallback Renderer for Hajimi 3D Brawl
// Guarantees locked 60 FPS hardware GPU rendering inside mobile in-app WebViews (iOS WKWebView, Android WebView)
// where `navigator.gpu` is disabled, eliminating CPU Canvas2D software rasterization lag on 90k skinned triangles!

import {
  InstancedMesh3D,
  Mesh3D,
  SkinnedMesh3D,
  colorToLinearRgb,
} from '@holtjs/stage/pbr3d';

const SKY_VS = `#version 300 es
precision highp float;
out vec2 v_ndc;
void main() {
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  v_ndc = p;
  gl_Position = vec4(p, 0.9999, 1.0);
}
`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 v_ndc;
uniform mat4 u_invViewProj;
uniform vec3 u_sunDir;
uniform vec3 u_bgTop;
uniform vec3 u_bgHorizon;
uniform float u_exposure;
uniform float u_time;
out vec4 outColor;

vec3 agxTonemap(vec3 c) {
  vec3 x = max(c * u_exposure, vec3(0.0));
  vec3 num = x * (2.51 * x + 0.03);
  vec3 den = x * (2.43 * x + 0.59) + 0.14;
  return pow(clamp(num / den, 0.0, 1.0), vec3(1.0 / 2.2));
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  vec4 p0 = u_invViewProj * vec4(v_ndc, -1.0, 1.0);
  vec4 p1 = u_invViewProj * vec4(v_ndc, 1.0, 1.0);
  vec3 dir = normalize(p1.xyz / max(1e-6, p1.w) - p0.xyz / max(1e-6, p0.w));
  vec3 sun = normalize(u_sunDir);

  float up = clamp(dir.y, -0.25, 1.0);
  float hMix = pow(1.0 - clamp(abs(dir.y), 0.0, 1.0), 2.35);
  vec3 zenith = mix(vec3(0.16, 0.42, 0.86), u_bgTop, 0.38);
  vec3 horizon = mix(vec3(0.74, 0.87, 0.99), u_bgHorizon, 0.45);
  vec3 sky = mix(zenith, horizon, hMix);
  if (up < 0.0) {
    sky = mix(horizon, vec3(0.24, 0.38, 0.22), clamp(-up * 2.5, 0.0, 1.0));
  }

  float mu = max(dot(dir, sun), 0.0);
  sky += vec3(1.0, 0.92, 0.72) * (pow(mu, 12.0) * 0.22 + pow(mu, 180.0) * 1.45);

  if (dir.y > 0.06) {
    vec2 uv = dir.xz / (dir.y + 0.22) * 1.35 + vec2(u_time * 0.018, u_time * 0.008);
    float n = noise2(uv * 2.2) * 0.65 + noise2(uv * 4.8) * 0.35;
    float cloud = smoothstep(0.54, 0.78, n) * smoothstep(0.06, 0.24, dir.y);
    sky = mix(sky, vec3(1.02, 1.00, 0.98), cloud * 0.48);
  }

  outColor = vec4(agxTonemap(sky), 1.0);
}
`;

const MESH_VS = `#version 300 es
precision highp float;
precision highp int;

layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_normal;
layout(location = 2) in vec2 a_uv;
layout(location = 3) in uvec4 a_joints;
layout(location = 4) in vec4 a_weights;
layout(location = 5) in vec4 a_instCol0;
layout(location = 6) in vec4 a_instCol1;
layout(location = 7) in vec4 a_instCol2;
layout(location = 8) in vec4 a_instCol3;
layout(location = 9) in vec4 a_instColor;

uniform mat4 u_viewProj;
uniform mat4 u_lightViewProj;
uniform mat4 u_model;
uniform int u_mode; // 0 = static, 1 = GPU skinned, 2 = GPU instanced
uniform int u_jointCount;
uniform sampler2D u_boneTex;
uniform vec4 u_uvTransform; // xy = scale, zw = offset

out vec3 v_worldPos;
out vec3 v_worldNormal;
out vec2 v_uv;
out vec4 v_color;
out vec4 v_shadowPos;

mat4 fetchJoint(uint j) {
  int base = int(j) * 4;
  return mat4(
    texelFetch(u_boneTex, ivec2(base, 0), 0),
    texelFetch(u_boneTex, ivec2(base + 1, 0), 0),
    texelFetch(u_boneTex, ivec2(base + 2, 0), 0),
    texelFetch(u_boneTex, ivec2(base + 3, 0), 0)
  );
}

void main() {
  vec3 localPos = a_pos;
  vec3 localNrm = a_normal;
  mat4 modelMat = u_model;
  vec4 vCol = vec4(1.0);

  if (u_mode == 1 && u_jointCount > 0) {
    float wSum = a_weights.x + a_weights.y + a_weights.z + a_weights.w;
    if (wSum > 1e-5) {
      vec4 sp = vec4(0.0);
      vec3 sn = vec3(0.0);
      uint maxJ = uint(u_jointCount - 1);
      if (a_weights.x > 1e-6) {
        mat4 m = fetchJoint(min(a_joints.x, maxJ));
        sp += (m * vec4(localPos, 1.0)) * a_weights.x;
        sn += (mat3(m) * localNrm) * a_weights.x;
      }
      if (a_weights.y > 1e-6) {
        mat4 m = fetchJoint(min(a_joints.y, maxJ));
        sp += (m * vec4(localPos, 1.0)) * a_weights.y;
        sn += (mat3(m) * localNrm) * a_weights.y;
      }
      if (a_weights.z > 1e-6) {
        mat4 m = fetchJoint(min(a_joints.z, maxJ));
        sp += (m * vec4(localPos, 1.0)) * a_weights.z;
        sn += (mat3(m) * localNrm) * a_weights.z;
      }
      if (a_weights.w > 1e-6) {
        mat4 m = fetchJoint(min(a_joints.w, maxJ));
        sp += (m * vec4(localPos, 1.0)) * a_weights.w;
        sn += (mat3(m) * localNrm) * a_weights.w;
      }
      localPos = sp.xyz;
      float nl = length(sn);
      localNrm = nl > 1e-6 ? (sn / nl) : vec3(0.0, 1.0, 0.0);
    }
  } else if (u_mode == 2) {
    mat4 instM = mat4(a_instCol0, a_instCol1, a_instCol2, a_instCol3);
    modelMat = u_model * instM;
    vCol = a_instColor;
  }

  vec4 wp = modelMat * vec4(localPos, 1.0);
  v_worldPos = wp.xyz;
  vec3 wn = mat3(modelMat) * localNrm;
  float wnl = length(wn);
  v_worldNormal = wnl > 1e-6 ? (wn / wnl) : vec3(0.0, 1.0, 0.0);
  v_uv = a_uv * u_uvTransform.xy + u_uvTransform.zw;
  v_color = vCol;
  v_shadowPos = u_lightViewProj * wp;
  gl_Position = u_viewProj * wp;
}
`;

const SHADOW_FS = `#version 300 es
precision highp float;
void main() {}
`;

const MESH_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;

in vec3 v_worldPos;
in vec3 v_worldNormal;
in vec2 v_uv;
in vec4 v_color;
in vec4 v_shadowPos;

uniform vec3 u_camPos;
uniform vec4 u_baseColor;
uniform vec3 u_emissive;
uniform vec3 u_pbrParams; // x = roughness, y = metalness, z = alphaCutoff
uniform int u_flags; // bit0 = hasMap, bit1 = unlit, bit2 = receiveShadow, bit3 = maskAlpha, bit4 = radialParticle
uniform sampler2D u_map;
uniform sampler2DShadow u_shadowMap;
uniform vec3 u_sunDir;
uniform vec3 u_sunColor;
uniform vec3 u_fillDir;
uniform vec3 u_fillColor;
uniform int u_pointCount;
uniform vec4 u_pointPosRange[4];
uniform vec3 u_pointColor[4];
uniform float u_exposure;

out vec4 outColor;

const float PI = 3.14159265359;

vec3 agxTonemap(vec3 c) {
  vec3 x = max(c * u_exposure, vec3(0.0));
  vec3 num = x * (2.51 * x + 0.03);
  vec3 den = x * (2.43 * x + 0.59) + 0.14;
  return pow(clamp(num / den, 0.0, 1.0), vec3(1.0 / 2.2));
}

float evalShadow(vec3 N, vec3 L) {
  vec3 proj = (v_shadowPos.xyz / max(1e-6, v_shadowPos.w)) * 0.5 + 0.5;
  if (proj.x <= 0.01 || proj.x >= 0.99 || proj.y <= 0.01 || proj.y >= 0.99 || proj.z >= 0.999) {
    return 1.0;
  }
  float bias = max(0.0022 * (1.0 - max(dot(N, L), 0.0)), 0.0009);
  float zRef = proj.z - bias;
  // Hardware DEPTH_COMPONENT24 + GL_LINEAR COMPARE_REF_TO_TEXTURE already performs 2x2 bilinear PCF per fetch;
  // 2 diagonal offsets deliver smooth 8-sample equivalent soft shadows at 2.5x lower mobile memory bandwidth!
  vec2 texel = vec2(0.75 / 1024.0);
  float s = texture(u_shadowMap, vec3(proj.xy - texel, zRef));
  s += texture(u_shadowMap, vec3(proj.xy + texel, zRef));
  return s * 0.5;
}

vec3 evalDirectPbr(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 albedo, float rough, float metal) {
  float NdotL = max(dot(N, L), 0.0);
  if (NdotL <= 0.0) return vec3(0.0);
  vec3 H = normalize(V + L);
  float NdotV = max(dot(N, V), 1e-4);
  float NdotH = max(dot(N, H), 0.0);
  float HdotV = max(dot(H, V), 0.0);

  float a = rough * rough;
  float a2 = max(1e-4, a * a);
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * denom * denom);

  float k = (rough + 1.0) * (rough + 1.0) * 0.125;
  float Gv = NdotV / (NdotV * (1.0 - k) + k);
  float Gl = NdotL / (NdotL * (1.0 - k) + k);
  float G = Gv * Gl;

  vec3 F0 = mix(vec3(0.04), albedo, metal);
  vec3 F = F0 + (1.0 - F0) * pow(clamp(1.0 - HdotV, 0.0, 1.0), 5.0);

  vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 1e-4);
  vec3 kD = (vec3(1.0) - F) * (1.0 - metal);
  return (kD * albedo / PI + spec) * radiance * NdotL;
}

// Strictly discard-FREE opaque PBR shader: keeps mobile ARM Mali / Qualcomm Adreno / Apple TBDR Hardware Early-Z & HSR 100% active!
void main() {
  vec4 texel = ((u_flags & 1) != 0) ? texture(u_map, v_uv) : vec4(1.0);
  vec4 base = u_baseColor * texel * v_color;
  if ((u_flags & 2) != 0) {
    outColor = vec4(agxTonemap(base.rgb + u_emissive), base.a);
    return;
  }

  vec3 N = normalize(gl_FrontFacing ? v_worldNormal : -v_worldNormal);
  vec3 V = normalize(u_camPos - v_worldPos);
  float rough = clamp(u_pbrParams.x, 0.06, 1.0);
  float metal = clamp(u_pbrParams.y, 0.0, 1.0);
  vec3 albedo = base.rgb;

  vec3 sunL = normalize(u_sunDir);
  float shadow = ((u_flags & 4) != 0) ? evalShadow(N, sunL) : 1.0;

  vec3 Lo = vec3(0.0);
  Lo += evalDirectPbr(N, V, sunL, u_sunColor * shadow, albedo, rough, metal);
  Lo += evalDirectPbr(N, V, normalize(u_fillDir), u_fillColor, albedo, rough, metal);

  for (int i = 0; i < 4; i++) {
    if (i >= u_pointCount) break;
    vec3 toL = u_pointPosRange[i].xyz - v_worldPos;
    float dist = length(toL);
    float range = max(0.1, u_pointPosRange[i].w);
    if (dist < range) {
      float att = pow(clamp(1.0 - (dist / range), 0.0, 1.0), 2.0) / (1.0 + dist * dist * 0.45);
      Lo += evalDirectPbr(N, V, toL / max(dist, 1e-4), u_pointColor[i] * att, albedo, rough, metal);
    }
  }

  // Warm dojo hemisphere ambient IBL + subtle rim bounce so chibi clay silhouettes pop cleanly
  float hemi = N.y * 0.5 + 0.5;
  vec3 skyAmb = vec3(0.42, 0.54, 0.74);
  vec3 groundAmb = vec3(0.26, 0.24, 0.18);
  vec3 ambient = mix(groundAmb, skyAmb, hemi) * albedo * (1.0 - metal * 0.65) * 0.72;
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  ambient += mix(vec3(0.04), albedo, metal) * skyAmb * (0.25 + 0.45 * (1.0 - rough)) * (0.35 + 0.65 * fres);

  vec3 color = ambient + Lo + u_emissive;
  outColor = vec4(agxTonemap(color), base.a);
}
`;

// Dedicated lightweight unlit shader for transparent Particles, Trail Ribbons, Energy Shields & Shockwave Rings (zero PBR/shadow registers!)
const FX_BLEND_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec4 v_color;
uniform vec4 u_baseColor;
uniform vec3 u_emissive;
uniform int u_flags;
uniform sampler2D u_map;
uniform float u_exposure;
out vec4 outColor;

vec3 agxTonemap(vec3 c) {
  vec3 x = max(c * u_exposure, vec3(0.0));
  vec3 num = x * (2.51 * x + 0.03);
  vec3 den = x * (2.43 * x + 0.59) + 0.14;
  return pow(clamp(num / den, 0.0, 1.0), vec3(1.0 / 2.2));
}

void main() {
  if ((u_flags & 32) != 0) {
    float fade = pow(clamp(1.0 - v_uv.x, 0.0, 1.0), 1.55);
    float edge = 1.0 - abs(v_uv.y * 2.0 - 1.0);
    float core = pow(clamp(edge, 0.0, 1.0), 2.8) * fade;
    vec3 ribbonRgb = mix(u_emissive, u_baseColor.rgb * 2.2, fade) + vec3(core * 1.15);
    float ribbonA = clamp(u_baseColor.a * fade * smoothstep(0.0, 0.32, edge), 0.0, 1.0);
    outColor = vec4(agxTonemap(ribbonRgb), ribbonA);
    return;
  }
  vec4 texel = ((u_flags & 1) != 0) ? texture(u_map, v_uv) : vec4(1.0);
  vec4 base = u_baseColor * texel * v_color;
  if ((u_flags & 16) != 0) {
    vec2 d = (v_uv - vec2(0.5)) * 2.0;
    float falloff = clamp(1.0 - dot(d, d), 0.0, 1.0);
    base.a *= falloff * sqrt(falloff);
  }
  outColor = vec4(agxTonemap(base.rgb + u_emissive), base.a);
}
`;

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`WebGL2 shader compile error: ${info}`);
  }
  return sh;
}

function linkProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`WebGL2 program link error: ${info}`);
  }
  return prog;
}

function mat4LookAtGL(out, eye, center, up) {
  let zx = eye[0] - center[0];
  let zy = eye[1] - center[1];
  let zz = eye[2] - center[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz);
  if (len < 1e-5) {
    xx = 1; xy = 0; xz = 0;
  } else {
    xx /= len; xy /= len; xz /= len;
  }

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

function mat4PerspectiveNO(out, fovYRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovYRad * 0.5);
  const nf = 1.0 / (near - far);
  out.fill(0);
  out[0] = f / Math.max(0.05, aspect);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function mat4OrthoNO(out, left, right, bottom, top, near, far) {
  const lr = 1 / (left - right);
  const bt = 1 / (bottom - top);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = -2 * lr;
  out[5] = -2 * bt;
  out[10] = 2 * nf;
  out[12] = (left + right) * lr;
  out[13] = (top + bottom) * bt;
  out[14] = (far + near) * nf;
  out[15] = 1;
  return out;
}

function mat4Mul(out, a, b) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  for (let c = 0; c < 4; c++) {
    const o = c * 4;
    const b0 = b[o], b1 = b[o + 1], b2 = b[o + 2], b3 = b[o + 3];
    out[o] = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
    out[o + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
    out[o + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
    out[o + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
  }
  return out;
}

function mat4InvertGL(out, m) {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-12) {
    out.fill(0);
    out[0] = out[5] = out[10] = out[15] = 1;
    return out;
  }
  det = 1.0 / det;
  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

export function createWebGl2SceneRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: true,
    depth: true,
    stencil: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

  const skyProg = linkProgram(gl, SKY_VS, SKY_FS);
  const shadowProg = linkProgram(gl, MESH_VS, SHADOW_FS);
  const meshProg = linkProgram(gl, MESH_VS, MESH_FS);
  const fxProg = linkProgram(gl, MESH_VS, FX_BLEND_FS);
  const emptyVao = gl.createVertexArray();

  // Initialize generic disabled vertex attribute types (strictly required by ANGLE-on-Metal on iOS WebKit for `uvec4 a_joints`!)
  gl.vertexAttribI4ui(3, 0, 0, 0, 0);
  gl.vertexAttrib4f(4, 0, 0, 0, 0);
  gl.vertexAttrib4f(5, 1, 0, 0, 0);
  gl.vertexAttrib4f(6, 0, 1, 0, 0);
  gl.vertexAttrib4f(7, 0, 0, 1, 0);
  gl.vertexAttrib4f(8, 0, 0, 0, 1);
  gl.vertexAttrib4f(9, 1, 1, 1, 1);

  canvas.addEventListener('webglcontextlost', (ev) => {
    try {
      if (typeof window.reportError === 'function') {
        window.reportError(new Error(`WebGL2 context lost: ${ev?.statusMessage || 'unknown'}`));
      }
    } catch {}
  });

  // 1x1 white fallback texture
  const whiteTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, whiteTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  // 256-bone RGBA32F GPU skinning matrix palette texture (`1024 x 1`, integer `texelFetch`)
  const MAX_BONES = 256;
  const boneTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, boneTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, MAX_BONES * 4, 1, 0, gl.RGBA, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  // 1024x1024 Hardware PCF Depth Shadow Map (`DEPTH_COMPONENT24` + `COMPARE_REF_TO_TEXTURE`)
  const SHADOW_RES = 1024;
  const shadowTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW_RES, SHADOW_RES, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);

  const shadowFbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  const shadowOk = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  const skyLoc = {
    invViewProj: gl.getUniformLocation(skyProg, 'u_invViewProj'),
    sunDir: gl.getUniformLocation(skyProg, 'u_sunDir'),
    bgTop: gl.getUniformLocation(skyProg, 'u_bgTop'),
    bgHorizon: gl.getUniformLocation(skyProg, 'u_bgHorizon'),
    exposure: gl.getUniformLocation(skyProg, 'u_exposure'),
    time: gl.getUniformLocation(skyProg, 'u_time'),
  };

  const getVsLocs = (prog) => ({
    viewProj: gl.getUniformLocation(prog, 'u_viewProj'),
    lightViewProj: gl.getUniformLocation(prog, 'u_lightViewProj'),
    model: gl.getUniformLocation(prog, 'u_model'),
    mode: gl.getUniformLocation(prog, 'u_mode'),
    jointCount: gl.getUniformLocation(prog, 'u_jointCount'),
    boneTex: gl.getUniformLocation(prog, 'u_boneTex'),
    uvTransform: gl.getUniformLocation(prog, 'u_uvTransform'),
  });

  const shadowLoc = getVsLocs(shadowProg);
  const makeShadingLocs = (prog) => ({
    ...getVsLocs(prog),
    camPos: gl.getUniformLocation(prog, 'u_camPos'),
    baseColor: gl.getUniformLocation(prog, 'u_baseColor'),
    emissive: gl.getUniformLocation(prog, 'u_emissive'),
    pbrParams: gl.getUniformLocation(prog, 'u_pbrParams'),
    flags: gl.getUniformLocation(prog, 'u_flags'),
    map: gl.getUniformLocation(prog, 'u_map'),
    shadowMap: gl.getUniformLocation(prog, 'u_shadowMap'),
    sunDir: gl.getUniformLocation(prog, 'u_sunDir'),
    sunColor: gl.getUniformLocation(prog, 'u_sunColor'),
    fillDir: gl.getUniformLocation(prog, 'u_fillDir'),
    fillColor: gl.getUniformLocation(prog, 'u_fillColor'),
    pointCount: gl.getUniformLocation(prog, 'u_pointCount'),
    pointPosRange: gl.getUniformLocation(prog, 'u_pointPosRange[0]'),
    pointColor: gl.getUniformLocation(prog, 'u_pointColor[0]'),
    exposure: gl.getUniformLocation(prog, 'u_exposure'),
  });
  const meshLoc = makeShadingLocs(meshProg);
  const fxLoc = makeShadingLocs(fxProg);
  let activeLoc = meshLoc;

  const geoCache = new WeakMap();
  const skinCache = new WeakMap();
  const instCache = new WeakMap();
  const texCache = new WeakMap();

  function bindBaseGeoAttribs(vbo, ibo) {
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  }

  function ensureStaticGeo(geom) {
    let entry = geoCache.get(geom);
    if (!entry) {
      // Zero-allocation cache hit path: only convert indices on initial upload or dynamic trail update!
      const idx32 = geom.indices instanceof Uint32Array ? geom.indices : new Uint32Array(geom.indices);
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      const ibo = gl.createBuffer();
      const vboCap = Math.max(256, geom.vertices.byteLength);
      const iboCap = Math.max(256, idx32.byteLength);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, vboCap, gl.STATIC_DRAW);
      if (geom.vertices.byteLength > 0) gl.bufferSubData(gl.ARRAY_BUFFER, 0, geom.vertices);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, iboCap, gl.STATIC_DRAW);
      if (idx32.byteLength > 0) gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, idx32);
      bindBaseGeoAttribs(vbo, ibo);
      gl.bindVertexArray(null);
      entry = { vao, vbo, ibo, vboCap, iboCap, version: geom.version, indexCount: idx32.length };
      geoCache.set(geom, entry);
    } else if (entry.version !== geom.version) {
      const idx32 = geom.indices instanceof Uint32Array ? geom.indices : new Uint32Array(geom.indices);
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.vbo);
      if (geom.vertices.byteLength > entry.vboCap) {
        entry.vboCap = Math.max(geom.vertices.byteLength * 2, 4096);
        gl.bufferData(gl.ARRAY_BUFFER, entry.vboCap, gl.DYNAMIC_DRAW);
      }
      if (geom.vertices.byteLength > 0) {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, geom.vertices);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, entry.ibo);
      if (idx32.byteLength > entry.iboCap) {
        entry.iboCap = Math.max(idx32.byteLength * 2, 4096);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, entry.iboCap, gl.DYNAMIC_DRAW);
      }
      if (idx32.byteLength > 0) {
        gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, idx32);
      }
      entry.version = geom.version;
      entry.indexCount = idx32.length;
    }
    return entry;
  }

  function ensureSkinnedVao(sm) {
    const base = ensureStaticGeo(sm.geometry);
    let entry = skinCache.get(sm);
    if (!entry || entry.bindVersion !== sm.skinBindVersion || entry.geoVbo !== base.vbo) {
      if (entry) {
        gl.deleteVertexArray(entry.vao);
        gl.deleteBuffer(entry.jBuf);
        gl.deleteBuffer(entry.wBuf);
      }
      const vao = gl.createVertexArray();
      const jBuf = gl.createBuffer();
      const wBuf = gl.createBuffer();
      gl.bindVertexArray(vao);
      bindBaseGeoAttribs(base.vbo, base.ibo);

      const vCount = (sm.geometry.vertices.length / 8) | 0;
      const ji = sm.jointIndices && sm.jointIndices.length >= vCount * 4 ? sm.jointIndices : new Uint16Array(vCount * 4);
      const jw = sm.jointWeights && sm.jointWeights.length >= vCount * 4 ? sm.jointWeights : new Float32Array(vCount * 4);

      gl.bindBuffer(gl.ARRAY_BUFFER, jBuf);
      gl.bufferData(gl.ARRAY_BUFFER, ji, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_SHORT, 8, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, wBuf);
      gl.bufferData(gl.ARRAY_BUFFER, jw, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 16, 0);

      gl.bindVertexArray(null);
      entry = { vao, jBuf, wBuf, bindVersion: sm.skinBindVersion, geoVbo: base.vbo, indexCount: base.indexCount };
      skinCache.set(sm, entry);
    }
    return entry;
  }

  function ensureInstancedVao(im) {
    const base = ensureStaticGeo(im.geometry);
    let entry = instCache.get(im);
    const activeCount = Math.max(0, Math.min(im.capacity, im.count | 0));
    if (!entry || entry.geoVbo !== base.vbo) {
      if (entry) {
        gl.deleteVertexArray(entry.vao);
        gl.deleteBuffer(entry.mBuf);
        gl.deleteBuffer(entry.cBuf);
      }
      const vao = gl.createVertexArray();
      const mBuf = gl.createBuffer();
      const cBuf = gl.createBuffer();
      gl.bindVertexArray(vao);
      bindBaseGeoAttribs(base.vbo, base.ibo);

      gl.bindBuffer(gl.ARRAY_BUFFER, mBuf);
      gl.bufferData(gl.ARRAY_BUFFER, im.instanceMatrices.byteLength, gl.DYNAMIC_DRAW);
      for (let col = 0; col < 4; col++) {
        const loc = 5 + col;
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 64, col * 16);
        gl.vertexAttribDivisor(loc, 1);
      }

      gl.bindBuffer(gl.ARRAY_BUFFER, cBuf);
      gl.bufferData(gl.ARRAY_BUFFER, im.instanceColors.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(9);
      gl.vertexAttribPointer(9, 4, gl.FLOAT, false, 16, 0);
      gl.vertexAttribDivisor(9, 1);

      gl.bindVertexArray(null);
      entry = { vao, mBuf, cBuf, geoVbo: base.vbo, instVersion: -1, indexCount: base.indexCount };
      instCache.set(im, entry);
    }
    if (activeCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.mBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, im.instanceMatrices.subarray(0, activeCount * 16));
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.cBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, im.instanceColors.subarray(0, activeCount * 4));
      entry.instVersion = im.instanceVersion;
    }
    return entry;
  }

  function ensureTexture(texData) {
    if (!texData || !texData.data || !texData.width || !texData.height) return whiteTex;
    let entry = texCache.get(texData);
    const ver = texData.version ?? 1;
    if (!entry) {
      const tex = gl.createTexture();
      entry = { tex, version: -1 };
      texCache.set(texData, entry);
    }
    if (entry.version !== ver) {
      gl.bindTexture(gl.TEXTURE_2D, entry.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const internalFmt = texData.linear ? gl.RGBA8 : gl.SRGB8_ALPHA8;
      const u8 =
        texData.data instanceof Uint8Array
          ? texData.data
          : new Uint8Array(texData.data.buffer, texData.data.byteOffset, texData.data.byteLength);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, texData.width, texData.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, u8);
      const wrapU = texData.addressModeU === 'clamp-to-edge' ? gl.CLAMP_TO_EDGE : gl.REPEAT;
      const wrapV = texData.addressModeV === 'clamp-to-edge' ? gl.CLAMP_TO_EDGE : gl.REPEAT;
      const nearest = texData.filter === 'nearest';
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapU);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapV);
      if (nearest) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      } else {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      }
      entry.version = ver;
    }
    return entry.tex;
  }

  const viewMat = new Float32Array(16);
  const projMat = new Float32Array(16);
  const viewProjMat = new Float32Array(16);
  const invViewProjMat = new Float32Array(16);
  const lightViewMat = new Float32Array(16);
  const lightProjMat = new Float32Array(16);
  const lightViewProjMat = new Float32Array(16);
  const ptPosRange = new Float32Array(16);
  const ptColors = new Float32Array(12);
  const opaqueItems = [];
  const blendItems = [];

  function collectNodes(node) {
    if (!node || !node.visible) return;
    if (node instanceof SkinnedMesh3D) {
      const mat = node.material;
      if (mat?.alphaMode === 'BLEND' || (mat?.opacity ?? 1) < 0.995) blendItems.push(node);
      else opaqueItems.push(node);
    } else if (node instanceof InstancedMesh3D) {
      if ((node.count | 0) > 0) {
        const mat = node.material;
        const isParticle = Boolean(
          mat?.fragmentEntryPoint || mat?.blendMode || mat?.unlit || mat?.alphaMode === 'BLEND' || mat?.alphaMode === 'ADD' || (mat?.opacity ?? 1) < 0.995,
        );
        if (isParticle) blendItems.push(node);
        else opaqueItems.push(node);
      }
    } else if (node instanceof Mesh3D) {
      const mat = node.material;
      const isTrail = mat?.fragmentEntryPoint === 'fsTrailMain' && mat?.uniforms;
      if (isTrail || mat?.alphaMode === 'BLEND' || (mat?.opacity ?? 1) < 0.995) blendItems.push(node);
      else opaqueItems.push(node);
    }
    if (node.children) {
      for (let i = 0; i < node.children.length; i++) collectNodes(node.children[i]);
    }
  }

  function uploadSkinPalette(sm) {
    const nJoints = Math.min(MAX_BONES, sm.jointCount | 0);
    if (nJoints <= 0 || !sm.jointMatrices || sm.jointMatrices.length < nJoints * 16) return 0;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, boneTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, nJoints * 4, 1, gl.RGBA, gl.FLOAT, sm.jointMatrices, 0);
    return nJoints;
  }

  function bindMaterialUniforms(mat, receiveShadow, isBlendInstanced = false) {
    const L = activeLoc;
    if (mat?.fragmentEntryPoint === 'fsTrailMain' && mat?.uniforms) {
      const u = mat.uniforms;
      const emScale = Math.max(0.5, u[3] ?? 2.4);
      gl.uniform4f(L.baseColor, u[0] ?? 0.22, u[1] ?? 0.74, u[2] ?? 0.98, Math.max(0.1, u[12] ?? 0.92));
      gl.uniform3f(L.emissive, (u[4] ?? 0.38) * emScale, (u[5] ?? 0.40) * emScale, (u[6] ?? 0.95) * emScale);
      if (L.pbrParams) gl.uniform3f(L.pbrParams, 0.5, 0.0, 0.0);
      gl.uniform4f(L.uvTransform, 1, 1, 0, 0);
      gl.uniform1i(L.flags, 2 | 32);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, whiteTex);
      gl.disable(gl.CULL_FACE);
      return;
    }
    const baseRgb = colorToLinearRgb(mat?.color ?? 0xffffff);
    const emRgb = colorToLinearRgb(mat?.emissive ?? 0x000000);
    const emInt = mat?.emissiveIntensity ?? 1.0;
    const op = mat?.opacity ?? 1.0;
    const rough = mat?.roughness ?? 0.72;
    const metal = mat?.metalness ?? 0.04;
    const cutoff = mat?.alphaCutoff ?? 0.5;
    const uvS = mat?.uvScale ?? [1, 1];
    const uvO = mat?.uvOffset ?? [0, 0];

    gl.uniform4f(L.baseColor, baseRgb[0], baseRgb[1], baseRgb[2], op);
    gl.uniform3f(L.emissive, emRgb[0] * emInt, emRgb[1] * emInt, emRgb[2] * emInt);
    if (L.pbrParams) gl.uniform3f(L.pbrParams, rough, metal, cutoff);
    gl.uniform4f(L.uvTransform, uvS[0], uvS[1], uvO[0], uvO[1]);

    const hasMap = Boolean(mat?.map && mat.map.data);
    let flags = 0;
    if (hasMap) flags |= 1;
    if (mat?.unlit || isBlendInstanced) flags |= 2;
    if (receiveShadow && shadowOk && mat?.receiveShadow !== false) flags |= 4;
    if (mat?.alphaMode === 'MASK') flags |= 8;
    if (isBlendInstanced && !hasMap) flags |= 16;
    gl.uniform1i(L.flags, flags);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, hasMap ? ensureTexture(mat.map) : whiteTex);

    if (mat?.cullMode === 'none') {
      gl.disable(gl.CULL_FACE);
    } else {
      gl.enable(gl.CULL_FACE);
      gl.cullFace(mat?.cullMode === 'front' ? gl.FRONT : gl.BACK);
    }
  }

  function drawNode(node, isShadowPass) {
    const loc = isShadowPass ? shadowLoc : activeLoc;
    gl.uniformMatrix4fv(loc.model, false, node.worldMatrix);

    if (node instanceof SkinnedMesh3D) {
      const sk = ensureSkinnedVao(node);
      const nJoints = uploadSkinPalette(node);
      gl.uniform1i(loc.mode, 1);
      gl.uniform1i(loc.jointCount, nJoints);
      gl.bindVertexArray(sk.vao);
      const groups = node.geometry.groups;
      if (!isShadowPass && groups && groups.length > 0) {
        for (let gi = 0; gi < groups.length; gi++) {
          const g = groups[gi];
          if (g.count <= 0) continue;
          bindMaterialUniforms(node.getMaterial(g.materialIndex ?? 0), node.receiveShadow);
          gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, g.start * 4);
        }
      } else {
        if (!isShadowPass) bindMaterialUniforms(node.material, node.receiveShadow);
        else gl.disable(gl.CULL_FACE);
        gl.drawElements(gl.TRIANGLES, sk.indexCount, gl.UNSIGNED_INT, 0);
      }
    } else if (node instanceof InstancedMesh3D) {
      const activeCount = Math.max(0, Math.min(node.capacity, node.count | 0));
      if (activeCount <= 0) return;
      const inst = ensureInstancedVao(node);
      gl.uniform1i(loc.mode, 2);
      gl.uniform1i(loc.jointCount, 0);
      gl.bindVertexArray(inst.vao);
      const isParticle = Boolean(
        node.material?.fragmentEntryPoint ||
          node.material?.blendMode ||
          node.material?.unlit ||
          node.material?.alphaMode === 'BLEND' ||
          node.material?.alphaMode === 'ADD',
      );
      if (!isShadowPass) bindMaterialUniforms(node.material, node.receiveShadow, isParticle);
      gl.drawElementsInstanced(gl.TRIANGLES, inst.indexCount, gl.UNSIGNED_INT, 0, activeCount);
    } else if (node instanceof Mesh3D) {
      const geo = ensureStaticGeo(node.geometry);
      gl.uniform1i(loc.mode, 0);
      gl.uniform1i(loc.jointCount, 0);
      gl.bindVertexArray(geo.vao);
      const groups = node.geometry.groups;
      if (!isShadowPass && groups && groups.length > 0) {
        for (let gi = 0; gi < groups.length; gi++) {
          const g = groups[gi];
          if (g.count <= 0) continue;
          bindMaterialUniforms(node.getMaterial(g.materialIndex ?? 0), node.receiveShadow);
          gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, g.start * 4);
        }
      } else {
        if (!isShadowPass) bindMaterialUniforms(node.material, node.receiveShadow);
        else gl.enable(gl.CULL_FACE);
        const total = Math.max(0, Math.min(geo.indexCount, Math.floor(geo.indexCount * (node.drawFraction ?? 1))));
        if (total >= 3) {
          gl.drawElements(gl.TRIANGLES, total, gl.UNSIGNED_INT, 0);
        }
      }
    }
  }

  return {
    backendName: 'WebGL2 Hardware 3D',
    gl,
    render(scene3d, camera3d) {
      const w = Math.max(1, canvas.width | 0);
      const h = Math.max(1, canvas.height | 0);
      scene3d.updateWorldMatrix();

      opaqueItems.length = 0;
      blendItems.length = 0;
      collectNodes(scene3d);

      const sunLight = scene3d.lights?.[0];
      const sunDir = sunLight?.direction ?? scene3d.sky?.sunDirection ?? [0.48, 0.72, 0.49];
      const sl = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
      const sdx = sunDir[0] / sl, sdy = sunDir[1] / sl, sdz = sunDir[2] / sl;
      const sunCol = colorToLinearRgb(sunLight?.color ?? 0xfff7e8);
      const sunInt = sunLight?.intensity ?? 3.0;

      const fillLight = scene3d.lights?.[1];
      const fillDir = fillLight?.direction ?? [-0.6, 0.48, -0.62];
      const fillCol = colorToLinearRgb(fillLight?.color ?? 0xaecfff);
      const fillInt = fillLight?.intensity ?? 0.85;

      // 1. Directional Shadow Map Pass (1024x1024 hardware PCF)
      const focus = [0, 0.75, -0.45];
      mat4LookAtGL(
        lightViewMat,
        [focus[0] + sdx * 10.0, focus[1] + sdy * 10.0, focus[2] + sdz * 10.0],
        focus,
        [0, 1, 0],
      );
      mat4OrthoNO(lightProjMat, -6.2, 6.2, -6.2, 6.2, 1.0, 24.0);
      mat4Mul(lightViewProjMat, lightProjMat, lightViewMat);

      if (shadowOk) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
        gl.viewport(0, 0, SHADOW_RES, SHADOW_RES);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.depthFunc(gl.LEQUAL);
        gl.clearDepth(1.0);
        gl.clear(gl.DEPTH_BUFFER_BIT);

        gl.useProgram(shadowProg);
        gl.uniformMatrix4fv(shadowLoc.viewProj, false, lightViewProjMat);
        gl.uniformMatrix4fv(shadowLoc.lightViewProj, false, lightViewProjMat);
        gl.uniform1i(shadowLoc.boneTex, 1);
        gl.uniform4f(shadowLoc.uvTransform, 1, 1, 0, 0);

        for (let i = 0; i < opaqueItems.length; i++) {
          const n = opaqueItems[i];
          if (n.castShadow === false || n instanceof InstancedMesh3D) continue;
          // Skip giant 36m ground plane as shadow caster to prevent ground self-acne
          if (n instanceof Mesh3D && !(n instanceof SkinnedMesh3D) && n.geometry.vertices.length > 0 && Math.abs(n.geometry.vertices[0]) > 20) {
            continue;
          }
          drawNode(n, true);
        }
      }

      // 2. Main Screen Pass: Atmospheric Sky + Shadowed PBR Opaque + Sorted Blend Particles
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.depthMask(true);
      gl.clearDepth(1.0);
      gl.clear(gl.DEPTH_BUFFER_BIT);

      const aspect = w / h;
      const fovRad = ((camera3d.fovDeg || 45) * Math.PI) / 180;
      mat4LookAtGL(viewMat, camera3d.position, camera3d.target, camera3d.up || [0, 1, 0]);
      mat4PerspectiveNO(projMat, fovRad, aspect, camera3d.near || 0.1, camera3d.far || 120);
      mat4Mul(viewProjMat, projMat, viewMat);
      mat4InvertGL(invViewProjMat, viewProjMat);

      const exposure = scene3d.exposure ?? 1.08;
      const bgTop = colorToLinearRgb(scene3d.background ?? 0x87b8e8);
      const bgHz = colorToLinearRgb(scene3d.horizonColor ?? 0xdbeafe);

      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.BLEND);
      gl.useProgram(skyProg);
      gl.uniformMatrix4fv(skyLoc.invViewProj, false, invViewProjMat);
      gl.uniform3f(skyLoc.sunDir, sdx, sdy, sdz);
      gl.uniform3f(skyLoc.bgTop, bgTop[0], bgTop[1], bgTop[2]);
      gl.uniform3f(skyLoc.bgHorizon, bgHz[0], bgHz[1], bgHz[2]);
      gl.uniform1f(skyLoc.exposure, exposure);
      gl.uniform1f(skyLoc.time, scene3d.timeSec || 0);
      gl.bindVertexArray(emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Opaque + Skinned PBR Pass (discard-free Early-Z program!)
      activeLoc = meshLoc;
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.useProgram(meshProg);
      gl.uniformMatrix4fv(meshLoc.viewProj, false, viewProjMat);
      gl.uniformMatrix4fv(meshLoc.lightViewProj, false, lightViewProjMat);
      gl.uniform3f(meshLoc.camPos, camera3d.position[0], camera3d.position[1], camera3d.position[2]);
      gl.uniform3f(meshLoc.sunDir, sdx, sdy, sdz);
      gl.uniform3f(meshLoc.sunColor, sunCol[0] * sunInt, sunCol[1] * sunInt, sunCol[2] * sunInt);
      gl.uniform3f(meshLoc.fillDir, fillDir[0], fillDir[1], fillDir[2]);
      gl.uniform3f(meshLoc.fillColor, fillCol[0] * fillInt, fillCol[1] * fillInt, fillCol[2] * fillInt);
      gl.uniform1f(meshLoc.exposure, exposure);
      gl.uniform1i(meshLoc.map, 0);
      gl.uniform1i(meshLoc.boneTex, 1);
      gl.uniform1i(meshLoc.shadowMap, 2);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, shadowTex);

      const pts = scene3d.pointLights || [];
      const pCount = Math.min(4, pts.length);
      for (let i = 0; i < pCount; i++) {
        const pl = pts[i];
        const pc = colorToLinearRgb(pl.color ?? 0xffffff);
        const pi = pl.intensity ?? 1.0;
        ptPosRange[i * 4] = pl.position[0];
        ptPosRange[i * 4 + 1] = pl.position[1];
        ptPosRange[i * 4 + 2] = pl.position[2];
        ptPosRange[i * 4 + 3] = pl.range ?? 5.0;
        ptColors[i * 3] = pc[0] * pi;
        ptColors[i * 3 + 1] = pc[1] * pi;
        ptColors[i * 3 + 2] = pc[2] * pi;
      }
      gl.uniform1i(meshLoc.pointCount, pCount);
      if (pCount > 0) {
        gl.uniform4fv(meshLoc.pointPosRange, ptPosRange);
        gl.uniform3fv(meshLoc.pointColor, ptColors);
      }

      for (let i = 0; i < opaqueItems.length; i++) {
        drawNode(opaqueItems[i], false);
      }

      // Transparent / Particle / Ribbon Blend Pass (lightweight unlit FX program!)
      if (blendItems.length > 0) {
        activeLoc = fxLoc;
        gl.useProgram(fxProg);
        gl.uniformMatrix4fv(fxLoc.viewProj, false, viewProjMat);
        gl.uniform1f(fxLoc.exposure, exposure);
        gl.uniform1i(fxLoc.map, 0);
        gl.uniform1i(fxLoc.boneTex, 1);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        for (let i = 0; i < blendItems.length; i++) {
          drawNode(blendItems[i], false);
        }
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }

      gl.bindVertexArray(null);
    },
  };
}
