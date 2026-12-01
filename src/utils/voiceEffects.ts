import { MixSettings, VoiceMode } from '../types/audio';

export function getVoiceRatio(mode: VoiceMode): number {
  if (mode === 'woman') return 1.32; // ~ +4.8 semitones
  if (mode === 'child') return 1.62; // ~ +8.4 semitones
  return 1.0;
}

export function getVoiceModeLabel(mode: VoiceMode): string {
  if (mode === 'woman') return 'صوت امرأة';
  if (mode === 'child') return 'صوت طفل';
  return 'طبيعي';
}

/**
 * Overlap-Add (OLA) time-domain pitch shifter with Hann windowing.
 * Preserves track duration cleanly for offline preview and WAV export.
 */
function shiftChannelOLA(input: Float32Array, pitchRatio: number): Float32Array {
  const length = input.length;
  if (length === 0 || Math.abs(pitchRatio - 1) < 0.01) {
    return input.slice();
  }

  const output = new Float32Array(length);
  const norm = new Float32Array(length);
  const winSize = 2048;
  const synthesisHop = 512;
  const analysisHop = synthesisHop / pitchRatio;

  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));
  }

  let outPos = 0;
  let inPosFloat = 0;

  while (outPos < length) {
    const inStart = Math.floor(inPosFloat);
    for (let i = 0; i < winSize; i++) {
      const outIdx = outPos + i;
      if (outIdx >= length) break;
      const inIdx = inStart + i;
      const sample = inIdx >= 0 && inIdx < length ? input[inIdx] : 0;
      const w = hann[i];
      output[outIdx] += sample * w;
      norm[outIdx] += w * w;
    }
    outPos += synthesisHop;
    inPosFloat += analysisHop;
    if (inPosFloat >= length) {
      inPosFloat = Math.max(0, length - winSize);
    }
  }

  for (let i = 0; i < length; i++) {
    if (norm[i] > 0.0001) {
      output[i] = Math.max(-1, Math.min(1, output[i] / norm[i]));
    }
  }

  return output;
}

/**
 * Applies pitch shifting + subtle vocal formant shaping to an AudioBuffer.
 */
export async function applyVoiceEffectToBuffer(
  source: AudioBuffer,
  mode: VoiceMode
): Promise<AudioBuffer> {
  if (mode === 'natural') return source;

  const ratio = getVoiceRatio(mode);
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  const preCtx = new OfflineCtx(source.numberOfChannels, source.length, source.sampleRate);
  const shiftedBuffer = preCtx.createBuffer(
    source.numberOfChannels,
    source.length,
    source.sampleRate
  );

  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const shifted = shiftChannelOLA(source.getChannelData(ch), ratio);
    shiftedBuffer.getChannelData(ch).set(shifted);
  }

  // Apply gentle formant EQ shaping for natural vocal character
  const eqCtx = new OfflineCtx(source.numberOfChannels, source.length, source.sampleRate);
  const srcNode = eqCtx.createBufferSource();
  srcNode.buffer = shiftedBuffer;

  const highpass = eqCtx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = mode === 'child' ? 185 : 125;

  const presence = eqCtx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = mode === 'child' ? 3800 : 2800;
  presence.Q.value = 1.1;
  presence.gain.value = mode === 'child' ? 3.5 : 2.5;

  const warmth = eqCtx.createBiquadFilter();
  warmth.type = 'peaking';
  warmth.frequency.value = mode === 'child' ? 950 : 520;
  warmth.Q.value = 0.9;
  warmth.gain.value = mode === 'child' ? -1.5 : 1.5;

  srcNode.connect(highpass);
  highpass.connect(warmth);
  warmth.connect(presence);
  presence.connect(eqCtx.destination);
  srcNode.start(0);

  return eqCtx.startRendering();
}

