import React from 'react';
import { motion } from 'motion/react';
import {
  Baby,
  BookmarkPlus,
  Headphones,
  Mic,
  Pause,
  Play,
  Radio,
  RotateCcw,
  SlidersHorizontal,
  Square,
  UserRound,
  Volume2,
} from 'lucide-react';
import {
  AudioMarker,
  InputDeviceInfo,
  RecorderSettings,
  RecorderStatus,
  StudioProfile,
  VisualizerMode,
  VoiceMode,
} from '../types/audio';
import { formatTimecode } from '../utils/audioExport';
import { LiveStudioChain } from '../utils/studioMastering';
import { LevelMeter } from './LevelMeter';
import { LiveVisualizerCanvas } from './LiveVisualizerCanvas';

interface RecorderConsoleProps {
  status: RecorderStatus;
  elapsedMs: number;
  markers: AudioMarker[];
  devices: InputDeviceInfo[];
  sampleRate: number;
  settings: RecorderSettings;
  visualizerMode: VisualizerMode;
  analyserNode: React.RefObject<AnalyserNode | null>;
  studioChain?: React.RefObject<LiveStudioChain | null>;
  error: string | null;
  countdownRemaining?: number | null;
  maxRecordingMinutes?: number;
  onClearError: () => void;
  onOpenOptions: () => void;
  onVisualizerModeChange: (mode: VisualizerMode) => void;
  onSettingsChange: (patch: Partial<RecorderSettings>) => void;
  onToggleMonitorPreview: () => void;
  onStartRecording: () => void;
  onCancelCountdown?: () => void;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onAddMarker: () => void;
  onStopAndSave: () => void;
  onDiscardRecording: () => void;
}

const VOICE_MODES: {
  id: VoiceMode;
  label: string;
  Icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'natural', label: 'طبيعي', Icon: UserRound },
  { id: 'woman', label: 'امرأة', Icon: UserRound },
  { id: 'child', label: 'طفل', Icon: Baby },
];

const STUDIO_PROFILES: {
  id: StudioProfile;
  label: string;
  desc: string;
  chainNote: string;
}[] = [
  {
    id: 'broadcast',
    label: 'إذاعي احترافي',
    desc: 'توازن صوتي + ضغط ديناميكي',
    chainNote: 'فلتر همهمة 85Hz · عزل صدى الغرفة · حضور إذاعي · ضاغط ومحدد ذروة',
  },
  {
    id: 'crisp',
    label: 'إلقاء نقي',
    desc: 'وضوح عالٍ للميكروفون العادي',
    chainNote: 'فلتر همهمة 105Hz · إزالة الكتمة · تعزيز الوضوح 3.6kHz · ضاغط محكم',
  },
  {
    id: 'warm_podcast',
    label: 'صوت دافئ',
    desc: 'امتلاء شتوي مريح للسرد',
    chainNote: 'فلتر 75Hz · تعزيز الدفء 150Hz · ضاغط ناعم · محدد أمان -1.2 dBFS',
  },
  {
    id: 'raw',
    label: 'خام',
    desc: 'إشارة الميكروفون بدون معالجة',
    chainNote: 'التسجيل المباشر بدون موازن صوتي أو ضاغط ديناميكي',
  },
];

