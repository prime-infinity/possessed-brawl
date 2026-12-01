import { Renderer } from './components/Renderer';
import { SpellType } from './types';
import type { WizardStatusEffect } from './components/GameEngine';

type Side = 'player' | 'ai';
type CastState = { spell: SpellType; startedAt: number; impacted: boolean } | null;

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Graphics preview element missing: ${selector}`);
  return element;
}

const canvas = requireElement<HTMLCanvasElement>('#preview-canvas');
const status = requireElement<HTMLDivElement>('#status');
const autoButton = requireElement<HTMLButtonElement>('#auto-demo');
const resetButton = requireElement<HTMLButtonElement>('#reset');

const renderer = new Renderer({ canvas, targetFps: 60 });
const scene = {
  playerHealth: 84,
  aiHealth: 68,
  playerMana: 92,
  aiMana: 78,
  playerShield: false,
  aiShield: false,
  playerCast: null as CastState,
  aiCast: null as CastState,
  playerStatus: null as WizardStatusEffect | null,
  aiStatus: null as WizardStatusEffect | null,
  playerStatusUntil: 0,
  aiStatusUntil: 0,
  playerScore: 120,
  aiScore: 90,
  playerCombo: 2,
  aiCombo: 1,
  taunt: 'The house favors me.'
};

let autoTimer: number | null = null;
let autoStep = 0;

const spellNames: Record<SpellType, string> = {
  [SpellType.FIREBALL]: 'Fireball',
  [SpellType.FROST]: 'Frost',
  [SpellType.LIGHTNING]: 'Lightning',
  [SpellType.SHIELD]: 'Shield'
};

function applyStatus(side: Side, effect: WizardStatusEffect): void {
  const until = performance.now() + 1000;
  if (side === 'player') {
    scene.playerStatus = effect;
    scene.playerStatusUntil = until;
    scene.playerCast = null;
  } else {
    scene.aiStatus = effect;
    scene.aiStatusUntil = until;
    scene.aiCast = null;
  }
}

function cast(side: Side, spell: SpellType): void {
  const nextCast = { spell, startedAt: performance.now(), impacted: false };
  if (side === 'player') {
    scene.playerCast = nextCast;
    scene.playerMana = Math.max(0, scene.playerMana - 8);
    if (spell === SpellType.SHIELD) scene.playerShield = true;
  } else {
    scene.aiCast = nextCast;
    scene.aiMana = Math.max(0, scene.aiMana - 8);
    if (spell === SpellType.SHIELD) scene.aiShield = true;
  }

  if (spell === SpellType.LIGHTNING) {
    applyStatus(side === 'player' ? 'ai' : 'player', 'stunned');
  }
  status.textContent = `${side === 'player' ? 'Player' : 'AI'} casts ${spellNames[spell]}`;
}

function setIdle(side: Side): void {
  if (side === 'player') {
    scene.playerCast = null;
    scene.playerShield = false;
  } else {
    scene.aiCast = null;
    scene.aiShield = false;
  }
  status.textContent = `${side === 'player' ? 'Player' : 'AI'} returns to idle`;
}

function toggleShield(side: Side): void {
  if (side === 'player') {
    scene.playerShield = !scene.playerShield;
    status.textContent = `Player shield ${scene.playerShield ? 'raised' : 'lowered'}`;
  } else {
    scene.aiShield = !scene.aiShield;
    status.textContent = `AI shield ${scene.aiShield ? 'raised' : 'lowered'}`;
  }
}

function bindButtons(): void {
  document.querySelectorAll<HTMLElement>('[data-side]').forEach(group => {
    const side = group.dataset.side as Side;
    group.querySelectorAll<HTMLButtonElement>('button').forEach(button => {
      button.addEventListener('click', () => {
        const spell = button.dataset.spell as SpellType | undefined;
        if (spell) cast(side, spell);
        if (button.dataset.action === 'shield') toggleShield(side);
        if (button.dataset.action === 'idle') setIdle(side);
      });
    });
  });

  bindMeter('#player-health', value => { scene.playerHealth = value; });
  bindMeter('#ai-health', value => { scene.aiHealth = value; });
}

function bindMeter(selector: string, update: (value: number) => void): void {
  const input = document.querySelector<HTMLInputElement>(selector);
  const output = input?.parentElement?.querySelector<HTMLOutputElement>('output');
  if (!input || !output) return;
  input.addEventListener('input', () => {
    const value = Number(input.value);
    output.value = String(value);
    update(value);
  });
}

function startAutoDemo(): void {
  if (autoTimer !== null) {
    window.clearInterval(autoTimer);
    autoTimer = null;
    autoButton.textContent = 'Start duel demo';
    status.textContent = 'Duel demo paused';
    return;
  }

  const sequence: Array<[Side, SpellType]> = [
    ['player', SpellType.FIREBALL],
    ['ai', SpellType.SHIELD],
    ['ai', SpellType.LIGHTNING],
    ['player', SpellType.FROST],
    ['player', SpellType.SHIELD],
    ['ai', SpellType.FIREBALL]
  ];

  const runStep = () => {
    const [side, spell] = sequence[autoStep % sequence.length];
    cast(side, spell);
    autoStep++;
  };

  runStep();
  autoTimer = window.setInterval(runStep, 1550);
  autoButton.textContent = 'Pause duel demo';
}

function resetScene(): void {
  scene.playerHealth = 84;
  scene.aiHealth = 68;
  scene.playerMana = 92;
  scene.aiMana = 78;
  scene.playerShield = false;
  scene.aiShield = false;
  scene.playerCast = null;
  scene.aiCast = null;
  scene.playerStatus = null;
  scene.aiStatus = null;
  scene.playerStatusUntil = 0;
  scene.aiStatusUntil = 0;
  scene.playerScore = 120;
  scene.aiScore = 90;
  document.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach(input => {
    input.value = input.id === 'player-health' ? '84' : '68';
    const output = input.parentElement?.querySelector<HTMLOutputElement>('output');
    if (output) output.value = input.value;
  });
  status.textContent = 'Scene reset';
}

function drawCast(side: Side, castState: CastState, now: number): void {
  if (!castState) return;
  const elapsed = now - castState.startedAt;
  const progress = Math.min(1, elapsed / 1000);
  const { width, height } = renderer.getDimensions();
  const playerWand = { x: width * 0.33, y: height * 0.43 };
  const aiWand = { x: width * 0.67, y: height * 0.43 };
  const playerCenter = { x: width * 0.22, y: height * 0.58 };
  const aiCenter = { x: width * 0.78, y: height * 0.58 };
  const isShield = castState.spell === SpellType.SHIELD;

  const source = side === 'player'
    ? (isShield ? playerCenter : playerWand)
    : (isShield ? aiCenter : aiWand);
  const target = side === 'player' ? aiCenter : playerCenter;

  renderer.drawEnhancedSpellEffect(
    castState.spell,
    source.x,
    source.y,
    target.x,
    target.y,
    progress
  );

  if (elapsed >= 1000 && !castState.impacted) {
    castState.impacted = true;
    const targetSide: Side = side === 'player' ? 'ai' : 'player';
    if (castState.spell === SpellType.FIREBALL) applyStatus(targetSide, 'burning');
    if (castState.spell === SpellType.FROST) applyStatus(targetSide, 'frozen');
  }

  if (elapsed >= 1050) {
    if (side === 'player') scene.playerCast = null;
    else scene.aiCast = null;
  }
}

function frame(now: number): void {
  scene.playerMana = Math.min(100, scene.playerMana + 0.025);
  scene.aiMana = Math.min(100, scene.aiMana + 0.025);
  if (scene.playerStatus && now >= scene.playerStatusUntil) scene.playerStatus = null;
  if (scene.aiStatus && now >= scene.aiStatusUntil) scene.aiStatus = null;

  renderer.updateState({
    game: {
      roundTimer: '01:24',
      playerScore: scene.playerScore,
      aiScore: scene.aiScore,
      playerCombo: scene.playerCombo,
      aiCombo: scene.aiCombo,
      playerHealth: scene.playerHealth,
      aiHealth: scene.aiHealth,
      playerMana: scene.playerMana,
      aiMana: scene.aiMana,
      playerCasting: scene.playerCast?.spell ?? null,
      aiCasting: scene.aiCast?.spell ?? null,
      playerShield: scene.playerShield,
      aiShield: scene.aiShield,
      playerStatus: scene.playerStatus,
      aiStatus: scene.aiStatus,
      playerStatusTime: Math.max(0, scene.playerStatusUntil - now),
      aiStatusTime: Math.max(0, scene.aiStatusUntil - now),
      tauntText: scene.taunt
    }
  });

  renderer.renderFrame();
  drawCast('player', scene.playerCast, now);
  drawCast('ai', scene.aiCast, now);
  requestAnimationFrame(frame);
}

const playerKeys: Record<string, SpellType> = {
  '1': SpellType.FIREBALL,
  '2': SpellType.FROST,
  '3': SpellType.LIGHTNING,
  '4': SpellType.SHIELD
};
const aiKeys: Record<string, SpellType> = {
  '5': SpellType.FIREBALL,
  '6': SpellType.FROST,
  '7': SpellType.LIGHTNING,
  '8': SpellType.SHIELD
};

window.addEventListener('keydown', event => {
  if (playerKeys[event.key]) cast('player', playerKeys[event.key]);
  if (aiKeys[event.key]) cast('ai', aiKeys[event.key]);
});

autoButton.addEventListener('click', startAutoDemo);
resetButton.addEventListener('click', resetScene);
bindButtons();
requestAnimationFrame(frame);
