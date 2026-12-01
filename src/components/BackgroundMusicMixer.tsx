import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Baby,
  Check,
  Download,
  Link2,
  Music,
  Play,
  RotateCcw,
  Save,
  Upload,
  UserRound,
  Volume2,
  X,
} from 'lucide-react';
import {
  BackgroundMusicTrack,
  MixSettings,
  VoiceMode,
} from '../types/audio';
import {
  audioBufferToWavBlob,
  decodeAudioBlob,
  extractPeaksFromAudioBuffer,
  formatDurationShort,
  triggerBlobDownload,
} from '../utils/audioExport';
import { mixVoiceAndMusicToBuffer } from '../utils/voiceEffects';

interface BackgroundMusicMixerProps {
  recordingTitle: string;
  recordingBlob: Blob;
  voiceMode: VoiceMode;
  onVoiceModeChange: (mode: VoiceMode) => void;
  onPreviewRendered: (wavBlob: Blob, peaks: number[], label: string) => void;
  onClearPreview: () => void;
  isPreviewActive: boolean;
  onSaveMixedAsNew: (
    wavBlob: Blob,
    title: string,
    durationMs: number,
    sampleRate: number,
    channels: number,
    peaks: number[]
  ) => Promise<void>;
}

const DEFAULT_MIX: MixSettings = {
  voiceVolume: 1.0,
  musicVolume: 0.35,
  offsetSec: 0,
  fadeInSec: 1.5,
  fadeOutSec: 2.0,
  loop: true,
  autoDucking: true,
};

const VOICE_OPTIONS: {
  id: VoiceMode;
  label: string;
  hint: string;
  Icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'natural', label: 'طبيعي', hint: 'النبرة الأصلية', Icon: UserRound },
  { id: 'woman', label: 'صوت امرأة', hint: 'نبرة أنثوية دافئة', Icon: UserRound },
  { id: 'child', label: 'صوت طفل', hint: 'نبرة مرتفعة ومشرقة', Icon: Baby },
];

