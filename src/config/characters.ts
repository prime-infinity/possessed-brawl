import { SpellType } from '../types';

export type CharacterId =
  | 'scorchard-brim'
  | 'sir-shields-a-lot'
  | 'nikola-zapla'
  | 'chilliam-shakespear'
  | 'mana-lisa';

export interface CharacterPower {
  spell?: SpellType;
  damageMultiplier?: number;
  shieldCharges?: number;
  statusDurationMultiplier?: number;
  manaRegenMultiplier?: number;
  effectScale: number;
  label: string;
  description: string;
}

export interface CharacterDefinition {
  id: CharacterId;
  name: string;
  idleAsset: string;
  castAsset: string;
  accent: string;
  power: CharacterPower;
}

export const CHARACTER_ROSTER: readonly CharacterDefinition[] = [
  {
    id: 'scorchard-brim',
    name: 'Scorchard Brim',
    idleAsset: '/assets/wizard-scorchard-brim.svg',
    castAsset: '/assets/wizard-scorchard-brim-cast.svg',
    accent: '#ff805c',
    power: {
      spell: SpellType.FIREBALL,
      damageMultiplier: 3,
      effectScale: 1.75,
      label: 'Fireball ×3',
      description: 'Casts a huge Fireball with triple damage.'
    }
  },
  {
    id: 'sir-shields-a-lot',
    name: 'Sir Shields-a-Lot',
    idleAsset: '/assets/wizard-sir-shields-a-lot.svg',
    castAsset: '/assets/wizard-sir-shields-a-lot-cast.svg',
    accent: '#79e6ff',
    power: {
      spell: SpellType.SHIELD,
      shieldCharges: 3,
      effectScale: 1.25,
      label: 'Shield ×3',
      description: 'Each Shield blocks the next three attacks.'
    }
  },
  {
    id: 'nikola-zapla',
    name: 'Nikola Zapla',
    idleAsset: '/assets/wizard-nikola-zapla.svg',
    castAsset: '/assets/wizard-nikola-zapla-cast.svg',
    accent: '#ffe56b',
    power: {
      spell: SpellType.LIGHTNING,
      damageMultiplier: 4,
      effectScale: 1.7,
      label: 'Lightning ×4',
      description: 'Lightning strikes with four times the damage.'
    }
  },
  {
    id: 'chilliam-shakespear',
    name: 'Chilliam Shakespear',
    idleAsset: '/assets/wizard-chilliam-shakespear.svg',
    castAsset: '/assets/wizard-chilliam-shakespear-cast.svg',
    accent: '#bcefff',
    power: {
      spell: SpellType.FROST,
      statusDurationMultiplier: 3,
      effectScale: 1.45,
      label: 'Freeze ×3',
      description: 'Frost keeps opponents frozen three times longer.'
    }
  },
  {
    id: 'mana-lisa',
    name: 'Mana Lisa',
    idleAsset: '/assets/wizard-mana-lisa.svg',
    castAsset: '/assets/wizard-mana-lisa-cast.svg',
    accent: '#75e4ad',
    power: {
      effectScale: 1,
      manaRegenMultiplier: 2,
      label: 'Mana ×2',
      description: 'Mana returns at twice the normal speed.'
    }
  }
] as const;

export function getCharacterDefinition(
  id: CharacterId | null | undefined
): CharacterDefinition | null {
  return CHARACTER_ROSTER.find(character => character.id === id) ?? null;
}

export function pickAICharacter(playerId: CharacterId): CharacterDefinition {
  const choices = CHARACTER_ROSTER.filter(character => character.id !== playerId);
  return choices[Math.floor(Math.random() * choices.length)];
}
