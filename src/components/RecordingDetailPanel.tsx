import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookmarkPlus,
  Check,
  Download,
  Pause,
  Pencil,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Scissors,
  Sparkles,
  Star,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { AudioMarker, RecordingItem, VoiceMode } from '../types/audio';
import {
  audioBufferToWavBlob,
  decodeAudioBlob,
  extractPeaksFromAudioBuffer,
  formatArabicDate,
  formatDurationShort,
  formatFileSize,
  formatTimecode,
  getExtensionFromMime,
  getShortFormatLabel,
  triggerBlobDownload,
  trimAudioBuffer,
} from '../utils/audioExport';
import { masterAudioBufferOffline } from '../utils/studioMastering';
import { BackgroundMusicMixer } from './BackgroundMusicMixer';
import { PlaybackWaveform } from './PlaybackWaveform';

interface RecordingDetailPanelProps {
  recording: RecordingItem;
  onBackToStudio: () => void;
  onUpdateRecording: (updated: RecordingItem) => Promise<void>;
  onSaveNewRecording: (newRec: RecordingItem) => Promise<void>;
  onDeleteRecording: (id: string) => Promise<void>;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

export const RecordingDetailPanel: React.FC<RecordingDetailPanelProps> = ({
  recording,
  onBackToStudio,
  onUpdateRecording,
  onSaveNewRecording,
  onDeleteRecording,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [loop, setLoop] = useState(false);

  // Voice character + rendered mix preview state
  const [voiceMode, setVoiceMode] = useState<VoiceMode>('natural');
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [previewPeaks, setPreviewPeaks] = useState<number[] | null>(null);
  const [previewLabel, setPreviewLabel] = useState<string | null>(null);
  const [masterPreviewMeta, setMasterPreviewMeta] = useState<{
    durationMs: number;
    sampleRate: number;
    channels: number;
  } | null>(null);

  // Title & Notes editing
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(recording.title);
  const [notesDraft, setNotesDraft] = useState(recording.notes);

  // Trim state
  const [trimEnabled, setTrimEnabled] = useState(false);
  const [trimStartMs, setTrimStartMs] = useState(0);
  const [trimEndMs, setTrimEndMs] = useState(recording.durationMs);
  const [isProcessing, setIsProcessing] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setTitleDraft(recording.title);
    setNotesDraft(recording.notes);
    setIsEditingTitle(false);
    setTrimEnabled(false);
    setTrimStartMs(0);
    setTrimEndMs(recording.durationMs);
    setCurrentTimeMs(0);
    setIsPlaying(false);
    setConfirmDelete(false);
    setActionMessage(null);
    setPreviewBlob(null);
    setPreviewPeaks(null);
    setPreviewLabel(null);
    setMasterPreviewMeta(null);
    setVoiceMode('natural');
  }, [recording.id, recording.title, recording.notes, recording.durationMs]);

  const activeBlob = previewBlob || recording.blob;
  const activePeaks = previewPeaks || recording.peaks;

  // Setup HTMLAudioElement for active blob
  useEffect(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }

    const url = URL.createObjectURL(activeBlob);
    objectUrlRef.current = url;
    const audio = new Audio(url);
    audio.preload = 'auto';
    audio.playbackRate = playbackRate;
    audio.volume = volume;
    audio.loop = loop;
    audioRef.current = audio;
    setIsPlaying(false);
    setCurrentTimeMs(0);

    const handleEnded = () => {
      if (!audio.loop) {
        setIsPlaying(false);
        setCurrentTimeMs(0);
      }
    };

    audio.addEventListener('ended', handleEnded);

