import { useEffect, useRef, useState } from 'react';
import { Aperture, Cloud, Palette, Wand2 } from 'lucide-react';
import { AiDirectorPanel } from './components/AiDirectorPanel';
import { CinemaViewfinder } from './components/CinemaViewfinder';
import { CloudVaultView } from './components/CloudVaultView';
import { ColorLabPanel } from './components/ColorLabPanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ProManualDeck } from './components/ProManualDeck';
import { TopNav } from './components/TopNav';
import { CloudVaultProvider, useCloudVault } from './context/CloudVaultContext';
import {
  BUILTIN_LUTS,
  DEFAULT_GRADE,
  DEFAULT_OPTICS,
  type AppTab,
  type CameraOpticsState,
  type ColorGradeState,
  type SourceFeedId,
} from './types/camera';

function StudioWorkspace() {
  const { captures, saveCaptureManifest, syncedDefaults } = useCloudVault();

  const [activeTab, setActiveTab] = useState<AppTab>('viewfinder');
  const [sourceFeed, setSourceFeed] = useState<SourceFeedId>('tokyo');
  const [optics, setOptics] = useState<CameraOpticsState>(DEFAULT_OPTICS);
  const [grade, setGrade] = useState<ColorGradeState>(DEFAULT_GRADE);
  const [aiNote, setAiNote] = useState<string>('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const appliedCloudDefaultsRef = useRef(false);

  // Hydrate cloud-synced camera rig defaults once on sign-in
  useEffect(() => {
    if (!syncedDefaults || appliedCloudDefaultsRef.current) return;
    appliedCloudDefaultsRef.current = true;
    setOptics((prev) => ({
      ...prev,
      resolution: syncedDefaults.defaultResolution,
      fps: syncedDefaults.defaultFps,
      anamorphicRatio: syncedDefaults.anamorphicRatio,
      gridOverlay: syncedDefaults.gridOverlay,
      focusPeaking: syncedDefaults.focusPeaking,
      zebraWarning: syncedDefaults.zebraWarning,
    }));
    const lut = BUILTIN_LUTS.find((l) => l.id === syncedDefaults.defaultLutId);
    if (lut) {
      setGrade({
        baseLut: lut.id,
        lutLabel: lut.name,
        ...lut.grade,
      });
    }
  }, [syncedDefaults]);

  const updateOptics = (patch: Partial<CameraOpticsState>) => {
    setOptics((prev) => ({ ...prev, ...patch }));
  };

  const updateGrade = (patch: Partial<ColorGradeState>) => {
    setGrade((prev) => ({ ...prev, ...patch }));
  };

  const handleLoadLook = (
    opticsPatch: Partial<CameraOpticsState>,
    gradePatch: Partial<ColorGradeState>,
    nextSource?: SourceFeedId,
  ) => {
    updateOptics(opticsPatch);
    updateGrade(gradePatch);
    if (nextSource) setSourceFeed(nextSource);
    setActiveTab('viewfinder');
  };

  const isVaultView = activeTab === 'cloud-vault';

  return (
    <div className="min-h-screen bg-[#050505] text-zinc-100 flex flex-col pb-16 md:pb-0">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        captureCount={captures.length}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-6">
        {isVaultView ? (
          <CloudVaultView
            onLoadLookToViewfinder={handleLoadLook}
            onReturnToViewfinder={() => setActiveTab('viewfinder')}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Primary 4K Real-Time Cinema Viewfinder (8 cols on desktop) */}
            <div className="lg:col-span-8">
              <CinemaViewfinder
                optics={optics}
                grade={grade}
                sourceFeed={sourceFeed}
                onChangeSourceFeed={setSourceFeed}
                onUpdateOptics={updateOptics}
                onCaptureSaved={saveCaptureManifest}
                canvasRef={canvasRef}
                lastCapture={captures[0] ?? null}
                onOpenVault={() => setActiveTab('cloud-vault')}
                aiDirectorNotes={aiNote}
              />
            </div>

            {/* Right Studio Deck (4 cols on desktop) — Switches seamlessly while viewfinder stays live */}
            <aside className="lg:col-span-4 lg:max-h-[calc(100vh-5.5rem)] lg:overflow-y-auto cinema-scroll">
              {activeTab === 'viewfinder' ? (
                <ProManualDeck
                  optics={optics}
                  grade={grade}
                  onUpdateOptics={updateOptics}
                  onUpdateGrade={updateGrade}
                />
              ) : activeTab === 'color-lab' ? (
                <ColorLabPanel
                  optics={optics}
                  grade={grade}
                  onUpdateOptics={updateOptics}
                  onUpdateGrade={updateGrade}
                />
              ) : (
                <AiDirectorPanel
                  canvasRef={canvasRef}
                  optics={optics}
                  grade={grade}
                  onUpdateOptics={updateOptics}
                  onUpdateGrade={updateGrade}
                  onDirectorNoteReady={setAiNote}
                />
              )}
            </aside>
          </div>
        )}
      </main>

      {/* Compact Mobile Thumb-Zone Bottom Tab Bar (< 15% aggregate sticky cap) */}
      <nav
        aria-label="Mobile studio navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-[#050505]/95 backdrop-blur-md border-t border-white/10 grid grid-cols-4"
      >
        {(
          [
            { id: 'viewfinder', label: 'Camera', icon: Aperture },
            { id: 'color-lab', label: 'Color Lab', icon: Palette },
            { id: 'ai-director', label: 'Director', icon: Wand2 },
            { id: 'cloud-vault', label: 'Vault', icon: Cloud },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                active ? 'text-amber-400' : 'text-zinc-500'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[10px] font-medium">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CloudVaultProvider>
        <StudioWorkspace />
      </CloudVaultProvider>
    </ErrorBoundary>
  );
}
