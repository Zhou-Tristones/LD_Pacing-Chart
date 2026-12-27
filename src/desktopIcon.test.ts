import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = (relative: string) => fileURLToPath(new URL(`../${relative}`, import.meta.url));

describe('desktop application icon', () => {
  it('configures the rounded orange mark as the Windows executable icon', () => {
    const pkg = JSON.parse(readFileSync(root('package.json'), 'utf8'));
    const iconPath = root(pkg.build.win.icon);
    expect(pkg.build.win.icon).toBe('build/icon.ico');
    expect(existsSync(iconPath)).toBe(true);

    const svg = readFileSync(root('build/icon.svg'), 'utf8');
    expect(svg).toContain('#b5520b');
    expect(svg).toContain('#ffb04f');
    expect(svg).toContain('#1a0f06');
    expect(svg).toContain('M3 18c3 0 3.5-7 7-7s3.5 4 6-2 2-6 5-6');
  });

  it('ships a multi-resolution .ico with PNG frames from 16 to 256 px', () => {
    const bytes = readFileSync(root('build/icon.ico'));
    expect(bytes.readUInt16LE(0)).toBe(0);
    expect(bytes.readUInt16LE(2)).toBe(1);
    const count = bytes.readUInt16LE(4);
    expect(count).toBe(7);
    const sizes = [16, 24, 32, 48, 64, 128, 256];
    for (let index = 0; index < count; index += 1) {
      const offset = 6 + index * 16;
      const width = bytes[offset] === 0 ? 256 : bytes[offset];
      const height = bytes[offset + 1] === 0 ? 256 : bytes[offset + 1];
      const length = bytes.readUInt32LE(offset + 8);
      const imageOffset = bytes.readUInt32LE(offset + 12);
      expect(width).toBe(sizes[index]);
      expect(height).toBe(sizes[index]);
      expect(imageOffset + length).toBeLessThanOrEqual(bytes.length);
      expect(bytes.subarray(imageOffset, imageOffset + 8).toString('hex')).toBe('89504e470d0a1a0a');
    }
  });

  it('uses the same mark for the window icon and the browser favicon', () => {
    const main = readFileSync(root('electron/main.cjs'), 'utf8');
    expect(main).toContain("icon: path.join(__dirname, 'icon.png')");
    const windowIcon = readFileSync(root('electron/icon.png'));
    expect(windowIcon.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(windowIcon.readUInt32BE(16)).toBe(256);
    expect(windowIcon.readUInt32BE(20)).toBe(256);

    const html = readFileSync(root('index.html'), 'utf8');
    const match = html.match(/data:image\/svg\+xml;base64,([^"]+)/);
    expect(match).not.toBeNull();
    const favicon = Buffer.from(match![1], 'base64').toString('utf8');
    expect(favicon).toContain('#b5520b');
    expect(favicon).toContain('#1a0f06');
    expect(favicon).toContain('M3 18c3 0 3.5-7 7-7s3.5 4 6-2 2-6 5-6');
  });
});
