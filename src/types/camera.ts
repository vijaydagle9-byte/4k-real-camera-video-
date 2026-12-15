export type AppTab = 'viewfinder' | 'color-lab' | 'cloud-vault' | 'ai-director';

export type CaptureMode = 'photo' | 'video' | 'cinematic' | 'slomo';

export type AnamorphicRatio = 'off' | '1.33x' | '1.55x' | '1.8x';

export type AnamorphicFlareTint = 'none' | 'cobalt' | 'amber' | 'gold';

export type BuiltInLutId =
  | 'natural'
  | 'vision3_500t'
  | 'arri_logc4'
  | 'teal_amber'
  | 'eterna_250d'
  | 'noir_silver'
  | 'bleach_bypass'
  | 'golden_cine';

export type SourceFeedId = 'live' | 'tokyo' | 'portrait' | 'alpine' | 'upload';

export type BokehShape = 'circular' | 'anamorphic-oval';

export interface CameraOpticsState {
  mode: CaptureMode;
  resolution: '4K' | '1080P';
  fps: 24 | 30 | 60 | 120;
  iso: number; // 50..6400
  shutterSpeed: string; // '1/24', '1/48', '1/60', '1/120', '1/240', '1/500', '1/1000', '1/2000'
  ev: number; // -3.0..+3.0
  aperture: number; // 1.2..16.0
  bokehShape: BokehShape;
  bokehDepthFalloff: number; // 0.1..1.0
  focusPoint: { x: number; y: number }; // 0..1 normalized
  manualFocusDistance: number; // 0.2..10.0 meters
  zoom: number; // 0.5..30.0
  pan: { x: number; y: number }; // -1..1
  superResClarity: number; // 0..100 (lossless optical-style sharpening)
  anamorphicRatio: AnamorphicRatio;
  anamorphicFlare: AnamorphicFlareTint;
  anamorphicFlareStrength: number; // 0..100
  gridOverlay: boolean;
  focusPeaking: boolean;
  zebraWarning: boolean;
  showHistogram: boolean;
  gimbalMotion: boolean;
  splitCompare: boolean;
  splitPosition: number; // 0.05..0.95
}

export interface ColorGradeState {
  baseLut: BuiltInLutId;
  lutLabel: string;
  exposure: number; // -3..+3
  contrast: number; // -100..+100
  highlights: number; // -100..+100
  shadows: number; // -100..+100
  saturation: number; // -100..+100
  temperature: number; // 2500..9500 K
  tint: number; // -50..+50
  grain: number; // 0..100
  halation: number; // 0..100
  vignette: number; // 0..100
}

export interface BuiltInLutPreset {
  id: BuiltInLutId;
  name: string;
  stockCode: string;
  description: string;
  swatches: [string, string, string];
  grade: Omit<ColorGradeState, 'baseLut' | 'lutLabel'>;
  recommendedFlare: AnamorphicFlareTint;
}

export interface CloudPresetRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  baseLut: BuiltInLutId;
  exposure: number;
  contrast: number;
  highlights: number;
  shadows: number;
  saturation: number;
  temperature: number;
  tint: number;
  grain: number;
  halation: number;
  vignette: number;
  anamorphicFlare: AnamorphicFlareTint;
  createdAtMs: number;
  synced: boolean;
}

export interface CaptureManifestRecord {
  id: string;
  ownerId: string;
  title: string;
  mode: CaptureMode;
  resolution: string;
  fps: number;
  durationSec: number;
  zoomLevel: number;
  focalLengthMm: number;
  iso: number;
  shutterSpeed: string;
  aperture: number;
  kelvin: number;
  anamorphicRatio: AnamorphicRatio;
  lutName: string;
  sourceType: SourceFeedId;
  localAssetId: string;
  isFavorite: boolean;
  aiNotes: string;
  palette: string[];
  createdAtMs: number;
  synced: boolean;
}

