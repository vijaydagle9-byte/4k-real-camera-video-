import type {
  AnamorphicFlareTint,
  AnamorphicRatio,
  BuiltInLutId,
  CameraOpticsState,
  ColorGradeState,
} from '../types/camera';

const VERTEX_SHADER_SOURCE = `#version 300 es
precision highp float;

const vec2 POSITIONS[6] = vec2[6](
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0, -1.0),
  vec2( 1.0,  1.0)
);

out vec2 v_uv;

void main() {
  vec2 pos = POSITIONS[gl_VertexID];
  v_uv = vec2(pos.x * 0.5 + 0.5, 1.0 - (pos.y * 0.5 + 0.5));
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_tex;
uniform vec2 u_resolution;
uniform vec2 u_sourceSize;
uniform float u_time;

// Optics & Zoom
uniform float u_zoom;
uniform vec2 u_pan;
uniform float u_superRes;
uniform float u_exposureGain;
uniform float u_isoNoise;

// Cinematic Bokeh
uniform vec2 u_focusPoint;
uniform float u_bokehStrength;
uniform float u_bokehFalloff;
uniform float u_bokehOval; // 1.0 = circular, 2.1 = anamorphic oval

// Anamorphic Lens Emulation
uniform float u_letterbox; // 0.0 = off, >0 = top/bottom bar fraction
uniform float u_anamorphicDistort;
uniform vec3 u_flareColor;
uniform float u_flareStrength;

// Film Color Grading
uniform int u_lutId;
uniform float u_contrast;
uniform float u_highlights;
uniform float u_shadows;
uniform float u_saturation;
uniform float u_tempShift; // -1..+1
uniform float u_tintShift; // -1..+1
uniform float u_grain;
uniform float u_halation;
uniform float u_vignette;

// Assists & Compare
uniform float u_focusPeaking;
uniform float u_zebraWarning;
uniform float u_splitCompare;
uniform float u_splitPos;

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Compute cover-fit + zoom + pan + optional subtle anamorphic barrel distortion
vec2 transformUv(vec2 uv) {
  // Aspect-preserving cover mapping from source to canvas
  float canvasAspect = u_resolution.x / max(u_resolution.y, 1.0);
  float sourceAspect = u_sourceSize.x / max(u_sourceSize.y, 1.0);
  vec2 centered = uv - 0.5;

  // Subtle anamorphic edge barrel curvature
  if (u_anamorphicDistort > 0.001) {
    float r2 = dot(centered, centered);
    centered *= 1.0 + u_anamorphicDistort * r2;
  }

  vec2 coverScale = vec2(1.0);
  if (canvasAspect > sourceAspect) {
    coverScale.y = sourceAspect / canvasAspect;
  } else {
    coverScale.x = canvasAspect / sourceAspect;
  }

  // Handle 0.5x ultra-wide zoom gracefully without out-of-bounds stretching
  float effectiveZoom = max(u_zoom, 0.85);
  vec2 zoomed = (centered * coverScale) / effectiveZoom;

  // Pan clamped strictly within source bounds
  vec2 maxPan = max(vec2(0.0), 0.5 - (0.5 * coverScale) / effectiveZoom);
  vec2 clampedPan = clamp(u_pan * maxPan, -maxPan, maxPan);

  return clamp(zoomed + 0.5 + clampedPan, vec2(0.001), vec2(0.999));
}

// Sample texture with adaptive super-resolution clarity (unsharp mask scaled by zoom)
vec3 sampleSuperRes(vec2 texUv, vec2 texel) {
  vec3 c = texture(u_tex, texUv).rgb;
  if (u_superRes <= 0.01) {
    return c;
  }
  vec3 n = texture(u_tex, texUv + vec2(0.0, -texel.y)).rgb;
  vec3 s = texture(u_tex, texUv + vec2(0.0,  texel.y)).rgb;
  vec3 e = texture(u_tex, texUv + vec2( texel.x, 0.0)).rgb;
  vec3 w = texture(u_tex, texUv + vec2(-texel.x, 0.0)).rgb;
  vec3 blur = (n + s + e + w) * 0.25;
  vec3 detail = c - blur;

  // Soft edge-limiting to prevent digital haloing on high-contrast lines
  float detailMag = length(detail);
  float haloGuard = 1.0 / (1.0 + detailMag * 4.5);
  float zoomBoost = mix(0.55, 1.65, clamp((u_zoom - 1.0) / 14.0, 0.0, 1.0));
  return clamp(c + detail * u_superRes * zoomBoost * haloGuard, 0.0, 1.5);
}

// Golden-angle cinema bokeh blur with specular orb emphasis
vec3 sampleCinematicBokeh(vec2 texUv, vec2 screenUv, vec2 texel) {
  vec2 diff = screenUv - u_focusPoint;
  diff.x *= u_resolution.x / max(u_resolution.y, 1.0);
  float dist = length(diff);

  float focusZone = mix(0.16, 0.42, 1.0 - u_bokehFalloff);
  float coc = smoothstep(focusZone, focusZone + 0.48, dist) * u_bokehStrength;

  if (coc < 0.003) {
    return sampleSuperRes(texUv, texel);
  }

  float maxRadiusPx = coc * 14.0;
  vec3 acc = vec3(0.0);
  float totalWeight = 0.0;

  // 16-tap Vogel disk spiral for creamy circular or oval anamorphic bokeh
  const float GOLDEN_ANGLE = 2.39996323;
  for (int i = 0; i < 16; i++) {
    float fi = float(i);
    float r = sqrt((fi + 0.5) / 16.0) * maxRadiusPx;
    float theta = fi * GOLDEN_ANGLE;
    vec2 offset = vec2(cos(theta) / u_bokehOval, sin(theta)) * r * texel;
    vec3 s = texture(u_tex, clamp(texUv + offset, vec2(0.001), vec2(0.999))).rgb;

    // Emphasize bright specular highlights for authentic optical bokeh disks
    float lum = luma(s);
    float w = 1.0 + pow(max(lum - 0.62, 0.0), 2.0) * 6.0;
    acc += s * w;
    totalWeight += w;
  }

  vec3 blurred = acc / max(totalWeight, 0.001);
  vec3 sharp = sampleSuperRes(texUv, texel);
  return mix(sharp, blurred, smoothstep(0.0, 0.14, coc));
}

// Horizontal Anamorphic Streak Flares & Film Halation
vec3 computeAnamorphicAndHalation(vec2 texUv, vec2 texel) {
  vec3 extra = vec3(0.0);

  if (u_flareStrength > 0.005) {
    float streakAcc = 0.0;
    float streakW = 0.0;
    for (int i = -7; i <= 7; i++) {
      float fi = float(i);
      float w = exp(-abs(fi) * 0.24);
      vec2 o = vec2(fi * 9.5 * texel.x, 0.0);
      vec3 s = texture(u_tex, clamp(texUv + o, vec2(0.001), vec2(0.999))).rgb;
      float bright = smoothstep(0.76, 1.0, luma(s));
      streakAcc += bright * w;
      streakW += w;
    }
    float flareAmt = (streakAcc / max(streakW, 0.001)) * u_flareStrength;
    extra += u_flareColor * flareAmt * 1.15;
  }

  if (u_halation > 0.005) {
    vec3 haloAcc = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float ang = float(i) * 0.78539816;
      vec2 o = vec2(cos(ang), sin(ang)) * 5.0 * texel;
      vec3 s = texture(u_tex, clamp(texUv + o, vec2(0.001), vec2(0.999))).rgb;
      float hi = smoothstep(0.74, 1.0, luma(s));
      haloAcc += s * hi;
    }
    haloAcc *= 0.125;
    extra += vec3(1.0, 0.28, 0.08) * luma(haloAcc) * u_halation * 0.55;
  }

  return extra;
}

// Film-grade LUT color matrices & tone curves
vec3 applyFilmLut(vec3 c, int lutId) {
  float lum = luma(c);
  if (lutId == 1) {
    // Kodak Vision3 500T: teal-deep shadows, warm tungsten highlights
    vec3 shadowsTint = vec3(0.88, 0.99, 1.06);
    vec3 hiTint = vec3(1.07, 1.01, 0.91);
    c *= mix(shadowsTint, hiTint, smoothstep(0.18, 0.78, lum));
    c = pow(max(c, 0.0), vec3(0.98, 1.0, 1.02));
  } else if (lutId == 2) {
    // ARRI LogC4 Cine: silky highlight rolloff & organic midtones
    c = c / (1.0 + max(c - 0.85, 0.0) * 0.45);
    c = mix(vec3(lum), c, 0.95);
    c *= vec3(1.015, 1.0, 0.985);
    c += vec3(0.012, 0.013, 0.015) * (1.0 - smoothstep(0.0, 0.35, lum));
  } else if (lutId == 3) {
    // Teal & Amber Blockbuster split tone
    vec3 teal = vec3(0.04, 0.24, 0.30);
    vec3 amber = vec3(1.08, 0.84, 0.56);
    c = mix(c * 0.92 + teal * 0.22, c * amber, smoothstep(0.25, 0.72, lum));
  } else if (lutId == 4) {
    // Fujifilm Eterna 250D: lifted shadows, gentle emerald-soft chroma
    c = mix(vec3(0.035, 0.042, 0.040), c, 0.94);
    c *= vec3(0.98, 1.025, 0.99);
    c = mix(vec3(luma(c)), c, 0.88);
  } else if (lutId == 5) {
    // Noir Silver Gelatin B&W (Double-X 5222)
    float bw = dot(c, vec3(0.26, 0.62, 0.12));
    bw = smoothstep(0.04, 0.97, bw);
    c = vec3(bw * 1.01, bw * 1.0, bw * 0.98);
  } else if (lutId == 6) {
    // Bleach Bypass (Silver retention)
    vec3 bw = vec3(luma(c));
    vec3 blended = mix(c, bw, 0.52);
    // Overlay-like contrast boost
    vec3 dark = 2.0 * blended * bw;
    vec3 light = 1.0 - 2.0 * (1.0 - blended) * (1.0 - bw);
    c = mix(blended, mix(dark, light, step(0.5, bw)), 0.45);
  } else if (lutId == 7) {
    // Golden Hour Cine (2383 Warm Print)
    vec3 warmMid = vec3(1.08, 0.99, 0.87);
    vec3 deepShadow = vec3(0.95, 0.93, 0.97);
    c *= mix(deepShadow, warmMid, smoothstep(0.15, 0.75, lum));
  }
  return c;
}

vec3 applyGrading(vec3 color) {
  // Exposure & ISO gain
  vec3 c = color * u_exposureGain;

  // White balance (Kelvin & Tint)
  c.r *= 1.0 + u_tempShift * 0.28;
  c.b *= 1.0 - u_tempShift * 0.28;
  c.g *= 1.0 - u_tintShift * 0.18;

  // Highlights & Shadows selective luminance curves
  float lum = luma(c);
  float shadowMask = pow(1.0 - clamp(lum, 0.0, 1.0), 2.2);
  float hiMask = pow(clamp(lum, 0.0, 1.0), 2.2);
  c += vec3(u_shadows * 0.22 * shadowMask);
  c += vec3(u_highlights * 0.22 * hiMask);

  // Filmic contrast around 0.45 pivot
  float contrastMul = 1.0 + u_contrast * 0.65;
  c = (c - 0.45) * contrastMul + 0.45;
  c = max(c, 0.0);

  // Film LUT color transform
  c = applyFilmLut(c, u_lutId);

  // Saturation
  float postLum = luma(c);
  c = mix(vec3(postLum), c, max(0.0, 1.0 + u_saturation));

  // Filmic soft shoulder tone-map (prevents harsh digital clipping)
  c = c / (1.0 + max(c - 0.92, 0.0) * 0.55);
  return clamp(c, 0.0, 1.0);
}

void main() {
  // CinemaScope letterbox matte bars when anamorphic framing is active
  if (u_letterbox > 0.001 && (v_uv.y < u_letterbox || v_uv.y > 1.0 - u_letterbox)) {
    outColor = vec4(0.015, 0.015, 0.018, 1.0);
    return;
  }

  vec2 texUv = transformUv(v_uv);
  vec2 texel = 1.0 / max(u_sourceSize, vec2(1.0));

  // Split-screen comparison: left side is raw ungraded sensor feed
  bool isRawHalf = (u_splitCompare > 0.5 && v_uv.x < u_splitPos);

  if (isRawHalf) {
    vec3 raw = texture(u_tex, texUv).rgb;
    if (abs(v_uv.x - u_splitPos) < 1.5 / max(u_resolution.x, 1.0)) {
      outColor = vec4(0.96, 0.65, 0.14, 1.0);
      return;
    }
    outColor = vec4(raw, 1.0);
    return;
  }

  // Sample cinema bokeh + super-res optical clarity
  vec3 color = sampleCinematicBokeh(texUv, v_uv, texel);

  // Subtle anamorphic edge chromatic aberration
  if (u_anamorphicDistort > 0.001) {
    vec2 edgeVec = (v_uv - 0.5) * u_anamorphicDistort * 0.025;
    float rCh = texture(u_tex, clamp(texUv + edgeVec, vec2(0.001), vec2(0.999))).r;
    float bCh = texture(u_tex, clamp(texUv - edgeVec, vec2(0.001), vec2(0.999))).b;
    color.r = mix(color.r, rCh, 0.35);
    color.b = mix(color.b, bCh, 0.35);
  }

  // Add anamorphic streak flares & halation before tone curve
  color += computeAnamorphicAndHalation(texUv, texel);

  // Apply pro manual exposure + film LUT grade
  color = applyGrading(color);

  // Organic 35mm film grain + high-ISO sensor texture
  float totalGrain = u_grain * 0.085 + u_isoNoise * 0.06;
  if (totalGrain > 0.002) {
    float n = hash12(floor(gl_FragCoord.xy) + fract(u_time * 13.7) * 100.0) - 0.5;
    float midWeight = 1.0 - abs(luma(color) - 0.5) * 1.1;
    color += vec3(n * totalGrain * max(midWeight, 0.35));
  }

  // Optical lens vignette
  if (u_vignette > 0.005) {
    vec2 vigUv = (v_uv - 0.5) * vec2(u_resolution.x / max(u_resolution.y, 1.0), 1.0);
    float vig = smoothstep(0.45, 1.18, length(vigUv));
    color *= 1.0 - vig * u_vignette * 0.68;
  }

  // Real GPU Focus Peaking (Sobel edge detector in amber)
  if (u_focusPeaking > 0.5) {
    float tl = luma(texture(u_tex, texUv + vec2(-texel.x, -texel.y)).rgb);
    float tr = luma(texture(u_tex, texUv + vec2( texel.x, -texel.y)).rgb);
    float bl = luma(texture(u_tex, texUv + vec2(-texel.x,  texel.y)).rgb);
    float br = luma(texture(u_tex, texUv + vec2( texel.x,  texel.y)).rgb);
    float gx = (tr + br) - (tl + bl);
    float gy = (bl + br) - (tl + tr);
    float edge = sqrt(gx * gx + gy * gy);
    if (edge > 0.24) {
      color = mix(color, vec3(0.98, 0.72, 0.14), clamp((edge - 0.24) * 3.8, 0.0, 0.92));
    }
  }

  // Real GPU Zebra Clipping Warning (> 94% IRE)
  if (u_zebraWarning > 0.5) {
    float outLum = luma(color);
    if (outLum > 0.93) {
      float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y - u_time * 42.0) * 0.08));
      color = mix(color, vec3(0.95, 0.16, 0.28), stripe * 0.72);
    }
  }

  // Crisp split-screen divider line
  if (u_splitCompare > 0.5 && abs(v_uv.x - u_splitPos) < 1.5 / max(u_resolution.x, 1.0)) {
    color = vec3(0.96, 0.65, 0.14);
  }

  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

const LUT_INDEX_MAP: Record<BuiltInLutId, number> = {
  natural: 0,
  vision3_500t: 1,
  arri_logc4: 2,
  teal_amber: 3,
  eterna_250d: 4,
  noir_silver: 5,
  bleach_bypass: 6,
  golden_cine: 7,
};

function getAnamorphicLetterbox(ratio: AnamorphicRatio): number {
  switch (ratio) {
    case '1.33x':
      return 0.085;
    case '1.55x':
      return 0.115;
    case '1.8x':
      return 0.145;
    default:
      return 0.0;
  }
}

function getFlareColorRgb(tint: AnamorphicFlareTint): [number, number, number] {
  switch (tint) {
    case 'cobalt':
      return [0.24, 0.56, 1.0];
    case 'amber':
      return [1.0, 0.58, 0.18];
    case 'gold':
      return [1.0, 0.82, 0.34];
    default:
      return [0, 0, 0];
  }
}

function parseShutterSeconds(shutter: string): number {
  const parts = shutter.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (num > 0 && den > 0) return num / den;
  }
  return 1 / 120;
}

export class WebGLCinemaEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private vao: WebGLVertexArrayObject | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.init();
  }

  private init() {
    const gl = this.canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
      antialias: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return;
    this.gl = gl;

    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('WebGL2 program link failed:', gl.getProgramInfoLog(program));
      return;
    }

    this.program = program;
    this.vao = gl.createVertexArray();

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.texture = tex;

    const uniformNames = [
      'u_tex',
      'u_resolution',
      'u_sourceSize',
      'u_time',
      'u_zoom',
      'u_pan',
      'u_superRes',
      'u_exposureGain',
      'u_isoNoise',
      'u_focusPoint',
      'u_bokehStrength',
      'u_bokehFalloff',
      'u_bokehOval',
      'u_letterbox',
      'u_anamorphicDistort',
      'u_flareColor',
      'u_flareStrength',
      'u_lutId',
      'u_contrast',
      'u_highlights',
      'u_shadows',
      'u_saturation',
      'u_tempShift',
      'u_tintShift',
      'u_grain',
      'u_halation',
      'u_vignette',
      'u_focusPeaking',
      'u_zebraWarning',
      'u_splitCompare',
      'u_splitPos',
    ];
    for (const name of uniformNames) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('WebGL2 shader compile error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  public isReady(): boolean {
    return Boolean(this.gl && this.program && this.texture);
  }

  public render(
    source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    sourceWidth: number,
    sourceHeight: number,
    optics: CameraOpticsState,
    grade: ColorGradeState,
    timeSec: number,
  ) {
    if (!this.gl || !this.program || !this.texture || sourceWidth <= 0 || sourceHeight <= 0) {
      return;
    }
    const gl = this.gl;

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    // Subtle organic cinema gimbal motion when testing on static studio plates
    let panX = optics.pan.x;
    let panY = optics.pan.y;
    let effectiveZoom = optics.zoom;
    if (optics.gimbalMotion && !(source instanceof HTMLVideoElement)) {
      const driftScale = effectiveZoom < 1.15 ? 0.025 : 0.012;
      panX += Math.sin(timeSec * 0.42) * driftScale;
      panY += Math.cos(timeSec * 0.31) * driftScale * 0.7;
      if (effectiveZoom <= 1.02) {
        effectiveZoom = 1.045;
      }
    }

    // Exposure calculation combining ISO, Shutter, EV, and Color Lab Exposure
    const isoStops = Math.log2(Math.max(optics.iso, 50) / 200) * 0.28;
    const shutterSec = parseShutterSeconds(optics.shutterSpeed);
    const shutterStops = Math.log2(shutterSec / (1 / 120)) * 0.18;
    const totalStops = optics.ev + grade.exposure + isoStops + shutterStops;
    const exposureGain = Math.pow(2, Math.max(-2.6, Math.min(2.6, totalStops)));
    const isoNoise = Math.max(0, (optics.iso - 800) / 5600);

    // Cinematic bokeh intensity derived from aperture f-stop (f/1.2 strong -> f/16 off)
    const apertureFactor = Math.max(0, Math.min(1, (8.0 - optics.aperture) / 6.8));
    const modeBokehBoost = optics.mode === 'cinematic' ? 1.0 : 0.48;
    const bokehStrength = apertureFactor * modeBokehBoost;
    const bokehOval =
      optics.bokehShape === 'anamorphic-oval' || optics.anamorphicRatio !== 'off' ? 2.05 : 1.0;

    const letterbox = getAnamorphicLetterbox(optics.anamorphicRatio);
    const anamorphicDistort = optics.anamorphicRatio === 'off' ? 0.0 : 0.12;
    const flareRgb = getFlareColorRgb(optics.anamorphicFlare);
    const flareStrength =
      optics.anamorphicFlare === 'none' ? 0.0 : (optics.anamorphicFlareStrength / 100) * 0.95;

    const tempShift = (grade.temperature - 5600) / 3600;
    const tintShift = grade.tint / 50;

    gl.uniform1i(this.uniforms.u_tex, 0);
    gl.uniform2f(this.uniforms.u_resolution, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.uniforms.u_sourceSize, sourceWidth, sourceHeight);
    gl.uniform1f(this.uniforms.u_time, timeSec);

    gl.uniform1f(this.uniforms.u_zoom, effectiveZoom);
    gl.uniform2f(this.uniforms.u_pan, panX, panY);
    gl.uniform1f(this.uniforms.u_superRes, (optics.superResClarity / 100) * 1.15);
    gl.uniform1f(this.uniforms.u_exposureGain, exposureGain);
    gl.uniform1f(this.uniforms.u_isoNoise, isoNoise);

    gl.uniform2f(this.uniforms.u_focusPoint, optics.focusPoint.x, optics.focusPoint.y);
    gl.uniform1f(this.uniforms.u_bokehStrength, bokehStrength);
    gl.uniform1f(this.uniforms.u_bokehFalloff, optics.bokehDepthFalloff);
    gl.uniform1f(this.uniforms.u_bokehOval, bokehOval);

    gl.uniform1f(this.uniforms.u_letterbox, letterbox);
    gl.uniform1f(this.uniforms.u_anamorphicDistort, anamorphicDistort);
    gl.uniform3f(this.uniforms.u_flareColor, flareRgb[0], flareRgb[1], flareRgb[2]);
    gl.uniform1f(this.uniforms.u_flareStrength, flareStrength);

    gl.uniform1i(this.uniforms.u_lutId, LUT_INDEX_MAP[grade.baseLut] ?? 0);
    gl.uniform1f(this.uniforms.u_contrast, grade.contrast / 100);
    gl.uniform1f(this.uniforms.u_highlights, grade.highlights / 100);
    gl.uniform1f(this.uniforms.u_shadows, grade.shadows / 100);
    gl.uniform1f(this.uniforms.u_saturation, grade.saturation / 100);
    gl.uniform1f(this.uniforms.u_tempShift, tempShift);
    gl.uniform1f(this.uniforms.u_tintShift, tintShift);
    gl.uniform1f(this.uniforms.u_grain, grade.grain / 100);
    gl.uniform1f(this.uniforms.u_halation, grade.halation / 100);
    gl.uniform1f(this.uniforms.u_vignette, grade.vignette / 100);

    gl.uniform1f(this.uniforms.u_focusPeaking, optics.focusPeaking ? 1.0 : 0.0);
    gl.uniform1f(this.uniforms.u_zebraWarning, optics.zebraWarning ? 1.0 : 0.0);
    gl.uniform1f(this.uniforms.u_splitCompare, optics.splitCompare ? 1.0 : 0.0);
    gl.uniform1f(this.uniforms.u_splitPos, optics.splitPosition);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  public dispose() {
    if (!this.gl) return;
    if (this.texture) this.gl.deleteTexture(this.texture);
    if (this.program) this.gl.deleteProgram(this.program);
    if (this.vao) this.gl.deleteVertexArray(this.vao);
    this.gl = null;
  }
}

export interface RgbHistogramBins {
  r: number[];
  g: number[];
  b: number[];
  luma: number[];
}

let sampleCanvas: HTMLCanvasElement | null = null;
let sampleCtx: CanvasRenderingContext2D | null = null;

function getSampler(): CanvasRenderingContext2D | null {
  if (!sampleCanvas) {
    sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 96;
    sampleCanvas.height = 54;
    sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  }
  return sampleCtx;
}

export function computeRgbHistogram(sourceCanvas: HTMLCanvasElement): RgbHistogramBins | null {
  const ctx = getSampler();
  if (!ctx || !sampleCanvas || sourceCanvas.width === 0 || sourceCanvas.height === 0) return null;

  ctx.drawImage(sourceCanvas, 0, 0, sampleCanvas.width, sampleCanvas.height);
  const { data } = ctx.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height);

  const bins = 32;
  const r = new Array<number>(bins).fill(0);
  const g = new Array<number>(bins).fill(0);
  const b = new Array<number>(bins).fill(0);
  const lumaBins = new Array<number>(bins).fill(0);

  for (let i = 0; i < data.length; i += 4) {
    const rv = data[i];
    const gv = data[i + 1];
    const bv = data[i + 2];
    const lv = Math.round(0.2126 * rv + 0.7152 * gv + 0.0722 * bv);
    r[Math.min(bins - 1, rv >> 3)]++;
    g[Math.min(bins - 1, gv >> 3)]++;
    b[Math.min(bins - 1, bv >> 3)]++;
    lumaBins[Math.min(bins - 1, lv >> 3)]++;
  }

  const maxVal = Math.max(1, ...lumaBins, ...r, ...g, ...b);
  return {
    r: r.map((v) => v / maxVal),
    g: g.map((v) => v / maxVal),
    b: b.map((v) => v / maxVal),
    luma: lumaBins.map((v) => v / maxVal),
  };
}

export function extractDominantPalette(sourceCanvas: HTMLCanvasElement): string[] {
  const ctx = getSampler();
  if (!ctx || !sampleCanvas) return ['#18181b', '#52525b', '#a1a1aa', '#f5a623'];
  ctx.drawImage(sourceCanvas, 0, 0, sampleCanvas.width, sampleCanvas.height);
  const { data } = ctx.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height);

  const sampleCoords = [
    [0.2, 0.25],
    [0.5, 0.5],
    [0.8, 0.25],
    [0.3, 0.75],
    [0.72, 0.72],
  ];
  const hexes: string[] = [];
  for (const [fx, fy] of sampleCoords) {
    const px = Math.floor(fx * sampleCanvas.width);
    const py = Math.floor(fy * sampleCanvas.height);
    const idx = (py * sampleCanvas.width + px) * 4;
    const toHex = (n: number) => n.toString(16).padStart(2, '0');
    hexes.push(`#${toHex(data[idx])}${toHex(data[idx + 1])}${toHex(data[idx + 2])}`);
  }
  return hexes.slice(0, 5);
}

export function captureCanvasBase64Jpeg(
  sourceCanvas: HTMLCanvasElement,
  maxWidth = 768,
): string {
  const ratio = sourceCanvas.height / Math.max(sourceCanvas.width, 1);
  const w = Math.min(maxWidth, sourceCanvas.width);
  const h = Math.max(1, Math.round(w * ratio));
  const temp = document.createElement('canvas');
  temp.width = w;
  temp.height = h;
  const ctx = temp.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(sourceCanvas, 0, 0, w, h);
  const dataUrl = temp.toDataURL('image/jpeg', 0.82);
  return dataUrl.split(',')[1] || '';
}
