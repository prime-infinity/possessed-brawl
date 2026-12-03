import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  close: vi.fn(),
  forVisionTasks: vi.fn(async () => ({ wasm: true })),
  createFromOptions: vi.fn(async () => ({ close: vi.fn() }))
}));

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: mocks.forVisionTasks },
  PoseLandmarker: { createFromOptions: mocks.createFromOptions }
}));

import { PoseDetector } from './PoseDetector';

describe('PoseDetector MediaPipe preload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads pinned MediaPipe files once before camera startup', async () => {
    const detector = new PoseDetector();

    await Promise.all([detector.preload(), detector.preload()]);

    expect(mocks.forVisionTasks).toHaveBeenCalledTimes(1);
    expect(mocks.forVisionTasks).toHaveBeenCalledWith(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.2/wasm'
    );
    expect(mocks.createFromOptions).toHaveBeenCalledWith(
      { wasm: true },
      expect.objectContaining({
        baseOptions: expect.objectContaining({
          modelAssetPath: expect.stringContaining('/float16/1/pose_landmarker_lite.task')
        })
      })
    );
  });
});
