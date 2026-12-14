import { CustomTrackInfo, RadioChannel } from './types';

interface StoredCustomTrack extends CustomTrackInfo {
  url: string;
}

const BGM_URL = '/assets/aistudio/_________Throwback__f09f8691.mp3';

/**
 * Procedural Web Audio API sound synthesizer for engine RPM, drift tire screech,
 * nitro turbo boost, chimes, and multi-channel Wangan Radio (user MP3 + synthwave channels).
 */
export class SynthAudioEngine {
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private radioGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private nitroGain: GainNode | null = null;
  private bgm: HTMLAudioElement | null = null;
  private customAudio: HTMLAudioElement | null = null;
  private customTracks: StoredCustomTrack[] = [];
  private activeCustomIdx = -1;

  private muted = false;
  private musicVolume = 0.55;
  private sfxVolume = 0.45;
  private channel: RadioChannel = 'throwback';
  private initialized = false;
  private synthStep = 0;
  private synthTimer = 0;

  private ensureBgm(): HTMLAudioElement {
    if (!this.bgm) {
      const audio = new Audio(BGM_URL);
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = this.musicVolume * 0.65;
      audio.muted = this.muted || this.channel !== 'throwback';
      this.bgm = audio;
    }
    return this.bgm;
  }

  private ensureCustomAudio(): HTMLAudioElement {
    if (!this.customAudio) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.volume = this.musicVolume * 0.65;
      audio.addEventListener('ended', () => {
        if (this.customTracks.length <= 1) {
          audio.currentTime = 0;
          if (this.channel === 'custom' && !this.muted) {
            audio.play().catch(() => {});
          }
        } else {
          this.nextCustomTrack();
        }
      });
      this.customAudio = audio;
    }
    return this.customAudio;
  }

  public addCustomTracks(files: FileList | File[]): { tracks: CustomTrackInfo[]; activeIndex: number } {
    const arr = Array.from(files);
    const firstNewIdx = this.customTracks.length;
    for (const file of arr) {
      const url = URL.createObjectURL(file);
      const cleanName = file.name.replace(/\.[^/.]+$/, '') || 'Custom Track';
      this.customTracks.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: cleanName,
        url,
      });
    }
    if (arr.length > 0) {
      this.activeCustomIdx = firstNewIdx;
      const ca = this.ensureCustomAudio();
      ca.src = this.customTracks[this.activeCustomIdx].url;
      ca.currentTime = 0;
      this.channel = 'custom';
      this.startMusic();
    }
    return this.getCustomTracksState();
  }

  public selectCustomTrack(index: number): { tracks: CustomTrackInfo[]; activeIndex: number } {
    if (index < 0 || index >= this.customTracks.length) return this.getCustomTracksState();
    this.activeCustomIdx = index;
    const ca = this.ensureCustomAudio();
    ca.src = this.customTracks[index].url;
    ca.currentTime = 0;
    this.channel = 'custom';
    this.startMusic();
    return this.getCustomTracksState();
  }

  public nextCustomTrack(): { tracks: CustomTrackInfo[]; activeIndex: number } {
    if (this.customTracks.length === 0) return this.getCustomTracksState();
    const next = (this.activeCustomIdx + 1) % this.customTracks.length;
    return this.selectCustomTrack(next);
  }

  public prevCustomTrack(): { tracks: CustomTrackInfo[]; activeIndex: number } {
    if (this.customTracks.length === 0) return this.getCustomTracksState();
    const prev = (this.activeCustomIdx - 1 + this.customTracks.length) % this.customTracks.length;
    return this.selectCustomTrack(prev);
  }

  public removeCustomTrack(id: string): { tracks: CustomTrackInfo[]; activeIndex: number } {
    const idx = this.customTracks.findIndex((t) => t.id === id);
    if (idx === -1) return this.getCustomTracksState();
    const [removed] = this.customTracks.splice(idx, 1);
    URL.revokeObjectURL(removed.url);

    if (this.customTracks.length === 0) {
      this.activeCustomIdx = -1;
      if (this.customAudio) {
        this.customAudio.pause();
        this.customAudio.removeAttribute('src');
      }
      if (this.channel === 'custom') {
        this.channel = 'throwback';
        this.startMusic();
      }
    } else {
      if (this.activeCustomIdx >= this.customTracks.length) {
        this.activeCustomIdx = 0;
      }
      if (idx === this.activeCustomIdx || this.channel === 'custom') {
        const ca = this.ensureCustomAudio();
        ca.src = this.customTracks[this.activeCustomIdx].url;
        this.startMusic();
      }
    }
    return this.getCustomTracksState();
  }

  public getCustomTracksState(): { tracks: CustomTrackInfo[]; activeIndex: number } {
    return {
      tracks: this.customTracks.map(({ id, name }) => ({ id, name })),
      activeIndex: this.activeCustomIdx,
    };
  }

  public startMusic(): void {
    const bgm = this.ensureBgm();
    const shouldPlayMp3 = !this.muted && this.channel === 'throwback';
    bgm.muted = !shouldPlayMp3;
    if (shouldPlayMp3 && bgm.paused) {
      bgm.play().catch(() => {});
    } else if (!shouldPlayMp3 && !bgm.paused) {
      bgm.pause();
    }

    if (this.customAudio || (this.channel === 'custom' && this.customTracks.length > 0)) {
      const ca = this.ensureCustomAudio();
      const hasTrack = this.activeCustomIdx >= 0 && this.activeCustomIdx < this.customTracks.length;
      if (hasTrack && !ca.src) {
        ca.src = this.customTracks[this.activeCustomIdx].url;
      }
      const shouldPlayCustom = !this.muted && this.channel === 'custom' && hasTrack;
      ca.muted = !shouldPlayCustom;
      if (shouldPlayCustom && ca.paused) {
        ca.play().catch(() => {});
      } else if (!shouldPlayCustom && !ca.paused) {
        ca.pause();
      }
    }
  }

  public setRadioChannel(channel: RadioChannel): void {
    this.channel = channel;
    this.startMusic();
  }

  public getRadioChannel(): RadioChannel {
    return this.channel;
  }

  public init(): void {
    this.startMusic();

    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const sfxGain = ctx.createGain();
      sfxGain.gain.value = this.muted ? 0 : this.sfxVolume * 0.78;
      sfxGain.connect(ctx.destination);
      this.sfxGain = sfxGain;

      const radioGain = ctx.createGain();
      radioGain.gain.value = this.muted ? 0 : this.musicVolume * 0.45;
      radioGain.connect(ctx.destination);
      this.radioGain = radioGain;

      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 340;
      engineFilter.Q.value = 3.2;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 55;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 110;

      osc1.connect(engineFilter);
      osc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(sfxGain);

      osc1.start();
      osc2.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineFilter = engineFilter;
      this.engineGain = engineGain;

      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = noiseBuffer;
      screechSrc.loop = true;

      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1650;
      screechFilter.Q.value = 4.5;

      const screechGain = ctx.createGain();
      screechGain.gain.value = 0;

      screechSrc.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(sfxGain);
      screechSrc.start();

      this.screechFilter = screechFilter;
      this.screechGain = screechGain;

      const nitroSrc = ctx.createBufferSource();
      nitroSrc.buffer = noiseBuffer;
      nitroSrc.loop = true;

      const nitroFilter = ctx.createBiquadFilter();
      nitroFilter.type = 'lowpass';
      nitroFilter.frequency.value = 620;

      const nitroGain = ctx.createGain();
      nitroGain.gain.value = 0;

      nitroSrc.connect(nitroFilter);
      nitroFilter.connect(nitroGain);
      nitroGain.connect(sfxGain);
      nitroSrc.start();
      this.nitroGain = nitroGain;

      this.initialized = true;
    } catch {
      // Audio unavailable
    }
  }

  public setMusicVolume(vol: number): void {
    this.musicVolume = Math.max(0, Math.min(1, vol));
    if (this.bgm) {
      this.bgm.volume = this.musicVolume * 0.85;
    }
    if (this.customAudio) {
      this.customAudio.volume = this.musicVolume * 0.85;
    }
    if (this.radioGain && this.ctx) {
      this.radioGain.gain.setTargetAtTime(
        this.muted ? 0 : this.musicVolume * 0.45,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  public setSfxVolume(vol: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, vol));
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(
        this.muted ? 0 : this.sfxVolume * 0.78,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.startMusic();
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(
        muted ? 0 : this.sfxVolume * 0.78,
        this.ctx.currentTime,
        0.05
      );
    }
    if (this.radioGain && this.ctx) {
      this.radioGain.gain.setTargetAtTime(
        muted ? 0 : this.musicVolume * 0.45,
        this.ctx.currentTime,
        0.05
      );
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private triggerSynthStep(): void {
    if (!this.ctx || !this.radioGain || this.muted) return;
    if (this.channel !== 'synthwave' && this.channel !== 'chill') return;
    const now = this.ctx.currentTime;

    if (this.channel === 'synthwave') {
      // Driving 80s OutRun / Wangan synthwave bassline + arpeggio
      const bassNotes = [65.41, 65.41, 77.78, 87.31, 98.0, 98.0, 87.31, 77.78]; // C2, Eb2, F2, G2
      const arpNotes = [261.63, 311.13, 392.0, 523.25, 392.0, 311.13, 466.16, 392.0];
      const idx = this.synthStep % 8;

      const bass = this.ctx.createOscillator();
      const bFilter = this.ctx.createBiquadFilter();
      const bGain = this.ctx.createGain();
      bass.type = 'sawtooth';
      bass.frequency.setValueAtTime(bassNotes[idx], now);
      bFilter.type = 'lowpass';
      bFilter.frequency.setValueAtTime(520, now);
      bGain.gain.setValueAtTime(0.24, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      bass.connect(bFilter);
      bFilter.connect(bGain);
      bGain.connect(this.radioGain);
      bass.start(now);
      bass.stop(now + 0.17);

      if (this.synthStep % 2 === 0) {
        const arp = this.ctx.createOscillator();
        const aGain = this.ctx.createGain();
        arp.type = 'triangle';
        arp.frequency.setValueAtTime(arpNotes[(this.synthStep >> 1) % arpNotes.length], now);
        aGain.gain.setValueAtTime(0.14, now);
        aGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        arp.connect(aGain);
        aGain.connect(this.radioGain);
        arp.start(now);
        arp.stop(now + 0.29);
      }
    } else {
      // Bayshore Chill warm midnight chords & sub pulse
      const chords = [
        [130.81, 196.0, 246.94, 311.13],
        [116.54, 174.61, 220.0, 293.66],
        [103.83, 155.56, 196.0, 261.63],
        [98.0, 146.83, 196.0, 246.94],
      ];
      if (this.synthStep % 4 === 0) {
        const chord = chords[(this.synthStep >> 2) % chords.length];
        chord.forEach((freq) => {
          if (!this.ctx || !this.radioGain) return;
          const pad = this.ctx.createOscillator();
          const pGain = this.ctx.createGain();
          pad.type = 'sine';
          pad.frequency.setValueAtTime(freq, now);
          pGain.gain.setValueAtTime(0.001, now);
          pGain.gain.linearRampToValueAtTime(0.08, now + 0.12);
          pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
          pad.connect(pGain);
          pGain.connect(this.radioGain);
          pad.start(now);
          pad.stop(now + 0.98);
        });
      }
    }
    this.synthStep += 1;
  }

  public update(
    dt: number,
    rpmRatio: number,
    driftIntensity: number,
    isBoosting: boolean,
    isPlaying: boolean,
    inTunnel = false
  ): void {
    if (this.bgm) {
      const mult = isPlaying ? 0.88 : 0.55;
      const targetVol = this.musicVolume * mult;
      if (Math.abs(this.bgm.volume - targetVol) > 0.01) {
        this.bgm.volume = targetVol;
      }
    }
    if (this.customAudio) {
      const mult = isPlaying ? 0.88 : 0.55;
      const targetVol = this.musicVolume * mult;
      if (Math.abs(this.customAudio.volume - targetVol) > 0.01) {
        this.customAudio.volume = targetVol;
      }
    }

    if (this.initialized && (this.channel === 'synthwave' || this.channel === 'chill')) {
      const stepDur = this.channel === 'synthwave' ? 0.14 : 0.24;
      this.synthTimer += dt;
      if (this.synthTimer >= stepDur) {
        this.synthTimer -= stepDur;
        this.triggerSynthStep();
      }
    }

    if (!this.initialized || !this.ctx || !this.engineOsc1 || !this.engineOsc2 || !this.engineGain || !this.engineFilter || !this.screechGain || !this.screechFilter || !this.nitroGain) {
      return;
    }

    const now = this.ctx.currentTime;
    if (!isPlaying) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.12);
      this.screechGain.gain.setTargetAtTime(0, now, 0.08);
      this.nitroGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const baseFreq = 46 + rpmRatio * 125 + (isBoosting ? 24 : 0);
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(
      (280 + rpmRatio * 950 + (isBoosting ? 450 : 0)) * (inTunnel ? 1.25 : 1.0),
      now,
      0.05
    );
    this.engineFilter.Q.setTargetAtTime(inTunnel ? 6.2 : 3.2, now, 0.08);
    this.engineGain.gain.setTargetAtTime((0.14 + rpmRatio * 0.12) * (inTunnel ? 1.15 : 1.0), now, 0.06);

    const screechAmt = driftIntensity > 0.15 ? Math.min(0.22, driftIntensity * 0.24) : 0;
    this.screechGain.gain.setTargetAtTime(screechAmt, now, 0.05);
    this.screechFilter.frequency.setTargetAtTime(1450 + driftIntensity * 520, now, 0.05);

    this.nitroGain.gain.setTargetAtTime(isBoosting ? 0.26 : 0, now, 0.05);
  }

  public playChime(type: 'nearmiss' | 'bank' | 'crash'): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.connect(g);
    g.connect(this.sfxGain);

    if (type === 'nearmiss') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.14);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else if (type === 'bank') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(659.25, now + 0.07);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.start(now);
      osc.stop(now + 0.25);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(125, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.24);
      g.gain.setValueAtTime(0.32, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.start(now);
      osc.stop(now + 0.27);
    }
  }

  public dispose(): void {
    if (this.bgm) {
      this.bgm.pause();
      this.bgm.removeAttribute('src');
      this.bgm.load();
      this.bgm = null;
    }
    if (this.customAudio) {
      this.customAudio.pause();
      this.customAudio.removeAttribute('src');
      this.customAudio.load();
      this.customAudio = null;
    }
    for (const t of this.customTracks) {
      URL.revokeObjectURL(t.url);
    }
    this.customTracks = [];
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
