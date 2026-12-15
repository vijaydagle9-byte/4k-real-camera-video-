import React, { useState } from 'react';
import { BookmarkPlus, Check, Loader2, Sliders, Wand2 } from 'lucide-react';
import { captureCanvasBase64Jpeg } from '../engine/webglCinemaEngine';
import { useCloudVault } from '../context/CloudVaultContext';
import {
  BUILTIN_LUTS,
  type AiDirectorReport,
  type AnamorphicFlareTint,
  type BuiltInLutId,
  type CameraOpticsState,
  type ColorGradeState,
} from '../types/camera';

interface AiDirectorPanelProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  optics: CameraOpticsState;
  grade: ColorGradeState;
  onUpdateOptics: (patch: Partial<CameraOpticsState>) => void;
  onUpdateGrade: (patch: Partial<ColorGradeState>) => void;
  onDirectorNoteReady: (note: string) => void;
}

interface GeneratedLook {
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
}

const LOOK_SUGGESTIONS = [
  'Wong Kar-wai rain-soaked 35mm neon tungsten',
  '1970s Mumbai monsoon documentary film print',
  'Dune desert anamorphic bleach bypass',
  'Christopher Nolan IMAX crisp alpine steel',
];

export function AiDirectorPanel({
  canvasRef,
  optics,
  grade,
  onUpdateOptics,
  onUpdateGrade,
  onDirectorNoteReady,
}: AiDirectorPanelProps) {
  const { saveCustomPreset } = useCloudVault();

  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [report, setReport] = useState<AiDirectorReport | null>(null);
  const [appliedReport, setAppliedReport] = useState(false);

  const [lookPrompt, setLookPrompt] = useState('');
  const [generatingLook, setGeneratingLook] = useState(false);
  const [lookError, setLookError] = useState<string | null>(null);
  const [generatedLook, setGeneratedLook] = useState<GeneratedLook | null>(null);
  const [savedGenerated, setSavedGenerated] = useState(false);

  const handleAnalyzeFrame = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setAnalyzing(true);
    setAnalyzeError(null);
    setAppliedReport(false);

    try {
      const imageBase64 = captureCanvasBase64Jpeg(canvas, 768);
      if (!imageBase64) {
        throw new Error('Viewfinder frame is not ready yet.');
      }

      const res = await fetch('/api/ai/analyze-frame', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          currentSettings: {
            mode: optics.mode,
            iso: optics.iso,
            shutterSpeed: optics.shutterSpeed,
            aperture: optics.aperture,
            zoom: optics.zoom,
            anamorphicRatio: optics.anamorphicRatio,
            lut: grade.lutLabel,
            kelvin: grade.temperature,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'AI Director analysis failed.');
      }

      const nextReport = data as AiDirectorReport;
      setReport(nextReport);
      onDirectorNoteReady(`${nextReport.shotTitle}: ${nextReport.sceneSummary}`);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Unable to analyze current frame.');
    } finally {
      setAnalyzing(false);
    }
  };

  const applyDirectorSetup = () => {
    if (!report) return;
    const rec = report.recommendedSettings;
    const matchedLut = BUILTIN_LUTS.find((l) => l.id === rec.baseLut);
    onUpdateOptics({
      iso: rec.iso,
      shutterSpeed: rec.shutterSpeed,
      aperture: rec.aperture,
      anamorphicRatio: rec.anamorphicRatio,
      anamorphicFlare: rec.anamorphicFlare,
    });
    onUpdateGrade({
      baseLut: rec.baseLut,
      lutLabel: matchedLut ? matchedLut.name : 'AI Calibrated',
      exposure: rec.exposure,
      contrast: rec.contrast,
      highlights: rec.highlights,
      shadows: rec.shadows,
      saturation: rec.saturation,
      temperature: rec.kelvin,
      tint: rec.tint,
      grain: rec.grain,
      halation: rec.halation,
      vignette: rec.vignette,
    });
    setAppliedReport(true);
  };

  const handleGenerateLook = async (promptOverride?: string) => {
    const promptText = (promptOverride ?? lookPrompt).trim();
    if (!promptText) return;
    if (promptOverride) setLookPrompt(promptOverride);

    setGeneratingLook(true);
    setLookError(null);
    setSavedGenerated(false);

    try {
      const imageBase64 = canvasRef.current ? captureCanvasBase64Jpeg(canvasRef.current, 512) : '';
      const res = await fetch('/api/ai/generate-grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lookPrompt: promptText,
          imageBase64,
          mimeType: 'image/jpeg',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'AI Colorist failed to generate look.');
      }

      const look = data as GeneratedLook;
      setGeneratedLook(look);

      // Immediately apply generated LUT live to the viewfinder
      onUpdateGrade({
        baseLut: look.baseLut,
        lutLabel: look.name,
        exposure: look.exposure,
        contrast: look.contrast,
        highlights: look.highlights,
        shadows: look.shadows,
        saturation: look.saturation,
        temperature: look.temperature,
        tint: look.tint,
        grain: look.grain,
        halation: look.halation,
        vignette: look.vignette,
      });
      onUpdateOptics({ anamorphicFlare: look.anamorphicFlare });
      onDirectorNoteReady(`${look.name}: ${look.description}`);
    } catch (err) {
      setLookError(err instanceof Error ? err.message : 'Unable to generate color grade.');
    } finally {
      setGeneratingLook(false);
    }
  };

  const handleSaveGeneratedLook = async () => {
    if (!generatedLook) return;
    await saveCustomPreset(generatedLook);
    setSavedGenerated(true);
  };

  return (
    <div className="bg-[#101012] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-5">
      <div>
        <h2 className="text-sm font-semibold text-zinc-100">AI Cinematography Director</h2>
        <p className="text-xs text-zinc-400">
          Live frame optics analysis & prompt-driven 35mm color synthesis
        </p>
      </div>

      {/* Section 1: Live Frame Director Analysis */}
      <section className="space-y-3 pt-2 border-t border-white/[0.07]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-200">Scene & Exposure Analysis</span>
          <button
            type="button"
            disabled={analyzing}
            onClick={() => void handleAnalyzeFrame()}
            className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 font-semibold text-xs flex items-center gap-1.5 transition-colors min-h-[38px]"
          >
            {analyzing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sliders className="w-3.5 h-3.5" />
            )}
            <span>{analyzing ? 'Analyzing Frame...' : 'Analyze Current Frame'}</span>
          </button>
        </div>

        {analyzeError ? (
          <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-lg p-3">
            {analyzeError}
          </p>
        ) : null}

        {report ? (
          <div className="space-y-3 bg-black/40 border border-white/[0.08] rounded-xl p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">{report.shotTitle}</h3>
                <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                  {report.sceneSummary}
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs text-zinc-300 leading-relaxed pt-2 border-t border-white/[0.07]">
              <div>
                <span className="text-zinc-500">Lighting · </span>
                {report.lightingAssessment}
              </div>
              <div>
                <span className="text-zinc-500">Framing & Focus · </span>
                {report.compositionNotes}
              </div>
            </div>

            <div className="font-mono-tabular text-[11px] text-zinc-400 pt-2 border-t border-white/[0.07]">
              ISO {report.recommendedSettings.iso} · {report.recommendedSettings.shutterSpeed}s · f/
              {report.recommendedSettings.aperture.toFixed(1)} ·{' '}
              {report.recommendedSettings.kelvin}K · {report.recommendedSettings.anamorphicRatio}
            </div>

            <button
              type="button"
              onClick={applyDirectorSetup}
              className="w-full py-2.5 px-4 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors min-h-[40px]"
            >
              {appliedReport ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Director Setup Applied Live</span>
                </>
              ) : (
                <span>Apply Director Optics & Grade</span>
              )}
            </button>
          </div>
        ) : (
          <p className="text-xs text-zinc-500 leading-relaxed">
            Captures the live viewfinder frame and recommends calibrated ISO, shutter, f-stop bokeh,
            anamorphic flare, and film color balance tailored to your scene.
          </p>
        )}
      </section>

      {/* Section 2: Prompt-to-LUT AI Colorist */}
      <section className="space-y-3 pt-3 border-t border-white/[0.07]">
        <div className="text-xs font-medium text-zinc-200">Prompt-to-LUT Film Colorist</div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleGenerateLook();
          }}
          className="space-y-2"
        >
          <textarea
            rows={2}
            value={lookPrompt}
            onChange={(e) => setLookPrompt(e.target.value)}
            placeholder="Describe a cinema look (e.g. 1990s Tokyo twilight 500T with soft cyan shadows and cobalt flare)"
            className="w-full px-3 py-2 text-xs rounded-lg bg-black/50 border border-white/10 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500 resize-none"
          />
          <button
            type="submit"
            disabled={generatingLook || !lookPrompt.trim()}
            className="w-full py-2.5 px-4 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-50 text-zinc-100 font-medium text-xs flex items-center justify-center gap-2 transition-colors min-h-[40px]"
          >
            {generatingLook ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wand2 className="w-3.5 h-3.5 text-amber-400" />
            )}
            <span>{generatingLook ? 'Synthesizing Film LUT...' : 'Generate & Apply Live Grade'}</span>
          </button>
        </form>

        <div className="space-y-1.5">
          <div className="text-[11px] text-zinc-500">Quick Reference Looks</div>
          <div className="flex flex-col gap-1">
            {LOOK_SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                disabled={generatingLook}
                onClick={() => void handleGenerateLook(s)}
                className="text-left px-2.5 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] transition-colors truncate"
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {lookError ? (
          <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-lg p-3">
            {lookError}
          </p>
        ) : null}

        {generatedLook ? (
          <div className="space-y-2.5 bg-black/40 border border-amber-500/30 rounded-xl p-3.5">
            <div>
              <div className="text-xs font-semibold text-amber-300">{generatedLook.name}</div>
              <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                {generatedLook.description}
              </p>
            </div>
            <div className="font-mono-tabular text-[11px] text-zinc-400">
              {generatedLook.temperature}K · Contrast {generatedLook.contrast} · Grain{' '}
              {generatedLook.grain}% · Halation {generatedLook.halation}%
            </div>
            <button
              type="button"
              disabled={savedGenerated}
              onClick={() => void handleSaveGeneratedLook()}
              className="w-full py-2 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              {savedGenerated ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Saved to Cloud Presets</span>
                </>
              ) : (
                <>
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>Save LUT to Cloud Vault</span>
                </>
              )}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
