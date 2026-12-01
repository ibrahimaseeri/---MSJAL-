import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioMarker,
  InputDeviceInfo,
  RecorderSettings,
  RecorderStatus,
} from '../types/audio';
import { createLiveStudioChain, LiveStudioChain } from '../utils/studioMastering';
import { createLiveVoiceChain, LiveVoiceChain } from '../utils/voiceEffects';

function pickBestMimeType(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  if (typeof MediaRecorder === 'undefined') return '';
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

export interface RecordedResult {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  markers: AudioMarker[];
  sampleRate: number;
}

export function useAudioRecorder(settings: RecorderSettings) {
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [markers, setMarkers] = useState<AudioMarker[]>([]);
  const [devices, setDevices] = useState<InputDeviceInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sampleRate, setSampleRate] = useState<number>(48000);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const voiceChainRef = useRef<LiveVoiceChain | null>(null);
  const studioChainRef = useRef<LiveStudioChain | null>(null);
  const monitorGainRef = useRef<GainNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const destNodeRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Timing refs
  const startTimestampRef = useRef<number>(0);
  const accumulatedMsRef = useRef<number>(0);
  const timerIntervalRef = useRef<number | null>(null);
  const markersRef = useRef<AudioMarker[]>([]);
  const statusRef = useRef<RecorderStatus>('idle');

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const inputs = all
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `ميكروفون ${idx + 1}`,
        }));
      setDevices(inputs);
    } catch {
      // Ignore enumeration errors prior to permission
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    const handler = () => refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', handler);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', handler);
    };
  }, [refreshDevices]);

  // Live update gain and monitor without restarting stream
  useEffect(() => {
    if (gainNodeRef.current && audioCtxRef.current) {
      gainNodeRef.current.gain.setTargetAtTime(
        settings.gain,
        audioCtxRef.current.currentTime,
        0.02
      );
    }
  }, [settings.gain]);

  useEffect(() => {
    if (monitorGainRef.current && audioCtxRef.current) {
      monitorGainRef.current.gain.setTargetAtTime(
        settings.monitorEnabled ? 0.85 : 0,
        audioCtxRef.current.currentTime,
        0.02
      );
    }
  }, [settings.monitorEnabled]);

  useEffect(() => {
    if (voiceChainRef.current) {
      voiceChainRef.current.setMode(settings.voiceMode);
    }
  }, [settings.voiceMode]);

  useEffect(() => {
    if (studioChainRef.current) {
      studioChainRef.current.setProfile(settings.studioProfile);
    }
  }, [settings.studioProfile]);

  const stopTimer = useCallback(() => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
  }, []);

  const teardownAudioGraph = useCallback(() => {
    stopTimer();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    mediaRecorderRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    if (voiceChainRef.current) {
      voiceChainRef.current.dispose();
      voiceChainRef.current = null;
    }

    if (studioChainRef.current) {
      studioChainRef.current.dispose();
      studioChainRef.current = null;
    }

    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }

    analyserRef.current = null;
    gainNodeRef.current = null;
    monitorGainRef.current = null;
    destNodeRef.current = null;
  }, [stopTimer]);

  useEffect(() => {
    return () => {
      teardownAudioGraph();
    };
  }, [teardownAudioGraph]);

  const ensureAudioGraph = useCallback(async (): Promise<{
    destStream: MediaStream;
    ctxSampleRate: number;
  }> => {
    if (
      audioCtxRef.current &&
      streamRef.current &&
      destNodeRef.current &&
      analyserRef.current
    ) {
      if (audioCtxRef.current.state === 'suspended') {
        await audioCtxRef.current.resume();
      }
      return {
        destStream: destNodeRef.current.stream,
        ctxSampleRate: audioCtxRef.current.sampleRate,
      };
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('المتصفح الحالي لا يدعم الوصول إلى الميكروفون.');
    }

    const audioConstraints: MediaTrackConstraints = {
      sampleRate: { ideal: 48000 },
      sampleSize: { ideal: 24 },
      channelCount: { ideal: 1 },
      noiseSuppression: settings.noiseSuppression,
      echoCancellation: settings.echoCancellation,
      autoGainControl: settings.autoGainControl,
    };

    if (settings.deviceId && settings.deviceId !== 'default') {
      audioConstraints.deviceId = { exact: settings.deviceId };
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
    });
    streamRef.current = stream;

    await refreshDevices();

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    let ctx: AudioContext;
    try {
      ctx = new AudioCtx({ latencyHint: 'playback', sampleRate: 48000 });
    } catch {
      ctx = new AudioCtx();
    }
    audioCtxRef.current = ctx;
    setSampleRate(ctx.sampleRate);

    const source = ctx.createMediaStreamSource(stream);
    const gainNode = ctx.createGain();
    gainNode.gain.value = settings.gain;
    gainNodeRef.current = gainNode;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.78;
    analyserRef.current = analyser;

    const destNode = ctx.createMediaStreamDestination();
    destNodeRef.current = destNode;

    const monitorGain = ctx.createGain();
    monitorGain.gain.value = settings.monitorEnabled ? 0.85 : 0;
    monitorGainRef.current = monitorGain;

    const voiceChain = await createLiveVoiceChain(ctx, settings.voiceMode);
    voiceChainRef.current = voiceChain;

    const studioChain = createLiveStudioChain(ctx, settings.studioProfile);
    studioChainRef.current = studioChain;

    source.connect(gainNode);
    gainNode.connect(voiceChain.input);
    voiceChain.output.connect(studioChain.input);
    studioChain.output.connect(analyser);
    analyser.connect(destNode);
    analyser.connect(monitorGain);
    monitorGain.connect(ctx.destination);

    return { destStream: destNode.stream, ctxSampleRate: ctx.sampleRate };
  }, [
    refreshDevices,
    settings.autoGainControl,
    settings.deviceId,
    settings.echoCancellation,
    settings.gain,
    settings.monitorEnabled,
    settings.noiseSuppression,
    settings.studioProfile,
    settings.voiceMode,
  ]);

  const mapMicError = (err: unknown): string => {
    const e = err as { name?: string; message?: string };
    if (e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError') {
      return 'تم رفض إذن الوصول إلى الميكروفون. يرجى السماح بالوصول من إعدادات المتصفح ثم المحاولة مرة أخرى.';
    }
    if (e?.name === 'NotFoundError' || e?.name === 'DevicesNotFoundError') {
      return 'لم يتم العثور على ميكروفون متصل بهذا الجهاز.';
    }
    if (e?.name === 'NotReadableError' || e?.name === 'TrackStartError') {
      return 'الميكروفون قيد الاستخدام من قِبل تطبيق آخر.';
    }
    return e?.message || 'تعذر تشغيل الميكروفون.';
  };

  const toggleMonitorPreview = useCallback(async () => {
    setError(null);
    if (statusRef.current === 'monitoring') {
      teardownAudioGraph();
      setStatus('idle');
      return;
    }
    if (statusRef.current !== 'idle') return;

    setStatus('requesting');
    try {
      await ensureAudioGraph();
      setStatus('monitoring');
    } catch (err) {
      teardownAudioGraph();
      setStatus('idle');
      setError(mapMicError(err));
    }
  }, [ensureAudioGraph, teardownAudioGraph]);

  // Rebuild graph if input device or hardware constraints change during monitoring
  const restartMonitoringIfNeeded = useCallback(async () => {
    if (statusRef.current === 'monitoring') {
      teardownAudioGraph();
      setStatus('requesting');
      try {
        await ensureAudioGraph();
        setStatus('monitoring');
      } catch (err) {
        teardownAudioGraph();
        setStatus('idle');
        setError(mapMicError(err));
      }
    }
  }, [ensureAudioGraph, teardownAudioGraph]);

  useEffect(() => {
    if (statusRef.current === 'monitoring') {
      restartMonitoringIfNeeded();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    settings.deviceId,
    settings.noiseSuppression,
    settings.echoCancellation,
    settings.autoGainControl,
  ]);

  const startRecording = useCallback(async () => {
    setError(null);
    if (statusRef.current === 'recording' || statusRef.current === 'paused') return;

    const wasMonitoring = statusRef.current === 'monitoring';
    if (!wasMonitoring) {
      setStatus('requesting');
    }

    try {
      const { destStream } = await ensureAudioGraph();
      const mimeType = pickBestMimeType();
      const recorder = mimeType
        ? new MediaRecorder(destStream, {
            mimeType,
            audioBitsPerSecond: settings.bitrate || 320000,
          })
        : new MediaRecorder(destStream);

      chunksRef.current = [];
      markersRef.current = [];
      setMarkers([]);
      accumulatedMsRef.current = 0;
      setElapsedMs(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(1000);

      startTimestampRef.current = performance.now();
      stopTimer();
      timerIntervalRef.current = window.setInterval(() => {
        if (statusRef.current === 'recording') {
          const total =
            accumulatedMsRef.current + (performance.now() - startTimestampRef.current);
          setElapsedMs(total);
        }
      }, 50);

      setStatus('recording');
    } catch (err) {
      teardownAudioGraph();
      setStatus('idle');
      setError(mapMicError(err));
    }
  }, [ensureAudioGraph, settings.bitrate, stopTimer, teardownAudioGraph]);

  const pauseRecording = useCallback(() => {
    if (statusRef.current !== 'recording' || !mediaRecorderRef.current) return;
    if (mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.pause();
      accumulatedMsRef.current += performance.now() - startTimestampRef.current;
      setElapsedMs(accumulatedMsRef.current);
      setStatus('paused');
    }
  }, []);

  const resumeRecording = useCallback(() => {
    if (statusRef.current !== 'paused' || !mediaRecorderRef.current) return;
    if (mediaRecorderRef.current.state === 'paused') {
      mediaRecorderRef.current.resume();
      startTimestampRef.current = performance.now();
      setStatus('recording');
    }
  }, []);

  const addMarker = useCallback((customLabel?: string) => {
    if (statusRef.current !== 'recording' && statusRef.current !== 'paused') return;
    const currentMs =
      statusRef.current === 'recording'
        ? accumulatedMsRef.current + (performance.now() - startTimestampRef.current)
        : accumulatedMsRef.current;

    const nextIdx = markersRef.current.length + 1;
    const marker: AudioMarker = {
      id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timeMs: Math.round(currentMs),
      label: customLabel?.trim() || `علامة ${nextIdx}`,
    };
    const next = [...markersRef.current, marker];
    markersRef.current = next;
    setMarkers(next);
  }, []);

  const stopAndSave = useCallback((): Promise<RecordedResult | null> => {
    return new Promise((resolve) => {
      const recorder = mediaRecorderRef.current;
      if (!recorder || (statusRef.current !== 'recording' && statusRef.current !== 'paused')) {
        resolve(null);
        return;
      }

      const finalDurationMs =
        statusRef.current === 'recording'
          ? accumulatedMsRef.current + (performance.now() - startTimestampRef.current)
          : accumulatedMsRef.current;

      const capturedSampleRate = audioCtxRef.current?.sampleRate || 48000;
      const capturedMarkers = [...markersRef.current];
      const mimeType = recorder.mimeType || 'audio/webm';

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        teardownAudioGraph();
        setStatus('idle');
        setElapsedMs(0);
        setMarkers([]);
        markersRef.current = [];
        resolve({
          blob,
          mimeType,
          durationMs: Math.max(200, Math.round(finalDurationMs)),
          markers: capturedMarkers,
          sampleRate: capturedSampleRate,
        });
      };

      stopTimer();
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        teardownAudioGraph();
        setStatus('idle');
        resolve(null);
      }
    });
  }, [stopTimer, teardownAudioGraph]);

  const discardRecording = useCallback(() => {
    chunksRef.current = [];
    markersRef.current = [];
    setMarkers([]);
    setElapsedMs(0);
    teardownAudioGraph();
    setStatus('idle');
  }, [teardownAudioGraph]);

  return {
    status,
    elapsedMs,
    markers,
    devices,
    error,
    sampleRate,
    analyserNode: analyserRef,
    studioChain: studioChainRef,
    clearError: () => setError(null),
    toggleMonitorPreview,
    startRecording,
    pauseRecording,
    resumeRecording,
    addMarker,
    stopAndSave,
    discardRecording,
    refreshDevices,
  };
}