export interface AiDirectorReport {
  shotTitle: string;
  sceneSummary: string;
  lightingAssessment: string;
  compositionNotes: string;
  recommendedSettings: {
    iso: number;
    shutterSpeed: string;
    aperture: number;
    kelvin: number;
    anamorphicRatio: AnamorphicRatio;
    anamorphicFlare: AnamorphicFlareTint;
    baseLut: BuiltInLutId;
    exposure: number;
    contrast: number;
    highlights: number;
    shadows: number;
    saturation: number;
    tint: number;
    grain: number;
    halation: number;
    vignette: number;
  };
}

export interface StudioPlate {
  id: Exclude<SourceFeedId, 'live' | 'upload'>;
  name: string;
  subtitle: string;
  src: string;
  defaultFocus: { x: number; y: number };
  lensHint: string;
}

export const STUDIO_PLATES: StudioPlate[] = [
  {
    id: 'tokyo',
    name: 'Shinjuku Rain Dusk',
    subtitle: 'Lanterns & wet reflections · ideal for Anamorphic Flares',
    src: '/src/assets/images/cinema_plate_tokyo_1797352479567.jpg',
    defaultFocus: { x: 0.52, y: 0.46 },
    lensHint: '35mm Anamorphic',
  },
  {
    id: 'portrait',
    name: 'Golden Hour Rooftop',
    subtitle: 'Skin tones & coastal horizon · ideal for Cinematic Bokeh',
    src: '/src/assets/images/cinema_plate_portrait_1797352482054.jpg',
    defaultFocus: { x: 0.53, y: 0.34 },
    lensHint: '50mm f/1.2 Prime',
  },
  {
    id: 'alpine',
    name: 'Alpine Sunrise Ridge',
    subtitle: 'Distant cabin & snow peaks · ideal for 30x Clear Zoom',
    src: '/src/assets/images/cinema_plate_alpine_1797352480503.jpg',
    defaultFocus: { x: 0.62, y: 0.74 },
    lensHint: '720mm Telephoto',
  },
];

export const BUILTIN_LUTS: BuiltInLutPreset[] = [
  {
    id: 'natural',
    name: 'Natural Pro',
    stockCode: 'Rec.709',
    description: 'True-to-sensor calibrated color science with clean highlight roll-off.',
    swatches: ['#18181b', '#71717a', '#f4f4f5'],
    recommendedFlare: 'none',
    grade: {
      exposure: 0,
      contrast: 4,
      highlights: 0,
      shadows: 0,
      saturation: 0,
      temperature: 5600,
      tint: 0,
      grain: 6,
      halation: 0,
      vignette: 10,
    },
  },
  {
    id: 'vision3_500t',
    name: 'Kodak Vision3 500T',
    stockCode: '5219 Tungsten',
    description: 'Iconic 35mm motion picture negative with warm red halation and rich cyan-deep shadows.',
    swatches: ['#0f252c', '#c87f47', '#f5d29b'],
    recommendedFlare: 'cobalt',
    grade: {
      exposure: 0.05,
      contrast: 16,
      highlights: -10,
      shadows: 8,
      saturation: 8,
      temperature: 5100,
      tint: -4,
      grain: 24,
      halation: 36,
      vignette: 26,
    },
  },
  {
    id: 'arri_logc4',
    name: 'ARRI LogC4 Cine',
    stockCode: 'ALEXA 35',
    description: 'Wide-latitude cinema tone curve with silky skin reproduction and organic midtone separation.',
    swatches: ['#1c2127', '#8b7e74', '#e5ded6'],
    recommendedFlare: 'amber',
    grade: {
      exposure: 0.1,
      contrast: 12,
      highlights: -18,
      shadows: 14,
      saturation: -6,
      temperature: 5650,
      tint: 2,
      grain: 14,
      halation: 12,
      vignette: 18,
    },
  },
  {
    id: 'teal_amber',
    name: 'Teal & Amber',
    stockCode: 'DI Blockbuster',
    description: 'Theatrical complementary split-toning pushing shadows cool cyan and highlights warm amber.',
    swatches: ['#0c2f3b', '#3a7a85', '#e79e4f'],
    recommendedFlare: 'cobalt',
    grade: {
      exposure: 0,
      contrast: 22,
      highlights: -8,
      shadows: -6,
      saturation: 14,
      temperature: 5400,
      tint: -6,
      grain: 16,
      halation: 22,
      vignette: 32,
    },
  },
  {
    id: 'eterna_250d',
    name: 'Fujifilm Eterna',
    stockCode: '250D Soft',
    description: 'Restrained saturation, velvety lifted shadows, and delicate emerald-jade foliage tones.',
    swatches: ['#1f2d28', '#6f877b', '#d9d3c7'],
    recommendedFlare: 'gold',
    grade: {
      exposure: 0.08,
      contrast: -6,
      highlights: -14,
      shadows: 22,
      saturation: -16,
      temperature: 5450,
      tint: -5,
      grain: 18,
      halation: 14,
      vignette: 20,
    },
  },
  {
    id: 'noir_silver',
    name: 'Noir Silver Gelatin',
    stockCode: 'Double-X 5222',
    description: 'Deep monochrome silver contrast with crisp specular whites and authentic 35mm grain.',
    swatches: ['#09090b', '#52525b', '#e4e4e7'],
    recommendedFlare: 'none',
    grade: {
      exposure: 0.05,
      contrast: 34,
      highlights: 8,
      shadows: -14,
      saturation: -100,
      temperature: 5600,
      tint: 0,
      grain: 34,
      halation: 10,
      vignette: 36,
    },
  },
  {
    id: 'bleach_bypass',
    name: 'Bleach Bypass',
    stockCode: 'Skip-Bleach',
    description: 'Silver-retention photochemical grit with punchy micro-contrast and muted chroma.',
    swatches: ['#17191c', '#5b6166', '#c9c6bd'],
    recommendedFlare: 'cobalt',
    grade: {
      exposure: -0.05,
      contrast: 38,
      highlights: 12,
      shadows: -18,
      saturation: -44,
      temperature: 5200,
      tint: -3,
      grain: 28,
      halation: 18,
      vignette: 38,
    },
  },
  {
    id: 'golden_cine',
    name: 'Golden Hour Cine',
    stockCode: '2383 Warm',
    description: 'Sun-drenched amber highlights, rosy skin midtones, and warm print-film density.',
    swatches: ['#2b1d14', '#b86f38', '#f5cb86'],
    recommendedFlare: 'gold',
    grade: {
      exposure: 0.1,
      contrast: 14,
      highlights: -6,
      shadows: 6,
      saturation: 16,
      temperature: 6400,
      tint: 6,
      grain: 16,
      halation: 30,
      vignette: 24,
    },
  },
];

