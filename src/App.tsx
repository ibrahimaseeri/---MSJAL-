import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { motion } from 'motion/react';
import { LogOut, ShieldCheck, SlidersHorizontal, Upload } from 'lucide-react';
import { AdminModal } from './components/AdminModal';
import { OptionsModal } from './components/OptionsModal';
import { RecorderConsole } from './components/RecorderConsole';
import { RecordingDetailPanel } from './components/RecordingDetailPanel';
import { RecordingsSidebar } from './components/RecordingsSidebar';
import {
  auth,
  deleteRecordingMetadata,
  loadFirestoreStudioConfig,
  loadUserStudioPreferences,
  ROOT_ADMIN_EMAIL,
  saveFirestoreStudioConfig,
  saveUserStudioPreferences,
  signInWithGoogle,
  signOutGoogle,
  syncRecordingMetadata,
  syncUserPrivateProfile,
} from './firebase';
import { useAudioRecorder } from './hooks/useAudioRecorder';
import {
  RecorderSettings,
  RecordingItem,
  StudioPolicy,
  VisualizerMode,
} from './types/audio';
import {
  decodeAudioBlob,
  extractPeaksFromAudioBuffer,
} from './utils/audioExport';
import {
  deleteRecordingFromDb,
  loadAllRecordings,
  saveRecordingToDb,
} from './utils/storage';

const LOCAL_PREFS_KEY = 'misjal_studio_prefs_v1';

const DEFAULT_SETTINGS: RecorderSettings = {
  deviceId: 'default',
  gain: 1,
  noiseSuppression: true,
  echoCancellation: false,
  autoGainControl: false,
  monitorEnabled: false,
  bitrate: 320000,
  defaultExportFormat: 'wav',
  countdownSeconds: 0,
  autoNamingMode: 'counter',
  clipWarningEnabled: true,
  voiceMode: 'natural',
  studioProfile: 'broadcast',
};

const DEFAULT_POLICY: StudioPolicy = {
  maxRecordingMinutes: 60,
  allowImport: true,
  defaultBitrate: 192000,
  announcement: '',
  updatedAt: Date.now(),
};

