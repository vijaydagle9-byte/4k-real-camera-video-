import { CloudUpload, RotateCcw } from 'lucide-react';
import {
  DEFAULT_OPTICS,
  SHUTTER_SPEEDS,
  type AnamorphicFlareTint,
  type AnamorphicRatio,
  type CameraOpticsState,
  type ColorGradeState,
} from '../types/camera';
import { useCloudVault } from '../context/CloudVaultContext';

interface ProManualDeckProps {
  optics: CameraOpticsState;
  grade: ColorGradeState;
  onUpdateOptics: (patch: Partial<CameraOpticsState>) => void;
  onUpdateGrade: (patch: Partial<ColorGradeState>) => void;
}

const ANAMORPHIC_RATIOS: { id: AnamorphicRatio; label: string }[] = [
  { id: 'off', label: '16:9 Off' },
  { id: '1.33x', label: '1.33×' },
  { id: '1.55x', label: '1.55×' },
  { id: '1.8x', label: '1.8× Scope' },
];

const FLARE_TINTS: { id: AnamorphicFlareTint; label: string; dot: string }[] = [
  { id: 'none', label: 'Off', dot: 'bg-zinc-600' },
  { id: 'cobalt', label: 'Cobalt', dot: 'bg-blue-400' },
  { id: 'amber', label: 'Amber', dot: 'bg-amber-400' },
  { id: 'gold', label: 'Gold', dot: 'bg-yellow-300' },
];

