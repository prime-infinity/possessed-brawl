/**
 * Renderer Component - Stage 1 Debug Renderer
 * 
 * Provides basic Canvas rendering infrastructure:
 * - Initialize Canvas 2D context
 * - Set up requestAnimationFrame render loop
 * - Implement coordinate transformation (normalized to canvas pixels)
 * - Pose landmark visualization with skeleton connections
 * 
 * Task 8.1: Create basic Canvas rendering infrastructure
 * Task 8.2: Implement pose landmark visualization
 * Task 8.5: Add debug mode toggle feature
 * Requirements: 9.1, 9.2, 9.6
 */

import { Landmarks, DetectedMove, BaselineData, RecognizedSpell, OffHandState, TrailPoint, WandHand, SpellType } from '../types';
import { CharacterId, getCharacterDefinition } from '../config/characters';
import { PoseLandmark } from '../types/pose';
import type { WizardStatusEffect } from './GameEngine';

/**
 * LocalStorage key for storing debug mode preference
 */
const DEBUG_MODE_STORAGE_KEY = 'possessedBrawl_debugMode';

/**
 * Configuration for the Renderer
 */
export interface RendererConfig {
  /**
   * Canvas element to render to
   */
  canvas: HTMLCanvasElement;
  
  /**
   * Enable debug mode overlay
   * @default false
   */
  debugMode?: boolean;
  
  /**
   * Target frame rate for rendering
   * @default 30
   */
  targetFps?: number;
  
  /**
   * Visibility threshold for landmarks
   * @default 0.5
   */
  visibilityThreshold?: number;
}

/**
 * Complete render state containing all data for a frame
 */
export interface RenderState {
  /**
   * Current pose landmarks (if available)
   */
  landmarks?: Landmarks;
  
  /**
   * Currently detected moves
   */
  detectedMoves?: DetectedMove[];
  
  /**
   * Calibration baseline data
   */
  baseline?: BaselineData;
  
  /**
   * Spell casting state (Stage 1)
   */
  spell?: {
    offHandState: OffHandState;
    trail: TrailPoint[];
    recognizedSpell: RecognizedSpell | null;
    allScores: { type: string; score: number }[] | null;
  };
  
  /**
   * Game state (Stage 2)
   */
  game?: {
    roundTimer: string;        // Formatted timer (MM:SS)
    playerScore: number;
    aiScore: number;
    playerCombo: number;
    aiCombo: number;
    playerHealth: number;      // 0-100
    aiHealth: number;          // 0-100
    playerMana: number;        // 0-100
    aiMana: number;           // 0-100
    playerCasting: SpellType | null;  // Current spell being cast
    aiCasting: SpellType | null;      // Current spell being cast
    playerShield: boolean;     // Whether player has active shield
    aiShield: boolean;         // Whether AI has active shield
    playerShieldCharges?: number;
    aiShieldCharges?: number;
    playerCharacter?: CharacterId | null;
    aiCharacter?: CharacterId | null;
    playerName?: string;
    aiName?: string;
    playerStatus?: WizardStatusEffect | null;
    aiStatus?: WizardStatusEffect | null;
    playerStatusTime?: number;
    aiStatusTime?: number;
    tauntText?: string;        // Current AI taunt text
  };
  
  /**
   * Current frames per second
   */
  fps?: number;
  
  /**
   * Custom data for debug display
   */
  debug?: Record<string, any>;
}

/**
 * Renderer class for Canvas-based rendering
 * 
 * Handles all drawing operations for the game, including:
 * - Stage 1: Debug overlay with pose landmarks and move detection info
 * - Stage 2+: Game graphics, fighters, UI elements
 */
