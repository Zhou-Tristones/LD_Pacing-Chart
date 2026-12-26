export type Language = 'zh' | 'en';

export interface TranslationVars {
  [name: string]: string | number;
}

export type Translate = (key: string, vars?: TranslationVars) => string;

let activeLanguage: Language = 'zh';

/** Keep a render-synchronous active language so nested components can share the same translator. */
export function setActiveLanguage(language: Language): void {
  activeLanguage = language;
}

export function getActiveLanguage(): Language {
  return activeLanguage;
}

export const LANGUAGE_STORAGE_KEY = 'pacing-chart:language';

export function isLanguage(value: unknown): value is Language {
  return value === 'zh' || value === 'en';
}

/** Default to the existing Chinese UI; only an explicit saved choice switches to English. */
export function resolveLanguage(saved: string | null | undefined): Language {
  return isLanguage(saved) ? saved : 'zh';
}

export function loadLanguage(): Language {
  if (typeof window === 'undefined') return 'zh';
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
  } catch {
    // Storage unavailable: keep the default language.
  }
  return resolveLanguage(saved);
}

export function persistLanguage(language: Language): void {
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Storage write failure does not stop the in-memory language switch.
  }
}

export function applyLanguage(language: Language): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  document.documentElement.dataset.language = language;
}

export function languageLabel(language: Language): string {
  return language === 'zh' ? '中文' : 'English';
}

/**
 * Chinese source copy is the lookup key; English is kept in one central dictionary so
 * both languages stay in sync and the default Chinese UI remains byte-for-byte familiar.
 */
