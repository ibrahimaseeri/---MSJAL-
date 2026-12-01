import React, { useEffect, useRef } from 'react';
import { AudioMarker, RecorderStatus, VisualizerMode } from '../types/audio';

interface LiveVisualizerCanvasProps {
  analyserNode: React.RefObject<AnalyserNode | null>;
  status: RecorderStatus;
  mode: VisualizerMode;
  markers: AudioMarker[];
  elapsedMs: number;
}

interface WaveSample {
  amp: number;
  hasMarker?: boolean;
}

export const LiveVisualizerCanvas: React.FC<LiveVisualizerCanvasProps> = ({
  analyserNode,
  status,
  mode,
  markers,
  elapsedMs,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const historyRef = useRef<WaveSample[]>([]);
  const peakCapsRef = useRef<number[]>(new Array(48).fill(0));
  const lastMarkerCountRef = useRef<number>(0);
  const lastSampleTimeRef = useRef<number>(0);

  // Clear waveform history when returning to idle
  useEffect(() => {
    if (status === 'idle') {
      historyRef.current = [];
      lastMarkerCountRef.current = 0;
    }
  }, [status]);

  // Flag newly dropped marker onto the scrolling buffer
  useEffect(() => {
    if (markers.length > lastMarkerCountRef.current) {
      if (historyRef.current.length > 0) {
        historyRef.current[historyRef.current.length - 1].hasMarker = true;
      }
      lastMarkerCountRef.current = markers.length;
    }
  }, [markers.length]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let width = container.clientWidth;
    let height = container.clientHeight;

    const updateSize = () => {
      if (!canvas || !container) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = container.clientWidth;
      height = container.clientHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);

    const timeData = new Uint8Array(2048);
    const freqData = new Uint8Array(1024);
    let rafId = 0;

    const draw = (now: number) => {
      const ctx = canvas.getContext('2d');
      if (!ctx || width === 0 || height === 0) {
        rafId = requestAnimationFrame(draw);
        return;
      }

      ctx.clearRect(0, 0, width, height);

      // Subtle studio background grid
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
      ctx.lineWidth = 1;
      const midY = height / 2;

      // Center zero line
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      // Quarter reference lines
      ctx.setLineDash([3, 4]);
      for (const frac of [0.25, 0.75]) {
        ctx.beginPath();
        ctx.moveTo(0, height * frac);
        ctx.lineTo(width, height * frac);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      const analyser = analyserNode.current;
      const isLive = status === 'recording' || status === 'monitoring';

      if (mode === 'waveform') {
        const barWidth = 3;
        const barGap = 2.5;
        const step = barWidth + barGap;
        const maxBars = Math.max(20, Math.floor(width / step));

        if (isLive && analyser && now - lastSampleTimeRef.current >= 28) {
          lastSampleTimeRef.current = now;
          analyser.getByteTimeDomainData(timeData);
          let peak = 0;
          for (let i = 0; i < timeData.length; i++) {
            const dev = Math.abs(timeData[i] - 128) / 128;
            if (dev > peak) peak = dev;
          }
          // Gentle perceptual boost for quiet voices
          const perceptual = Math.min(1, Math.pow(peak, 0.72) * 1.18);
          historyRef.current.push({ amp: Math.max(0.035, perceptual) });
          if (historyRef.current.length > maxBars) {
            historyRef.current.splice(0, historyRef.current.length - maxBars);
          }
        }

        const samples = historyRef.current;
        if (samples.length === 0) {
          // Idle studio baseline bars
          const count = Math.floor(width / step);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
          for (let i = 0; i < count; i++) {
            const x = i * step;
            ctx.fillRect(x, midY - 1.5, barWidth, 3);
          }
        } else {
          const startX = width - samples.length * step;
          for (let i = 0; i < samples.length; i++) {
            const sample = samples[i];
            const x = startX + i * step;
            const barH = Math.max(4, sample.amp * (height * 0.82));
            const y = midY - barH / 2;

            if (status === 'recording') {
              ctx.fillStyle = sample.amp > 0.88 ? '#FCA5A5' : '#E04F3E';
            } else if (status === 'paused') {
              ctx.fillStyle = '#F59E0B';
            } else {
              ctx.fillStyle = '#E58A4B';
            }

            ctx.beginPath();
            ctx.roundRect(x, y, barWidth, barH, 1.5);
            ctx.fill();

            if (sample.hasMarker) {
              ctx.fillStyle = '#FBBF24';
              ctx.fillRect(x + barWidth / 2 - 0.75, 8, 1.5, height - 16);
              ctx.beginPath();
              ctx.arc(x + barWidth / 2, 10, 3.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      } else {
        // 48-band Frequency Spectrum
        const bandCount = 48;
        const gap = 4;
        const totalGap = gap * (bandCount - 1);
        const bw = Math.max(3, (width - 24 - totalGap) / bandCount);
        const offsetX = 12;

        if (isLive && analyser) {
          analyser.getByteFrequencyData(freqData);
        }

        const binCount = analyser ? analyser.frequencyBinCount : 512;
        for (let i = 0; i < bandCount; i++) {
          let val = 0;
          if (isLive && analyser) {
            const startRatio = Math.pow(i / bandCount, 1.65);
            const endRatio = Math.pow((i + 1) / bandCount, 1.65);
            const startBin = Math.floor(startRatio * binCount * 0.55);
            const endBin = Math.max(startBin + 1, Math.floor(endRatio * binCount * 0.55));
            let sum = 0;
            for (let b = startBin; b < endBin; b++) {
              sum += freqData[b];
            }
            val = sum / (endBin - startBin) / 255;
          }

          if (val > peakCapsRef.current[i]) {
            peakCapsRef.current[i] = val;
          } else {
            peakCapsRef.current[i] = Math.max(0, peakCapsRef.current[i] - 0.012);
          }

          const x = offsetX + i * (bw + gap);
          const barH = Math.max(3, val * (height - 28));
          const y = height - 12 - barH;

          ctx.fillStyle =
            status === 'recording'
              ? 'rgba(224, 79, 62, 0.88)'
              : status === 'paused'
              ? 'rgba(245, 158, 11, 0.78)'
              : isLive
              ? 'rgba(229, 138, 75, 0.85)'
              : 'rgba(245, 239, 234, 0.08)';

          ctx.beginPath();
          ctx.roundRect(x, y, bw, barH, 2);
          ctx.fill();

          if (peakCapsRef.current[i] > 0.02) {
            const capY = height - 12 - peakCapsRef.current[i] * (height - 28) - 3;
            ctx.fillStyle = status === 'recording' ? '#FCA5A5' : '#D97736';
            ctx.fillRect(x, capY, bw, 2);
          }
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [analyserNode, mode, status, elapsedMs]);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-56 sm:h-64 rounded-xl bg-[#0C0A09] border border-[#EFE7DF]/[0.08] overflow-hidden"
    >
      <canvas ref={canvasRef} className="block w-full h-full" />
      <div
        dir="ltr"
        className="pointer-events-none absolute top-2.5 left-3 flex items-center gap-2 text-[11px] font-mono-tabular text-[#8C8278]"
      >
        <span>0 dB</span>
      </div>
      <div
        dir="ltr"
        className="pointer-events-none absolute bottom-2.5 left-3 flex items-center gap-2 text-[11px] font-mono-tabular text-[#8C8278]"
      >
        <span>-∞</span>
      </div>
    </div>
  );
};
