import { Buffer } from 'node:buffer';
import { describe, expect, it, vi } from 'vitest';
import { captureAutomaticScreenshots } from '../../src/run/automatic-screenshots.js';

const input = {
  enabled: true,
  candidates: [{ rule: 'label', selector: '#field' }],
  evidenceId: 'evidence_image',
  testId: 'labels',
};

describe('automatic finding screenshots', () => {
  it('links a representative image to its actual rule and selector', async () => {
    const image = Buffer.from('image bytes');
    const capture = vi.fn(async () => image);
    const result = await captureAutomaticScreenshots({ ...input, capture });
    expect(capture).toHaveBeenCalledWith('#field');
    expect(result.artifacts).toEqual([
      {
        id: 'evidence_image_screenshot_1',
        kind: 'image',
        path: 'tests/labels/evidence_image.issue-1.png',
        mediaType: 'image/png',
      },
    ]);
    expect(result.contents.get('evidence_image_screenshot_1')).toBe(image);
    expect(result.screenshots[0]).toMatchObject({
      rule: 'label',
      selector: '#field',
      artifact_id: result.artifacts[0]!.id,
      status: 'captured',
    });
  });

  it('honors a disabled policy and missing capability', async () => {
    const capture = vi.fn(async () => Buffer.from('image'));
    expect(
      (await captureAutomaticScreenshots({ ...input, enabled: false, capture }))
        .artifacts,
    ).toEqual([]);
    expect(capture).not.toHaveBeenCalled();
    expect((await captureAutomaticScreenshots(input)).artifacts).toEqual([]);
  });

  it('records unavailable targets without inventing image artifacts', async () => {
    const result = await captureAutomaticScreenshots({
      ...input,
      capture: async () => undefined,
    });
    expect(result.artifacts).toEqual([]);
    expect(result.screenshots).toEqual([
      { rule: 'label', selector: '#field', status: 'unavailable' },
    ]);
  });

  it('bounds capture work and propagates policy failures', async () => {
    const capture = vi.fn(async () => undefined);
    await captureAutomaticScreenshots({
      ...input,
      candidates: Array.from({ length: 20 }, (_, index) => ({
        rule: `rule_${index}`,
        selector: '#field',
      })),
      capture,
    });
    expect(capture).toHaveBeenCalledTimes(8);
    await expect(
      captureAutomaticScreenshots({
        ...input,
        capture: async () => {
          throw new Error('destination blocked');
        },
      }),
    ).rejects.toThrow('destination blocked');
  });
});
