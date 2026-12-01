import { StudioProfile } from '../types/audio';

interface ProfileParams {
  hpFreq: number;
  warmthFreq: number;
  warmthGain: number;
  deboxFreq: number;
  deboxGain: number;
  presenceFreq: number;
  presenceGain: number;
  airGain: number;
  compThreshold: number;
  compRatio: number;
  compKnee: number;
  makeupGain: number;
}

const PROFILE_PRESETS: Record<StudioProfile, ProfileParams> = {
  broadcast: {
    hpFreq: 85,
    warmthFreq: 165,
    warmthGain: 2.5,
    deboxFreq: 340,
    deboxGain: -2.8,
    presenceFreq: 4000,
    presenceGain: 3.0,
    airGain: 1.8,
    compThreshold: -22,
    compRatio: 3.5,
    compKnee: 18,
    makeupGain: 1.24,
  },
  crisp: {
    hpFreq: 105,
    warmthFreq: 170,
    warmthGain: 1.2,
    deboxFreq: 320,
    deboxGain: -3.2,
    presenceFreq: 3600,
    presenceGain: 4.0,
    airGain: 2.4,
    compThreshold: -20,
    compRatio: 4.0,
    compKnee: 14,
    makeupGain: 1.28,
  },
  warm_podcast: {
    hpFreq: 75,
    warmthFreq: 150,
    warmthGain: 3.2,
    deboxFreq: 380,
    deboxGain: -2.2,
    presenceFreq: 3200,
    presenceGain: 1.8,
    airGain: 1.0,
    compThreshold: -24,
    compRatio: 2.8,
    compKnee: 20,
    makeupGain: 1.18,
  },
  raw: {
    hpFreq: 10,
    warmthFreq: 160,
    warmthGain: 0,
    deboxFreq: 340,
    deboxGain: 0,
    presenceFreq: 3800,
    presenceGain: 0,
    airGain: 0,
    compThreshold: 0,
    compRatio: 1,
    compKnee: 0,
    makeupGain: 1.0,
  },
};

export interface LiveStudioChain {
  input: AudioNode;
  output: AudioNode;
  setProfile: (profile: StudioProfile) => void;
  getReductionDb: () => number;
  dispose: () => void;
}

export function createLiveStudioChain(
  ctx: AudioContext,
  initialProfile: StudioProfile
): LiveStudioChain {
  const input = ctx.createGain();
  const output = ctx.createGain();

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.Q.value = 0.707;

  const warmth = ctx.createBiquadFilter();
  warmth.type = 'peaking';
  warmth.Q.value = 0.85;

  const debox = ctx.createBiquadFilter();
  debox.type = 'peaking';
  debox.Q.value = 1.4;

  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.Q.value = 1.0;

  const air = ctx.createBiquadFilter();
  air.type = 'highshelf';
  air.frequency.value = 10500;

  const compressor = ctx.createDynamicsCompressor();
  compressor.attack.value = 0.008;
  compressor.release.value = 0.18;

  const makeup = ctx.createGain();

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.2;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.05;

  input.connect(highpass);
  highpass.connect(warmth);
  warmth.connect(debox);
  debox.connect(presence);
  presence.connect(air);
  air.connect(compressor);
  compressor.connect(makeup);
  makeup.connect(limiter);
  limiter.connect(output);

  let activeProfile = initialProfile;

  const applyProfile = (profile: StudioProfile) => {
    activeProfile = profile;
    const p = PROFILE_PRESETS[profile];
    const now = ctx.currentTime;

    highpass.frequency.setTargetAtTime(p.hpFreq, now, 0.02);
    warmth.frequency.setTargetAtTime(p.warmthFreq, now, 0.02);
    warmth.gain.setTargetAtTime(p.warmthGain, now, 0.02);
    debox.frequency.setTargetAtTime(p.deboxFreq, now, 0.02);
    debox.gain.setTargetAtTime(p.deboxGain, now, 0.02);
    presence.frequency.setTargetAtTime(p.presenceFreq, now, 0.02);
    presence.gain.setTargetAtTime(p.presenceGain, now, 0.02);
    air.gain.setTargetAtTime(p.airGain, now, 0.02);

    compressor.threshold.setTargetAtTime(p.compThreshold, now, 0.02);
    compressor.ratio.setTargetAtTime(p.compRatio, now, 0.02);
    compressor.knee.setTargetAtTime(p.compKnee, now, 0.02);
    makeup.gain.setTargetAtTime(p.makeupGain, now, 0.02);

    limiter.threshold.setTargetAtTime(profile === 'raw' ? -0.2 : -1.2, now, 0.02);
  };

  applyProfile(initialProfile);

  return {
    input,
    output,
    setProfile: applyProfile,
    getReductionDb: () => (activeProfile === 'raw' ? 0 : compressor.reduction),
    dispose: () => {
      try {
        input.disconnect();
        highpass.disconnect();
        warmth.disconnect();
        debox.disconnect();
        presence.disconnect();
        air.disconnect();
        compressor.disconnect();
        makeup.disconnect();
        limiter.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    },
  };
}

/**
 * Offline broadcast-grade mastering + peak normalization (-1 dBFS) for saved recordings.
 */
export async function masterAudioBufferOffline(
  source: AudioBuffer,
  profile: StudioProfile = 'broadcast'
): Promise<AudioBuffer> {
  if (profile === 'raw') return source;

  const p = PROFILE_PRESETS[profile];
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  const ctx = new OfflineCtx(source.numberOfChannels, source.length, source.sampleRate);
  const srcNode = ctx.createBufferSource();
  srcNode.buffer = source;

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = p.hpFreq;
  highpass.Q.value = 0.707;

  const warmth = ctx.createBiquadFilter();
  warmth.type = 'peaking';
  warmth.frequency.value = p.warmthFreq;
  warmth.Q.value = 0.85;
  warmth.gain.value = p.warmthGain;

  const debox = ctx.createBiquadFilter();
  debox.type = 'peaking';
  debox.frequency.value = p.deboxFreq;
  debox.Q.value = 1.4;
  debox.gain.value = p.deboxGain;

  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = p.presenceFreq;
  presence.Q.value = 1.0;
  presence.gain.value = p.presenceGain;

  const air = ctx.createBiquadFilter();
  air.type = 'highshelf';
  air.frequency.value = 10500;
  air.gain.value = p.airGain;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = p.compThreshold;
  compressor.knee.value = p.compKnee;
  compressor.ratio.value = p.compRatio;
  compressor.attack.value = 0.008;
  compressor.release.value = 0.18;

  const makeup = ctx.createGain();
  makeup.gain.value = p.makeupGain;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.2;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.05;

  srcNode.connect(highpass);
  highpass.connect(warmth);
  warmth.connect(debox);
  debox.connect(presence);
  presence.connect(air);
  air.connect(compressor);
  compressor.connect(makeup);
  makeup.connect(limiter);
  limiter.connect(ctx.destination);
  srcNode.start(0);

  const rendered = await ctx.startRendering();

  // Gentle peak normalization to -1.0 dBFS (~0.891) without over-amplifying silence
  let peak = 0;
  for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
    const data = rendered.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      const abs = Math.abs(data[i]);
      if (abs > peak) peak = abs;
    }
  }

  if (peak > 0.02 && peak < 0.85) {
    const normFactor = Math.min(2.8, 0.89 / peak);
    for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
      const data = rendered.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.max(-0.98, Math.min(0.98, data[i] * normFactor));
      }
    }
  }

  return rendered;
}