export const BackgroundMusicMixer: React.FC<BackgroundMusicMixerProps> = ({
  recordingTitle,
  recordingBlob,
  voiceMode,
  onVoiceModeChange,
  onPreviewRendered,
  onClearPreview,
  isPreviewActive,
  onSaveMixedAsNew,
}) => {
  const [musicTrack, setMusicTrack] = useState<BackgroundMusicTrack | null>(null);
  const [sourceTab, setSourceTab] = useState<'file' | 'url'>('file');
  const [musicUrlInput, setMusicUrlInput] = useState('');
  const [mix, setMix] = useState<MixSettings>(DEFAULT_MIX);
  const [isLoadingMusic, setIsLoadingMusic] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusOk, setStatusOk] = useState<string | null>(null);

  const musicFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleMusicFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setStatusError(null);
    setStatusOk(null);
    setIsLoadingMusic(true);

    try {
      const buffer = await decodeAudioBlob(file);
      setMusicTrack({
        name: file.name.replace(/\.[^/.]+$/, '') || 'موسيقى خلفية',
        sourceType: 'file',
        durationMs: Math.round(buffer.duration * 1000),
        buffer,
      });
      setStatusOk('تم تحميل الموسيقى الخلفية وتجهيزها للمزج.');
    } catch {
      setStatusError('تعذر قراءة الملف الموسيقي. تأكد من أنه بصيغة MP3 أو WAV أو M4A أو OGG.');
    } finally {
      setIsLoadingMusic(false);
    }
  };

  const handleLoadMusicUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = musicUrlInput.trim();
    if (!raw) return;

    setStatusError(null);
    setStatusOk(null);

    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      setStatusError('الرابط غير صالح. يرجى إدخال رابط صوتي مباشر يبدأ بـ https://');
      return;
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      setStatusError('يُسمح فقط بروابط HTTP أو HTTPS.');
      return;
    }

    setIsLoadingMusic(true);
    try {
      const response = await fetch(parsed.toString());
      if (!response.ok) {
        throw new Error('HTTP error');
      }
      const blob = await response.blob();
      const buffer = await decodeAudioBlob(blob);
      const pathName = parsed.pathname.split('/').pop() || 'موسيقى من رابط';
      setMusicTrack({
        name: decodeURIComponent(pathName.replace(/\.[^/.]+$/, '')) || 'موسيقى من رابط',
        sourceType: 'url',
        sourceUrl: parsed.toString(),
        durationMs: Math.round(buffer.duration * 1000),
        buffer,
      });
      setStatusOk('تم جلب الموسيقى من الرابط وتجهيزها للدمج.');
    } catch {
      setStatusError(
        'تعذر جلب الملف الصوتي من هذا الرابط مباشرة (قد يمنع الخادم الخارجي القراءة المباشرة CORS). يمكنك تحميل الأغنية ورفعها كملف من جهازك.'
      );
    } finally {
      setIsLoadingMusic(false);
    }
  };

  const renderMix = async () => {
    const voiceBuffer = await decodeAudioBlob(recordingBlob);
    const mixedBuffer = await mixVoiceAndMusicToBuffer(
      voiceBuffer,
      voiceMode,
      musicTrack?.buffer || null,
      mix
    );
    const wavBlob = audioBufferToWavBlob(mixedBuffer);
    const peaks = extractPeaksFromAudioBuffer(mixedBuffer, 140);
    return { mixedBuffer, wavBlob, peaks };
  };

  const handlePreviewMix = async () => {
    setStatusError(null);
    setStatusOk(null);
    setIsRendering(true);
    try {
      const { wavBlob, peaks } = await renderMix();
      const suffix = musicTrack ? 'مع موسيقى' : 'معدّل';
      onPreviewRendered(wavBlob, peaks, suffix);
      setStatusOk('تم تجهيز المعاينة — اضغط تشغيل للاستماع إلى النتيجة.');
    } catch {
      setStatusError('حدث خطأ أثناء معالجة الصوت.');
    } finally {
      setIsRendering(false);
    }
  };

  const handleExportMixWav = async () => {
    setStatusError(null);
    setStatusOk(null);
    setIsRendering(true);
    try {
      const { wavBlob } = await renderMix();
      triggerBlobDownload(wavBlob, `${recordingTitle}-mix.wav`);
      setStatusOk('تم تصدير المزيج النهائي بصيغة WAV.');
    } catch {
      setStatusError('تعذر تصدير المزيج الصوتي.');
    } finally {
      setIsRendering(false);
    }
  };

  const handleSaveAsNew = async () => {
    setStatusError(null);
    setStatusOk(null);
    setIsRendering(true);
    try {
      const { mixedBuffer, wavBlob, peaks } = await renderMix();
      const tag = musicTrack ? 'مع موسيقى' : voiceMode === 'woman' ? 'صوت امرأة' : voiceMode === 'child' ? 'صوت طفل' : 'معدّل';
      await onSaveMixedAsNew(
        wavBlob,
        `${recordingTitle} (${tag})`,
        Math.round(mixedBuffer.duration * 1000),
        mixedBuffer.sampleRate,
        mixedBuffer.numberOfChannels,
        peaks
      );
      setStatusOk('تم حفظ النسخة الجديدة في المكتبة.');
    } catch {
      setStatusError('تعذر حفظ النسخة الجديدة.');
    } finally {
      setIsRendering(false);
    }
  };

  return (
    <section className="rounded-2xl bg-[#191614] border border-[#EFE7DF]/[0.09] p-5 sm:p-6 flex flex-col gap-6">
      <input
        ref={musicFileInputRef}
        type="file"
        accept="audio/*"
        onChange={handleMusicFile}
        className="hidden"
      />

      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EFE7DF]/[0.07]">
        <div className="flex items-center gap-2.5">
          <Music className="w-4 h-4 text-[#E58A4B]" />
          <h2 className="text-sm font-semibold text-[#F5EFEA]">
            تعديل نبرة الصوت ودمج موسيقى الخلفية
          </h2>
        </div>

        {isPreviewActive && (
          <button
            type="button"
            onClick={onClearPreview}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#D97736]/15 border border-[#D97736]/35 text-xs font-medium text-[#E58A4B] hover:bg-[#D97736]/25 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>العودة للصوت الأصلي</span>
          </button>
        )}
      </div>

      {/* Step 1: Voice Character Modification */}
      <div className="flex flex-col gap-2.5">
        <span className="text-xs font-medium text-[#A89F96]">
          نبرة الصوت (تطبيق على المقطع)
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {VOICE_OPTIONS.map((opt) => {
            const active = voiceMode === opt.id;
            const Icon = opt.Icon;
            return (
              <motion.button
                key={opt.id}
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={() => onVoiceModeChange(opt.id)}
                className={`p-3 rounded-xl border text-right transition-colors cursor-pointer flex items-center gap-3 ${
                  active
                    ? 'bg-[#D97736]/15 border-[#D97736]/55 text-[#F5EFEA]'
                    : 'bg-[#110F0E] border-[#EFE7DF]/[0.08] text-[#A89F96] hover:text-[#F5EFEA] hover:border-[#EFE7DF]/[0.16]'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    active ? 'bg-[#D97736] text-[#110F0E]' : 'bg-[#221E1B] text-[#A89F96]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-semibold">{opt.label}</span>
                  <span className="text-[11px] text-[#8C8278]">{opt.hint}</span>
                </div>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Background Music Track Input */}
      <div className="flex flex-col gap-3 pt-2 border-t border-[#EFE7DF]/[0.07]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#A89F96]">
            موسيقى الخلفية (اختياري — ملف صوتي أو رابط مباشر)
          </span>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.07]">
            <button
              type="button"
              onClick={() => setSourceTab('file')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                sourceTab === 'file'
                  ? 'bg-[#25201D] text-[#F5EFEA]'
                  : 'text-[#8C8278] hover:text-[#F5EFEA]'
              }`}
            >
              رفع ملف أغنية
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('url')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                sourceTab === 'url'
                  ? 'bg-[#25201D] text-[#F5EFEA]'
                  : 'text-[#8C8278] hover:text-[#F5EFEA]'
              }`}
            >
              رابط أغنية
            </button>
          </div>
        </div>

        {musicTrack ? (
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#110F0E] border border-[#D97736]/35">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#D97736]/20 text-[#E58A4B] flex items-center justify-center shrink-0">
                <Music className="w-4 h-4" />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-semibold text-[#F5EFEA] truncate">
                  {musicTrack.name}
                </span>
                <span className="text-[11px] text-[#8C8278] tabular-nums">
                  {musicTrack.sourceType === 'url' ? 'من رابط مباشر' : 'ملف محلي'} ·{' '}
                  {formatDurationShort(musicTrack.durationMs)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMusicTrack(null)}
              className="p-1.5 rounded-lg text-[#8C8278] hover:text-red-400 hover:bg-white/[0.05] transition-colors cursor-pointer shrink-0"
              aria-label="إزالة الموسيقى الخلفية"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : sourceTab === 'file' ? (
          <button
            type="button"
            onClick={() => musicFileInputRef.current?.click()}
            disabled={isLoadingMusic}
            className="flex items-center justify-center gap-2.5 py-3.5 px-4 rounded-xl bg-[#110F0E] hover:bg-[#221E1B] border border-dashed border-[#EFE7DF]/[0.18] text-xs font-medium text-[#D6CEC5] transition-colors cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-4 h-4 text-[#E58A4B]" />
            <span>
              {isLoadingMusic ? 'جارٍ تحميل الموسيقى...' : 'اختر أغنية أو موسيقى خلفية من جهازك'}
            </span>
          </button>
        ) : (
          <form onSubmit={handleLoadMusicUrl} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Link2 className="w-3.5 h-3.5 text-[#8C8278] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="url"
                dir="ltr"
                value={musicUrlInput}
                onChange={(e) => setMusicUrlInput(e.target.value)}
                placeholder="https://example.com/background-track.mp3"
                className="w-full pr-9 pl-3 py-2.5 rounded-xl bg-[#110F0E] border border-[#EFE7DF]/[0.1] text-xs text-[#F5EFEA] placeholder:text-[#6B625B] focus:outline-none focus:border-[#D97736]"
              />
            </div>
            <button
              type="submit"
              disabled={isLoadingMusic || !musicUrlInput.trim()}
              className="px-4 py-2.5 rounded-xl bg-[#D97736] hover:bg-[#E58A4B] text-[#110F0E] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isLoadingMusic ? 'جارٍ الجلب...' : 'ربط الأغنية'}
            </button>
          </form>
        )}
      </div>

      {/* Step 3: Volume Balance, Offset Sync & Fade Formatting */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#EFE7DF]/[0.07]">
        {/* Voice Volume */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#A89F96] inline-flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5" />
              <span>مستوى الصوت الرئيسي</span>
            </span>
            <span dir="ltr" className="font-mono-tabular text-[#F5EFEA]">
              {Math.round(mix.voiceVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min="0"
            max="1.5"
            step="0.05"
            value={mix.voiceVolume}
            onChange={(e) =>
              setMix((prev) => ({ ...prev, voiceVolume: parseFloat(e.target.value) }))
            }
            className="studio-slider w-full"
          />
        </div>

        {/* Music Volume */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#A89F96] inline-flex items-center gap-1.5">
              <Music className="w-3.5 h-3.5" />
              <span>مستوى موسيقى الخلفية</span>
            </span>
            <span dir="ltr" className="font-mono-tabular text-[#F5EFEA]">
              {Math.round(mix.musicVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.02"
            value={mix.musicVolume}
            onChange={(e) =>
              setMix((prev) => ({ ...prev, musicVolume: parseFloat(e.target.value) }))
            }
            className="studio-slider w-full"
          />
        </div>

        {/* Music Start Sync Offset */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#A89F96]">مزامنة بداية الموسيقى (إزاحة)</span>
            <span dir="ltr" className="font-mono-tabular text-[#F5EFEA]">
              {mix.offsetSec > 0 ? `+${mix.offsetSec}s` : `${mix.offsetSec}s`}
            </span>
          </div>
          <input
            type="range"
            min="-15"
            max="15"
            step="0.5"
            value={mix.offsetSec}
            onChange={(e) =>
              setMix((prev) => ({ ...prev, offsetSec: parseFloat(e.target.value) }))
            }
            className="studio-slider w-full"
          />
        </div>

        {/* Fade In & Fade Out */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#A89F96]">تلاشي الدخول</span>
              <span dir="ltr" className="font-mono-tabular text-[#F5EFEA]">
                {mix.fadeInSec}s
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="5"
              step="0.5"
              value={mix.fadeInSec}
              onChange={(e) =>
                setMix((prev) => ({ ...prev, fadeInSec: parseFloat(e.target.value) }))
              }
              className="studio-slider w-full"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#A89F96]">تلاشي الخروج</span>
              <span dir="ltr" className="font-mono-tabular text-[#F5EFEA]">
                {mix.fadeOutSec}s
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="5"
              step="0.5"
              value={mix.fadeOutSec}
              onChange={(e) =>
                setMix((prev) => ({ ...prev, fadeOutSec: parseFloat(e.target.value) }))
              }
              className="studio-slider w-full"
            />
          </div>
        </div>
      </div>

      {/* Formatting Toggles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setMix((prev) => ({ ...prev, autoDucking: !prev.autoDucking }))}
          className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
            mix.autoDucking
              ? 'bg-[#EFE7DF]/[0.06] border-[#EFE7DF]/[0.18] text-[#F5EFEA]'
              : 'bg-[#110F0E] border-[#EFE7DF]/[0.07] text-[#8C8278]'
          }`}
        >
          <span>تخفيض الموسيقى تلقائياً عند الكلام</span>
          <span className={mix.autoDucking ? 'text-emerald-400' : 'text-[#6B625B]'}>
            {mix.autoDucking ? 'مفعّل' : 'متوقف'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMix((prev) => ({ ...prev, loop: !prev.loop }))}
          className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
            mix.loop
              ? 'bg-[#EFE7DF]/[0.06] border-[#EFE7DF]/[0.18] text-[#F5EFEA]'
              : 'bg-[#110F0E] border-[#EFE7DF]/[0.07] text-[#8C8278]'
          }`}
        >
          <span>تكرار الموسيقى حتى نهاية الصوت</span>
          <span className={mix.loop ? 'text-emerald-400' : 'text-[#6B625B]'}>
            {mix.loop ? 'مفعّل' : 'متوقف'}
          </span>
        </button>
      </div>

      {statusError && (
        <p role="alert" className="text-xs text-red-300 leading-relaxed">
          {statusError}
        </p>
      )}
      {statusOk && (
        <p className="text-xs text-emerald-400 inline-flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5" />
          <span>{statusOk}</span>
        </p>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#EFE7DF]/[0.07]">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          disabled={isRendering}
          onClick={handlePreviewMix}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#25201D] hover:bg-[#2F2824] border border-[#EFE7DF]/[0.12] text-xs font-semibold text-[#F5EFEA] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          <Play className="w-3.5 h-3.5 text-[#E58A4B]" />
          <span>{isRendering ? 'جارٍ المعالجة...' : 'تطبيق ومعاينة في المشغل'}</span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          disabled={isRendering}
          onClick={handleSaveAsNew}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#D97736] hover:bg-[#E58A4B] text-[#110F0E] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          <Save className="w-3.5 h-3.5" />
          <span>حفظ المزيج كمقطع جديد</span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          disabled={isRendering}
          onClick={handleExportMixWav}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F5EFEA] hover:bg-white text-[#110F0E] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>تصدير المزيج WAV</span>
        </motion.button>
      </div>
    </section>
  );
};