const PITCH_WORKLET_CODE = `
class PitchShiftProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'ratio', defaultValue: 1.0, minValue: 0.5, maxValue: 2.2 }];
  }
  constructor() {
    super();
    this.bufSize = 8192;
    this.buffer = new Float32Array(this.bufSize);
    this.writeIdx = 0;
    this.phase = 0;
    this.grainSize = 2048;
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0]?.[0];
    const output = outputs[0]?.[0];
    if (!output) return true;
    const ratio = parameters.ratio[0] ?? 1.0;

    if (!input) {
      output.fill(0);
      return true;
    }

    if (Math.abs(ratio - 1.0) < 0.01) {
      for (let i = 0; i < output.length; i++) {
        this.buffer[this.writeIdx] = input[i];
        this.writeIdx = (this.writeIdx + 1) % this.bufSize;
        output[i] = input[i];
      }
      return true;
    }

    const rateDelta = (1.0 - ratio) / this.grainSize;

    for (let i = 0; i < output.length; i++) {
      this.buffer[this.writeIdx] = input[i];
      this.writeIdx = (this.writeIdx + 1) % this.bufSize;

      this.phase += Math.abs(rateDelta);
      if (this.phase >= 1.0) this.phase -= 1.0;

      const p1 = this.phase;
      const p2 = (this.phase + 0.5) % 1.0;

      const d1 = ratio > 1.0 ? (1.0 - p1) * this.grainSize : p1 * this.grainSize;
      const d2 = ratio > 1.0 ? (1.0 - p2) * this.grainSize : p2 * this.grainSize;

      const idx1 = (this.writeIdx - 1 - Math.floor(d1) + this.bufSize * 2) % this.bufSize;
      const idx2 = (this.writeIdx - 1 - Math.floor(d2) + this.bufSize * 2) % this.bufSize;

      const w1 = 0.5 * (1.0 - Math.cos(2.0 * Math.PI * p1));
      const w2 = 0.5 * (1.0 - Math.cos(2.0 * Math.PI * p2));

      output[i] = this.buffer[idx1] * w1 + this.buffer[idx2] * w2;
    }
    return true;
  }
}
registerProcessor('misjal-pitch-shifter', PitchShiftProcessor);
`;

export interface LiveVoiceChain {
  input: AudioNode;
  output: AudioNode;
  setMode: (mode: VoiceMode) => void;
  dispose: () => void;
}

export async function createLiveVoiceChain(
  ctx: AudioContext,
  initialMode: VoiceMode
): Promise<LiveVoiceChain> {
  const input = ctx.createGain();
  const output = ctx.createGain();

  const dryGain = ctx.createGain();
  const wetGain = ctx.createGain();

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';

  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';

  let workletNode: AudioWorkletNode | null = null;
  let workletUrl: string | null = null;

  if (ctx.audioWorklet) {
    try {
      const blob = new Blob([PITCH_WORKLET_CODE], { type: 'application/javascript' });
      workletUrl = URL.createObjectURL(blob);
      await ctx.audioWorklet.addModule(workletUrl);
      workletNode = new AudioWorkletNode(ctx, 'misjal-pitch-shifter');
    } catch {
      workletNode = null;
    }
  }

  // Dry native path (used for natural mode -> zero worklet overhead or stutter)
  input.connect(dryGain);
  dryGain.connect(output);

  // Wet shifted path (used only for woman / child mode)
  if (workletNode) {
    input.connect(workletNode);
    workletNode.connect(highpass);
    highpass.connect(presence);
    presence.connect(wetGain);
    wetGain.connect(output);
  } else {
    input.connect(highpass);
    highpass.connect(presence);
    presence.connect(wetGain);
    wetGain.connect(output);
  }

  const applyParams = (mode: VoiceMode) => {
    const ratio = getVoiceRatio(mode);
    const now = ctx.currentTime;
    const isNatural = mode === 'natural';

    dryGain.gain.setTargetAtTime(isNatural ? 1 : 0, now, 0.015);
    wetGain.gain.setTargetAtTime(isNatural ? 0 : 1, now, 0.015);

    if (workletNode) {
      const param = workletNode.parameters.get('ratio');
      if (param) {
        param.setTargetAtTime(ratio, now, 0.02);
      }
    }
    if (isNatural) {
      highpass.frequency.setTargetAtTime(20, now, 0.02);
      presence.gain.setTargetAtTime(0, now, 0.02);
    } else if (mode === 'woman') {
      highpass.frequency.setTargetAtTime(125, now, 0.02);
      presence.frequency.setTargetAtTime(2800, now, 0.02);
      presence.gain.setTargetAtTime(2.5, now, 0.02);
    } else {
      highpass.frequency.setTargetAtTime(185, now, 0.02);
      presence.frequency.setTargetAtTime(3800, now, 0.02);
      presence.gain.setTargetAtTime(3.5, now, 0.02);
    }
  };

  applyParams(initialMode);

  return {
    input,
    output,
    setMode: applyParams,
    dispose: () => {
      try {
        input.disconnect();
        dryGain.disconnect();
        wetGain.disconnect();
        workletNode?.disconnect();
        highpass.disconnect();
        presence.disconnect();
        if (workletUrl) URL.revokeObjectURL(workletUrl);
      } catch {
        // Ignore cleanup errors
      }
    },
  };
}

