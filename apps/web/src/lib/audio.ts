import { Howl, Howler } from 'howler';

export type SoundEffectId =
  | 'card-deal'
  | 'card-play'
  | 'house-flip'
  | 'phase-drum'
  | 'kill-slash'
  | 'standee-fall'
  | 'react-bell'
  | 'honor-chime'
  | 'reveal-gong'
  | 'victory';

const MUTE_KEY = 'notn_audio_muted';

const SFX_VOLUMES: Record<SoundEffectId, number> = {
  'card-deal': 0.35,
  'card-play': 0.45,
  'house-flip': 0.4,
  'phase-drum': 0.5,
  'kill-slash': 0.45,
  'standee-fall': 0.5,
  'react-bell': 0.45,
  'honor-chime': 0.45,
  'reveal-gong': 0.45,
  victory: 0.5,
};

class SoundManager {
  private muted: boolean;
  private cache = new Map<SoundEffectId, Howl>();

  constructor() {
    let saved = false;
    try {
      saved = window.localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      saved = false;
    }
    this.muted = saved;
    Howler.mute(saved);
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(next: boolean): void {
    this.muted = next;
    Howler.mute(next);
    try {
      window.localStorage.setItem(MUTE_KEY, next ? '1' : '0');
    } catch {
      // ignore storage failure
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  play(id: SoundEffectId): void {
    if (this.muted) return;
    if (typeof window === 'undefined') return;
    try {
      let howl = this.cache.get(id);
      if (!howl) {
        howl = new Howl({
          src: [`/audio/${id}.wav`],
          volume: SFX_VOLUMES[id],
          preload: true,
        });
        this.cache.set(id, howl);
      }
      howl.play();
    } catch {
      // Ignore autoplay blocks until first user gesture
    }
  }
}

export const soundManager = new SoundManager();
