/**
 * Spell Duel - Main Entry Point
 * 
 * Browser-based wizard duel game controlled through webcam pose detection.
 * For the Kiroween 2026 hackathon.
 * 
 * **Validates: Requirements 1.1, 2.1, 4.1, 9.1**
 */

import { PoseDetector } from './components/PoseDetector';
import { Calibrator, CalibrationState } from './components/Calibrator';
import { CalibrationUI } from './components/CalibrationUI';
import { Renderer } from './components/Renderer';
import { ThresholdTuningUI } from './components/ThresholdTuningUI';
import { StrokeCapture } from './components/StrokeCapture';
import { GestureRecognizer } from './components/GestureRecognizer';
import { GameEngine, GameState, MatchState, WizardStatusEffect } from './components/GameEngine';
import { SpellSystem } from './components/SpellSystem';
import { AIWizard } from './components/AIWizard';
import { AudioManager } from './components/AudioManager';
import {
  ChallengeResponse,
  DuelChallenge,
  MatchEvent,
  MultiplayerService,
  OnlineGuest
} from './components/MultiplayerService';
import { HauntedScene, pickRandomHauntedScene } from './config/hauntedScenes';
import {
  CHARACTER_ROSTER,
  CharacterId,
  getCharacterDefinition,
  pickAICharacter
} from './config/characters';
import { Landmarks, BaselineData, MoveType, DetectedMove, RecognizedSpell, OffHandState, WandHand, Stroke, SpellType } from './types';

/**
 * Application state enumeration
 */
export enum AppState {
  NOT_STARTED = 'not_started',
  INITIALIZING = 'initializing',
  CALIBRATING = 'calibrating',
  PRACTICING = 'practicing',
  ACTIVE = 'active',
  ERROR = 'error',
  PAUSED = 'paused'
}

interface OnlineMatchSession {
  matchId: string;
  isHost: boolean;
  opponent: OnlineGuest;
  localCharacter: CharacterId | null;
  remoteCharacter: CharacterId | null;
  stateBroadcastTimer: number;
}

/**
 * Main application class coordinating all Stage 1 components
 * 
 * Manages the lifecycle of:
 * - PoseDetector: Webcam input and MediaPipe pose processing
 * - Calibrator: Baseline pose recording
 * - MoveRecognizer: Move detection from poses
 * - Renderer: Debug overlay visualization
 * 
 * **Validates: Requirements 1.1, 2.1, 4.1, 9.1**
 */
export class Application {
  // Component instances
  private poseDetector: PoseDetector;
  private calibrator: Calibrator;
  private calibrationUI: CalibrationUI;
  private strokeCapture: StrokeCapture | null = null;
  private gestureRecognizer: GestureRecognizer | null = null;
  private renderer: Renderer;
  private audioManager: AudioManager;
  private tuningUI: ThresholdTuningUI | null = null;
  
  // Stage 2 components
  private gameEngine: GameEngine | null = null;
  private spellSystem: SpellSystem | null = null;
  private aiWizard: AIWizard | null = null;
  private lastPlayerAudioStatus: WizardStatusEffect | null = null;
  private lastAIAudioStatus: WizardStatusEffect | null = null;
  
  // State management
  private state: AppState = AppState.NOT_STARTED;
  private isRunning: boolean = false;
  private calibrationCompleted: boolean = false;
  private animationFrameId: number | null = null;
  
  // Pose data
  private currentLandmarks: Landmarks | null = null;
  private previousLandmarks: Landmarks | null = null;
  private baseline: BaselineData | null = null;
  
  // Spell casting state
  private lastRecognizedSpell: RecognizedSpell | null = null;
  private spellDisplayTimer: number = 0;
  private readonly SPELL_DISPLAY_DURATION = 2000; // 2 seconds
  
  // SKIP-CALIBRATION: Hardcoded wand hands
  private readonly WAND_HAND = WandHand.RIGHT;
  private readonly OFF_HAND = WandHand.LEFT;
  private offHandArmed: boolean = false;
  private currentTrail: { x: number; y: number }[] = [];
  private spellOverlay: HTMLDivElement | null = null;
  
  // Practice mode
  private isPracticeMode: boolean = false;
  private practiceSpells: SpellType[] = [SpellType.SHIELD, SpellType.FIREBALL, SpellType.FROST, SpellType.LIGHTNING];
  private currentPracticeIndex: number = 0;
  private practiceOverlay: HTMLDivElement | null = null;
  private practicePhase: 'demonstration' | 'practice' = 'demonstration';
  private demonstrationAnimationId: number | null = null;
  private readonly PRACTICE_STORAGE_KEY = 'spell_duel_practice_completed';
  
  // Stage 2 game state
  private inGameplayMode: boolean = false;
  private currentScene: HauntedScene = pickRandomHauntedScene();
  private playerCharacter: CharacterId | null = null;
  private aiCharacter: CharacterId | null = null;
  private characterSelectionOverlay: HTMLDivElement | null = null;
  private roundEndShown: boolean = false;

  // Anonymous Supabase multiplayer
  private multiplayer: MultiplayerService | null = null;
  private onlinePlayers: OnlineGuest[] = [];
  private onlineMatch: OnlineMatchSession | null = null;
  private pendingChallenge: DuelChallenge | null = null;
  private challengeOverlay: HTMLDivElement | null = null;
  private onlineCharacterOverlay: HTMLDivElement | null = null;
  private onlineCharacterStartPending: boolean = false;
  private onlineCastPending: boolean = false;
  private networkPlayerCast: SpellType | null = null;
  private networkAICast: SpellType | null = null;
  private magicLoadingOverlay: HTMLDivElement | null = null;
  private magicLoadingTimer: number | null = null;
  
  // Timing
  private lastFrameTime: number = 0;
  private targetFps: number = 30;
  private frameInterval: number = 1000 / this.targetFps;
  
  // FPS tracking for mobile optimization
  private fpsHistory: number[] = [];
  private readonly FPS_HISTORY_SIZE = 30; // Track last 30 frames
  private currentFps: number = 0;
  private readonly MIN_FPS_THRESHOLD = 20; // Below this, we start frame skipping
  private readonly LOW_FPS_WARNING_DURATION = 3000; // 3 seconds of low FPS triggers warning
  private lowFpsStartTime: number | null = null;
  private frameSkipCounter: number = 0;
  private readonly FRAME_SKIP_RATIO = 2; // Process every 2nd frame when FPS is low
  
  // DOM elements
  private canvas: HTMLCanvasElement;
  private startBtn: HTMLButtonElement;
  private practiceBtn: HTMLButtonElement;
  private loadingScreen: HTMLDivElement;
  private onlinePlayerList: HTMLDivElement | null;
  private lobbyMessage: HTMLParagraphElement | null;
  private guestNameLabel: HTMLDivElement | null;
  private performanceWarning: HTMLDivElement | null = null;
  private audioUnlockHandler: ((event: Event) => void) | null = null;

  /**
   * Initialize the application with required DOM elements
   */
  constructor() {
    // Get DOM elements
    this.canvas = document.getElementById('canvas') as HTMLCanvasElement;
    this.startBtn = document.getElementById('start-btn') as HTMLButtonElement;
    this.practiceBtn = document.getElementById('practice-btn') as HTMLButtonElement;
    this.loadingScreen = document.getElementById('loading-screen') as HTMLDivElement;
    this.onlinePlayerList = document.getElementById('online-player-list') as HTMLDivElement | null;
    this.lobbyMessage = document.getElementById('lobby-message') as HTMLParagraphElement | null;
    this.guestNameLabel = document.getElementById('guest-name') as HTMLDivElement | null;
    
    if (!this.canvas || !this.startBtn || !this.practiceBtn || !this.loadingScreen) {
      throw new Error('Required DOM elements not found');
    }
    
    // Initialize components
    this.poseDetector = new PoseDetector();
    if (navigator.mediaDevices) {
      void this.poseDetector.preload().catch(() => undefined);
    }
    this.calibrator = new Calibrator();
    this.calibrationUI = new CalibrationUI({ canvas: this.canvas });
    this.renderer = new Renderer({ canvas: this.canvas });
    this.audioManager = new AudioManager();
    this.audioManager.setMusicMode('setup');
    this.applyScene(this.currentScene);
    this.setupAudioControls();
    
    // Create performance warning UI element
    this.createPerformanceWarningUI();
    
    // Set up event handlers
    this.setupEventHandlers();
    this.setupMultiplayer();
    
    console.log('Spell Duel - Application initialized');
  }

  /**
   * Apply one haunted scene to menus and combat.
   */
  private applyScene(scene: HauntedScene): void {
    this.currentScene = scene;
    this.renderer.setBackground(scene.asset);
    document.documentElement.style.setProperty('--scene-background', `url("${scene.asset}")`);
  }

  /**
   * Pick a different scene for the next round.
   */
  private randomizeScene(): void {
    this.applyScene(pickRandomHauntedScene(this.currentScene.id));
  }

  private showMagicLoading(): void {
    if (this.magicLoadingOverlay) return;
    const messages = [
      'Brewing enough landmarks for one wizard…',
      'Teaching the cauldron where elbows live…',
      'Polishing the invisible camera crystal…',
      'Waking the tiny camera bats…',
      'Adding one suspicious spoonful of pose magic…'
    ];
    let messageIndex = 0;
    const overlay = document.createElement('div');
    overlay.id = 'magic-loading-overlay';
    overlay.className = 'game-overlay magic-loading-overlay';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.innerHTML = `
      <section class="game-panel magic-loading-panel">
        <div class="game-kicker">Preparing the duel</div>
        <h2 class="game-title game-title--small">Brewing Pose Magic</h2>
        <div class="magic-loading-stage" aria-hidden="true">
          <img class="magic-loading-wizard" src="/assets/wizard-mana-lisa-cast.svg" alt="">
          <svg class="magic-cauldron" viewBox="0 0 120 100">
            <defs>
              <linearGradient id="cauldron-metal" x1="0" y1="0" x2="0" y2="1">
                <stop stop-color="#466075"/>
                <stop offset="1" stop-color="#111a28"/>
              </linearGradient>
              <radialGradient id="cauldron-brew">
                <stop stop-color="#c5ffe0"/>
                <stop offset=".45" stop-color="#54d6a1"/>
                <stop offset="1" stop-color="#17644c"/>
              </radialGradient>
            </defs>
            <ellipse cx="60" cy="28" rx="45" ry="14" fill="#0a101a" stroke="#91e8ff" stroke-width="3"/>
            <ellipse cx="60" cy="28" rx="37" ry="9" fill="url(#cauldron-brew)"/>
            <path d="M17 30h86q-5 55-43 58T17 30z" fill="url(#cauldron-metal)" stroke="#070b12" stroke-width="5"/>
            <path d="M31 83l-7 13M89 83l7 13" stroke="#111a28" stroke-width="7" stroke-linecap="round"/>
            <path d="M95 8L72 52" stroke="#e2c68b" stroke-width="6" stroke-linecap="round"/>
          </svg>
          <span class="magic-bubble" style="--bubble-right:42px;--bubble-size:13px;--bubble-delay:0s"></span>
          <span class="magic-bubble" style="--bubble-right:73px;--bubble-size:9px;--bubble-delay:.45s"></span>
          <span class="magic-bubble" style="--bubble-right:57px;--bubble-size:17px;--bubble-delay:.9s"></span>
        </div>
        <div class="magic-loading-rune" aria-hidden="true"></div>
        <p class="magic-loading-copy">${messages[0]}</p>
        <p class="game-subtle">The first visit may take longer.</p>
      </section>
    `;
    document.body.appendChild(overlay);
    this.magicLoadingOverlay = overlay;
    const copy = overlay.querySelector('.magic-loading-copy');
    this.magicLoadingTimer = window.setInterval(() => {
      messageIndex = (messageIndex + 1) % messages.length;
      if (copy) copy.textContent = messages[messageIndex];
    }, 2200);
  }

  private hideMagicLoading(): void {
    if (this.magicLoadingTimer !== null) {
      window.clearInterval(this.magicLoadingTimer);
      this.magicLoadingTimer = null;
    }
    this.magicLoadingOverlay?.remove();
    this.magicLoadingOverlay = null;
  }

  /**
   * Unlock browser audio on the first user gesture.
   */
  private setupAudioControls(): void {
    const button = document.getElementById('sound-toggle') as HTMLButtonElement | null;

    const updateButton = () => {
      if (!button) return;
      const unlocked = this.audioManager.isUnlocked();
      const muted = this.audioManager.isMuted();
      button.textContent = !unlocked ? 'Tap for Sound' : muted ? 'Sound Off' : 'Sound On';
      button.setAttribute('aria-pressed', String(unlocked && !muted));
    };

    this.audioUnlockHandler = (event: Event) => {
      if ((event.target as HTMLElement | null)?.id === 'sound-toggle') return;
      void this.audioManager.unlock().then(started => {
        if (started) this.removeAudioUnlockListeners();
        updateButton();
      });
    };

    document.addEventListener('pointerdown', this.audioUnlockHandler, true);
    document.addEventListener('keydown', this.audioUnlockHandler, true);

    button?.addEventListener('click', async () => {
      if (!this.audioManager.isUnlocked()) {
        const started = await this.audioManager.unlock();
        if (started) {
          this.audioManager.setMuted(false);
          this.removeAudioUnlockListeners();
        }
      } else {
        this.audioManager.toggleMuted();
      }
      updateButton();
    });
    updateButton();
  }

  private removeAudioUnlockListeners(): void {
    if (!this.audioUnlockHandler) return;
    document.removeEventListener('pointerdown', this.audioUnlockHandler, true);
    document.removeEventListener('keydown', this.audioUnlockHandler, true);
    this.audioUnlockHandler = null;
  }

