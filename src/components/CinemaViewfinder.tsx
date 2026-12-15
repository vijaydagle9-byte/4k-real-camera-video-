import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Film,
  Focus,
  RefreshCw,
  Square,
  Upload,
  Video,
} from 'lucide-react';
import {
  computeRgbHistogram,
  extractDominantPalette,
  WebGLCinemaEngine,
  type RgbHistogramBins,
} from '../engine/webglCinemaEngine';
import { saveLocalMediaBlob } from '../lib/localMediaStore';
import {
  STUDIO_PLATES,
  ZOOM_STOPS,
  zoomToFocalLengthMm,
  type CameraOpticsState,
  type CaptureManifestRecord,
  type CaptureMode,
  type ColorGradeState,
  type SourceFeedId,
} from '../types/camera';

interface CinemaViewfinderProps {
  optics: CameraOpticsState;
  grade: ColorGradeState;
  sourceFeed: SourceFeedId;
  onChangeSourceFeed: (feed: SourceFeedId) => void;
  onUpdateOptics: (patch: Partial<CameraOpticsState>) => void;
  onCaptureSaved: (
    manifest: Omit<CaptureManifestRecord, 'id' | 'ownerId' | 'createdAtMs' | 'synced'>,
  ) => Promise<CaptureManifestRecord>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  lastCapture: CaptureManifestRecord | null;
  onOpenVault: () => void;
  aiDirectorNotes?: string;
}

const CAPTURE_MODES: { id: CaptureMode; label: string; badge: string }[] = [
  { id: 'photo', label: 'Photo', badge: '4K RAW' },
  { id: 'video', label: 'Video', badge: '4K · 60' },
  { id: 'cinematic', label: 'Cinematic', badge: 'Bokeh' },
  { id: 'slomo', label: 'Slow-Mo', badge: '120 FPS' },
];

