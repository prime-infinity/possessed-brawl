/**
 * Game Engine for Spell Duel
 * 
 * Manages wizard state, health, mana, spell effects, round timer,
 * win/loss conditions, and scoring.
 * 
 * **Validates: Requirements 13.1-13.4, 14.1-14.10, 15.1-15.2, 18.1-18.7, 19.1-19.5**
 */

import { SpellType, RecognizedSpell } from '../types';
import { CharacterId, getCharacterDefinition } from '../config/characters';
import { SpellSystem, SpellResolution } from './SpellSystem';

/**
 * Match state progression
 * **Validates: Requirement 18.1**
 */
export enum MatchState {
  SETUP = 'setup',
  CALIBRATING = 'calibrating',
  COUNTDOWN = 'countdown',
  FIGHTING = 'fighting',
  ROUND_END = 'round_end',
  MATCH_END = 'match_end'
}

/**
 * Individual wizard state
 * **Validates: Requirements 13.1-13.4, 14.1-14.2**
 */
export type WizardStatusEffect = 'stunned' | 'frozen' | 'burning';

export interface WizardState {
  health: number;          // 0-100
  mana: number;            // 0-100
  position: { x: number; y: number };
  characterId?: CharacterId | null;
  activeShield: boolean;
  shieldCharges?: number;
  frostSlowed: boolean;    // Kept for compatibility with existing rules
  statusEffect: WizardStatusEffect | null;
  statusTimeRemaining: number; // Milliseconds
  currentCast: SpellType | null;
  castAnimation: number;   // Progress 0-1
}

/**
 * Complete game state
 * **Validates: Requirements 14.1-14.2, 18.1, 19.4**
 */
export interface GameState {
  playerWizard: WizardState;
  aiWizard: WizardState;
  roundTimer: number;      // Seconds remaining
  playerScore: number;
  aiScore: number;
  playerCombo: number;
  aiCombo: number;
  matchState: MatchState;
}

/**
 * Result of spell casting attempt
 * **Validates: Requirement 15.2, 16.1-16.6**
 */
export interface CastResult {
  success: boolean;
  spell: SpellType;
  manaCost: number;
  reason?: string;  // If failed: "insufficient mana", "already casting", etc.
  resolution?: SpellResolution;  // Resolution applied now or at impact
  pending?: boolean;             // Travelling spell has not reached its target
}

interface PendingSpellImpact {
  caster: 'player' | 'ai';
  spell: SpellType;
  resolution: SpellResolution;
}

/**
 * Game configuration
 * **Validates: Requirements 14.9, 18.1, 19.5**
 */
export interface GameConfig {
  startingHealth: number;
  startingMana: number;
  manaRegenRate: number;    // Mana per second
  roundDuration: number;    // Seconds
  playerPosition: { x: number; y: number };
  aiPosition: { x: number; y: number };
  playerCharacter: CharacterId | null;
  aiCharacter: CharacterId | null;
  // Scoring configuration
  hitPoints: number;        // Points awarded per successful spell hit
  comboMultiplier: number;  // Multiplier increase per combo hit (e.g., 0.2 = +20%)
  roundWinBonus: number;    // Bonus points for winning a round
}

/**
 * Default game configuration
 */
export const DEFAULT_GAME_CONFIG: GameConfig = {
  startingHealth: 100,
  startingMana: 100,
  manaRegenRate: 5,  // 5 mana per second
  roundDuration: 90,  // 90 seconds
  playerPosition: { x: 200, y: 300 },
  aiPosition: { x: 600, y: 300 },
  playerCharacter: null,
  aiCharacter: null,
  hitPoints: 10,       // 10 points per hit
  comboMultiplier: 0.2, // +20% per combo hit
  roundWinBonus: 100   // 100 points for winning a round
};

export const STATUS_EFFECT_DURATION = 1000;

/**
 * Game Engine - Core system managing wizard duel
 * 
 * **Validates: Requirements 13.1-13.4, 14.1-14.10, 15.1-15.2**
 */
export class GameEngine {
  private state: GameState;
  private config: GameConfig;
  private spellSystem: SpellSystem;
  private pendingPlayerImpact: PendingSpellImpact | null = null;
  private pendingAIImpact: PendingSpellImpact | null = null;

