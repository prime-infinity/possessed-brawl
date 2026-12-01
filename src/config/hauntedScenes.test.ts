import { describe, expect, it, vi } from 'vitest';
import { HAUNTED_SCENES, pickRandomHauntedScene } from './hauntedScenes';

describe('haunted scenes', () => {
  it('provides five unique game backgrounds', () => {
    expect(HAUNTED_SCENES).toHaveLength(5);
    expect(new Set(HAUNTED_SCENES.map(scene => scene.id)).size).toBe(5);
    expect(new Set(HAUNTED_SCENES.map(scene => scene.asset)).size).toBe(5);
  });

  it('avoids repeating the previous scene', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const next = pickRandomHauntedScene('grand-hall');
    expect(next.id).not.toBe('grand-hall');
    vi.restoreAllMocks();
  });
});