export const RecorderConsole: React.FC<RecorderConsoleProps> = ({
  status,
  elapsedMs,
  markers,
  devices,
  sampleRate,
  settings,
  visualizerMode,
  analyserNode,
  studioChain,
  error,
  countdownRemaining = null,
  maxRecordingMinutes = 60,
  onClearError,
  onOpenOptions,
  onVisualizerModeChange,
  onSettingsChange,
  onToggleMonitorPreview,
  onStartRecording,
  onCancelCountdown,
  onPauseRecording,
  onResumeRecording,
  onAddMarker,
  onStopAndSave,
  onDiscardRecording,
}) => {
  const isRecording = status === 'recording';
  const isPaused = status === 'paused';
  const isMonitoring = status === 'monitoring';
  const isRequesting = status === 'requesting';
  const isSessionActive = isRecording || isPaused;

  const statusText = isRecording
    ? 'جارٍ التسجيل'
    : isPaused
    ? 'متوقف مؤقتاً'
    : isMonitoring
    ? 'فحص الإشارة المباشر'
    : isRequesting
    ? 'جارٍ الاتصال بالميكروفون...'
    : 'جاهز للتسجيل';

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-200"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={onClearError}
            className="text-xs font-medium text-red-300 hover:text-white underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Main Warm Winter Studio Console */}
      <section className="rounded-2xl bg-[#191614] border border-[#EFE7DF]/[0.09] p-5 sm:p-7 flex flex-col gap-6">
        {/* Console Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#EFE7DF]/[0.07]">
          <div className="flex items-center gap-3">
            {isRecording && (
              <span
                className="w-2.5 h-2.5 rounded-full bg-[#E04F3E] animate-pulse shrink-0"
                aria-hidden="true"
              />
            )}
            <span
              className={`text-sm font-medium ${
                isRecording
                  ? 'text-[#F07163]'
                  : isPaused
                  ? 'text-amber-400'
                  : 'text-[#F5EFEA]'
              }`}
            >
              {statusText}
            </span>
            <span className="text-[#5C534B]" aria-hidden="true">
              ·
            </span>
            <span dir="ltr" className="text-xs font-mono-tabular text-[#A89F96]">
              {(sampleRate / 1000).toFixed(1)} kHz
            </span>
            <span className="text-[#5C534B]" aria-hidden="true">
              ·
            </span>
            <span dir="ltr" className="text-xs font-mono-tabular text-[#A89F96]">
              {Math.round(settings.bitrate / 1000)} kbps
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!isSessionActive && (
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={onOpenOptions}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#221E1B] border border-[#EFE7DF]/[0.09] text-xs font-medium text-[#D6CEC5] hover:text-white hover:border-[#EFE7DF]/[0.18] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#E58A4B]" />
                <span>خيارات</span>
              </motion.button>
            )}
            {!isSessionActive && (
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={onToggleMonitorPreview}
                disabled={isRequesting}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isMonitoring
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-[#221E1B] border-[#EFE7DF]/[0.09] text-[#D6CEC5] hover:text-white hover:border-[#EFE7DF]/[0.18]'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                <span>{isMonitoring ? 'إيقاف الفحص' : 'فحص الميكروفون'}</span>
              </motion.button>
            )}

            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.07]">
              <button
                type="button"
                onClick={() => onVisualizerModeChange('waveform')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  visualizerMode === 'waveform'
                    ? 'bg-[#26211E] text-[#F5EFEA]'
                    : 'text-[#8C8278] hover:text-[#F5EFEA]'
                }`}
              >
                الموجة
              </button>
              <button
                type="button"
                onClick={() => onVisualizerModeChange('spectrum')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  visualizerMode === 'spectrum'
                    ? 'bg-[#26211E] text-[#F5EFEA]'
                    : 'text-[#8C8278] hover:text-[#F5EFEA]'
                }`}
              >
                الترددات
              </button>
            </div>
          </div>
        </div>

        {/* Timecode Display */}
        <div className="flex flex-col items-center justify-center py-1">
          <div
            dir="ltr"
            className={`font-mono-tabular text-5xl sm:text-6xl font-semibold tracking-tight select-none transition-colors ${
              countdownRemaining !== null
                ? 'text-[#E58A4B]'
                : isRecording
                ? 'text-[#F5EFEA]'
                : isPaused
                ? 'text-amber-300'
                : 'text-[#D6CEC5]'
            }`}
          >
            {countdownRemaining !== null
              ? `00:0${countdownRemaining}`
              : formatTimecode(elapsedMs, true)}
          </div>
          <p className="mt-2 text-xs text-[#8C8278]">
            {countdownRemaining !== null
              ? 'يبدأ التسجيل تلقائياً بعد انتهاء العد التنازلي...'
              : isSessionActive
              ? `اضغط M لإضافة علامة زمنية · الحد الأقصى ${maxRecordingMinutes} دقيقة`
              : 'اختر نبرة الصوت والميكروفون ثم اضغط بدء التسجيل'}
          </p>
        </div>

        {/* Live Voice Character Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#110F0E] border border-[#EFE7DF]/[0.07]">
          <span className="text-xs font-medium text-[#A89F96]">
            نبرة الصوت أثناء التسجيل:
          </span>
          <div className="flex items-center gap-1.5">
            {VOICE_MODES.map((m) => {
              const active = settings.voiceMode === m.id;
              const Icon = m.Icon;
              return (
                <motion.button
                  key={m.id}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => onSettingsChange({ voiceMode: m.id })}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#D97736] border-[#D97736] text-[#110F0E] font-semibold'
                      : 'bg-[#191614] border-[#EFE7DF]/[0.08] text-[#D6CEC5] hover:border-[#EFE7DF]/[0.2]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{m.label}</span>
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Live Waveform / Spectrum */}
        <LiveVisualizerCanvas
          analyserNode={analyserNode}
          status={status}
          mode={visualizerMode}
          markers={markers}
          elapsedMs={elapsedMs}
        />

        {/* Real-time dBFS Meter */}
        <LevelMeter
          analyserNode={analyserNode}
          studioChain={studioChain}
          status={status}
          showClipWarning={settings.clipWarningEnabled}
        />

        {/* Transport Controls */}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {countdownRemaining !== null ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onCancelCountdown}
              className="inline-flex items-center justify-center gap-2.5 min-w-[200px] px-7 py-3.5 rounded-xl bg-[#D97736] hover:bg-[#E58A4B] text-[#110F0E] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>إلغاء العد التنازلي ({countdownRemaining})</span>
            </motion.button>
          ) : !isSessionActive ? (
            <motion.button
              type="button"
              whileHover={{ scale: 1.015 }}
              whileTap={{ scale: 0.97 }}
              onClick={onStartRecording}
              disabled={isRequesting}
              className="inline-flex items-center justify-center gap-3 min-w-[210px] px-7 py-3.5 rounded-xl bg-[#E04F3E] hover:bg-[#EA5D4D] text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 shadow-lg shadow-[#E04F3E]/20"
            >
              <Mic className="w-4 h-4" />
              <span>{isRequesting ? 'جارٍ التجهيز...' : 'بدء التسجيل'}</span>
            </motion.button>
          ) : (
            <>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onStopAndSave}
                className="inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-xl bg-[#E04F3E] hover:bg-[#EA5D4D] text-white font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>إنهاء وحفظ</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={isPaused ? onResumeRecording : onPauseRecording}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#25201D] hover:bg-[#2F2824] border border-[#EFE7DF]/[0.1] text-[#F5EFEA] font-medium text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isPaused ? (
                  <>
                    <Play className="w-4 h-4 fill-current text-[#E58A4B]" />
                    <span>استئناف</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-4 h-4 fill-current text-amber-300" />
                    <span>إيقاف مؤقت</span>
                  </>
                )}
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onAddMarker}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#25201D] hover:bg-[#2F2824] border border-[#EFE7DF]/[0.1] text-amber-300 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="إضافة علامة زمنية (M)"
              >
                <BookmarkPlus className="w-4 h-4" />
                <span>علامة زمنية</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onDiscardRecording}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-transparent hover:bg-white/[0.06] border border-[#EFE7DF]/[0.09] text-[#A89F96] hover:text-[#F5EFEA] font-medium text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
                <span>تجاهل</span>
              </motion.button>
            </>
          )}
        </div>

        {/* Live Markers Strip */}
        {markers.length > 0 && (
          <div className="pt-4 border-t border-[#EFE7DF]/[0.07] flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#D6CEC5]">
            <span className="text-[#8C8278] font-medium">العلامات المضافة:</span>
            {markers.map((m) => (
              <span key={m.id} className="inline-flex items-center gap-2">
                <span className="text-amber-400 font-mono-tabular" dir="ltr">
                  {formatTimecode(m.timeMs, false)}
                </span>
                <span className="text-[#F5EFEA]">{m.label}</span>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Microphone & Signal Processing Controls */}
      <section className="rounded-2xl bg-[#191614] border border-[#EFE7DF]/[0.09] p-5 sm:p-6 flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#F5EFEA]">
            إعدادات الميكروفون ومعالجة الإشارة
          </h2>
          {isSessionActive && (
            <span className="text-xs text-[#8C8278]">
              يتم تعديل الكسب والنبرة والمراقبة فورياً أثناء التسجيل
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Input Device Selector */}
          <div className="flex flex-col gap-2">
            <label htmlFor="mic-select" className="text-xs font-medium text-[#A89F96]">
              مصدر الإدخال الصوتي
            </label>
            <select
              id="mic-select"
              value={settings.deviceId}
              disabled={isSessionActive}
              onChange={(e) => onSettingsChange({ deviceId: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.1] text-sm text-[#F5EFEA] focus:outline-none focus:border-[#D97736] disabled:opacity-50"
            >
              <option value="default">الميكروفون الافتراضي للنظام</option>
              {devices.map((dev) => (
                <option key={dev.deviceId} value={dev.deviceId}>
                  {dev.label}
                </option>
              ))}
            </select>
          </div>

          {/* Input Gain Control */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="gain-slider"
                className="font-medium text-[#A89F96] inline-flex items-center gap-1.5"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>تضخيم الإدخال (Gain)</span>
              </label>
              <span dir="ltr" className="font-mono-tabular text-[#F5EFEA]">
                {Math.round(settings.gain * 100)}%
              </span>
            </div>
            <div className="flex items-center h-[42px] px-3 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.08]">
              <input
                id="gain-slider"
                type="range"
                min="0.5"
                max="2.5"
                step="0.05"
                value={settings.gain}
                onChange={(e) =>
                  onSettingsChange({ gain: parseFloat(e.target.value) })
                }
                className="studio-slider w-full"
              />
            </div>
          </div>
        </div>

        {/* Studio Mastering Chain Selector */}
        <div className="flex flex-col gap-2.5 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#A89F96]">
              معالج الاستوديو الاحترافي (لترقية الميكروفونات العادية)
            </span>
            <span className="text-[11px] text-[#8C8278]">
              {STUDIO_PROFILES.find((p) => p.id === settings.studioProfile)?.chainNote}
            </span>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {STUDIO_PROFILES.map((profile) => {
              const active = settings.studioProfile === profile.id;
              return (
                <motion.button
                  key={profile.id}
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => onSettingsChange({ studioProfile: profile.id })}
                  className={`p-3 rounded-xl border text-right transition-colors cursor-pointer flex flex-col gap-0.5 ${
                    active
                      ? 'bg-[#D97736]/18 border-[#D97736] text-[#F5EFEA]'
                      : 'bg-[#110F0E] border-[#EFE7DF]/[0.08] text-[#A89F96] hover:text-[#F5EFEA] hover:border-[#EFE7DF]/[0.16]'
                  }`}
                >
                  <span className="text-xs font-semibold">{profile.label}</span>
                  <span className="text-[11px] text-[#8C8278]">{profile.desc}</span>
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Processing Toggles */}
        <div className="flex flex-col gap-2 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              disabled={isSessionActive}
              onClick={() =>
                onSettingsChange({ noiseSuppression: !settings.noiseSuppression })
              }
              className={`flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                settings.noiseSuppression
                  ? 'bg-[#EFE7DF]/[0.06] border-[#EFE7DF]/[0.18] text-[#F5EFEA]'
                  : 'bg-[#110F0E] border-[#EFE7DF]/[0.07] text-[#8C8278] hover:text-[#F5EFEA]'
              }`}
            >
              <span>عزل الضوضاء</span>
              <span className={settings.noiseSuppression ? 'text-emerald-400' : 'text-[#6B625B]'}>
                {settings.noiseSuppression ? 'مفعّل' : 'متوقف'}
              </span>
            </button>

            <button
              type="button"
              disabled={isSessionActive}
              onClick={() =>
                onSettingsChange({ echoCancellation: !settings.echoCancellation })
              }
              className={`flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                settings.echoCancellation
                  ? 'bg-[#EFE7DF]/[0.06] border-[#EFE7DF]/[0.18] text-[#F5EFEA]'
                  : 'bg-[#110F0E] border-[#EFE7DF]/[0.07] text-[#8C8278] hover:text-[#F5EFEA]'
              }`}
              title="يُنصح بإيقافه لمنع تقطّع الصوت إلا عند استخدام سماعات خارجية"
            >
              <span>إلغاء الصدى</span>
              <span className={settings.echoCancellation ? 'text-emerald-400' : 'text-[#6B625B]'}>
                {settings.echoCancellation ? 'مفعّل' : 'متوقف'}
              </span>
            </button>

            <button
              type="button"
              disabled={isSessionActive}
              onClick={() =>
                onSettingsChange({ autoGainControl: !settings.autoGainControl })
              }
              className={`flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                settings.autoGainControl
                  ? 'bg-[#EFE7DF]/[0.06] border-[#EFE7DF]/[0.18] text-[#F5EFEA]'
                  : 'bg-[#110F0E] border-[#EFE7DF]/[0.07] text-[#8C8278] hover:text-[#F5EFEA]'
              }`}
              title="يتولى معالج الاستوديو موازنة الصوت بنعومة دون التذبذب التلقائي للمتصفح"
            >
              <span>كسب المتصفح التلقائي</span>
              <span className={settings.autoGainControl ? 'text-emerald-400' : 'text-[#6B625B]'}>
                {settings.autoGainControl ? 'مفعّل' : 'متوقف'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                onSettingsChange({ monitorEnabled: !settings.monitorEnabled })
              }
              className={`flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                settings.monitorEnabled
                  ? 'bg-[#D97736]/15 border-[#D97736]/40 text-[#E58A4B]'
                  : 'bg-[#110F0E] border-[#EFE7DF]/[0.07] text-[#8C8278] hover:text-[#F5EFEA]'
              }`}
              title="استخدم سماعات الأذن عند التفعيل لتجنب الصدى"
            >
              <span className="inline-flex items-center gap-1.5">
                <Headphones className="w-3.5 h-3.5" />
                <span>سماع مباشر</span>
              </span>
              <span className={settings.monitorEnabled ? 'text-[#E58A4B]' : 'text-[#6B625B]'}>
                {settings.monitorEnabled ? 'مفعّل' : 'متوقف'}
              </span>
            </button>
          </div>
          <p className="text-[11px] text-[#7A7169]">
            تم ضبط الالتقاط الصوتي بدقة الاستوديو (48kHz) مع إيقاف معالجة المكالمات افتراضياً لمنع التقطّع، ويتولى معالج الاستوديو المدمج موازنة الصوت وتنقيته.
          </p>
        </div>
      </section>
    </div>
  );
};
