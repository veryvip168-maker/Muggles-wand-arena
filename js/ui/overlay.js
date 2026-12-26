// DOM 覆蓋層：標題、暫停、遊戲設置、結算（互動介面用 DOM，戰鬥世界與 HUD 用 Canvas）
import { formatElapsed } from '../core/utils.js';
import {
  SETTING_DEFS,
  loadSettings,
  saveSettings,
  resetSettings,
  formatSettingValue,
} from '../core/settings.js';

export class Overlay {
  constructor(root, handlers) {
    this.root = root;
    this.handlers = handlers || {};
    this.current = null;
    this.settingsReturn = 'title';

    root.innerHTML = `
      <div class="panel title-panel" data-panel="title" hidden>
        <div class="logo">體感魔法塔防</div>
        <div class="subtitle">MAGIC DEFENSE</div>
        <p class="tagline">1 人模式 · 元素法師 · 清空波次迎戰關底 Boss</p>
        <div class="controls-card">
          <div class="ctrl-row">
            <span class="keys"><kbd>J</kbd><kbd>K</kbd><kbd>L</kbd></span>
            <span class="ctrl-text"><b>元素相剋（1.5× 暴擊）</b>：<kbd>J</kbd> 火球剋木乃伊 ｜ <kbd>K</kbd> 水柱剋南瓜怪 ｜ <kbd>L</kbd> 雷電剋哥布林</span>
          </div>
          <div class="ctrl-row">
            <span class="keys"></span>
            <span class="ctrl-text"><b>三連擊升階</b>：連續施法觸發 1 階 → 2 階 → 3 階三目標大彈道</span>
          </div>
          <div class="ctrl-row">
            <span class="keys"><kbd>U</kbd></span>
            <span class="ctrl-text"><b>護盾反彈</b>：敵人蓄力射擊時按 U 開盾，可精準反彈砲彈</span>
          </div>
          <div class="ctrl-row">
            <span class="keys"><kbd>I</kbd><kbd>ESC</kbd></span>
            <span class="ctrl-text"><b>全屏大招</b>：能量滿後按 I 釋放三系連環「元素審判」（ESC 暫停/設置）</span>
          </div>
        </div>
        <p class="hint">每波需清空全部怪物、經過 1.5 秒提示後才會推進；第 4 波起加入重裝魔法騎士。<br>清完設定的波數後關底 Boss 降臨，擊殺 Boss 即通關。</p>
        <div class="btn-row">
          <button class="btn primary" data-act="start">開始遊戲</button>
          <button class="btn" data-act="settings">遊戲設置</button>
          <button class="btn" data-act="fullscreen">切換全螢幕</button>
        </div>
      </div>

      <div class="panel pause-panel" data-panel="pause" hidden>
        <h2>暫停中</h2>
        <p class="tagline">按 ESC 或點擊下方按鈕繼續</p>
        <div class="btn-row column">
          <button class="btn primary" data-act="resume">繼續遊戲</button>
          <button class="btn" data-act="settings">遊戲設置</button>
          <button class="btn" data-act="restart">重新開始</button>
          <button class="btn" data-act="title">返回標題</button>
        </div>
      </div>

      <div class="panel settings-panel" data-panel="settings" hidden>
        <h2>遊戲設置</h2>
        <div class="settings-list" data-el="settingsList"></div>
        <p class="settings-note" data-el="settingsNote"></p>
        <div class="btn-row">
          <button class="btn" data-act="settings-reset">恢復預設值</button>
          <button class="btn primary" data-act="settings-close">返回</button>
        </div>
      </div>

      <div class="panel settlement-panel" data-panel="settlement" hidden>
        <h2 data-el="title">勝利！</h2>
        <div class="stars" data-el="stars"></div>
        <div class="stats" data-el="stats"></div>
        <div class="btn-row">
          <button class="btn primary" data-act="restart">再玩一次</button>
          <button class="btn" data-act="title">返回標題</button>
        </div>
      </div>
    `;

    this.buildSettingsRows();

    root.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'start') this.handlers.onStart && this.handlers.onStart();
      else if (act === 'fullscreen') this.toggleFullscreen();
      else if (act === 'resume') this.handlers.onResume && this.handlers.onResume();
      else if (act === 'restart') this.handlers.onRestart && this.handlers.onRestart();
      else if (act === 'title') this.handlers.onTitle && this.handlers.onTitle();
      else if (act === 'settings') this.openSettings(this.current === 'pause' ? 'pause' : 'title');
      else if (act === 'settings-close') this.closeSettings();
      else if (act === 'settings-reset') this.resetSettings();
    });

    root.addEventListener('input', (e) => {
      const inp = e.target && e.target.closest ? e.target.closest('input[type="range"][data-key]') : null;
      if (!inp) return;
      const cur = loadSettings();
      cur[inp.dataset.key] = parseFloat(inp.value);
      const saved = saveSettings(cur);
      this.updateSettingLabels(saved);
      // 音量滑桿即時套用（玩法設定仍於下一局生效）
      if (this.handlers.onVolumeChange) this.handlers.onVolumeChange(saved);
    });
  }

  buildSettingsRows() {
    const list = this.root.querySelector('[data-el="settingsList"]');
    for (const def of SETTING_DEFS) {
      const row = document.createElement('div');
      row.className = 'setting-row';

      const head = document.createElement('div');
      head.className = 'setting-head';
      const label = document.createElement('span');
      label.className = 'setting-label';
      label.textContent = def.label;
      const val = document.createElement('span');
      val.className = 'setting-value';
      val.dataset.val = def.key;
      head.appendChild(label);
      head.appendChild(val);

      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'setting-range';
      input.min = String(def.min);
      input.max = String(def.max);
      input.step = String(def.step);
      input.dataset.key = def.key;

      row.appendChild(head);
      row.appendChild(input);
      list.appendChild(row);
    }
  }

  updateSettingLabels(settings) {
    for (const def of SETTING_DEFS) {
      const el = this.root.querySelector(`[data-val="${def.key}"]`);
      if (el) el.textContent = formatSettingValue(def, settings[def.key]);
    }
  }

  syncSettingsUI(settings = loadSettings()) {
    for (const def of SETTING_DEFS) {
      const inp = this.root.querySelector(`input[data-key="${def.key}"]`);
      if (inp) inp.value = String(settings[def.key]);
    }
    this.updateSettingLabels(settings);
  }

  openSettings(from) {
    this.settingsReturn = from === 'pause' ? 'pause' : 'title';
    this.syncSettingsUI();
    const note = this.root.querySelector('[data-el="settingsNote"]');
    note.textContent = this.settingsReturn === 'pause'
      ? '玩法設定於下一局生效（重新開始或再玩一次時套用）；音量滑桿即時生效；設定會自動記憶於此瀏覽器。'
      : '玩法設定於開始遊戲時生效；音量滑桿即時生效；設定會自動記憶於此瀏覽器。';
    this.show('settings');
  }

  closeSettings() {
    this.show(this.settingsReturn || 'title');
  }

  resetSettings() {
    const d = resetSettings();
    this.syncSettingsUI(d);
    if (this.handlers.onVolumeChange) this.handlers.onVolumeChange(d);
  }

  show(name) {
    this.root.classList.remove('hidden');
    for (const p of this.root.querySelectorAll('[data-panel]')) {
      p.hidden = p.dataset.panel !== name;
    }
    this.current = name;
  }

  hide() {
    this.root.classList.add('hidden');
    for (const p of this.root.querySelectorAll('[data-panel]')) p.hidden = true;
    this.current = null;
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
  }

  showTitle() {
    this.show('title');
  }

  showPause() {
    this.show('pause');
  }

  showSettlement(data) {
    const titleEl = this.root.querySelector('[data-el="title"]');
    titleEl.textContent = '勝利！';

    const starsEl = this.root.querySelector('[data-el="stars"]');
    starsEl.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const s = document.createElement('span');
      s.className = 'star' + (i < data.stars ? ' on' : '');
      s.textContent = '★';
      starsEl.appendChild(s);
    }

    const statsEl = this.root.querySelector('[data-el="stats"]');
    statsEl.innerHTML = `
      <div><span>通關方式</span><b>${data.method}</b></div>
      <div><span>用時</span><b>${formatElapsed(data.timeUsed)}</b></div>
      <div><span>結界剩餘</span><b>${data.energy} / ${data.maxEnergy}</b></div>
      <div><span>擊殺數</span><b>${data.kills}</b></div>
      <div><span>Lv.3 連擊</span><b>${data.lv3}</b></div>
      <div><span>大招釋放</span><b>${data.ults}</b></div>
    `;

    this.show('settlement');
  }

  toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch (err) {
      /* 忽略 */
    }
  }
}