export interface ShortcutItem {
  /** Alternative key combinations; each combination lists the keys pressed together. */
  keys: string[][];
  description: string;
}

export interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

/**
 * Single source of truth for the in-app shortcut guide. Keys and descriptions are
 * Chinese dictionary keys so the dialog can translate every entry at render time.
 */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '文件与编辑',
    items: [
      { keys: [['Ctrl', 'Z']], description: '撤销上一步操作' },
      { keys: [['Ctrl', 'Shift', 'Z'], ['Ctrl', 'Y']], description: '重做被撤销的操作' },
      { keys: [['Ctrl', 'S']], description: '保存项目为 JSON 文件' },
      { keys: [['Ctrl', 'O']], description: '打开项目 JSON 文件' },
      { keys: [['S']], description: '拆分选中的 Beat 或环境带' },
      { keys: [['Delete'], ['Backspace']], description: '删除选中对象（清空为待定区间）' },
      { keys: [['Esc']], description: '取消选中当前对象' },
    ],
  },
  {
    title: '画布与吸附',
    items: [
      { keys: [['Alt', '拖动']], description: '吸附解锁时，拖动中临时开启磁吸与固定步长吸附' },
      { keys: [['Shift', '拖动']], description: '从两个已确定 Beat 的共享边界拖出待定 Beat' },
      { keys: [['Shift', 'Alt', '拖动']], description: '拖出待定 Beat 时，按吸附步长的倍数调整长度' },
      { keys: [['滚轮'], ['Ctrl', '滚轮']], description: '缩放画布（触控板双指捏合等同于 Ctrl+滚轮）' },
      { keys: [['双击']], description: '在曲线区域添加控制点' },
    ],
  },
  {
    title: '输入与下拉',
    items: [
      { keys: [['Enter']], description: '提交单行输入、确认下拉选项或添加自定义敌人' },
      { keys: [['Esc']], description: '取消当前输入草稿或关闭下拉菜单' },
      { keys: [['↑'], ['↓']], description: '在情绪指标预设下拉中移动选择项' },
      { keys: [['←'], ['→'], ['Home'], ['End']], description: '标签页获得焦点时，在“元素属性 / 项目设置”间切换' },
      { keys: [['方向键']], description: '微调获得焦点的“曲线粗细 / 控制点大小”滑块' },
    ],
  },
  {
    title: '界面与视图',
    items: [
      { keys: [['Ctrl', '=']], description: '放大界面整体缩放比例（不改变布局）' },
      { keys: [['Ctrl', '-']], description: '缩小界面整体缩放比例（不改变布局）' },
      { keys: [['Ctrl', '0']], description: '重置界面缩放为 100%' },
    ],
  },
  {
    title: '菜单、对话框与通用',
    items: [
      { keys: [['F1']], description: '打开操作指南' },
      { keys: [['Esc']], description: '关闭导出对话框、操作指南或顶部菜单' },
      { keys: [['Tab'], ['Shift', 'Tab']], description: '在控件间移动键盘焦点' },
      { keys: [['Enter'], ['Space']], description: '激活当前聚焦的按钮、复选框或标签页' },
    ],
  },
];

export const SHORTCUT_FOOTNOTES = [
  '输入框、文本域、下拉框或可编辑区域聚焦时，除界面缩放（Ctrl+= / Ctrl+- / Ctrl+0）外，全局快捷键不会触发；Esc 会取消当前输入草稿。',
  'macOS 上 Ctrl 对应 ⌘ 键。',
];
