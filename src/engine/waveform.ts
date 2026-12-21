import type { Simulator } from './simulator';
import type { Signal } from './types';

export interface WaveformChannel {
  id: string; // mặc định `${compId}:${pin}`
  compId: string;
  pin: string;
  label: string;
  color?: string;
}

export const DEFAULT_MAX_WAVEFORM_SAMPLES = 1000;

export class WaveformRecorder {
  readonly maxSamples: number;
  private recording = true;
  private channels: WaveformChannel[] = [];
  private ticks: number[] = [];
  private series = new Map<string, Signal[]>();
  private conflicts = new Map<string, boolean[]>();

  constructor(maxSamples = DEFAULT_MAX_WAVEFORM_SAMPLES) {
    this.maxSamples = Math.max(1, Math.floor(maxSamples));
  }

  isRecording(): boolean {
    return this.recording;
  }

  setRecording(recording: boolean): void {
    this.recording = recording;
  }

  getChannels(): WaveformChannel[] {
    return this.channels.map((ch) => ({ ...ch }));
  }

  setChannels(channels: WaveformChannel[]): void {
    const nextChannels: WaveformChannel[] = [];
    const seen = new Set<string>();
    for (const ch of channels) {
      if (seen.has(ch.id)) continue;
      seen.add(ch.id);
      nextChannels.push({ ...ch });
    }

    if (nextChannels.length === 0) {
      this.channels = [];
      this.ticks = [];
      this.series.clear();
      this.conflicts.clear();
      return;
    }

    const nextSeries = new Map<string, Signal[]>();
    const nextConflicts = new Map<string, boolean[]>();
    for (const ch of nextChannels) {
      const prevSeries = this.series.get(ch.id);
      const prevConflicts = this.conflicts.get(ch.id);
      if (prevSeries && prevConflicts) {
        nextSeries.set(ch.id, prevSeries);
        nextConflicts.set(ch.id, prevConflicts);
      } else {
        nextSeries.set(ch.id, Array<Signal>(this.ticks.length).fill('X'));
        nextConflicts.set(ch.id, Array<boolean>(this.ticks.length).fill(false));
      }
    }

    this.channels = nextChannels;
    this.series = nextSeries;
    this.conflicts = nextConflicts;
  }

  addChannel(ch: WaveformChannel): void {
    const existing = this.channels.find((c) => c.id === ch.id);
    if (existing) {
      existing.label = ch.label;
      if (ch.color !== undefined) existing.color = ch.color;
      return;
    }
    this.channels.push({ ...ch });
    this.series.set(ch.id, Array<Signal>(this.ticks.length).fill('X'));
    this.conflicts.set(ch.id, Array<boolean>(this.ticks.length).fill(false));
  }

  removeChannel(id: string): void {
    this.channels = this.channels.filter((c) => c.id !== id);
    this.series.delete(id);
    this.conflicts.delete(id);
    if (this.channels.length === 0) {
      this.ticks = [];
    }
  }

  /** Ghi lại một mẫu cho tick hiện tại của `sim` (bỏ qua nếu đang tạm dừng hoặc trùng `tickCount`). */
  record(sim: Simulator): boolean {
    if (!this.recording) return false;
    if (this.channels.length === 0) return false;
    if (this.ticks.length > 0 && this.ticks[this.ticks.length - 1] === sim.tickCount) {
      return false;
    }

    this.ticks.push(sim.tickCount);
    for (const ch of this.channels) {
      this.series.get(ch.id)!.push(sim.getPin(ch.compId, ch.pin));
      this.conflicts.get(ch.id)!.push(sim.isPinConflict(ch.compId, ch.pin));
    }

    if (this.ticks.length > this.maxSamples) {
      const excess = this.ticks.length - this.maxSamples;
      this.ticks.splice(0, excess);
      for (const arr of this.series.values()) arr.splice(0, excess);
      for (const arr of this.conflicts.values()) arr.splice(0, excess);
    }

    return true;
  }

  clear(): void {
    this.ticks = [];
    for (const ch of this.channels) {
      this.series.set(ch.id, []);
      this.conflicts.set(ch.id, []);
    }
  }

  getTicks(): readonly number[] {
    return this.ticks;
  }

  getSeries(channelId: string): readonly Signal[] {
    return this.series.get(channelId) ?? [];
  }

  getConflicts(channelId: string): readonly boolean[] {
    return this.conflicts.get(channelId) ?? [];
  }

  sampleCount(): number {
    return this.ticks.length;
  }
}
