// 怪物／Boss 貼圖正規化錨點與繪製（由 tools/process_assets.py 產生）
// 六張貼圖（mummy / goblin_pot / goblin_nopot / pumpkin / knight / boss）統一輸出為 1024×1024，
// 本體高 680px、腳底基準線 Y=900、身體中心 X=480（與元素法師貼圖相同標準）。
// 遊戲端以 scale = enemy.height / 680 繪製；哥布林兩版共用同一變換，掉鍋時人物本體不跳動。
import { getAsset } from '../../core/assets.js';
import { makeCanvas } from '../../core/utils.js';

export const ENEMY_SPRITE_NORM = {
  canvasW: 1024,
  canvasH: 1024,
  centerX: 480,
  baselineY: 900,
  bodyH: 680,
};

// 小怪外觀 key：哥布林依掉鍋、南瓜怪依掉南瓜狀態切換對應雙貼圖（dropped = 已失去配件）
export function getEnemySpriteKey(type, dropped = false) {
  if (type === 'goblin') return dropped ? 'goblin_nopot' : 'goblin_pot';
  if (type === 'pumpkin') return dropped ? 'pumpkin_nopumpkin' : 'pumpkin';
  if (type === 'mummy' || type === 'knight' || type === 'boss') return type;
  return null;
}

// 離屏快取：色塊剪影（受擊閃光用）與柔光輪廓（Rim Light 用），每張貼圖每種顏色只生成一次
const TEX_SIZE = 512;
const tintCache = new Map(); // `${key}|${color}` -> canvas（色塊剪影，保留原 alpha）
const rimCache = new Map();  // `${key}|${color}` -> canvas（輪廓光暈）

function buildTint(key, img, color) {
  const cacheKey = `${key}|${color}`;
  let c = tintCache.get(cacheKey);
  if (c) return c;
  c = makeCanvas(TEX_SIZE, TEX_SIZE);
  const g = c.getContext('2d');
  g.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
  g.drawImage(img, 0, 0, TEX_SIZE, TEX_SIZE);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  tintCache.set(cacheKey, c);
  return c;
}

function buildRim(key, img, color) {
  const cacheKey = `${key}|${color}`;
  let c = rimCache.get(cacheKey);
  if (c) return c;
  const sil = buildTint(key, img, color);
  c = makeCanvas(TEX_SIZE, TEX_SIZE);
  const g = c.getContext('2d');
  g.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
  // 以多個小偏移疊出柔和外輪廓光（只在首次建立時計算，不逐幀使用 shadowBlur）
  const r1 = 2.6;
  const r2 = 5.2;
  g.globalAlpha = 0.12;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.drawImage(sil, Math.cos(a) * r1, Math.sin(a) * r1);
  }
  g.globalAlpha = 0.065;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.26;
    g.drawImage(sil, Math.cos(a) * r2, Math.sin(a) * r2);
  }
  // 中央淡淡填色，讓半透明邊緣也帶一點環境光
  g.globalAlpha = 0.18;
  g.drawImage(sil, 0, 0);
  g.globalAlpha = 1;
  rimCache.set(cacheKey, c);
  return c;
}

// 以「腳底中心」為原點繪製敵人貼圖（呼叫前 ctx 已 translate 到 enemy.x / footY，可再套用傾身／旋轉）
// opts: { bob, flashColor, flashAlpha, rim, rimColor, rimAlpha }
export function drawEnemySprite(ctx, key, renderHeight, opts = {}) {
  const img = getAsset(key);
  if (!img) return false; // 圖片尚未載入或載入失敗 → 呼叫端回退幾何占位
  const N = ENEMY_SPRITE_NORM;
  const s = renderHeight / N.bodyH;
  const bob = opts.bob || 0;
  const dx = -N.centerX * s;
  const dy = -N.baselineY * s + bob;
  const dw = N.canvasW * s;
  const dh = N.canvasH * s;

  // 微弱環境輪廓光（Rim Light）
  if (opts.rim !== false) {
    const rim = buildRim(key, img, opts.rimColor || '#9fc8ff');
    ctx.save();
    ctx.globalAlpha *= (opts.rimAlpha != null ? opts.rimAlpha : 0.5);
    ctx.drawImage(rim, dx, dy, dw, dh);
    ctx.restore();
  }

  // 本體貼圖
  ctx.drawImage(img, dx, dy, dw, dh);

  // 受擊閃光：以元素色剪影加色疊加（取代舊幾何的矩形閃光框，不影響輪廓）
  if (opts.flashAlpha > 0 && opts.flashColor) {
    const tint = buildTint(key, img, opts.flashColor);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha *= Math.min(1, opts.flashAlpha) * 0.85;
    ctx.drawImage(tint, dx, dy, dw, dh);
    ctx.restore();
  }
  return true;
}