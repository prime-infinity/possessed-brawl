import { SpellType } from '../types';

export type MusicMode = 'setup' | 'combat';

const MUSIC_FILES: Record<MusicMode, string> = {
  setup: '/audio/setup-music.wav',
  combat: '/audio/combat-music.wav'
};

const EFFECT_FILES = {
  lightning: '/audio/dragon-studio-lightning-strike-386161.mp3',
  fireballCast: '/audio/fireball-cast.wav',
  fireballImpact: '/audio/fireball-impact.wav',
  frostCast: '/audio/frost-cast.wav',
  frostImpact: '/audio/frost-impact.wav',
  shield: '/audio/shield.wav'
} as const;

type EffectName = keyof typeof EFFECT_FILES;

/**
 * Preloaded file-based music and spell sounds.
 * Playback unlocks after the browser receives a user gesture.
 */
export class AudioManager {
  private musicTracks = new Map<MusicMode, HTMLAudioElement>();
  private effectTracks = new Map<EffectName, HTMLAudioElement>();
  private activeEffects = new Set<HTMLAudioElement>();
  private currentMusic: HTMLAudioElement | null = null;
  private requestedMode: MusicMode = 'setup';
  private muted = false;
  private unlocked = false;
  private unlockPromise: Promise<boolean> | null = null;

  constructor() {
    if (typeof Audio === 'undefined') return;

    (Object.entries(MUSIC_FILES) as Array<[MusicMode, string]>).forEach(([mode, source]) => {
      const audio = new Audio(source);
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = mode === 'setup' ? 0.26 : 0.3;
      this.musicTracks.set(mode, audio);
    });

    (Object.entries(EFFECT_FILES) as Array<[EffectName, string]>).forEach(([name, source]) => {
      const audio = new Audio(source);
      audio.preload = 'auto';
      audio.volume = 0.78;
      this.effectTracks.set(name, audio);
    });
  }

  public async unlock(): Promise<boolean> {
    if (typeof Audio === 'undefined') return false;
    if (this.unlocked) return true;
    if (this.unlockPromise) return this.unlockPromise;

    this.unlockPromise = this.playRequestedMusic()
      .then(started => {
        this.unlocked = started;
        const requestedTrack = this.musicTracks.get(this.requestedMode);
        if (started && requestedTrack && this.currentMusic !== requestedTrack) {
          void this.playRequestedMusic();
        }
        return started;
      })
      .finally(() => {
        this.unlockPromise = null;
      });
    return this.unlockPromise;
  }

  public setMusicMode(mode: MusicMode): void {
    if (this.requestedMode === mode && this.currentMusic) return;
    this.requestedMode = mode;
    if (this.unlocked) void this.playRequestedMusic();
  }

  public getMusicMode(): MusicMode {
    return this.requestedMode;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.musicTracks.forEach(track => { track.muted = muted; });
    this.effectTracks.forEach(track => { track.muted = muted; });
    this.activeEffects.forEach(track => { track.muted = muted; });

    if (!muted && this.unlocked) void this.playRequestedMusic();
  }

  public toggleMuted(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public playSpellCast(spell: SpellType): void {
    if (!this.readyForSound()) return;
    switch (spell) {
      case SpellType.FIREBALL:
        this.playEffect('fireballCast');
        break;
      case SpellType.FROST:
        this.playEffect('frostCast');
        break;
      case SpellType.SHIELD:
        this.playEffect('shield');
        break;
      case SpellType.LIGHTNING:
        // Lightning is instant, so its sound plays with impact.
        break;
    }
  }

  public playSpellImpact(spell: SpellType): void {
    if (!this.readyForSound()) return;
    switch (spell) {
      case SpellType.LIGHTNING:
        this.playEffect('lightning');
        break;
      case SpellType.FROST:
        this.playEffect('frostImpact');
        break;
      case SpellType.FIREBALL:
        this.playEffect('fireballImpact');
        break;
      case SpellType.SHIELD:
        this.playEffect('shield');
        break;
    }
  }

  public dispose(): void {
    this.musicTracks.forEach(track => {
      track.pause();
      track.currentTime = 0;
    });
    this.activeEffects.forEach(track => {
      track.pause();
      track.currentTime = 0;
    });
    this.activeEffects.clear();
    this.currentMusic = null;
    this.unlocked = false;
    this.unlockPromise = null;
  }

  private readyForSound(): boolean {
    return this.unlocked && !this.muted;
  }

  private async playRequestedMusic(): Promise<boolean> {
    const next = this.musicTracks.get(this.requestedMode);
    if (!next) return false;

    if (this.currentMusic && this.currentMusic !== next) {
      this.currentMusic.pause();
      this.currentMusic.currentTime = 0;
    }

    this.currentMusic = next;
    next.muted = this.muted;
    if (this.muted) return true;

    try {
      await next.play();
      return true;
    } catch {
      return false;
    }
  }

  private playEffect(name: EffectName): void {
    const source = this.effectTracks.get(name);
    if (!source) return;

    const sound = source.cloneNode(true) as HTMLAudioElement;
    sound.preload = 'auto';
    sound.volume = source.volume;
    sound.muted = this.muted;
    this.activeEffects.add(sound);

    const cleanUp = () => this.activeEffects.delete(sound);
    sound.addEventListener('ended', cleanUp, { once: true });
    sound.addEventListener('error', cleanUp, { once: true });
    void sound.play().catch(cleanUp);
  }
}