  constructor() {
    this.config = DEFAULT_GAME_CONFIG;
    this.state = this.createInitialState();
    this.spellSystem = new SpellSystem();
  }

  /**
   * Initialize game with custom configuration
   * **Validates: Requirements 14.1-14.2**
   */
  public initialize(config: Partial<GameConfig> = {}): void {
    this.config = { ...DEFAULT_GAME_CONFIG, ...config };
    this.state = this.createInitialState();
    this.pendingPlayerImpact = null;
    this.pendingAIImpact = null;
  }

  /**
   * Create initial game state
   * **Validates: Requirements 13.1-13.2, 14.1-14.2**
   */
  private createInitialState(): GameState {
    return {
      playerWizard: this.createWizard(this.config.playerPosition, this.config.playerCharacter),
      aiWizard: this.createWizard(this.config.aiPosition, this.config.aiCharacter),
      roundTimer: this.config.roundDuration,
      playerScore: 0,
      aiScore: 0,
      playerCombo: 0,
      aiCombo: 0,
      matchState: MatchState.SETUP
    };
  }

  /**
   * Create a wizard with starting values
   * **Validates: Requirements 13.1-13.2, 14.1-14.2**
   */
  private createWizard(
    position: { x: number; y: number },
    characterId: CharacterId | null
  ): WizardState {
    return {
      health: this.config.startingHealth,
      mana: this.config.startingMana,
      position,
      characterId,
      activeShield: false,
      shieldCharges: 0,
      frostSlowed: false,
      statusEffect: null,
      statusTimeRemaining: 0,
      currentCast: null,
      castAnimation: 0
    };
  }

  /**
   * Update game state each frame
   * **Validates: Requirements 14.9, 18.1-18.2**
   */
  public update(deltaTime: number): void {
    if (this.state.matchState !== MatchState.FIGHTING) {
      return;
    }

    // Update round timer
    this.state.roundTimer -= deltaTime / 1000;
    if (this.state.roundTimer <= 0) {
      this.state.roundTimer = 0;
      this.endRound();
    }

    // Status effects lock actions for one second.
    this.updateStatusEffect(this.state.playerWizard, deltaTime);
    this.updateStatusEffect(this.state.aiWizard, deltaTime);

    // Regenerate mana for idle wizards
    this.updateMana(this.state.playerWizard, deltaTime);
    this.updateMana(this.state.aiWizard, deltaTime);

    // Update cast animations and settle travelling spells on impact.
    this.updateCastAnimation('player', this.state.playerWizard, deltaTime);
    this.updateCastAnimation('ai', this.state.aiWizard, deltaTime);
  }

  private updateCastAnimation(
    caster: 'player' | 'ai',
    wizard: WizardState,
    deltaTime: number
  ): void {
    if (wizard.currentCast === null) return;

    wizard.castAnimation += deltaTime / 1000;

    if (wizard.castAnimation >= 1) {
      wizard.castAnimation = Math.min(wizard.castAnimation, 1.15);
      this.settlePendingImpact(caster);
    }

    // Hold the impact frame briefly before returning to idle.
    if (wizard.castAnimation >= 1.15) {
      wizard.currentCast = null;
      wizard.castAnimation = 0;
    }
  }

  private settlePendingImpact(caster: 'player' | 'ai'): void {
    const pending = caster === 'player' ? this.pendingPlayerImpact : this.pendingAIImpact;
    if (!pending) return;

    if (caster === 'player') this.pendingPlayerImpact = null;
    else this.pendingAIImpact = null;

    this.applyResolution(pending.caster, pending.spell, pending.resolution);
  }

  private updateStatusEffect(wizard: WizardState, deltaTime: number): void {
    if (!wizard.statusEffect) return;

    wizard.statusTimeRemaining = Math.max(0, wizard.statusTimeRemaining - deltaTime);
    if (wizard.statusTimeRemaining === 0) {
      if (wizard.statusEffect === 'frozen') wizard.frostSlowed = false;
      wizard.statusEffect = null;
    }
  }

