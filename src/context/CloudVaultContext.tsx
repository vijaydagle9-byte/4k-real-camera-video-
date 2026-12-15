import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import { deleteLocalMediaBlob } from '../lib/localMediaStore';
import type {
  AnamorphicFlareTint,
  AnamorphicRatio,
  BuiltInLutId,
  CaptureManifestRecord,
  CloudPresetRecord,
} from '../types/camera';

const LOCAL_CAPTURES_KEY = 'aperture_pro_local_captures_v1';
const LOCAL_PRESETS_KEY = 'aperture_pro_local_presets_v1';

function safeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

function tsToMs(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  if (typeof val === 'number') return val;
  return Date.now();
}

function loadLocalJson<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export interface SyncedCameraDefaults {
  defaultResolution: '4K' | '1080P';
  defaultFps: 24 | 30 | 60 | 120;
  defaultLutId: BuiltInLutId;
  anamorphicRatio: AnamorphicRatio;
  gridOverlay: boolean;
  focusPeaking: boolean;
  zebraWarning: boolean;
  autoCloudBackup: boolean;
}

interface CloudVaultContextValue {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  syncing: boolean;
  autoCloudBackup: boolean;
  setAutoCloudBackup: (enabled: boolean) => void;
  captures: CaptureManifestRecord[];
  presets: CloudPresetRecord[];
  lastSyncMessage: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  saveCaptureManifest: (
    manifest: Omit<CaptureManifestRecord, 'id' | 'ownerId' | 'createdAtMs' | 'synced'>,
  ) => Promise<CaptureManifestRecord>;
  toggleFavoriteCapture: (capture: CaptureManifestRecord) => Promise<void>;
  updateCaptureDetails: (capture: CaptureManifestRecord, title: string, aiNotes: string) => Promise<void>;
  deleteCaptureRecord: (capture: CaptureManifestRecord) => Promise<void>;
  saveCustomPreset: (
    preset: Omit<CloudPresetRecord, 'id' | 'ownerId' | 'createdAtMs' | 'synced'>,
  ) => Promise<CloudPresetRecord>;
  deleteCustomPreset: (preset: CloudPresetRecord) => Promise<void>;
  syncLocalItemsToCloud: () => Promise<number>;
  saveCameraDefaultsToCloud: (defaults: SyncedCameraDefaults) => Promise<void>;
  syncedDefaults: SyncedCameraDefaults | null;
}

const CloudVaultContext = createContext<CloudVaultContextValue | null>(null);