  /**
   * Create performance warning UI element
   * 
   * **Validates: Requirement 1.1** - Provide feedback when performance drops below target
   */
  private createPerformanceWarningUI(): void {
    const existingWarning = document.getElementById('performance-warning') as HTMLDivElement | null;
    this.performanceWarning = existingWarning ?? document.createElement('div');
    this.performanceWarning.id = 'performance-warning';
    this.performanceWarning.style.display = 'none';
    this.performanceWarning.textContent = 'Low performance · Frame skipping is active';

    if (!existingWarning) {
      document.body.appendChild(this.performanceWarning);
    }
  }

  /**
   * Show video preview in bottom-right corner
   */
  private showVideoPreview(): void {
    const video = this.poseDetector.getVideoElement();
    if (video) {
      video.style.display = 'block';
      video.style.position = 'fixed';
      video.style.top = 'auto';
      video.style.left = 'auto';
      video.style.bottom = '20px';
      video.style.right = '20px';
      video.style.width = '240px';
      video.style.height = '180px';
      video.style.border = '1px solid rgba(145, 232, 255, 0.72)';
      video.style.borderRadius = '12px';
      video.style.opacity = '1';
      video.style.zIndex = '1000';
      video.style.boxShadow = '0 14px 38px rgba(0, 0, 0, 0.45), 0 0 22px rgba(85, 207, 255, 0.16)';
      video.style.objectFit = 'cover';
      video.style.pointerEvents = 'none';
    }
  }

  /**
   * Hide video preview
   */
  private hideVideoPreview(): void {
    const video = this.poseDetector.getVideoElement();
    if (video) {
      video.style.display = 'none';
    }
  }



  private setupMultiplayer(): void {
    if (!this.onlinePlayerList) return;

    const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
    if (!url || !key) {
      this.setLobbyMessage('Online play needs Supabase settings.');
      this.onlinePlayerList.innerHTML = '<div class="online-empty">Online play is not configured.</div>';
      if (this.guestNameLabel) this.guestNameLabel.textContent = 'Offline';
      return;
    }

    this.multiplayer = new MultiplayerService(url, key, {
      onPlayersChanged: players => this.renderOnlinePlayers(players),
      onChallenge: challenge => this.handleIncomingChallenge(challenge),
      onChallengeResponse: response => this.handleChallengeResponse(response),
      onMatchEvent: event => this.handleMatchEvent(event),
      onOpponentLeft: () => this.handleOpponentLeft(),
      onError: message => this.setLobbyMessage(message)
    });

    if (this.guestNameLabel) {
      this.guestNameLabel.textContent = `You · ${this.multiplayer.guest.name}`;
    }
    this.multiplayer.connectLobby()
      .then(() => this.setLobbyMessage('Choose an online player to challenge.'))
      .catch(error => {
        this.setLobbyMessage(error instanceof Error ? error.message : 'Online lobby failed.');
        if (this.onlinePlayerList) {
          this.onlinePlayerList.innerHTML = '<div class="online-empty">The online lobby is unavailable.</div>';
        }
      });
  }

  private setLobbyMessage(message: string): void {
    if (this.lobbyMessage) this.lobbyMessage.textContent = message;
  }

  private renderOnlinePlayers(players: OnlineGuest[]): void {
    this.onlinePlayers = players;
    if (!this.onlinePlayerList) return;
    this.onlinePlayerList.innerHTML = '';

    const available = players.filter(player => player.status === 'available');
    if (available.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'online-empty';
      empty.textContent = 'No other players are ready yet.';
      this.onlinePlayerList.appendChild(empty);
      return;
    }

    for (const player of available) {
      const row = document.createElement('div');
      row.className = 'online-player';
      const name = document.createElement('span');
      name.className = 'online-player-name';
      const dot = document.createElement('span');
      dot.className = 'online-dot';
      name.append(dot, document.createTextNode(player.name));

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'challenge-button';
      button.textContent = 'Challenge';
      button.addEventListener('click', () => void this.challengePlayer(player, button));
      row.append(name, button);
      this.onlinePlayerList.appendChild(row);
    }
  }

  private async challengePlayer(player: OnlineGuest, button: HTMLButtonElement): Promise<void> {
    if (!this.multiplayer || this.pendingChallenge || this.onlineMatch) return;
    button.disabled = true;
    this.setLobbyMessage(`Challenging ${player.name}…`);
    try {
      const challenge = await this.multiplayer.sendChallenge(player);
      this.pendingChallenge = challenge;
      window.setTimeout(() => {
        if (this.pendingChallenge?.id === challenge.id) {
          this.pendingChallenge = null;
          this.setLobbyMessage(`${player.name} did not answer.`);
          this.renderOnlinePlayers(this.onlinePlayers);
        }
      }, 20000);
    } catch (error) {
      button.disabled = false;
      this.setLobbyMessage(error instanceof Error ? error.message : 'Challenge failed.');
    }
  }

  private handleIncomingChallenge(challenge: DuelChallenge): void {
    if (!this.multiplayer) return;
    if (
      this.onlineMatch ||
      this.state !== AppState.NOT_STARTED ||
      this.challengeOverlay ||
      this.pendingChallenge ||
      this.characterSelectionOverlay
    ) {
      void this.multiplayer.respondToChallenge(challenge, false);
      return;
    }

    this.pendingChallenge = challenge;
    const overlay = document.createElement('div');
    overlay.className = 'game-overlay';
    overlay.innerHTML = `
      <section class="game-panel game-panel--compact">
        <div class="game-kicker">Online challenge</div>
        <h2 class="game-title game-title--small">A Wizard Approaches</h2>
        <p class="game-copy" id="challenger-name"></p>
        <div class="challenge-actions">
          <button class="game-button" id="accept-challenge" type="button">Accept</button>
          <button class="game-button game-button--secondary" id="decline-challenge" type="button">Decline</button>
        </div>
      </section>
    `;
    const label = overlay.querySelector('#challenger-name');
    if (label) label.textContent = `${challenge.challenger.name} wants to duel.`;
    document.body.appendChild(overlay);
    this.challengeOverlay = overlay;

    overlay.querySelector('#accept-challenge')?.addEventListener('click', async () => {
      overlay.querySelectorAll('button').forEach(button => {
        (button as HTMLButtonElement).disabled = true;
      });
      await this.multiplayer?.respondToChallenge(challenge, true);
      overlay.remove();
      this.challengeOverlay = null;
      this.pendingChallenge = null;
      await this.beginOnlineMatch(challenge.id, false, challenge.challenger);
    });

    overlay.querySelector('#decline-challenge')?.addEventListener('click', async () => {
      await this.multiplayer?.respondToChallenge(challenge, false);
      overlay.remove();
      this.challengeOverlay = null;
      this.pendingChallenge = null;
    });
  }

  private handleChallengeResponse(response: ChallengeResponse): void {
    if (!this.pendingChallenge || response.challengeId !== this.pendingChallenge.id) return;
    this.pendingChallenge = null;
    if (!response.accepted) {
      this.setLobbyMessage(`${response.guest.name} declined the challenge.`);
      this.renderOnlinePlayers(this.onlinePlayers);
      return;
    }
    void this.beginOnlineMatch(response.challengeId, true, response.guest);
  }

  /**
   * Set up event handlers for user interaction
   */
  private setupEventHandlers(): void {
    // Start button click handler
    this.startBtn.addEventListener('click', () => {
      // Check if first time user
      const hasCompletedPractice = localStorage.getItem(this.PRACTICE_STORAGE_KEY);
      
      if (!hasCompletedPractice) {
        // First time - force practice
        this.startPractice().catch(error => {
          console.error('Failed to start practice:', error);
          this.handleError(error);
        });
      } else {
        // Returning users pick a wizard before the camera starts.
        void this.multiplayer?.setStatus('busy');
        this.showCharacterSelection(() => {
          this.start().catch(error => {
            console.error('Failed to start application:', error);
            this.handleError(error);
          });
        });
      }
    });
    
    // Practice button click handler (only for returning users)
    this.practiceBtn.addEventListener('click', () => {
      this.startPractice().catch(error => {
        console.error('Failed to start practice:', error);
        this.handleError(error);
      });
    });
    
    // Show/hide practice button based on completion status
    const hasCompletedPractice = localStorage.getItem(this.PRACTICE_STORAGE_KEY);
    if (!hasCompletedPractice) {
      // First time - change button text and hide practice button
      this.startBtn.textContent = 'Practice Spells';
      this.practiceBtn.style.display = 'none';
    } else {
      // Returning user - show both buttons
      this.startBtn.textContent = 'Start Game';
      this.practiceBtn.style.display = 'block';
    }
    
    // Calibration retry handler (R key)
    document.addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() === 'r' && 
          this.state === AppState.CALIBRATING &&
          this.calibrator.getState() === CalibrationState.FAILED) {
        console.log('Retrying calibration...');
        this.calibrator.retry();
      }
      