  /**
   * Regenerate mana for idle wizard
   * **Validates: Requirements 14.9, 14.10**
   */
  private updateMana(wizard: WizardState, deltaTime: number): void {
    if (wizard.currentCast === null) {
      const manaMultiplier = getCharacterDefinition(wizard.characterId)?.power.manaRegenMultiplier ?? 1;
      wizard.mana += this.config.manaRegenRate * manaMultiplier * (deltaTime / 1000);
      wizard.mana = Math.min(wizard.mana, 100);
    }
  }

  /**
   * Cast a spell for the player
   * **Validates: Requirements 15.1-15.2, 16.1-16.6, 19.1-19.3**
   */
  public castPlayerSpell(spell: RecognizedSpell): CastResult {
    const result = this.castSpell(
      'player',
      this.state.playerWizard,
      this.state.aiWizard,
      spell.type
    );
    if (!result.success) this.updateCombatRewards('player', result);
    return result;
  }

  /**
   * Cast a spell for the AI
   * **Validates: Requirements 15.1-15.2, 16.1-16.6, 19.1-19.3**
   */
  public castAISpell(spellType: SpellType): CastResult {
    const result = this.castSpell(
      'ai',
      this.state.aiWizard,
      this.state.playerWizard,
      spellType
    );
    if (!result.success) this.updateCombatRewards('ai', result);
    return result;
  }

  /**
   * Start a cast now, then settle travelling spells at impact.
   */
  private castSpell(
    caster: 'player' | 'ai',
    attacker: WizardState,
    defender: WizardState,
    spellType: SpellType
  ): CastResult {
    const manaCost = this.spellSystem.getManaCost(spellType);

    if (attacker.statusEffect && attacker.statusTimeRemaining > 0) {
      return {
        success: false,
        spell: spellType,
        manaCost,
        reason: `${attacker.statusEffect} for ${Math.ceil(attacker.statusTimeRemaining / 1000)}s`
      };
    }

    if (attacker.currentCast !== null) {
      return {
        success: false,
        spell: spellType,
        manaCost,
        reason: 'already casting'
      };
    }

    if (attacker.mana < manaCost) {
      return {
        success: false,
        spell: spellType,
        manaCost,
        reason: 'insufficient mana'
      };
    }

    attacker.mana = Math.max(0, attacker.mana - manaCost);
    attacker.currentCast = spellType;
    attacker.castAnimation = 0;

    let resolution = this.spellSystem.resolveSpell(spellType, attacker, defender);
    resolution = this.applyCharacterPower(attacker, defender, spellType, resolution);
    const travelsToTarget = spellType === SpellType.FIREBALL || spellType === SpellType.FROST;

    if (travelsToTarget) {
      const pending: PendingSpellImpact = { caster, spell: spellType, resolution };
      if (caster === 'player') this.pendingPlayerImpact = pending;
      else this.pendingAIImpact = pending;

      return {
        success: true,
        spell: spellType,
        manaCost,
        resolution,
        pending: true
      };
    }

    // Lightning and Shield resolve immediately.
    this.applyResolution(caster, spellType, resolution);
    return {
      success: true,
      spell: spellType,
      manaCost,
      resolution,
      pending: false
    };
  }

  private applyCharacterPower(
    attacker: WizardState,
    defender: WizardState,
    spellType: SpellType,
    resolution: SpellResolution
  ): SpellResolution {
    const defenderPower = getCharacterDefinition(defender.characterId)?.power;

    // Sir Shields-a-Lot blocks any three incoming attacks.
    if (
      defender.activeShield &&
      (defender.shieldCharges ?? 0) > 0 &&
      defenderPower?.shieldCharges &&
      spellType !== SpellType.SHIELD
    ) {
      return {
        ...resolution,
        blocked: true,
        damage: 0,
        shieldBroken: false,
        frostApplied: false,
        counterEffect: 'Triple Shield blocks the attack'
      };
    }

    const attackerPower = getCharacterDefinition(attacker.characterId)?.power;
    if (
      attackerPower?.spell === spellType &&
      attackerPower.damageMultiplier &&
      resolution.damage > 0
    ) {
      return {
        ...resolution,
        damage: resolution.damage * attackerPower.damageMultiplier
      };
    }

    return resolution;
  }

  private consumeShieldCharge(wizard: WizardState): void {
    wizard.shieldCharges = Math.max(0, (wizard.shieldCharges ?? 1) - 1);
    wizard.activeShield = wizard.shieldCharges > 0;
  }