export function ProManualDeck({
  optics,
  grade,
  onUpdateOptics,
  onUpdateGrade,
}: ProManualDeckProps) {
  const { user, autoCloudBackup, saveCameraDefaultsToCloud } = useCloudVault();

  const handleSaveDefaults = async () => {
    await saveCameraDefaultsToCloud({
      defaultResolution: optics.resolution,
      defaultFps: optics.fps,
      defaultLutId: grade.baseLut,
      anamorphicRatio: optics.anamorphicRatio,
      gridOverlay: optics.gridOverlay,
      focusPeaking: optics.focusPeaking,
      zebraWarning: optics.zebraWarning,
      autoCloudBackup,
    });
  };

  return (
    <div className="bg-[#101012] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Pro Manual Optics</h2>
          <p className="text-xs text-zinc-400">Sensor exposure, bokeh depth & anamorphic glass</p>
        </div>
        <button
          type="button"
          onClick={() => onUpdateOptics(DEFAULT_OPTICS)}
          className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
          title="Reset optics to cinema defaults"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {/* Exposure Triangle */}
      <section className="space-y-3.5 pt-1 border-t border-white/[0.07]">
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span className="font-medium text-zinc-200">Exposure & Sensor</span>
          <div className="flex items-center gap-1.5">
            {(['4K', '1080P'] as const).map((res) => (
              <button
                key={res}
                type="button"
                onClick={() => onUpdateOptics({ resolution: res })}
                className={`px-2 py-1 rounded text-[11px] font-mono-tabular transition-colors ${
                  optics.resolution === res
                    ? 'bg-amber-500 text-zinc-950 font-semibold'
                    : 'bg-white/[0.06] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {res}
              </button>
            ))}
          </div>
        </div>

        {/* ISO */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">ISO Sensitivity</span>
            <span className="font-mono-tabular text-zinc-100">ISO {optics.iso}</span>
          </div>
          <input
            aria-label="ISO sensitivity"
            type="range"
            min={50}
            max={6400}
            step={50}
            value={optics.iso}
            onChange={(e) => onUpdateOptics({ iso: Number(e.target.value) })}
            className="cinema-slider w-full"
          />
        </div>

        {/* Shutter Speed */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">Shutter Speed</span>
            <span className="font-mono-tabular text-zinc-100">{optics.shutterSpeed}s</span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {SHUTTER_SPEEDS.map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => onUpdateOptics({ shutterSpeed: spd })}
                className={`py-1.5 rounded-md font-mono-tabular text-[11px] transition-colors ${
                  optics.shutterSpeed === spd
                    ? 'bg-amber-500 text-zinc-950 font-semibold'
                    : 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09]'
                }`}
              >
                {spd}
              </button>
            ))}
          </div>
        </div>

        {/* EV Exposure Compensation */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">EV Compensation</span>
            <span className="font-mono-tabular text-zinc-100">
              {optics.ev >= 0 ? `+${optics.ev.toFixed(1)}` : optics.ev.toFixed(1)} EV
            </span>
          </div>
          <input
            aria-label="Exposure compensation"
            type="range"
            min={-3}
            max={3}
            step={0.1}
            value={optics.ev}
            onChange={(e) => onUpdateOptics({ ev: Number(e.target.value) })}
            className="cinema-slider w-full"
          />
        </div>

        {/* White Balance Kelvin */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">White Balance</span>
            <span className="font-mono-tabular text-zinc-100">{grade.temperature}K</span>
          </div>
          <input
            aria-label="White balance kelvin"
            type="range"
            min={2500}
            max={9500}
            step={50}
            value={grade.temperature}
            onChange={(e) => onUpdateGrade({ temperature: Number(e.target.value) })}
            className="cinema-slider w-full"
          />
        </div>
      </section>

      {/* Cinematic Bokeh & 30x Super-Res Clarity */}
      <section className="space-y-3.5 pt-3 border-t border-white/[0.07]">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-zinc-200">Cinematic Bokeh & Clarity</span>
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'circular', label: 'Prime' },
                { id: 'anamorphic-oval', label: 'Oval' },
              ] as const
            ).map((shape) => (
              <button
                key={shape.id}
                type="button"
                onClick={() => onUpdateOptics({ bokehShape: shape.id })}
                className={`px-2 py-1 rounded text-[11px] transition-colors ${
                  optics.bokehShape === shape.id
                    ? 'bg-zinc-100 text-zinc-950 font-semibold'
                    : 'bg-white/[0.06] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {shape.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">Aperture Depth</span>
            <span className="font-mono-tabular text-zinc-100">f/{optics.aperture.toFixed(1)}</span>
          </div>
          <input
            aria-label="Aperture f-stop"
            type="range"
            min={1.2}
            max={16}
            step={0.2}
            value={optics.aperture}
            onChange={(e) => onUpdateOptics({ aperture: Number(e.target.value) })}
            className="cinema-slider w-full"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">30× Clear-Zoom Super-Res</span>
            <span className="font-mono-tabular text-zinc-100">{optics.superResClarity}%</span>
          </div>
          <input
            aria-label="Clear zoom optical clarity"
            type="range"
            min={0}
            max={100}
            step={2}
            value={optics.superResClarity}
            onChange={(e) => onUpdateOptics({ superResClarity: Number(e.target.value) })}
            className="cinema-slider w-full"
          />
        </div>
      </section>

      {/* Anamorphic Lens Emulation */}
      <section className="space-y-3 pt-3 border-t border-white/[0.07]">
        <div className="text-xs font-medium text-zinc-200">Anamorphic Lens Emulation</div>

        <div className="grid grid-cols-4 gap-1">
          {ANAMORPHIC_RATIOS.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onUpdateOptics({ anamorphicRatio: r.id })}
              className={`py-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                optics.anamorphicRatio === r.id
                  ? 'bg-amber-500 text-zinc-950 font-semibold'
                  : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1]'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">Horizontal Streak Flare</span>
            <span className="font-mono-tabular text-zinc-300">
              {optics.anamorphicFlare === 'none' ? 'Off' : `${optics.anamorphicFlareStrength}%`}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {FLARE_TINTS.map((tint) => (
              <button
                key={tint.id}
                type="button"
                onClick={() => onUpdateOptics({ anamorphicFlare: tint.id })}
                className={`py-1.5 px-2 rounded-md text-[11px] flex items-center justify-center gap-1.5 transition-colors ${
                  optics.anamorphicFlare === tint.id
                    ? 'bg-white/15 text-zinc-100 border border-white/20'
                    : 'bg-white/[0.04] text-zinc-400 hover:bg-white/[0.08]'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${tint.dot}`} />
                <span>{tint.label}</span>
              </button>
            ))}
          </div>
          {optics.anamorphicFlare !== 'none' ? (
            <input
              aria-label="Anamorphic streak flare strength"
              type="range"
              min={10}
              max={100}
              step={2}
              value={optics.anamorphicFlareStrength}
              onChange={(e) =>
                onUpdateOptics({ anamorphicFlareStrength: Number(e.target.value) })
              }
              className="cinema-slider w-full"
            />
          ) : null}
        </div>
      </section>

      {/* Cinematographer Monitor Assists */}
      <section className="space-y-2.5 pt-3 border-t border-white/[0.07]">
        <div className="text-xs font-medium text-zinc-200">Monitor Assists</div>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { key: 'gridOverlay', label: 'Rule of Thirds' },
              { key: 'focusPeaking', label: 'Focus Peaking' },
              { key: 'zebraWarning', label: 'Zebras (94 IRE)' },
              { key: 'showHistogram', label: 'RGB Histogram' },
              { key: 'splitCompare', label: 'Split Before/After' },
              { key: 'gimbalMotion', label: 'Gimbal Motion' },
            ] as const
          ).map((toggle) => {
            const active = optics[toggle.key];
            return (
              <button
                key={toggle.key}
                type="button"
                onClick={() => onUpdateOptics({ [toggle.key]: !active })}
                className={`px-3 py-2 rounded-lg text-xs font-medium text-left transition-colors min-h-[38px] ${
                  active
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                    : 'bg-white/[0.04] text-zinc-400 border border-transparent hover:bg-white/[0.08] hover:text-zinc-200'
                }`}
              >
                {toggle.label}
              </button>
            );
          })}
        </div>

        {user ? (
          <button
            type="button"
            onClick={() => void handleSaveDefaults()}
            className="w-full mt-2 py-2 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] text-xs font-medium text-zinc-200 flex items-center justify-center gap-2 transition-colors min-h-[38px]"
          >
            <CloudUpload className="w-3.5 h-3.5 text-amber-400" />
            <span>Save Camera Rig Defaults to Cloud</span>
          </button>
        ) : null}
      </section>
    </div>
  );
}