export function CloudVaultProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [autoCloudBackup, setAutoCloudBackup] = useState(true);
  const [captures, setCaptures] = useState<CaptureManifestRecord[]>(() =>
    loadLocalJson<CaptureManifestRecord>(LOCAL_CAPTURES_KEY),
  );
  const [presets, setPresets] = useState<CloudPresetRecord[]>(() =>
    loadLocalJson<CloudPresetRecord>(LOCAL_PRESETS_KEY),
  );
  const [syncedDefaults, setSyncedDefaults] = useState<SyncedCameraDefaults | null>(null);
  const [lastSyncMessage, setLastSyncMessage] = useState<string | null>(null);

  // Persist local cache whenever captures or presets change
  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_CAPTURES_KEY, JSON.stringify(captures.slice(0, 60)));
    } catch {
      // Ignore storage quota errors
    }
  }, [captures]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_PRESETS_KEY, JSON.stringify(presets.slice(0, 40)));
    } catch {
      // Ignore storage quota errors
    }
  }, [presets]);

  // Ensure /users/{uid} root workspace doc exists (Master Gate parent)
  const ensureUserProfileDoc = useCallback(async (firebaseUser: User) => {
    const userPath = `users/${firebaseUser.uid}`;
    try {
      const ref = doc(db, 'users', firebaseUser.uid);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          ownerId: firebaseUser.uid,
          displayName: (firebaseUser.displayName || 'Cinema Creator').slice(0, 80),
          storageTier: 'cinema-pro',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  }, []);

  // Load cloud captures, presets, and camera defaults on sign-in
  const loadCloudData = useCallback(async (firebaseUser: User) => {
    setSyncing(true);
    try {
      await ensureUserProfileDoc(firebaseUser);
      const uid = firebaseUser.uid;

      // 1. Load captures (bounded query, scoped by ownerId)
      const capturesPath = `users/${uid}/captures`;
      let cloudCaptures: CaptureManifestRecord[] = [];
      try {
        const q = query(
          collection(db, 'users', uid, 'captures'),
          where('ownerId', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(50),
        );
        const snap = await getDocs(q);
        cloudCaptures = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId || uid),
            title: String(data.title || 'Untitled Capture'),
            mode: data.mode || 'photo',
            resolution: String(data.resolution || '4K'),
            fps: Number(data.fps || 60),
            durationSec: Number(data.durationSec || 0),
            zoomLevel: Number(data.zoomLevel || 1),
            focalLengthMm: Number(data.focalLengthMm || 24),
            iso: Number(data.iso || 200),
            shutterSpeed: String(data.shutterSpeed || '1/120'),
            aperture: Number(data.aperture || 1.4),
            kelvin: Number(data.kelvin || 5600),
            anamorphicRatio: (data.anamorphicRatio || 'off') as AnamorphicRatio,
            lutName: String(data.lutName || 'Natural Pro'),
            sourceType: data.sourceType || 'tokyo',
            localAssetId: String(data.localAssetId || d.id),
            isFavorite: Boolean(data.isFavorite),
            aiNotes: String(data.aiNotes || ''),
            palette: Array.isArray(data.palette) ? data.palette.slice(0, 5) : [],
            createdAtMs: tsToMs(data.createdAt),
            synced: true,
          };
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, capturesPath);
      }

      // 2. Load custom LUT presets
      const presetsPath = `users/${uid}/presets`;
      let cloudPresets: CloudPresetRecord[] = [];
      try {
        const pq = query(
          collection(db, 'users', uid, 'presets'),
          where('ownerId', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(40),
        );
        const pSnap = await getDocs(pq);
        cloudPresets = pSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId || uid),
            name: String(data.name || 'Custom LUT'),
            description: String(data.description || ''),
            baseLut: (data.baseLut || 'natural') as BuiltInLutId,
            exposure: Number(data.exposure || 0),
            contrast: Number(data.contrast || 0),
            highlights: Number(data.highlights || 0),
            shadows: Number(data.shadows || 0),
            saturation: Number(data.saturation || 0),
            temperature: Number(data.temperature || 5600),
            tint: Number(data.tint || 0),
            grain: Number(data.grain || 0),
            halation: Number(data.halation || 0),
            vignette: Number(data.vignette || 0),
            anamorphicFlare: (data.anamorphicFlare || 'none') as AnamorphicFlareTint,
            createdAtMs: tsToMs(data.createdAt),
            synced: true,
          };
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, presetsPath);
      }

      // 3. Load camera defaults if saved
      const settingsPath = `users/${uid}/settings/camera`;
      try {
        const sSnap = await getDoc(doc(db, 'users', uid, 'settings', 'camera'));
        if (sSnap.exists()) {
          const s = sSnap.data();
          const loaded: SyncedCameraDefaults = {
            defaultResolution: s.defaultResolution === '1080P' ? '1080P' : '4K',
            defaultFps: ([24, 30, 60, 120].includes(Number(s.defaultFps))
              ? Number(s.defaultFps)
              : 60) as 24 | 30 | 60 | 120,
            defaultLutId: (s.defaultLutId || 'vision3_500t') as BuiltInLutId,
            anamorphicRatio: (s.anamorphicRatio || '1.55x') as AnamorphicRatio,
            gridOverlay: Boolean(s.gridOverlay),
            focusPeaking: Boolean(s.focusPeaking),
            zebraWarning: Boolean(s.zebraWarning),
            autoCloudBackup: Boolean(s.autoCloudBackup),
          };
          setSyncedDefaults(loaded);
          setAutoCloudBackup(loaded.autoCloudBackup);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, settingsPath);
      }

      // Merge cloud items with any unsynced local captures/presets
      setCaptures((prev) => {
        const cloudIds = new Set(cloudCaptures.map((c) => c.id));
        const unsyncedLocal = prev.filter((c) => !c.synced && !cloudIds.has(c.id));
        return [...unsyncedLocal, ...cloudCaptures].sort((a, b) => b.createdAtMs - a.createdAtMs);
      });

      setPresets((prev) => {
        const cloudIds = new Set(cloudPresets.map((p) => p.id));
        const unsyncedLocal = prev.filter((p) => !p.synced && !cloudIds.has(p.id));
        return [...unsyncedLocal, ...cloudPresets].sort((a, b) => b.createdAtMs - a.createdAtMs);
      });

      setLastSyncMessage('Cloud Vault synced');
    } finally {
      setSyncing(false);
    }
  }, [ensureUserProfileDoc]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        void loadCloudData(firebaseUser);
      }
    });
    return unsubscribe;
  }, [loadCloudData]);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
      setLastSyncMessage('Signed in — syncing Cloud Vault');
    } catch (error: unknown) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setLastSyncMessage('Sign-in cancelled — local vault remains active');
      } else if (code === 'auth/popup-blocked') {
        setLastSyncMessage('Sign-in popup was blocked by your browser — allow popups and retry');
      } else {
        const message = error instanceof Error ? error.message : 'Unable to sign in right now.';
        setLastSyncMessage(`Sign-in error: ${message}`);
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    try {
      await signOut(auth);
      setSyncedDefaults(null);
      setLastSyncMessage('Signed out — local vault active');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to sign out right now.';
      setLastSyncMessage(`Sign-out error: ${message}`);
    }
  }, []);

  const writeCaptureToCloud = useCallback(
    async (uid: string, item: CaptureManifestRecord) => {
      const path = `users/${uid}/captures/${item.id}`;
      try {
        await setDoc(doc(db, 'users', uid, 'captures', item.id), {
          ownerId: uid,
          title: item.title.trim().slice(0, 100) || 'Untitled Capture',
          mode: item.mode,
          resolution: item.resolution.slice(0, 24),
          fps: Math.max(1, Math.min(240, item.fps)),
          durationSec: Math.max(0, Math.min(7200, Number(item.durationSec.toFixed(2)))),
          zoomLevel: Math.max(0.5, Math.min(30, Number(item.zoomLevel.toFixed(1)))),
          focalLengthMm: Math.max(10, Math.min(1200, Math.round(item.focalLengthMm))),
          iso: Math.max(25, Math.min(25600, Math.round(item.iso))),
          shutterSpeed: item.shutterSpeed.slice(0, 24),
          aperture: Math.max(1.0, Math.min(22.0, Number(item.aperture.toFixed(1)))),
          kelvin: Math.max(2000, Math.min(12000, Math.round(item.kelvin))),
          anamorphicRatio: item.anamorphicRatio,
          lutName: item.lutName.slice(0, 60),
          sourceType: item.sourceType,
          localAssetId: item.localAssetId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
          isFavorite: Boolean(item.isFavorite),
          aiNotes: item.aiNotes.slice(0, 400),
          palette: item.palette.slice(0, 5).map((h) => String(h).slice(0, 16)),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [],
  );

  const saveCaptureManifest = useCallback(
    async (
      input: Omit<CaptureManifestRecord, 'id' | 'ownerId' | 'createdAtMs' | 'synced'>,
    ): Promise<CaptureManifestRecord> => {
      const id = safeId('cap');
      const now = Date.now();
      const record: CaptureManifestRecord = {
        ...input,
        id,
        ownerId: user?.uid || 'local',
        createdAtMs: now,
        synced: false,
      };

      setCaptures((prev) => [record, ...prev]);

      if (user && autoCloudBackup) {
        setSyncing(true);
        try {
          await ensureUserProfileDoc(user);
          await writeCaptureToCloud(user.uid, record);
          const syncedRecord = { ...record, ownerId: user.uid, synced: true };
          setCaptures((prev) => prev.map((c) => (c.id === id ? syncedRecord : c)));
          setLastSyncMessage('Backed up to Cloud Vault');
          return syncedRecord;
        } finally {
          setSyncing(false);
        }
      }
      return record;
    },
    [user, autoCloudBackup, ensureUserProfileDoc, writeCaptureToCloud],
  );

  const toggleFavoriteCapture = useCallback(
    async (capture: CaptureManifestRecord) => {
      const nextFav = !capture.isFavorite;
      setCaptures((prev) =>
        prev.map((c) => (c.id === capture.id ? { ...c, isFavorite: nextFav } : c)),
      );
      if (user && capture.synced) {
        const path = `users/${user.uid}/captures/${capture.id}`;
        try {
          await updateDoc(doc(db, 'users', user.uid, 'captures', capture.id), {
            isFavorite: nextFav,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, path);
        }
      }
    },
    [user],
  );

  const updateCaptureDetails = useCallback(
    async (capture: CaptureManifestRecord, title: string, aiNotes: string) => {
      const safeTitle = title.trim().slice(0, 100) || capture.title;
      const safeNotes = aiNotes.trim().slice(0, 400);
      setCaptures((prev) =>
        prev.map((c) =>
          c.id === capture.id ? { ...c, title: safeTitle, aiNotes: safeNotes } : c,
        ),
      );
      if (user && capture.synced) {
        const path = `users/${user.uid}/captures/${capture.id}`;
        try {
          await updateDoc(doc(db, 'users', user.uid, 'captures', capture.id), {
            title: safeTitle,
            aiNotes: safeNotes,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, path);
        }
      }
    },
    [user],
  );

  const deleteCaptureRecord = useCallback(
    async (capture: CaptureManifestRecord) => {
      setCaptures((prev) => prev.filter((c) => c.id !== capture.id));
      await deleteLocalMediaBlob(capture.localAssetId);
      if (user && capture.synced) {
        const path = `users/${user.uid}/captures/${capture.id}`;
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'captures', capture.id));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, path);
        }
      }
    },
    [user],
  );

  const writePresetToCloud = useCallback(async (uid: string, item: CloudPresetRecord) => {
    const path = `users/${uid}/presets/${item.id}`;
    try {
      await setDoc(doc(db, 'users', uid, 'presets', item.id), {
        ownerId: uid,
        name: item.name.trim().slice(0, 60) || 'Custom LUT',
        description: item.description.trim().slice(0, 240),
        baseLut: item.baseLut.slice(0, 40),
        exposure: Math.max(-3, Math.min(3, item.exposure)),
        contrast: Math.max(-100, Math.min(100, item.contrast)),
        highlights: Math.max(-100, Math.min(100, item.highlights)),
        shadows: Math.max(-100, Math.min(100, item.shadows)),
        saturation: Math.max(-100, Math.min(100, item.saturation)),
        temperature: Math.max(2500, Math.min(9500, Math.round(item.temperature))),
        tint: Math.max(-50, Math.min(50, Math.round(item.tint))),
        grain: Math.max(0, Math.min(100, Math.round(item.grain))),
        halation: Math.max(0, Math.min(100, Math.round(item.halation))),
        vignette: Math.max(0, Math.min(100, Math.round(item.vignette))),
        anamorphicFlare: item.anamorphicFlare,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }, []);

  const saveCustomPreset = useCallback(
    async (
      input: Omit<CloudPresetRecord, 'id' | 'ownerId' | 'createdAtMs' | 'synced'>,
    ): Promise<CloudPresetRecord> => {
      const id = safeId('lut');
      const record: CloudPresetRecord = {
        ...input,
        id,
        ownerId: user?.uid || 'local',
        createdAtMs: Date.now(),
        synced: false,
      };
      setPresets((prev) => [record, ...prev]);

      if (user) {
        setSyncing(true);
        try {
          await ensureUserProfileDoc(user);
          await writePresetToCloud(user.uid, record);
          const synced = { ...record, ownerId: user.uid, synced: true };
          setPresets((prev) => prev.map((p) => (p.id === id ? synced : p)));
          setLastSyncMessage(`Saved "${synced.name}" to Cloud Vault`);
          return synced;
        } finally {
          setSyncing(false);
        }
      }
      return record;
    },
    [user, ensureUserProfileDoc, writePresetToCloud],
  );

  const deleteCustomPreset = useCallback(
    async (preset: CloudPresetRecord) => {
      setPresets((prev) => prev.filter((p) => p.id !== preset.id));
      if (user && preset.synced) {
        const path = `users/${user.uid}/presets/${preset.id}`;
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'presets', preset.id));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, path);
        }
      }
    },
    [user],
  );

  const syncLocalItemsToCloud = useCallback(async (): Promise<number> => {
    if (!user) return 0;
    setSyncing(true);
    let count = 0;
    try {
      await ensureUserProfileDoc(user);
      const pendingCaptures = captures.filter((c) => !c.synced);
      for (const cap of pendingCaptures) {
        await writeCaptureToCloud(user.uid, cap);
        count++;
      }
      const pendingPresets = presets.filter((p) => !p.synced);
      for (const preset of pendingPresets) {
        await writePresetToCloud(user.uid, preset);
        count++;
      }
      if (pendingCaptures.length > 0) {
        setCaptures((prev) =>
          prev.map((c) => (!c.synced ? { ...c, ownerId: user.uid, synced: true } : c)),
        );
      }
      if (pendingPresets.length > 0) {
        setPresets((prev) =>
          prev.map((p) => (!p.synced ? { ...p, ownerId: user.uid, synced: true } : p)),
        );
      }
      setLastSyncMessage(
        count > 0 ? `Synced ${count} item${count === 1 ? '' : 's'} to Cloud Vault` : 'All items already backed up',
      );
      return count;
    } finally {
      setSyncing(false);
    }
  }, [user, captures, presets, ensureUserProfileDoc, writeCaptureToCloud, writePresetToCloud]);

  const saveCameraDefaultsToCloud = useCallback(
    async (defaults: SyncedCameraDefaults) => {
      setAutoCloudBackup(defaults.autoCloudBackup);
      if (!user) return;
      const path = `users/${user.uid}/settings/camera`;
      try {
        await ensureUserProfileDoc(user);
        const ref = doc(db, 'users', user.uid, 'settings', 'camera');
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, {
            defaultResolution: defaults.defaultResolution,
            defaultFps: defaults.defaultFps,
            defaultLutId: defaults.defaultLutId,
            anamorphicRatio: defaults.anamorphicRatio,
            gridOverlay: defaults.gridOverlay,
            focusPeaking: defaults.focusPeaking,
            zebraWarning: defaults.zebraWarning,
            autoCloudBackup: defaults.autoCloudBackup,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ownerId: user.uid,
            defaultResolution: defaults.defaultResolution,
            defaultFps: defaults.defaultFps,
            defaultLutId: defaults.defaultLutId,
            anamorphicRatio: defaults.anamorphicRatio,
            gridOverlay: defaults.gridOverlay,
            focusPeaking: defaults.focusPeaking,
            zebraWarning: defaults.zebraWarning,
            autoCloudBackup: defaults.autoCloudBackup,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        setSyncedDefaults(defaults);
        setLastSyncMessage('Camera rig defaults saved to Cloud');
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    },
    [user, ensureUserProfileDoc],
  );

  return (
    <CloudVaultContext.Provider
      value={{
        user,
        authReady,
        signingIn,
        syncing,
        autoCloudBackup,
        setAutoCloudBackup,
        captures,
        presets,
        lastSyncMessage,
        signInWithGoogle,
        signOutUser,
        saveCaptureManifest,
        toggleFavoriteCapture,
        updateCaptureDetails,
        deleteCaptureRecord,
        saveCustomPreset,
        deleteCustomPreset,
        syncLocalItemsToCloud,
        saveCameraDefaultsToCloud,
        syncedDefaults,
      }}
    >
      {children}
    </CloudVaultContext.Provider>
  );
}

export function useCloudVault(): CloudVaultContextValue {
  const ctx = useContext(CloudVaultContext);
  if (!ctx) {
    throw new Error('useCloudVault must be used within CloudVaultProvider');
  }
  return ctx;
}
