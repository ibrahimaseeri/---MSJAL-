import React from 'react';
import { Check, SlidersHorizontal, X } from 'lucide-react';
import {
  AudioBitrate,
  AutoNamingMode,
  CountdownSeconds,
  ExportFormatPreference,
  RecorderSettings,
  StudioProfile,
  VoiceMode,
} from '../types/audio';

interface OptionsModalProps {
  isOpen: boolean;
  settings: RecorderSettings;
  isSignedIn: boolean;
  userEmail: string | null;
  onClose: () => void;
  onSettingsChange: (patch: Partial<RecorderSettings>) => void;
}

const BITRATE_OPTIONS: { value: AudioBitrate; label: string; hint: string }[] = [
  { value: 96000, label: '96 kbps', hint: 'حجم أصغر للمحادثات' },
  { value: 192000, label: '192 kbps', hint: 'توازن قياسي للاستوديو' },
  { value: 320000, label: '320 kbps', hint: 'أعلى نقاء وتفاصيل' },
];

const COUNTDOWN_OPTIONS: CountdownSeconds[] = [0, 3, 5];

const VOICE_OPTIONS: { value: VoiceMode; label: string }[] = [
  { value: 'natural', label: 'طبيعي' },
  { value: 'woman', label: 'امرأة' },
  { value: 'child', label: 'طفل' },
];

const STUDIO_PROFILE_OPTIONS: { value: StudioProfile; label: string }[] = [
  { value: 'broadcast', label: 'إذاعي احترافي' },
  { value: 'crisp', label: 'إلقاء نقي' },
  { value: 'warm_podcast', label: 'صوت دافئ' },
  { value: 'raw', label: 'خام' },
];

export const OptionsModal: React.FC<OptionsModalProps> = ({
  isOpen,
  settings,
  isSignedIn,
  userEmail,
  onClose,
  onSettingsChange,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="options-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-[#191614] border border-[#EFE7DF]/[0.12] p-6 flex flex-col gap-5 shadow-2xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#EFE7DF]/[0.08]">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 text-[#E58A4B]" />
            <h2 id="options-modal-title" className="text-base font-semibold text-[#F5EFEA]">
              خيارات الاستوديو
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#A89F96] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
            aria-label="إغلاق الخيارات"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Voice Character Default */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-[#D6CEC5]">
            نبرة الصوت الافتراضية
          </span>
          <div className="grid grid-cols-3 gap-2">
            {VOICE_OPTIONS.map((opt) => {
              const active = settings.voiceMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onSettingsChange({ voiceMode: opt.value })}
                  className={`py-2 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D97736]/20 border-[#D97736] text-[#F5EFEA]'
                      : 'bg-[#110F0E] border-[#EFE7DF]/[0.08] text-[#A89F96] hover:text-[#F5EFEA]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Studio Profile Default */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-[#D6CEC5]">
            ملف تحسين الميكروفون الافتراضي
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {STUDIO_PROFILE_OPTIONS.map((opt) => {
              const active = settings.studioProfile === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onSettingsChange({ studioProfile: opt.value })}
                  className={`py-2 px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D97736]/20 border-[#D97736] text-[#F5EFEA]'
                      : 'bg-[#110F0E] border-[#EFE7DF]/[0.08] text-[#A89F96] hover:text-[#F5EFEA]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bitrate Quality */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-[#D6CEC5]">
            جودة التسجيل الصوتي (معدل البت)
          </span>
          <div className="grid grid-cols-3 gap-2">
            {BITRATE_OPTIONS.map((opt) => {
              const active = settings.bitrate === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onSettingsChange({ bitrate: opt.value })}
                  className={`p-2.5 rounded-xl border text-right transition-colors cursor-pointer flex flex-col gap-1 ${
                    active
                      ? 'bg-[#D97736]/20 border-[#D97736] text-[#F5EFEA]'
                      : 'bg-[#110F0E] border-[#EFE7DF]/[0.08] text-[#A89F96] hover:text-[#F5EFEA]'
                  }`}
                >
                  <span dir="ltr" className="text-xs font-mono-tabular font-semibold">
                    {opt.label}
                  </span>
                  <span className="text-[11px] text-[#8C8278]">{opt.hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Countdown Before Record */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-[#D6CEC5]">
            العد التنازلي قبل بدء التسجيل
          </span>
          <div className="grid grid-cols-3 gap-2">
            {COUNTDOWN_OPTIONS.map((sec) => {
              const active = settings.countdownSeconds === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onSettingsChange({ countdownSeconds: sec })}
                  className={`py-2 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D97736]/20 border-[#D97736] text-[#F5EFEA]'
                      : 'bg-[#110F0E] border-[#EFE7DF]/[0.08] text-[#A89F96] hover:text-[#F5EFEA]'
                  }`}
                >
                  {sec === 0 ? 'بدء فوري' : `${sec} ثوانٍ`}
                </button>
              );
            })}
          </div>
        </div>

        {/* Default Export Format & Auto-Naming */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-[#D6CEC5]">
              صيغة التصدير المفضلة
            </span>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.07]">
              {(['wav', 'original'] as ExportFormatPreference[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => onSettingsChange({ defaultExportFormat: fmt })}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    settings.defaultExportFormat === fmt
                      ? 'bg-[#25201D] text-[#F5EFEA]'
                      : 'text-[#8C8278] hover:text-[#F5EFEA]'
                  }`}
                >
                  {fmt === 'wav' ? 'WAV نقي' : 'الأصل'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-[#D6CEC5]">
              تسمية التسجيل التلقائية
            </span>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.07]">
              {(['counter', 'timestamp'] as AutoNamingMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onSettingsChange({ autoNamingMode: mode })}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    settings.autoNamingMode === mode
                      ? 'bg-[#25201D] text-[#F5EFEA]'
                      : 'text-[#8C8278] hover:text-[#F5EFEA]'
                  }`}
                >
                  {mode === 'counter' ? 'ترقيم تسلسلي' : 'تاريخ ووقت'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Clipping Alert Toggle */}
        <button
          type="button"
          onClick={() =>
            onSettingsChange({ clipWarningEnabled: !settings.clipWarningEnabled })
          }
          className="flex items-center justify-between px-4 py-3 rounded-xl bg-[#110F0E] border border-[#EFE7DF]/[0.08] text-xs font-medium text-[#F5EFEA] hover:border-[#EFE7DF]/[0.18] transition-colors cursor-pointer"
        >
          <span>إظهار تنبيه تشبّع الإشارة الصوتية (Clipping)</span>
          <span
            className={
              settings.clipWarningEnabled ? 'text-emerald-400' : 'text-[#6B625B]'
            }
          >
            {settings.clipWarningEnabled ? 'مفعّل' : 'متوقف'}
          </span>
        </button>

        {/* Sync Status Footer */}
        <div className="pt-3 border-t border-[#EFE7DF]/[0.07] flex items-center justify-between gap-3 text-xs text-[#A89F96]">
          <span className="inline-flex items-center gap-1.5 truncate">
            {isSignedIn && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
            <span className="truncate">
              {isSignedIn
                ? `متزامنة مع حساب Google (${userEmail || ''})`
                : 'محفوظة محلياً — سجّل الدخول عبر Google لمزامنة خياراتك'}
            </span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#D97736] hover:bg-[#E58A4B] text-[#110F0E] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            تم
          </button>
        </div>
      </div>
    </div>
  );
};