function formatTimecode(elapsedSec: number, fps: number): string {
  const hrs = Math.floor(elapsedSec / 3600);
  const mins = Math.floor((elapsedSec % 3600) / 60);
  const secs = Math.floor(elapsedSec % 60);
  const frames = Math.floor((elapsedSec % 1) * Math.min(fps, 60));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

export function CinemaViewfinder({
  optics,
  grade,
  sourceFeed,
  onChangeSourceFeed,
  onUpdateOptics,
  onCaptureSaved,
  canvasRef,
  lastCapture,
  onOpenVault,
  aiDirectorNotes,
}: CinemaViewfinderProps) {
  const engineRef = useRef<WebGLCinemaEngine | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const uploadedVideoRef = useRef<HTMLVideoElement | null>(null);
  const plateImageRef = useRef<HTMLImageElement | null>(null);
  const uploadedImageRef = useRef<HTMLImageElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const opticsRef = useRef(optics);
  const gradeRef = useRef(grade);
  const sourceFeedRef = useRef(sourceFeed);
  opticsRef.current = optics;
  gradeRef.current = grade;
  sourceFeedRef.current = sourceFeed;

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'requesting' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [uploadedKind, setUploadedKind] = useState<'image' | 'video' | null>(null);
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [focusPulse, setFocusPulse] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [histogram, setHistogram] = useState<RgbHistogramBins | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordStartTimeRef = useRef<number>(0);

  const isDraggingPanRef = useRef(false);
  const isDraggingSplitRef = useRef(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number }>({
    x: 0,
    y: 0,
    panX: 0,
    panY: 0,
  });

  const showToast = useCallback((msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  // Load studio plate image whenever sourceFeed changes to a plate
  useEffect(() => {
    const plate = STUDIO_PLATES.find((p) => p.id === sourceFeed);
    if (!plate) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = plate.src;
    img.onload = () => {
      plateImageRef.current = img;
    };
  }, [sourceFeed]);

  // Manage live camera stream when sourceFeed === 'live'
  useEffect(() => {
    let activeStream: MediaStream | null = null;
    let cancelled = false;

    async function startCamera() {
      if (sourceFeed !== 'live') {
        setCameraStatus('idle');
        setCameraError(null);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('error');
        setCameraError('Live camera API is unavailable in this browser. Switch to a Studio Plate or upload footage.');
        return;
      }
      setCameraStatus('requesting');
      setCameraError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode,
            width: { ideal: 3840 },
            height: { ideal: 2160 },
            frameRate: { ideal: 60 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        activeStream = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraStatus('active');
      } catch (err) {
        if (cancelled) return;
        setCameraStatus('error');
        const msg = err instanceof Error ? err.message : 'Camera access was denied or no camera device was found.';
        setCameraError(`${msg} Use Studio Cinema Plates or upload your own 4K media to test all optics.`);
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (activeStream) {
        activeStream.getTracks().forEach((t) => t.stop());
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [sourceFeed, facingMode]);

  // Cleanup uploaded object URL on unmount
  useEffect(() => {
    return () => {
      if (uploadedUrl) URL.revokeObjectURL(uploadedUrl);
    };
  }, [uploadedUrl]);

  // WebGL2 real-time 60fps render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new WebGLCinemaEngine(canvas);
    engineRef.current = engine;

    let rafId = 0;
    let frameCount = 0;
    const startTs = performance.now();

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const timeSec = (now - startTs) * 0.001;
      const feed = sourceFeedRef.current;

      let source: HTMLVideoElement | HTMLImageElement | null = null;
      let sw = 0;
      let sh = 0;

      if (feed === 'live' && videoRef.current && videoRef.current.readyState >= 2) {
        source = videoRef.current;
        sw = videoRef.current.videoWidth;
        sh = videoRef.current.videoHeight;
      } else if (feed === 'upload') {
        if (uploadedKind === 'video' && uploadedVideoRef.current && uploadedVideoRef.current.readyState >= 2) {
          source = uploadedVideoRef.current;
          sw = uploadedVideoRef.current.videoWidth;
          sh = uploadedVideoRef.current.videoHeight;
        } else if (uploadedKind === 'image' && uploadedImageRef.current?.complete) {
          source = uploadedImageRef.current;
          sw = uploadedImageRef.current.naturalWidth;
          sh = uploadedImageRef.current.naturalHeight;
        }
      } else if (plateImageRef.current?.complete && plateImageRef.current.naturalWidth > 0) {
        source = plateImageRef.current;
        sw = plateImageRef.current.naturalWidth;
        sh = plateImageRef.current.naturalHeight;
      }

      if (source && sw > 0 && sh > 0 && engine.isReady()) {
        engine.render(source, sw, sh, opticsRef.current, gradeRef.current, timeSec);
        frameCount++;
        if (opticsRef.current.showHistogram && frameCount % 12 === 0) {
          const hist = computeRgbHistogram(canvas);
          if (hist) setHistogram(hist);
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      engine.dispose();
      engineRef.current = null;
    };
  }, [canvasRef, uploadedKind]);

  // Recording elapsed timer
  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => {
      setRecordingSec((performance.now() - recordStartTimeRef.current) / 1000);
    }, 50);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  // Handle media file upload into real-time WebGL grading pipeline
  const handleUploadMedia = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (uploadedUrl) URL.revokeObjectURL(uploadedUrl);
    const nextUrl = URL.createObjectURL(file);
    setUploadedUrl(nextUrl);

    if (file.type.startsWith('video/')) {
      setUploadedKind('video');
      onChangeSourceFeed('upload');
      window.setTimeout(() => {
        if (uploadedVideoRef.current) {
          uploadedVideoRef.current.src = nextUrl;
          uploadedVideoRef.current.loop = true;
          uploadedVideoRef.current.muted = true;
          void uploadedVideoRef.current.play();
        }
      }, 40);
      showToast(`Loaded video: ${file.name}`);
    } else if (file.type.startsWith('image/')) {
      setUploadedKind('image');
      const img = new Image();
      img.onload = () => {
        uploadedImageRef.current = img;
        onChangeSourceFeed('upload');
        showToast(`Loaded photo: ${file.name}`);
      };
      img.src = nextUrl;
    }
    e.target.value = '';
  };

  // Capture high-resolution 4K PNG photo
  const handlePhotoCapture = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setShutterFlash(true);
    window.setTimeout(() => setShutterFlash(false), 160);

    const palette = extractDominantPalette(canvas);
    const assetId = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const blob: Blob | null = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png', 1.0),
    );
    if (!blob) {
      showToast('Could not capture frame.');
      return;
    }

    await saveLocalMediaBlob(assetId, blob, 'image/png');
    const saved = await onCaptureSaved({
      title: `${grade.lutLabel} ${optics.resolution} Still`,
      mode: optics.mode === 'cinematic' ? 'cinematic' : 'photo',
      resolution: optics.resolution === '4K' ? '3840×2160 4K' : '1920×1080 HD',
      fps: optics.fps,
      durationSec: 0,
      zoomLevel: optics.zoom,
      focalLengthMm: zoomToFocalLengthMm(optics.zoom),
      iso: optics.iso,
      shutterSpeed: optics.shutterSpeed,
      aperture: optics.aperture,
      kelvin: grade.temperature,
      anamorphicRatio: optics.anamorphicRatio,
      lutName: grade.lutLabel,
      sourceType: sourceFeed,
      localAssetId: assetId,
      isFavorite: false,
      aiNotes: aiDirectorNotes || '',
      palette,
    });
    showToast(saved.synced ? '4K Still saved & backed up to Cloud' : '4K Still saved to local vault');
  };

  // Start / Stop 4K60 or 120fps Slow-Mo video capture
  const handleToggleRecording = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    try {
      const stream = canvas.captureStream(optics.mode === 'slomo' ? 60 : Math.min(optics.fps, 60));
      const preferredTypes = [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || 'video/webm';

      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 14_000_000,
      });

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const duration = Math.max(0.5, (performance.now() - recordStartTimeRef.current) / 1000);
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        const assetId = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const palette = extractDominantPalette(canvas);

        await saveLocalMediaBlob(assetId, blob, mimeType);
        const modeLabel =
          opticsRef.current.mode === 'slomo'
            ? '120fps Slow-Mo'
            : opticsRef.current.mode === 'cinematic'
              ? 'Cinematic Bokeh'
              : '4K Cinema';

        const saved = await onCaptureSaved({
          title: `${modeLabel} — ${gradeRef.current.lutLabel}`,
          mode: opticsRef.current.mode === 'photo' ? 'video' : opticsRef.current.mode,
          resolution: opticsRef.current.resolution === '4K' ? '3840×2160 4K' : '1920×1080 HD',
          fps: opticsRef.current.mode === 'slomo' ? 120 : opticsRef.current.fps,
          durationSec: duration,
          zoomLevel: opticsRef.current.zoom,
          focalLengthMm: zoomToFocalLengthMm(opticsRef.current.zoom),
          iso: opticsRef.current.iso,
          shutterSpeed: opticsRef.current.shutterSpeed,
          aperture: opticsRef.current.aperture,
          kelvin: gradeRef.current.temperature,
          anamorphicRatio: opticsRef.current.anamorphicRatio,
          lutName: gradeRef.current.lutLabel,
          sourceType: sourceFeedRef.current,
          localAssetId: assetId,
          isFavorite: false,
          aiNotes: aiDirectorNotes || '',
          palette,
        });
        showToast(
          saved.synced
            ? `${modeLabel} clip saved & synced to Cloud`
            : `${modeLabel} clip saved to Vault`,
        );
      };

      mediaRecorderRef.current = recorder;
      recordStartTimeRef.current = performance.now();
      setRecordingSec(0);
      setIsRecording(true);
      recorder.start(250);
    } catch (err) {
      console.error('MediaRecorder start error:', err);
      showToast('Video recording is not supported in this browser — try 4K Photo capture.');
    }
  };

  const handlePrimaryShutter = () => {
    if (optics.mode === 'photo') {
      void handlePhotoCapture();
    } else {
      void handleToggleRecording();
    }
  };

  // Interactive viewfinder pointer handlers: Split wipe drag, Pan when zoomed, or Tap-to-Focus
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / rect.height));

    if (optics.splitCompare && Math.abs(nx - optics.splitPosition) < 0.05) {
      isDraggingSplitRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (optics.zoom > 1.2) {
      isDraggingPanRef.current = true;
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: optics.pan.x,
        panY: optics.pan.y,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // Tap-to-Focus
    onUpdateOptics({ focusPoint: { x: nx, y: ny } });
    setFocusPulse(true);
    window.setTimeout(() => setFocusPulse(false), 650);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (isDraggingSplitRef.current) {
      const nx = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
      onUpdateOptics({ splitPosition: nx });
      return;
    }

    if (isDraggingPanRef.current && optics.zoom > 1.2) {
      const dx = (e.clientX - dragStartRef.current.x) / rect.width;
      const dy = (e.clientY - dragStartRef.current.y) / rect.height;
      const nextX = Math.max(-1, Math.min(1, dragStartRef.current.panX - dx * 2.2));
      const nextY = Math.max(-1, Math.min(1, dragStartRef.current.panY - dy * 2.2));
      onUpdateOptics({ pan: { x: nextX, y: nextY } });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDraggingPanRef.current) {
      const moved =
        Math.hypot(e.clientX - dragStartRef.current.x, e.clientY - dragStartRef.current.y) > 8;
      if (!moved) {
        // Short tap even while zoomed still pulls focus
        const rect = e.currentTarget.getBoundingClientRect();
        const nx = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width));
        const ny = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / rect.height));
        onUpdateOptics({ focusPoint: { x: nx, y: ny } });
        setFocusPulse(true);
        window.setTimeout(() => setFocusPulse(false), 650);
      }
    }
    isDraggingPanRef.current = false;
    isDraggingSplitRef.current = false;
  };

  const handleSelectMode = (mode: CaptureMode) => {
    if (isRecording) return;
    if (mode === 'slomo') {
      onUpdateOptics({ mode, fps: 120, shutterSpeed: '1/240' });
    } else if (mode === 'cinematic') {
      onUpdateOptics({ mode, fps: 24, shutterSpeed: '1/48', aperture: Math.min(optics.aperture, 1.8) });
    } else if (mode === 'video') {
      onUpdateOptics({ mode, fps: 60, shutterSpeed: '1/120' });
    } else {
      onUpdateOptics({ mode });
    }
  };

  const focalMm = zoomToFocalLengthMm(optics.zoom);
  const activePlate = STUDIO_PLATES.find((p) => p.id === sourceFeed);

  return (
    <div className="flex flex-col gap-3">
      {/* Hidden hardware/upload video & file input elements */}
      <video ref={videoRef} playsInline muted className="hidden" />
      <video ref={uploadedVideoRef} playsInline muted loop className="hidden" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={handleUploadMedia}
        className="hidden"
      />

      {/* Source Feed Bar + Clean Unboxed Optical Metadata */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-1.5 overflow-x-auto cinema-scroll py-0.5">
          <button
            type="button"
            onClick={() => onChangeSourceFeed('live')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 min-h-[36px] ${
              sourceFeed === 'live'
                ? 'bg-zinc-100 text-zinc-950'
                : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1]'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>Live Camera</span>
          </button>

          {STUDIO_PLATES.map((plate) => (
            <button
              key={plate.id}
              type="button"
              onClick={() => {
                onChangeSourceFeed(plate.id);
                onUpdateOptics({ focusPoint: plate.defaultFocus, pan: { x: 0, y: 0 } });
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                sourceFeed === plate.id
                  ? 'bg-amber-500 text-zinc-950 font-semibold'
                  : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1]'
              }`}
            >
              {plate.name}
            </button>
          ))}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 min-h-[36px] ${
              sourceFeed === 'upload'
                ? 'bg-amber-500 text-zinc-950 font-semibold'
                : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1]'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Media</span>
          </button>
        </div>

        {/* Clean Unboxed Optical Readout (Zero-Pill Discipline) */}
        <div className="flex items-center gap-2 text-xs font-mono-tabular text-zinc-400 whitespace-nowrap">
          <span className="text-zinc-200">{optics.resolution}</span>
          <span aria-hidden="true">·</span>
          <span>{optics.mode === 'slomo' ? '120 FPS' : `${optics.fps} FPS`}</span>
          <span aria-hidden="true">·</span>
          <span>{focalMm}mm</span>
          <span aria-hidden="true">·</span>
          <span>f/{optics.aperture.toFixed(1)}</span>
          <span aria-hidden="true">·</span>
          <span>ISO {optics.iso}</span>
          <span aria-hidden="true">·</span>
          <span>{optics.shutterSpeed}s</span>
        </div>
      </div>

      {/* Main 16:9 4K Cinema Monitor Canvas */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`relative w-full aspect-[16/9] bg-[#08080a] rounded-2xl overflow-hidden border border-white/10 select-none touch-none ${
          optics.zoom > 1.2 ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
        }`}
      >
        <canvas
          ref={canvasRef}
          width={1920}
          height={1080}
          className="w-full h-full object-cover block"
        />

        {/* Shutter Flash Overlay */}
        {shutterFlash ? (
          <div className="absolute inset-0 bg-white/80 pointer-events-none transition-opacity duration-150" />
        ) : null}

        {/* Rule-of-Thirds & Center Crosshair Overlay */}
        {optics.gridOverlay ? (
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/[0.12]" />
            <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/[0.12]" />
            <div className="absolute top-1/3 left-0 right-0 h-px bg-white/[0.12]" />
            <div className="absolute top-2/3 left-0 right-0 h-px bg-white/[0.12]" />
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-px bg-white/30" />
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-4 w-px bg-white/30" />
          </div>
        ) : null}

        {/* Interactive Tap-to-Focus Optical Reticle */}
        <div
          style={{
            left: `${optics.focusPoint.x * 100}%`,
            top: `${optics.focusPoint.y * 100}%`,
          }}
          className={`absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none transition-transform duration-150 ${
            focusPulse ? 'scale-110' : 'scale-100'
          }`}
        >
          <div className="relative w-14 h-14">
            <span className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-amber-400" />
            <span className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-amber-400" />
            <span className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-amber-400" />
            <span className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-amber-400" />
            <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-amber-400/90" />
          </div>
          <div className="mt-1 text-center font-mono-tabular text-[10px] text-amber-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
            AF f/{optics.aperture.toFixed(1)}
          </div>
        </div>

        {/* Split-Screen Before / After Wipe Handle */}
        {optics.splitCompare ? (
          <div
            style={{ left: `${optics.splitPosition * 100}%` }}
            className="absolute top-0 bottom-0 -translate-x-1/2 pointer-events-none flex flex-col items-center justify-between py-3"
          >
            <div className="flex items-center gap-3 text-[11px] font-mono-tabular text-white bg-black/70 px-2.5 py-1 rounded">
              <span>RAW</span>
              <span className="text-amber-400">↔</span>
              <span>{grade.lutLabel}</span>
            </div>
            <div className="w-7 h-7 rounded-full bg-amber-500 text-zinc-950 font-bold text-xs flex items-center justify-center shadow-lg">
              ⇄
            </div>
            <div className="h-4" />
          </div>
        ) : null}

        {/* Top Viewfinder HUD Scrim (Timecode, LUT, Camera Flip) */}
        <div className="absolute top-0 left-0 right-0 p-3.5 bg-gradient-to-b from-black/75 via-black/30 to-transparent flex items-center justify-between pointer-events-none">
          <div className="flex items-center gap-3 font-mono-tabular text-xs">
            {isRecording ? (
              <span className="flex items-center gap-2 text-rose-400 font-semibold">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                <span>REC {formatTimecode(recordingSec, optics.fps)}</span>
              </span>
            ) : (
              <span className="text-zinc-200">{grade.lutLabel}</span>
            )}
            {optics.anamorphicRatio !== 'off' ? (
              <>
                <span className="text-zinc-500">·</span>
                <span className="text-amber-300">{optics.anamorphicRatio} Anamorphic</span>
              </>
            ) : null}
            {optics.mode === 'slomo' ? (
              <>
                <span className="text-zinc-500">·</span>
                <span className="text-amber-300">120fps → 0.25× Slow-Mo</span>
              </>
            ) : null}
          </div>

          <div className="flex items-center gap-2 pointer-events-auto">
            {sourceFeed === 'live' ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'));
                }}
                className="px-2.5 py-1.5 rounded-lg bg-black/60 hover:bg-black/80 border border-white/15 text-xs text-zinc-100 flex items-center gap-1.5 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Flip Lens</span>
              </button>
            ) : null}
          </div>
        </div>

        {/* Pixel / iPhone Pro Style 30x Optical Zoom Tracker Mini-Map (>= 4x) */}
        {optics.zoom >= 4 ? (
          <div className="absolute top-12 right-3.5 w-32 aspect-[16/9] rounded-lg overflow-hidden border border-white/25 bg-black/75 pointer-events-none shadow-xl">
            {activePlate ? (
              <img
                src={activePlate.src}
                alt="Zoom tracker reference"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover opacity-65"
              />
            ) : (
              <div className="w-full h-full bg-zinc-900" />
            )}
            <div
              style={{
                width: `${Math.max(10, 100 / optics.zoom)}%`,
                height: `${Math.max(10, 100 / optics.zoom)}%`,
                left: `${50 + optics.pan.x * 42}%`,
                top: `${50 + optics.pan.y * 42}%`,
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 border border-amber-400 bg-amber-400/15"
            />
            <div className="absolute bottom-1 left-1.5 font-mono-tabular text-[9px] text-amber-300 drop-shadow">
              {optics.zoom.toFixed(1)}× · {focalMm}mm
            </div>
          </div>
        ) : null}

        {/* Live Real-Time RGB Histogram Overlay */}
        {optics.showHistogram && histogram ? (
          <div className="absolute bottom-3 left-3.5 w-36 h-14 rounded-lg bg-black/70 border border-white/15 p-1.5 pointer-events-none">
            <svg viewBox="0 0 128 40" className="w-full h-full overflow-visible">
              {(['r', 'g', 'b'] as const).map((channel) => {
                const color =
                  channel === 'r'
                    ? 'rgba(244,63,94,0.65)'
                    : channel === 'g'
                      ? 'rgba(52,211,153,0.6)'
                      : 'rgba(56,189,248,0.65)';
                const points = histogram[channel]
                  .map((v, i) => `${(i / 31) * 128},${40 - v * 36}`)
                  .join(' ');
                return (
                  <polyline
                    key={channel}
                    fill="none"
                    stroke={color}
                    strokeWidth="1.25"
                    points={points}
                  />
                );
              })}
            </svg>
          </div>
        ) : null}

        {/* Bottom-Right Subtle Instruction / Toast */}
        {statusNotice ? (
          <div className="absolute bottom-3 right-3.5 px-3 py-1.5 rounded-lg bg-black/85 border border-amber-500/40 text-xs text-amber-200 pointer-events-none">
            {statusNotice}
          </div>
        ) : (
          <div className="absolute bottom-3 right-3.5 text-[11px] text-zinc-300/80 bg-black/50 px-2.5 py-1 rounded pointer-events-none hidden sm:block">
            {optics.zoom > 1.2
              ? 'Drag frame to pan · Tap to pull focus'
              : 'Tap anywhere on frame to pull cinematic bokeh focus'}
          </div>
        )}

        {/* Live Camera Fallback / Error Banner */}
        {sourceFeed === 'live' && cameraStatus !== 'active' ? (
          <div className="absolute inset-0 bg-black/85 backdrop-blur-sm flex items-center justify-center p-6">
            <div className="max-w-md text-center space-y-3">
              <Camera className="w-8 h-8 text-amber-400 mx-auto" />
              <p className="text-sm font-medium text-zinc-100">
                {cameraStatus === 'requesting'
                  ? 'Requesting 4K camera sensor access...'
                  : 'Camera Sensor Unavailable'}
              </p>
              {cameraError ? <p className="text-xs text-zinc-400 leading-relaxed">{cameraError}</p> : null}
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onChangeSourceFeed('tokyo')}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors"
                >
                  Open Shinjuku Studio Plate
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg bg-white/10 text-zinc-200 hover:bg-white/15 transition-colors"
                >
                  Upload Video / Photo
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Optical Zoom Ring + Precision 30x Clear Zoom Slider */}
      <div className="bg-[#101012] border border-white/10 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto cinema-scroll">
            {ZOOM_STOPS.map((stop) => {
              const isSelected = Math.abs(optics.zoom - stop.zoom) < 0.25;
              return (
                <button
                  key={stop.zoom}
                  type="button"
                  onClick={() =>
                    onUpdateOptics({
                      zoom: stop.zoom,
                      pan: stop.zoom <= 1 ? { x: 0, y: 0 } : optics.pan,
                    })
                  }
                  className={`min-w-[46px] min-h-[38px] px-2.5 py-1.5 rounded-lg font-mono-tabular text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-amber-500 text-zinc-950 font-semibold'
                      : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.11]'
                  }`}
                >
                  {stop.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3 flex-1 sm:max-w-xs">
            <span className="font-mono-tabular text-xs text-zinc-400 whitespace-nowrap shrink-0">
              {optics.zoom.toFixed(1)}× · {focalMm}mm
            </span>
            <input
              aria-label="Optical Clear Zoom magnification"
              type="range"
              min={0.5}
              max={30}
              step={0.1}
              value={optics.zoom}
              onChange={(e) => {
                const nextZoom = Number(e.target.value);
                onUpdateOptics({
                  zoom: nextZoom,
                  pan: nextZoom <= 1 ? { x: 0, y: 0 } : optics.pan,
                });
              }}
              className="cinema-slider w-full"
            />
          </div>
        </div>

        {/* Capture Modes & Primary Tactile Shutter Row */}
        <div className="pt-2 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-4">
          {/* Capture Mode Segmented Selector */}
          <div className="flex items-center gap-1 bg-black/50 p-1 rounded-xl border border-white/[0.06] overflow-x-auto">
            {CAPTURE_MODES.map((m) => {
              const active = optics.mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={isRecording}
                  onClick={() => handleSelectMode(m.id)}
                  className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
                    active
                      ? 'bg-white/12 text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200 disabled:opacity-50'
                  }`}
                >
                  <span>{m.label}</span>
                  <span className="ml-1.5 font-mono-tabular text-[10px] text-amber-400/90">
                    {m.badge}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Primary Shutter / Record Action + Quick Vault Jump */}
          <div className="flex items-center gap-4 ml-auto">
            <button
              type="button"
              onClick={handlePrimaryShutter}
              aria-label={
                optics.mode === 'photo'
                  ? 'Capture 4K Photo'
                  : isRecording
                    ? 'Stop Recording'
                    : 'Start Cinema Recording'
              }
              className={`group flex items-center gap-2.5 px-5 py-2.5 rounded-full font-semibold text-sm transition-all min-h-[48px] active:scale-[0.97] ${
                isRecording
                  ? 'bg-rose-600 hover:bg-rose-500 text-white'
                  : optics.mode === 'photo'
                    ? 'bg-zinc-100 hover:bg-white text-zinc-950'
                    : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              {isRecording ? (
                <>
                  <Square className="w-4 h-4 fill-current" />
                  <span>Stop {formatTimecode(recordingSec, optics.fps)}</span>
                </>
              ) : optics.mode === 'photo' ? (
                <>
                  <Focus className="w-4 h-4" />
                  <span>Capture 4K</span>
                </>
              ) : (
                <>
                  <span className="w-3 h-3 rounded-full bg-white" />
                  <span>
                    {optics.mode === 'slomo' ? 'Record 120fps' : 'Record 4K'}
                  </span>
                </>
              )}
            </button>

            {lastCapture ? (
              <button
                type="button"
                onClick={onOpenVault}
                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs text-zinc-200 transition-colors min-h-[44px]"
              >
                <Film className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="max-w-[110px] truncate">{lastCapture.title}</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
