/**
 * Tests for Renderer component - Stage 2 features
 * 
 * Task 17: Implement game renderer (replace Stage 1 placeholder effects)
 * 
 * Note: Canvas rendering tests are limited in jsdom environment.
 * These tests verify method existence and basic functionality without
 * actual canvas rendering verification.
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { Renderer, RendererConfig } from './Renderer';
import { SpellType } from '../types';

// Mock canvas context for testing
const mockContext = {
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 0,
  lineCap: 'butt' as CanvasLineCap,
  lineJoin: 'miter' as CanvasLineJoin,
  globalAlpha: 1,
  shadowBlur: 0,
  shadowColor: '',
  font: '',
  textAlign: 'start' as CanvasTextAlign,
  textBaseline: 'alphabetic' as CanvasTextBaseline,
  fillRect: vi.fn(),
  strokeRect: vi.fn(),
  clearRect: vi.fn(),
  beginPath: vi.fn(),
  closePath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  quadraticCurveTo: vi.fn(),
  arc: vi.fn(),
  fill: vi.fn(),
  stroke: vi.fn(),
  fillText: vi.fn(),
  drawImage: vi.fn(),
  measureText: vi.fn(() => ({ width: 100 })),
  createRadialGradient: vi.fn(() => ({
    addColorStop: vi.fn()
  })),
  createLinearGradient: vi.fn(() => ({
    addColorStop: vi.fn()
  })),
  save: vi.fn(),
  restore: vi.fn(),
  translate: vi.fn(),
  rotate: vi.fn(),
  scale: vi.fn(),
  setTransform: vi.fn(),
  roundRect: vi.fn(),
};

describe('Renderer - Stage 2 Features (Task 17)', () => {
  let canvas: HTMLCanvasElement;
  let renderer: Renderer;

  beforeEach(() => {
    // Create a canvas element for testing
    canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;
    
    // Mock getContext to return our mock context
    canvas.getContext = vi.fn(() => mockContext as any);
    
    document.body.appendChild(canvas);

    const config: RendererConfig = {
      canvas,
      debugMode: false,
      targetFps: 30
    };

    renderer = new Renderer(config);
  });

  afterEach(() => {
    if (renderer) {
      renderer.dispose();
    }
    if (canvas && canvas.parentNode) {
      document.body.removeChild(canvas);
    }
  });

  describe('Responsive canvas sizing', () => {
    it('should remeasure every visible viewport size', () => {
      Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 640 });
      Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 360 });
      expect(renderer.getDimensions()).toEqual({ width: 640, height: 360 });

      Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 960 });
      Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 540 });
      expect(renderer.getDimensions()).toEqual({ width: 960, height: 540 });
    });
  });

  describe('Haunted scene framing', () => {
    it('should fit the full 16:9 scene without cropping', () => {
      const image = { complete: true, naturalWidth: 1600, naturalHeight: 900 };
      (renderer as any).art.background = image;

      renderer.drawHauntedHouseBackground();

      expect(mockContext.drawImage).toHaveBeenCalledWith(image, 0, 75, 800, 450);
    });
  });

  describe('Task 17.1: Illustrated wizards', () => {
    it('should have drawWizards method', () => {
      expect(renderer.drawWizards).toBeDefined();
      expect(typeof renderer.drawWizards).toBe('function');
    });

    it('should draw wizards without throwing', () => {
      const gameState = {
        roundTimer: '1:30',
        playerScore: 100,
        aiScore: 50,
        playerCombo: 2,
        aiCombo: 0,
        playerHealth: 80,
        aiHealth: 60,
        playerMana: 70,
        aiMana: 50,
        playerCasting: null,
        aiCasting: null,
        playerShield: false,
        aiShield: false
      };

      expect(() => {
        renderer.drawWizards(gameState);
      }).not.toThrow();
    });

    it('should draw wizards with casting state', () => {
      const gameState = {
        roundTimer: '1:30',
        playerScore: 100,
        aiScore: 50,
        playerCombo: 2,
        aiCombo: 0,
        playerHealth: 80,
        aiHealth: 60,
        playerMana: 70,
        aiMana: 50,
        playerCasting: SpellType.FIREBALL,
        aiCasting: SpellType.LIGHTNING,
        playerShield: false,
        aiShield: false
      };

      expect(() => {
        renderer.drawWizards(gameState);
      }).not.toThrow();
      
      // Verify drawing methods were called
      expect(mockContext.arc).toHaveBeenCalled();
      expect(mockContext.stroke).toHaveBeenCalled();
    });

    it('should load separate idle and casting character art', () => {
      const baseState = {
        roundTimer: '1:30', playerScore: 0, aiScore: 0,
        playerCombo: 0, aiCombo: 0, playerHealth: 100, aiHealth: 100,
        playerMana: 100, aiMana: 100, playerShield: false, aiShield: false,
        playerCharacter: 'scorchard-brim' as const,
        aiCharacter: 'mana-lisa' as const
      };

      renderer.drawWizards({
        ...baseState,
        playerCasting: null,
        aiCasting: null
      });
      renderer.drawWizards({
        ...baseState,
        playerCasting: SpellType.FIREBALL,
        aiCasting: SpellType.SHIELD
      });

      const art = (renderer as any).characterArt as Map<string, HTMLImageElement>;
      expect(art.get('scorchard-brim:idle')?.src).toContain('wizard-scorchard-brim.svg');
      expect(art.get('scorchard-brim:cast')?.src).toContain('wizard-scorchard-brim-cast.svg');
      expect(art.get('mana-lisa:idle')?.src).toContain('wizard-mana-lisa.svg');
      expect(art.get('mana-lisa:cast')?.src).toContain('wizard-mana-lisa-cast.svg');
    });

    it('should draw wizards with shields', () => {
      const gameState = {
        roundTimer: '1:30',
        playerScore: 100,
        aiScore: 50,
        playerCombo: 2,
        aiCombo: 0,
        playerHealth: 80,
        aiHealth: 60,
        playerMana: 70,
        aiMana: 50,
        playerCasting: null,
        aiCasting: null,
        playerShield: true,
        aiShield: true
      };

      expect(() => {
        renderer.drawWizards(gameState);
      }).not.toThrow();
    });

    it('should draw frozen and burning status visuals', () => {
      const baseState = {
        roundTimer: '1:30', playerScore: 0, aiScore: 0,
        playerCombo: 0, aiCombo: 0, playerHealth: 100, aiHealth: 100,
        playerMana: 100, aiMana: 100, playerCasting: null, aiCasting: null,
        playerShield: false, aiShield: false, playerStatusTime: 1800, aiStatusTime: 1800
      };

      expect(() => renderer.drawWizards({
        ...baseState,
        playerStatus: 'frozen',
        aiStatus: 'burning'
      })).not.toThrow();
    });

    it('should shake the screen once when Lightning stuns', () => {
      vi.useFakeTimers();
      const gameState = {
        roundTimer: '1:30', playerScore: 0, aiScore: 0,
        playerCombo: 0, aiCombo: 0, playerHealth: 100, aiHealth: 100,
        playerMana: 100, aiMana: 100, playerCasting: null, aiCasting: null,
        playerShield: false, aiShield: false,
        playerStatus: null, aiStatus: 'stunned' as const,
        playerStatusTime: 0, aiStatusTime: 2000
      };

      renderer.drawWizards(gameState);
      expect(canvas.classList.contains('screen-shake')).toBe(true);
      vi.advanceTimersByTime(300);
      expect(canvas.classList.contains('screen-shake')).toBe(false);
      vi.useRealTimers();
    });
  });

  describe('Task 17.2: UI bar rendering', () => {
    it('should draw health bars', () => {
      const gameState = {
        roundTimer: '1:30',
        playerScore: 100,
        aiScore: 50,
        playerCombo: 2,
        aiCombo: 0,
        playerHealth: 80,
        aiHealth: 60,
        playerMana: 70,
        aiMana: 50,
        playerCasting: null,
        aiCasting: null,
        playerShield: false,
        aiShield: false
      };

      expect(() => {
        renderer.drawGameUI(gameState);
      }).not.toThrow();
      
      // Verify bars were drawn at the top corners.
      expect(mockContext.fillRect).toHaveBeenCalledWith(16, 39, 192, 9);
      expect(mockContext.fillRect).toHaveBeenCalledWith(592, 39, 192, 9);
      expect(mockContext.fillRect).toHaveBeenCalledWith(16, 52, 192, 6);
      expect(mockContext.fillRect).toHaveBeenCalledWith(592, 52, 192, 6);
    });

    it('should handle different health levels', () => {
      const testHealthLevels = [
        { health: 80, desc: 'high health' },
        { health: 45, desc: 'medium health' },
        { health: 20, desc: 'low health' }
      ];

      testHealthLevels.forEach(({ health, desc }) => {
        const gameState = {
          roundTimer: '1:30',
          playerScore: 100,
          aiScore: 50,
          playerCombo: 0,
          aiCombo: 0,
          playerHealth: health,
          aiHealth: health,
          playerMana: 50,
          aiMana: 50,
          playerCasting: null,
          aiCasting: null,
          playerShield: false,
          aiShield: false
        };
        
        expect(() => renderer.drawGameUI(gameState), desc).not.toThrow();
      });
    });
  });

  describe('Task 17.3: Game UI elements', () => {
    it('should draw round timer', () => {
      const gameState = {
        roundTimer: '1:30',
        playerScore: 100,
        aiScore: 50,
        playerCombo: 2,
        aiCombo: 0,
        playerHealth: 80,
        aiHealth: 60,
        playerMana: 70,
        aiMana: 50,
        playerCasting: null,
        aiCasting: null,
        playerShield: false,
        aiShield: false
      };

      renderer.drawGameUI(gameState);
      
      // Verify text rendering was called
      expect(mockContext.fillText).toHaveBeenCalled();
    });

    it('should draw taunt text bubbles', () => {
      const gameState = {
        roundTimer: '1:30',
        playerScore: 100,
        aiScore: 50,
        playerCombo: 2,
        aiCombo: 0,
        playerHealth: 80,
        aiHealth: 60,
        playerMana: 70,
        aiMana: 50,
        playerCasting: null,
        aiCasting: null,
        playerShield: false,
        aiShield: false,
        tauntText: 'Is that all you got?'
      };

      expect(() => {
        renderer.drawWizards(gameState);
      }).not.toThrow();
    });
  });

  describe('Task 17.4: Full spell effects', () => {
    it('should have drawEnhancedSpellEffect method', () => {
      expect(renderer.drawEnhancedSpellEffect).toBeDefined();
      expect(typeof renderer.drawEnhancedSpellEffect).toBe('function');
    });

    it('should draw all spell effect types', () => {
      const playerX = 160;
      const playerY = 360;
      const aiX = 640;
      const aiY = 360;
      const progress = 0.5;

      const spellTypes = [
        SpellType.SHIELD,
        SpellType.LIGHTNING,
        SpellType.FIREBALL,
        SpellType.FROST
      ];

      spellTypes.forEach(spellType => {
        expect(() => {
          renderer.drawEnhancedSpellEffect(spellType, playerX, playerY, aiX, aiY, progress);
        }, `${spellType} effect`).not.toThrow();
      });
    });

    it('should handle spell animation progress', () => {
      const playerX = 160;
      const playerY = 360;
      const aiX = 640;
      const aiY = 360;

      // Test at different progress values
      for (let progress = 0; progress <= 1; progress += 0.2) {
        expect(() => {
          renderer.drawEnhancedSpellEffect(SpellType.LIGHTNING, playerX, playerY, aiX, aiY, progress);
        }).not.toThrow();
      }
    });
  });

  describe('Task 17.5: Clean production view', () => {
    it('should remove the old debug stats div', () => {
      const staleOverlay = document.createElement('div');
      staleOverlay.id = 'debug-overlay';
      document.body.appendChild(staleOverlay);

      renderer.setDebugMode(true);
      renderer.updateState({
        game: {
          roundTimer: '1:30',
          playerScore: 100,
          aiScore: 50,
          playerCombo: 2,
          aiCombo: 0,
          playerHealth: 80,
          aiHealth: 60,
          playerMana: 70,
          aiMana: 50,
          playerCasting: null,
          aiCasting: null,
          playerShield: false,
          aiShield: false
        }
      });
      renderer.renderFrame();

      expect(document.getElementById('debug-overlay')).toBeNull();
    });
  });

  describe('Integration: Full game rendering', () => {
    it('should render complete game state', () => {
      const gameState = {
        roundTimer: '1:30',
        playerScore: 100,
        aiScore: 50,
        playerCombo: 2,
        aiCombo: 0,
        playerHealth: 80,
        aiHealth: 60,
        playerMana: 70,
        aiMana: 50,
        playerCasting: SpellType.FIREBALL,
        aiCasting: SpellType.SHIELD,
        playerShield: false,
        aiShield: true,
        tauntText: 'Nice try!'
      };

      renderer.updateState({ game: gameState });
      
      expect(() => {
        renderer.renderFrame();
      }).not.toThrow();
    });
  });
});