export class Renderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private debugMode: boolean;
  private targetFps: number;
  private visibilityThreshold: number;
  
  // Animation frame management
  private animationFrameId: number | null = null;
  private isRunning = false;
  private lastFrameTime = 0;
  private frameCount = 0;
  private fpsUpdateTime = 0;
  private currentFps = 0;
  
  // Current render state
  private currentState: RenderState = {};
  private lastTauntText: string | null = null;
  private tauntAnimationStartedAt = 0;
  private playerWasStunned = false;
  private aiWasStunned = false;
  
  // Canvas dimensions use CSS pixels. The backing store uses device pixels.
  private width = 0;
  private height = 0;
  private pixelRatio = 1;

  // Generated art assets. Canvas fallbacks keep tests and slow loads safe.
  private readonly art = {
    background: this.createArtImage('/assets/haunted-grand-hall.svg'),
    playerIdle: this.createArtImage('/assets/wizard-player-idle.svg'),
    playerCast: this.createArtImage('/assets/wizard-player-cast.svg'),
    aiIdle: this.createArtImage('/assets/wizard-ai-idle.svg'),
    aiCast: this.createArtImage('/assets/wizard-ai-cast.svg')
  };
  private readonly characterArt = new Map<string, HTMLImageElement>();
  private currentBackgroundSrc = '/assets/haunted-grand-hall.svg';
  
  /**
   * Load one generated SVG asset.
   */
  private createArtImage(src: string): HTMLImageElement {
    const image = new Image();
    image.decoding = 'async';
    image.src = src;
    return image;
  }

  private getCharacterArt(
    characterId: CharacterId,
    casting: boolean
  ): HTMLImageElement | null {
    const cacheKey = `${characterId}:${casting ? 'cast' : 'idle'}`;
    const existing = this.characterArt.get(cacheKey);
    if (existing) return existing;

    const character = getCharacterDefinition(characterId);
    if (!character) return null;

    const image = this.createArtImage(casting ? character.castAsset : character.idleAsset);
    this.characterArt.set(cacheKey, image);
    return image;
  }

  /**
   * Select the scene used behind every duel frame.
   */
  public setBackground(src: string): void {
    if (src === this.currentBackgroundSrc) return;
    this.currentBackgroundSrc = src;
    this.art.background = this.createArtImage(src);
  }

  /**
   * Create a new Renderer instance
   */
  constructor(config: RendererConfig) {
    this.canvas = config.canvas;
    this.targetFps = config.targetFps ?? 30;
    this.visibilityThreshold = config.visibilityThreshold ?? 0.5;
    
    // Load debug mode preference from localStorage, falling back to config value
    this.debugMode = this.loadDebugModePreference() ?? config.debugMode ?? false;
    
    // Get 2D rendering context
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to get 2D rendering context from canvas');
    }
    this.ctx = ctx;
    
    // Initialize canvas size
    this.resizeCanvas();
    
    // Set up resize listener for responsive layout
    window.addEventListener('resize', () => this.resizeCanvas());
    
    // Set up keyboard event listener for debug mode toggle
    this.setupDebugToggle();
  }
  
  /**
   * Resize canvas to match display size
   * Handles mobile device screen dimensions and orientation changes
   */
  private resizeCanvas(): void {
    const displayWidth = Math.round(
      this.canvas.clientWidth || this.width || this.canvas.width || 0
    );
    const displayHeight = Math.round(
      this.canvas.clientHeight || this.height || this.canvas.height || 0
    );

    if (displayWidth <= 0 || displayHeight <= 0) return;

    // Cap at 2x to keep mobile rendering sharp without wasting frames.
    const nextPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const backingWidth = Math.round(displayWidth * nextPixelRatio);
    const backingHeight = Math.round(displayHeight * nextPixelRatio);

    if (
      this.canvas.width !== backingWidth ||
      this.canvas.height !== backingHeight ||
      this.pixelRatio !== nextPixelRatio
    ) {
      this.canvas.width = backingWidth;
      this.canvas.height = backingHeight;
      this.ctx.setTransform(nextPixelRatio, 0, 0, nextPixelRatio, 0, 0);
      this.ctx.imageSmoothingEnabled = true;
      this.ctx.imageSmoothingQuality = 'high';
    }

    this.pixelRatio = nextPixelRatio;
    this.width = displayWidth;
    this.height = displayHeight;
  }
  
  /**
   * Transform normalized coordinates (0-1) to canvas pixel coordinates
   * 
   * MediaPipe outputs normalized coordinates where:
   * - x: 0 (left) to 1 (right)
   * - y: 0 (top) to 1 (bottom)
   * - z: depth relative to hips (negative = closer to camera)
   * 
   * This method converts to canvas pixel coordinates for drawing.
   * 
   * @param x - Normalized x coordinate (0-1)
   * @param y - Normalized y coordinate (0-1)
   * @returns Object with pixel coordinates {x, y}
   */
  public normalizedToPixels(x: number, y: number): { x: number; y: number } {
    return {
      x: x * this.width,
      y: y * this.height
    };
  }
  
  /**
   * Transform canvas pixel coordinates to normalized coordinates (0-1)
   * 
   * Inverse of normalizedToPixels, useful for debugging and testing.
   * 
   * @param x - Pixel x coordinate
   * @param y - Pixel y coordinate
   * @returns Object with normalized coordinates {x, y}
   */
  public pixelsToNormalized(x: number, y: number): { x: number; y: number } {
    return {
      x: x / this.width,
      y: y / this.height
    };
  }
  
  /**
   * Start the render loop using requestAnimationFrame
   * 
   * Runs at target FPS (20-30 fps) for smooth animation on mobile devices.
   * Uses requestAnimationFrame for optimal performance and battery life.
   */
  public start(): void {
    if (this.isRunning) {
      return;
    }

    // The canvas begins hidden, so measure it again after activation.
    this.resizeCanvas();
    
    this.isRunning = true;
    this.lastFrameTime = performance.now();
    this.fpsUpdateTime = this.lastFrameTime;
    this.frameCount = 0;
    
    // Start render loop
    this.renderLoop(this.lastFrameTime);
  }
  
  /**
   * Stop the render loop
   */
  public stop(): void {
    this.isRunning = false;
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }
  
  /**
   * Main render loop - called by requestAnimationFrame
   */
  private renderLoop = (currentTime: number): void => {
    if (!this.isRunning) {
      return;
    }
    
    // Schedule next frame
    this.animationFrameId = requestAnimationFrame(this.renderLoop);
    
    // Calculate delta time
    const deltaTime = currentTime - this.lastFrameTime;
    const targetFrameTime = 1000 / this.targetFps;
    
    // Frame rate limiting - only render if enough time has passed
    if (deltaTime < targetFrameTime) {
      return;
    }
    
    // Update FPS counter
    this.frameCount++;
    const fpsDelta = currentTime - this.fpsUpdateTime;
    if (fpsDelta >= 1000) {
      this.currentFps = Math.round((this.frameCount * 1000) / fpsDelta);
      this.frameCount = 0;
      this.fpsUpdateTime = currentTime;
    }
    
    // Render the current frame
    this.render();
    
    this.lastFrameTime = currentTime;
  };
  
  /**
   * Update the current render state
   * 
   * Call this to update what will be drawn on the next frame.
   * The render loop will automatically draw the updated state.
   * 
   * @param state - Partial render state to update
   */
  public updateState(state: Partial<RenderState>): void {
    this.currentState = {
      ...this.currentState,
      ...state
    };
  }
  
  /**
   * Render a single frame
   * 
   * Clears the canvas and draws all elements based on current state.
   */
  private render(): void {
    // Keep the logical canvas aligned with its visible size.
    this.resizeCanvas();

    // The duel uses a generated haunted-house stage.
    if (this.currentState.game) {
      this.drawHauntedHouseBackground();
    } else {
      this.ctx.fillStyle = '#10101b';
      this.ctx.fillRect(0, 0, this.width, this.height);
    }
    
    // Keep tracking guides out of the finished game view.
    if (this.currentState.landmarks && (!this.currentState.game || this.debugMode)) {
      this.drawPoseLandmarks(this.currentState.landmarks);
    }
    
    // Draw baseline reference visualization if available
    if (this.currentState.baseline) {
      this.drawBaselineReference(this.currentState.baseline);
    }
    
    // Draw spell casting visuals (Stage 1)
    if (this.currentState.spell) {
      this.drawWandTrail(this.currentState.spell.trail);
      this.drawOffHandRune(this.currentState.spell.offHandState);
      
      if (this.currentState.spell.recognizedSpell) {
        this.drawSpellResult(this.currentState.spell.recognizedSpell);
        this.drawSpellEffect(this.currentState.spell.recognizedSpell);
      }
    }
    
    // Draw game UI (Stage 2)
    if (this.currentState.game) {
      // Draw wizards first (background)
      this.drawWizards(this.currentState.game);
      
      // Draw UI overlay on top
      this.drawGameUI(this.currentState.game);
    }
    
    // Production view never mounts the stats div.
    document.getElementById('debug-overlay')?.remove();
    
    // Draw debug mode toggle notification if present
    this.drawDebugModeNotification();
  }
  
  /**
   * Manually trigger a single render (for testing)
   * 
   * @internal
   */
  public renderFrame(): void {
    this.render();
  }
  
  /**
   * Draw pose landmarks with skeleton connections
   * 
   * Task 8.2: Pose landmark visualization
   * - Draws circles for each visible landmark (green if visible, red if low visibility)
   * - Draws skeleton lines connecting anatomical joints
   * - Requirements: 9.1, 9.2
   * 
   * @param landmarks - The pose landmarks to draw
   */
  private drawPoseLandmarks(landmarks: Landmarks): void {
    this.ctx.save();
    
    // First draw skeleton lines (so they appear behind the landmark circles)
    this.drawSkeletonLines(landmarks);
    
    // Then draw landmark circles on top
    for (let i = 0; i < landmarks.points.length; i++) {
      const landmark = landmarks.points[i];
      
      // Skip landmarks with no visibility data (shouldn't happen but defensive)
      if (landmark.visibility === undefined) {
        continue;
      }
      
      // Convert normalized coordinates to pixel coordinates
      const pixel = this.normalizedToPixels(landmark.x, landmark.y);
      
      // Determine color based on visibility threshold
      const isVisible = landmark.visibility >= this.visibilityThreshold;
      const color = isVisible ? '#00ff00' : '#ff0000'; // Green if visible, red if low visibility
      const radius = isVisible ? 5 : 3; // Larger circle for visible landmarks
      
      // Draw landmark circle
      this.ctx.fillStyle = color;
      this.ctx.beginPath();
      this.ctx.arc(pixel.x, pixel.y, radius, 0, 2 * Math.PI);
      this.ctx.fill();
    }
    
    this.ctx.restore();
  }
  
  /**
   * Draw baseline reference visualization
   * 
   * Task 8.4: Baseline reference visualization
   * - Draws baseline shoulder line
   * - Draws center position marker
   * - Draws baseline wrist positions
   * - Shows calibration quality metrics
   * Requirements: 2.7, 9.3
   * 
   * @param baseline - The baseline data to visualize
   */
  private drawBaselineReference(baseline: BaselineData): void {
    this.ctx.save();
    
    // Use yellow color for baseline reference (distinct from pose landmarks)
    const baselineColor = '#ffff00';
    const markerRadius = 8;
    const lineWidth = 3;
    
    // Calculate shoulder positions from center and shoulder width
    // Shoulders are horizontally aligned at the center Y position
    const halfWidth = baseline.shoulderWidth / 2;
    const leftShoulderPos = {
      x: baseline.centerPosition.x - halfWidth,
      y: baseline.centerPosition.y
    };
    const rightShoulderPos = {
      x: baseline.centerPosition.x + halfWidth,
      y: baseline.centerPosition.y
    };
    
    // 1. Draw baseline shoulder line
    const leftShoulderPixel = this.normalizedToPixels(leftShoulderPos.x, leftShoulderPos.y);
    const rightShoulderPixel = this.normalizedToPixels(rightShoulderPos.x, rightShoulderPos.y);
    
    this.ctx.strokeStyle = baselineColor;
    this.ctx.lineWidth = lineWidth;
    this.ctx.lineCap = 'round';
    this.ctx.beginPath();
    this.ctx.moveTo(leftShoulderPixel.x, leftShoulderPixel.y);
    this.ctx.lineTo(rightShoulderPixel.x, rightShoulderPixel.y);
    this.ctx.stroke();
    
    // 2. Draw center position marker (cross)
    const centerPixel = this.normalizedToPixels(baseline.centerPosition.x, baseline.centerPosition.y);
    const crossSize = 10;
    
    this.ctx.strokeStyle = baselineColor;
    this.ctx.lineWidth = 2;
    
    // Vertical line of cross
    this.ctx.beginPath();
    this.ctx.moveTo(centerPixel.x, centerPixel.y - crossSize);
    this.ctx.lineTo(centerPixel.x, centerPixel.y + crossSize);
    this.ctx.stroke();
    
    // Horizontal line of cross
    this.ctx.beginPath();
    this.ctx.moveTo(centerPixel.x - crossSize, centerPixel.y);
    this.ctx.lineTo(centerPixel.x + crossSize, centerPixel.y);
    this.ctx.stroke();
    
    // Outer circle around center
    this.ctx.strokeStyle = baselineColor;
    this.ctx.lineWidth = 2;
    this.ctx.beginPath();
    this.ctx.arc(centerPixel.x, centerPixel.y, markerRadius, 0, 2 * Math.PI);
    this.ctx.stroke();
    
    // 3. Draw baseline wrist positions (circles with labels)
    const wandWristPixel = this.normalizedToPixels(
      baseline.wandWristBaseline.x,
      baseline.wandWristBaseline.y
    );
    const offHandWristPixel = this.normalizedToPixels(
      baseline.offHandWristBaseline.x,
      baseline.offHandWristBaseline.y
    );
    
    // Wand hand wrist marker
    this.ctx.fillStyle = baselineColor;
    this.ctx.globalAlpha = 0.5;
    this.ctx.beginPath();
    this.ctx.arc(wandWristPixel.x, wandWristPixel.y, markerRadius, 0, 2 * Math.PI);
    this.ctx.fill();
    
    this.ctx.globalAlpha = 1.0;
    this.ctx.strokeStyle = baselineColor;
    this.ctx.lineWidth = 2;
    this.ctx.beginPath();
    this.ctx.arc(wandWristPixel.x, wandWristPixel.y, markerRadius, 0, 2 * Math.PI);
    this.ctx.stroke();
    
    // Off-hand wrist marker
    this.ctx.fillStyle = baselineColor;
    this.ctx.globalAlpha = 0.5;
    this.ctx.beginPath();
    this.ctx.arc(offHandWristPixel.x, offHandWristPixel.y, markerRadius, 0, 2 * Math.PI);
    this.ctx.fill();
    
    this.ctx.globalAlpha = 1.0;
    this.ctx.strokeStyle = baselineColor;
    this.ctx.lineWidth = 2;
    this.ctx.beginPath();
    this.ctx.arc(offHandWristPixel.x, offHandWristPixel.y, markerRadius, 0, 2 * Math.PI);
    this.ctx.stroke();
    
    // Add labels for wrists
    this.ctx.fillStyle = baselineColor;
    this.ctx.font = '10px monospace';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    this.ctx.fillText(`${baseline.wandHand === 'right' ? 'R' : 'L'} (wand)`, wandWristPixel.x, wandWristPixel.y);
    this.ctx.fillText(`${baseline.wandHand === 'right' ? 'L' : 'R'} (off)`, offHandWristPixel.x, offHandWristPixel.y);
    
    // Baseline metrics removed from display - use debug overlay (D key) for detailed info
    
    this.ctx.restore();
  }
  
  /**
   * Draw skeleton lines connecting anatomical joints
   * 
   * Follows MediaPipe Pose's 33-landmark model connections.
   * Only draws lines between landmarks that are both visible.
   * 
   * @param landmarks - The pose landmarks
   */
  private drawSkeletonLines(landmarks: Landmarks): void {
    // Define skeleton connections based on human anatomy
    // Each connection is a pair of landmark indices [from, to]
    const connections: [number, number][] = [
      // Face
      [PoseLandmark.LEFT_EYE, PoseLandmark.RIGHT_EYE],
      [PoseLandmark.LEFT_EYE, PoseLandmark.NOSE],
      [PoseLandmark.RIGHT_EYE, PoseLandmark.NOSE],
      [PoseLandmark.LEFT_EYE, PoseLandmark.LEFT_EAR],
      [PoseLandmark.RIGHT_EYE, PoseLandmark.RIGHT_EAR],
      [PoseLandmark.MOUTH_LEFT, PoseLandmark.MOUTH_RIGHT],
      
      // Shoulders
      [PoseLandmark.LEFT_SHOULDER, PoseLandmark.RIGHT_SHOULDER],
      
      // Left arm
      [PoseLandmark.LEFT_SHOULDER, PoseLandmark.LEFT_ELBOW],
      [PoseLandmark.LEFT_ELBOW, PoseLandmark.LEFT_WRIST],
      [PoseLandmark.LEFT_WRIST, PoseLandmark.LEFT_PINKY],
      [PoseLandmark.LEFT_WRIST, PoseLandmark.LEFT_INDEX],
      [PoseLandmark.LEFT_WRIST, PoseLandmark.LEFT_THUMB],
      [PoseLandmark.LEFT_PINKY, PoseLandmark.LEFT_INDEX],
      
      // Right arm
      [PoseLandmark.RIGHT_SHOULDER, PoseLandmark.RIGHT_ELBOW],
      [PoseLandmark.RIGHT_ELBOW, PoseLandmark.RIGHT_WRIST],
      [PoseLandmark.RIGHT_WRIST, PoseLandmark.RIGHT_PINKY],
      [PoseLandmark.RIGHT_WRIST, PoseLandmark.RIGHT_INDEX],
      [PoseLandmark.RIGHT_WRIST, PoseLandmark.RIGHT_THUMB],
      [PoseLandmark.RIGHT_PINKY, PoseLandmark.RIGHT_INDEX],
      
      // Torso
      [PoseLandmark.LEFT_SHOULDER, PoseLandmark.LEFT_HIP],
      [PoseLandmark.RIGHT_SHOULDER, PoseLandmark.RIGHT_HIP],
      [PoseLandmark.LEFT_HIP, PoseLandmark.RIGHT_HIP],
      
      // Left leg
      [PoseLandmark.LEFT_HIP, PoseLandmark.LEFT_KNEE],
      [PoseLandmark.LEFT_KNEE, PoseLandmark.LEFT_ANKLE],
      [PoseLandmark.LEFT_ANKLE, PoseLandmark.LEFT_HEEL],
      [PoseLandmark.LEFT_ANKLE, PoseLandmark.LEFT_FOOT_INDEX],
      [PoseLandmark.LEFT_HEEL, PoseLandmark.LEFT_FOOT_INDEX],
      
      // Right leg
      [PoseLandmark.RIGHT_HIP, PoseLandmark.RIGHT_KNEE],
      [PoseLandmark.RIGHT_KNEE, PoseLandmark.RIGHT_ANKLE],
      [PoseLandmark.RIGHT_ANKLE, PoseLandmark.RIGHT_HEEL],
      [PoseLandmark.RIGHT_ANKLE, PoseLandmark.RIGHT_FOOT_INDEX],
      [PoseLandmark.RIGHT_HEEL, PoseLandmark.RIGHT_FOOT_INDEX],
    ];
    
    this.ctx.strokeStyle = '#00ffff'; // Cyan color for skeleton lines
    this.ctx.lineWidth = 2;
    this.ctx.lineCap = 'round';
    
    // Draw each connection
    for (const [fromIdx, toIdx] of connections) {
      // Ensure indices are within bounds
      if (fromIdx >= landmarks.points.length || toIdx >= landmarks.points.length) {
        continue;
      }
      
      const fromLandmark = landmarks.points[fromIdx];
      const toLandmark = landmarks.points[toIdx];
      
      // Only draw line if both landmarks are visible
      if (
        fromLandmark.visibility >= this.visibilityThreshold &&
        toLandmark.visibility >= this.visibilityThreshold
      ) {
        const fromPixel = this.normalizedToPixels(fromLandmark.x, fromLandmark.y);
        const toPixel = this.normalizedToPixels(toLandmark.x, toLandmark.y);
        
        this.ctx.beginPath();
        this.ctx.moveTo(fromPixel.x, fromPixel.y);
        this.ctx.lineTo(toPixel.x, toPixel.y);
        this.ctx.stroke();
      }
    }
  }
  
  /**
   * Draw basic debug information
   * 
   * Shows FPS and coordinate system info.
   * More detailed debug overlay will be implemented in task 8.3.
   */
  /**
   * Draw comprehensive debug information overlay
   * 
   * Task 10.6: Update debug overlay for Spell Duel
   * Task 17.5: Add game state info (health, mana, active effects)
   * - Display off-hand state (IDLE, READY_ARMING, READY_ARMED, CAST, CANCEL)
   * - Display wand trail points count
   * - Display match scores for all 4 spell templates
   * - Display active thresholds
   * - Display current stroke metrics
   * - Display FPS counter
   * - Display game state (health, mana, shields, etc.)
   * Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8
   */
  private drawDebugInfo(): void {
    // Get or create debug overlay container
    let overlay = document.getElementById('debug-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'debug-overlay';
      overlay.style.cssText = `
        position: fixed;
        top: 10px;
        left: 10px;
        right: 10px;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        font-family: 'Courier New', monospace;
        font-size: 12px;
        color: white;
        pointer-events: none;
        z-index: 1000;
      `;
      document.body.appendChild(overlay);
    }

    // === LEFT COLUMN ===
    const leftColumn = document.createElement('div');
    leftColumn.style.cssText = 'display: flex; flex-direction: column; gap: 10px;';

    // Performance section
    const perfSection = this.createDebugSection('PERFORMANCE', [
      `FPS: ${this.currentState.fps !== undefined ? this.currentState.fps.toFixed(1) : this.currentFps}`,
      `Canvas: ${this.width}x${this.height}`
    ]);
    leftColumn.appendChild(perfSection);

    // Spell casting state section
    const spellStateContent: string[] = [];
    if (this.currentState.spell) {
      spellStateContent.push(`Off-hand: ${this.currentState.spell.offHandState}`);
      spellStateContent.push(`Trail points: ${this.currentState.spell.trail.length}`);
      
      if (this.currentState.spell.recognizedSpell) {
        const spell = this.currentState.spell.recognizedSpell;
        spellStateContent.push(`Last spell: ${spell.type}`);
        spellStateContent.push(`Confidence: ${(spell.confidence * 100).toFixed(1)}%`);
      }
    } else {
      spellStateContent.push('<span style="color: #888;">No spell data</span>');
    }
    const spellStateSection = this.createDebugSection('SPELL CASTING', spellStateContent);
    leftColumn.appendChild(spellStateSection);

    // Game state section (Task 17.5)
    if (this.currentState.game) {
      const gameStateContent: string[] = [
        `Timer: ${this.currentState.game.roundTimer}`,
        `P Health: ${this.currentState.game.playerHealth.toFixed(0)} | Mana: ${this.currentState.game.playerMana.toFixed(0)}`,
        `AI Health: ${this.currentState.game.aiHealth.toFixed(0)} | Mana: ${this.currentState.game.aiMana.toFixed(0)}`,
        `P Shield: ${this.currentState.game.playerShield ? 'YES' : 'NO'} | AI Shield: ${this.currentState.game.aiShield ? 'YES' : 'NO'}`,
        `P Combo: ${this.currentState.game.playerCombo}x | AI Combo: ${this.currentState.game.aiCombo}x`,
        `P Score: ${this.currentState.game.playerScore} | AI Score: ${this.currentState.game.aiScore}`
      ];
      
      if (this.currentState.game.playerCasting) {
        gameStateContent.push(`P Casting: ${this.currentState.game.playerCasting}`);
      }
      if (this.currentState.game.aiCasting) {
        gameStateContent.push(`AI Casting: ${this.currentState.game.aiCasting}`);
      }
      
      const gameStateSection = this.createDebugSection('GAME STATE', gameStateContent);
      leftColumn.appendChild(gameStateSection);
    }

    // === RIGHT COLUMN ===
    const rightColumn = document.createElement('div');
    rightColumn.style.cssText = 'display: flex; flex-direction: column; gap: 10px;';

    // Match scores section (all templates)
    const scoresContent: string[] = [];
    if (this.currentState.spell?.allScores && this.currentState.spell.allScores.length > 0) {
      for (const { type, score } of this.currentState.spell.allScores) {
        scoresContent.push(`${type}: ${score.toFixed(3)}`);
      }
    } else {
      scoresContent.push('<span style="color: #888;">No match scores</span>');
    }
    const scoresSection = this.createDebugSection('MATCH SCORES', scoresContent);
    rightColumn.appendChild(scoresSection);

    // Update overlay
    overlay.innerHTML = '';
    overlay.appendChild(leftColumn);
    overlay.appendChild(rightColumn);
  }

  /**
   * Helper method to create a debug section with title and content
   */
  private createDebugSection(title: string, content: string[]): HTMLDivElement {
    const section = document.createElement('div');
    section.style.cssText = `
      background: rgba(0, 0, 0, 0.8);
      padding: 8px;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.2);
    `;

    const titleEl = document.createElement('div');
    titleEl.style.cssText = 'color: #ffff00; font-weight: bold; margin-bottom: 5px;';
    titleEl.textContent = `=== ${title} ===`;
    section.appendChild(titleEl);

    const contentEl = document.createElement('div');
    contentEl.style.cssText = 'color: white; line-height: 1.4;';
    contentEl.innerHTML = content.join('<br>');
    section.appendChild(contentEl);

    return section;
  }

  
  /**
   * Enable or disable debug mode
   * 
   * @param enabled - Whether to show debug overlay
   */
  public setDebugMode(enabled: boolean): void {
    this.debugMode = enabled;
    this.saveDebugModePreference(enabled);
  }
  
  /**
   * Toggle debug mode on/off
   * 
   * @returns The new debug mode state
   */
  public toggleDebugMode(): boolean {
    this.debugMode = !this.debugMode;
    this.saveDebugModePreference(this.debugMode);
    this.showDebugModeNotification(this.debugMode);
    return this.debugMode;
  }
  
  /**
   * Set up keyboard event listener for debug mode toggle
   * 
   * Task 8.5: Add keyboard shortcut (e.g., 'D' key) to toggle debug overlay
   * Requirements: 9.6
   * 
   * @private
   */
  private setupDebugToggle(): void {
    const handleKeyPress = (event: KeyboardEvent) => {
      // Check if 'D' key was pressed (case-insensitive)
      if (event.key === 'd' || event.key === 'D') {
        // Don't trigger if user is typing in an input field
        const target = event.target as HTMLElement;
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
          return;
        }
        
        this.toggleDebugMode();
      }
    };
    
    window.addEventListener('keydown', handleKeyPress);
    
    // Store reference for cleanup (optional, if we need to remove listener later)
    // We don't expose this for now, but could add removeDebugToggle() method if needed
  }
  
  /**
   * Load debug mode preference from localStorage
   * 
   * Task 8.5: Store debug mode preference in localStorage
   * Requirements: 9.6
   * 
   * @returns The stored debug mode preference, or null if not found or unavailable
   * @private
   */
  private loadDebugModePreference(): boolean | null {
    try {
      const stored = localStorage.getItem(DEBUG_MODE_STORAGE_KEY);
      if (stored === null) {
        return null;
      }
      return stored === 'true';
    } catch (error) {
      // localStorage might be unavailable (private browsing, storage full, etc.)
      console.warn('Failed to load debug mode preference from localStorage:', error);
      return null;
    }
  }
  
  /**
   * Save debug mode preference to localStorage
   * 
   * Task 8.5: Store debug mode preference in localStorage
   * Requirements: 9.6
   * 
   * @param enabled - The debug mode state to save
   * @private
   */
  private saveDebugModePreference(enabled: boolean): void {
    try {
      localStorage.setItem(DEBUG_MODE_STORAGE_KEY, enabled.toString());
    } catch (error) {
      // localStorage might be unavailable (private browsing, storage full, etc.)
      // Graceful degradation - continue without saving preference
      console.warn('Failed to save debug mode preference to localStorage:', error);
    }
  }
  
  /**
   * Show a brief notification when debug mode is toggled
   * 
   * Provides visual feedback to the user when pressing 'D' key
   * 
   * @param enabled - The new debug mode state
   * @private
   */
  private showDebugModeNotification(enabled: boolean): void {
    // Draw notification on next frame
    const message = enabled ? 'Debug Mode: ON' : 'Debug Mode: OFF';
    const color = enabled ? '#00ff00' : '#ff0000';
    
    // Store notification state temporarily
    const notification = {
      message,
      color,
      startTime: performance.now(),
      duration: 1000 // Show for 1 second
    };
    
    // Add to current state for rendering
    this.currentState.debug = {
      ...this.currentState.debug,
      notification
    };
  }
  
  /**
   * Draw debug mode toggle notification
   * 
   * Shows a brief message in the center of the screen when debug mode is toggled
   * 
   * @private
   */
  private drawDebugModeNotification(): void {
    const notification = this.currentState.debug?.notification;
    
    if (!notification) {
      return;
    }
    
    const currentTime = performance.now();
    const elapsed = currentTime - notification.startTime;
    
    // Check if notification should still be visible
    if (elapsed > notification.duration) {
      // Clear notification from state
      if (this.currentState.debug) {
        delete this.currentState.debug.notification;
      }
      return;
    }
    
    // Calculate fade-out opacity (fade in last 200ms)
    const fadeOutStart = notification.duration - 200;
    let opacity = 1.0;
    if (elapsed > fadeOutStart) {
      opacity = 1.0 - ((elapsed - fadeOutStart) / 200);
    }
    
    this.ctx.save();
    
    // Draw semi-transparent background
    this.ctx.fillStyle = `rgba(0, 0, 0, ${0.7 * opacity})`;
    const padding = 20;
    const fontSize = 24;
    this.ctx.font = `bold ${fontSize}px monospace`;
    
    const textMetrics = this.ctx.measureText(notification.message);
    const textWidth = textMetrics.width;
    const textHeight = fontSize;
    
    const bgWidth = textWidth + padding * 2;
    const bgHeight = textHeight + padding * 2;
    const bgX = (this.width - bgWidth) / 2;
    const bgY = 100; // Position near top of screen
    
    this.ctx.fillRect(bgX, bgY, bgWidth, bgHeight);
    
    // Draw text
    this.ctx.fillStyle = notification.color;
    this.ctx.globalAlpha = opacity;
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    this.ctx.fillText(
      notification.message,
      this.width / 2,
      bgY + bgHeight / 2
    );
    
    this.ctx.restore();
  }
  
  /**
   * Get current FPS
   */
  public getFps(): number {
    return this.currentFps;
  }
  
  /**
   * Draw wand trail (Task 10.2)
   * 
   * **Validates: Requirements 5.3, 5.4**
   */
  private drawWandTrail(trail: TrailPoint[]): void {
    if (!trail || trail.length < 2) return;
    
    this.ctx.save();
    this.ctx.lineWidth = 3;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    
    // Draw trail as polyline with fade
    for (let i = 1; i < trail.length; i++) {
      const prev = trail[i - 1];
      const curr = trail[i];
      
      // Calculate alpha based on age (fade from 1.0 to 0.0 over 500ms)
      const alpha = Math.max(0, 1 - (curr.age / 500));
      
      // Convert normalized coordinates to pixels
      const prevPixel = this.normalizedToPixels(prev.x, prev.y);
      const currPixel = this.normalizedToPixels(curr.x, curr.y);
      
      // Golden/orange color for wand trail
      this.ctx.strokeStyle = `rgba(255, 215, 0, ${alpha})`;
      
      this.ctx.beginPath();
      this.ctx.moveTo(prevPixel.x, prevPixel.y);
      this.ctx.lineTo(currPixel.x, currPixel.y);
      this.ctx.stroke();
    }
    
    this.ctx.restore();
  }
  
  /**
   * Draw off-hand rune glow (Task 10.3)
   * 
   * **Validates: Requirement 4.4**
   */
  private drawOffHandRune(offHandState: OffHandState): void {
    // Only draw when READY_ARMED
    if (offHandState !== OffHandState.READY_ARMED) return;
    
    // Find off-hand wrist in current landmarks
    if (!this.currentState.landmarks || !this.currentState.baseline) return;
    
    const offHandWristIndex = this.currentState.baseline.wandHand === WandHand.LEFT 
      ? PoseLandmark.RIGHT_WRIST 
      : PoseLandmark.LEFT_WRIST;
    
    const offHandWrist = this.currentState.landmarks.points[offHandWristIndex];
    if (!offHandWrist || offHandWrist.visibility < this.visibilityThreshold) return;
    
    const pixel = this.normalizedToPixels(offHandWrist.x, offHandWrist.y);
    
    this.ctx.save();
    
    // Pulsing glow effect (animate between 0.7-1.0 alpha)
    const pulseAlpha = 0.7 + 0.3 * Math.sin(Date.now() / 300);
    
    // Draw glowing circle with blur
    this.ctx.shadowBlur = 30;
    this.ctx.shadowColor = `rgba(0, 191, 255, ${pulseAlpha})`;
    this.ctx.fillStyle = `rgba(0, 191, 255, ${pulseAlpha * 0.5})`;
    
    this.ctx.beginPath();
    this.ctx.arc(pixel.x, pixel.y, 40, 0, 2 * Math.PI);
    this.ctx.fill();
    
    // Inner bright circle
    this.ctx.shadowBlur = 10;
    this.ctx.fillStyle = `rgba(135, 206, 250, ${pulseAlpha})`;
    this.ctx.beginPath();
    this.ctx.arc(pixel.x, pixel.y, 20, 0, 2 * Math.PI);
    this.ctx.fill();
    
    this.ctx.restore();
  }
  
  /**
   * Draw spell result overlay (Task 10.4)
   * 
   * **Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5**
   */
  private drawSpellResult(spell: RecognizedSpell): void {
    this.ctx.save();
    
    const centerX = this.width / 2;
    const centerY = this.height / 3;
    
    // Spell name in smaller text for better screen visibility
    this.ctx.fillStyle = '#91e8ff';
    this.ctx.font = '700 20px Georgia, serif';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    
    // Add text shadow for visibility
    this.ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    this.ctx.shadowBlur = 10;
    
    this.ctx.fillText(spell.type, centerX, centerY);
    
    this.ctx.restore();
  }
  
  /**
   * Draw spell effects - delegates to enhanced spell effects for game mode
   * or simple placeholder for practice mode
   * **Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5, 16.1, 16.2, 16.3, 16.4**
   */
  private drawSpellEffect(spell: RecognizedSpell): void {
    // If in game mode with positions, use enhanced effects
    // Otherwise use simple placeholders (for practice mode)
    
    this.ctx.save();
    
    const centerX = this.width / 2;
    const centerY = this.height / 2;
    
    // Simple procedural effects (Stage 1 placeholders)
    switch (spell.type) {
      case SpellType.SHIELD:
        // Glowing circle outline around center
        this.ctx.strokeStyle = 'rgba(100, 149, 237, 0.6)';
        this.ctx.lineWidth = 5;
        this.ctx.shadowBlur = 20;
        this.ctx.shadowColor = 'rgba(100, 149, 237, 0.8)';
        this.ctx.beginPath();
        this.ctx.arc(centerX, centerY, 150, 0, 2 * Math.PI);
        this.ctx.stroke();
        break;
        
      case SpellType.LIGHTNING:
        // Zigzag lightning bolt
        this.ctx.strokeStyle = 'rgba(255, 255, 0, 0.8)';
        this.ctx.lineWidth = 4;
        this.ctx.shadowBlur = 15;
        this.ctx.shadowColor = 'rgba(255, 255, 0, 0.8)';
        
        this.ctx.beginPath();
        const startX = this.width * 0.2;
        const endX = this.width * 0.8;
        const midX1 = this.width * 0.4;
        const midX2 = this.width * 0.6;
        
        this.ctx.moveTo(startX, centerY);
        this.ctx.lineTo(midX1, centerY - 50);
        this.ctx.lineTo(midX1 + 20, centerY);
        this.ctx.lineTo(midX2, centerY + 50);
        this.ctx.lineTo(midX2 + 20, centerY);
        this.ctx.lineTo(endX, centerY);
        this.ctx.stroke();
        break;
        
      case SpellType.FIREBALL:
        // Orange/red circle projectile
        const gradient = this.ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, 60);
        gradient.addColorStop(0, 'rgba(255, 140, 0, 0.9)');
        gradient.addColorStop(0.5, 'rgba(255, 69, 0, 0.7)');
        gradient.addColorStop(1, 'rgba(255, 0, 0, 0.3)');
        
        this.ctx.fillStyle = gradient;
        this.ctx.shadowBlur = 30;
        this.ctx.shadowColor = 'rgba(255, 69, 0, 0.8)';
        this.ctx.beginPath();
        this.ctx.arc(centerX, centerY, 60, 0, 2 * Math.PI);
        this.ctx.fill();
        break;
        
      case SpellType.FROST:
        // Blue wave effect expanding outward
        this.ctx.strokeStyle = 'rgba(0, 191, 255, 0.6)';
        this.ctx.lineWidth = 3;
        this.ctx.shadowBlur = 20;
        this.ctx.shadowColor = 'rgba(0, 191, 255, 0.8)';
        
        // Draw multiple expanding circles
        for (let i = 0; i < 3; i++) {
          const radius = 80 + i * 40;
          this.ctx.beginPath();
          this.ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
          this.ctx.stroke();
        }
        break;
    }
    
    this.ctx.restore();
  }
  
  /**
   * Draw the complete haunted scene behind the duel.
   */
  public drawHauntedHouseBackground(): void {
    const image = this.art.background;

    if (image.complete && image.naturalWidth > 0) {
      // Every generated scene uses a 1600×900 viewBox.
      // Fit the whole image instead of cropping it like background-size: cover.
      const sceneWidth = 1600;
      const sceneHeight = 900;
      const scale = Math.min(this.width / sceneWidth, this.height / sceneHeight);
      const drawWidth = sceneWidth * scale;
      const drawHeight = sceneHeight * scale;
      const drawX = (this.width - drawWidth) / 2;
      const drawY = (this.height - drawHeight) / 2;

      this.ctx.fillStyle = '#070912';
      this.ctx.fillRect(0, 0, this.width, this.height);
      this.ctx.drawImage(image, drawX, drawY, drawWidth, drawHeight);
    } else {
      this.drawProceduralHauntedHall();
    }

    // A soft vignette keeps the action readable on bright screens.
    const vignette = this.ctx.createRadialGradient(
      this.width / 2,
      this.height * 0.5,
      this.height * 0.2,
      this.width / 2,
      this.height * 0.5,
      this.width * 0.72
    );
    vignette.addColorStop(0, 'rgba(5, 8, 18, 0)');
    vignette.addColorStop(0.72, 'rgba(5, 6, 14, 0.12)');
    vignette.addColorStop(1, 'rgba(2, 2, 8, 0.72)');
    this.ctx.fillStyle = vignette;
    this.ctx.fillRect(0, 0, this.width, this.height);
  }

  /**
   * Lightweight fallback shown while the SVG is loading.
   */
  private drawProceduralHauntedHall(): void {
    const wall = this.ctx.createLinearGradient(0, 0, 0, this.height);
    wall.addColorStop(0, '#11162a');
    wall.addColorStop(0.62, '#24172a');
    wall.addColorStop(1, '#09090f');
    this.ctx.fillStyle = wall;
    this.ctx.fillRect(0, 0, this.width, this.height);

    const centerX = this.width / 2;
    const floorY = this.height * 0.63;

    // Moonlit arched window.
    this.ctx.fillStyle = 'rgba(193, 220, 224, 0.75)';
    this.ctx.beginPath();
    this.ctx.arc(centerX, this.height * 0.27, this.height * 0.16, Math.PI, 0);
    this.ctx.lineTo(centerX + this.height * 0.16, floorY);
    this.ctx.lineTo(centerX - this.height * 0.16, floorY);
    this.ctx.closePath();
    this.ctx.fill();

    this.ctx.strokeStyle = '#4b4c62';
    this.ctx.lineWidth = Math.max(5, this.width * 0.008);
    this.ctx.stroke();
    this.ctx.beginPath();
    this.ctx.moveTo(centerX, this.height * 0.11);
    this.ctx.lineTo(centerX, floorY);
    this.ctx.moveTo(centerX - this.height * 0.15, this.height * 0.39);
    this.ctx.lineTo(centerX + this.height * 0.15, this.height * 0.39);
    this.ctx.stroke();

    // Stone floor and the red duel carpet.
    this.ctx.fillStyle = '#17121b';
    this.ctx.fillRect(0, floorY, this.width, this.height - floorY);
    this.ctx.fillStyle = '#481528';
    this.ctx.beginPath();
    this.ctx.moveTo(this.width * 0.42, floorY);
    this.ctx.lineTo(this.width * 0.58, floorY);
    this.ctx.lineTo(this.width * 0.7, this.height);
    this.ctx.lineTo(this.width * 0.3, this.height);
    this.ctx.closePath();
    this.ctx.fill();

    // Columns frame the combat area.
    const columnWidth = this.width * 0.065;
    this.ctx.fillStyle = '#302a39';
    this.ctx.fillRect(this.width * 0.05, this.height * 0.08, columnWidth, floorY);
    this.ctx.fillRect(this.width * 0.885, this.height * 0.08, columnWidth, floorY);
    this.ctx.fillStyle = '#55475a';
    this.ctx.fillRect(this.width * 0.035, this.height * 0.07, columnWidth * 1.45, this.height * 0.045);
    this.ctx.fillRect(this.width * 0.87, this.height * 0.07, columnWidth * 1.45, this.height * 0.045);
  }
  
  /**
   * Get canvas dimensions
   */
  public getDimensions(): { width: number; height: number } {
    // The canvas may have been hidden during construction.
    // Re-measure here because the main game draws through public methods.
    this.resizeCanvas();
    return {
      width: this.width,
      height: this.height
    };
  }

  /**
   * Draw game UI overlay (round timer, scores, combos)
   * **Validates: Requirements 18.6, 19.4**
   */
  public drawGameUI(gameState: RenderState['game']): void {
    if (!gameState) return;

    this.ctx.save();

    // Add text shadow for visibility
    this.ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    this.ctx.shadowBlur = 4;

    // Draw round timer at top center
    this.drawRoundTimer(gameState.roundTimer);

    // Draw scores and character names at top left and right
    this.drawScores(
      gameState.playerScore,
      gameState.aiScore,
      gameState.playerName,
      gameState.aiName
    );

    // Draw combos below scores
    this.drawCombos(gameState.playerCombo, gameState.aiCombo);

    // Draw health and mana bars
    this.drawHealthBars(gameState.playerHealth, gameState.aiHealth);
    this.drawManaBars(gameState.playerMana, gameState.aiMana);
    this.drawShieldCharges(
      gameState.playerShieldCharges ?? 0,
      gameState.aiShieldCharges ?? 0
    );

    this.ctx.restore();
  }

  /**
   * Draw round timer
   * **Validates: Requirement 18.6**
   */
  private drawRoundTimer(timer: string): void {
    const centerX = this.width / 2;
    const panelWidth = Math.min(104, this.width * 0.13);
    const panelX = centerX - panelWidth / 2;
    const panelY = 8;

    const panel = this.ctx.createLinearGradient(panelX, panelY, panelX, panelY + 46);
    panel.addColorStop(0, 'rgba(58, 43, 66, 0.94)');
    panel.addColorStop(1, 'rgba(15, 12, 24, 0.94)');
    this.ctx.fillStyle = panel;
    this.ctx.beginPath();
    this.ctx.roundRect(panelX, panelY, panelWidth, 46, 8);
    this.ctx.fill();
    this.ctx.strokeStyle = 'rgba(220, 184, 113, 0.72)';
    this.ctx.lineWidth = 2;
    this.ctx.stroke();

    this.ctx.fillStyle = '#cbb98d';
    this.ctx.font = '700 7px sans-serif';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'top';
    this.ctx.fillText('CURSED DUEL', centerX, panelY + 5);

    const timeParts = timer.split(':');
    const totalSeconds = parseInt(timeParts[0]) * 60 + parseInt(timeParts[1]);
    const isUrgent = totalSeconds <= 10 && totalSeconds > 0;
    const flash = Math.floor(Date.now() / 350) % 2 === 0;
    this.ctx.fillStyle = isUrgent && flash ? '#ff786e' : '#f4ead2';
    this.ctx.font = '700 20px Georgia, serif';
    this.ctx.fillText(timer, centerX, panelY + 17);
  }

  /**
   * Draw player and AI scores
   * **Validates: Requirement 19.4**
   */
  private drawScores(
    playerScore: number,
    aiScore: number,
    playerName: string = 'THE WAYFARER',
    aiName: string = 'THE WARDEN'
  ): void {
    this.ctx.textBaseline = 'top';

    this.ctx.fillStyle = '#91e8ff';
    this.ctx.font = '700 8px sans-serif';
    this.ctx.textAlign = 'left';
    this.ctx.fillText(playerName.toUpperCase(), 16, 9);
    this.ctx.fillStyle = '#f4ead2';
    this.ctx.font = '700 14px Georgia, serif';
    this.ctx.fillText(playerScore.toString().padStart(4, '0'), 16, 21);

    this.ctx.fillStyle = '#ff86c8';
    this.ctx.font = '700 8px sans-serif';
    this.ctx.textAlign = 'right';
    this.ctx.fillText(aiName.toUpperCase(), this.width - 16, 9);
    this.ctx.fillStyle = '#f4ead2';
    this.ctx.font = '700 14px Georgia, serif';
    this.ctx.fillText(aiScore.toString().padStart(4, '0'), this.width - 16, 21);
  }

  /**
   * Draw combo indicators
   * **Validates: Requirement 19.2**
   */
  private drawCombos(playerCombo: number, aiCombo: number): void {
    if (playerCombo === 0 && aiCombo === 0) return;

    this.ctx.font = '700 9px sans-serif';
    this.ctx.textBaseline = 'top';

    // Player combo (left)
    if (playerCombo > 0) {
      this.ctx.fillStyle = '#e2c68b';
      this.ctx.textAlign = 'left';
      this.ctx.fillText(`${playerCombo}x COMBO!`, 16, 64);
    }

    // AI combo (right)
    if (aiCombo > 0) {
      this.ctx.fillStyle = '#e2c68b';
      this.ctx.textAlign = 'right';
      this.ctx.fillText(`${aiCombo}x COMBO!`, this.width - 16, 64);
    }
  }

  /**
   * Draw health bars for both wizards
   * **Validates: Requirements 14.3, 14.4**
   */
  private drawHealthBars(playerHealth: number, aiHealth: number): void {
    const barWidth = Math.min(220, this.width * 0.24);
    const barHeight = 9;
    const y = 39;

    // Player health bar (left)
    this.drawBar(
      16,
      y,
      barWidth,
      barHeight,
      playerHealth,
      100,
      this.getHealthColor(playerHealth),
      'HP'
    );

    // AI health bar (right)
    this.drawBar(
      this.width - 16 - barWidth,
      y,
      barWidth,
      barHeight,
      aiHealth,
      100,
      this.getHealthColor(aiHealth),
      'HP'
    );
  }

  /**
   * Draw mana bars for both wizards
   * **Validates: Requirements 14.5, 14.6**
   */
  private drawManaBars(playerMana: number, aiMana: number): void {
    const barWidth = Math.min(220, this.width * 0.24);
    const barHeight = 6;
    const y = 52;

    // Player mana bar (left)
    this.drawBar(
      16,
      y,
      barWidth,
      barHeight,
      playerMana,
      100,
      '#6d8fe8',
      'MP'
    );

    // AI mana bar (right)
    this.drawBar(
      this.width - 16 - barWidth,
      y,
      barWidth,
      barHeight,
      aiMana,
      100,
      '#6d8fe8',
      'MP'
    );
  }

  private drawShieldCharges(playerCharges: number, aiCharges: number): void {
    const drawCharges = (charges: number, startX: number, direction: 1 | -1) => {
      for (let index = 0; index < charges; index++) {
        const x = startX + direction * index * 10;
        this.ctx.fillStyle = '#91e8ff';
        this.ctx.strokeStyle = 'rgba(244, 234, 210, 0.8)';
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        this.ctx.arc(x, 66, 3, 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.stroke();
      }
    };

    drawCharges(playerCharges, 20, 1);
    drawCharges(aiCharges, this.width - 20, -1);
  }

  /**
   * Draw a resource bar with label
   */
  private drawBar(
    x: number,
    y: number,
    width: number,
    height: number,
    value: number,
    maxValue: number,
    color: string,
    label: string
  ): void {
    const clampedValue = Math.max(0, Math.min(maxValue, value));
    const fillWidth = (clampedValue / maxValue) * width;

    this.ctx.fillStyle = 'rgba(7, 6, 13, 0.84)';
    this.ctx.fillRect(x, y, width, height);

    if (fillWidth > 0) {
      const fill = this.ctx.createLinearGradient(x, y, x, y + height);
      fill.addColorStop(0, color);
      fill.addColorStop(1, 'rgba(20, 13, 30, 0.9)');
      this.ctx.fillStyle = fill;
      this.ctx.fillRect(x, y, fillWidth, height);
    }

    this.ctx.strokeStyle = 'rgba(226, 198, 139, 0.76)';
    this.ctx.lineWidth = 1;
    this.ctx.strokeRect(x, y, width, height);

    this.ctx.fillStyle = '#fff7e6';
    const labelSize = Math.max(6, Math.min(8, height - 1));
    this.ctx.font = `700 ${labelSize}px sans-serif`;
    this.ctx.textAlign = 'left';
    this.ctx.textBaseline = 'middle';
    this.ctx.fillText(`${label} ${Math.floor(clampedValue)}`, x + 4, y + height / 2);
  }

  /**
   * Get health bar color based on health percentage
   */
  private getHealthColor(health: number): string {
    if (health > 60) {
      return '#54d6a1';
    } else if (health > 30) {
      return '#e4b85f';
    } else {
      return '#e65d68';
    }
  }

  /**
   * Draw illustrated wizard characters (Task 17.1)
   * **Validates: Requirements 13.1, 13.2, 13.3, 13.4**
   */
  public drawWizards(gameState: RenderState['game']): void {
    if (!gameState) return;

    this.ctx.save();

    const playerStunned = gameState.playerStatus === 'stunned';
    const aiStunned = gameState.aiStatus === 'stunned';
    if ((playerStunned && !this.playerWasStunned) || (aiStunned && !this.aiWasStunned)) {
      this.triggerScreenShake();
    }
    this.playerWasStunned = playerStunned;
    this.aiWasStunned = aiStunned;

    // Player wizard on left side
    const playerX = this.width * 0.22;
    const playerY = this.height * 0.84;
    this.drawIllustratedWizard(
      playerX,
      playerY,
      'player',
      gameState.playerCasting,
      gameState.playerShield,
      gameState.playerStatus ?? null,
      gameState.playerCharacter ?? null
    );

    // AI wizard on right side
    const aiX = this.width * 0.78;
    const aiY = this.height * 0.84;
    this.drawIllustratedWizard(
      aiX,
      aiY,
      'ai',
      gameState.aiCasting,
      gameState.aiShield,
      gameState.aiStatus ?? null,
      gameState.aiCharacter ?? null
    );

    // Draw a small chat popover in the AI's top-right HUD area.
    if (gameState.tauntText) {
      if (gameState.tauntText !== this.lastTauntText) {
        this.lastTauntText = gameState.tauntText;
        this.tauntAnimationStartedAt = performance.now();
      }

      const popupProgress = Math.min(1, (performance.now() - this.tauntAnimationStartedAt) / 220);
      this.drawTauntBubble(gameState.tauntText, popupProgress);
    } else {
      this.lastTauntText = null;
    }

    this.ctx.restore();
  }

  /**
   * Draw one generated wizard sprite with a painted fallback.
   * Casting swaps the pose while keeping the same game state.
   */
  private drawIllustratedWizard(
    x: number,
    y: number,
    wizard: 'player' | 'ai',
    casting: SpellType | null,
    hasShield: boolean,
    status: WizardStatusEffect | null,
    characterId: CharacterId | null
  ): void {
    this.ctx.save();

    if (status === 'stunned') {
      x += Math.sin(Date.now() / 28) * 3;
      y += Math.cos(Date.now() / 37) * 1.5;
    }

    const bob = status === 'frozen'
      ? 0
      : Math.sin(Date.now() / 430 + (wizard === 'ai' ? Math.PI : 0)) * 3;
    const effectiveCasting = status ? null : casting;
    const spriteHeight = Math.min(this.height * 0.58, 470);
    const characterImage = characterId
      ? this.getCharacterArt(characterId, effectiveCasting !== null)
      : null;
    const image = characterImage ?? (wizard === 'player'
      ? (effectiveCasting ? this.art.playerCast : this.art.playerIdle)
      : (effectiveCasting ? this.art.aiCast : this.art.aiIdle));
    const fallbackRatio = characterImage ? 360 / 520 : (effectiveCasting ? 430 / 520 : 360 / 520);
    const aspect = image.naturalWidth > 0 ? image.naturalWidth / image.naturalHeight : fallbackRatio;
    const spriteWidth = spriteHeight * aspect;
    const drawX = x - spriteWidth / 2;
    const drawY = y - spriteHeight + bob;

    // Grounding shadow.
    const shadow = this.ctx.createRadialGradient(x, y - 5, 4, x, y - 5, spriteWidth * 0.46);
    shadow.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
    shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    this.ctx.fillStyle = shadow;
    this.ctx.beginPath();
    this.ctx.arc(x, y - 5, spriteWidth * 0.46, 0, Math.PI * 2);
    this.ctx.fill();

    if (image.complete && image.naturalWidth > 0) {
      if (status === 'frozen') {
        this.ctx.filter = 'grayscale(0.25) hue-rotate(145deg) saturate(1.8) brightness(1.12)';
      }
      if (characterImage && wizard === 'ai') {
        this.ctx.save();
        this.ctx.translate(x * 2, 0);
        this.ctx.scale(-1, 1);
        this.ctx.drawImage(image, drawX, drawY, spriteWidth, spriteHeight);
        this.ctx.restore();
      } else {
        this.ctx.drawImage(image, drawX, drawY, spriteWidth, spriteHeight);
      }
      this.ctx.filter = 'none';
    } else {
      this.drawPaintedWizardFallback(x, y + bob, wizard, effectiveCasting, spriteHeight);
    }

    if (effectiveCasting) {
      const handX = wizard === 'player' ? x + spriteWidth * 0.47 : x - spriteWidth * 0.47;
      const handY = drawY + spriteHeight * 0.2;
      this.drawWandGlow(handX, handY, effectiveCasting);
    }

    if (status) {
      this.drawWizardStatusEffect(status, x, drawY, spriteWidth, spriteHeight);
    }

    if (hasShield) {
      const shieldColor = wizard === 'player' ? '91, 218, 255' : '255, 93, 195';
      const pulse = 0.96 + Math.sin(Date.now() / 180) * 0.04;
      const radius = spriteWidth * 0.48 * pulse;
      this.ctx.strokeStyle = `rgba(${shieldColor}, 0.76)`;
      this.ctx.lineWidth = Math.max(3, this.width * 0.0035);
      this.ctx.shadowBlur = 24;
      this.ctx.shadowColor = `rgba(${shieldColor}, 0.9)`;
      this.ctx.beginPath();
      this.ctx.arc(x, drawY + spriteHeight * 0.5, radius, 0, Math.PI * 2);
      this.ctx.stroke();

      this.ctx.globalAlpha = 0.55;
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2 + Date.now() / 1800;
        this.ctx.beginPath();
        this.ctx.arc(
          x + Math.cos(angle) * radius,
          drawY + spriteHeight * 0.5 + Math.sin(angle) * radius,
          3,
          0,
          Math.PI * 2
        );
        this.ctx.fillStyle = `rgba(${shieldColor}, 0.9)`;
        this.ctx.fill();
      }
    }

    this.ctx.restore();
  }

  private triggerScreenShake(): void {
    this.canvas.classList.remove('screen-shake');
    // Restart the CSS animation for each new Lightning impact.
    void this.canvas.offsetWidth;
    this.canvas.classList.add('screen-shake');
    window.setTimeout(() => this.canvas.classList.remove('screen-shake'), 300);
  }

  private drawWizardStatusEffect(
    status: WizardStatusEffect,
    x: number,
    y: number,
    width: number,
    height: number
  ): void {
    this.ctx.save();
    const now = Date.now();
    const centerY = y + height * 0.5;

    if (status === 'stunned') {
      this.ctx.strokeStyle = '#fff36d';
      this.ctx.lineWidth = 2;
      this.ctx.shadowBlur = 8;
      this.ctx.shadowColor = '#ffe95a';
      for (let i = 0; i < 2; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const startX = x + side * width * (0.34 + i * 0.04);
        const startY = y + height * (0.18 + i * 0.22);
        this.ctx.beginPath();
        this.ctx.moveTo(startX, startY);
        this.ctx.lineTo(startX - side * 7, startY + 9);
        this.ctx.lineTo(startX + side * 2, startY + 16);
        this.ctx.lineTo(startX - side * 6, startY + 27);
        this.ctx.stroke();
      }
    }

    if (status === 'frozen') {
      this.ctx.fillStyle = 'rgba(90, 210, 255, 0.1)';
      this.ctx.strokeStyle = 'rgba(181, 240, 255, 0.68)';
      this.ctx.lineWidth = 2;
      this.ctx.shadowBlur = 8;
      this.ctx.shadowColor = 'rgba(91, 217, 255, 0.8)';
      this.ctx.beginPath();
      this.ctx.arc(x, centerY, width * 0.48, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.stroke();

      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2;
        const shardX = x + Math.cos(angle) * width * 0.46;
        const shardY = centerY + Math.sin(angle) * width * 0.46;
        this.ctx.save();
        this.ctx.translate(shardX, shardY);
        this.ctx.rotate(angle + Math.PI / 2);
        this.ctx.fillStyle = 'rgba(190, 245, 255, 0.88)';
        this.ctx.beginPath();
        this.ctx.moveTo(0, -7);
        this.ctx.lineTo(4, 5);
        this.ctx.lineTo(-4, 5);
        this.ctx.closePath();
        this.ctx.fill();
        this.ctx.restore();
      }
    }

    if (status === 'burning') {
      this.ctx.shadowBlur = 9;
      this.ctx.shadowColor = 'rgba(255, 91, 38, 0.68)';
      for (let i = 0; i < 5; i++) {
        const phase = now / 110 + i * 0.8;
        const flameX = x - width * 0.34 + (i / 4) * width * 0.68;
        const baseY = y + height * (0.88 - (i % 2) * 0.2);
        const flameHeight = 14 + Math.sin(phase) * 4;
        const flame = this.ctx.createLinearGradient(flameX, baseY, flameX, baseY - flameHeight);
        flame.addColorStop(0, 'rgba(255, 54, 24, 0.92)');
        flame.addColorStop(0.55, 'rgba(255, 153, 43, 0.9)');
        flame.addColorStop(1, 'rgba(255, 232, 122, 0.18)');
        this.ctx.fillStyle = flame;
        this.ctx.beginPath();
        this.ctx.moveTo(flameX - 5, baseY);
        this.ctx.quadraticCurveTo(flameX - 7, baseY - flameHeight * 0.5, flameX, baseY - flameHeight);
        this.ctx.quadraticCurveTo(flameX + 7, baseY - flameHeight * 0.45, flameX + 5, baseY);
        this.ctx.closePath();
        this.ctx.fill();
      }
    }

    this.ctx.restore();
  }

  /**
   * Canvas fallback used before image decoding completes.
   */
  private drawPaintedWizardFallback(
    x: number,
    y: number,
    wizard: 'player' | 'ai',
    casting: SpellType | null,
    height: number
  ): void {
    const scale = height / 520;
    const robe = wizard === 'player' ? '#214f80' : '#5d254f';
    const robeDark = wizard === 'player' ? '#0b183d' : '#1d0d2f';
    const glow = wizard === 'player' ? '#72e7ff' : '#ff69c9';

    this.ctx.save();
    this.ctx.translate(x, y - height);
    this.ctx.scale(scale, scale);

    // Cloak and shoulders.
    this.ctx.fillStyle = robeDark;
    this.ctx.beginPath();
    this.ctx.moveTo(180, 215);
    this.ctx.lineTo(92, 474);
    this.ctx.lineTo(268, 474);
    this.ctx.closePath();
    this.ctx.fill();
    this.ctx.strokeStyle = '#090713';
    this.ctx.lineWidth = 9;
    this.ctx.stroke();

    this.ctx.fillStyle = robe;
    this.ctx.beginPath();
    this.ctx.moveTo(180, 224);
    this.ctx.lineTo(120, 442);
    this.ctx.lineTo(240, 442);
    this.ctx.closePath();
    this.ctx.fill();

    // Head, beard, and hat.
    this.ctx.fillStyle = wizard === 'player' ? '#c99875' : '#92706a';
    this.ctx.beginPath();
    this.ctx.arc(180, 185, 38, 0, Math.PI * 2);
    this.ctx.fill();
    this.ctx.fillStyle = wizard === 'player' ? '#d5d6d2' : '#68616f';
    this.ctx.beginPath();
    this.ctx.moveTo(148, 202);
    this.ctx.lineTo(180, 285);
    this.ctx.lineTo(214, 202);
    this.ctx.closePath();
    this.ctx.fill();

    this.ctx.fillStyle = robe;
    this.ctx.beginPath();
    this.ctx.moveTo(105, 161);
    this.ctx.lineTo(258, 161);
    this.ctx.lineTo(214, 135);
    this.ctx.lineTo(204, 26);
    this.ctx.lineTo(132, 145);
    this.ctx.closePath();
    this.ctx.fill();
    this.ctx.strokeStyle = '#0b0815';
    this.ctx.stroke();

    // A clear casting silhouette replaces the old line arms.
    this.ctx.strokeStyle = robe;
    this.ctx.lineWidth = 34;
    this.ctx.lineCap = 'round';
    this.ctx.beginPath();
    if (casting) {
      const direction = wizard === 'player' ? 1 : -1;
      this.ctx.moveTo(180 + direction * 28, 250);
      this.ctx.lineTo(180 + direction * 105, 190);
      this.ctx.lineTo(180 + direction * 150, 115);
    } else {
      this.ctx.moveTo(150, 248);
      this.ctx.lineTo(108, 350);
      this.ctx.moveTo(210, 248);
      this.ctx.lineTo(252, 350);
    }
    this.ctx.stroke();

    this.ctx.shadowBlur = 20;
    this.ctx.shadowColor = glow;
    this.ctx.fillStyle = glow;
    this.ctx.beginPath();
    this.ctx.arc(180, 166, 9, 0, Math.PI * 2);
    this.ctx.fill();
    this.ctx.restore();
  }

  /**
   * Draw wand glow at hand position
   */
  private drawWandGlow(x: number, y: number, spellType: SpellType): void {
    this.ctx.save();

    // Color based on spell type
    let glowColor: string;
    switch (spellType) {
      case SpellType.SHIELD:
        glowColor = 'rgba(100, 149, 237, 0.8)';
        break;
      case SpellType.LIGHTNING:
        glowColor = 'rgba(255, 255, 0, 0.8)';
        break;
      case SpellType.FIREBALL:
        glowColor = 'rgba(255, 100, 50, 0.8)';
        break;
      case SpellType.FROST:
        glowColor = 'rgba(100, 200, 255, 0.8)';
        break;
    }

    this.ctx.shadowBlur = 20;
    this.ctx.shadowColor = glowColor;
    this.ctx.fillStyle = glowColor;
    this.ctx.beginPath();
    this.ctx.arc(x, y, 15, 0, 2 * Math.PI);
    this.ctx.fill();

    this.ctx.restore();
  }

  /**
   * Draw a compact taunt in the AI's top-right HUD area (Task 17.3)
   * **Validates: Requirement 19.4**
   */
  private drawTauntBubble(text: string, animationProgress: number): void {
    this.ctx.save();

    const eased = 1 - Math.pow(1 - animationProgress, 3);
    const popupScale = 0.78 + eased * 0.22;
    const popupOriginX = this.width - 14;
    const popupOriginY = 74;
    this.ctx.globalAlpha = eased;
    this.ctx.translate(popupOriginX, popupOriginY);
    this.ctx.scale(popupScale, popupScale);
    this.ctx.translate(-popupOriginX, -popupOriginY);

    this.ctx.font = '700 5px sans-serif';
    const maxTextWidth = Math.min(58, this.width * 0.075);
    const words = text.trim().split(/\s+/);
    const lines: string[] = [];
    let line = '';

    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && this.ctx.measureText(candidate).width > maxTextWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);

    const lineHeight = 6.5;
    const horizontalPadding = 4;
    const bubbleWidth = Math.min(
      maxTextWidth + horizontalPadding * 2,
      Math.max(32, ...lines.map(value => this.ctx.measureText(value).width + horizontalPadding * 2))
    );
    const bubbleHeight = Math.max(12, lines.length * lineHeight + 6);
    const bubbleX = this.width - bubbleWidth - 14;
    const bubbleY = 72 + (1 - eased) * 4;

    this.ctx.shadowColor = 'rgba(5, 32, 72, 0.4)';
    this.ctx.shadowBlur = 5;
    this.ctx.shadowOffsetY = 2;
    this.ctx.fillStyle = 'rgba(30, 116, 205, 0.96)';
    this.ctx.strokeStyle = 'rgba(174, 224, 255, 0.9)';
    this.ctx.lineWidth = 0.75;
    this.ctx.beginPath();
    this.ctx.roundRect(bubbleX, bubbleY, bubbleWidth, bubbleHeight, 3);
    this.ctx.fill();
    this.ctx.stroke();

    this.ctx.shadowBlur = 0;
    this.ctx.fillStyle = '#ffffff';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    lines.forEach((value, index) => {
      this.ctx.fillText(
        value,
        bubbleX + bubbleWidth / 2,
        bubbleY + 3 + lineHeight / 2 + index * lineHeight
      );
    });

    this.ctx.restore();
  }

  /**
   * Draw enhanced spell effects (Task 17.4)
   * Replaces placeholder Stage 1 effects with full animations
   * **Validates: Requirements 16.1, 16.2, 16.3, 16.4**
   */
  public drawEnhancedSpellEffect(
    spellType: SpellType,
    sourceX: number,
    sourceY: number,
    targetX: number,
    targetY: number,
    progress: number,
    effectScale: number = 1
  ): void {
    this.ctx.save();

    switch (spellType) {
      case SpellType.SHIELD:
        this.drawShieldEffect(sourceX, sourceY, progress, effectScale);
        break;
      case SpellType.LIGHTNING:
        this.drawLightningEffect(sourceX, sourceY, targetX, targetY, progress, effectScale);
        break;
      case SpellType.FIREBALL:
        this.drawFireballEffect(sourceX, sourceY, targetX, targetY, progress, effectScale);
        break;
      case SpellType.FROST:
        this.drawFrostEffect(sourceX, sourceY, targetX, targetY, progress, effectScale);
        break;
    }

    this.ctx.restore();
  }

  /**
   * Draw shield spell effect with particles
   * **Validates: Requirement 16.1**
   */
  private drawShieldEffect(
    x: number,
    y: number,
    progress: number,
    effectScale: number
  ): void {
    // Growing shield with particles
    const radius = 60 * progress * effectScale;
    const alpha = Math.max(0, 1 - progress * 0.5);

    // Outer glow
    this.ctx.strokeStyle = `rgba(100, 149, 237, ${alpha * 0.6})`;
    this.ctx.lineWidth = 5;
    this.ctx.shadowBlur = 25;
    this.ctx.shadowColor = `rgba(100, 149, 237, ${alpha})`;
    this.ctx.beginPath();
    this.ctx.arc(x, y, radius, 0, 2 * Math.PI);
    this.ctx.stroke();

    // Inner bright circle
    this.ctx.strokeStyle = `rgba(135, 206, 250, ${alpha * 0.8})`;
    this.ctx.lineWidth = 3;
    this.ctx.beginPath();
    this.ctx.arc(x, y, radius * 0.7, 0, 2 * Math.PI);
    this.ctx.stroke();

    // Particles
    const particleCount = 12;
    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 2 + progress * Math.PI;
      const particleX = x + Math.cos(angle) * radius;
      const particleY = y + Math.sin(angle) * radius;

      this.ctx.fillStyle = `rgba(135, 206, 250, ${alpha})`;
      this.ctx.beginPath();
      this.ctx.arc(particleX, particleY, 3, 0, 2 * Math.PI);
      this.ctx.fill();
    }

    this.ctx.shadowBlur = 0;
  }

  /**
   * Draw lightning spell effect with flash
   * **Validates: Requirement 16.2**
   */
  private drawLightningEffect(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    progress: number,
    effectScale: number
  ): void {
    if (progress > 1) progress = 1;

    // Flash effect at start
    if (progress < 0.3) {
      const flashAlpha = (0.3 - progress) / 0.3;
      this.ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha * 0.3})`;
      this.ctx.fillRect(0, 0, this.width, this.height);
    }

    // Animated lightning bolt
    const alpha = progress < 0.5 ? 1 : (1 - (progress - 0.5) * 2);
    
    this.ctx.strokeStyle = `rgba(255, 255, 100, ${alpha})`;
    this.ctx.lineWidth = 6 * effectScale;
    this.ctx.shadowBlur = 20 * effectScale;
    this.ctx.shadowColor = `rgba(255, 255, 100, ${alpha})`;
    this.ctx.lineCap = 'round';

    // Create jagged lightning path
    const segments = 8;
    const dx = (x2 - x1) / segments;
    const dy = (y2 - y1) / segments;

    this.ctx.beginPath();
    this.ctx.moveTo(x1, y1);

    for (let i = 1; i < segments; i++) {
      const jitterX = (Math.random() - 0.5) * 40;
      const jitterY = (Math.random() - 0.5) * 40;
      this.ctx.lineTo(x1 + dx * i + jitterX, y1 + dy * i + jitterY);
    }

    this.ctx.lineTo(x2, y2);
    this.ctx.stroke();

    // Secondary thinner bolt
    this.ctx.lineWidth = 2 * effectScale;
    this.ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
    this.ctx.stroke();

    this.ctx.shadowBlur = 0;
  }

  /**
   * Draw fireball spell effect with trail and impact
   * **Validates: Requirement 16.3**
   */
  private drawFireballEffect(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    progress: number,
    effectScale: number
  ): void {
    if (progress > 1) progress = 1;

    // Projectile position
    const currentX = x1 + (x2 - x1) * progress;
    const currentY = y1 + (y2 - y1) * progress;

    // Trail effect
    const trailLength = 5;
    for (let i = 0; i < trailLength; i++) {
      const trailProgress = progress - (i * 0.05);
      if (trailProgress < 0) continue;

      const trailX = x1 + (x2 - x1) * trailProgress;
      const trailY = y1 + (y2 - y1) * trailProgress;
      const trailAlpha = (1 - i / trailLength) * 0.6;

      const gradient = this.ctx.createRadialGradient(
        trailX, trailY, 0,
        trailX, trailY, (30 - i * 5) * effectScale
      );
      gradient.addColorStop(0, `rgba(255, 140, 0, ${trailAlpha})`);
      gradient.addColorStop(0.5, `rgba(255, 69, 0, ${trailAlpha * 0.5})`);
      gradient.addColorStop(1, `rgba(255, 0, 0, 0)`);

      this.ctx.fillStyle = gradient;
      this.ctx.beginPath();
      this.ctx.arc(trailX, trailY, (30 - i * 5) * effectScale, 0, 2 * Math.PI);
      this.ctx.fill();
    }

    // Main fireball
    const gradient = this.ctx.createRadialGradient(
      currentX, currentY, 0,
      currentX, currentY, 40 * effectScale
    );
    gradient.addColorStop(0, 'rgba(255, 255, 200, 0.9)');
    gradient.addColorStop(0.3, 'rgba(255, 140, 0, 0.9)');
    gradient.addColorStop(0.6, 'rgba(255, 69, 0, 0.7)');
    gradient.addColorStop(1, 'rgba(255, 0, 0, 0.2)');

    this.ctx.fillStyle = gradient;
    this.ctx.shadowBlur = 30 * effectScale;
    this.ctx.shadowColor = 'rgba(255, 69, 0, 0.8)';
    this.ctx.beginPath();
    this.ctx.arc(currentX, currentY, 40 * effectScale, 0, 2 * Math.PI);
    this.ctx.fill();

    // Impact effect at target
    if (progress > 0.9) {
      const impactProgress = (progress - 0.9) / 0.1;
      const impactRadius = 60 * impactProgress * effectScale;
      const impactAlpha = 1 - impactProgress;

      this.ctx.strokeStyle = `rgba(255, 100, 0, ${impactAlpha})`;
      this.ctx.lineWidth = 4;
      this.ctx.beginPath();
      this.ctx.arc(x2, y2, impactRadius, 0, 2 * Math.PI);
      this.ctx.stroke();
    }

    this.ctx.shadowBlur = 0;
  }

  /**
   * Draw frost spell effect with expanding ice particles
   * **Validates: Requirement 16.4**
   */
  private drawFrostEffect(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    progress: number,
    effectScale: number
  ): void {
    if (progress > 1) progress = 1;

    const centerX = (x1 + x2) / 2;
    const centerY = (y1 + y2) / 2;
    const maxRadius = Math.abs(x2 - x1) / 2 * effectScale;

    // Expanding frost waves
    const waveCount = 3;
    for (let i = 0; i < waveCount; i++) {
      const waveProgress = Math.max(0, progress - i * 0.15);
      const radius = maxRadius * waveProgress;
      const alpha = Math.max(0, 1 - waveProgress);

      this.ctx.strokeStyle = `rgba(0, 191, 255, ${alpha * 0.6})`;
      this.ctx.lineWidth = 4;
      this.ctx.shadowBlur = 20;
      this.ctx.shadowColor = `rgba(0, 191, 255, ${alpha})`;
      this.ctx.beginPath();
      this.ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
      this.ctx.stroke();
    }

    // Ice particles
    const particleCount = 20;
    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 2;
      const distance = maxRadius * progress;
      const particleX = centerX + Math.cos(angle) * distance;
      const particleY = centerY + Math.sin(angle) * distance;
      const particleAlpha = Math.max(0, 1 - progress);

      // Ice crystal shape
      this.ctx.fillStyle = `rgba(135, 206, 250, ${particleAlpha})`;
      this.ctx.save();
      this.ctx.translate(particleX, particleY);
      this.ctx.rotate(angle);
      this.ctx.beginPath();
      this.ctx.moveTo(0, -6);
      this.ctx.lineTo(2, 0);
      this.ctx.lineTo(0, 6);
      this.ctx.lineTo(-2, 0);
      this.ctx.closePath();
      this.ctx.fill();
      this.ctx.restore();
    }

    this.ctx.shadowBlur = 0;
  }
  
  /**
   * Clean up resources
   */
  public dispose(): void {
    this.stop();
    window.removeEventListener('resize', () => this.resizeCanvas());
  }
}
