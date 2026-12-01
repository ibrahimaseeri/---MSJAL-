export type RecorderStatus = 'idle' | 'requesting' | 'monitoring' | 'recording' | 'paused';

export type VisualizerMode = 'waveform' | 'spectrum';

export type VoiceMode = 'natural' | 'woman' | 'child';
export type StudioProfile = 'broadcast' | 'crisp' | 'warm_podcast' | 'raw';

export type AudioBitrate = 96000 | 192000 | 320000;
export type ExportFormatPreference = 'wav' | 'original';
export type AutoNamingMode = 'counter' | 'timestamp';
export type CountdownSeconds = 0 | 3 | 5;

export interface AudioMarker {
  id: string;
  timeMs: number;
  label: string;
}

export interface RecordingItem {
  id: string;
  title: string;
  createdAt: number;
  durationMs: number;
  mimeType: string;
  sizeBytes: number;
  sampleRate: number;
  channels: number;
  peaks: number[];
  markers: AudioMarker[];
  notes: string;
  favorite: boolean;
  blob: Blob;
}

export interface RecorderSettings {
  deviceId: string;
  gain: number; // 0.5 to 2.5
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  monitorEnabled: boolean;
  bitrate: AudioBitrate;
  defaultExportFormat: ExportFormatPreference;
  countdownSeconds: CountdownSeconds;
  autoNamingMode: AutoNamingMode;
  clipWarningEnabled: boolean;
  voiceMode: VoiceMode;
  studioProfile: StudioProfile;
}

export interface InputDeviceInfo {
  deviceId: string;
  label: string;
}

export interface StudioPolicy {
  maxRecordingMinutes: number;
  allowImport: boolean;
  defaultBitrate: AudioBitrate;
  announcement: string;
  updatedAt: number;
}

export interface AdminStatus {
  configured: boolean;
  claimed: boolean;
  authenticated: boolean;
}

export interface BackgroundMusicTrack {
  name: string;
  sourceType: 'file' | 'url';
  sourceUrl?: string;
  durationMs: number;
  buffer: AudioBuffer;
}

export interface MixSettings {
  voiceVolume: number; // 0 to 1.5
  musicVolume: number; // 0 to 1.0
  offsetSec: number; // -15 to +15
  fadeInSec: number; // 0 to 5
  fadeOutSec: number; // 0 to 5
  loop: boolean;
  autoDucking: boolean;
}
