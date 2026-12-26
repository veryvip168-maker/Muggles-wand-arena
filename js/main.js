// 啟動入口：組裝依賴、rAF 固定步長（1/60s）主迴圈、UI 與狀態同步
import { GAME_CONFIG } from './core/config.js';
import { STATE } from './core/state.js';
import { Input } from './core/input.js';
import { loadOptionalAssets } from './core/assets.js';
import { loadSettings } from './core/settings.js';
import { sound } from './audio/soundManager.js';
import { Game } from './game/game.js';
import { Renderer } from './game/render/renderer.js';
import { Overlay } from './ui/overlay.js';

const canvas = document.getElementById('game');
const overlayRoot = document.getElementById('overlay');

const renderer = new Renderer(canvas);
const game = new Game();
const input = new Input();

let ignoreBlurUntil = 0;

function requestFullscreen() {
  ignoreBlurUntil = performance.now() + 1500;
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      const p = el.requestFullscreen();
      if (p && p.catch) p.catch(() => {});
    }
  } catch (err) {
    /* 忽略：非使用者手勢或不支援 */
  }
}

// 音訊音量：啟動先套用已儲存設定；首次 keydown / pointerdown 解鎖 AudioContext
sound.setVolumesFromSettings(loadSettings());
const unlockAudio = () => {
  const ok = sound.unlock();
  // 解鎖成功後在背景一次預載 manifest 全部本地音檔（21 檔約 5.5MB）
  if (ok) sound.preloadAudio();
  return ok;
};
window.addEventListener('keydown', unlockAudio, { passive: true });
window.addEventListener('pointerdown', unlockAudio, { passive: true });

const overlay = new Overlay(overlayRoot, {
  onStart: () => {
    requestFullscreen();
    unlockAudio();
    game.startRun(1);
    sound.setBgmScene('normal');
  },
  onResume: () => game.togglePause(),
  onRestart: () => {
    requestFullscreen();
    unlockAudio();
    game.restart();
    sound.setBgmScene('normal');
  },
  onTitle: () => {
    game.toTitle();
    sound.stopBgm(0.35);
  },
  onVolumeChange: (settings) => sound.setVolumesFromSettings(settings),
});

game.setHandlers({
  onSettlement: (data) => {
    overlay.showSettlement(data);
  },
  onStateChange: () => syncOverlay(),
});

input.setHandlers({
  onAction: (playerTag, action) => game.handleAction(playerTag, action),
  // ESC：設置面板開著時先關閉返回上一層；否則切換暫停／繼續
  onPause: () => {
    if (overlay.current === 'settings') {
      overlay.closeSettings();
      return;
    }
    game.togglePause();
  },
});

function syncOverlay() {
  switch (game.state) {
    case STATE.TITLE:
      overlay.showTitle();
      input.setEnabled(false);
      sound.setPaused(false);
      break;
    case STATE.PLAYING:
      overlay.hide();
      input.setEnabled(true);
      sound.setPaused(false);
      break;
    case STATE.PAUSED:
      overlay.showPause();
      input.setEnabled(false);
      sound.setPaused(true); // 暫停時 BGM 音量自動減半
      break;
    case STATE.SETTLEMENT:
      input.setEnabled(false);
      sound.setPaused(false);
      break;
    default:
      break;
  }
}

// 失焦 / 分頁隱藏自動暫停（避開剛點擊全螢幕或開始時的焦點切換）
window.addEventListener('blur', () => {
  if (performance.now() < ignoreBlurUntil) return;
  if (game.state === STATE.PLAYING) game.togglePause();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.state === STATE.PLAYING) game.togglePause();
});

// 可選圖片：列入 assets/manifest.js 的 PNG 會自動替換幾何占位
loadOptionalAssets();

// 供除錯與自動化測試使用
window.__game = game;
window.__renderer = renderer;
window.__overlay = overlay;

syncOverlay();

// 主迴圈：固定步長 1/60s 累加器（每幀最多追 4 步）
const STEP = 1 / 60;
let last = performance.now();
let acc = 0;

function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt < 0) dt = 0;
  if (dt > 0.1) dt = 0.1;

  acc += dt;
  let steps = 0;
  while (acc >= STEP && steps < 4) {
    game.update(STEP);
    acc -= STEP;
    steps++;
  }
  if (steps >= 4) acc = 0;

  renderer.render(game);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
