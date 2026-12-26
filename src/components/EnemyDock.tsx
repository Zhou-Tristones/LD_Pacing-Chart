import { useEffect, useState } from 'react';
import { ENEMY_NAME_MAX_LENGTH } from '../enemies';
import { tr } from '../i18n';
import {
  addEnemyPreset,
  addEnemyTag,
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

  if (!beat || beat.kind === 'undecided') return null;

  const activeBeat = beat;
  const locked = activeBeat.locked === true;
  const hasEnemy = (name: string) =>
    activeBeat.enemies.some((tag) => tag.name.toLowerCase() === name.toLowerCase());

  function addCustomEnemy() {
    const name = newEnemy.trim();
    if (!name) {
      notify(tr("请输入敌人标签名称"), 'error');
      return;
    }
    if (hasEnemy(name)) {
      notify(tr("同一区间内已存在同名敌人标签"), 'error');
      return;
    }
    onEdit((cur) => addEnemyPreset(addEnemyTag(cur, activeBeat.id, name), name));
    setNewEnemy('');
  }

  function addPresetEnemy(name: string) {
    if (hasEnemy(name)) return;
    onEdit((cur) => addEnemyTag(cur, activeBeat.id, name));
  }

  function removePresetEnemy(name: string) {
    onEdit((cur) => removeEnemyPreset(cur, name));
  }

  return (
    <section
      className={`enemy-dock${locked ? ' is-locked' : ''}`}
      aria-labelledby="enemy-dock-title"
      data-enemy-dock-for={activeBeat.id}
    >
      <div className="enemy-dock-head">
        <span className="enemy-dock-kicker">ENEMY PALETTE</span>
        <h2 id="enemy-dock-title">{tr("添加敌人")}</h2>
        <span className="enemy-dock-target">
          {tr("BEAT {index} · {kind}{locked}", {
            index: beatIndex + 1,
            kind: tr(KIND_LABELS[activeBeat.kind]),
            locked: locked ? tr("（已锁定）") : '',
          })}
        </span>
      </div>

      <fieldset className="enemy-dock-body" disabled={locked}>
        <div className="preset-row">
          {project.enemyPresets.length === 0 ? (
            <span className="preset-empty">{tr("预设库为空，添加敌人时会自动收集到这里。")}</span>
          ) : (
            project.enemyPresets.map((name) => (
              <span key={name} className="enemy-preset">
                <button
                  type="button"
                  className="btn btn-small btn-preset"
                  disabled={hasEnemy(name)}
                  onClick={() => addPresetEnemy(name)}
                  title={hasEnemy(name) ? tr("已添加") : tr("添加 {name}", { name })}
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
      </fieldset>
      <p className="enemy-dock-hint">
        {tr("每个战斗 Beat 下方会显示一张敌人卡片：左列名称、右列数量（统一为 ×N，数量为 1 时也显示 ×1）。自定义添加的敌人会收入预设库，预设右上角的 × 只删除预设。")}
      </p>
    </section>
  );
}
