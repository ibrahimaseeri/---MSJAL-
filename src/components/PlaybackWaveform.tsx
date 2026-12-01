import React, { useEffect, useRef, useState } from 'react';
import { AudioMarker } from '../types/audio';
import { formatTimecode } from '../utils/audioExport';

interface PlaybackWaveformProps {
  peaks: number[];
  durationMs: number;
  currentTimeMs: number;
  markers: AudioMarker[];
  trimEnabled: boolean;
  trimStartMs: number;
  trimEndMs: number;
  onSeek: (timeMs: number) => void;
  onTrimChange: (startMs: number, endMs: number) => void;
}

type DragTarget = 'seek' | 'trimStart' | 'trimEnd' | null;

export const PlaybackWaveform: React.FC<PlaybackWaveformProps> = ({
  peaks,
  durationMs,
  currentTimeMs,
  markers,
  trimEnabled,
  trimStartMs,
  trimEndMs,
  onSeek,
  onTrimChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [hoverMs, setHoverMs] = useState<number | null>(null);
  const [hoverX, setHoverX] = useState<number>(0);

  const safeDuration = Math.max(1, durationMs);
  const progressRatio = Math.max(0, Math.min(1, currentTimeMs / safeDuration));
  const trimStartRatio = Math.max(0, Math.min(1, trimStartMs / safeDuration));
  const trimEndRatio = Math.max(0, Math.min(1, trimEndMs / safeDuration));

  // Render waveform bars, playhead, trim mask, and markers
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) return;

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const midY = height / 2;

      // Center line
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      const count = peaks.length || 1;
      const slotW = width / count;
      const barW = Math.max(1.5, slotW * 0.62);
      const playheadX = progressRatio * width;

      for (let i = 0; i < count; i++) {
        const x = i * slotW + (slotW - barW) / 2;
        const barRatio = (i + 0.5) / count;
        const amp = Math.max(0.04, Math.min(1, peaks[i] ?? 0.1));
        const barH = Math.max(4, amp * (height * 0.78));
        const y = midY - barH / 2;

        const isPlayed = x <= playheadX;
        const inTrim =
          !trimEnabled || (barRatio >= trimStartRatio && barRatio <= trimEndRatio);

        if (!inTrim) {
          ctx.fillStyle = 'rgba(245, 239, 234, 0.08)';
        } else if (isPlayed) {
          ctx.fillStyle = '#D97736';
        } else {
          ctx.fillStyle = 'rgba(245, 239, 234, 0.34)';
        }

        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, 1.5);
        ctx.fill();
      }

      // Trim dimmed overlays and handles
      if (trimEnabled) {
        const startX = trimStartRatio * width;
        const endX = trimEndRatio * width;

        ctx.fillStyle = 'rgba(12, 10, 9, 0.55)';
        ctx.fillRect(0, 0, startX, height);
        ctx.fillRect(endX, 0, width - endX, height);

        // Trim region top & bottom border lines
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(startX, 1);
        ctx.lineTo(endX, 1);
        ctx.moveTo(startX, height - 1);
        ctx.lineTo(endX, height - 1);
        ctx.stroke();

        // Start & End handle bars
        for (const hx of [startX, endX]) {
          ctx.fillStyle = '#F59E0B';
          ctx.fillRect(hx - 1.5, 0, 3, height);
          ctx.beginPath();
          ctx.roundRect(hx - 6, midY - 14, 12, 28, 4);
          ctx.fill();
          ctx.fillStyle = '#110F0E';
          ctx.fillRect(hx - 1, midY - 6, 2, 12);
        }
      }

      // Markers
      for (const m of markers) {
        const mx = Math.max(0, Math.min(width, (m.timeMs / safeDuration) * width));
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(mx, 0);
        ctx.lineTo(mx, height);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#FBBF24';
        ctx.beginPath();
        ctx.arc(mx, 9, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Playhead line
      ctx.fillStyle = '#F5EFEA';
      ctx.fillRect(playheadX - 1, 0, 2, height);
      ctx.beginPath();
      ctx.arc(playheadX, 6, 4.5, 0, Math.PI * 2);
      ctx.fill();
    };

    render();
    const ro = new ResizeObserver(render);
    ro.observe(container);
    return () => ro.disconnect();
  }, [
    peaks,
    progressRatio,
    markers,
    safeDuration,
    trimEnabled,
    trimStartRatio,
    trimEndRatio,
  ]);

  const getPointerInfo = (clientX: number) => {
    const container = containerRef.current;
    if (!container) return { ratio: 0, x: 0, width: 1 };
    const rect = container.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    return { ratio: x / Math.max(1, rect.width), x, width: rect.width };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const { x, width, ratio } = getPointerInfo(e.clientX);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (trimEnabled) {
      const startX = trimStartRatio * width;
      const endX = trimEndRatio * width;
      if (Math.abs(x - startX) <= 14) {
        setDragTarget('trimStart');
        return;
      }
      if (Math.abs(x - endX) <= 14) {
        setDragTarget('trimEnd');
        return;
      }
    }

    setDragTarget('seek');
    onSeek(Math.round(ratio * safeDuration));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { ratio, x } = getPointerInfo(e.clientX);
    const ms = Math.round(ratio * safeDuration);
    setHoverMs(ms);
    setHoverX(x);

    if (!dragTarget) return;

    const minGapMs = Math.min(500, safeDuration * 0.05);
    if (dragTarget === 'seek') {
      onSeek(ms);
    } else if (dragTarget === 'trimStart') {
      const clampedStart = Math.max(0, Math.min(trimEndMs - minGapMs, ms));
      onTrimChange(clampedStart, trimEndMs);
    } else if (dragTarget === 'trimEnd') {
      const clampedEnd = Math.min(safeDuration, Math.max(trimStartMs + minGapMs, ms));
      onTrimChange(trimStartMs, clampedEnd);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragTarget) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      setDragTarget(null);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={containerRef}
        dir="ltr"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setHoverMs(null);
        }}
        className="relative w-full h-44 sm:h-52 rounded-xl bg-[#0C0A09] border border-[#EFE7DF]/[0.08] cursor-pointer select-none touch-none overflow-hidden"
        role="slider"
        aria-label="خط التمرير الصوتي"
        aria-valuemin={0}
        aria-valuemax={durationMs}
        aria-valuenow={currentTimeMs}
      >
        <canvas ref={canvasRef} className="block w-full h-full" />

        {hoverMs !== null && (
          <div
            style={{ left: `${Math.max(28, Math.min(hoverX, (containerRef.current?.clientWidth || 300) - 28))}px` }}
            className="pointer-events-none absolute bottom-2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#221E1B]/95 border border-[#EFE7DF]/15 text-[11px] font-mono-tabular text-[#F5EFEA]"
          >
            {formatTimecode(hoverMs, true)}
          </div>
        )}
      </div>

      <div
        dir="ltr"
        className="flex items-center justify-between text-xs font-mono-tabular text-[#A89F96]"
      >
        <span>{formatTimecode(currentTimeMs, true)}</span>
        <span>{formatTimecode(durationMs, true)}</span>
      </div>
    </div>
  );
};
