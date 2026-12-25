import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveAppIconPath } from '../../src/main/window/icon';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tiny-viewer-icon-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

interface AlphaBounds {
  width: number;
  height: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function decodePngAlphaBounds(buffer: Buffer): AlphaBounds {
  expect(buffer.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  expect(buffer[24]).toBe(8);
  expect(buffer[25]).toBe(6);
  expect(buffer[28]).toBe(0);

  const idatChunks: Buffer[] = [];
  let cursor = 8;
  while (cursor < buffer.length) {
    const length = buffer.readUInt32BE(cursor);
    const type = buffer.toString('ascii', cursor + 4, cursor + 8);
    if (type === 'IDAT') {
      idatChunks.push(buffer.subarray(cursor + 8, cursor + 8 + length));
    }
    cursor += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idatChunks));
  const bpp = 4;
  const stride = width * bpp;
  const pixels = Buffer.alloc(height * stride);
  let rawOffset = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[rawOffset] ?? 0;
    rawOffset += 1;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[rawOffset] ?? 0;
      rawOffset += 1;
      const left = x >= bpp ? (pixels[y * stride + x - bpp] ?? 0) : 0;
      const up = y > 0 ? (pixels[(y - 1) * stride + x] ?? 0) : 0;
      const upLeft = y > 0 && x >= bpp ? (pixels[(y - 1) * stride + x - bpp] ?? 0) : 0;
      let reconstructed: number;
      switch (filter) {
        case 0:
          reconstructed = value;
          break;
        case 1:
          reconstructed = (value + left) & 0xff;
          break;
        case 2:
          reconstructed = (value + up) & 0xff;
          break;
        case 3:
          reconstructed = (value + ((left + up) >> 1)) & 0xff;
          break;
        case 4: {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - upLeft);
          const predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
          reconstructed = (value + predictor) & 0xff;
          break;
        }
        default:
          throw new Error(`Unsupported PNG filter ${String(filter)}`);
      }
      pixels[y * stride + x] = reconstructed;
    }
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((pixels[y * stride + x * bpp + 3] ?? 0) > 0) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  return { width, height, minX, minY, maxX, maxY };
}

describe('application icon assets', () => {
  it.each(['build/icon.ico', 'build/icon-dark.ico'])(
    '%s contains complete, non-clipped PNG frames for every declared size',
    (coffeePath) => {
      const ico = readFileSync(path.resolve(process.cwd(), coffeePath));
      const count = ico.readUInt16LE(4);
      const expectedSizes = [16, 24, 32, 48, 64, 128, 256];
      expect(count).toBe(expectedSizes.length);
      for (let index = 0; index < count; index += 1) {
        const entryOffset = 6 + index * 16;
        const declaredWidth = ico[entryOffset] === 0 ? 256 : (ico[entryOffset] ?? 0);
        const declaredHeight = ico[entryOffset + 1] === 0 ? 256 : (ico[entryOffset + 1] ?? 0);
        const byteLength = ico.readUInt32LE(entryOffset + 8);
        const imageOffset = ico.readUInt32LE(entryOffset + 12);
        const png = ico.subarray(imageOffset, imageOffset + byteLength);
        expect(declaredWidth).toBe(expectedSizes[index]);
        expect(declaredHeight).toBe(expectedSizes[index]);
        const bounds = decodePngAlphaBounds(png);
        expect(bounds.width).toBe(declaredWidth);
        expect(bounds.height).toBe(declaredHeight);
        expect(bounds.maxX).toBeGreaterThanOrEqual(0);
        expect(bounds.maxY).toBeGreaterThanOrEqual(0);
        expect(bounds.maxX - bounds.minX + 1).toBeGreaterThanOrEqual(declaredWidth * 0.8);
        expect(bounds.maxY - bounds.minY + 1).toBeGreaterThanOrEqual(declaredHeight * 0.8);
      }
    },
  );
});

describe('resolveAppIconPath', () => {
  it('resolves build/icon.png for unpackaged runs when the file exists', () => {
    const appPath = createTempDir();
    const buildDir = path.join(appPath, 'build');
    mkdirSync(buildDir, { recursive: true });
    writeFileSync(path.join(buildDir, 'icon.png'), 'png');

    expect(
      resolveAppIconPath({
        appPath,
        isPackaged: false,
        resourcesPath: path.join(appPath, 'resources'),
      }),
    ).toBe(path.join(buildDir, 'icon.png'));
  });

  it('resolves icon.png from resources when packaged and omits missing icons', () => {
    const appPath = createTempDir();
    expect(
      resolveAppIconPath({
        appPath,
        isPackaged: true,
        resourcesPath: appPath,
      }),
    ).toBeUndefined();

    const packagedIcon = path.join(appPath, 'icon.png');
    writeFileSync(packagedIcon, 'png');
    expect(
      resolveAppIconPath({
        appPath: path.join(appPath, 'app.asar'),
        isPackaged: true,
        resourcesPath: appPath,
      }),
    ).toBe(packagedIcon);
  });
});
