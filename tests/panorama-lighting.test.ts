import { describe, expect, it } from 'vitest';
import { environmentHierarchyLayout } from '../src/rendering/gl-image-renderer/environment-importance-texture';

describe('RGB panorama importance hierarchy', () => {
  it.each([[1, 1], [1, 32768], [32768, 1], [7, 9], [1001, 501], [4096, 3072], [8192, 4096]])(
    'covers every pixel and fits one texture for %i × %i',
    (width, height) => {
      const layout = environmentHierarchyLayout(width, height);
      let end = 0;
      for (const [i, level] of layout.levels.entries()) {
        const span = 4 << i;
        expect(level.width).toBe(Math.ceil(width / span));
        expect(level.height).toBe(Math.ceil(height / span));
        expect(level.y).toBeGreaterThanOrEqual(end);
        end = level.y + level.height;
      }
      expect(layout.levels.at(-1)).toEqual({ width: 1, height: 1, y: layout.height - 1 });
      expect(layout.width).toBe(Math.ceil(width / 4));
      expect(layout.height).toBeLessThanOrEqual(Math.max(width, height));
    }
  );

  it('needs less than 2.1 additional resident bytes per source pixel at 4K', () => {
    const layout = environmentHierarchyLayout(4096, 2048);
    expect(layout.levels).toHaveLength(11);
    expect(16 * layout.width * layout.height / (4096 * 2048)).toBeLessThan(2.1);
  });
});