/**
 * Mixes transformed voice AudioBuffer with optional background music AudioBuffer
 * including volume balance, offset sync, fade in/out, looping, and auto-ducking.
 */
export async function mixVoiceAndMusicToBuffer(
  voiceBuffer: AudioBuffer,
  voiceMode: VoiceMode,
  musicBuffer: AudioBuffer | null,
  mix: MixSettings
): Promise<AudioBuffer> {
  const processedVoice = await applyVoiceEffectToBuffer(voiceBuffer, voiceMode);
  const sampleRate = processedVoice.sampleRate;
  const totalFrames = processedVoice.length;
  const totalSec = processedVoice.duration;

  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  const ctx = new OfflineCtx(2, totalFrames, sampleRate);

  // Voice Track
  const voiceSource = ctx.createBufferSource();
  voiceSource.buffer = processedVoice;
  const voiceGain = ctx.createGain();
  voiceGain.gain.value = mix.voiceVolume;
  voiceSource.connect(voiceGain);
  voiceGain.connect(ctx.destination);
  voiceSource.start(0);

  // Background Music Track
  if (musicBuffer && mix.musicVolume > 0.001) {
    const musicSource = ctx.createBufferSource();
    musicSource.buffer = musicBuffer;
    musicSource.loop = mix.loop;

    const musicGain = ctx.createGain();
    musicSource.connect(musicGain);
    musicGain.connect(ctx.destination);

    const startWhen = mix.offsetSec >= 0 ? mix.offsetSec : 0;
    const bufferOffset = mix.offsetSec < 0 ? Math.min(musicBuffer.duration - 0.05, Math.abs(mix.offsetSec)) : 0;

    if (startWhen < totalSec) {
      const effectivePlaySec = totalSec - startWhen;
      const baseVol = Math.max(0.0001, mix.musicVolume);
      const fadeIn = Math.min(mix.fadeInSec, effectivePlaySec * 0.45);
      const fadeOut = Math.min(mix.fadeOutSec, effectivePlaySec * 0.45);

      // Compute baseline volume curve with fades
      if (fadeIn > 0.05) {
        musicGain.gain.setValueAtTime(0.0001, startWhen);
        musicGain.gain.linearRampToValueAtTime(baseVol, startWhen + fadeIn);
      } else {
        musicGain.gain.setValueAtTime(baseVol, startWhen);
      }

      // Optional Auto-Ducking envelope sampled every 150ms
      if (mix.autoDucking) {
        const stepSec = 0.15;
        const voiceData = processedVoice.getChannelData(0);
        const stepSamples = Math.floor(stepSec * sampleRate);
        for (let t = startWhen + fadeIn; t < totalSec - fadeOut; t += stepSec) {
          const sampleStart = Math.floor(t * sampleRate);
          const sampleEnd = Math.min(totalFrames, sampleStart + stepSamples);
          let rmsSum = 0;
          let count = 0;
          for (let s = sampleStart; s < sampleEnd; s += 8) {
            rmsSum += voiceData[s] * voiceData[s];
            count++;
          }
          const rms = count > 0 ? Math.sqrt(rmsSum / count) : 0;
          const duckFactor = rms > 0.025 ? 0.42 : 1.0;
          musicGain.gain.setTargetAtTime(baseVol * duckFactor, t, 0.08);
        }
      }

      if (fadeOut > 0.05) {
        const fadeOutStart = Math.max(startWhen + fadeIn, totalSec - fadeOut);
        musicGain.gain.setValueAtTime(baseVol, fadeOutStart);
        musicGain.gain.linearRampToValueAtTime(0.0001, totalSec);
      }

      musicSource.start(startWhen, Math.max(0, bufferOffset));
    }
  }

  return ctx.startRendering();
}