      // Threshold tuning UI toggle (T key)
      if (e.key.toLowerCase() === 't') {
        if (this.tuningUI) {
          this.tuningUI.toggle();
          console.log(`Threshold tuning UI ${this.tuningUI.getIsVisible() ? 'shown' : 'hidden'}`);
        }
      }
    });
    
    // Retry button click handler (from HTML UI)
    const retryBtn = document.getElementById('retry-calibration-btn') as HTMLButtonElement;
    if (retryBtn) {
      retryBtn.addEventListener('click', () => {
        if (this.state === AppState.CALIBRATING &&
            this.calibrator.getState() === CalibrationState.FAILED) {
          console.log('Retrying calibration...');
          this.calibrator.retry();
          retryBtn.style.display = 'none';
        }
      });
    }
  }

  private showCharacterSelection(onSelected: () => void): void {
    if (this.characterSelectionOverlay) return;

    const overlay = document.createElement('div');
    overlay.id = 'character-selection-overlay';
    overlay.className = 'game-overlay';
    overlay.innerHTML = `
      <section class="game-panel character-panel" aria-labelledby="character-select-title">
        <div class="game-kicker">Arcane roster</div>
        <h2 id="character-select-title" class="game-title game-title--small">Choose Your Wizard</h2>
        <div class="character-grid">
          ${CHARACTER_ROSTER.map(character => `
            <button
              type="button"
              class="character-card"
              data-character-id="${character.id}"
              style="--character-accent: ${character.accent}"
              aria-label="Choose ${character.name}. ${character.power.description}"
            >
              <img class="character-art" src="${character.idleAsset}" alt="${character.name}">
              <span class="character-name">${character.name}</span>
              <span class="character-power">${character.power.label}</span>
              <span class="character-description">${character.power.description}</span>
            </button>
          `).join('')}
        </div>
        <p class="character-reveal" role="status" aria-live="polite">Pick one wizard.</p>
      </section>
    `;

    document.body.appendChild(overlay);
    this.characterSelectionOverlay = overlay;

    const cards = Array.from(overlay.querySelectorAll<HTMLButtonElement>('.character-card'));
    cards.forEach(card => {
      card.addEventListener('click', () => {
        const playerId = card.dataset.characterId as CharacterId;
        const player = getCharacterDefinition(playerId);
        if (!player) return;

        const ai = pickAICharacter(playerId);
        this.playerCharacter = player.id;
        this.aiCharacter = ai.id;

        cards.forEach(item => {
          item.disabled = true;
          const itemId = item.dataset.characterId;
          item.classList.toggle('is-player', itemId === player.id);
          item.classList.toggle('is-ai', itemId === ai.id);
        });

        const reveal = overlay.querySelector('.character-reveal');
        if (reveal) reveal.textContent = `AI chose ${ai.name}. Fight starts soon.`;

        window.setTimeout(() => {
          overlay.remove();
          this.characterSelectionOverlay = null;
          onSelected();
        }, 2200);
      }, { once: true });
    });
  }

  private async beginOnlineMatch(
    matchId: string,
    isHost: boolean,
    opponent: OnlineGuest
  ): Promise<void> {
    if (!this.multiplayer) return;
    this.onlineMatch = {
      matchId,
      isHost,
      opponent,
      localCharacter: null,
      remoteCharacter: null,
      stateBroadcastTimer: 0
    };
    this.onlineCharacterStartPending = false;
    this.setLobbyMessage(`Connecting to ${opponent.name}…`);

    try {
      await this.multiplayer.setStatus('busy');
      await this.multiplayer.joinMatch(matchId, opponent.id);
      this.showOnlineCharacterSelection();
      await this.multiplayer.sendMatchEvent('peer_ready');
    } catch (error) {
      this.onlineMatch = null;
      await this.multiplayer.setStatus('available').catch(() => undefined);
      this.setLobbyMessage(error instanceof Error ? error.message : 'Duel connection failed.');
    }
  }

  private showOnlineCharacterSelection(): void {
    if (!this.onlineMatch || this.onlineCharacterOverlay) return;
    const overlay = document.createElement('div');
    overlay.id = 'online-character-selection';
    overlay.className = 'game-overlay';
    overlay.innerHTML = `
      <section class="game-panel character-panel" aria-labelledby="online-character-title">
        <div class="game-kicker">Online duel</div>
        <h2 id="online-character-title" class="game-title game-title--small">Choose Your Wizard</h2>
        <div class="character-grid">
          ${CHARACTER_ROSTER.map(character => `
            <button
              type="button"
              class="character-card"
              data-character-id="${character.id}"
              style="--character-accent: ${character.accent}"
              aria-label="Choose ${character.name}. ${character.power.description}"
            >
              <img class="character-art" src="${character.idleAsset}" alt="${character.name}">
              <span class="character-name">${character.name}</span>
              <span class="character-power">${character.power.label}</span>
              <span class="character-description">${character.power.description}</span>
            </button>
          `).join('')}
        </div>
        <p class="character-reveal" role="status" aria-live="polite">Pick your wizard.</p>
      </section>
    `;
    document.body.appendChild(overlay);
    this.onlineCharacterOverlay = overlay;

    overlay.querySelectorAll<HTMLButtonElement>('.character-card').forEach(card => {
      card.addEventListener('click', async () => {
        if (!this.onlineMatch || this.onlineMatch.localCharacter) return;
        const characterId = card.dataset.characterId as CharacterId;
        if (!getCharacterDefinition(characterId)) return;
        this.onlineMatch.localCharacter = characterId;
        overlay.querySelectorAll<HTMLButtonElement>('.character-card').forEach(item => {
          item.disabled = true;
          item.classList.toggle('is-player', item.dataset.characterId === characterId);
        });
        await this.multiplayer?.sendMatchEvent('character_selected', { characterId });
        this.updateOnlineCharacterSelection();
      });
    });
    this.updateOnlineCharacterSelection();
  }

  private updateOnlineCharacterSelection(): void {
    if (!this.onlineMatch || !this.onlineCharacterOverlay) return;
    const { localCharacter, remoteCharacter, opponent } = this.onlineMatch;
    this.onlineCharacterOverlay.querySelectorAll<HTMLButtonElement>('.character-card').forEach(card => {
      card.classList.toggle('is-player', card.dataset.characterId === localCharacter);
      card.classList.toggle('is-rival', card.dataset.characterId === remoteCharacter);
    });
    const reveal = this.onlineCharacterOverlay.querySelector('.character-reveal');
    if (!localCharacter) {
      if (reveal) reveal.textContent = 'Pick your wizard.';
      return;
    }
    if (!remoteCharacter) {
      if (reveal) reveal.textContent = `Waiting for ${opponent.name}…`;
      return;
    }
    if (reveal) {
      const local = getCharacterDefinition(localCharacter)?.name ?? 'Your wizard';
      const remote = getCharacterDefinition(remoteCharacter)?.name ?? 'Rival wizard';
      reveal.textContent = `${local} vs ${remote}`;
    }
    if (this.onlineCharacterStartPending) return;
    this.onlineCharacterStartPending = true;
    window.setTimeout(() => void this.startOnlineGame(), 1400);
  }

  private async startOnlineGame(): Promise<void> {
    if (!this.onlineMatch?.localCharacter || !this.onlineMatch.remoteCharacter) return;
    this.state = AppState.INITIALIZING;
    this.audioManager.setMusicMode('combat');
    this.showMagicLoading();
    this.loadingScreen.classList.remove('active');
    this.onlineCharacterOverlay?.remove();
    this.onlineCharacterOverlay = null;

    try {
      await this.poseDetector.initialize();
      this.initializeOnlineGameplayComponents();
      this.canvas.classList.add('active');
      this.showVideoPreview();
      this.showInitialInstructions();
      this.hideMagicLoading();
      this.state = AppState.ACTIVE;
      this.calibrationCompleted = true;
      this.inGameplayMode = true;
      if (!this.isRunning) {
        this.isRunning = true;
        this.lastFrameTime = performance.now();
        this.mainLoop();
      }
      if (this.onlineMatch.isHost) await this.broadcastOnlineState();
    } catch (error) {
      this.hideMagicLoading();
      await this.multiplayer?.leaveMatch().catch(() => undefined);
      await this.multiplayer?.setStatus('available').catch(() => undefined);
      this.onlineMatch = null;
      this.handleError(error);
    }
  }

  private initializeOnlineGameplayComponents(): void {
    if (!this.onlineMatch?.localCharacter || !this.onlineMatch.remoteCharacter) return;
    const hostCharacter = this.onlineMatch.isHost
      ? this.onlineMatch.localCharacter
      : this.onlineMatch.remoteCharacter;
    const guestCharacter = this.onlineMatch.isHost
      ? this.onlineMatch.remoteCharacter
      : this.onlineMatch.localCharacter;

    this.playerCharacter = hostCharacter;
    this.aiCharacter = guestCharacter;
    this.roundEndShown = false;
    this.spellSystem = new SpellSystem();
    this.gameEngine = new GameEngine();
    this.gameEngine.initialize({
      roundDuration: 90,
      manaRegenRate: 5,
      startingHealth: 100,
      startingMana: 100,
      playerCharacter: hostCharacter,
      aiCharacter: guestCharacter
    });
    this.aiWizard = null;
    if (!this.gestureRecognizer) this.gestureRecognizer = new GestureRecognizer();
    this.gameEngine.startRound();
  }

  private handleMatchEvent(event: MatchEvent): void {
    if (!this.onlineMatch) return;

    if (event.type === 'peer_ready') {
      if (this.onlineMatch.localCharacter) {
        void this.multiplayer?.sendMatchEvent('character_selected', {
          characterId: this.onlineMatch.localCharacter
        });
      }
      return;
    }

    if (event.type === 'character_selected') {
      const characterId = (event.data as { characterId?: CharacterId } | undefined)?.characterId;
      if (characterId && getCharacterDefinition(characterId)) {
        this.onlineMatch.remoteCharacter = characterId;
        this.updateOnlineCharacterSelection();
      }
      return;
    }

    if (event.type === 'cast_spell' && this.onlineMatch.isHost && this.gameEngine) {
      const spell = (event.data as { spell?: SpellType } | undefined)?.spell;
      if (!spell || !Object.values(SpellType).includes(spell)) return;
      const result = this.gameEngine.castAISpell(spell);
      void this.multiplayer?.sendMatchEvent('cast_result', {
        spell,
        success: result.success,
        reason: result.reason
      });
      if (result.success) {
        this.audioManager.playSpellCast(spell);
        if (spell === SpellType.LIGHTNING) this.audioManager.playSpellImpact(spell);
        void this.broadcastOnlineState();
      }
      return;
    }

    if (event.type === 'cast_result' && !this.onlineMatch.isHost) {
      const result = event.data as { spell?: SpellType; success?: boolean; reason?: string } | undefined;
      this.onlineCastPending = false;
      if (result?.success && result.spell) {
        this.networkAICast = result.spell;
        this.audioManager.playSpellCast(result.spell);
        if (result.spell === SpellType.LIGHTNING) this.audioManager.playSpellImpact(result.spell);
      } else if (result?.reason) {
        this.showSpellCastFailure(result.reason);
      }
      return;
    }

    if (event.type === 'state_snapshot' && !this.onlineMatch.isHost && this.gameEngine) {
      const state = event.data as GameState;
      if (!state?.playerWizard || !state?.aiWizard) return;
      if (state.playerWizard.currentCast && state.playerWizard.currentCast !== this.networkPlayerCast) {
        this.audioManager.playSpellCast(state.playerWizard.currentCast);
        if (state.playerWizard.currentCast === SpellType.LIGHTNING) {
          this.audioManager.playSpellImpact(state.playerWizard.currentCast);
        }
      }
      this.networkPlayerCast = state.playerWizard.currentCast;
      this.networkAICast = state.aiWizard.currentCast;
      this.gameEngine.replaceState(state);
      this.playNewImpactSounds();
      const roundResult = this.gameEngine.checkRoundEnd();
      if (roundResult && !this.roundEndShown) {
        this.roundEndShown = true;
        this.handleRoundEnd(roundResult.winner);
      }
      return;
    }

    if (event.type === 'leave_match') this.handleOpponentLeft();
  }

  private async broadcastOnlineState(): Promise<void> {
    if (!this.onlineMatch?.isHost || !this.gameEngine) return;
    await this.multiplayer?.sendMatchEvent('state_snapshot', this.gameEngine.getState());
  }

  private handleOpponentLeft(): void {
    if (!this.onlineMatch || this.roundEndShown) return;
    this.roundEndShown = true;
    this.onlineCharacterOverlay?.remove();
    this.onlineCharacterOverlay = null;
    const overlay = document.createElement('div');
    overlay.className = 'game-overlay';
    overlay.innerHTML = `
      <section class="game-panel game-panel--compact">
        <div class="game-kicker">Online duel</div>
        <h2 class="game-title game-title--small">Opponent Left</h2>
        <p class="game-copy">The duel ended. You win this round.</p>
        <button class="game-button" id="return-lobby-btn" type="button">Return to Lobby</button>
      </section>
    `;
    document.body.appendChild(overlay);
    overlay.querySelector('#return-lobby-btn')?.addEventListener('click', () => {
      void this.returnToOnlineLobby();
    });
  }

  private async returnToOnlineLobby(): Promise<void> {
    await this.multiplayer?.leaveMatch().catch(() => undefined);
    await this.multiplayer?.setStatus('available').catch(() => undefined);
    window.location.reload();
  }

  /**
   * Start practice mode
   */
  async startPractice(): Promise<void> {
    if (this.state !== AppState.NOT_STARTED && this.state !== AppState.ERROR) {
      console.warn('Application already started');
      return;
    }
    
    try {
      this.state = AppState.INITIALIZING;
      void this.multiplayer?.setStatus('busy');
      this.audioManager.setMusicMode('setup');
      this.isPracticeMode = true;
      this.currentPracticeIndex = 0;
      console.log('Starting practice mode...');
      this.showMagicLoading();
      
      // Hide loading screen
      this.loadingScreen.classList.remove('active');
      
      // Initialize PoseDetector (requests webcam permission)
      console.log('Initializing pose detector...');
      await this.poseDetector.initialize();
      console.log('Pose detector initialized successfully');
      
      // Show canvas for rendering
      this.canvas.classList.add('active');
      this.showVideoPreview();
      
      // Show initial instructions
      this.showInitialInstructions();
      this.hideMagicLoading();
      
      // Initialize gesture recognizer
      this.gestureRecognizer = new GestureRecognizer();
      
      // Go to practicing state
      this.state = AppState.PRACTICING;
      this.calibrationCompleted = true;
      
      // Show first spell practice
      setTimeout(() => {
        this.showPracticeSpell();
      }, 100);
      
      // Start main loop
      this.isRunning = true;
      this.lastFrameTime = performance.now();
      this.mainLoop();
      
    } catch (error) {
      this.hideMagicLoading();
      console.error('Failed to start practice:', error);
      this.handleError(error);
      throw error;
    }
  }

  /**
   * Start the application
   * 
   * SKIP-CALIBRATION BRANCH: Skip hand selection and calibration entirely.
   * Enter gameplay mode with Stage 2 components initialized.
   * 
   * **Validates: Requirements 1.1, 2.1, 18.1-18.4**
   */
  async start(): Promise<void> {
    if (this.state !== AppState.NOT_STARTED && this.state !== AppState.ERROR) {
      console.warn('Application already started');
      return;
    }
    
    try {
      this.state = AppState.INITIALIZING;
      void this.multiplayer?.setStatus('busy');
      this.audioManager.setMusicMode('combat');
      console.log('Starting application - Gameplay Mode...');
      this.showMagicLoading();
      
      // Hide loading screen
      this.loadingScreen.classList.remove('active');
      
      // Initialize PoseDetector (requests webcam permission)
      console.log('Initializing pose detector...');
      await this.poseDetector.initialize();
      console.log('Pose detector initialized successfully');
      
      // Initialize Stage 2 components for gameplay
      console.log('Initializing Stage 2 components...');
      this.initializeGameplayComponents();
      
      // Show canvas for rendering
      this.canvas.classList.add('active');
      this.showVideoPreview();
      
      // Show initial instruction overlay
      this.showInitialInstructions();
      this.hideMagicLoading();
      
      // SKIP hand selection and calibration - go directly to active gameplay
      console.log('⚠️ SKIPPING hand selection and calibration');
      console.log('🎮 Starting gameplay mode...');
      this.state = AppState.ACTIVE;
      this.calibrationCompleted = true;
      this.inGameplayMode = true;
      
      // Start main loop
      this.isRunning = true;
      this.lastFrameTime = performance.now();
      this.mainLoop();
      
    } catch (error) {
      this.hideMagicLoading();
      console.error('Failed to start application:', error);
      this.handleError(error);
      throw error;
    }
  }

  /**
   * Initialize Stage 2 gameplay components
   * **Validates: Requirements 18.1-18.4**
   */
  private initializeGameplayComponents(): void {
    this.roundEndShown = false;

    // Initialize SpellSystem
    this.spellSystem = new SpellSystem();
    console.log('✓ SpellSystem initialized');
    
    // Initialize GameEngine
    this.gameEngine = new GameEngine();
    this.gameEngine.initialize({
      roundDuration: 90, // 90 seconds (config uses seconds, not milliseconds)
      manaRegenRate: 5, // 5 mana per second
      startingHealth: 100,
      startingMana: 100,
      playerCharacter: this.playerCharacter,
      aiCharacter: this.aiCharacter
    });
    console.log('✓ GameEngine initialized');
    
    // Initialize AIWizard
    this.aiWizard = new AIWizard(undefined, this.spellSystem);
    this.aiWizard.initialize({
      baseCastInterval: 3000, // AI casts every 3 seconds (base)
      castIntervalVariation: 1000, // +/- 1 second variation
      counterBias: 0.3, // 30% bias toward counter spells
      adaptiveWindow: 10, // Track last 10 player casts
      difficultyMin: 0.5, // AI can be 2x slower
      difficultyMax: 1.5 // AI can be 1.5x faster
    });
    console.log('✓ AIWizard initialized');
    
    // Initialize GestureRecognizer for gameplay
    if (!this.gestureRecognizer) {
      this.gestureRecognizer = new GestureRecognizer();
      console.log('✓ GestureRecognizer initialized');
    }
    
    // Start the round
    this.gameEngine.startRound();
    console.log('✓ Round started');
  }

  /**
   * Show initial camera instructions.
   */
  private showInitialInstructions(): void {
    const overlay = document.createElement('div');
    overlay.id = 'initial-instructions-overlay';
    overlay.className = 'game-overlay';
    
    overlay.innerHTML = `
      <section class="game-panel game-panel--compact">
        <div class="game-kicker">Camera check</div>
        <h2 class="game-title game-title--small">Raise Both Hands</h2>
        <p class="game-copy">Stand where the camera can see both hands.</p>
        <canvas id="instruction-canvas" class="practice-canvas" width="300" height="250"></canvas>
        <p class="game-subtle">This closes when your pose is ready.</p>
      </section>
    `;
    
    document.body.appendChild(overlay);
    
    // Draw stick figure on canvas
    const canvas = overlay.querySelector('#instruction-canvas') as HTMLCanvasElement;
    if (canvas) {
      this.drawInstructionPoseGuide(canvas);
    }
  }

  /**
   * Draw a polished waist-up pose guide with both hands raised.
   */
  private drawInstructionPoseGuide(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2 + 24;

    const background = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    background.addColorStop(0, '#101c32');
    background.addColorStop(1, '#172d43');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    this.drawCoachPose(
      ctx,
      centerX,
      centerY,
      76,
      { x: centerX + 48, y: centerY - 80 },
      true
    );

    ctx.fillStyle = '#dff8ff';
    ctx.font = '700 13px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('KEEP BOTH HANDS IN VIEW', centerX, 24);
    ctx.fillStyle = '#79d9ff';
    ctx.font = '600 11px Arial';
    ctx.fillText('OFF HAND', centerX - 72, 64);
    ctx.fillStyle = '#ffd978';
    ctx.fillText('WAND HAND', centerX + 72, 64);
  }

  /**
   * Draw a filled motion-coach avatar instead of a stick figure.
   */
  private drawCoachPose(
    ctx: CanvasRenderingContext2D,
    centerX: number,
    centerY: number,
    scale: number,
    wandPosition: { x: number; y: number },
    bothHandsRaised: boolean = false
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const shoulderY = centerY - scale * 0.38;
    const leftShoulder = { x: centerX - scale * 0.34, y: shoulderY };
    const rightShoulder = { x: centerX + scale * 0.34, y: shoulderY };
    const leftHand = { x: centerX - scale * 0.58, y: centerY - scale * 0.96 };
    const rightHand = bothHandsRaised
      ? { x: centerX + scale * 0.58, y: centerY - scale * 0.96 }
      : wandPosition;

    // Soft body glow.
    const aura = ctx.createRadialGradient(centerX, centerY, 4, centerX, centerY, scale * 1.05);
    aura.addColorStop(0, 'rgba(70, 184, 255, 0.2)');
    aura.addColorStop(1, 'rgba(70, 184, 255, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(centerX, centerY, scale * 1.05, 0, Math.PI * 2);
    ctx.fill();

    // Torso silhouette.
    const torso = ctx.createLinearGradient(centerX, centerY - scale, centerX, centerY + scale);
    torso.addColorStop(0, '#5f87a8');
    torso.addColorStop(1, '#203c5c');
    ctx.fillStyle = torso;
    ctx.strokeStyle = '#91c8e5';
    ctx.lineWidth = Math.max(2, scale * 0.045);
    ctx.beginPath();
    ctx.roundRect(
      centerX - scale * 0.42,
      centerY - scale * 0.43,
      scale * 0.84,
      scale * 1.02,
      scale * 0.3
    );
    ctx.fill();
    ctx.stroke();

    // Head and neck.
    ctx.fillStyle = '#a9c8d8';
    ctx.strokeStyle = '#d9f3ff';
    ctx.lineWidth = Math.max(2, scale * 0.035);
    ctx.beginPath();
    ctx.arc(centerX, centerY - scale * 0.78, scale * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const drawArm = (
      shoulder: { x: number; y: number },
      hand: { x: number; y: number },
      color: string,
      glow: string
    ) => {
      const elbow = {
        x: shoulder.x + (hand.x - shoulder.x) * 0.46,
        y: shoulder.y + (hand.y - shoulder.y) * 0.42 + scale * 0.08
      };
      ctx.strokeStyle = '#162c44';
      ctx.lineWidth = Math.max(12, scale * 0.2);
      ctx.beginPath();
      ctx.moveTo(shoulder.x, shoulder.y);
      ctx.lineTo(elbow.x, elbow.y);
      ctx.lineTo(hand.x, hand.y);
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(7, scale * 0.12);
      ctx.beginPath();
      ctx.moveTo(shoulder.x, shoulder.y);
      ctx.lineTo(elbow.x, elbow.y);
      ctx.lineTo(hand.x, hand.y);
      ctx.stroke();

      ctx.shadowBlur = Math.max(8, scale * 0.16);
      ctx.shadowColor = glow;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(hand.x, hand.y, Math.max(6, scale * 0.1), 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    };

    drawArm(leftShoulder, leftHand, '#55cfff', 'rgba(85, 207, 255, 0.9)');
    drawArm(rightShoulder, rightHand, '#ffd36a', 'rgba(255, 211, 106, 0.9)');

    // Chest marker helps the player read body direction.
    ctx.fillStyle = '#ccefff';
    ctx.beginPath();
    ctx.arc(centerX, centerY - scale * 0.08, scale * 0.07, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /**
   * Remove initial instructions overlay
   */
  private removeInitialInstructions(): void {
    const overlay = document.getElementById('initial-instructions-overlay');
    if (overlay) {
      overlay.remove();
    }
  }

  /**
   * Show practice spell instruction
   */
  private showPracticeSpell(): void {
    if (this.currentPracticeIndex >= this.practiceSpells.length) {
      // All spells practiced - show completion
      this.showPracticeCompletion();
      return;
    }
    
    this.practicePhase = 'demonstration';
    const spell = this.practiceSpells[this.currentPracticeIndex];
    
    // Remove previous overlay if exists
    if (this.practiceOverlay) {
      this.practiceOverlay.remove();
    }
    
    this.practiceOverlay = document.createElement('div');
    this.practiceOverlay.id = 'practice-overlay';
    this.practiceOverlay.className = 'game-overlay';
    
    const spellName = spell.toUpperCase();
    const emoji = this.getSpellEmoji(spell);
    
    this.practiceOverlay.innerHTML = `
      <section class="game-panel game-panel--wide">
        <div class="game-kicker">Spell training</div>
        <h2 class="game-title game-title--small">Learn ${spellName}</h2>
        <div class="practice-emoji">${emoji}</div>
        <p class="game-copy">Watch the motion, then copy it.</p>
        <canvas id="practice-demo-canvas" class="practice-canvas" width="400" height="300"></canvas>
        <p class="practice-progress">Spell ${this.currentPracticeIndex + 1} of ${this.practiceSpells.length}</p>
      </section>
    `;
    
    document.body.appendChild(this.practiceOverlay);
    
    // Start animation
    const canvas = this.practiceOverlay.querySelector('#practice-demo-canvas') as HTMLCanvasElement;
    if (canvas) {
      this.startDemonstrationAnimation(canvas, spell);
    }
  }

  /**
   * Start animated demonstration
   */
  private startDemonstrationAnimation(canvas: HTMLCanvasElement, spell: SpellType): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    let frame = 0;
    const totalFrames = 180; // 3 seconds at 60fps
    
    const animate = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      
      const progress = frame / totalFrames;
      const avatarX = 215;
      const avatarY = 182;
      const gestureX = 327;
      const gestureY = 158;
      const gestureSize = 46;

      const background = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      background.addColorStop(0, '#0d1829');
      background.addColorStop(1, '#17344a');
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Calm guide grid makes the motion easier to read.
      ctx.strokeStyle = 'rgba(138, 213, 245, 0.08)';
      ctx.lineWidth = 1;
      for (let x = 20; x < canvas.width; x += 30) {
        ctx.beginPath();
        ctx.moveTo(x, 20);
        ctx.lineTo(x, canvas.height - 42);
        ctx.stroke();
      }
      for (let y = 20; y < canvas.height - 42; y += 30) {
        ctx.beginPath();
        ctx.moveTo(20, y);
        ctx.lineTo(canvas.width - 20, y);
        ctx.stroke();
      }

      const wandPos = this.getWandPositionForProgress(
        spell,
        progress,
        gestureX,
        gestureY,
        gestureSize
      );
      this.drawCoachPose(ctx, avatarX, avatarY, 62, wandPos);

      // Show the full target shape behind the moving hand.
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 211, 106, 0.2)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      this.drawGestureTemplate(ctx, spell, gestureX, gestureY, gestureSize);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = '#ffd36a';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.shadowBlur = 12;
      ctx.shadowColor = 'rgba(255, 211, 106, 0.85)';
      this.drawAnimatedGestureTrail(ctx, spell, progress, gestureX, gestureY, gestureSize);
      ctx.restore();

      ctx.fillStyle = '#fff3c4';
      ctx.beginPath();
      ctx.arc(wandPos.x, wandPos.y, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#dff8ff';
      ctx.font = '700 14px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('MOTION COACH', 270, 24);

      const steps: Array<{ number: string; lines: string[] }> = [
        { number: '1', lines: ['Raise left hand'] },
        { number: '2', lines: ['Draw with', 'right hand'] },
        { number: '3', lines: ['Lower left hand', 'to cast'] }
      ];
      steps.forEach((step, index) => {
        const cardX = 8;
        const cardY = 45 + index * 68;
        const cardWidth = 138;
        const cardHeight = 56;
        const centerY = cardY + cardHeight / 2;
        const accent = index === 1 ? '#ffd36a' : '#8fddff';

        ctx.fillStyle = 'rgba(6, 16, 29, 0.9)';
        ctx.strokeStyle = 'rgba(143, 221, 255, 0.2)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(cardX, cardY, cardWidth, cardHeight, 10);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(cardX + 19, centerY, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#102033';
        ctx.font = '800 12px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(step.number, cardX + 19, centerY);

        ctx.fillStyle = '#edf9ff';
        ctx.font = '700 10px Arial';
        ctx.textAlign = 'left';
        step.lines.forEach((line, lineIndex) => {
          const lineY = centerY + (lineIndex - (step.lines.length - 1) / 2) * 12;
          ctx.fillText(line, cardX + 39, lineY);
        });
      });
      
      frame++;
      
      if (frame < totalFrames) {
        this.demonstrationAnimationId = requestAnimationFrame(animate);
      } else {
        // Animation complete - move to practice phase
        setTimeout(() => {
          this.transitionToPractice(spell);
        }, 1000);
      }
    };
    
    animate();
  }

  /**
   * Draw animated gesture trail
   */
  private drawAnimatedGestureTrail(
    ctx: CanvasRenderingContext2D,
    spell: SpellType,
    progress: number,
    centerX: number,
    centerY: number,
    size: number = 60
  ): void {
    
    ctx.beginPath();
    
    switch (spell) {
      case SpellType.SHIELD:
        // Circle
        const angle = progress * Math.PI * 2;
        ctx.arc(centerX, centerY, size, -Math.PI / 2, -Math.PI / 2 + angle);
        break;
        
      case SpellType.FIREBALL:
        // Horizontal line
        const hEnd = centerX - size + (progress * size * 2);
        ctx.moveTo(centerX - size, centerY);
        ctx.lineTo(hEnd, centerY);
        break;
        
      case SpellType.FROST:
        // Vertical line
        const vEnd = centerY - size + (progress * size * 2);
        ctx.moveTo(centerX, centerY - size);
        ctx.lineTo(centerX, vEnd);
        break;
        
      case SpellType.LIGHTNING:
        // Diagonal line
        const dEnd = progress;
        ctx.moveTo(centerX - size * 0.7, centerY - size * 0.7);
        ctx.lineTo(
          centerX - size * 0.7 + (dEnd * size * 1.4),
          centerY - size * 0.7 + (dEnd * size * 1.4)
        );
        break;
    }
    
    ctx.stroke();
  }

  /**
   * Draw the complete gesture shape as a quiet guide.
   */
  private drawGestureTemplate(
    ctx: CanvasRenderingContext2D,
    spell: SpellType,
    centerX: number,
    centerY: number,
    size: number
  ): void {
    ctx.beginPath();
    switch (spell) {
      case SpellType.SHIELD:
        ctx.arc(centerX, centerY, size, 0, Math.PI * 2);
        break;
      case SpellType.FIREBALL:
        ctx.moveTo(centerX - size, centerY);
        ctx.lineTo(centerX + size, centerY);
        break;
      case SpellType.FROST:
        ctx.moveTo(centerX, centerY - size);
        ctx.lineTo(centerX, centerY + size);
        break;
      case SpellType.LIGHTNING:
        ctx.moveTo(centerX - size * 0.7, centerY - size * 0.7);
        ctx.lineTo(centerX + size * 0.7, centerY + size * 0.7);
        break;
    }
    ctx.stroke();
  }

  /**
   * Get wand position based on spell progress
   */
  private getWandPositionForProgress(spell: SpellType, progress: number, centerX: number, centerY: number, size: number): { x: number; y: number } {
    switch (spell) {
      case SpellType.SHIELD:
        // Circle
        const angle = progress * Math.PI * 2;
        return {
          x: centerX + Math.cos(angle - Math.PI / 2) * size,
          y: centerY + Math.sin(angle - Math.PI / 2) * size
        };
        
      case SpellType.FIREBALL:
        // Horizontal line
        return {
          x: centerX - size + (progress * size * 2),
          y: centerY
        };
        
      case SpellType.FROST:
        // Vertical line
        return {
          x: centerX,
          y: centerY - size + (progress * size * 2)
        };
        
      case SpellType.LIGHTNING:
        // Diagonal line
        return {
          x: centerX - size * 0.7 + (progress * size * 1.4),
          y: centerY - size * 0.7 + (progress * size * 1.4)
        };
        
      default:
        return { x: centerX, y: centerY };
    }
  }

  /**
   * Transition from demonstration to practice
   */
  private transitionToPractice(spell: SpellType): void {
    this.practicePhase = 'practice';
    
    if (this.demonstrationAnimationId) {
      cancelAnimationFrame(this.demonstrationAnimationId);
      this.demonstrationAnimationId = null;
    }
    
    if (this.practiceOverlay) {
      this.practiceOverlay.remove();
    }
    
    // Create smaller reference animation in corner
    this.createReferenceAnimation(spell);
    
    // Show instruction text overlay
    this.showPracticeInstructions(spell);
  }

  /**
   * Create small reference animation in bottom-right
   */
  private createReferenceAnimation(spell: SpellType): void {
    const refContainer = document.createElement('div');
    refContainer.id = 'reference-animation';
    refContainer.style.cssText = `
      position: fixed;
      bottom: 100px;
      right: 20px;
      background: linear-gradient(145deg, rgba(13, 24, 41, 0.96), rgba(23, 52, 74, 0.94));
      border: 1px solid rgba(143, 221, 255, 0.75);
      border-radius: 12px;
      padding: 8px;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.38);
      z-index: 9999;
    `;
    
    refContainer.innerHTML = `
      <p style="color: #9de6ff; font-size: 11px; font-weight: 700; margin-bottom: 4px; text-align: center; font-family: Arial; letter-spacing: 0.08em;">GESTURE GUIDE</p>
      <canvas id="reference-canvas" width="150" height="120"></canvas>
    `;
    
    document.body.appendChild(refContainer);
    
    // Start looping animation
    const canvas = refContainer.querySelector('#reference-canvas') as HTMLCanvasElement;
    if (canvas) {
      this.loopReferenceAnimation(canvas, spell);
    }
  }

  /**
   * Loop reference animation
   */
  private loopReferenceAnimation(canvas: HTMLCanvasElement, spell: SpellType): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    let frame = 0;
    const totalFrames = 120;
    
    const animate = () => {
      if (this.practicePhase !== 'practice' || this.state !== AppState.PRACTICING) {
        return; // Stop animation
      }
      
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      
      const centerX = 82;
      const centerY = 64;
      const gestureSize = 32;
      const progress = (frame % totalFrames) / totalFrames;

      const background = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      background.addColorStop(0, '#101c32');
      background.addColorStop(1, '#17344a');
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Off-hand reminder without a stick figure.
      ctx.shadowBlur = 8;
      ctx.shadowColor = 'rgba(85, 207, 255, 0.8)';
      ctx.fillStyle = '#55cfff';
      ctx.beginPath();
      ctx.arc(18, 32, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#9de6ff';
      ctx.font = '700 7px Arial';
      ctx.textAlign = 'left';
      ctx.fillText('HAND UP', 8, 45);

      ctx.strokeStyle = 'rgba(255, 211, 106, 0.2)';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      this.drawGestureTemplate(ctx, spell, centerX, centerY, gestureSize);

      ctx.save();
      ctx.strokeStyle = '#ffd36a';
      ctx.lineWidth = 3;
      ctx.shadowBlur = 8;
      ctx.shadowColor = 'rgba(255, 211, 106, 0.8)';
      this.drawAnimatedGestureTrail(ctx, spell, progress, centerX, centerY, gestureSize);
      ctx.restore();

      const wandPos = this.getWandPositionForProgress(
        spell,
        progress,
        centerX,
        centerY,
        gestureSize
      );
      ctx.fillStyle = '#fff3c4';
      ctx.beginPath();
      ctx.arc(wandPos.x, wandPos.y, 4, 0, Math.PI * 2);
      ctx.fill();
      
      frame++;
      this.demonstrationAnimationId = requestAnimationFrame(animate);
    };
    
    animate();
  }

  /**
   * Show practice instructions
   */
  private showPracticeInstructions(spell: SpellType): void {
    const overlay = document.createElement('div');
    overlay.id = 'practice-instruction-overlay';
    overlay.className = 'practice-live-banner';
    
    const spellName = spell.toUpperCase();
    const emoji = this.getSpellEmoji(spell);
    
    overlay.innerHTML = `
      <strong>Your turn · ${emoji} ${spellName}</strong>
      <p>Raise left hand → Draw with right hand → Lower left hand</p>
    `;
    
    document.body.appendChild(overlay);
  }

  /**
   * Get emoji for each spell
   */
  private getSpellEmoji(spell: SpellType): string {
    switch (spell) {
      case SpellType.SHIELD:
        return '🛡️';
      case SpellType.FIREBALL:
        return '🔥';
      case SpellType.FROST:
        return '❄️';
      case SpellType.LIGHTNING:
        return '⚡';
      default:
        return '';
    }
  }

  /**
   * Show practice completion screen
   */
  private showPracticeCompletion(): void {
    if (this.practiceOverlay) {
      this.practiceOverlay.remove();
    }
    
    this.practiceOverlay = document.createElement('div');
    this.practiceOverlay.id = 'practice-completion';
    this.practiceOverlay.className = 'game-overlay';
    
    this.practiceOverlay.innerHTML = `
      <section class="game-panel game-panel--compact">
        <div class="game-kicker">Training complete</div>
        <h2 class="game-title game-title--small">Four Spells Mastered</h2>
        <p class="game-copy">You are ready for the haunted hall.</p>
        <div class="spell-list">
          <div>🛡️ Shield · Circle</div>
          <div>🔥 Fireball · Sideways</div>
          <div>❄️ Frost · Up and down</div>
          <div>⚡ Lightning · Diagonal</div>
        </div>
        <button id="continue-to-game-btn" class="game-button game-button--success">Start Playing</button>
      </section>
    `;
    
    document.body.appendChild(this.practiceOverlay);
    
    // Save to localStorage that practice is complete
    localStorage.setItem(this.PRACTICE_STORAGE_KEY, 'true');
    
    // Set up continue button
    const continueBtn = this.practiceOverlay.querySelector('#continue-to-game-btn') as HTMLButtonElement;
    if (continueBtn) {
      continueBtn.addEventListener('click', () => {
        this.exitPracticeMode();
      });
    }
  }

  /**
   * Exit practice mode and start game
   */
  private exitPracticeMode(): void {
    this.cleanupPracticeUI();

    if (this.practiceOverlay) {
      this.practiceOverlay.remove();
      this.practiceOverlay = null;
    }

    this.showCharacterSelection(() => {
      this.isPracticeMode = false;
      this.audioManager.setMusicMode('combat');
      this.initializeGameplayComponents();
      this.inGameplayMode = true;
      this.state = AppState.ACTIVE;
      this.lastRecognizedSpell = null;
      this.spellDisplayTimer = 0;
      console.log('Exiting practice mode - gameplay started');
    });
  }
  
  /**
   * Start calibration after hand selection
   */
  private startCalibration(): void {
    this.state = AppState.CALIBRATING;
    this.calibrator.startCalibration();
    console.log('Calibration started - assume ready stance');
  }

  /**
   * Main application loop processing frames through the pipeline
   * 
   * Pipeline: webcam → pose detection → calibration (if needed) → move recognition → rendering
   * 
   * Includes FPS tracking and frame skipping for mobile optimization.
   * 
   * **Validates: Requirements 1.1, 2.1, 4.1, 9.1**
   */
  private mainLoop = async (): Promise<void> => {
    if (!this.isRunning) return;
    
    const currentTime = performance.now();
    const deltaTime = currentTime - this.lastFrameTime;
    
    // Update FPS tracking
    this.updateFpsTracking(deltaTime);
    
    // Frame rate limiting (20-30 fps target)
    if (deltaTime >= this.frameInterval) {
      this.lastFrameTime = currentTime - (deltaTime % this.frameInterval);
      
      // Frame skipping logic for low FPS
      const shouldSkipFrame = this.shouldSkipFrame();
      
      try {
        if (!shouldSkipFrame) {
          await this.processFrame(deltaTime);
        } else {
          // Skip pose processing but still render to maintain visual feedback
          this.render();
          console.log(`Frame skipped - FPS: ${this.currentFps.toFixed(1)}`);
        }
      } catch (error) {
        console.error('Error processing frame:', error);
        // Continue running despite frame errors
      }
    }
    
    // Continue loop
    this.animationFrameId = requestAnimationFrame(this.mainLoop);
  };

  /**
   * Update FPS tracking with rolling average
   * 
   * Tracks FPS over recent frames and detects sustained low performance.
   * 
   * **Validates: Requirement 1.1**
   */
  private updateFpsTracking(deltaTime: number): void {
    // Calculate instantaneous FPS
    const instantFps = deltaTime > 0 ? 1000 / deltaTime : 0;
    
    // Add to history
    this.fpsHistory.push(instantFps);
    if (this.fpsHistory.length > this.FPS_HISTORY_SIZE) {
      this.fpsHistory.shift();
    }
    
    // Calculate rolling average FPS
    if (this.fpsHistory.length > 0) {
      const sum = this.fpsHistory.reduce((a, b) => a + b, 0);
      this.currentFps = sum / this.fpsHistory.length;
    }
    
    // Check for sustained low FPS
    if (this.currentFps < this.MIN_FPS_THRESHOLD) {
      if (this.lowFpsStartTime === null) {
        this.lowFpsStartTime = performance.now();
      } else {
        const lowFpsDuration = performance.now() - this.lowFpsStartTime;
        if (lowFpsDuration > this.LOW_FPS_WARNING_DURATION) {
          this.showPerformanceWarning();
        }
      }
    } else {
      // FPS recovered
      if (this.lowFpsStartTime !== null) {
        this.lowFpsStartTime = null;
        this.hidePerformanceWarning();
      }
    }
  }

  /**
   * Determine if current frame should be skipped
   * 
   * Frame skipping activates when FPS drops below threshold to reduce processing load.
   * 
   * **Validates: Requirement 1.1**
   */
  private shouldSkipFrame(): boolean {
    if (this.currentFps >= this.MIN_FPS_THRESHOLD) {
      this.frameSkipCounter = 0;
      return false;
    }
    
    // Skip every Nth frame when FPS is low
    this.frameSkipCounter++;
    if (this.frameSkipCounter >= this.FRAME_SKIP_RATIO) {
      this.frameSkipCounter = 0;
      return false; // Process this frame
    }
    
    return true; // Skip this frame
  }

  /**
   * Show performance warning UI
   * 
   * **Validates: Requirement 1.1**
   */
  private showPerformanceWarning(): void {
    if (this.performanceWarning && this.performanceWarning.style.display === 'none') {
      this.performanceWarning.style.display = 'block';
      console.warn(`Performance warning: Sustained low FPS (${this.currentFps.toFixed(1)} fps). Frame skipping enabled.`);
    }
  }

  /**
   * Hide performance warning UI
   * 
   * **Validates: Requirement 1.1**
   */
  private hidePerformanceWarning(): void {
    if (this.performanceWarning && this.performanceWarning.style.display === 'block') {
      this.performanceWarning.style.display = 'none';
      console.log(`Performance recovered: FPS now ${this.currentFps.toFixed(1)}`);
    }
  }

  /**
   * Process a single frame through the component pipeline
   * 
   * @param deltaTime - Time elapsed since last frame (milliseconds)
   * **Validates: Requirements 18.2, 18.3**
   */
  private async processFrame(deltaTime: number): Promise<void> {
    // Step 1: Pose Detection
    const rawLandmarks = await this.poseDetector.processFrame();
    
    if (!rawLandmarks) {
      // No pose detected this frame
      this.render();
      return;
    }
    
    // Apply smoothing if we have previous landmarks
    if (this.previousLandmarks) {
      this.currentLandmarks = this.poseDetector.smoothLandmarks(rawLandmarks, this.previousLandmarks);
    } else {
      this.currentLandmarks = rawLandmarks;
    }
    
    this.previousLandmarks = this.currentLandmarks;
    
    // Step 2: Update Stage 2 components if in gameplay mode
    if (this.inGameplayMode && this.gameEngine) {
      this.updateGameplay(deltaTime);
    }
    
    // Step 3: Spell casting logic
    this.processSpellCasting(deltaTime);
    
    // Step 4: Rendering
    this.render();
  }

  /**
   * Update gameplay components (GameEngine and AIWizard)
   * **Validates: Requirements 17.1, 17.2, 17.3, 18.2, 18.3**
   */
  private updateGameplay(deltaTime: number): void {
    if (!this.gameEngine) return;
    if (this.onlineMatch) {
      this.updateOnlineGameplay(deltaTime);
      return;
    }
    if (!this.aiWizard) return;
    
    // Update game engine (mana regen, round timer, impacts, etc.)
    this.gameEngine.update(deltaTime);
    this.playNewImpactSounds();
    
    // Update AI wizard
    this.aiWizard.update(deltaTime);
    
    // Check if AI wants to cast a spell
    const aiSpell = this.aiWizard.selectSpell(this.gameEngine.getState());
    if (aiSpell) {
      const castResult = this.gameEngine.castAISpell(aiSpell.type);
      
      if (castResult.success) {
        this.audioManager.playSpellCast(aiSpell.type);
        if (aiSpell.type === SpellType.LIGHTNING) {
          this.audioManager.playSpellImpact(aiSpell.type);
        }
        console.log(`🤖 AI cast ${aiSpell.type} (cost: ${castResult.manaCost} mana)`);
      } else {
        console.log(`🤖 AI spell cast failed: ${castResult.reason}`);
      }
    }
    
    // Check for round end
    const roundResult = this.gameEngine.checkRoundEnd();
    if (roundResult && !this.roundEndShown) {
      this.roundEndShown = true;
      this.handleRoundEnd(roundResult.winner);
    }
  }

  private updateOnlineGameplay(deltaTime: number): void {
    if (!this.onlineMatch || !this.gameEngine) return;
    if (this.onlineMatch.isHost) {
      this.gameEngine.update(deltaTime);
      this.playNewImpactSounds();
      this.onlineMatch.stateBroadcastTimer += deltaTime;
      if (this.onlineMatch.stateBroadcastTimer >= 100) {
        this.onlineMatch.stateBroadcastTimer = 0;
        void this.broadcastOnlineState();
      }
      const roundResult = this.gameEngine.checkRoundEnd();
      if (roundResult && !this.roundEndShown) {
        this.roundEndShown = true;
        void this.broadcastOnlineState();
        this.handleRoundEnd(roundResult.winner);
      }
    }
  }

  private playNewImpactSounds(): void {
    if (!this.gameEngine) return;
    const state = this.gameEngine.getState();

    const playStatusImpact = (
      status: WizardStatusEffect | null,
      previous: WizardStatusEffect | null
    ) => {
      if (!status || status === previous || status === 'stunned') return;
      this.audioManager.playSpellImpact(
        status === 'frozen' ? SpellType.FROST : SpellType.FIREBALL
      );
    };

    playStatusImpact(state.playerWizard.statusEffect, this.lastPlayerAudioStatus);
    playStatusImpact(state.aiWizard.statusEffect, this.lastAIAudioStatus);
    this.lastPlayerAudioStatus = state.playerWizard.statusEffect;
    this.lastAIAudioStatus = state.aiWizard.statusEffect;
  }

  /**
   * Handle round end
   */
  private handleRoundEnd(winner: 'player' | 'ai' | 'draw'): void {
    console.log(`Round ended! Winner: ${winner}`);
    
    // Show round end screen
    const roundEndOverlay = document.createElement('div');
    roundEndOverlay.className = 'game-overlay';
    
    const aiName = this.onlineMatch
      ? 'Rival'
      : getCharacterDefinition(this.aiCharacter)?.name ?? 'The Warden';
    const localWon = this.onlineMatch
      ? (this.onlineMatch.isHost ? winner === 'player' : winner === 'ai')
      : winner === 'player';
    const localLost = winner !== 'draw' && !localWon;
    const winnerText = winner === 'draw' ? 'Draw' : localWon ? 'You Win' : `${aiName} Wins`;
    const eyebrow = winner === 'draw' ? 'Round complete' : localLost ? 'Round lost' : 'Victory';
    const emoji = winner === 'draw' ? '◆' : localWon ? '✦' : '☾';
    
    if (!this.gameEngine) return;
    const playerScore = this.gameEngine.getPlayerScore();
    const aiScore = this.gameEngine.getAIScore();
    const localScore = this.onlineMatch?.isHost === false ? aiScore : playerScore;
    const rivalScore = this.onlineMatch?.isHost === false ? playerScore : aiScore;
    const actionLabel = this.onlineMatch ? 'Return to Lobby' : 'Play Again';
    
    roundEndOverlay.innerHTML = `
      <section class="game-panel game-panel--compact">
        <div class="game-kicker">${eyebrow}</div>
        <div class="spell-result-emoji">${emoji}</div>
        <h2 class="game-title game-title--small">${winnerText}</h2>
        <div class="spell-list">
          <div>Your score · ${localScore}</div>
          <div>${this.onlineMatch ? 'Rival' : 'AI'} score · ${rivalScore}</div>
        </div>
        <button id="play-again-btn" class="game-button">${actionLabel}</button>
      </section>
    `;
    
    document.body.appendChild(roundEndOverlay);
    
    // Set up play again button
    const playAgainBtn = roundEndOverlay.querySelector('#play-again-btn') as HTMLButtonElement;
    if (playAgainBtn) {
      playAgainBtn.addEventListener('click', () => {
        roundEndOverlay.remove();
        if (this.onlineMatch) {
          void this.returnToOnlineLobby();
          return;
        }
        this.randomizeScene();
        this.showCharacterSelection(() => {
          this.initializeGameplayComponents();
          this.lastPlayerAudioStatus = null;
          this.lastAIAudioStatus = null;
        });
      });
    }
  }
  
  /**
   * Process spell casting (SKIP-CALIBRATION branch)
   */
  private processSpellCasting(deltaTime: number): void {
    if (!this.currentLandmarks) return;
    
    // Remove initial instructions once landmarks are detected
    this.removeInitialInstructions();

    // Status effects lock local input until their timer expires.
    const localWizard = this.onlineMatch && !this.onlineMatch.isHost
      ? this.gameEngine?.getAIWizard()
      : this.gameEngine?.getPlayerWizard();
    if (this.inGameplayMode && localWizard?.statusEffect) {
      this.offHandArmed = false;
      this.currentTrail = [];
      return;
    }
    
    const leftWrist = this.currentLandmarks.points[15]; // OFF-HAND
    const rightWrist = this.currentLandmarks.points[16]; // WAND HAND
    const leftShoulder = this.currentLandmarks.points[11];
    const rightShoulder = this.currentLandmarks.points[12];
    
    if (!leftWrist || !rightWrist || !leftShoulder || !rightShoulder) return;
    
    const shoulderY = (leftShoulder.y + rightShoulder.y) / 2;
    const offHandDelta = shoulderY - leftWrist.y;
    const offHandRaised = offHandDelta > 0.0;
    
    // State machine for off-hand
    if (offHandRaised && !this.offHandArmed) {
      // Off-hand raised - ARM spell casting
      this.offHandArmed = true;
      this.currentTrail = [];
    } else if (!offHandRaised && this.offHandArmed) {
      // Off-hand dropped - CAST spell
      this.offHandArmed = false;
      this.castSpell();
    }
    
    // Record wand trail when armed
    if (this.offHandArmed && rightWrist.visibility > 0.5) {
      this.currentTrail.push({ x: rightWrist.x, y: rightWrist.y });
      
      // Limit trail length
      if (this.currentTrail.length > 100) {
        this.currentTrail.shift();
      }
    }
    
    // Update spell display timer
    if (this.lastRecognizedSpell) {
      this.spellDisplayTimer += deltaTime;
      if (this.spellDisplayTimer > this.SPELL_DISPLAY_DURATION) {
        this.lastRecognizedSpell = null;
      }
    }
  }
  
  /**
   * Cast spell - recognize gesture and pass to GameEngine
   * **Validates: Requirements 14.8, 15.2, 18.1**
   */
  private castSpell(): void {
    if (this.currentTrail.length < 10) {
      return;
    }
    
    // Initialize gesture recognizer if not exists
    if (!this.gestureRecognizer) {
      this.gestureRecognizer = new GestureRecognizer();
    }
    
    // Convert trail to Stroke format
    const stroke: Stroke = {
      points: this.currentTrail,
      timestamp: Date.now()
    };
    
    // Recognize the gesture
    const result = this.gestureRecognizer.recognize(stroke);
    
    if (result) {
      this.lastRecognizedSpell = result;
      this.spellDisplayTimer = 0;
      
      // Check if we're in practice mode
      if (this.isPracticeMode && this.state === AppState.PRACTICING) {
        this.handlePracticeSpellCast(result);
      } 
      // Check if we're in gameplay mode (Stage 2)
      else if (this.inGameplayMode && this.gameEngine) {
        this.handleGameplaySpellCast(result);
      }
    }
    
    // Clear trail
    this.currentTrail = [];
  }

  /**
   * Handle spell cast during gameplay mode (Stage 2)
   * **Validates: Requirements 14.8, 15.2, 18.1**
   */
  private handleGameplaySpellCast(spell: RecognizedSpell): void {
    if (!this.gameEngine) return;
    if (this.onlineMatch) {
      this.handleOnlineSpellCast(spell);
      return;
    }
    if (!this.aiWizard) return;
    
    // Cast player spell through GameEngine
    const castResult = this.gameEngine.castPlayerSpell(spell);
    
    if (castResult.success) {
      this.audioManager.playSpellCast(spell.type);
      if (spell.type === SpellType.LIGHTNING) {
        this.audioManager.playSpellImpact(spell.type);
      }
      console.log(`✓ Player cast ${spell.type} (cost: ${castResult.manaCost} mana)`);
      
      // Record successful cast for AI adaptive difficulty
      this.aiWizard.recordPlayerCast(spell.type, true);
      
      // Check for taunt triggers
      this.aiWizard.triggerTaunt('player_cast', this.gameEngine.getState());
    } else {
      this.lastRecognizedSpell = null;
      this.spellDisplayTimer = 0;
      console.log(`✗ Spell cast failed: ${castResult.reason}`);
      
      // Record failed cast
      this.aiWizard.recordPlayerCast(spell.type, false);
      
      // Display failure message
      this.showSpellCastFailure(castResult.reason || 'Unknown error');
    }
  }

  private handleOnlineSpellCast(spell: RecognizedSpell): void {
    if (!this.onlineMatch || !this.gameEngine) return;

    if (this.onlineMatch.isHost) {
      const result = this.gameEngine.castPlayerSpell(spell);
      if (result.success) {
        this.audioManager.playSpellCast(spell.type);
        if (spell.type === SpellType.LIGHTNING) this.audioManager.playSpellImpact(spell.type);
        void this.broadcastOnlineState();
      } else {
        this.lastRecognizedSpell = null;
        this.showSpellCastFailure(result.reason || 'Spell rejected');
      }
      return;
    }

    if (this.onlineCastPending) {
      this.lastRecognizedSpell = null;
      this.showSpellCastFailure('Waiting for the last spell');
      return;
    }
    const wizard = this.gameEngine.getAIWizard();
    const manaCost = this.spellSystem?.getManaCost(spell.type) ?? 0;
    if (wizard.statusEffect || wizard.currentCast || wizard.mana < manaCost) {
      this.lastRecognizedSpell = null;
      this.showSpellCastFailure(
        wizard.statusEffect ? wizard.statusEffect : wizard.currentCast ? 'already casting' : 'insufficient mana'
      );
      return;
    }
    this.onlineCastPending = true;
    void this.multiplayer?.sendMatchEvent('cast_spell', { spell: spell.type }).catch(error => {
      this.onlineCastPending = false;
      this.showSpellCastFailure(error instanceof Error ? error.message : 'Network cast failed');
    });
  }

  /**
   * Show spell cast failure message
   */
  private showSpellCastFailure(reason: string): void {
    const failureOverlay = document.createElement('div');
    failureOverlay.style.cssText = `
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      background: rgba(255, 0, 0, 0.9);
      color: white;
      padding: 20px 40px;
      border-radius: 10px;
      font-size: 24px;
      font-weight: bold;
      z-index: 10000;
      pointer-events: none;
    `;
    failureOverlay.textContent = `Fizzle! ${reason}`;
    document.body.appendChild(failureOverlay);
    
    // Remove after 1.5 seconds
    setTimeout(() => {
      failureOverlay.remove();
    }, 1500);
  }

  /**
   * Handle spell cast during practice mode
   */
  private handlePracticeSpellCast(spell: RecognizedSpell): void {
    const targetSpell = this.practiceSpells[this.currentPracticeIndex];
    
    // Check if the cast spell matches the target
    if (spell.type === targetSpell) {
      this.audioManager.playSpellCast(spell.type);
      if (spell.type !== SpellType.SHIELD) {
        this.audioManager.playSpellImpact(spell.type);
      }
      console.log(`✓ Correct spell cast: ${spell.type}`);
      
      // Clean up current practice UI
      this.cleanupPracticeUI();
      
      // Move to next spell after showing result
      setTimeout(() => {
        this.currentPracticeIndex++;
        this.showPracticeSpell();
      }, 2000);
    } else {
      console.log(`✗ Wrong spell. Expected ${targetSpell}, got ${spell.type}`);
      // Let them try again - no penalty
    }
  }

  /**
   * Clean up practice UI elements
   */
  private cleanupPracticeUI(): void {
    // Remove reference animation
    const refAnim = document.getElementById('reference-animation');
    if (refAnim) refAnim.remove();
    
    // Remove instruction overlay
    const instrOverlay = document.getElementById('practice-instruction-overlay');
    if (instrOverlay) instrOverlay.remove();
    
    // Cancel animation
    if (this.demonstrationAnimationId) {
      cancelAnimationFrame(this.demonstrationAnimationId);
      this.demonstrationAnimationId = null;
    }
  }
  
  // Track last log time for wrist detection
  private lastWristLogTime: number = 0;
  private wristStatusOverlay: HTMLDivElement | null = null;
  
  /**
   * Render skeleton and spell effects on canvas
   */
  private renderSkeletonAndSpells(): void {
    if (!this.currentLandmarks) return;
    
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    
    // Clear the visible canvas using logical CSS pixels.
    const canvasSize = this.renderer.getDimensions();
    ctx.clearRect(0, 0, canvasSize.width, canvasSize.height);

    // Keep the selected haunted scene behind practice and combat.
    this.renderer.drawHauntedHouseBackground();
    
    // Draw skeleton
    this.drawSkeleton(ctx);
    
    // Draw wand trail (golden)
    if (this.offHandArmed && this.currentTrail.length > 1) {
      ctx.strokeStyle = 'rgba(255, 215, 0, 0.8)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      
      ctx.beginPath();
      const first = this.normalizedToCanvas(this.currentTrail[0].x, this.currentTrail[0].y);
      ctx.moveTo(first.x, first.y);
      
      for (let i = 1; i < this.currentTrail.length; i++) {
        const point = this.normalizedToCanvas(this.currentTrail[i].x, this.currentTrail[i].y);
        ctx.lineTo(point.x, point.y);
      }
      
      ctx.stroke();
    }
    
    // Draw blue glow on off-hand wrist when armed
    if (this.offHandArmed) {
      const leftWrist = this.currentLandmarks.points[15];
      if (leftWrist && leftWrist.visibility > 0.5) {
        const pos = this.normalizedToCanvas(leftWrist.x, leftWrist.y);
        
        // Outer glow
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 30, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 191, 255, 0.3)';
        ctx.fill();
        
        // Inner glow
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 15, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 191, 255, 0.6)';
        ctx.fill();
        
        // Core
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(135, 206, 250, 1.0)';
        ctx.fill();
      }
    }
  }
  
  /**
   * Draw skeleton stick figure
   */
  private drawSkeleton(ctx: CanvasRenderingContext2D): void {
    if (!this.currentLandmarks) return;
    
    const points = this.currentLandmarks.points;
    
    // Helper to draw a line between two landmarks
    const drawLine = (idx1: number, idx2: number, color: string = 'rgba(0, 255, 0, 0.6)', width: number = 2) => {
      const p1 = points[idx1];
      const p2 = points[idx2];
      if (!p1 || !p2 || p1.visibility < 0.5 || p2.visibility < 0.5) return;
      
      const pos1 = this.normalizedToCanvas(p1.x, p1.y);
      const pos2 = this.normalizedToCanvas(p2.x, p2.y);
      
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(pos1.x, pos1.y);
      ctx.lineTo(pos2.x, pos2.y);
      ctx.stroke();
    };
    
    // Helper to draw a point
    const drawPoint = (idx: number, color: string = 'rgba(255, 255, 0, 0.8)', radius: number = 4) => {
      const p = points[idx];
      if (!p || p.visibility < 0.5) return;
      
      const pos = this.normalizedToCanvas(p.x, p.y);
      
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      ctx.fill();
    };
    
    // Torso
    drawLine(11, 12); // Shoulders
    drawLine(11, 23); // Left shoulder to hip
    drawLine(12, 24); // Right shoulder to hip
    drawLine(23, 24); // Hips
    
    // Left arm
    drawLine(11, 13, 'rgba(0, 255, 255, 0.6)', 3); // Shoulder to elbow
    drawLine(13, 15, 'rgba(0, 191, 255, 0.7)', 3); // Elbow to wrist (OFF-HAND)
    
    // Right arm
    drawLine(12, 14, 'rgba(255, 215, 0, 0.6)', 3); // Shoulder to elbow
    drawLine(14, 16, 'rgba(255, 215, 0, 0.7)', 3); // Elbow to wrist (WAND HAND)
    
    // Head
    drawLine(0, 11); // Nose to left shoulder
    drawLine(0, 12); // Nose to right shoulder
    
    // Key points
    drawPoint(0, 'rgba(255, 100, 100, 0.9)', 6); // Nose
    drawPoint(11, 'rgba(0, 255, 255, 0.9)', 5); // Left shoulder
    drawPoint(12, 'rgba(255, 215, 0, 0.9)', 5); // Right shoulder
    drawPoint(15, 'rgba(0, 191, 255, 1.0)', 7); // Left wrist (OFF-HAND)
    drawPoint(16, 'rgba(255, 215, 0, 1.0)', 7); // Right wrist (WAND HAND)
  }
  
  /**
   * Convert normalized coordinates to canvas pixels
   */
  private normalizedToCanvas(x: number, y: number): { x: number; y: number } {
    return this.renderer.normalizedToPixels(x, y);
  }
  
  /**
   * Render spell result using HTML overlay
   */
  private renderSpellResultHTML(): void {
    if (!this.lastRecognizedSpell) {
      if (this.spellOverlay) {
        this.spellOverlay.style.display = 'none';
      }
      return;
    }
    
    // Create overlay if it doesn't exist
    if (!this.spellOverlay) {
      this.spellOverlay = document.createElement('div');
      this.spellOverlay.className = 'spell-result-toast';
      this.spellOverlay.setAttribute('role', 'status');
      this.spellOverlay.setAttribute('aria-live', 'polite');
      document.body.appendChild(this.spellOverlay);
    }
    
    this.spellOverlay.style.display = 'flex';
    
    const spell = this.lastRecognizedSpell;
    const emoji = spell.type === SpellType.SHIELD ? '🛡️' : spell.type === SpellType.LIGHTNING ? '⚡' : spell.type === SpellType.FIREBALL ? '🔥' : '❄️';
    
    this.spellOverlay.innerHTML = `
      <canvas id="spell-shape-canvas" class="spell-result-shape" width="104" height="104"></canvas>
      <div class="spell-result-details">
        <span class="spell-result-label">Spell cast</span>
        <div class="spell-result-row">
          <span class="spell-result-emoji">${emoji}</span>
          <strong class="spell-result-name">${spell.type}</strong>
        </div>
      </div>
    `;
    
    // Draw the perfect shape on the canvas
    const canvas = this.spellOverlay.querySelector('#spell-shape-canvas') as HTMLCanvasElement;
    if (canvas) {
      this.drawPerfectShape(canvas, spell.type);
    }
  }

  /**
   * Draw perfect shape representation for each spell type
   */
  private drawPerfectShape(canvas: HTMLCanvasElement, spellType: SpellType): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const size = canvas.width * 0.31;
    
    const stroke = ctx.createLinearGradient(20, 20, canvas.width - 20, canvas.height - 20);
    stroke.addColorStop(0, '#91e8ff');
    stroke.addColorStop(1, '#e2c68b');
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    
    switch (spellType) {
      case SpellType.SHIELD:
        // Perfect circle
        ctx.beginPath();
        ctx.arc(centerX, centerY, size, 0, Math.PI * 2);
        ctx.stroke();
        break;
        
      case SpellType.FIREBALL:
        // Horizontal line
        ctx.beginPath();
        ctx.moveTo(centerX - size, centerY);
        ctx.lineTo(centerX + size, centerY);
        ctx.stroke();
        break;
        
      case SpellType.FROST:
        // Vertical line
        ctx.beginPath();
        ctx.moveTo(centerX, centerY - size);
        ctx.lineTo(centerX, centerY + size);
        ctx.stroke();
        break;
        
      case SpellType.LIGHTNING:
        // Diagonal line (top-left to bottom-right)
        const diagonalSize = size * 0.8;
        ctx.beginPath();
        ctx.moveTo(centerX - diagonalSize, centerY - diagonalSize);
        ctx.lineTo(centerX + diagonalSize, centerY + diagonalSize);
        ctx.stroke();
        break;
    }
  }
  
  /**
   * Render wrist status using HTML overlay (smaller, cleaner)
   */
  /**
   * Render wrist status using HTML overlay (smaller, cleaner)
   */
  private renderWristStatusHTML(): void {
    if (!this.currentLandmarks) {
      if (this.wristStatusOverlay) {
        this.wristStatusOverlay.innerHTML = '<div style="color: #ff6b6b;">❌ No pose detected</div>';
      }
      return;
    }
    
    // Create overlay if it doesn't exist
    if (!this.wristStatusOverlay) {
      this.wristStatusOverlay = document.createElement('div');
      this.wristStatusOverlay.style.cssText = `
        position: fixed;
        top: 10px;
        left: 10px;
        background: rgba(0, 0, 0, 0.85);
        color: white;
        padding: 10px 15px;
        border-radius: 8px;
        font-family: monospace;
        font-size: 12px;
        z-index: 9999;
        line-height: 1.5;
      `;
      document.body.appendChild(this.wristStatusOverlay);
    }
    
    const leftWrist = this.currentLandmarks.points[15]; // LEFT_WRIST
    const rightWrist = this.currentLandmarks.points[16]; // RIGHT_WRIST
    const leftShoulder = this.currentLandmarks.points[11]; // LEFT_SHOULDER
    const rightShoulder = this.currentLandmarks.points[12]; // RIGHT_SHOULDER
    const shoulderY = (leftShoulder.y + rightShoulder.y) / 2;
    
    let html = '<div style="color: #00ff00; font-weight: bold; margin-bottom: 8px;">🧙 SPELL CASTING MODE</div>';
    html += '<div style="color: #ffff00; font-size: 10px; margin-bottom: 8px;">Right=Wand | Left=Off-hand | Raise left to arm</div>';
    
    // Off-hand status (LEFT)
    if (leftWrist && leftWrist.visibility > 0.5) {
      const leftDelta = shoulderY - leftWrist.y;
      const leftRaised = leftDelta > 0.0;
      const status = this.offHandArmed ? '🔵 ARMED' : (leftRaised ? '⬆️ UP' : '⬇️ DOWN');
      const color = this.offHandArmed ? '#00bfff' : (leftRaised ? '#ffd700' : '#888');
      html += `<div style="color: ${color}; font-weight: bold;">OFF-HAND: ${status}</div>`;
      html += `<div style="color: #888; font-size: 10px; margin-left: 10px;">vis: ${(leftWrist.visibility * 100).toFixed(0)}% | delta: ${leftDelta.toFixed(3)}</div>`;
    } else {
      html += '<div style="color: #ff6b6b;">OFF-HAND: ❌ NOT DETECTED</div>';
    }
    
    html += '<div style="margin: 5px 0;"></div>';
    
    // Wand hand status (RIGHT)
    if (rightWrist && rightWrist.visibility > 0.5) {
      html += `<div style="color: #ffd700; font-weight: bold;">WAND: ${this.offHandArmed ? '✏️ DRAWING' : '⚪ IDLE'}</div>`;
      html += `<div style="color: #888; font-size: 10px; margin-left: 10px;">trail: ${this.currentTrail.length} points</div>`;
    } else {
      html += '<div style="color: #ff6b6b;">WAND: ❌ NOT DETECTED</div>';
    }
    
    html += '<div style="color: #666; font-size: 10px; margin-top: 8px;">Drop left hand to cast</div>';
    
    this.wristStatusOverlay.innerHTML = html;
  }
  
  /**
   * Log wrist detection status (every 1 second)
   */
  private logWristDetection(): void {
    if (!this.currentLandmarks) return;
    
    const currentTime = performance.now();
    if (currentTime - this.lastWristLogTime < 1000) return; // Log every 1 second
    
    this.lastWristLogTime = currentTime;
    
    const leftWrist = this.currentLandmarks.points[15]; // LEFT_WRIST
    const rightWrist = this.currentLandmarks.points[16]; // RIGHT_WRIST
    const leftElbow = this.currentLandmarks.points[13]; // LEFT_ELBOW
    const rightElbow = this.currentLandmarks.points[14]; // RIGHT_ELBOW
    const leftShoulder = this.currentLandmarks.points[11]; // LEFT_SHOULDER
    const rightShoulder = this.currentLandmarks.points[12]; // RIGHT_SHOULDER
    const nose = this.currentLandmarks.points[0]; // NOSE
    
    const shoulderY = (leftShoulder.y + rightShoulder.y) / 2;
    
    console.log('═══════════════════════════════════════');
    console.log('👋 COMPREHENSIVE BODY TRACKING');
    console.log('═══════════════════════════════════════');
    
    // NOSE
    if (nose) {
      console.log(`NOSE: (${nose.x.toFixed(3)}, ${nose.y.toFixed(3)}) | vis: ${nose.visibility.toFixed(3)}`);
    }
    console.log('');
    
    // SHOULDERS
    console.log(`SHOULDERS:`);
    console.log(`  Left:  (${leftShoulder.x.toFixed(3)}, ${leftShoulder.y.toFixed(3)}) | vis: ${leftShoulder.visibility.toFixed(3)}`);
    console.log(`  Right: (${rightShoulder.x.toFixed(3)}, ${rightShoulder.y.toFixed(3)}) | vis: ${rightShoulder.visibility.toFixed(3)}`);
    console.log(`  Average Y: ${shoulderY.toFixed(3)}`);
    console.log('');
    
    // ELBOWS
    console.log(`ELBOWS:`);
    if (leftElbow) {
      const leftElbowDelta = shoulderY - leftElbow.y;
      console.log(`  Left:  (${leftElbow.x.toFixed(3)}, ${leftElbow.y.toFixed(3)}) | vis: ${leftElbow.visibility.toFixed(3)} | delta: ${leftElbowDelta.toFixed(3)}`);
    } else {
      console.log(`  Left: ❌ NOT DETECTED`);
    }
    if (rightElbow) {
      const rightElbowDelta = shoulderY - rightElbow.y;
      console.log(`  Right: (${rightElbow.x.toFixed(3)}, ${rightElbow.y.toFixed(3)}) | vis: ${rightElbow.visibility.toFixed(3)} | delta: ${rightElbowDelta.toFixed(3)}`);
    } else {
      console.log(`  Right: ❌ NOT DETECTED`);
    }
    console.log('');
    
    // WRISTS (detailed)
    console.log(`WRISTS:`);
    if (leftWrist) {
      const leftDelta = shoulderY - leftWrist.y;
      const leftRaised = leftDelta > 0.0; // LOWERED THRESHOLD from 0.1 to 0.0
      console.log(`  Left:  (${leftWrist.x.toFixed(3)}, ${leftWrist.y.toFixed(3)}, z:${leftWrist.z.toFixed(3)}) | vis: ${leftWrist.visibility.toFixed(3)}`);
      console.log(`         Delta from shoulder: ${leftDelta.toFixed(3)} | ${leftRaised ? '⬆️ RAISED' : '⬇️ DOWN'}`);
    } else {
      console.log(`  Left: ❌ NOT DETECTED`);
    }
    
    if (rightWrist) {
      const rightDelta = shoulderY - rightWrist.y;
      const rightRaised = rightDelta > 0.0; // LOWERED THRESHOLD from 0.1 to 0.0
      console.log(`  Right: (${rightWrist.x.toFixed(3)}, ${rightWrist.y.toFixed(3)}, z:${rightWrist.z.toFixed(3)}) | vis: ${rightWrist.visibility.toFixed(3)}`);
      console.log(`         Delta from shoulder: ${rightDelta.toFixed(3)} | ${rightRaised ? '⬆️ RAISED' : '⬇️ DOWN'}`);
    } else {
      console.log(`  Right: ❌ NOT DETECTED`);
    }
    
    console.log('');
    console.log(`💡 TIP: Wrist just needs to be at/above shoulder level (delta > 0.0)`);
    console.log('═══════════════════════════════════════');
  }

  /**
   * Process calibration with current landmarks
   * 
   * **Validates: Requirements 2.1, 2.2, 2.3**
   */
  private processCalibration(): void {
    if (!this.currentLandmarks) return;
    
    const calState = this.calibrator.getState();
    
    // Update calibration UI with guard detection status
    const isGuardDetected = this.calibrator.isInGuardPosition(this.currentLandmarks);
    this.calibrationUI.setGuardDetected(isGuardDetected);
    
    // Record calibration frame
    if (calState === CalibrationState.WAITING_FOR_READY_STANCE || 
        calState === CalibrationState.RECORDING) {
      this.calibrator.recordFrame(this.currentLandmarks);
    }
    
    // Check if calibration completed
    if (calState === CalibrationState.COMPLETED) {
      this.onCalibrationComplete();
    }
    
    // Show retry button if calibration failed
    if (calState === CalibrationState.FAILED) {
      const retryBtn = document.getElementById('retry-calibration-btn') as HTMLButtonElement;
      if (retryBtn) {
        retryBtn.style.display = 'block';
      }
    }
  }

  /**
   * Handle calibration completion
   * 
   * Initializes spell casting components and transitions to active state.
   * 
   * **Validates: Requirements 2.1, 4.1**
   */
  private onCalibrationComplete(): void {
    console.log('Calibration completed successfully');
    
    if (this.calibrationCompleted) return;
    this.calibrationCompleted = true;
    
    // Get baseline data
    this.baseline = this.calibrator.getBaseline();
    
    if (!this.baseline) {
      console.error('Calibration completed but no baseline data available');
      return;
    }

    // Initialize StrokeCapture and GestureRecognizer
    this.strokeCapture = new StrokeCapture();
    this.gestureRecognizer = new GestureRecognizer();
    console.log('Spell casting components initialized');

    // TODO: Initialize threshold tuning UI for spell casting thresholds
    // this.tuningUI = new ThresholdTuningUI(...);
    console.log('Threshold tuning UI will be initialized here');
    
    // Transition to active state after a brief delay to show completion message
    setTimeout(() => {
      // Remove calibration text overlay
      const overlay = document.getElementById('calibration-text-overlay');
      if (overlay) overlay.remove();
      
      this.hideVideoPreview();
      // Transition to active state
      this.state = AppState.ACTIVE;
      console.log('Application now active - spell casting enabled');
      
      // Start renderer
      this.renderer.start();
    }, 1000); // 1 second delay to show completion message
  }

  /**
   * Process spell casting with current landmarks
   * 
   * **Validates: Requirements 4.1, 5.1, 6.1, 8.1**
   */
  private processMoveRecognition(deltaTime: number): void {
    if (!this.currentLandmarks || !this.baseline || !this.strokeCapture || !this.gestureRecognizer) return;

    // Update stroke capture with current landmarks and baseline
    this.strokeCapture.update(this.currentLandmarks, this.baseline, deltaTime);
    
    // Check if spell was cast
    const stroke = this.strokeCapture.getStroke();
    
    if (stroke) {
      console.log(`🎯 Spell cast detected! Stroke has ${stroke.points.length} points`);
      console.log(`   First 5 points:`, stroke.points.slice(0, 5).map(p => `(${p.x.toFixed(2)},${p.y.toFixed(2)})`));
      console.log(`   Last 5 points:`, stroke.points.slice(-5).map(p => `(${p.x.toFixed(2)},${p.y.toFixed(2)})`));
      
      // Recognize spell
      const recognizedSpell = this.gestureRecognizer.recognize(stroke);
      
      if (recognizedSpell) {
        console.log(`🔮 Recognition results:`);
        console.log(`   Winner: ${recognizedSpell.type} (confidence: ${(recognizedSpell.confidence * 100).toFixed(1)}%, score: ${recognizedSpell.matchScore.toFixed(3)})`);
        
        // Store for display
        this.lastRecognizedSpell = recognizedSpell;
        this.spellDisplayTimer = this.SPELL_DISPLAY_DURATION;
      } else {
        console.log(`🔮 No spell recognized (rejected)`);
      }
    }
    
    // Update spell display timer
    if (this.spellDisplayTimer > 0) {
      this.spellDisplayTimer = Math.max(0, this.spellDisplayTimer - deltaTime);
      if (this.spellDisplayTimer === 0) {
        this.lastRecognizedSpell = null;
      }
    }
    
    // Update renderer with current state
    this.renderer.updateState({
      detectedMoves: [],
      landmarks: this.currentLandmarks,
      baseline: this.baseline,
      spell: {
        offHandState: this.strokeCapture.getOffHandState(),
        trail: this.strokeCapture.getWandTrail(),
        recognizedSpell: this.lastRecognizedSpell,
        allScores: null
      },
      debug: {
        thresholds: {},
        cooldowns: {},
        stamina: 100, // Removed simulatedStamina - now using GameEngine mana
        fps: this.currentFps
      }
    });
  }

  /**
   * Render the current frame
   * 
   * **Validates: Requirements 9.1, 9.2, 25.1-25.5, 18.4**
   */
  private render(): void {
    if (this.state === AppState.CALIBRATING) {
      // Render calibration UI
      const calState = this.calibrator.getState();
      const progress = this.calibrator.getProgress();
      this.calibrationUI.render(calState, progress);
      
      // Display baseline data if completed
      if (calState === CalibrationState.COMPLETED && this.baseline) {
        this.displayBaselineData();
      }
    } else if (this.state === AppState.ACTIVE || this.state === AppState.PRACTICING) {
      // Render skeleton + spell effects (Stage 1)
      this.renderSkeletonAndSpells();
      if (this.wristStatusOverlay) {
        this.wristStatusOverlay.remove();
        this.wristStatusOverlay = null;
      }
      this.renderSpellResultHTML();
      
      // Render game UI if in gameplay mode (Stage 2)
      if (this.inGameplayMode && this.gameEngine) {
        this.renderGameUI();
      }
    }
  }

  /**
   * Render game UI (Stage 2)
   * **Validates: Requirements 25.1-25.5, 18.4**
   */
  private renderGameUI(): void {
    if (!this.gameEngine) return;
    
    const gameState = this.gameEngine.getState();
    const playerName = this.onlineMatch
      ? (this.onlineMatch.isHost ? this.multiplayer?.guest.name : this.onlineMatch.opponent.name)
      : getCharacterDefinition(gameState.playerWizard.characterId)?.name;
    const aiName = this.onlineMatch
      ? (this.onlineMatch.isHost ? this.onlineMatch.opponent.name : this.multiplayer?.guest.name)
      : getCharacterDefinition(gameState.aiWizard.characterId)?.name;
    
    // Update renderer with game state
    this.renderer.updateState({
      game: {
        roundTimer: this.gameEngine.getFormattedTimer(),
        playerScore: gameState.playerScore,
        aiScore: gameState.aiScore,
        playerCombo: gameState.playerCombo,
        aiCombo: gameState.aiCombo,
        playerHealth: gameState.playerWizard.health,
        aiHealth: gameState.aiWizard.health,
        playerMana: gameState.playerWizard.mana,
        aiMana: gameState.aiWizard.mana,
        playerCasting: gameState.playerWizard.currentCast,
        aiCasting: gameState.aiWizard.currentCast,
        playerShield: gameState.playerWizard.activeShield,
        aiShield: gameState.aiWizard.activeShield,
        playerShieldCharges: gameState.playerWizard.shieldCharges,
        aiShieldCharges: gameState.aiWizard.shieldCharges,
        playerCharacter: gameState.playerWizard.characterId,
        aiCharacter: gameState.aiWizard.characterId,
        playerName,
        aiName,
        playerStatus: gameState.playerWizard.statusEffect,
        aiStatus: gameState.aiWizard.statusEffect,
        playerStatusTime: gameState.playerWizard.statusTimeRemaining,
        aiStatusTime: gameState.aiWizard.statusTimeRemaining,
        tauntText: this.aiWizard?.getCurrentTaunt() || undefined
      }
    });
    
    // Draw game UI on canvas
    this.renderer.drawGameUI({
      roundTimer: this.gameEngine.getFormattedTimer(),
      playerScore: gameState.playerScore,
      aiScore: gameState.aiScore,
      playerCombo: gameState.playerCombo,
      aiCombo: gameState.aiCombo,
      playerHealth: gameState.playerWizard.health,
      aiHealth: gameState.aiWizard.health,
      playerMana: gameState.playerWizard.mana,
      aiMana: gameState.aiWizard.mana,
      playerCasting: gameState.playerWizard.currentCast,
      aiCasting: gameState.aiWizard.currentCast,
      playerShield: gameState.playerWizard.activeShield,
      aiShield: gameState.aiWizard.activeShield,
      playerShieldCharges: gameState.playerWizard.shieldCharges,
      aiShieldCharges: gameState.aiWizard.shieldCharges,
      playerCharacter: gameState.playerWizard.characterId,
      aiCharacter: gameState.aiWizard.characterId,
      playerName,
      aiName,
      playerStatus: gameState.playerWizard.statusEffect,
      aiStatus: gameState.aiWizard.statusEffect,
      playerStatusTime: gameState.playerWizard.statusTimeRemaining,
      aiStatusTime: gameState.aiWizard.statusTimeRemaining,
      tauntText: this.aiWizard?.getCurrentTaunt() || undefined
    });
    
    // Draw wizards
    this.renderer.drawWizards({
      roundTimer: this.gameEngine.getFormattedTimer(),
      playerScore: gameState.playerScore,
      aiScore: gameState.aiScore,
      playerCombo: gameState.playerCombo,
      aiCombo: gameState.aiCombo,
      playerHealth: gameState.playerWizard.health,
      aiHealth: gameState.aiWizard.health,
      playerMana: gameState.playerWizard.mana,
      aiMana: gameState.aiWizard.mana,
      playerCasting: gameState.playerWizard.currentCast,
      aiCasting: gameState.aiWizard.currentCast,
      playerShield: gameState.playerWizard.activeShield,
      aiShield: gameState.aiWizard.activeShield,
      playerShieldCharges: gameState.playerWizard.shieldCharges,
      aiShieldCharges: gameState.aiWizard.shieldCharges,
      playerCharacter: gameState.playerWizard.characterId,
      aiCharacter: gameState.aiWizard.characterId,
      playerName,
      aiName,
      playerStatus: gameState.playerWizard.statusEffect,
      aiStatus: gameState.aiWizard.statusEffect,
      playerStatusTime: gameState.playerWizard.statusTimeRemaining,
      aiStatusTime: gameState.aiWizard.statusTimeRemaining,
      tauntText: this.aiWizard?.getCurrentTaunt() || undefined
    });
    
    // Draw spell effects from each illustrated wand position.
    const { width, height } = this.renderer.getDimensions();
    const playerWand = { x: width * 0.33, y: height * 0.43 };
    const aiWand = { x: width * 0.67, y: height * 0.43 };
    const playerCenter = { x: width * 0.22, y: height * 0.58 };
    const aiCenter = { x: width * 0.78, y: height * 0.58 };

    if (gameState.playerWizard.currentCast) {
      const source = gameState.playerWizard.currentCast === SpellType.SHIELD ? playerCenter : playerWand;
      this.renderer.drawEnhancedSpellEffect(
        gameState.playerWizard.currentCast,
        source.x,
        source.y,
        aiCenter.x,
        aiCenter.y,
        gameState.playerWizard.castAnimation,
        getCharacterDefinition(gameState.playerWizard.characterId)?.power.effectScale ?? 1
      );
    }
    
    if (gameState.aiWizard.currentCast) {
      const source = gameState.aiWizard.currentCast === SpellType.SHIELD ? aiCenter : aiWand;
      this.renderer.drawEnhancedSpellEffect(
        gameState.aiWizard.currentCast,
        source.x,
        source.y,
        playerCenter.x,
        playerCenter.y,
        gameState.aiWizard.castAnimation,
        getCharacterDefinition(gameState.aiWizard.characterId)?.power.effectScale ?? 1
      );
    }
  }

  /**
   * Display baseline data on canvas for debugging
   * 
   * NOTE: This display is removed for cleaner UI. Enable debug mode (D key) to see spell casting info.
   */
  private displayBaselineData(): void {
    // Baseline data display removed - use debug overlay instead (press D key)
  }

  /**
   * Handle application errors
   */
  private handleError(error: unknown): void {
    this.hideMagicLoading();
    this.state = AppState.ERROR;
    
    const message = error instanceof Error ? error.message : String(error);
    console.error('Application error:', message);
    
    // Show loading screen with error message
    this.loadingScreen.classList.add('active');
    this.canvas.classList.remove('active');
    
    // Display error in the error message div
    const errorDiv = document.getElementById('error-message') as HTMLDivElement;
    if (errorDiv) {
      errorDiv.textContent = message;
      errorDiv.classList.add('active');
    }
    
    // Re-enable start button for retry
    this.startBtn.textContent = 'Retry';
    this.startBtn.disabled = false;
    
    // Reset state for retry
    this.state = AppState.NOT_STARTED;
    void this.multiplayer?.setStatus('available');
  }

  /**
   * Stop the application and clean up resources
   */
  stop(): void {
    console.log('Stopping application...');
    
    this.isRunning = false;
    
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    
    this.renderer.stop();
    this.removeAudioUnlockListeners();
    this.audioManager.dispose();
    this.poseDetector.dispose();
    void this.multiplayer?.disconnect();
    this.multiplayer = null;
    
    // Clean up tuning UI if it exists
    if (this.tuningUI) {
      this.tuningUI.dispose();
      this.tuningUI = null;
    }
    
    // Clean up performance warning UI
    if (this.performanceWarning && this.performanceWarning.parentNode) {
      this.performanceWarning.parentNode.removeChild(this.performanceWarning);
      this.performanceWarning = null;
    }
    
    // Clean up wrist status overlay
    if (this.wristStatusOverlay && this.wristStatusOverlay.parentNode) {
      this.wristStatusOverlay.parentNode.removeChild(this.wristStatusOverlay);
      this.wristStatusOverlay = null;
    }
    
    // Clean up spell overlay
    if (this.spellOverlay && this.spellOverlay.parentNode) {
      this.spellOverlay.parentNode.removeChild(this.spellOverlay);
      this.spellOverlay = null;
    }

    this.hideMagicLoading();
    this.state = AppState.NOT_STARTED;
    console.log('Application stopped');
  }

  /**
   * Get current application state (for debugging/testing)
   */
  getState(): AppState {
    return this.state;
  }

  /**
   * Get current baseline data (for debugging/testing)
   */
  getBaseline(): BaselineData | null {
    return this.baseline;
  }

  /**
   * Get current FPS (for debugging/testing)
   * 
   * **Validates: Requirement 1.1**
   */
  getCurrentFps(): number {
    return this.currentFps;
  }
}

// Initialize application when DOM is ready
let app: Application | null = null;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

function initApp() {
  try {
    app = new Application();
    console.log('Spell Duel - Ready to start');
  } catch (error) {
    console.error('Failed to initialize application:', error);
  }
}

// Clean up on page unload
window.addEventListener('beforeunload', () => {
  if (app) {
    app.stop();
  }
});