export const SHUTTER_SPEEDS = [
  '1/24',
  '1/48',
  '1/60',
  '1/120',
  '1/240',
  '1/500',
  '1/1000',
  '1/2000',
];

export const ZOOM_STOPS = [
  { zoom: 0.5, label: '0.5×', mm: 13 },
  { zoom: 1, label: '1×', mm: 24 },
  { zoom: 2, label: '2×', mm: 48 },
  { zoom: 5, label: '5×', mm: 120 },
  { zoom: 10, label: '10×', mm: 240 },
  { zoom: 30, label: '30×', mm: 720 },
];

export const DEFAULT_OPTICS: CameraOpticsState = {
  mode: 'cinematic',
  resolution: '4K',
  fps: 60,
  iso: 200,
  shutterSpeed: '1/120',
  ev: 0,
  aperture: 1.4,
  bokehShape: 'anamorphic-oval',
  bokehDepthFalloff: 0.58,
  focusPoint: { x: 0.52, y: 0.46 },
  manualFocusDistance: 2.4,
  zoom: 1,
  pan: { x: 0, y: 0 },
  superResClarity: 62,
  anamorphicRatio: '1.55x',
  anamorphicFlare: 'cobalt',
  anamorphicFlareStrength: 48,
  gridOverlay: true,
  focusPeaking: false,
  zebraWarning: false,
  showHistogram: true,
  gimbalMotion: true,
  splitCompare: false,
  splitPosition: 0.5,
};

export const DEFAULT_GRADE: ColorGradeState = {
  baseLut: 'vision3_500t',
  lutLabel: 'Kodak Vision3 500T',
  ...BUILTIN_LUTS[1].grade,
};

export function zoomToFocalLengthMm(zoom: number): number {
  return Math.round(zoom * 24);
}