  private applyResolution(
    caster: 'player' | 'ai',
    spellType: SpellType,
    resolution: SpellResolution
  ): void {
    const attacker = caster === 'player' ? this.state.playerWizard : this.state.aiWizard;
    const defender = caster === 'player' ? this.state.aiWizard : this.state.playerWizard;

    if (resolution.shieldActivated) {
      const shieldCharges = getCharacterDefinition(attacker.characterId)?.power.shieldCharges ?? 1;
      attacker.activeShield = true;
      attacker.shieldCharges = shieldCharges;
    }
    if (resolution.blocked || resolution.shieldBroken) this.consumeShieldCharge(defender);
    if (resolution.frostApplied) defender.frostSlowed = true;

    if (resolution.damage > 0) {
      defender.health = Math.max(0, defender.health - resolution.damage);

      const statusBySpell: Partial<Record<SpellType, WizardStatusEffect>> = {
        [SpellType.LIGHTNING]: 'stunned',
        [SpellType.FROST]: 'frozen',
        [SpellType.FIREBALL]: 'burning'
      };
      const status = statusBySpell[spellType];
      if (status && defender.health > 0) {
        const power = getCharacterDefinition(attacker.characterId)?.power;
        const durationMultiplier = power?.spell === spellType
          ? power.statusDurationMultiplier ?? 1
          : 1;
        this.applyStatusEffect(
          caster === 'player' ? 'ai' : 'player',
          status,
          STATUS_EFFECT_DURATION * durationMultiplier
        );
      }

      if (defender.health <= 0) this.endRound();
    }

    this.updateCombatRewards(caster, {
      success: true,
      spell: attacker.currentCast ?? SpellType.SHIELD,
      manaCost: 0,
      resolution
    });
  }

  private applyStatusEffect(
    target: 'player' | 'ai',
    effect: WizardStatusEffect,
    duration: number = STATUS_EFFECT_DURATION
  ): void {
    const wizard = target === 'player' ? this.state.playerWizard : this.state.aiWizard;
    wizard.statusEffect = effect;
    wizard.statusTimeRemaining = duration;
    wizard.currentCast = null;
    wizard.castAnimation = 0;

    // Getting hit interrupts any spell still travelling from that wizard.
    if (target === 'player') this.pendingPlayerImpact = null;
    else this.pendingAIImpact = null;
  }

  private updateCombatRewards(caster: 'player' | 'ai', result: CastResult): void {
    const resolution = result.resolution;
    const dealtDamage = result.success && resolution && resolution.damage > 0;
    const wasBlocked = resolution?.blocked === true;

    if (caster === 'player') {
      if (dealtDamage) {
        this.state.playerCombo++;
        this.state.aiCombo = 0;
        const multiplier = 1 + (this.state.playerCombo - 1) * this.config.comboMultiplier;
        this.state.playerScore += Math.floor(this.config.hitPoints * multiplier);
      } else if (!result.success || wasBlocked) {
        this.state.playerCombo = 0;
      }
      return;
    }

    if (dealtDamage) {
      this.state.aiCombo++;
      this.state.playerCombo = 0;
      const multiplier = 1 + (this.state.aiCombo - 1) * this.config.comboMultiplier;
      this.state.aiScore += Math.floor(this.config.hitPoints * multiplier);
    } else if (!result.success || wasBlocked) {
      this.state.aiCombo = 0;
    }
  }

  /**
   * Apply damage to a wizard
   * **Validates: Requirements 14.7, 14.10**
   */
  public applyDamage(wizard: 'player' | 'ai', damage: number): void {
    const targetWizard = wizard === 'player' ? this.state.playerWizard : this.state.aiWizard;
    
    targetWizard.health -= damage;
    targetWizard.health = Math.max(targetWizard.health, 0);

    // Check for knockout
    if (targetWizard.health <= 0) {
      this.endRound();
    }
  }

  /**
   * End the current round
   * **Validates: Requirements 18.2-18.5, 19.4**
   */
  private endRound(): void {
    this.state.matchState = MatchState.ROUND_END;
    
    // Determine winner and award round win bonus
    const winner = this.determineWinner();
    if (winner === 'player') {
      this.state.playerScore += this.config.roundWinBonus;
    } else if (winner === 'ai') {
      this.state.aiScore += this.config.roundWinBonus;
    }
  }

