import { useEffect, useState } from 'react';
import { ENEMY_NAME_MAX_LENGTH } from '../enemies';
import { tr } from '../i18n';
import {
  addOrIncrementEnemyTag,
  addEnemyPreset,
  removeEnemyPreset,
} from '../model';
import type {
  BeatKind,
  Notify,
  Project,
  ProjectUpdater,
  Selection,
} from '../types';

const KIND_LABELS: Record<BeatKind, string> = {
  traversal: '移动区间',
  combat: '战斗区间',
  custom: '自定义区间',
  undecided: '待定区间',
};

export interface EnemyDockProps {
  project: Project;
  selection: Selection;
  onEdit: (updater: ProjectUpdater) => void;
  notify: Notify;
}

export function EnemyDock({ project, selection, onEdit, notify }: EnemyDockProps) {
  const beatIndex =
    selection?.type === 'beat'
      ? project.beats.findIndex((item) => item.id === selection.id)
      : -1;
  const beat = beatIndex >= 0 ? project.beats[beatIndex] : null;
  const beatId = beat?.id ?? null;
  const [newEnemy, setNewEnemy] = useState('');

  useEffect(() => {
    setNewEnemy('');
  }, [beatId]);

  const pending = beat?.kind === 'undecided';
  const locked = beat?.locked === true;
  const targetBeat = beat && !pending && !locked ? beat : null;
  const inactiveHint = !beat
    ? '请先选择一个可添加敌人的 Beat。'
    : pending
      ? '待定区间不能添加敌人，请先选择一个已确定类型的 Beat；预设库仍可维护。'
      : locked
        ? '当前 Beat 已锁定，不能添加敌人；预设库仍可维护。'
        : '';

  function addCustomEnemy() {
    const name = newEnemy.trim();
    if (!name) {
      notify(tr("请输入敌人标签名称"), 'error');
      return;
    }
    if (targetBeat) {
      const beatId = targetBeat.id;
      onEdit((cur) =>
        addEnemyPreset(addOrIncrementEnemyTag(cur, beatId, name), name),
      );
      setNewEnemy('');
      return;
    }
    const exists = project.enemyPresets.some(
      (preset) => preset.toLowerCase() === name.toLowerCase(),
    );
    if (!exists) {
      onEdit((cur) => addEnemyPreset(cur, name));
      setNewEnemy('');
      notify(tr("已加入预设库，请选择可添加敌人的 Beat 后点击预设添加。"));
    } else {
      notify(tr(inactiveHint), 'error');
    }
  }

  function addPresetEnemy(name: string) {
    if (!targetBeat) {
      notify(tr(inactiveHint), 'error');
      return;
    }
    const beatId = targetBeat.id;
    onEdit((cur) => addOrIncrementEnemyTag(cur, beatId, name));
  }

  function removePresetEnemy(name: string) {
    onEdit((cur) => removeEnemyPreset(cur, name));
  }

  return (
    <section
      className={`enemy-dock${locked ? ' is-locked' : ''}${targetBeat ? '' : ' is-inactive'}`}
      aria-labelledby="enemy-dock-title"
      data-enemy-dock-for={beat?.id}
      data-enemy-dock-status={
        targetBeat ? 'ready' : pending ? 'pending' : locked ? 'locked' : 'no-beat'
      }
    >
      <div className="enemy-dock-head">
        <span className="enemy-dock-kicker">ENEMY PALETTE</span>
        <h2 id="enemy-dock-title">{tr("添加敌人")}</h2>
        <span className="enemy-dock-target">
          {beat
            ? tr(
                pending
                  ? "BEAT {index} · {kind}（不可添加）"
                  : "BEAT {index} · {kind}{locked}",
                {
                  index: beatIndex + 1,
                  kind: tr(KIND_LABELS[beat.kind]),
                  locked: locked ? tr("（已锁定）") : '',
                },
              )
            : tr("未选中 Beat")}
        </span>
      </div>

      <div className="enemy-dock-body">
        <div className="preset-row">
          {project.enemyPresets.length === 0 ? (
            <span className="preset-empty">{tr("预设库为空；可在右侧输入名称添加第一个预设。")}</span>
          ) : (
            project.enemyPresets.map((name) => (
              <span key={name} className="enemy-preset">
                <button
                  type="button"
                  className="btn btn-small btn-preset"
                  disabled={locked}
                  onClick={() => addPresetEnemy(name)}
                  title={tr("添加 {name}", { name })}
                >
                  {name}
                </button>
                <button
                  type="button"
                  className="enemy-preset-delete"
                  onClick={() => removePresetEnemy(name)}
                  aria-label={tr("删除预设 {name}", { name })}
                  title={tr("从预设库删除 {name}", { name })}
                >
                  <svg
                    className="enemy-preset-delete-icon"
                    viewBox="0 0 12 12"
                    width="8"
                    height="8"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path
                      d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </span>
            ))
          )}
        </div>
        <div className="add-row">
          <input
            type="text"
            className="field-input"
            value={newEnemy}
            onChange={(e) => setNewEnemy(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCustomEnemy();
              }
            }}
            placeholder={tr("自定义标签…")}
            aria-label={tr("自定义敌人标签名称")}
            maxLength={ENEMY_NAME_MAX_LENGTH}
            autoComplete="off"
          />
          <button type="button" className="btn btn-small" onClick={addCustomEnemy}>
            {tr("添加")}
          </button>
        </div>
      </div>
      <p className="enemy-dock-hint">
        {targetBeat
          ? tr("点击预设或输入自定义名称：当前 Beat 没有该敌人时添加 ×1，再次点击或添加会把数量 +1；预设右上角的 × 只删除预设库条目。")
          : tr(inactiveHint)}
      </p>
    </section>
  );
}
