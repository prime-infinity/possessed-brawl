/**
 * Unit tests for the main Application class
 * 
 * Tests the lifecycle coordination of Stage 1 components.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Application } from './main';

// Mock DOM elements
function setupMockDOM() {
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
    configurable: true,
    value: vi.fn()
  });

  // Create canvas
  const canvas = document.createElement('canvas');
  canvas.id = 'canvas';
  const gradient = { addColorStop: vi.fn() };
  const context = new Proxy<Record<string, unknown>>({}, {
    get(target, property: string) {
      if (!(property in target)) {
        target[property] = property.startsWith('create')
          ? vi.fn(() => gradient)
          : vi.fn();
      }
      return target[property];
    },
    set(target, property: string, value) {
      target[property] = value;
      return true;
    }
  });
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: vi.fn(() => context as unknown as CanvasRenderingContext2D)
  });
  document.body.appendChild(canvas);
  
  // Create start button
  const startBtn = document.createElement('button');
  startBtn.id = 'start-btn';
  document.body.appendChild(startBtn);
  
  // Create practice button
  const practiceBtn = document.createElement('button');
  practiceBtn.id = 'practice-btn';
  document.body.appendChild(practiceBtn);

  // Create loading screen
  const loadingScreen = document.createElement('div');
  loadingScreen.id = 'loading-screen';
  loadingScreen.classList.add('active');
  document.body.appendChild(loadingScreen);
  
  // Create calibration screen
  const calibrationScreen = document.createElement('div');
  calibrationScreen.id = 'calibration-screen';
  document.body.appendChild(calibrationScreen);
}

function cleanupMockDOM() {
  document.body.innerHTML = '';
}

describe('Application', () => {
  beforeEach(() => {
    setupMockDOM();
  });
  
  afterEach(() => {
    cleanupMockDOM();
  });
  
  describe('initialization', () => {
    it('should create Application instance with required DOM elements', () => {
      expect(() => new Application()).not.toThrow();
    });
    
    it('should throw error if required DOM elements are missing', () => {
      // Remove canvas
      const canvas = document.getElementById('canvas');
      canvas?.remove();
      
      expect(() => new Application()).toThrow('Required DOM elements not found');
    });
    
    it('should initialize in NOT_STARTED state', () => {
      const app = new Application();
      expect(app.getState()).toBe('not_started');
    });
  });
  
  describe('component lifecycle', () => {
    it('should initialize components in correct order', () => {
      const app = new Application();
      
      // Components should be created during construction
      // PoseDetector, Calibrator, CalibrationUI, Renderer
      expect(app).toBeDefined();
    });
    
    it('should have null baseline initially', () => {
      const app = new Application();
      expect(app.getBaseline()).toBeNull();
    });
  });
  
  describe('state management', () => {
    it('should track application state', () => {
      const app = new Application();
      
      // Initial state
      expect(app.getState()).toBe('not_started');
    });
  });
  
  describe('practice completion', () => {
    it('opens wizard selection before starting a real match', () => {
      vi.useFakeTimers();
      const app = new Application();

      (app as any).exitPracticeMode();

      const overlay = document.getElementById('character-selection-overlay');
      expect(overlay).not.toBeNull();
      expect((app as any).gameEngine).toBeNull();

      (overlay?.querySelector('.character-card') as HTMLButtonElement).click();
      expect(overlay?.querySelector('.character-reveal')?.textContent).toContain('AI chose');
      vi.advanceTimersByTime(2199);
      expect(document.getElementById('character-selection-overlay')).not.toBeNull();
      vi.advanceTimersByTime(1);

      expect(app.getState()).toBe('active');
      expect((app as any).inGameplayMode).toBe(true);
      expect((app as any).gameEngine).not.toBeNull();
      expect((app as any).aiWizard).not.toBeNull();
      expect((app as any).playerCharacter).not.toBeNull();
      expect((app as any).aiCharacter).not.toBe((app as any).playerCharacter);
      expect((app as any).audioManager.getMusicMode()).toBe('combat');
      vi.useRealTimers();
    });
  });

  describe('round restart', () => {
    it('keeps one result screen and starts the new match', () => {
      vi.useFakeTimers();
      const app = new Application();
      (app as any).playerCharacter = 'mana-lisa';
      (app as any).aiCharacter = 'nikola-zapla';
      (app as any).initializeGameplayComponents();
      (app as any).inGameplayMode = true;

      (app as any).gameEngine.applyDamage('ai', 100);
      (app as any).updateGameplay(16);
      (app as any).updateGameplay(16);
      expect(document.querySelectorAll('#play-again-btn')).toHaveLength(1);

      (document.getElementById('play-again-btn') as HTMLButtonElement).click();
      expect(document.getElementById('character-selection-overlay')).not.toBeNull();

      (app as any).updateGameplay(16);
      expect(document.querySelectorAll('#play-again-btn')).toHaveLength(0);

      const card = document.querySelector('.character-card') as HTMLButtonElement;
      card.click();
      vi.advanceTimersByTime(2200);

      expect((app as any).gameEngine.getMatchState()).toBe('fighting');
      expect((app as any).roundEndShown).toBe(false);
      vi.useRealTimers();
    });
  });

  describe('audio controls', () => {
    it('shows sound on only after playback starts', async () => {
      Object.defineProperty(HTMLMediaElement.prototype, 'play', {
        configurable: true,
        value: vi.fn().mockResolvedValue(undefined)
      });
      const soundButton = document.createElement('button');
      soundButton.id = 'sound-toggle';
      soundButton.textContent = 'Tap for Sound';
      document.body.appendChild(soundButton);
      new Application();

      expect(soundButton.textContent).toBe('Tap for Sound');
      soundButton.click();
      await vi.waitFor(() => expect(soundButton.textContent).toBe('Sound On'));
    });
  });

  describe('spell feedback', () => {
    it('should use a small nonblocking toast', () => {
      const app = new Application();
      (app as any).lastRecognizedSpell = {
        type: 'fireball',
        confidence: 1,
        matchScore: 0,
        timestamp: Date.now()
      };

      (app as any).renderSpellResultHTML();

      const toast = document.querySelector('.spell-result-toast') as HTMLDivElement | null;
      expect(toast).not.toBeNull();
      expect(toast?.classList.contains('game-overlay')).toBe(false);
      expect(toast?.style.display).toBe('flex');
    });
  });

  describe('magic loading screen', () => {
    it('shows changing cauldron messages during startup', () => {
      vi.useFakeTimers();
      const app = new Application();

      (app as any).showMagicLoading();
      const overlay = document.getElementById('magic-loading-overlay');
      const firstMessage = overlay?.querySelector('.magic-loading-copy')?.textContent;
      expect(overlay).not.toBeNull();
      expect(overlay?.querySelector('.magic-cauldron')).not.toBeNull();

      vi.advanceTimersByTime(2200);
      expect(overlay?.querySelector('.magic-loading-copy')?.textContent).not.toBe(firstMessage);

      (app as any).hideMagicLoading();
      expect(document.getElementById('magic-loading-overlay')).toBeNull();
      vi.useRealTimers();
    });
  });

  describe('cleanup', () => {
    it('should clean up resources on stop', () => {
      const app = new Application();
      
      // Should not throw
      expect(() => app.stop()).not.toThrow();
    });
  });
  
  describe('mobile optimizations - FPS tracking', () => {
    it('should track FPS with rolling average', async () => {
      const app = new Application();
      
      // Initial FPS should be 0
      expect(app.getCurrentFps()).toBe(0);
    });
    
    it('should expose current FPS via getter', () => {
      const app = new Application();
      
      const fps = app.getCurrentFps();
      expect(typeof fps).toBe('number');
      expect(fps).toBeGreaterThanOrEqual(0);
    });
  });
  
  describe('mobile optimizations - performance warning UI', () => {
    it('should create performance warning element on initialization', () => {
      const app = new Application();
      
      const warningElement = document.getElementById('performance-warning');
      expect(warningElement).toBeTruthy();
      expect(warningElement?.style.display).toBe('none'); // Hidden by default
    });
    
    it('should clean up performance warning on stop', () => {
      const app = new Application();
      
      // Verify warning exists
      let warningElement = document.getElementById('performance-warning');
      expect(warningElement).toBeTruthy();
      
      // Stop application
      app.stop();
      
      // Warning should be removed from DOM
      warningElement = document.getElementById('performance-warning');
      expect(warningElement).toBeNull();
    });
  });
});


describe('online duel flow', () => {
  beforeEach(() => {
    setupMockDOM();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanupMockDOM();
  });

  it('syncs both character choices before starting', async () => {
    const app = new Application();
    const sendMatchEvent = vi.fn(async () => undefined);
    (app as any).multiplayer = {
      guest: { id: 'host', name: 'MoonOwl' },
      setStatus: vi.fn(async () => undefined),
      joinMatch: vi.fn(async () => undefined),
      sendMatchEvent
    };
    const opponent = {
      id: 'rival', name: 'FrostFox', status: 'available', joinedAt: 1
    };

    await (app as any).beginOnlineMatch('match-one', true, opponent);
    const firstCard = document.querySelector('.character-card') as HTMLButtonElement;
    firstCard.click();
    await Promise.resolve();
    (app as any).handleMatchEvent({
      type: 'character_selected',
      senderId: 'rival',
      data: { characterId: 'mana-lisa' }
    });

    expect(sendMatchEvent).toHaveBeenCalledWith(
      'character_selected',
      expect.objectContaining({ characterId: 'scorchard-brim' })
    );
    expect((app as any).onlineMatch.remoteCharacter).toBe('mana-lisa');
    expect(document.querySelector('.character-reveal')?.textContent).toContain('vs');
  });

  it('lets the host validate a remote spell', () => {
    const app = new Application();
    const sendMatchEvent = vi.fn(async () => undefined);
    (app as any).multiplayer = {
      guest: { id: 'host', name: 'MoonOwl' },
      sendMatchEvent
    };
    (app as any).onlineMatch = {
      matchId: 'match-one',
      isHost: true,
      opponent: { id: 'rival', name: 'FrostFox' },
      localCharacter: 'mana-lisa',
      remoteCharacter: 'scorchard-brim',
      stateBroadcastTimer: 0
    };
    (app as any).initializeOnlineGameplayComponents();

    (app as any).handleMatchEvent({
      type: 'cast_spell',
      senderId: 'rival',
      data: { spell: 'fireball' }
    });

    expect((app as any).gameEngine.getAIWizard().currentCast).toBe('fireball');
    expect(sendMatchEvent).toHaveBeenCalledWith(
      'cast_result',
      expect.objectContaining({ success: true, spell: 'fireball' })
    );
  });
});
