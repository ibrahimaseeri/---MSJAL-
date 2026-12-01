import React, { useEffect, useRef, useState } from 'react';
import { RecorderStatus } from '../types/audio';
import { LiveStudioChain } from '../utils/studioMastering';

interface LevelMeterProps {
  analyserNode: React.RefObject<AnalyserNode | null>;
  studioChain?: React.RefObject<LiveStudioChain | null>;
  status: RecorderStatus;
  showClipWarning?: boolean;
}

const SEGMENTS = 28;

export const LevelMeter: React.FC<LevelMeterProps> = ({
  analyserNode,
  studioChain,
  status,
  showClipWarning = true,
}) => {
  const [dbDisplay, setDbDisplay] = useState<string>('-∞');
  const [reductionDisplay, setReductionDisplay] = useState<number>(0);
  const [isClipping, setIsClipping] = useState(false);
  const barsRef = useRef<(HTMLDivElement | null)[]>([]);
  const peakHoldRef = useRef<number>(0);
  const peakDecayTimerRef = useRef<number>(0);
  const lastTextUpdateRef = useRef<number>(0);

  const isActive = status === 'monitoring' || status === 'recording' || status === 'paused';

  useEffect(() => {
    let rafId = 0;
    let dataArray = new Float32Array(2048);

    const tick = (now: number) => {
      const analyser = analyserNode.current;
      let peakLinear = 0;

      if (analyser && isActive && status !== 'paused') {
        if (dataArray.length !== analyser.fftSize) {
          dataArray = new Float32Array(analyser.fftSize);
        }
        analyser.getFloatTimeDomainData(dataArray);
        for (let i = 0; i < dataArray.length; i++) {
          const abs = Math.abs(dataArray[i]);
          if (abs > peakLinear) peakLinear = abs;
        }
      }

      const db = peakLinear > 0.0001 ? 20 * Math.log10(peakLinear) : -60;
      const clampedDb = Math.max(-60, Math.min(0, db));
      const normalized = (clampedDb + 60) / 60; // 0..1

      if (normalized >= peakHoldRef.current) {
        peakHoldRef.current = normalized;
        peakDecayTimerRef.current = now;
      } else if (now - peakDecayTimerRef.current > 650) {
        peakHoldRef.current = Math.max(0, peakHoldRef.current - 0.02);
      }

      const activeSegments = Math.round(normalized * SEGMENTS);
      const peakSegment = Math.min(
        SEGMENTS - 1,
        Math.max(0, Math.round(peakHoldRef.current * SEGMENTS) - 1)
      );

      for (let i = 0; i < SEGMENTS; i++) {
        const el = barsRef.current[i];
        if (!el) continue;
        const lit = isActive && status !== 'paused' && i < activeSegments;
        const isPeakHold =
          isActive && status !== 'paused' && peakHoldRef.current > 0.04 && i === peakSegment;

        let colorClass = 'bg-white/[0.07]';
        if (lit || isPeakHold) {
          if (i >= SEGMENTS - 3) {
            colorClass = 'bg-red-500';
          } else if (i >= SEGMENTS - 8) {
            colorClass = 'bg-amber-400';
          } else {
            colorClass = 'bg-emerald-400';
          }
        }
        el.className = `h-3.5 flex-1 rounded-[2px] transition-colors duration-75 ${colorClass}`;
      }

      if (now - lastTextUpdateRef.current > 85) {
        lastTextUpdateRef.current = now;
        const reduction =
          isActive && status !== 'paused'
            ? studioChain?.current?.getReductionDb() ?? 0
            : 0;
        setReductionDisplay(reduction < -0.3 ? reduction : 0);

        if (!isActive || status === 'paused' || peakLinear <= 0.0005) {
          setDbDisplay('-∞');
          setIsClipping(false);
        } else {
          setDbDisplay(`${clampedDb.toFixed(1)}`);
          setIsClipping(clampedDb > -0.8);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [analyserNode, studioChain, isActive, status]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs text-[#A89F96]">
        <span>مستوى الإشارة (dBFS)</span>
        <div className="flex items-center gap-3">
          {showClipWarning && isClipping && (
            <span className="text-red-400 font-medium">تشبّع الإشارة</span>
          )}
          {reductionDisplay < -0.3 && (
            <span dir="ltr" className="text-[11px] font-mono-tabular text-[#E58A4B]">
              GR {reductionDisplay.toFixed(1)} dB
            </span>
          )}
          <span
            dir="ltr"
            className="font-mono-tabular text-[#F5EFEA] font-medium min-w-[64px] text-left"
          >
            {dbDisplay} dB
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1" dir="ltr" aria-label="مقياس مستوى الصوت">
        {Array.from({ length: SEGMENTS }).map((_, idx) => (
          <div
            key={idx}
            ref={(el) => {
              barsRef.current[idx] = el;
            }}
            className="h-3.5 flex-1 rounded-[2px] bg-[#EFE7DF]/[0.07]"
          />
        ))}
      </div>

      <div
        dir="ltr"
        className="flex items-center justify-between text-[11px] font-mono-tabular text-[#7A7169]"
      >
        <span>-60</span>
        <span>-42</span>
        <span>-24</span>
        <span>-12</span>
        <span>-6</span>
        <span className="text-red-400/80">0 dB</span>
      </div>
    </div>
  );
};