  /**
   * Determine round winner based on current health
   * **Validates: Requirements 18.3-18.5**
   */
  private determineWinner(): 'player' | 'ai' | 'draw' {
    const playerHealth = this.state.playerWizard.health;
    const aiHealth = this.state.aiWizard.health;

    if (playerHealth > aiHealth) {
      return 'player';
    } else if (aiHealth > playerHealth) {
      return 'ai';
    } else {
      return 'draw';
    }
  }

  /**
   * Check if round has ended and determine winner
   * **Validates: Requirements 18.2-18.7**
   */
  public checkRoundEnd(): { winner: 'player' | 'ai' | 'draw' } | null {
    if (this.state.matchState !== MatchState.ROUND_END) {
      return null;
    }

    return { winner: this.determineWinner() };
  }

  /**
   * Start the round (enter fighting state)
   * **Validates: Requirement 18.1**
   */
  public startRound(): void {
    this.pendingPlayerImpact = null;
    this.pendingAIImpact = null;
    this.state.playerWizard.currentCast = null;
    this.state.playerWizard.castAnimation = 0;
    this.state.playerWizard.statusEffect = null;
    this.state.playerWizard.statusTimeRemaining = 0;
    this.state.playerWizard.frostSlowed = false;
    this.state.playerWizard.activeShield = false;
    this.state.playerWizard.shieldCharges = 0;
    this.state.aiWizard.currentCast = null;
    this.state.aiWizard.castAnimation = 0;
    this.state.aiWizard.statusEffect = null;
    this.state.aiWizard.statusTimeRemaining = 0;
    this.state.aiWizard.frostSlowed = false;
    this.state.aiWizard.activeShield = false;
    this.state.aiWizard.shieldCharges = 0;
    this.state.matchState = MatchState.FIGHTING;
    this.state.roundTimer = this.config.roundDuration;
  }

  /**
   * Get current game state (read-only copy)
   * **Validates: Requirement 25.1**
   */
  public getState(): Readonly<GameState> {
    return { ...this.state };
  }

  /**
   * Replace local state with an authoritative network snapshot.
   */
  public replaceState(state: GameState): void {
    this.state = {
      ...state,
      playerWizard: { ...state.playerWizard },
      aiWizard: { ...state.aiWizard }
    };
    this.pendingPlayerImpact = null;
    this.pendingAIImpact = null;
  }

  /**
   * Get player wizard state
   */
  public getPlayerWizard(): Readonly<WizardState> {
    return { ...this.state.playerWizard };
  }

  /**
   * Get AI wizard state
   */
  public getAIWizard(): Readonly<WizardState> {
    return { ...this.state.aiWizard };
  }

  /**
   * Get current match state
   */
  public getMatchState(): MatchState {
    return this.state.matchState;
  }

  /**
   * Set match state (for external control)
   */
  public setMatchState(state: MatchState): void {
    this.state.matchState = state;
  }

  /**
   * Get spell system (for configuration or UI access)
   */
  public getSpellSystem(): SpellSystem {
    return this.spellSystem;
  }

  /**
   * Get round timer in seconds
   * **Validates: Requirement 18.1, 18.6**
   */
  public getRoundTimer(): number {
    return this.state.roundTimer;
  }

  /**
   * Get formatted round timer (MM:SS)
   * **Validates: Requirement 18.6**
   */
  public getFormattedTimer(): string {
    const minutes = Math.floor(this.state.roundTimer / 60);
    const seconds = Math.floor(this.state.roundTimer % 60);
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }

  /**
   * Get player score
   * **Validates: Requirement 19.4**
   */
  public getPlayerScore(): number {
    return this.state.playerScore;
  }

  /**
   * Get AI score
   * **Validates: Requirement 19.4**
   */
  public getAIScore(): number {
    return this.state.aiScore;
  }

  /**
   * Get player combo
   * **Validates: Requirement 19.2**
   */
  public getPlayerCombo(): number {
    return this.state.playerCombo;
  }

  /**
   * Get AI combo
   * **Validates: Requirement 19.2**
   */
  public getAICombo(): number {
    return this.state.aiCombo;
  }
}
