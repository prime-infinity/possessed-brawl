/**
 * Integration tests for Spell System with Game Engine
 * 
 * Tests spell resolution in the context of actual gameplay,
 * including spell counters, damage application, and state updates.
 * 
 * **Validates: Requirements 15.1-15.5, 16.1-16.6**
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { GameEngine, MatchState } from './GameEngine';
import { SpellType, RecognizedSpell } from '../types';

describe('SpellSystem Integration with GameEngine', () => {
  let engine: GameEngine;

  beforeEach(() => {
    engine = new GameEngine();
    engine.initialize();
    engine.setMatchState(MatchState.FIGHTING);
  });

  describe('Shield Mechanics', () => {
    it('should activate shield when player casts Shield', () => {
      const spell: RecognizedSpell = {
        type: SpellType.SHIELD,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      };

      const result = engine.castPlayerSpell(spell);
      
      expect(result.success).toBe(true);
      expect(result.resolution?.shieldActivated).toBe(true);
      
      const playerState = engine.getPlayerWizard();
      expect(playerState.activeShield).toBe(true);
    });

    it('should block Fireball with active shield', () => {
      // Player casts Shield first
      engine.castPlayerSpell({
        type: SpellType.SHIELD,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      const playerHealthBefore = engine.getPlayerWizard().health;

      // AI casts Fireball
      const result = engine.castAISpell(SpellType.FIREBALL);

      expect(result.success).toBe(true);
      expect(result.resolution?.blocked).toBe(true);
      expect(result.resolution?.damage).toBe(0);
      expect(engine.getPlayerWizard().activeShield).toBe(true);

      engine.update(1000);
      const playerHealthAfter = engine.getPlayerWizard().health;
      expect(playerHealthAfter).toBe(playerHealthBefore);
      expect(engine.getPlayerWizard().activeShield).toBe(false);
    });

    it('should break shield with Lightning and deal damage', () => {
      // Player casts Shield first
      engine.castPlayerSpell({
        type: SpellType.SHIELD,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      const playerHealthBefore = engine.getPlayerWizard().health;

      // AI casts Lightning
      const result = engine.castAISpell(SpellType.LIGHTNING);

      expect(result.success).toBe(true);
      expect(result.resolution?.shieldBroken).toBe(true);
      expect(result.resolution?.damage).toBe(14);

      const playerHealthAfter = engine.getPlayerWizard().health;
      expect(playerHealthAfter).toBe(playerHealthBefore - 14);
      
      const playerState = engine.getPlayerWizard();
      expect(playerState.activeShield).toBe(false); // Shield broken
    });
  });

  describe('Damage Application', () => {
    it('should deal Fireball damage when no shield', () => {
      const aiHealthBefore = engine.getAIWizard().health;

      const result = engine.castPlayerSpell({
        type: SpellType.FIREBALL,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      expect(result.success).toBe(true);
      expect(result.pending).toBe(true);
      expect(result.resolution?.damage).toBe(11);
      expect(engine.getAIWizard().health).toBe(aiHealthBefore);

      engine.update(1000);
      const aiHealthAfter = engine.getAIWizard().health;
      expect(aiHealthAfter).toBe(aiHealthBefore - 11);
    });

    it('should delay AI Fireball damage until impact', () => {
      const playerHealthBefore = engine.getPlayerWizard().health;

      const result = engine.castAISpell(SpellType.FIREBALL);

      expect(result.success).toBe(true);
      expect(result.pending).toBe(true);
      expect(engine.getPlayerWizard().health).toBe(playerHealthBefore);

      engine.update(1000);
      expect(engine.getPlayerWizard().health).toBe(playerHealthBefore - 11);
    });

    it('should deal Lightning damage when no shield', () => {
      const aiHealthBefore = engine.getAIWizard().health;

      const result = engine.castPlayerSpell({
        type: SpellType.LIGHTNING,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      expect(result.success).toBe(true);
      expect(result.resolution?.damage).toBe(14);

      const aiHealthAfter = engine.getAIWizard().health;
      expect(aiHealthAfter).toBe(aiHealthBefore - 14);
    });

    it('should deal Frost damage and apply slow', () => {
      const aiHealthBefore = engine.getAIWizard().health;

      const result = engine.castPlayerSpell({
        type: SpellType.FROST,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      expect(result.success).toBe(true);
      expect(result.pending).toBe(true);
      expect(result.resolution?.damage).toBe(8);
      expect(result.resolution?.frostApplied).toBe(true);
      expect(engine.getAIWizard().health).toBe(aiHealthBefore);
      expect(engine.getAIWizard().frostSlowed).toBe(false);

      engine.update(1000);
      const aiHealthAfter = engine.getAIWizard().health;
      expect(aiHealthAfter).toBe(aiHealthBefore - 8);
      
      const aiState = engine.getAIWizard();
      expect(aiState.frostSlowed).toBe(true);
    });
  });

  describe('Mana Costs', () => {
    it('should deduct correct mana for Shield (20)', () => {
      const manaBefore = engine.getPlayerWizard().mana;

      engine.castPlayerSpell({
        type: SpellType.SHIELD,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      const manaAfter = engine.getPlayerWizard().mana;
      expect(manaAfter).toBe(manaBefore - 20);
    });

    it('should deduct correct mana for Lightning (30)', () => {
      const manaBefore = engine.getPlayerWizard().mana;

      engine.castPlayerSpell({
        type: SpellType.LIGHTNING,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      const manaAfter = engine.getPlayerWizard().mana;
      expect(manaAfter).toBe(manaBefore - 30);
    });

    it('should deduct correct mana for Fireball (15)', () => {
      const manaBefore = engine.getPlayerWizard().mana;

      engine.castPlayerSpell({
        type: SpellType.FIREBALL,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      const manaAfter = engine.getPlayerWizard().mana;
      expect(manaAfter).toBe(manaBefore - 15);
    });

    it('should deduct correct mana for Frost (25)', () => {
      const manaBefore = engine.getPlayerWizard().mana;

      engine.castPlayerSpell({
        type: SpellType.FROST,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      const manaAfter = engine.getPlayerWizard().mana;
      expect(manaAfter).toBe(manaBefore - 25);
    });
  });

  describe('Combo Tracking', () => {
    it('should increment player combo on successful damage', () => {
      engine.castPlayerSpell({
        type: SpellType.FIREBALL,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      expect(engine.getState().playerCombo).toBe(0);
      engine.update(1000);

      const state = engine.getState();
      expect(state.playerCombo).toBe(1);
      expect(state.aiCombo).toBe(0);
    });

    it('should break player combo when attack is blocked', () => {
      // Player hits once
      engine.castPlayerSpell({
        type: SpellType.FIREBALL,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      expect(engine.getState().playerCombo).toBe(0);
      engine.update(1000);
      expect(engine.getState().playerCombo).toBe(1);
      engine.update(150);
      engine.update(1000); // AI recovers from burning before casting Shield.

      // AI casts Shield
      engine.castAISpell(SpellType.SHIELD);

      // Player's next Fireball is blocked when it reaches the shield.
      engine.castPlayerSpell({
        type: SpellType.FIREBALL,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });
      expect(engine.getState().playerCombo).toBe(1);
      engine.update(1000);

      const state = engine.getState();
      expect(state.playerCombo).toBe(0);
      expect(state.aiCombo).toBe(0); // Defensive casts do not count as hit combos
    });
  });

  describe('Round End on Knockout', () => {
    it('should end round when health reaches zero from spell damage', () => {
      // Drain AI health to near zero
      const aiState = engine.getAIWizard();
      engine.applyDamage('ai', 95); // Leave 5 health

      // Cast Lightning (14 damage) to knock out
      engine.castPlayerSpell({
        type: SpellType.LIGHTNING,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      expect(engine.getMatchState()).toBe(MatchState.ROUND_END);
      expect(engine.getAIWizard().health).toBe(0);
    });
  });

  describe('Spell System Configuration Access', () => {
    it('should provide access to spell system through game engine', () => {
      const spellSystem = engine.getSpellSystem();
      
      expect(spellSystem).toBeDefined();
      expect(spellSystem.getManaCost(SpellType.SHIELD)).toBe(20);
      expect(spellSystem.getDamage(SpellType.LIGHTNING)).toBe(14);
    });

    it('should allow tuning spell costs through spell system', () => {
      const spellSystem = engine.getSpellSystem();
      spellSystem.setCosts({ [SpellType.SHIELD]: 30 });

      const manaBefore = engine.getPlayerWizard().mana;
      
      engine.castPlayerSpell({
        type: SpellType.SHIELD,
        confidence: 1.0,
        matchScore: 0.0,
        timestamp: Date.now()
      });

      const manaAfter = engine.getPlayerWizard().mana;
      expect(manaAfter).toBe(manaBefore - 30); // New cost applied
    });
  });
});
