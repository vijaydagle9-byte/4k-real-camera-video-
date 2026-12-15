import { useEffect, useState } from 'react';
import {
  Cloud,
  CloudUpload,
  Download,
  Film,
  Heart,
  Play,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { useCloudVault } from '../context/CloudVaultContext';
import { getLocalMediaBlob } from '../lib/localMediaStore';
import {
  BUILTIN_LUTS,
  STUDIO_PLATES,
  type CameraOpticsState,
  type CaptureManifestRecord,
  type CaptureMode,
  type CloudPresetRecord,
  type ColorGradeState,
  type SourceFeedId,
} from '../types/camera';

interface CloudVaultViewProps {
  onLoadLookToViewfinder: (
    opticsPatch: Partial<CameraOpticsState>,
    gradePatch: Partial<ColorGradeState>,
    sourceFeed?: SourceFeedId,
  ) => void;
  onReturnToViewfinder: () => void;
}

type VaultFilter = 'all' | CaptureMode | 'favorites';

function CapturePreviewMedia({
  capture,
  playbackRate,
  interactive,
}: {
  capture: CaptureManifestRecord;
  playbackRate: number;
  interactive: boolean;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string | null>(null);

  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;

    async function load() {
      const stored = await getLocalMediaBlob(capture.localAssetId);
      if (cancelled || !stored) return;
      activeUrl = URL.createObjectURL(stored.blob);
      setBlobUrl(activeUrl);
      setMimeType(stored.mimeType);
    }

    void load();
    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [capture.localAssetId]);

  const fallbackPlate = STUDIO_PLATES.find((p) => p.id === capture.sourceType);

  if (blobUrl && mimeType?.startsWith('video/')) {
    return (
      <video
        src={blobUrl}
        controls={interactive}
        autoPlay={interactive}
        loop
        muted={!interactive}
        playsInline
        ref={(el) => {
          if (el) el.playbackRate = playbackRate;
        }}
        className="w-full h-full object-cover"
      />
    );
  }

  if (blobUrl) {
    return (
      <img
        src={blobUrl}
        alt={capture.title}
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover"
      />
    );
  }

  if (fallbackPlate) {
    return (
      <img
        src={fallbackPlate.src}
        alt={capture.title}
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover opacity-85"
      />
    );
  }

  // Palette-based graceful fallback when viewing cloud-synced metadata across devices
  const c0 = capture.palette[0] || '#18181b';
  const c1 = capture.palette[2] || '#3f3f46';
  return (
    <div
      style={{ background: `linear-gradient(135deg, ${c0} 0%, ${c1} 100%)` }}
      className="w-full h-full flex flex-col items-center justify-center p-4 text-center"
    >
      <Film className="w-7 h-7 text-white/70 mb-2" />
      <span className="text-xs font-medium text-white/90">{capture.lutName}</span>
      <span className="text-[11px] font-mono-tabular text-white/60 mt-0.5">
        {capture.resolution} · {capture.focalLengthMm}mm
      </span>
    </div>
  );
}

export function CloudVaultView({
  onLoadLookToViewfinder,
  onReturnToViewfinder,
}: CloudVaultViewProps) {
  const {
    user,
    syncing,
    autoCloudBackup,
    setAutoCloudBackup,
    captures,
    presets,
    lastSyncMessage,
    signInWithGoogle,
    toggleFavoriteCapture,
    updateCaptureDetails,
    deleteCaptureRecord,
    deleteCustomPreset,
    syncLocalItemsToCloud,
  } = useCloudVault();

  const [filter, setFilter] = useState<VaultFilter>('all');
  const [selected, setSelected] = useState<CaptureManifestRecord | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const pendingSyncCount =
    captures.filter((c) => !c.synced).length + presets.filter((p) => !p.synced).length;

  const filteredCaptures = captures.filter((c) => {
    if (filter === 'all') return true;
    if (filter === 'favorites') return c.isFavorite;
    return c.mode === filter;
  });

  const openLightbox = (capture: CaptureManifestRecord) => {
    setSelected(capture);
    setEditTitle(capture.title);
    setEditNotes(capture.aiNotes);
    setPlaybackRate(capture.mode === 'slomo' ? 0.25 : 1);
  };

  const handleSaveDetails = async () => {
    if (!selected) return;
    setSavingEdit(true);
    try {
      await updateCaptureDetails(selected, editTitle, editNotes);
      setSelected((curr) =>
        curr ? { ...curr, title: editTitle.trim() || curr.title, aiNotes: editNotes.trim() } : null,
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDownloadOriginal = async (capture: CaptureManifestRecord) => {
    const stored = await getLocalMediaBlob(capture.localAssetId);
    if (!stored) return;
    const url = URL.createObjectURL(stored.blob);
    const a = document.createElement('a');
    a.href = url;
    const ext = stored.mimeType.includes('video') ? 'webm' : 'png';
    a.download = `${capture.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLoadCaptureLook = (capture: CaptureManifestRecord) => {
    const matchedLut = BUILTIN_LUTS.find((l) => l.name === capture.lutName);
    onLoadLookToViewfinder(
      {
        mode: capture.mode,
        zoom: capture.zoomLevel,
        iso: capture.iso,
        shutterSpeed: capture.shutterSpeed,
        aperture: capture.aperture,
        anamorphicRatio: capture.anamorphicRatio,
      },
      matchedLut
        ? {
            baseLut: matchedLut.id,
            lutLabel: matchedLut.name,
            ...matchedLut.grade,
            temperature: capture.kelvin,
          }
        : { temperature: capture.kelvin, lutLabel: capture.lutName },
      capture.sourceType !== 'upload' ? capture.sourceType : undefined,
    );
    setSelected(null);
  };

  const handleLoadPresetLook = (preset: CloudPresetRecord) => {
    onLoadLookToViewfinder(
      { anamorphicFlare: preset.anamorphicFlare },
      {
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
      },
    );
  };

  return (
    <div className="space-y-8">
      {/* Cloud Backup Header Strip */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-white/10">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            Cloud Media Vault
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 mt-1.5 font-mono-tabular">
            <span>{captures.length} Captures</span>
            <span aria-hidden="true">·</span>
            <span>{presets.length} Saved LUT Presets</span>
            <span aria-hidden="true">·</span>
            <span>{user ? 'Firebase Cloud Backup Active' : 'Local Storage Mode'}</span>
            {lastSyncMessage ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300">{lastSyncMessage}</span>
              </>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setAutoCloudBackup(!autoCloudBackup)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors min-h-[40px] ${
              autoCloudBackup
                ? 'bg-amber-500/12 border-amber-500/40 text-amber-300'
                : 'bg-white/[0.04] border-white/10 text-zinc-400'
            }`}
          >
            Auto-Backup: {autoCloudBackup ? 'On' : 'Off'}
          </button>

          {user ? (
            <button
              type="button"
              disabled={syncing || pendingSyncCount === 0}
              onClick={() => void syncLocalItemsToCloud()}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-zinc-950 font-semibold text-xs flex items-center gap-2 transition-colors min-h-[40px]"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              <span>
                {syncing
                  ? 'Syncing...'
                  : pendingSyncCount > 0
                    ? `Back Up ${pendingSyncCount} Local Item${pendingSyncCount === 1 ? '' : 's'}`
                    : 'All Synced'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs flex items-center gap-2 transition-colors min-h-[40px]"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Connect Google Cloud Backup</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#101012] border border-white/10 rounded-xl overflow-x-auto">
          {(
            [
              { id: 'all', label: 'All Media' },
              { id: 'photo', label: '4K Photos' },
              { id: 'video', label: '4K Video' },
              { id: 'cinematic', label: 'Cinematic' },
              { id: 'slomo', label: '120fps Slow-Mo' },
              { id: 'favorites', label: 'Favorites' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                filter === tab.id
                  ? 'bg-zinc-100 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onReturnToViewfinder}
          className="text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors"
        >
          Return to 4K Viewfinder
        </button>
      </div>

      {/* Captures Bento/Masonry Grid */}
      {filteredCaptures.length === 0 ? (
        <div className="bg-[#101012] border border-white/10 rounded-2xl p-12 text-center space-y-3">
          <Film className="w-8 h-8 text-zinc-500 mx-auto" />
          <h2 className="text-base font-medium text-zinc-200">No captures in this view yet</h2>
          <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
            Shoot a 4K RAW still, record a 4K60 cinema clip, or capture 120fps slow-motion footage
            from the Viewfinder to build your Cloud Vault.
          </p>
          <button
            type="button"
            onClick={onReturnToViewfinder}
            className="mt-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs transition-colors"
          >
            Open 4K Viewfinder
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredCaptures.map((cap) => {
            const isVideo = cap.durationSec > 0;
            return (
              <article
                key={cap.id}
                className="group bg-[#101012] border border-white/10 rounded-2xl overflow-hidden flex flex-col"
              >
                <div
                  onClick={() => openLightbox(cap)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') openLightbox(cap);
                  }}
                  className="relative aspect-[16/9] bg-black overflow-hidden cursor-pointer"
                >
                  <CapturePreviewMedia capture={cap} playbackRate={1} interactive={false} />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-90" />

                  {isVideo ? (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <span className="w-11 h-11 rounded-full bg-black/65 border border-white/25 flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </span>
                    </div>
                  ) : null}

                  <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] font-mono-tabular text-zinc-200">
                    <span>
                      {cap.resolution} · {cap.mode === 'slomo' ? '120 FPS' : `${cap.fps} FPS`}
                    </span>
                    {isVideo ? <span>{cap.durationSec.toFixed(1)}s</span> : <span>RAW PNG</span>}
                  </div>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-zinc-100 truncate">{cap.title}</h3>
                      <button
                        type="button"
                        aria-label="Toggle favorite"
                        onClick={() => void toggleFavoriteCapture(cap)}
                        className={`p-1 rounded transition-colors ${
                          cap.isFavorite ? 'text-rose-400' : 'text-zinc-500 hover:text-zinc-200'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${cap.isFavorite ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-400 font-mono-tabular">
                      <span>{cap.lutName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{cap.focalLengthMm}mm</span>
                      <span aria-hidden="true">·</span>
                      <span>f/{cap.aperture.toFixed(1)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{cap.synced ? 'Cloud Backed' : 'Local'}</span>
                    </div>
                  </div>

                  {/* Dominant Color Palette Bar */}
                  {cap.palette.length > 0 ? (
                    <div className="flex h-1.5 rounded-full overflow-hidden">
                      {cap.palette.map((hex, i) => (
                        <span key={i} style={{ backgroundColor: hex }} className="flex-1" />
                      ))}
                    </div>
                  ) : null}

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
                    <button
                      type="button"
                      onClick={() => handleLoadCaptureLook(cap)}
                      className="text-xs font-medium text-amber-400 hover:text-amber-300 flex items-center gap-1.5 transition-colors"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      <span>Load Look</span>
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Download capture"
                        onClick={() => void handleDownloadOriginal(cap)}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete capture"
                        onClick={() => void deleteCaptureRecord(cap)}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-white/[0.06] transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Saved Cloud LUT Presets Section */}
      {presets.length > 0 ? (
        <section className="pt-4 border-t border-white/10 space-y-4">
          <h2 className="text-base font-semibold text-zinc-100">Synced Film LUT Presets</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {presets.map((preset) => (
              <div
                key={preset.id}
                className="bg-[#101012] border border-white/10 rounded-2xl p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-semibold text-zinc-100 truncate">{preset.name}</div>
                  <p className="text-xs text-zinc-400 mt-1 line-clamp-2">{preset.description}</p>
                  <div className="mt-2 font-mono-tabular text-[11px] text-zinc-500">
                    {preset.temperature}K · Grain {preset.grain}% ·{' '}
                    {preset.synced ? 'Cloud' : 'Local'}
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => handleLoadPresetLook(preset)}
                    className="text-xs font-medium text-amber-400 hover:text-amber-300"
                  >
                    Apply to Viewfinder
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${preset.name}`}
                    onClick={() => void deleteCustomPreset(preset)}
                    className="p-1 text-zinc-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Fullscreen Cinema Lightbox with 120fps Slow-Motion Speed Selector */}
      {selected ? (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-w-4xl w-full bg-[#101012] border border-white/15 rounded-2xl overflow-hidden my-auto">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-zinc-100 truncate">{selected.title}</h2>
                <div className="text-xs font-mono-tabular text-zinc-400">
                  {selected.resolution} · {selected.focalLengthMm}mm ({selected.zoomLevel.toFixed(1)}×) ·
                  f/{selected.aperture.toFixed(1)} · ISO {selected.iso} · {selected.shutterSpeed}s ·{' '}
                  {selected.kelvin}K
                </div>
              </div>
              <button
                type="button"
                aria-label="Close cinema lightbox"
                onClick={() => setSelected(null)}
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative aspect-[16/9] bg-black">
              <CapturePreviewMedia
                capture={selected}
                playbackRate={playbackRate}
                interactive={true}
              />
            </div>

            <div className="p-5 space-y-4">
              {/* Real Slow-Motion Speed Switcher for Video Captures */}
              {selected.durationSec > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
                  <span className="text-xs font-medium text-zinc-300">
                    Cinema Slow-Motion Playback Rate
                  </span>
                  <div className="flex items-center gap-1.5">
                    {[
                      { rate: 0.25, label: '0.25× (120fps → 30fps)' },
                      { rate: 0.5, label: '0.5× Smooth' },
                      { rate: 1, label: '1.0× Real-Time' },
                    ].map((opt) => (
                      <button
                        key={opt.rate}
                        type="button"
                        onClick={() => setPlaybackRate(opt.rate)}
                        className={`px-3 py-1.5 rounded-lg font-mono-tabular text-xs transition-colors ${
                          playbackRate === opt.rate
                            ? 'bg-amber-500 text-zinc-950 font-semibold'
                            : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs text-zinc-400 block">Slate Title</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-black/50 border border-white/10 text-zinc-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs text-zinc-400 block">Director & Grading Notes</label>
                  <input
                    type="text"
                    maxLength={400}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="Add production slate notes..."
                    className="w-full px-3 py-2 text-xs rounded-lg bg-black/50 border border-white/10 text-zinc-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleLoadCaptureLook(selected)}
                    className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-zinc-100 transition-colors"
                  >
                    Load Look into Viewfinder
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadOriginal(selected)}
                    className="px-4 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Original</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => void handleSaveDetails()}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 font-semibold text-xs transition-colors"
                >
                  {savingEdit ? 'Saving...' : 'Save Slate Notes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
