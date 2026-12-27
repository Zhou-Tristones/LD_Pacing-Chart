import { describe, expect, it } from 'vitest';
import { SHORTCUT_FOOTNOTES, SHORTCUT_GROUPS } from './shortcutGuide';

describe('shortcut guide data', () => {
  it('keeps every group populated and every shortcut documented', () => {
    expect(SHORTCUT_GROUPS.map((group) => group.title)).toEqual([
      '文件与编辑',
      '画布与吸附',
      '输入与下拉',
      '界面与视图',
      '菜单、对话框与通用',
    ]);
    for (const group of SHORTCUT_GROUPS) {
      expect(group.items.length).toBeGreaterThan(0);
      for (const item of group.items) {
        expect(item.description.trim().length).toBeGreaterThan(0);
        expect(item.keys.length).toBeGreaterThan(0);
        for (const combo of item.keys) {
          expect(combo.length).toBeGreaterThan(0);
          for (const key of combo) expect(key.trim().length).toBeGreaterThan(0);
        }
      }
    }
    expect(SHORTCUT_FOOTNOTES).toHaveLength(2);
    expect(SHORTCUT_FOOTNOTES.every((note) => note.trim().length > 0)).toBe(true);
  });

  it('covers every keyboard shortcut and canvas gesture implemented by the editor', () => {
    const combos = new Set(
      SHORTCUT_GROUPS.flatMap((group) => group.items.flatMap((item) => item.keys.map((combo) => combo.join('+')))),
    );
    for (const expected of [
      'Ctrl+Z',
      'Ctrl+Shift+Z',
      'Ctrl+Y',
      'Ctrl+S',
      'Ctrl+O',
      'S',
      'Delete',
      'Backspace',
      'Esc',
      'F1',
      'Shift+拖动',
      'Shift+Alt+拖动',
      '滚轮',
      'Ctrl+滚轮',
      '双击',
      'Enter',
      '↑',
      '↓',
      '←',
      '→',
      'Home',
      'End',
      '方向键',
      'Tab',
      'Shift+Tab',
      'Space',
      'Ctrl+=',
      'Ctrl+-',
      'Ctrl+0',
    ]) {
      expect(combos.has(expected), expected).toBe(true);
    }
    expect(combos.has('Alt+拖动')).toBe(false);
  });
});
