import React, { useState } from 'react';
import { BookmarkPlus, Columns2, RotateCcw, Trash2 } from 'lucide-react';
import { useCloudVault } from '../context/CloudVaultContext';
import {
  BUILTIN_LUTS,
  DEFAULT_GRADE,
  type BuiltInLutPreset,
  type CameraOpticsState,
  type CloudPresetRecord,
  type ColorGradeState,
} from '../types/camera';

interface ColorLabPanelProps {
  optics: CameraOpticsState;
  grade: ColorGradeState;
  onUpdateOptics: (patch: Partial<CameraOpticsState>) => void;
  onUpdateGrade: (patch: Partial<ColorGradeState>) => void;
}

export function ColorLabPanel({
  optics,
  grade,
  onUpdateOptics,
  onUpdateGrade,
}: ColorLabPanelProps) {
  const { presets, saveCustomPreset, deleteCustomPreset, user } = useCloudVault();
  const [presetName, setPresetName] = useState('');
  const [presetDesc, setPresetDesc] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const applyBuiltInLut = (lut: BuiltInLutPreset) => {
    onUpdateGrade({
      baseLut: lut.id,
      lutLabel: lut.name,
      ...lut.grade,
    });
    if (optics.anamorphicRatio !== 'off') {
      onUpdateOptics({ anamorphicFlare: lut.recommendedFlare });
    }
  };

  const applyCloudPreset = (preset: CloudPresetRecord) => {
    onUpdateGrade({
      baseLut: preset.baseLut,
      lutLabel: preset.name,
      exposure: preset.exposure,
      contrast: preset.contrast,
      highlights: preset.highlights,
      shadows: preset.shadows,
      saturation: preset.saturation,
      temperature: preset.temperature,
      tint: preset.tint,
      grain: preset.grain,
      halation: preset.halation,
      vignette: preset.vignette,
    });
    onUpdateOptics({ anamorphicFlare: preset.anamorphicFlare });
  };

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed) return;
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveCustomPreset({
        name: trimmed.slice(0, 60),
        description:
          presetDesc.trim().slice(0, 240) || `Custom ${grade.lutLabel} film grading profile`,
        baseLut: grade.baseLut,
        exposure: grade.exposure,
        contrast: grade.contrast,
        highlights: grade.highlights,
        shadows: grade.shadows,
        saturation: grade.saturation,
        temperature: grade.temperature,
        tint: grade.tint,
        grain: grade.grain,
        halation: grade.halation,
        vignette: grade.vignette,
        anamorphicFlare: optics.anamorphicFlare,
      });
      setPresetName('');
      setPresetDesc('');
      setFeedback(
        saved.synced ? 'Saved & synced to Cloud Vault.' : 'Saved locally (sign in to cloud sync).',
      );
    } finally {
      setSaving(false);
    }
  };

  const sliders: {
    key: keyof Omit<ColorGradeState, 'baseLut' | 'lutLabel'>;
    label: string;
    min: number;
    max: number;
    step: number;
    format: (v: number) => string;
  }[] = [
    {
      key: 'exposure',
      label: 'Exposure',
      min: -2.5,
      max: 2.5,
      step: 0.05,
      format: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`,
    },
    {
      key: 'contrast',
      label: 'Filmic Contrast',
      min: -60,
      max: 80,
      step: 1,
      format: (v) => `${v >= 0 ? '+' : ''}${v}`,
    },
    {
      key: 'highlights',
      label: 'Highlights Roll-Off',
      min: -80,
      max: 80,
      step: 1,
      format: (v) => `${v >= 0 ? '+' : ''}${v}`,
    },
    {
      key: 'shadows',
      label: 'Shadows Lift',
      min: -80,
      max: 80,
      step: 1,
      format: (v) => `${v >= 0 ? '+' : ''}${v}`,
    },
    {
      key: 'saturation',
      label: 'Chroma Saturation',
      min: -100,
      max: 80,
      step: 1,
      format: (v) => `${v >= 0 ? '+' : ''}${v}`,
    },
    {
      key: 'temperature',
      label: 'Kelvin Warmth',
      min: 2500,
      max: 9500,
      step: 50,
      format: (v) => `${v}K`,
    },
    {
      key: 'tint',
      label: 'Green / Magenta Tint',
      min: -50,
      max: 50,
      step: 1,
      format: (v) => `${v >= 0 ? '+' : ''}${v}`,
    },
    {
      key: 'grain',
      label: '35mm Film Grain',
      min: 0,
      max: 100,
      step: 1,
      format: (v) => `${v}%`,
    },
    {
      key: 'halation',
      label: 'Highlight Halation',
      min: 0,
      max: 100,
      step: 1,
      format: (v) => `${v}%`,
    },
    {
      key: 'vignette',
      label: 'Optical Vignette',
      min: 0,
      max: 100,
      step: 1,
      format: (v) => `${v}%`,
    },
  ];

  return (
    <div className="bg-[#101012] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Film Color Lab</h2>
          <p className="text-xs text-zinc-400">Real-time 35mm LUT stocks & fine DI grading</p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onUpdateOptics({ splitCompare: !optics.splitCompare })}
            title="Toggle split-screen before/after grade comparison"
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
              optics.splitCompare
                ? 'bg-amber-500 text-zinc-950 font-semibold'
                : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.11]'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>Compare</span>
          </button>
          <button
            type="button"
            onClick={() => onUpdateGrade(DEFAULT_GRADE)}
            title="Reset color grade"
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Film Stock LUT Grid */}
      <section className="space-y-2.5">
        <div className="text-xs font-medium text-zinc-200">Cinema Film Stocks</div>
        <div className="grid grid-cols-2 gap-2">
          {BUILTIN_LUTS.map((lut) => {
            const active = grade.baseLut === lut.id && grade.lutLabel === lut.name;
            return (
              <button
                key={lut.id}
                type="button"
                onClick={() => applyBuiltInLut(lut)}
                className={`p-2.5 rounded-xl text-left border transition-colors ${
                  active
                    ? 'bg-amber-500/12 border-amber-500/50'
                    : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.07]'
                }`}
              >
                <div className="flex h-1.5 rounded-full overflow-hidden mb-2">
                  {lut.swatches.map((hex, idx) => (
                    <span key={idx} style={{ backgroundColor: hex }} className="flex-1" />
                  ))}
                </div>
                <div className="text-xs font-medium text-zinc-100 truncate">{lut.name}</div>
                <div className="text-[11px] font-mono-tabular text-zinc-500 truncate">
                  {lut.stockCode}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Real-Time Grading Sliders */}
      <section className="space-y-2.5 pt-3 border-t border-white/[0.07]">
        <div className="text-xs font-medium text-zinc-200">Real-Time Tone & Film Texture</div>
        <div className="space-y-2">
          {sliders.map((s) => (
            <div key={s.key} className="space-y-0.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">{s.label}</span>
                <span className="font-mono-tabular text-zinc-100">{s.format(grade[s.key])}</span>
              </div>
              <input
                aria-label={s.label}
                type="range"
                min={s.min}
                max={s.max}
                step={s.step}
                value={grade[s.key]}
                onChange={(e) => onUpdateGrade({ [s.key]: Number(e.target.value) })}
                className="cinema-slider w-full"
              />
            </div>
          ))}
        </div>
      </section>

      {/* Save Custom LUT Preset to Cloud Vault */}
      <section className="space-y-2.5 pt-3 border-t border-white/[0.07]">
        <div className="text-xs font-medium text-zinc-200">
          Save Custom Preset {user ? '· Cloud Synced' : '· Local Vault'}
        </div>
        <form onSubmit={(e) => void handleSavePreset(e)} className="space-y-2">
          <input
            type="text"
            maxLength={60}
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="Preset name (e.g. Mumbai Dusk 500T)"
            className="w-full px-3 py-2 text-xs rounded-lg bg-black/50 border border-white/10 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
          />
          <input
            type="text"
            maxLength={200}
            value={presetDesc}
            onChange={(e) => setPresetDesc(e.target.value)}
            placeholder="Optional colorist notes"
            className="w-full px-3 py-2 text-xs rounded-lg bg-black/50 border border-white/10 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
          />
          <button
            type="submit"
            disabled={saving || !presetName.trim()}
            className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors min-h-[40px]"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving Preset...' : 'Save LUT Preset'}</span>
          </button>
        </form>
        {feedback ? <p className="text-xs text-amber-300">{feedback}</p> : null}

        {presets.length > 0 ? (
          <div className="pt-2 space-y-1.5">
            <div className="text-[11px] text-zinc-400">Your Saved Presets ({presets.length})</div>
            {presets.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/[0.04] border border-white/[0.07]"
              >
                <button
                  type="button"
                  onClick={() => applyCloudPreset(p)}
                  className="flex-1 text-left min-w-0"
                >
                  <div className="text-xs font-medium text-zinc-100 truncate">{p.name}</div>
                  <div className="text-[11px] text-zinc-500 truncate">
                    {p.temperature}K · Grain {p.grain}% · {p.synced ? 'Cloud' : 'Local'}
                  </div>
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${p.name}`}
                  onClick={() => void deleteCustomPreset(p)}
                  className="p-1.5 rounded text-zinc-500 hover:text-rose-400 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
