import { GAME_CONFIG } from './config.js';

const ARROW_CODES = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

// 純鍵盤輸入：適配 BLE 魔杖與映射為鍵盤的 Switch 手柄
export class Input {
  constructor() {
    this.bindings = JSON.parse(JSON.stringify(GAME_CONFIG.defaultBindings));
    this.codeToAction = new Map();
    this.handlers = null;
    this.enabled = false;
    this.rebuild();
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
  }

  rebuild() {
    this.codeToAction.clear();
    for (const playerTag of Object.keys(this.bindings)) {
      const map = this.bindings[playerTag];
      for (const action of Object.keys(map)) {
        this.codeToAction.set(map[action], { player: playerTag, action });
      }
    }
  }

  setHandlers(h) {
    this.handlers = h;
  }

  setEnabled(v) {
    this.enabled = !!v;
  }

  onKeyDown(e) {
    // 僅在遊戲進行中（enabled）攔截方向鍵與空白鍵的預設行為；
    // 設置面板的滑桿／按鈕聚焦時不攔截，讓表單可用鍵盤操作
    if (this.enabled && (ARROW_CODES.has(e.code) || e.code === 'Space')) {
      e.preventDefault();
    }
    // 長按連發一律忽略
    if (e.repeat) return;
    // 保留瀏覽器快捷鍵
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    if (e.code === 'Escape') {
      if (this.handlers && this.handlers.onPause) {
        e.preventDefault();
        this.handlers.onPause();
      }
      return;
    }

    if (!this.enabled) return;
    const m = this.codeToAction.get(e.code);
    if (m) {
      e.preventDefault();
      if (this.handlers && this.handlers.onAction) this.handlers.onAction(m.player, m.action);
    }
  }
}