function loadLocalSettings(): RecorderSettings {
  try {
    const raw = localStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<RecorderSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      studioProfile: parsed.studioProfile || DEFAULT_SETTINGS.studioProfile,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function App() {
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<'studio' | 'library'>('studio');
  const [visualizerMode, setVisualizerMode] = useState<VisualizerMode>('waveform');
  const [settings, setSettings] = useState<RecorderSettings>(loadLocalSettings);
  const [importError, setImportError] = useState<string | null>(null);

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [countdownRemaining, setCountdownRemaining] = useState<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [studioPolicy, setStudioPolicy] = useState<StudioPolicy>(DEFAULT_POLICY);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorder = useAudioRecorder(settings);

  const isGoogleAdmin = Boolean(
    user?.emailVerified && user?.email?.toLowerCase() === ROOT_ADMIN_EMAIL
  );

  // Load server studio policy on boot
  useEffect(() => {
    fetch('/api/admin/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: StudioPolicy | null) => {
        if (data && typeof data.maxRecordingMinutes === 'number') {
          setStudioPolicy(data);
        }
      })
      .catch(() => undefined);
  }, []);

  // Listen to Firebase Auth state & auto-authorize root admin alaseeri07@gmail.com
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser && nextUser.emailVerified) {
        try {
          await syncUserPrivateProfile(nextUser);
          const remotePrefs = await loadUserStudioPreferences(nextUser.uid);
          if (remotePrefs) {
            setSettings((prev) => {
              const merged = { ...prev, ...remotePrefs };
              try {
                localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(merged));
              } catch {
                // Ignore
              }
              return merged;
            });
          }
          const remotePolicy = await loadFirestoreStudioConfig();
          if (remotePolicy) {
            setStudioPolicy(remotePolicy);
          }

          // Automatically verify Google Admin session for alaseeri07@gmail.com
          if (nextUser.email?.toLowerCase() === ROOT_ADMIN_EMAIL) {
            const idToken = await nextUser.getIdToken();
            const res = await fetch('/api/admin/verify-google', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ idToken }),
            });
            if (res.ok) {
              const data = (await res.json()) as { token?: string };
              if (data.token) {
                setAdminToken(data.token);
              }
            }
          }
        } catch {
          // Non-fatal sync error
        }
      } else {
        setAdminToken(null);
      }
    });
    return () => unsub();
  }, []);

  // Load persisted recordings from IndexedDB
  useEffect(() => {
    let mounted = true;
    loadAllRecordings()
      .then((items) => {
        if (mounted) {
          setRecordings(items);
          setIsLoadingLibrary(false);
        }
      })
      .catch(() => {
        if (mounted) setIsLoadingLibrary(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleSettingsChange = useCallback(
    (patch: Partial<RecorderSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        try {
          localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(next));
        } catch {
          // Ignore
        }
        if (user && user.emailVerified) {
          saveUserStudioPreferences(user.uid, next).catch(() => undefined);
        }
        return next;
      });
    },
    [user]
  );

  const cancelCountdown = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdownRemaining(null);
  }, []);

  useEffect(() => {
    return () => cancelCountdown();
  }, [cancelCountdown]);

  const handleStartWithOptionalCountdown = useCallback(() => {
    if (settings.countdownSeconds <= 0) {
      recorder.startRecording();
      return;
    }

    cancelCountdown();
    let remaining = settings.countdownSeconds;
    setCountdownRemaining(remaining);

    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        cancelCountdown();
        recorder.startRecording();
      } else {
        setCountdownRemaining(remaining);
      }
    }, 1000);
  }, [settings.countdownSeconds, recorder, cancelCountdown]);

  const buildDefaultTitle = useCallback(
    (nextIndex: number) => {
      const modeSuffix =
        settings.voiceMode === 'woman'
          ? ' (امرأة)'
          : settings.voiceMode === 'child'
          ? ' (طفل)'
          : '';
      if (settings.autoNamingMode === 'timestamp') {
        try {
          const formatted = new Intl.DateTimeFormat('ar-EG', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          }).format(new Date());
          return `تسجيل ${formatted}${modeSuffix}`;
        } catch {
          return `تسجيل ${nextIndex}${modeSuffix}`;
        }
      }
      return `تسجيل صوتي ${nextIndex}${modeSuffix}`;
    },
    [settings.autoNamingMode, settings.voiceMode]
  );

  const handleStopAndSave = useCallback(async () => {
    const result = await recorder.stopAndSave();
    if (!result) return;

    let peaks: number[] = new Array(120).fill(0.18);
    let sampleRate = result.sampleRate;
    let channels = 1;
    let durationMs = result.durationMs;

    try {
      const buffer = await decodeAudioBlob(result.blob);
      peaks = extractPeaksFromAudioBuffer(buffer, 140);
      sampleRate = buffer.sampleRate;
      channels = buffer.numberOfChannels;
      if (Number.isFinite(buffer.duration) && buffer.duration > 0) {
        durationMs = Math.round(buffer.duration * 1000);
      }
    } catch {
      // Fallback
    }

    const nextNumber = recordings.length + 1;
    const newItem: RecordingItem = {
      id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: buildDefaultTitle(nextNumber),
      createdAt: Date.now(),
      durationMs,
      mimeType: result.mimeType,
      sizeBytes: result.blob.size,
      sampleRate,
      channels,
      peaks,
      markers: result.markers,
      notes: '',
      favorite: false,
      blob: result.blob,
    };

    await saveRecordingToDb(newItem);
    if (user && user.emailVerified) {
      syncRecordingMetadata(user.uid, newItem, true).catch(() => undefined);
    }

    setRecordings((prev) => [newItem, ...prev]);
    setSelectedId(newItem.id);
    setMobileTab('studio');
  }, [recorder, recordings.length, buildDefaultTitle, user]);

  useEffect(() => {
    if (
      recorder.status === 'recording' &&
      recorder.elapsedMs >= studioPolicy.maxRecordingMinutes * 60 * 1000
    ) {
      handleStopAndSave();
    }
  }, [
    recorder.status,
    recorder.elapsedMs,
    studioPolicy.maxRecordingMinutes,
    handleStopAndSave,
  ]);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!studioPolicy.allowImport) {
      setImportError('تم تعطيل استيراد الملفات الخارجية من إعدادات الإدارة.');
      return;
    }

    setImportError(null);
    try {
      const buffer = await decodeAudioBlob(file);
      const peaks = extractPeaksFromAudioBuffer(buffer, 140);
      const cleanName = file.name.replace(/\.[^/.]+$/, '') || 'ملف صوتي مستورد';

      const newItem: RecordingItem = {
        id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title: cleanName.slice(0, 200),
        createdAt: Date.now(),
        durationMs: Math.max(200, Math.round(buffer.duration * 1000)),
        mimeType: file.type || 'audio/mpeg',
        sizeBytes: file.size,
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
        peaks,
        markers: [],
        notes: '',
        favorite: false,
        blob: file,
      };

      await saveRecordingToDb(newItem);
      if (user && user.emailVerified) {
        syncRecordingMetadata(user.uid, newItem, true).catch(() => undefined);
      }

      setRecordings((prev) => [newItem, ...prev]);
      setSelectedId(newItem.id);
      setMobileTab('studio');
    } catch {
      setImportError(
        'تعذر قراءة الملف الصوتي المحدد. يرجى اختيار ملف بصيغة WAV أو MP3 أو WebM أو M4A.'
      );
    }
  };

  const handleUpdateRecording = useCallback(
    async (updated: RecordingItem) => {
      await saveRecordingToDb(updated);
      if (user && user.emailVerified) {
        syncRecordingMetadata(user.uid, updated, false).catch(() => undefined);
      }
      setRecordings((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
    },
    [user]
  );

  const handleSaveNewRecording = useCallback(
    async (newRec: RecordingItem) => {
      await saveRecordingToDb(newRec);
      if (user && user.emailVerified) {
        syncRecordingMetadata(user.uid, newRec, true).catch(() => undefined);
      }
      setRecordings((prev) => [newRec, ...prev]);
      setSelectedId(newRec.id);
    },
    [user]
  );

  const handleDeleteRecording = useCallback(
    async (id: string) => {
      await deleteRecordingFromDb(id);
      if (user && user.emailVerified) {
        deleteRecordingMetadata(user.uid, id).catch(() => undefined);
      }
      setRecordings((prev) => prev.filter((item) => item.id !== id));
      if (selectedId === id) {
        setSelectedId(null);
      }
    },
    [selectedId, user]
  );

  const handleClearAllLocalRecordings = useCallback(async () => {
    for (const item of recordings) {
      await deleteRecordingFromDb(item.id);
      if (user && user.emailVerified) {
        deleteRecordingMetadata(user.uid, item.id).catch(() => undefined);
      }
    }
    setRecordings([]);
    setSelectedId(null);
  }, [recordings, user]);

  const handleToggleFavorite = useCallback(
    async (item: RecordingItem, e: React.MouseEvent) => {
      e.stopPropagation();
      await handleUpdateRecording({ ...item, favorite: !item.favorite });
    },
    [handleUpdateRecording]
  );

  const handleGoogleAuth = async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      if (user) {
        await signOutGoogle();
        setAdminToken(null);
      } else {
        await signInWithGoogle();
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        // Ignore voluntary close
      } else if (code === 'auth/popup-blocked') {
        setAuthError('تم حظر نافذة تسجيل الدخول. يرجى السماح بالنوافذ المنبثقة.');
      } else {
        setAuthError('تعذر تسجيل الدخول عبر Google. حاول مرة أخرى.');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const selectedRecording = recordings.find((r) => r.id === selectedId) || null;
  const isRecordingSession =
    recorder.status === 'recording' || recorder.status === 'paused';

  const totalBytes = useMemo(
    () => recordings.reduce((acc, r) => acc + r.sizeBytes, 0),
    [recordings]
  );

  useEffect(() => {
    if (selectedRecording || optionsOpen || adminOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.code === 'Space' && isRecordingSession) {
        e.preventDefault();
        if (recorder.status === 'recording') {
          recorder.pauseRecording();
        } else {
          recorder.resumeRecording();
        }
      } else if ((e.key === 'm' || e.key === 'M') && isRecordingSession) {
        e.preventDefault();
        recorder.addMarker();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        if (recorder.status === 'idle' || recorder.status === 'monitoring') {
          handleStartWithOptionalCountdown();
        } else if (isRecordingSession) {
          handleStopAndSave();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedRecording,
    optionsOpen,
    adminOpen,
    isRecordingSession,
    recorder,
    handleStartWithOptionalCountdown,
    handleStopAndSave,
  ]);

  return (
    <div className="min-h-screen flex flex-col bg-[#110F0E] text-[#F5EFEA]">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        onChange={handleImportFile}
        className="hidden"
      />

      {/* Top Navigation Bar (Warm Winter 2026) */}
      <header className="border-b border-[#EFE7DF]/[0.08] bg-[#151210]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setMobileTab('studio');
            }}
            className="text-xl font-bold tracking-tight text-[#F5EFEA] whitespace-nowrap shrink-0 cursor-pointer"
          >
            مِسْجَال
          </button>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 border-b ${
                !selectedRecording
                  ? 'text-[#F5EFEA] border-[#D97736]'
                  : 'text-[#A89F96] hover:text-[#F5EFEA] border-transparent'
              }`}
            >
              الاستوديو
            </button>
            <button
              type="button"
              onClick={() => {
                if (recordings.length > 0 && !isRecordingSession) {
                  setSelectedId(recordings[0].id);
                }
              }}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 border-b ${
                selectedRecording
                  ? 'text-[#F5EFEA] border-[#D97736]'
                  : 'text-[#A89F96] hover:text-[#F5EFEA] border-transparent'
              }`}
            >
              المزج والتحرير
            </button>
            <button
              type="button"
              onClick={() => setOptionsOpen(true)}
              className="text-[#A89F96] hover:text-[#F5EFEA] transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 border-b border-transparent"
            >
              الخيارات
            </button>
          </nav>

          {/* Zone 3: Interactive Account, Admin & Primary Action */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => setOptionsOpen(true)}
              className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#221E1B] hover:bg-[#2B2521] border border-[#EFE7DF]/[0.1] text-[#D6CEC5] hover:text-white transition-colors cursor-pointer"
              aria-label="خيارات الاستوديو"
              title="خيارات الاستوديو"
            >
              <SlidersHorizontal className="w-4 h-4 text-[#E58A4B]" />
            </motion.button>

            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              onClick={() => setAdminOpen(true)}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                adminToken || isGoogleAdmin
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                  : 'bg-[#221E1B] hover:bg-[#2B2521] border-[#EFE7DF]/[0.1] text-[#D6CEC5] hover:text-white'
              }`}
              aria-label="إدارة الاستوديو"
              title="إدارة الاستوديو"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">إدارة</span>
            </motion.button>

            {user ? (
              <div className="flex items-center gap-2 h-9 px-2.5 rounded-lg bg-[#221E1B] border border-[#EFE7DF]/[0.1] shrink-0">
                {user.photoURL && (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'صورة الحساب'}
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 rounded-full object-cover shrink-0"
                  />
                )}
                <span className="hidden sm:inline text-xs font-medium text-[#F5EFEA] max-w-[120px] truncate">
                  {user.displayName || user.email}
                  {isGoogleAdmin ? ' · إداري' : ''}
                </span>
                <button
                  type="button"
                  onClick={handleGoogleAuth}
                  disabled={authBusy}
                  className="p-1 rounded text-[#A89F96] hover:text-white transition-colors cursor-pointer"
                  aria-label="تسجيل الخروج"
                  title="تسجيل الخروج"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleGoogleAuth}
                disabled={authBusy}
                className="inline-flex items-center gap-2 h-9 px-3 rounded-lg bg-[#F5EFEA] text-[#110F0E] hover:bg-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.04v3.14C3.05 21.14 7.21 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.03 14.02c-.25-.73-.39-1.51-.39-2.32s.14-1.59.39-2.32V6.24H1.04C.38 7.56 0 9.04 0 10.6s.38 3.04 1.04 4.36l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.79 0 3.4.62 4.67 1.83l3.5-3.5C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.86 1.04 6.84l3.99 3.14C6.01 6.94 8.76 4.75 12 4.75Z"
                  />
                </svg>
                <span>{authBusy ? 'جارٍ الدخول...' : 'دخول عبر Google'}</span>
              </motion.button>
            )}

            {studioPolicy.allowImport && (
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => fileInputRef.current?.click()}
                disabled={isRecordingSession}
                className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg bg-[#D97736] hover:bg-[#E58A4B] text-xs font-semibold text-[#110F0E] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">استيراد ملف</span>
              </motion.button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Workspace Switcher */}
      <div className="lg:hidden px-4 pt-4">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#191614] border border-[#EFE7DF]/[0.09]">
          <button
            type="button"
            onClick={() => setMobileTab('studio')}
            className={`flex-1 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              mobileTab === 'studio'
                ? 'bg-[#25201D] text-[#F5EFEA]'
                : 'text-[#A89F96]'
            }`}
          >
            {selectedRecording ? 'المشغل والمزج' : 'استوديو التسجيل'}
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('library')}
            className={`flex-1 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              mobileTab === 'library'
                ? 'bg-[#25201D] text-[#F5EFEA]'
                : 'text-[#A89F96]'
            }`}
          >
            المكتبة ({recordings.length})
          </button>
        </div>
      </div>

      {/* Main Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-8 py-6">
        {studioPolicy.announcement && (
          <div className="mb-5 px-4 py-3 rounded-xl bg-[#191614] border border-[#D97736]/30 text-xs text-[#F5EFEA]">
            {studioPolicy.announcement}
          </div>
        )}

        {(importError || authError) && (
          <div
            role="alert"
            className="mb-5 flex items-center justify-between gap-4 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-200"
          >
            <span>{importError || authError}</span>
            <button
              type="button"
              onClick={() => {
                setImportError(null);
                setAuthError(null);
              }}
              className="text-xs font-medium text-red-300 hover:text-white underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6 items-start">
          {/* Sidebar Library */}
          <div
            className={`lg:sticky lg:top-6 lg:h-[calc(100vh-8rem)] ${
              mobileTab === 'library'
                ? 'block h-[calc(100vh-12rem)]'
                : 'hidden lg:block'
            }`}
          >
            <RecordingsSidebar
              recordings={recordings}
              selectedId={selectedId}
              isLoading={isLoadingLibrary}
              onSelect={(id) => {
                if (isRecordingSession) return;
                setSelectedId(id);
                setMobileTab('studio');
              }}
              onStartNewRecording={() => {
                setSelectedId(null);
                setMobileTab('studio');
              }}
              onToggleFavorite={handleToggleFavorite}
            />
          </div>

          {/* Primary Console Viewport */}
          <div
            className={
              mobileTab === 'studio' ? 'block min-w-0' : 'hidden lg:block min-w-0'
            }
          >
            {selectedRecording && !isRecordingSession ? (
              <RecordingDetailPanel
                recording={selectedRecording}
                onBackToStudio={() => setSelectedId(null)}
                onUpdateRecording={handleUpdateRecording}
                onSaveNewRecording={handleSaveNewRecording}
                onDeleteRecording={handleDeleteRecording}
              />
            ) : (
              <RecorderConsole
                status={recorder.status}
                elapsedMs={recorder.elapsedMs}
                markers={recorder.markers}
                devices={recorder.devices}
                sampleRate={recorder.sampleRate}
                settings={settings}
                visualizerMode={visualizerMode}
                analyserNode={recorder.analyserNode}
                studioChain={recorder.studioChain}
                error={recorder.error}
                countdownRemaining={countdownRemaining}
                maxRecordingMinutes={studioPolicy.maxRecordingMinutes}
                onClearError={recorder.clearError}
                onOpenOptions={() => setOptionsOpen(true)}
                onVisualizerModeChange={setVisualizerMode}
                onSettingsChange={handleSettingsChange}
                onToggleMonitorPreview={recorder.toggleMonitorPreview}
                onStartRecording={handleStartWithOptionalCountdown}
                onCancelCountdown={cancelCountdown}
                onPauseRecording={recorder.pauseRecording}
                onResumeRecording={recorder.resumeRecording}
                onAddMarker={() => recorder.addMarker()}
                onStopAndSave={handleStopAndSave}
                onDiscardRecording={recorder.discardRecording}
              />
            )}
          </div>
        </div>
      </main>

      <footer className="mt-8 border-t border-[#EFE7DF]/[0.07] bg-[#14110F]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-sm sm:text-base tracking-wide">
            <span className="w-8 h-px bg-gradient-to-l from-[#D97736] to-transparent" aria-hidden="true" />
            <p className="text-[#D6CEC5] font-medium">
              نهتم لسماع صوتك في{' '}
              <span className="text-[#F5EFEA] font-semibold">مِسْجَال</span>
            </p>
            <span className="text-[#E58A4B] font-semibold select-none" aria-hidden="true">
              *
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-[#8C8278]">توقيع</span>
            <span className="text-sm sm:text-base font-semibold tracking-wide bg-gradient-to-l from-[#F5EFEA] via-[#F2C6A0] to-[#D97736] bg-clip-text text-transparent">
              إبراهيم عسيري
            </span>
          </div>
        </div>
      </footer>

      <OptionsModal
        isOpen={optionsOpen}
        settings={settings}
        isSignedIn={Boolean(user)}
        userEmail={user?.email || null}
        onClose={() => setOptionsOpen(false)}
        onSettingsChange={handleSettingsChange}
      />

      <AdminModal
        isOpen={adminOpen}
        adminToken={adminToken}
        policy={studioPolicy}
        recordingsCount={recordings.length}
        totalBytes={totalBytes}
        userEmail={user?.email || null}
        isGoogleAdmin={isGoogleAdmin}
        onClose={() => setAdminOpen(false)}
        onAdminTokenChange={setAdminToken}
        onPolicyUpdated={(nextPolicy) => {
          setStudioPolicy(nextPolicy);
          handleSettingsChange({ bitrate: nextPolicy.defaultBitrate });
        }}
        onSyncFirestorePolicy={async (policyInput) => {
          if (user && isGoogleAdmin) {
            await saveFirestoreStudioConfig(user.uid, policyInput);
          }
        }}
        onClearAllLocalRecordings={handleClearAllLocalRecordings}
      />
    </div>
  );
}
