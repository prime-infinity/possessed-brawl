export interface HauntedScene {
  id: string;
  name: string;
  asset: string;
}

export const HAUNTED_SCENES: readonly HauntedScene[] = [
  { id: 'grand-hall', name: 'Moonlit Grand Hall', asset: '/assets/haunted-grand-hall.svg' },
  { id: 'graveyard', name: 'Graveyard Courtyard', asset: '/assets/haunted-graveyard.svg' },
  { id: 'library', name: 'Cursed Library', asset: '/assets/haunted-library.svg' },
  { id: 'crypt', name: 'Pumpkin Crypt', asset: '/assets/haunted-crypt.svg' },
  { id: 'ballroom', name: 'Spectral Ballroom', asset: '/assets/haunted-ballroom.svg' }
];

export function pickRandomHauntedScene(previousId?: string): HauntedScene {
  const choices = previousId && HAUNTED_SCENES.length > 1
    ? HAUNTED_SCENES.filter(scene => scene.id !== previousId)
    : HAUNTED_SCENES;
  return choices[Math.floor(Math.random() * choices.length)];
}