    return () => {
      audio.pause();
      audio.removeEventListener('ended', handleEnded);
      audioRef.current = null;
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording.id, activeBlob]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.loop = loop;
  }, [loop]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;

    const update = () => {
      const audio = audioRef.current;
      if (audio) {
        const ms = audio.currentTime * 1000;
        if (trimEnabled && ms >= trimEndMs) {
          if (loop) {
            audio.currentTime = trimStartMs / 1000;
            setCurrentTimeMs(trimStartMs);
          } else {
            audio.pause();
            audio.currentTime = trimStartMs / 1000;
            setIsPlaying(false);
            setCurrentTimeMs(trimStartMs);
            return;
          }
        } else {
          setCurrentTimeMs(ms);
        }
      }
      rafId = requestAnimationFrame(update);
    };

    rafId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, trimEnabled, trimStartMs, trimEndMs, loop]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
      return;
    }

    if (trimEnabled && (currentTimeMs < trimStartMs || currentTimeMs >= trimEndMs)) {
      audio.currentTime = trimStartMs / 1000;
      setCurrentTimeMs(trimStartMs);
    }

    try {
      await audio.play();
      setIsPlaying(true);
    } catch {
      setActionMessage('تعذر تشغيل هذا الملف الصوتي في المتصفح.');
    }
  };

  const handleSeek = (ms: number) => {
    const clamped = Math.max(0, Math.min(recording.durationMs, ms));
    setCurrentTimeMs(clamped);
    if (audioRef.current) {
      audioRef.current.currentTime = clamped / 1000;
    }
  };

  const handleCommitTitle = async () => {
    const cleaned = titleDraft.trim();
    setIsEditingTitle(false);
    if (!cleaned || cleaned === recording.title) {
      setTitleDraft(recording.title);
      return;
    }
    await onUpdateRecording({ ...recording, title: cleaned });
  };

  const handleSaveNotes = async () => {
    if (notesDraft === recording.notes) return;
    await onUpdateRecording({ ...recording, notes: notesDraft });
  };

  const handleToggleFavorite = async () => {
    await onUpdateRecording({ ...recording, favorite: !recording.favorite });
  };

  const handleAddMarkerAtPlayhead = async () => {
    const ms = Math.round(currentTimeMs);
    const nextIdx = recording.markers.length + 1;
    const newMarker: AudioMarker = {
      id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timeMs: ms,
      label: `علامة ${nextIdx}`,
    };
    const updatedMarkers = [...recording.markers, newMarker].sort(
      (a, b) => a.timeMs - b.timeMs
    );
    await onUpdateRecording({ ...recording, markers: updatedMarkers });
  };

  const handleDeleteMarker = async (markerId: string) => {
    const updatedMarkers = recording.markers.filter((m) => m.id !== markerId);
    await onUpdateRecording({ ...recording, markers: updatedMarkers });
  };

  const handleExportWav = async () => {
    setIsProcessing(true);
    setActionMessage(null);
    try {
      const buffer = await decodeAudioBlob(activeBlob);
      const wavBlob = audioBufferToWavBlob(buffer);
      triggerBlobDownload(wavBlob, `${recording.title}.wav`);
      setActionMessage('تم تصدير الملف بصيغة WAV بنجاح.');
    } catch {
      setActionMessage('تعذر تحويل الملف إلى WAV.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExportOriginal = () => {
    const ext = getExtensionFromMime(recording.mimeType);
    triggerBlobDownload(recording.blob, `${recording.title}.${ext}`);
  };

  const handleSaveTrimmedClip = async () => {
    if (trimEndMs - trimStartMs < 200) {
      setActionMessage('يرجى تحديد مقطع لا تقل مدته عن 0.2 ثانية.');
      return;
    }
    setIsProcessing(true);
    setActionMessage(null);
    try {
      const buffer = await decodeAudioBlob(recording.blob);
      const trimmedBuffer = trimAudioBuffer(
        buffer,
        trimStartMs / 1000,
        trimEndMs / 1000
      );
      const wavBlob = audioBufferToWavBlob(trimmedBuffer);
      const peaks = extractPeaksFromAudioBuffer(trimmedBuffer, 140);
      const durationMs = Math.round(trimmedBuffer.duration * 1000);

      const newRec: RecordingItem = {
        id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title: `${recording.title} (مقصوص)`,
        createdAt: Date.now(),
        durationMs,
        mimeType: 'audio/wav',
        sizeBytes: wavBlob.size,
        sampleRate: trimmedBuffer.sampleRate,
        channels: trimmedBuffer.numberOfChannels,
        peaks,
        markers: [],
        notes: '',
        favorite: false,
        blob: wavBlob,
      };
      await onSaveNewRecording(newRec);
    } catch {
      setActionMessage('حدث خطأ أثناء قص المقطع الصوتي.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveMixedAsNew = async (
    wavBlob: Blob,
    title: string,
    durationMs: number,
    sampleRate: number,
    channels: number,
    peaks: number[]
  ) => {
    const newRec: RecordingItem = {
      id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: title.slice(0, 200),
      createdAt: Date.now(),
      durationMs,
      mimeType: 'audio/wav',
      sizeBytes: wavBlob.size,
      sampleRate,
      channels,
      peaks,
      markers: [],
      notes: '',
      favorite: false,
      blob: wavBlob,
    };
    await onSaveNewRecording(newRec);
  };

  const handleStudioMaster = async () => {
    setIsProcessing(true);
    setActionMessage(null);
    try {
      const buffer = await decodeAudioBlob(recording.blob);
      const mastered = await masterAudioBufferOffline(buffer, 'broadcast');
      const wavBlob = audioBufferToWavBlob(mastered);
      const peaks = extractPeaksFromAudioBuffer(mastered, 140);
      setPreviewBlob(wavBlob);
      setPreviewPeaks(peaks);
      setPreviewLabel('تحسين الاستوديو');
      setMasterPreviewMeta({
        durationMs: Math.round(mastered.duration * 1000),
        sampleRate: mastered.sampleRate,
        channels: mastered.numberOfChannels,
      });
      setActionMessage('تمت معالجة الصوت بجودة الاستوديو — يمكنك الاستماع الآن أو حفظ النسخة المحسّنة.');
    } catch {
      setActionMessage('تعذر تطبيق تحسين الاستوديو على هذا الملف.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveMasteredAsNew = async () => {
    if (!previewBlob || !previewPeaks || !masterPreviewMeta) return;
    await handleSaveMixedAsNew(
      previewBlob,
      `${recording.title} (ماستر الاستوديو)`,
      masterPreviewMeta.durationMs,
      masterPreviewMeta.sampleRate,
      masterPreviewMeta.channels,
      previewPeaks
    );
    setMasterPreviewMeta(null);
    setPreviewBlob(null);
    setPreviewPeaks(null);
    setPreviewLabel(null);
  };

  useEffect(() => {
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
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleSeek(currentTimeMs - 5000);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handleSeek(currentTimeMs + 5000);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        handleAddMarkerAtPlayhead();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="flex flex-col gap-6">
      {/* Main Playback Console */}
      <section className="rounded-2xl bg-[#191614] border border-[#EFE7DF]/[0.09] p-5 sm:p-7 flex flex-col gap-6">
        {/* Top Row: Back + Title + Favorite */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#EFE7DF]/[0.07]">
          <div className="flex flex-col gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={onBackToStudio}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A89F96] hover:text-[#F5EFEA] transition-colors w-fit cursor-pointer mb-1"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>العودة إلى استوديو التسجيل</span>
            </button>

            {isEditingTitle ? (
              <div className="flex items-center gap-2 max-w-lg">
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCommitTitle();
                    if (e.key === 'Escape') {
                      setTitleDraft(recording.title);
                      setIsEditingTitle(false);
                    }
                  }}
                  autoFocus
                  className="flex-1 px-3 py-1.5 rounded-lg bg-[#110F0E] border border-[#D97736]/50 text-base font-semibold text-[#F5EFEA] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCommitTitle}
                  className="p-2 rounded-lg bg-white/10 hover:bg-white/15 text-emerald-400 cursor-pointer"
                  aria-label="حفظ العنوان"
                >
                  <Check className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTitleDraft(recording.title);
                    setIsEditingTitle(false);
                  }}
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-[#A89F96] cursor-pointer"
                  aria-label="إلغاء"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-semibold text-[#F5EFEA] truncate">
                  {recording.title}
                </h1>
                {previewLabel && (
                  <span className="text-xs text-[#E58A4B] font-medium shrink-0">
                    · معاينة ({previewLabel})
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setIsEditingTitle(true)}
                  className="p-1.5 rounded-lg text-[#A89F96] hover:text-[#F5EFEA] hover:bg-white/[0.06] transition-colors cursor-pointer"
                  aria-label="تعديل اسم التسجيل"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Zero-pill unboxed metadata */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#A89F96] tabular-nums">
              <span>{formatArabicDate(recording.createdAt)}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDurationShort(recording.durationMs)}</span>
              <span aria-hidden="true">·</span>
              <span>{getShortFormatLabel(recording.mimeType)}</span>
              <span aria-hidden="true">·</span>
              <span dir="ltr">{(recording.sampleRate / 1000).toFixed(1)} kHz</span>
              <span aria-hidden="true">·</span>
              <span>{formatFileSize(recording.sizeBytes)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={handleToggleFavorite}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                recording.favorite
                  ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                  : 'bg-[#110F0E] border-[#EFE7DF]/[0.09] text-[#D6CEC5] hover:text-white'
              }`}
            >
              <Star
                className={`w-3.5 h-3.5 ${recording.favorite ? 'fill-current' : ''}`}
              />
              <span>{recording.favorite ? 'في المفضلة' : 'تفضيل'}</span>
            </motion.button>
          </div>
        </div>

        {/* Waveform Scrubber */}
        <PlaybackWaveform
          peaks={activePeaks}
          durationMs={recording.durationMs}
          currentTimeMs={currentTimeMs}
          markers={recording.markers}
          trimEnabled={trimEnabled}
          trimStartMs={trimStartMs}
          trimEndMs={trimEndMs}
          onSeek={handleSeek}
          onTrimChange={(s, e) => {
            setTrimStartMs(s);
            setTrimEndMs(e);
          }}
        />

        {/* Transport & Speed Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => handleSeek(currentTimeMs - 5000)}
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-[#110F0E] border border-[#EFE7DF]/[0.09] text-[#D6CEC5] hover:text-white hover:bg-[#25201D] transition-colors cursor-pointer"
              title="تراجع 5 ثوانٍ"
              aria-label="تراجع 5 ثوانٍ"
            >
              <RotateCw className="w-4 h-4" />
            </motion.button>

            <motion.button
              type="button"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              onClick={togglePlay}
              className="inline-flex items-center justify-center gap-2.5 min-w-[130px] px-5 py-2.5 rounded-xl bg-[#D97736] hover:bg-[#E58A4B] text-[#110F0E] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-4 h-4 fill-current" />
                  <span>إيقاف</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>تشغيل</span>
                </>
              )}
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => handleSeek(currentTimeMs + 5000)}
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-[#110F0E] border border-[#EFE7DF]/[0.09] text-[#D6CEC5] hover:text-white hover:bg-[#25201D] transition-colors cursor-pointer"
              title="تقديم 5 ثوانٍ"
              aria-label="تقديم 5 ثوانٍ"
            >
              <RotateCcw className="w-4 h-4" />
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => setLoop((prev) => !prev)}
              className={`inline-flex items-center justify-center w-10 h-10 rounded-xl border transition-colors cursor-pointer ${
                loop
                  ? 'bg-[#D97736]/15 border-[#D97736]/40 text-[#E58A4B]'
                  : 'bg-[#110F0E] border-[#EFE7DF]/[0.09] text-[#A89F96] hover:text-white'
              }`}
              title="تكرار التشغيل"
              aria-label="تكرار التشغيل"
            >
              <Repeat className="w-4 h-4" />
            </motion.button>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {/* Volume */}
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-[#A89F96]" />
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={volume}
                onChange={(e) => setVolume(parseFloat(e.target.value))}
                aria-label="مستوى صوت التشغيل"
                className="studio-slider w-20"
              />
            </div>

            {/* Playback Speed */}
            <div
              dir="ltr"
              className="flex items-center gap-1 p-1 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.07]"
            >
              {SPEED_OPTIONS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setPlaybackRate(sp)}
                  className={`px-2 py-1 rounded text-xs font-mono-tabular transition-colors cursor-pointer ${
                    playbackRate === sp
                      ? 'bg-[#25201D] text-[#F5EFEA] font-medium'
                      : 'text-[#8C8278] hover:text-[#F5EFEA]'
                  }`}
                >
                  {sp}x
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Tools & Export Row */}
        <div className="pt-4 border-t border-[#EFE7DF]/[0.07] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setTrimEnabled((prev) => !prev);
                setActionMessage(null);
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                trimEnabled
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                  : 'bg-[#110F0E] border-[#EFE7DF]/[0.09] text-[#D6CEC5] hover:text-white'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>{trimEnabled ? 'إلغاء أداة القص' : 'قص المقطع'}</span>
            </button>

            <button
              type="button"
              onClick={handleAddMarkerAtPlayhead}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.09] text-xs font-medium text-[#D6CEC5] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>إضافة علامة هنا</span>
            </button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={handleStudioMaster}
              disabled={isProcessing}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                masterPreviewMeta
                  ? 'bg-[#D97736]/20 border-[#D97736] text-[#E58A4B]'
                  : 'bg-[#110F0E] border-[#EFE7DF]/[0.09] text-[#D6CEC5] hover:text-white hover:border-[#D97736]/50'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#E58A4B]" />
              <span>{isProcessing ? 'جارٍ التحسين...' : 'تحسين الاستوديو'}</span>
            </motion.button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportWav}
              disabled={isProcessing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#25201D] hover:bg-[#2F2824] border border-[#EFE7DF]/[0.12] text-xs font-medium text-[#F5EFEA] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#E58A4B]" />
              <span>{isProcessing ? 'جارٍ التجهيز...' : 'تصدير WAV'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportOriginal}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#110F0E] hover:bg-white/[0.05] border border-[#EFE7DF]/[0.09] text-xs font-medium text-[#D6CEC5] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تحميل الأصل ({getShortFormatLabel(recording.mimeType)})</span>
            </button>
          </div>
        </div>

        {/* Active Trim Bar */}
        {trimEnabled && (
          <div className="p-4 rounded-xl bg-[#110F0E] border border-amber-500/25 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <span className="text-amber-300 font-medium">نطاق القص المحدد:</span>
              <span dir="ltr" className="font-mono-tabular text-[#F5EFEA]">
                {formatTimecode(trimStartMs, true)} → {formatTimecode(trimEndMs, true)}
              </span>
              <span className="text-[#8C8278]">
                (المدة: {formatTimecode(Math.max(0, trimEndMs - trimStartMs), true)})
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  const audio = audioRef.current;
                  if (!audio) return;
                  audio.currentTime = trimStartMs / 1000;
                  setCurrentTimeMs(trimStartMs);
                  await audio.play();
                  setIsPlaying(true);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs font-medium text-[#F5EFEA] transition-colors cursor-pointer whitespace-nowrap"
              >
                معاينة الجزء المحدد
              </button>
              <button
                type="button"
                onClick={handleSaveTrimmedClip}
                disabled={isProcessing}
                className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#110F0E] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isProcessing ? 'جارٍ القص...' : 'حفظ كمقطع جديد'}
              </button>
            </div>
          </div>
        )}

        {masterPreviewMeta && previewBlob && (
          <div className="p-4 rounded-xl bg-[#110F0E] border border-[#D97736]/35 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[#F5EFEA]">
              معاينة النسخة المحسّنة بجودة الاستوديو نشطة حالياً — اضغط تشغيل للمقارنة.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMasterPreviewMeta(null);
                  setPreviewBlob(null);
                  setPreviewPeaks(null);
                  setPreviewLabel(null);
                  setActionMessage(null);
                }}
                className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs text-[#D6CEC5] cursor-pointer whitespace-nowrap"
              >
                العودة للأصل
              </button>
              <button
                type="button"
                onClick={handleSaveMasteredAsNew}
                className="px-4 py-1.5 rounded-lg bg-[#D97736] hover:bg-[#E58A4B] text-[#110F0E] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                حفظ النسخة المحسّنة
              </button>
            </div>
          </div>
        )}

        {actionMessage && (
          <p className="text-xs text-emerald-400">{actionMessage}</p>
        )}
      </section>

      {/* Voice Effects & Background Music Mixing Console */}
      <BackgroundMusicMixer
        recordingTitle={recording.title}
        recordingBlob={recording.blob}
        voiceMode={voiceMode}
        onVoiceModeChange={setVoiceMode}
        isPreviewActive={previewBlob !== null}
        onPreviewRendered={(blob, peaks, label) => {
          setMasterPreviewMeta(null);
          setPreviewBlob(blob);
          setPreviewPeaks(peaks);
          setPreviewLabel(label);
        }}
        onClearPreview={() => {
          setMasterPreviewMeta(null);
          setPreviewBlob(null);
          setPreviewPeaks(null);
          setPreviewLabel(null);
        }}
        onSaveMixedAsNew={handleSaveMixedAsNew}
      />

      {/* Markers & Notes Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl bg-[#191614] border border-[#EFE7DF]/[0.09] p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F5EFEA]">
              العلامات الزمنية ({recording.markers.length})
            </h2>
          </div>

          {recording.markers.length === 0 ? (
            <p className="text-xs text-[#8C8278] py-4">
              لا توجد علامات زمنية لهذا التسجيل. اضغط "إضافة علامة هنا" أو حرف M أثناء التشغيل لتمييز اللحظات المهمة.
            </p>
          ) : (
            <ul className="divide-y divide-[#EFE7DF]/[0.06]">
              {recording.markers.map((marker) => (
                <li
                  key={marker.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => handleSeek(marker.timeMs)}
                    className="flex items-center gap-3 text-right hover:text-[#E58A4B] transition-colors cursor-pointer min-w-0"
                  >
                    <span
                      dir="ltr"
                      className="font-mono-tabular text-xs text-amber-400 shrink-0"
                    >
                      {formatTimecode(marker.timeMs, false)}
                    </span>
                    <span className="text-sm text-[#F5EFEA] truncate">
                      {marker.label}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteMarker(marker.id)}
                    className="p-1.5 rounded text-[#8C8278] hover:text-red-400 transition-colors cursor-pointer"
                    aria-label="حذف العلامة"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl bg-[#191614] border border-[#EFE7DF]/[0.09] p-5 flex flex-col gap-4 justify-between">
          <div className="flex flex-col gap-2">
            <label htmlFor="recording-notes" className="text-sm font-semibold text-[#F5EFEA]">
              ملاحظات التسجيل
            </label>
            <textarea
              id="recording-notes"
              rows={3}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              onBlur={handleSaveNotes}
              placeholder="أضف وصفاً أو ملخصاً للمحتوى الصوتي..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.09] text-sm text-[#F5EFEA] placeholder:text-[#6B625B] focus:outline-none focus:border-[#D97736] resize-none"
            />
          </div>

          <div className="pt-3 border-t border-[#EFE7DF]/[0.07] flex items-center justify-between gap-3">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 hover:text-red-300 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>حذف هذا التسجيل</span>
              </button>
            ) : (
              <div className="flex items-center gap-3 w-full justify-between">
                <span className="text-xs text-red-300">هل أنت متأكد من الحذف النهائي؟</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-1.5 rounded-lg bg-white/[0.06] text-xs text-[#D6CEC5] hover:text-white cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRecording(recording.id)}
                    className="px-3 py-1.5 rounded-lg bg-[#E04F3E] hover:bg-[#EA5D4D] text-xs font-medium text-white cursor-pointer"
                  >
                    تأكيد الحذف
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
