import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Mic, Search, Star } from 'lucide-react';
import { RecordingItem } from '../types/audio';
import {
  formatArabicDate,
  formatDurationShort,
  formatFileSize,
} from '../utils/audioExport';

interface RecordingsSidebarProps {
  recordings: RecordingItem[];
  selectedId: string | null;
  isLoading: boolean;
  onSelect: (id: string) => void;
  onStartNewRecording: () => void;
  onToggleFavorite: (item: RecordingItem, e: React.MouseEvent) => void;
}

export const RecordingsSidebar: React.FC<RecordingsSidebarProps> = ({
  recordings,
  selectedId,
  isLoading,
  onSelect,
  onStartNewRecording,
  onToggleFavorite,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'favorites'>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recordings.filter((item) => {
      if (filter === 'favorites' && !item.favorite) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q)
      );
    });
  }, [recordings, search, filter]);

  const totals = useMemo(() => {
    const totalBytes = recordings.reduce((acc, r) => acc + r.sizeBytes, 0);
    const totalMs = recordings.reduce((acc, r) => acc + r.durationMs, 0);
    return { totalBytes, totalMs };
  }, [recordings]);

  return (
    <aside className="flex flex-col h-full rounded-2xl bg-[#191614] border border-[#EFE7DF]/[0.09] overflow-hidden">
      {/* Header */}
      <div className="p-4 border-b border-[#EFE7DF]/[0.07] flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#F5EFEA]">مكتبة التسجيلات</h2>
          <span className="text-xs font-mono-tabular text-[#A89F96]">
            {recordings.length} مقطع
          </span>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#8C8278] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالعنوان أو الملاحظات..."
            className="w-full pr-9 pl-3 py-2 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.09] text-xs text-[#F5EFEA] placeholder:text-[#6B625B] focus:outline-none focus:border-[#D97736]"
          />
        </div>

        {/* Filter Segmented Control */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.07]">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              filter === 'all'
                ? 'bg-[#25201D] text-[#F5EFEA]'
                : 'text-[#8C8278] hover:text-[#F5EFEA]'
            }`}
          >
            الكل
          </button>
          <button
            type="button"
            onClick={() => setFilter('favorites')}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              filter === 'favorites'
                ? 'bg-[#25201D] text-[#F5EFEA]'
                : 'text-[#8C8278] hover:text-[#F5EFEA]'
            }`}
          >
            المفضلة
          </button>
        </div>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#EFE7DF]/[0.06]">
        {isLoading ? (
          <div className="p-4 flex flex-col gap-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-16 rounded-lg bg-[#EFE7DF]/[0.04] animate-pulse"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-6 text-center flex flex-col items-center justify-center gap-3 min-h-[240px]">
            <p className="text-sm font-medium text-[#F5EFEA]">
              {recordings.length === 0
                ? 'لا توجد تسجيلات محفوظة بعد'
                : 'لا توجد نتائج مطابقة للبحث'}
            </p>
            <p className="text-xs text-[#8C8278] max-w-[220px] leading-relaxed">
              {recordings.length === 0
                ? 'ابدأ أول تسجيل صوتي أو استورد ملفاً صوتياً لمعاينته وقصه وتعديله.'
                : 'جرّب تغيير كلمة البحث أو التصفية.'}
            </p>
            {recordings.length === 0 && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onStartNewRecording}
                className="mt-1 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D97736] hover:bg-[#E58A4B] text-xs font-semibold text-[#110F0E] transition-colors cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>ابدأ التسجيل الأول</span>
              </motion.button>
            )}
          </div>
        ) : (
          filtered.map((item) => {
            const isSelected = item.id === selectedId;
            const miniBarsCount = 28;
            const miniPeaks: number[] = [];
            for (let i = 0; i < miniBarsCount; i++) {
              const idx = Math.floor((i / miniBarsCount) * item.peaks.length);
              miniPeaks.push(item.peaks[idx] ?? 0.15);
            }

            return (
              <div
                key={item.id}
                onClick={() => onSelect(item.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(item.id);
                  }
                }}
                className={`w-full text-right px-4 py-3.5 transition-colors cursor-pointer flex flex-col gap-2 focus:outline-none focus-visible:bg-[#EFE7DF]/[0.07] ${
                  isSelected
                    ? 'bg-[#D97736]/[0.1]'
                    : 'hover:bg-[#EFE7DF]/[0.03]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-sm font-medium truncate ${
                      isSelected ? 'text-[#F5EFEA]' : 'text-[#D6CEC5]'
                    }`}
                  >
                    {item.title}
                  </span>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.85 }}
                    onClick={(e) => onToggleFavorite(item, e)}
                    className={`p-1 rounded transition-colors cursor-pointer shrink-0 ${
                      item.favorite
                        ? 'text-amber-400'
                        : 'text-[#6B625B] hover:text-[#D6CEC5]'
                    }`}
                    aria-label={item.favorite ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${item.favorite ? 'fill-current' : ''}`}
                    />
                  </motion.button>
                </div>

                {/* Mini waveform bars */}
                <div className="flex items-center gap-[2px] h-4" dir="ltr" aria-hidden="true">
                  {miniPeaks.map((p, idx) => (
                    <div
                      key={idx}
                      style={{ height: `${Math.max(18, Math.round(p * 100))}%` }}
                      className={`flex-1 rounded-[1px] ${
                        isSelected ? 'bg-[#E58A4B]' : 'bg-[#8C8278]/45'
                      }`}
                    />
                  ))}
                </div>

                {/* Unboxed metadata with typographic separators */}
                <div className="flex items-center gap-1.5 text-[11px] text-[#8C8278] tabular-nums">
                  <span dir="ltr" className="font-mono-tabular text-[#D6CEC5]">
                    {formatDurationShort(item.durationMs)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{formatArabicDate(item.createdAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0">{formatFileSize(item.sizeBytes)}</span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Storage Summary */}
      <div className="px-4 py-3 border-t border-[#EFE7DF]/[0.07] bg-[#14110F] flex items-center justify-between text-[11px] text-[#8C8278] tabular-nums">
        <span>المدة الإجمالية: {formatDurationShort(totals.totalMs)}</span>
        <span>الحجم: {formatFileSize(totals.totalBytes)}</span>
      </div>
    </aside>
  );
};
