import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from './AudioManager';
import { SpellType } from '../types';

describe('AudioManager', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
      configurable: true,
      value: vi.fn()
    });
    Object.defineProperty(HTMLMediaElement.prototype, 'play', {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined)
    });
  });

  it('tracks setup and combat music modes', () => {
    const audio = new AudioManager();
    expect(audio.getMusicMode()).toBe('setup');
    audio.setMusicMode('combat');
    expect(audio.getMusicMode()).toBe('combat');
  });

  it('supports muting before browser audio unlocks', () => {
    const audio = new AudioManager();
    expect(audio.isMuted()).toBe(false);
    expect(audio.toggleMuted()).toBe(true);
    expect(audio.isMuted()).toBe(true);
    expect(audio.toggleMuted()).toBe(false);
  });

  it('safely ignores spell sounds before unlock', () => {
    const audio = new AudioManager();
    expect(() => {
      audio.playSpellCast(SpellType.FIREBALL);
      audio.playSpellCast(SpellType.FROST);
      audio.playSpellCast(SpellType.LIGHTNING);
      audio.playSpellCast(SpellType.SHIELD);
      audio.playSpellImpact(SpellType.FIREBALL);
      audio.dispose();
    }).not.toThrow();
  });

  it('marks sound ready only after music really starts', async () => {
    const audio = new AudioManager();

    expect(audio.isUnlocked()).toBe(false);
    expect(await audio.unlock()).toBe(true);
    expect(audio.isUnlocked()).toBe(true);
  });

  it('keeps sound locked when browser playback fails', async () => {
    Object.defineProperty(HTMLMediaElement.prototype, 'play', {
      configurable: true,
      value: vi.fn().mockRejectedValue(new Error('autoplay blocked'))
    });
    const audio = new AudioManager();

    expect(await audio.unlock()).toBe(false);
    expect(audio.isUnlocked()).toBe(false);
  });
});