const EN: Record<string, string> = {
  // English UI copy. Keys are the exact Chinese strings passed to `t`.
  '节奏图编辑器': 'Pacing Chart Editor',
  '文件': 'File',
  '编辑': 'Edit',
  '视图': 'View',
  '{label}菜单': '{label} menu',
  '主菜单': 'Main menu',
  '主工具栏': 'Main toolbar',
  '新建空白关卡': 'New blank level',
  '载入示例关卡': 'Load sample level',
  '打开 JSON…': 'Open JSON…',
  '保存 JSON': 'Save JSON',
  '导出图表…': 'Export chart…',
  '撤销上一步': 'Undo',
  '重做下一步': 'Redo',
  '删除所选': 'Delete selected',
  '在中点拆分': 'Split at midpoint',
  '放大画布': 'Zoom in',
  '缩小画布': 'Zoom out',
  '重置为 100%': 'Reset to 100%',
  '切换深色主题': 'Switch to dark theme',
  '切换浅色主题': 'Switch to light theme',
  '未命名关卡': 'Untitled Level',
  '关卡节奏示例': 'Pacing Chart Sample',
  '编辑内容自动保存在当前浏览器中': 'Edits are saved automatically in this browser',
  '已自动保存': 'Autosaved',
  '保存中…': 'Saving…',
  '自动保存失败': 'Autosave failed',
  '撤销': 'Undo',
  '重做': 'Redo',
  '撤销 (Ctrl+Z)': 'Undo (Ctrl+Z)',
  '重做 (Ctrl+Shift+Z / Ctrl+Y)': 'Redo (Ctrl+Shift+Z / Ctrl+Y)',
  '载入参考图同款的 13 BEAT 示例': 'Load the 13-BEAT reference sample',
  '新建空白关卡（可撤销）': 'New blank level (undoable)',
  '打开 JSON 工程文件 (Ctrl+O)': 'Open a JSON project (Ctrl+O)',
  '保存 JSON 工程文件 (Ctrl+S)': 'Save the JSON project (Ctrl+S)',
  '导出 SVG 或 PNG': 'Export SVG or PNG',
  '示例': 'Sample',
  '空白': 'Blank',
  '打开': 'Open',
  '保存': 'Save',
  '导出…': 'Export…',
  '拖动 · Shift+拖动 · Alt 磁吸': 'Drag · Shift+drag · Alt magnet',
  '当前{current}界面，切换到{next}': 'Current interface: {current}. Switch to {next}',
  '已新建空白关卡': 'Created a new blank level',
  '已载入示例关卡': 'Loaded the sample level',
  '已保存 JSON 文件': 'Saved the JSON file',
  '保存失败：{message}': 'Save failed: {message}',
  '未知错误': 'unknown error',
  '无法读取：文件不是有效的 JSON': 'Cannot read: the file is not valid JSON',
  '无法打开：文件不是有效的节奏图工程': 'Cannot open: the file is not a valid pacing chart project',
  '已打开「{name}」': 'Opened “{name}”',
  '打开文件失败': 'Failed to open the file',
  '该区间已锁定，请先解锁后再删除': 'This range is locked. Unlock it before deleting.',
  '该控制点所属区间已锁定，请先解锁后再删除': 'This control point belongs to a locked range. Unlock it before deleting.',
  '该区间已锁定，请先解锁后再拆分': 'This range is locked. Unlock it before splitting.',
  '区间太短，无法在中点拆分（每段至少 1 毫秒）': 'Range too short to split at the midpoint (each part must be at least 1 ms)',
  '区间太短，无法在中点拆分（每段至少 0.25 秒）': 'Range too short to split at the midpoint (each part must be at least 0.25 s)',
  '环境段太短，无法在中点拆分（每段至少 0.25 秒）': 'Environment too short to split at the midpoint (each part must be at least 0.25 s)',
  '图表编辑区': 'Chart editing area',
  '视口': 'Viewport',
  '点击分段、环境带或圆点进行编辑': 'Click a segment, environment band, or control point to edit',
  '画布缩放': 'Canvas zoom',
  '重置为适应宽度（100%）': 'Reset to fit width (100%)',
  '状态栏': 'Status bar',
  '就绪': 'Ready',
  '{n} 环境带': '{n} environments',
  '{n} 控制点': '{n} control points',
  '总时长 {time}': 'Total {time}',
  '缩放 {n}%': 'Zoom {n}%',
  '浅色主题': 'Light theme',
  '深色主题': 'Dark theme',
  'BEAT {i} / {n} · {kind}{locked} · {start} – {end}':
    'BEAT {i} / {n} · {kind}{locked} · {start} – {end}',
  '{kind} {i} / {n} · {name} · {start} – {end}': '{kind} {i} / {n} · {name} · {start} – {end}',
  '控制点 {i} / {n} · {time} · {metric} {value}':
    'Control point {i} / {n} · {time} · {metric} {value}',
  '已锁定': 'Locked',
  '未命名': 'Untitled',
  '环境段': 'Environment',
  '环境带': 'Environments',
  'BEAT 区间': 'BEAT Intervals',
  '控制点': 'Control point',
  '环境带、BEAT 与控制点总数': 'Total environments, BEATs, and control points',
  '搜索大纲': 'Search outliner',
  '搜索大纲…': 'Search outliner…',
  '清除大纲搜索': 'Clear outliner search',
  '清除搜索': 'Clear search',
  '没有匹配的大纲项。': 'No matching outliner items.',
  '待定': 'Pending',
  '所属区间已锁定': 'Owning range is locked',
  '未锁定': 'Unlocked',
  '环境带 ENV {i}': 'ENV {i}',
  '控制点 {i}': 'Control point {i}',
  '已锁定 锁定': 'Locked',
  '移动区间': 'Traversal',
  '战斗区间': 'Combat',
  '自定义区间': 'Custom',
  '待定区间': 'Pending',
  // Inspector controls
  '{label}预设 {color}': '{label} preset {color}',
  '{label}自定义颜色': '{label} custom color',
  '自定义颜色': 'Custom color',
  '默认': 'Default',
  '展开{label}': 'Expand {label}',
  '收起{label}': 'Collapse {label}',
  '时间格式无效，例如 8\'48"': 'Invalid time format, e.g. 8\'48"',
  '修改总时长失败': 'Failed to change total duration',
  '情绪指标名称不能为空': 'Metric name cannot be empty',
  '情绪指标名称不能超过 {n} 个字符': 'Metric name cannot exceed {n} characters',
  '项目设置': 'Project Settings',
  '{n} 个': '{n}',
  '可在元素属性中把待定区间确定为移动、战斗、自定义区间或环境段。':
    'Use the element inspector to assign pending ranges as Traversal, Combat, Custom, or Environment.',
  '所有区间类型已确定。': 'All range types are assigned.',
  '标题': 'Title',
  '项目标题': 'Project title',
  '关卡名称': 'Level name',
  '总时长': 'Total duration',
  '项目总时长': 'Project total duration',
  '修改方式': 'Resize mode',
  '修改总时长的方式': 'Total duration resize mode',
  '仅延长/缩短最后一段': 'Extend/shorten last segment only',
  '等比缩放全部分段': 'Scale all segments proportionally',
  '吸附步长': 'Snap step',
  '拖动时间、Beat / 环境段边界与锁定 Beat 平移时按此步长吸附（默认 1s）；按住 Alt 会优先磁吸到边界、控制点或环境边界，未命中时仍按此步长。Shift+Alt+拖动按此步长扩展待定 Beat；控制点情绪值始终按 0.1 变化。':
    'Snap time drags, Beat/environment boundaries, and locked Beat movement to this step (default 1s). Hold Alt to magnetize to boundaries, control points, or environment edges, falling back to this step. Shift+Alt+drag extends a pending Beat by this step; control-point values always change in 0.1 increments.',
  '情绪指标名称': 'Metric name',
  '选择游戏类型预设': 'Choose game-type preset',
  '游戏类型预设': 'Game-type presets',
  '{gameType} · {label}：0 表示{low}，10 表示{high}':
    '{gameType} · {label}: 0 means {low}, 10 means {high}',
  '当前预设「{type}」：0 表示“{low}”，10 表示“{high}”。预设只更改名称，不会改动曲线数据。':
    'Current preset “{type}”: 0 means “{low}”, 10 means “{high}”. Presets only change the metric name and never alter curve data.',
  '从右侧下拉箭头选择游戏类型预设，或直接输入自定义名称；预设只更改名称，不会改动曲线数据。纵轴为 0–10：数值越高，代表的情绪越强。':
    'Choose a game-type preset from the dropdown, or type a custom name. Presets only change the metric name and never alter curve data. The vertical axis runs from 0 to 10; higher values mean a stronger emotion.',
  '曲线与圆点': 'Curve & Points',
  '曲线粗细': 'Curve width',
  '控制点大小': 'Point size',
  '视口工具': 'Viewport tools',
  '视口参数': 'Viewport controls',
  '拖动调整曲线粗细': 'Drag to adjust curve width',
  '拖动调整控制点大小': 'Drag to adjust point size',
  '时间与边界吸附步长': 'Snap step for time and boundaries',
  '拖动滑块即时调整曲线线宽和控制点圆点大小；设置随项目保存，并同步到 SVG / PNG 导出。':
    'Drag the sliders to adjust curve width and control-point dot size in real time; settings are saved with the project and synced to SVG / PNG exports.',
  '显示选项': 'Display Options',
  '显示标题': 'Show title',
  '显示 BEAT 数量': 'Show BEAT count',
  '显示总时长': 'Show duration',
  '显示分钟网格': 'Show minute grid',
  '显示情绪指标刻度': 'Show metric scale',
  '分钟网格：每 1 分钟一条灰色虚线；情绪指标刻度：左侧 0–10 数值。开关与导出内容同步。':
    'Minute grid: one grey dashed line per minute; Metric scale: 0–10 values on the left. Toggles apply to exports too.',
  '时间格式无效，例如 0\'43"': 'Invalid time format, e.g. 0\'43"',
  '修改结束时间失败': 'Failed to change end time',
  '持续时间格式无效，例如 0\'27"': 'Invalid duration format, e.g. 0\'27"',
  '持续时间过短：待定区间最短为 0 秒': 'Duration too short: a pending range can be 0 seconds',
  '持续时间过短：每个区间至少 0.25 秒': 'Duration too short: each range must be at least 0.25 seconds',
  '持续时间过长：下一待定区间最短为 0 秒': 'Duration too long: the next pending range needs at least 0 seconds',
  '持续时间过长：下一区间至少需要保留 0.25 秒': 'Duration too long: the next range must keep at least 0.25 seconds',
  '修改持续时间失败': 'Failed to change duration',
  '请输入敌人标签名称': 'Enter an enemy tag name',
  '同一区间内已存在同名敌人标签': 'An enemy tag with this name already exists in this range',
  '敌人标签名称不能为空': 'Enemy tag name cannot be empty',
  '数量必须是大于 0 的整数': 'Quantity must be a positive integer',
  '区间属性': 'Beat properties',
  '解锁区间': 'Unlock Beat',
  '锁定区间': 'Lock Beat',
  '待定区间不能锁定': 'Pending ranges cannot be locked',
  '解锁后恢复编辑': 'Unlock to resume editing',
  '锁定后区间内容不可编辑，可拖动画布中的区间整体平移': 'Locked ranges cannot be edited; drag the range body on the canvas to move it as a whole',
  '解锁': 'Unlock',
  '锁定': 'Lock',
  '已锁定：区间内容不可编辑；拖动画布中的区间主体可整体平移，长度保持不变。拖动末尾锁定区间向右时，总时长自动延长并在其前方补出待定区间。':
    'Locked: range content cannot be edited; drag the range body on the canvas to move it as a whole without changing its length. Dragging a trailing locked range to the right automatically extends total duration and inserts a pending range before it.',
  '区间标签': 'Range label',
  '如 RIDE / PLATFORMING / BOSS ARENA': 'e.g. RIDE / PLATFORMING / BOSS ARENA',
  '起止时间与相邻分段共用边界，修改会联动相邻分段；持续时间可直接输入（如 0\'27"；纯数字按分钟解析，27\'\' 表示 27 秒）。':
    'Start and end times share boundaries with adjacent segments and adjust them together. Duration can be typed directly (e.g. 0\'27"; plain numbers are parsed as minutes, 27\'\' means 27 seconds).',
  '开始时间': 'Start time',
  '结束时间': 'End time',
  '区间开始时间': 'Range start time',
  '区间结束时间': 'Range end time',
  '第一段固定从 0\'00" 开始': 'The first range always starts at 0\'00"',
  '修改后会自动调整前一段的结束时间': 'Editing this adjusts the previous range\'s end time',
  '修改后会自动调整后一段的开始时间': 'Editing this adjusts the next range\'s start time',
  '最后一段的结束时间等于总时长；修改会只延长或缩短最后一段': 'The last range ends at the total duration; editing it only extends or shortens the last range',
  '持续时间': 'Duration',
  '区间持续时间': 'Range duration',
  '输入本区间持续时间（如 0\'27"）；修改会移动结束边界，下一待定区间可被压缩到 0 秒并自动移除':
    'Enter this range\'s duration (e.g. 0\'27"); this moves its end boundary, and the next pending range can be compressed to 0s and removed',
  '输入本区间持续时间（如 0\'27"）；修改会移动结束边界，下一区间至少保留 0.25 秒':
    'Enter this range\'s duration (e.g. 0\'27"); this moves its end boundary, and the next range must keep at least 0.25 seconds',
  '输入本区间持续时间（如 0\'18"）；最后一段会同步改变总时长':
    'Enter this range\'s duration (e.g. 0\'18"); the last range also changes total duration',
  '类型': 'Type',
  '区间类型': 'Range type',
  '标签方向': 'Label orientation',
  '自动': 'Auto',
  '水平': 'Horizontal',
  '竖排': 'Vertical',
  '待定区间使用斜线占位样式，可先填写时间与备注，记下后续构想；确定后请在「类型」中改为移动、战斗或自定义区间。':
    'Pending ranges use a hatch placeholder. You can fill in time and notes to record ideas first; assign Traversal, Combat, or Custom in Type when ready.',
  '填充颜色': 'Fill color',
  '切换类型会恢复该类型的默认颜色。': 'Switching type restores that type\'s default color.',
  '敌人标签': 'Enemy tags',
  '还没有敌人标签。点击预设或输入自定义名称添加。': 'No enemy tags yet. Click a preset or type a custom name to add one.',
  '敌人标签名称 {name}': 'Enemy tag name {name}',
  '{name} 的数量，留空表示 1': '{name} quantity (blank means 1)',
  '上移 {name}': 'Move {name} up',
  '下移 {name}': 'Move {name} down',
  '移除 {name}': 'Remove {name}',
  '上移': 'Move up',
  '下移': 'Move down',
  '移除': 'Remove',
  '添加敌人': 'Add enemy',
  '预设库为空，添加敌人时会自动收集到这里。': 'The preset library is empty; enemies you add are collected here.',
  '已添加': 'Added',
  '添加 {name}': 'Add {name}',
  '删除预设 {name}': 'Delete preset {name}',
  '从预设库删除 {name}': 'Remove {name} from the preset library',
  '自定义标签…': 'Custom tag…',
  '自定义敌人标签名称': 'Custom enemy tag name',
  '添加': 'Add',
  '每个战斗 Beat 下方会显示一张敌人卡片：左列名称、右列数量（统一为 ×N，数量为 1 时也显示 ×1）。自定义添加的敌人会收入预设库，预设右上角的 × 只删除预设。':
    'Each combat Beat shows an enemy card below it: names on the left, counts on the right (always ×N, including ×1). Custom enemies are collected in the preset library; the × on a preset only deletes the preset.',
  '备注': 'Notes',
  '区间备注': 'Beat notes',
  '可选的设计备注，不会显示在导出图中': 'Optional design notes, not shown in exported charts',
  '在中点拆分（快捷键 S）': 'Split at midpoint (shortcut S)',
  '拆分': 'Split',
  '并入左侧相邻区间': 'Merge into left range',
  '并入左侧': 'Merge left',
  '并入右侧相邻区间': 'Merge into right range',
  '并入右侧': 'Merge right',
  '清空内容并设为待定区间；相邻待定区间会自动合并（快捷键 Delete）':
    'Clear the content and set to Pending; adjacent pending ranges merge automatically (Delete)',
  '删除': 'Delete',
  '拆分会在时间中点新建一个分段，右侧留空；删除会保留时间边界并把该区间清空为待定区间，相邻的待定区间会自动合并。这些操作都可以撤销。':
    'Split creates a new segment at the midpoint, leaving the right side empty; Delete keeps the time boundaries, clears the range to Pending, and merges adjacent pending ranges. Both actions can be undone.',
  // Environment inspector
  '时间格式无效，例如 1\'03"': 'Invalid time format, e.g. 1\'03"',
  '持续时间格式无效，例如 0\'49"': 'Invalid duration format, e.g. 0\'49"',
  '持续时间过短：每个环境段至少 0.25 秒': 'Duration too short: each environment must be at least 0.25 seconds',
  '持续时间过长：下一环境段至少需要保留 0.25 秒': 'Duration too long: the next environment must keep at least 0.25 seconds',
  '环境段属性': 'Environment properties',
  '环境带独立于 BEAT 分段：环境边界不必与 BEAT 边界对齐。起止时间与相邻环境段共用边界，蓝色短虚线会标出边界在下方 Beat 区间上的对齐位置；持续时间可直接输入（如 0\'49"；纯数字按分钟解析，49\'\' 表示 49 秒）。':
    'Environment bands are independent of BEAT segments: boundaries need not align with BEAT boundaries. Start and end times share boundaries with adjacent environments; blue dashed lines mark where each boundary falls on the Beat ranges below. Duration can be typed directly (e.g. 0\'49"; plain numbers are parsed as minutes, 49\'\' means 49 seconds).',
  '环境段开始时间': 'Environment start time',
  '环境段结束时间': 'Environment end time',
  '环境段持续时间': 'Environment duration',
  '输入后保持开始时间不变，并自动调整下一环境段的开始时间':
    'Keeps the start time and adjusts the next environment\'s start time',
  '输入后保持开始时间不变，并自动调整总时长与最后一段 Beat':
    'Keeps the start time and adjusts total duration and the last Beat',
  '环境段类型': 'Environment type',
  '环境名称': 'Environment name',
  '如 OUTDOOR / CAVE': 'e.g. OUTDOOR / CAVE',
  '待定区间使用斜线占位样式，可先填写时间、环境名称与备注，记下后续构想；确定后请在「类型」中改为环境段。':
    'Pending ranges use a hatch placeholder. You can fill in time, environment name, and notes to record ideas first; assign Environment in Type when ready.',
  '环境颜色': 'Environment color',
  '环境段备注': 'Environment notes',
  '在中点拆成两个环境段': 'Split at midpoint into two environments',
  '并入左侧相邻环境段': 'Merge into left environment',
  '并入右侧相邻环境段': 'Merge into right environment',
  '拆分会在时间中点新建一个环境段；删除会保留时间边界并把该环境段清空为待定区间，相邻的待定区间会自动合并。这些操作都可以撤销。':
    'Split creates a new environment at the midpoint; Delete keeps the time boundaries, clears the environment to Pending, and merges adjacent pending ranges. Both actions can be undone.',
  // Point inspector
  '{metric}需为 0–10 的数字': '{metric} must be a number from 0 to 10',
  '{metric}控制点属性': '{metric} control point properties',
  '{metric}控制点': '{metric} control point',
  '点 {i} / {n}': 'Point {i} / {n}',
  '曲线使用单调三次插值（PCHIP）：经过所有控制点，不会在两个点之间凭空过冲。纵轴为 0–10 的“{metric}”，数值越高表示该情绪越强。':
    'The curve uses monotone cubic interpolation (PCHIP): it passes through every control point without overshooting between points. The vertical axis measures “{metric}” from 0 to 10; higher values mean a stronger emotion.',
  '该控制点归属于已锁定的 Beat，不能修改时间、{metric}、事件，也不能删除。':
    'This control point belongs to a locked Beat and cannot be moved, edited, or deleted.',
  '归属区间': 'Owning range',
  '控制点归属区间': 'Control point owning range',
  '相邻区间中存在已锁定区间，归属不可切换': 'A neighbor is locked, so ownership cannot be changed',
  '控制点仅被归属区间锁定；改归属会让它跟随新的区间':
    'The point follows its owning range\'s lock; changing ownership moves it to the new range',
  '边界控制点可手动归属左侧或右侧 Beat；默认优先归属已确定的 Beat，其次归属左侧。所在 Beat 锁定后该点会被冻结。':
    'Boundary control points can be assigned to the left or right Beat; by default they follow the determined Beat first, otherwise the left one. A point is frozen if its owner is locked.',
  '只有处于两个 Beat 共享边界上的控制点才能切换归属；其余控制点归属所在时间段的 Beat。':
    'Only control points on a shared boundary between two Beats can switch ownership; all others belong to the Beat under their time.',
  '时间': 'Time',
  '控制点时间': 'Control point time',
  '控制点{metric}': '{metric} control point',
  '发生的事件（可选）': 'Event (optional)',
  '控制点事件': 'Control point event',
  '如：首次遭遇精英敌人 / 取得关键道具': 'e.g. First elite encounter / Obtained key item',
  '控制点标签': 'Control point label',
  '如：BOSS 登场 / 存档点 / 拐点': 'e.g. Boss entrance / Save point / Turning point',
  '标签只用于在关卡大纲和搜索中区分控制点，不会绘制到画布或导出图中。':
    'Labels only distinguish control points in the Level Outline and search; they are not drawn on the canvas or exported.',
  '该控制点归属于已锁定的 Beat，不能修改标签、时间、{metric}、事件，也不能删除。':
    'This control point belongs to a locked Beat; its label, time, {metric}, and event cannot be edited, and it cannot be deleted.',
  '删除该控制点': 'Remove this control point',
  '删除控制点': 'Delete control point',
  '事件是可选的文字记录，随项目保存与导出，不参与图表绘制。直接双击曲线区的空白处或曲线上即可添加新控制点；拖动圆点可调整位置；按住 Alt 暂时关闭吸附。':
    'Events are optional notes saved and exported with the project; they are not drawn on the chart. Double-click anywhere on the curve area to add a control point, drag a point to move it, and hold Alt to temporarily disable snapping.',
  '属性': 'Properties',
  '实时生效 · Ctrl+Z 撤销': 'Live updates · Ctrl+Z to undo',
  '搜索属性': 'Search properties',
  '搜索属性…': 'Search properties…',
  '清除属性搜索': 'Clear property search',
  '属性面板标签页': 'Property panel tabs',
  '元素属性': 'Element properties',
  '操作提示': 'Quick tips',
  '从画布开始设计': 'Design from the canvas',
  '选': 'Select',
  '：点击 BEAT、环境带或曲线圆点。': ': click a BEAT, environment band, or curve point.',
  '拖': 'Drag',
  '：拖分段边界改时长，拖圆点改时间与{metric}。': ': drag segment boundaries to change duration, or drag points to change time and {metric}.',
  '加': 'Add',
  '：在曲线区双击添加控制点；选中 BEAT 后按': ': double-click the curve area to add a control point; with a BEAT selected, press',
  '在中点拆分。': 'to split at the midpoint.',
  '吸附': 'Snap',
  '：靠近分段边界、其它控制点或网格时自动吸附，按住': ': snaps near segment boundaries, other control points, or the grid; hold',
  '临时关闭。': 'to temporarily disable.',
  '修改': 'Edit',
  '：右侧面板可直接输入起止时间与数值；一次拖动或一次输入只占一步撤销。':
    ': type start/end times and values directly in the panel; one drag or one entry is a single undo step.',
  '没有匹配的属性。': 'No matching properties.',
  // Metric presets and default project content
  '通用': 'General',
  '紧张度': 'Tension',
  '从容放松': 'Relaxed',
  '高度紧绷': 'Highly tense',
  '恐怖生存': 'Horror Survival',
  '惊吓度': 'Fear',
  '安心平静': 'Calm',
  '极度惊恐': 'Terrified',
  '合家欢 / 派对': 'Family / Party',
  '兴奋度': 'Excitement',
  '平静放松': 'Calm',
  '非常兴奋': 'Very excited',
  '动作 / 射击': 'Action / Shooter',
  '肾上腺素': 'Adrenaline',
  '冷静沉着': 'Composed',
  '肾上腺素飙升': 'Adrenaline rush',
  '平台跳跃 / 跑酷': 'Platformer / Parkour',
  '刺激度': 'Thrill',
  '平稳舒缓': 'Calm',
  '惊险刺激': 'Thrilling',
  '解谜 / 探索': 'Puzzle / Exploration',
  '好奇度': 'Curiosity',
  '兴致平平': 'Indifferent',
  '强烈好奇': 'Intensely curious',
  '叙事 / 角色扮演': 'Narrative / RPG',
  '沉浸度': 'Immersion',
  '抽离出戏': 'Disengaged',
  '完全沉浸': 'Fully immersed',
  '休闲 / 治愈': 'Casual / Cozy',
  '愉悦度': 'Delight',
  '平淡低落': 'Flat',
  '愉悦治愈': 'Uplifted',
  // Chart editor and tooltip
  '该时间处于锁定区间内，不能添加控制点': 'This time is inside a locked range; cannot add a control point',
  '控制点太密了：与相邻点至少间隔 0.1 秒': 'Control points are too close: leave at least 0.1 seconds between adjacent points',
  '关卡节奏图': 'Pacing Chart',
  '向右拖动延长关卡总时长，新增部分为待定区间': 'Drag right to extend total level duration; the added part becomes a pending Beat',
  '事件：{event}': 'Event: {event}',
  '未设置': 'None',
  '{label}：{value}': '{label}: {value}',
  // Export dialog and runtime errors
  '已导出 SVG 矢量图': 'SVG vector chart exported',
  'SVG 导出失败': 'SVG export failed',
  '导出失败：{message}': 'Export failed: {message}',
  'SVG 导出失败：{message}': 'SVG export failed: {message}',
  '已导出 PNG（{scale}×，{width} × {height} px）': 'PNG exported ({scale}×, {width} × {height} px)',
  '已导出 PNG（{scale}×）': 'PNG exported ({scale}×)',
  'PNG 导出失败': 'PNG export failed',
  'PNG 导出失败：{message}': 'PNG export failed: {message}',
  '导出节奏图': 'Export Pacing Chart',
  '白色背景，只包含图表本身，不带编辑器界面': 'White background with the chart only and no editor UI',
  '关闭导出对话框': 'Close export dialog',
  '关闭 (Esc)': 'Close (Esc)',
  '当前图表摘要': 'Current chart summary',
  '画布': 'Canvas',
  '关卡时长': 'Level duration',
  'SVG 矢量图': 'SVG vector chart',
  '无损缩放，适合排版、演示文稿与矢量软件二次编辑；字体已嵌入。':
    'Lossless scaling for layout, presentations, and vector editing; fonts are embedded.',
  '正在生成…': 'Generating…',
  '导出 SVG': 'Export SVG',
  'PNG · 2× 高清': 'PNG · 2× HD',
  '{width} × {height} px，适合文档、PPT 与网页插图。': '{width} × {height} px, good for documents, slides, and web images.',
  '导出 PNG 2×': 'Export PNG 2×',
  'PNG · 3× 超清': 'PNG · 3× Ultra HD',
  '{width} × {height} px，适合打印与大幅面展示。': '{width} × {height} px, good for print and large displays.',
  '导出 PNG 3×': 'Export PNG 3×',
  '提示：在右侧属性面板可以开关标题、BEAT 数量、时长、分钟网格与情绪指标刻度；导出内容会跟随当前显示设置。':
    'Tip: toggle title, BEAT count, duration, minute grid, and metric scale in the Details panel; exports follow the current display settings.',
  '正在导出，请稍候…': 'Exporting, please wait…',
  '完成': 'Done',
  'PNG 导出需要在浏览器中运行': 'PNG export must run in a browser',
  'SVG 渲染失败，无法生成 PNG': 'SVG rendering failed; cannot generate PNG',
  '浏览器无法创建画布，PNG 导出失败': 'The browser could not create a canvas; PNG export failed',
  'PNG 生成失败：图片过大或内存不足': 'PNG generation failed: image too large or out of memory',
  '总时长无效': 'Invalid total duration',
  '总时长不能小于 1 秒': 'Total duration cannot be less than 1 second',
  '存在已锁定的 Beat，无法等比缩放总时长；请先解锁':
    'A Beat is locked, so total duration cannot be scaled proportionally; unlock it first',
  '时长过短：等比缩放后会有分段小于最小长度，请先合并分段或减少时长跨度':
    'Duration too short: proportional scaling would leave a segment below the minimum length; merge segments or reduce the change first',
  '时长过短：缩放后没有可用的 Beat': 'Duration too short: no Beat remains after scaling',
  '时长过短：缩放后有 beat 小于最小长度，请先合并分段': 'Duration too short: a Beat would be below the minimum length after scaling; merge segments first',
  '时长过短：缩放后有环境段小于最小长度，请先合并分段': 'Duration too short: an environment would be below the minimum length after scaling; merge segments first',
  '最后一个 Beat 已锁定，无法修改总时长；请先解锁':
    'The last Beat is locked, so total duration cannot be changed; unlock it first',
  '时长过短：最后一段 beat 或环境段不能小于最小长度':
    'Duration too short: the last Beat or environment cannot be below the minimum length',
  '通过区间': 'Traversal',
  '浅色': 'Light',
  '深色': 'Dark',
  '切换到深色主题': 'Switch to dark theme',
  '切换到浅色主题': 'Switch to light theme',
  '当前浅色主题，切换到深色主题': 'Current theme: light. Switch to dark theme',
  '当前深色主题，切换到浅色主题': 'Current theme: dark. Switch to light theme',
  '切换界面语言为 {language}': 'Switch interface language to {language}',
  '界面语言': 'Interface language',
  '中文': '中文',
  'English': 'English',
  " · 已锁定": " · Locked",
  "= 50 秒）；所有时间按整秒显示。": "= 50 s); all times are displayed in whole seconds.",
  "{title} — 可编辑节奏图": "{title} — Editable pacing chart",
  "”，数值越高表示该情绪越强。": "”; the higher the value, the stronger this emotion.",
  "、事件，也不能删除。": ", event, or delete it.",
  "个": "",
  "关卡大纲": "Level Outline",
  "属性面板": "Details",
  "控制点 {index} / {total} · {time} · {label} {value}": "Control point {index} / {total} · {time} · {label} {value}",
  "文件菜单": "File menu",
  "时间格式为": "Time format:",
  "曲线使用单调三次插值（PCHIP）：经过所有控制点，不会在两个点之间凭空过冲。纵轴为 0–10 的“": "The curve uses monotone cubic interpolation (PCHIP): it passes through every control point without overshooting between points. Vertical axis 0–10 “",
  "点": "Point",
  "缩放 {percent}%": "Zoom {percent}%",
  "视图菜单": "View menu",
  "该控制点归属于已锁定的 Beat，不能修改时间、": "This control point belongs to a locked Beat; its time, ",
  "适合打印与大幅面展示。": "Good for printing and large displays.",
  "适合文档、PPT 与网页插图。": "Good for documents, slides, and web images.",
  "（例如": " (e.g. ",
  "（已锁定）": " (locked)",
  "），秒数请用双引号或双撇号（": "); use double quotes or double apostrophes for seconds (",
  "）；只输入数字时按分钟解析（": "); bare numbers are parsed as minutes (",
  "：拖分段边界改时长，拖圆点改时间与": ": drag section boundaries to change durations; drag points to change time and ",
  "情绪指标名称不能超过 {max} 个字符": "Metric name cannot exceed {max} characters",
  "当前预设「{gameType}」：0 表示“{low}”，10 表示“{high}”。预设只更改名称，不会改动曲线数据。": "Current preset “{gameType}”: 0 means “{low}”, 10 means “{high}”. Presets only change the name, not the curve data.",
  "BEAT {index} · {kind}{locked}": "BEAT {index} · {kind}{locked}",
  "锁定吸附": "Lock snapping",
  "吸附已锁定：拖动时自动吸附到固定步长与邻近目标，无需按住 Alt": "Snapping locked: drags follow the fixed step and snap to nearby targets without holding Alt",
  "吸附未锁定：自由拖动；按住 Alt 可临时吸附": "Snapping unlocked: drag freely; hold Alt to snap temporarily",
  "锁定缩放": "Lock zoom",
  "缩放已锁定：滚轮、双指、按钮与菜单均不会改变缩放": "Zoom locked: wheel, pinch, buttons, and menu will not change the zoom",
  "缩放未锁定：可滚轮、双指或按钮缩放画布": "Zoom unlocked: use the wheel, pinch, or buttons to zoom the canvas",
  "拖动 · Shift+拖动 · 吸附已锁定": "Drag · Shift+drag · Snapping locked",
  "拖动 · Shift+拖动 · Alt 临时吸附": "Drag · Shift+drag · Alt temporary snap",
  "操作指南": "Operation Guide",
  "操作指南…": "Operation Guide…",
  "全部快捷键与画布手势": "All keyboard shortcuts and canvas gestures",
  "关闭操作指南": "Close operation guide",
  "文件与编辑": "File & editing",
  "画布与吸附": "Canvas & snapping",
  "输入与下拉": "Inputs & dropdowns",
  "菜单、对话框与通用": "Menus, dialogs & general",
  "拖动": "Drag",
  "滚轮": "Wheel",
  "双击": "Double-click",
  "方向键": "Arrow keys",
  "撤销上一步操作": "Undo the previous action",
  "重做被撤销的操作": "Redo the last undone action",
  "保存项目为 JSON 文件": "Save the project as a JSON file",
  "打开项目 JSON 文件": "Open a project JSON file",
  "拆分选中的 Beat 或环境带": "Split the selected Beat or environment band",
  "删除选中对象（清空为待定区间）": "Delete the selected item (turns it into an undecided interval)",
  "取消选中当前对象": "Clear the current selection",
  "吸附解锁时，拖动中临时开启磁吸与固定步长吸附": "When snapping is unlocked, temporarily enable magnet and fixed-step snapping during a drag",
  "从两个已确定 Beat 的共享边界拖出待定 Beat": "Drag from a shared boundary between two decided Beats to create an undecided Beat",
  "拖出待定 Beat 时，按吸附步长的倍数调整长度": "When creating an undecided Beat, adjust its length in multiples of the snap step",
  "缩放画布（触控板双指捏合等同于 Ctrl+滚轮）": "Zoom the canvas (trackpad pinch is equivalent to Ctrl+Wheel)",
  "在曲线区域添加控制点": "Add a control point on the curve area",
  "提交单行输入、确认下拉选项或添加自定义敌人": "Commit single-line input, confirm a dropdown option, or add a custom enemy",
  "取消当前输入草稿或关闭下拉菜单": "Cancel the current input draft or close a dropdown menu",
  "在情绪指标预设下拉中移动选择项": "Move through the metric preset options",
  "标签页获得焦点时，在“元素属性 / 项目设置”间切换": "When a tab has focus, switch between Element Properties and Project Settings",
  "微调获得焦点的“曲线粗细 / 控制点大小”滑块": "Nudge the focused Curve Width or Point Size slider",
  "打开操作指南": "Open the operation guide",
  "关闭导出对话框、操作指南或顶部菜单": "Close the export dialog, operation guide, or open top menu",
  "在控件间移动键盘焦点": "Move keyboard focus between controls",
  "激活当前聚焦的按钮、复选框或标签页": "Activate the focused button, checkbox, or tab",
  "输入框、文本域、下拉框或可编辑区域聚焦时，全局快捷键不会触发；Esc 会取消当前输入草稿。": "Global shortcuts are disabled while an input, textarea, select, or editable area has focus; Esc cancels the current input draft.",
  "macOS 上 Ctrl 对应 ⌘ 键。": "On macOS, use ⌘ instead of Ctrl.",
};

export function translate(language: Language, key: string, vars?: TranslationVars): string {
  const template = language === 'en' ? EN[key] ?? key : key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

/** Preset/default metric names are stored in Chinese; show their English display name when available. */
export function displayMetricLabel(language: Language, label: string): string {
  return language === 'en' ? EN[label] ?? label : label;
}

/** Translate using the active UI language (set synchronously by App before rendering children). */
export function tr(key: string, vars?: TranslationVars): string {
  return translate(activeLanguage, key, vars);
}
