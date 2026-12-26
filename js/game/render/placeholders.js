// 無圖片幾何占位模式：發光邊框幾何圖形 + 文字標籤（快取精靈）
// 若 assets/<key>.png 已載入，會自動以圖片替換占位圖形
import { clamp, hexToRgba, makeCanvas, roundRect } from '../../core/utils.js';
import { GAME_CONFIG } from '../../core/config.js';
import { getAsset } from '../../core/assets.js';
import { drawEnemySprite, getEnemySpriteKey } from './enemySprites.js';

const FONT_STACK = '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC", "Segoe UI", sans-serif';

// ───────────────────────── 快取精靈 ─────────────────────────

const glowCache = new Map();

export function getGlowSprite(color) {
  let c = glowCache.get(color);
  if (c) return c;
  c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, hexToRgba(color, 0.9));
  grad.addColorStop(0.35, hexToRgba(color, 0.42));
  grad.addColorStop(1, hexToRgba(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  glowCache.set(color, c);
  return c;
}

export function drawGlow(ctx, color, cx, cy, radius, alpha = 0.6) {
  if (radius <= 0 || alpha <= 0) return;
  const sp = getGlowSprite(color);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(sp, cx - radius, cy - radius, radius * 2, radius * 2);
  ctx.restore();
}

const labelCache = new Map();

export function drawLabel(ctx, text, x, y, opts = {}) {
  const size = Math.round(opts.size || 22);
  const color = opts.color || '#ffffff';
  const stroke = opts.stroke || 'rgba(8,6,20,0.92)';
  const strokeWidth = Math.round(opts.strokeWidth || Math.max(4, size * 0.2));
  const weight = opts.weight || 'bold';
  const key = `${text}|${size}|${color}|${strokeWidth}|${weight}`;
  let sp = labelCache.get(key);
  if (!sp) {
    if (labelCache.size > 700) labelCache.clear();
    let c = makeCanvas(8, 8);
    let g = c.getContext('2d');
    const font = `${weight} ${size}px ${FONT_STACK}`;
    g.font = font;
    const w = Math.ceil(g.measureText(text).width) + strokeWidth * 2 + 10;
    const h = Math.ceil(size * 1.4) + strokeWidth + 4;
    c.width = w;
    c.height = h;
    g = c.getContext('2d');
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = strokeWidth;
    g.strokeStyle = stroke;
    g.strokeText(text, w / 2, h / 2);
    g.fillStyle = color;
    g.fillText(text, w / 2, h / 2);
    sp = { canvas: c, w, h };
    labelCache.set(key, sp);
  }
  ctx.drawImage(sp.canvas, Math.round(x - sp.w / 2), Math.round(y - sp.h / 2));
}

export function drawShadow(ctx, rx, alpha = 0.35) {
  ctx.save();
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  ctx.beginPath();
  ctx.ellipse(0, 4, rx, Math.max(8, rx * 0.28), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawImageFallback(ctx, key, h, flashColor, flashAlpha) {
  const img = getAsset(key);
  if (!img) return false;
  const wImg = h * (img.naturalWidth / Math.max(1, img.naturalHeight));
  ctx.drawImage(img, -wImg / 2, -h, wImg, h);
  if (flashAlpha > 0 && flashColor) drawFlashBox(ctx, -wImg / 2, -h, wImg, h, flashColor, flashAlpha);
  return true;
}

function drawFlashBox(ctx, x, y, w, h, color, alpha) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = clamp(alpha, 0, 1) * 0.72;
  ctx.fillStyle = color;
  roundRect(ctx, x, y, w, h, Math.min(w, h) * 0.22);
  ctx.fill();
  ctx.restore();
}

// ───────────────────────── 元素法師（全元素）─────────────────────────

// 三段式揮杖儀式（0.80s 真實時間）：
//   Phase 1 0.00–0.50s 高舉蓄勢起手（後仰、舉杖過頭、雙層魔法陣聚氣）
//   Phase 2 0.50–0.65s 前傾下劈釋放（命中幀 0.50s）
//   Phase 3 0.65–0.80s 持杖定格收勢餘韻
// 連擊等級縮放：Lv.1 ×1.0、Lv.2 ×1.25、Lv.3 ×1.5（幅度／弧光／魔法陣同步放大）
export const SWING_WINDUP = GAME_CONFIG.windup;        // 0.50s：蓄力結束／下劈開始／命中幀
export const SWING_PHASE2_DURATION = 0.15;             // 下劈 0.50–0.65s
export const SWING_DURATION = 0.80;                    // 總時長 0.80s（收勢 0.65–0.80s）
export const SWING_PHASE2_END = SWING_WINDUP + SWING_PHASE2_DURATION;

export function swingScale(level) {
  return level >= 3 ? 1.5 : level === 2 ? 1.25 : 1.0;
}

// 依揮杖狀態（swing.t / swing.level）計算該幀姿勢幾何（原點＝腳底中心）
// 回傳 shoulder / hand / tip（魔杖尖端 local 座標）、角度、傾身量與縮放，供佔位繪製、PNG 疊加特效與技能施放起點共用
export function getSwingVisual(h, w, swing, opts = {}) {
  const t = Math.max(0, swing.t || 0);
  const dur = swing.duration || SWING_DURATION;
  const windup = SWING_WINDUP;
  const phase2End = windup + SWING_PHASE2_DURATION;
  const scale = swingScale(swing.level || 1);
  const phase = t < windup ? 1 : t < phase2End ? 2 : 3;
  const shoulder = { x: w * 0.18, y: -h * 0.60 };
  const lerpAng = (a, b, q) => a + (b - a) * q;
  const easeOut = (q) => 1 - (1 - q) * (1 - q);

  let p;
  let lean;
  let shiftX;
  if (phase === 1) {
    p = clamp(t / windup, 0, 1);
    lean = -0.06 * p * scale; // 微微後仰
    shiftX = -2 * p * scale;
  } else if (phase === 2) {
    p = clamp((t - windup) / SWING_PHASE2_DURATION, 0, 1);
    const e = easeOut(p);
    lean = (-0.06 + 0.14 * e) * scale; // 猛力前傾
    shiftX = (-2 + 12 * e) * scale;    // 向前跨步
  } else {
    p = clamp((t - phase2End) / Math.max(0.001, dur - phase2End), 0, 1);
    lean = 0.05 * scale * (1 - p * 0.4);
    shiftX = 7 * scale * (1 - p * 0.25);
  }

  // PNG 貼圖模式：杖尖固定在貼圖實際法杖頂端（tipOverride，local 座標）；
  // 弧光角度範圍改為由該杖尖方向反推，掃到頭時正好落在杖尖。
  if (opts && opts.tipOverride) {
    const tip = { x: opts.tipOverride.x, y: opts.tipOverride.y };
    const dx = tip.x - shoulder.x;
    const dy = tip.y - shoulder.y;
    const L = Math.hypot(dx, dy) || 1;
    const finalAng = Math.atan2(dy, dx);
    const sweep = 1.55 + 0.25 * (scale - 1);
    const downAng = finalAng;
    const upAng = finalAng - sweep;
    let ang;
    if (phase === 1) ang = lerpAng(upAng + 0.6, upAng, easeOut(p));
    else if (phase === 2) ang = lerpAng(upAng, downAng, easeOut(p));
    else ang = downAng;
    const hand = {
      x: shoulder.x + Math.cos(finalAng) * L * 0.55,
      y: shoulder.y + Math.sin(finalAng) * L * 0.55,
    };
    return { phase, p, scale, shoulder, hand, tip, L, ang, upAng, downAng, lean, shiftX, bodyH: h, windup };
  }

  const L = w * 1.0;
  // 連擊等級越高，舉杖與下劈角度範圍越大（幅度放大）
  const upAng = -1.50 - 0.18 * (scale - 1);
  const downAng = 0.10 + 0.18 * (scale - 1);
  let ang;
  if (phase === 1) ang = lerpAng(-0.85, upAng, easeOut(p));
  else if (phase === 2) ang = lerpAng(upAng, downAng, easeOut(p));
  else ang = downAng;

  const tip = { x: shoulder.x + Math.cos(ang) * L, y: shoulder.y + Math.sin(ang) * L };
  const hand = { x: shoulder.x + Math.cos(ang) * L * 0.55, y: shoulder.y + Math.sin(ang) * L * 0.55 };
  return { phase, p, scale, shoulder, hand, tip, L, ang, upAng, downAng, lean, shiftX, bodyH: h, windup };
}

export function drawDadShape(ctx, o) {
  const h = o.h;
  const w = o.w || 124;
  const pose = o.pose || null;
  const poseActive = !!(pose && pose.timer > 0);
  const swing = o.swing || null;
  const sv = swing ? getSwingVisual(h, w, swing) : null;
  const flashColor = o.flashColor || null;
  const flashAlpha = o.flashAlpha || 0;

  const assetKey = poseActive
    ? (pose.kind === 'ultimate' ? 'dad_ult' : 'dad_cast')
    : (swing ? 'dad_cast' : 'dad_idle');
  if (drawImageFallback(ctx, assetKey, h, flashColor, flashAlpha)) return;

  // 光暈
  drawGlow(ctx, o.auraColor || '#ffd27a', 0, -h * 0.5, w * 1.35, 0.32);

  // 法袍（梯形）
  const robeTop = -h * 0.62;
  const robeBot = -h * 0.03;
  ctx.beginPath();
  ctx.moveTo(-w * 0.24, robeTop);
  ctx.lineTo(w * 0.24, robeTop);
  ctx.lineTo(w * 0.44, robeBot);
  ctx.quadraticCurveTo(0, robeBot + h * 0.055, -w * 0.44, robeBot);
  ctx.closePath();
  const rg = ctx.createLinearGradient(0, robeTop, 0, robeBot);
  rg.addColorStop(0, '#5b8cff');
  rg.addColorStop(1, '#26398f');
  ctx.fillStyle = rg;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#8fd0ff';
  ctx.stroke();

  // 腰帶與星徽
  ctx.fillStyle = '#1a2560';
  ctx.fillRect(-w * 0.31, -h * 0.29, w * 0.62, h * 0.05);
  ctx.fillStyle = '#ffd96a';
  ctx.beginPath();
  ctx.arc(0, -h * 0.41, h * 0.055, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff6c9';
  ctx.beginPath();
  ctx.arc(-h * 0.012, -h * 0.418, h * 0.018, 0, Math.PI * 2);
  ctx.fill();

  // 頭
  const headY = -h * 0.72;
  const headR = h * 0.13;
  ctx.beginPath();
  ctx.arc(0, headY, headR, 0, Math.PI * 2);
  ctx.fillStyle = '#ffe3c2';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#ffcf6a';
  ctx.stroke();

  // 眼睛
  ctx.fillStyle = '#2a2140';
  ctx.beginPath();
  ctx.arc(-headR * 0.36, headY - h * 0.008, headR * 0.15, 0, Math.PI * 2);
  ctx.arc(headR * 0.36, headY - h * 0.008, headR * 0.15, 0, Math.PI * 2);
  ctx.fill();

  // 白鬍子
  ctx.beginPath();
  ctx.moveTo(-headR * 0.62, headY + h * 0.06);
  ctx.quadraticCurveTo(0, headY + h * 0.2, headR * 0.62, headY + h * 0.06);
  ctx.quadraticCurveTo(0, headY + h * 0.13, -headR * 0.62, headY + h * 0.06);
  ctx.fillStyle = '#f2f4ff';
  ctx.fill();

  // 尖帽
  ctx.beginPath();
  ctx.moveTo(-headR * 1.6, -h * 0.8);
  ctx.lineTo(headR * 1.6, -h * 0.8);
  ctx.lineTo(headR * 0.22, -h * 0.995);
  ctx.closePath();
  ctx.fillStyle = '#3d5fd6';
  ctx.fill();
  ctx.strokeStyle = '#ffd96a';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#ffd96a';
  ctx.fillRect(-headR * 1.56, -h * 0.832, headR * 3.12, h * 0.03);

  // 手臂 / 施法姿勢
  ctx.lineCap = 'round';
  if (poseActive) {
    const ext = clamp(pose.timer / 0.12, 0, 1);
    const ax = w * 0.2;
    const ay = -h * 0.55;
    const tx = ax + w * 0.34 * ext;
    const ty = pose.kind === 'ultimate' ? -h * 0.95 : pose.kind === 'defense' ? -h * 0.62 : -h * 0.52;
    ctx.strokeStyle = '#4f79e8';
    ctx.lineWidth = h * 0.078;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    if (pose.kind !== 'defense') {
      drawGlow(ctx, pose.color || '#ffd96a', tx, ty, h * (pose.kind === 'ultimate' ? 0.62 : 0.3), 0.95);
      ctx.beginPath();
      ctx.arc(tx, ty, h * 0.05, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = pose.color || '#ffd96a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(tx, ty, h * 0.09, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (sv) {
    // 揮杖儀式：手臂由肩部伸向握持點，魔杖由握持點延伸至杖尖（tip 由 getSwingVisual 決定）
    const S = sv.shoulder;
    const Hd = sv.hand;
    const T = sv.tip;
    ctx.strokeStyle = '#4f79e8';
    ctx.lineWidth = h * 0.078;
    ctx.beginPath();
    ctx.moveTo(S.x, S.y);
    ctx.lineTo(Hd.x, Hd.y);
    ctx.stroke();
    // 握持的手
    ctx.fillStyle = '#ffe3c2';
    ctx.strokeStyle = '#ffcf6a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(Hd.x, Hd.y, h * 0.045, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 魔杖（由握持點向杖尖延伸）
    const wdx = T.x - Hd.x;
    const wdy = T.y - Hd.y;
    const wlen = Math.hypot(wdx, wdy) || 1;
    const ux = wdx / wlen;
    const uy = wdy / wlen;
    ctx.strokeStyle = '#b98a4a';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(Hd.x - ux * h * 0.05, Hd.y - uy * h * 0.05);
    ctx.lineTo(T.x, T.y);
    ctx.stroke();
    ctx.strokeStyle = '#ffe2a0';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(Hd.x, Hd.y);
    ctx.lineTo(T.x - ux * 4, T.y - uy * 4);
    ctx.stroke();
  } else {
    ctx.strokeStyle = '#4f79e8';
    ctx.lineWidth = h * 0.068;
    ctx.beginPath();
    ctx.moveTo(-w * 0.2, -h * 0.58);
    ctx.lineTo(-w * 0.31, -h * 0.37);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * 0.2, -h * 0.58);
    ctx.lineTo(w * 0.31, -h * 0.37);
    ctx.stroke();
    // 左手法杖
    ctx.strokeStyle = '#b98a4a';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-w * 0.36, -h * 0.06);
    ctx.lineTo(-w * 0.36, -h * 0.88);
    ctx.stroke();
    drawGlow(ctx, '#ffd96a', -w * 0.36, -h * 0.9, h * 0.12, 0.8);
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath();
    ctx.arc(-w * 0.36, -h * 0.9, h * 0.03, 0, Math.PI * 2);
    ctx.fill();
  }

  // 腳
  ctx.fillStyle = '#1d2a6e';
  ctx.beginPath();
  ctx.ellipse(-w * 0.18, -4, w * 0.14, 12, 0, 0, Math.PI * 2);
  ctx.ellipse(w * 0.18, -4, w * 0.14, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  if (flashAlpha > 0 && flashColor) drawFlashBox(ctx, -w * 0.44, -h, w * 0.88, h, flashColor, flashAlpha);
}

// ───────────────────────── 小怪 ─────────────────────────

export function drawMobShape(ctx, type, o) {
  const h = o.h;
  const w = o.w || 100;
  const flashAlpha = o.flashAlpha || 0;
  const flashColor = o.flashColor || '#ffffff';
  // 貼圖優先（哥布林依 potGone 切換戴鍋／掉鍋版、南瓜依 pumpkinGone 切換抱南瓜／掉南瓜版）
  const dropped = type === 'pumpkin' ? !!o.pumpkinGone : !!o.potGone;
  const spriteKey = getEnemySpriteKey(type, dropped);
  if (spriteKey && drawEnemySprite(ctx, spriteKey, h, {
    bob: o.bob || 0,
    flashColor,
    flashAlpha,
    rimColor: type === 'pumpkin' ? '#c9a4ff' : type === 'goblin' ? '#b7e3ff' : '#9fc8ff',
    rimAlpha: 0.46,
  })) return;

  if (type === 'mummy') {
    drawGlow(ctx, '#8fdc6a', 0, -h * 0.55, w * 1.05, 0.18);
    const bw = w * 0.7;
    const bh = h * 0.7;
    // 繃帶身體
    roundRect(ctx, -bw / 2, -bh, bw, bh, 26);
    ctx.fillStyle = '#ded8bd';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#fff7dc';
    ctx.stroke();
    // 繃帶紋路
    ctx.strokeStyle = '#a79f7d';
    ctx.lineWidth = 4;
    for (let i = 1; i <= 4; i++) {
      const yy = -bh + (bh * i) / 5;
      ctx.beginPath();
      ctx.moveTo(-bw / 2 + 8, yy + 10);
      ctx.lineTo(bw / 2 - 8, yy - 6);
      ctx.stroke();
    }
    // 頭
    const hy = -bh - h * 0.09;
    ctx.beginPath();
    ctx.arc(0, hy, h * 0.125, 0, Math.PI * 2);
    ctx.fillStyle = '#efe9cf';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#fff7dc';
    ctx.stroke();
    // 綠色發光眼
    drawGlow(ctx, '#8fdc6a', -h * 0.045, hy, h * 0.07, 0.85);
    drawGlow(ctx, '#8fdc6a', h * 0.045, hy, h * 0.07, 0.85);
    ctx.fillStyle = '#1c3216';
    ctx.beginPath();
    ctx.arc(-h * 0.045, hy, h * 0.018, 0, Math.PI * 2);
    ctx.arc(h * 0.045, hy, h * 0.018, 0, Math.PI * 2);
    ctx.fill();
    // 前伸小手
    ctx.fillStyle = '#d4cdb0';
    roundRect(ctx, -bw * 0.72, -h * 0.42, w * 0.26, h * 0.055, 10);
    ctx.fill();
    // 腳
    ctx.fillStyle = '#8f8668';
    ctx.beginPath();
    ctx.ellipse(-bw * 0.24, -4, bw * 0.2, 10, 0, 0, Math.PI * 2);
    ctx.ellipse(bw * 0.24, -4, bw * 0.2, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'goblin') {
    drawGlow(ctx, '#b7f08a', 0, -h * 0.5, w * 1.0, 0.16);
    const bh = h * 0.68;
    const bw = w * 0.64;
    // 身體
    roundRect(ctx, -bw / 2, -bh, bw, bh, 28);
    ctx.fillStyle = '#6fbf4d';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#b7f08a';
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.ellipse(0, -bh * 0.36, bw * 0.3, bh * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    // 耳朵
    const hy = -bh - h * 0.06;
    ctx.fillStyle = '#5aa83c';
    ctx.beginPath();
    ctx.moveTo(-w * 0.22, hy - h * 0.02);
    ctx.lineTo(-w * 0.44, hy - h * 0.1);
    ctx.lineTo(-w * 0.22, hy + h * 0.05);
    ctx.closePath();
    ctx.moveTo(w * 0.22, hy - h * 0.02);
    ctx.lineTo(w * 0.44, hy - h * 0.1);
    ctx.lineTo(w * 0.22, hy + h * 0.05);
    ctx.closePath();
    ctx.fill();
    // 頭
    ctx.beginPath();
    ctx.arc(0, hy, h * 0.125, 0, Math.PI * 2);
    ctx.fillStyle = '#7fcf5a';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#b7f08a';
    ctx.stroke();
    // 眼
    ctx.fillStyle = '#ffe23a';
    ctx.beginPath();
    ctx.arc(-h * 0.045, hy, h * 0.026, 0, Math.PI * 2);
    ctx.arc(h * 0.045, hy, h * 0.026, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2a1f0a';
    ctx.beginPath();
    ctx.arc(-h * 0.045, hy + 2, h * 0.011, 0, Math.PI * 2);
    ctx.arc(h * 0.045, hy + 2, h * 0.011, 0, Math.PI * 2);
    ctx.fill();
    // 大鍋
    if (!o.potGone) {
      const pw = w * 0.78;
      roundRect(ctx, -pw / 2, -h * 0.93, pw, h * 0.17, 16);
      ctx.fillStyle = '#3a3a48';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#8a8aa0';
      ctx.stroke();
      ctx.fillStyle = '#55556a';
      ctx.beginPath();
      ctx.ellipse(0, -h * 0.93, pw / 2 - 4, h * 0.025, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#8a8aa0';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(-pw / 2 - 4, -h * 0.86, 12, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pw / 2 + 4, -h * 0.86, 12, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.stroke();
    } else {
      // 被敲飛鍋後露出小禿頭
      ctx.fillStyle = '#5aa83c';
      ctx.beginPath();
      ctx.arc(0, hy - h * 0.11, h * 0.035, 0, Math.PI * 2);
      ctx.fill();
    }
    // 腳
    ctx.fillStyle = '#3f7a2c';
    ctx.beginPath();
    ctx.ellipse(-bw * 0.25, -4, bw * 0.2, 10, 0, 0, Math.PI * 2);
    ctx.ellipse(bw * 0.25, -4, bw * 0.2, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'pumpkin') {
    drawGlow(ctx, '#b06cff', 0, -h * 0.45, w * 1.05, 0.2);
    const bw = w * 0.62;
    const bh = h * 0.66;
    // 小惡魔身體
    roundRect(ctx, -bw / 2, -bh, bw, bh, 24);
    ctx.fillStyle = '#4a3a6b';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#9a86d8';
    ctx.stroke();
    // 頭與小角
    const hy = -bh - h * 0.06;
    ctx.fillStyle = '#5c478a';
    ctx.beginPath();
    ctx.moveTo(-w * 0.14, hy - h * 0.08);
    ctx.lineTo(-w * 0.2, hy - h * 0.17);
    ctx.lineTo(-w * 0.04, hy - h * 0.1);
    ctx.closePath();
    ctx.moveTo(w * 0.14, hy - h * 0.08);
    ctx.lineTo(w * 0.2, hy - h * 0.17);
    ctx.lineTo(w * 0.04, hy - h * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, hy, h * 0.1, 0, Math.PI * 2);
    ctx.fillStyle = '#5c478a';
    ctx.fill();
    // 小眼睛
    drawGlow(ctx, '#d7b0ff', -h * 0.04, hy, h * 0.05, 0.8);
    drawGlow(ctx, '#d7b0ff', h * 0.04, hy, h * 0.05, 0.8);
    // 魔法南瓜（懷中）
    const prx = w * 0.46;
    const pry = h * 0.24;
    const pcy = -h * 0.44;
    const pg = ctx.createRadialGradient(-prx * 0.25, pcy - pry * 0.3, 4, 0, pcy, prx * 1.25);
    pg.addColorStop(0, '#ffc46a');
    pg.addColorStop(0.55, '#ff8a2a');
    pg.addColorStop(1, '#c4520f');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.ellipse(0, pcy, prx, pry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#ffd08a';
    ctx.stroke();
    // 南瓜稜線
    ctx.strokeStyle = 'rgba(140,60,10,0.45)';
    ctx.lineWidth = 3;
    for (const k of [-0.5, 0, 0.5]) {
      ctx.beginPath();
      ctx.ellipse(k * prx * 0.55, pcy, prx * 0.18, pry * 0.97, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 梗
    ctx.fillStyle = '#4d8a2e';
    roundRect(ctx, -8, pcy - pry - h * 0.055, 16, h * 0.06, 5);
    ctx.fill();
    // 發光紫眼與鋸齒嘴
    drawGlow(ctx, '#c58cff', -prx * 0.4, pcy - pry * 0.2, prx * 0.4, 0.7);
    drawGlow(ctx, '#c58cff', prx * 0.4, pcy - pry * 0.2, prx * 0.4, 0.7);
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    ctx.moveTo(-prx * 0.52, pcy - pry * 0.3);
    ctx.lineTo(-prx * 0.28, pcy - pry * 0.14);
    ctx.lineTo(-prx * 0.56, pcy - pry * 0.06);
    ctx.closePath();
    ctx.moveTo(prx * 0.52, pcy - pry * 0.3);
    ctx.lineTo(prx * 0.28, pcy - pry * 0.14);
    ctx.lineTo(prx * 0.56, pcy - pry * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-prx * 0.5, pcy + pry * 0.16);
    ctx.lineTo(-prx * 0.28, pcy + pry * 0.3);
    ctx.lineTo(-prx * 0.1, pcy + pry * 0.18);
    ctx.lineTo(0, pcy + pry * 0.34);
    ctx.lineTo(prx * 0.1, pcy + pry * 0.18);
    ctx.lineTo(prx * 0.28, pcy + pry * 0.3);
    ctx.lineTo(prx * 0.5, pcy + pry * 0.16);
    ctx.lineTo(prx * 0.34, pcy + pry * 0.46);
    ctx.lineTo(0, pcy + pry * 0.38);
    ctx.lineTo(-prx * 0.34, pcy + pry * 0.46);
    ctx.closePath();
    ctx.fill();
    // 腳
    ctx.fillStyle = '#2f2547';
    ctx.beginPath();
    ctx.ellipse(-bw * 0.25, -4, bw * 0.2, 10, 0, 0, Math.PI * 2);
    ctx.ellipse(bw * 0.25, -4, bw * 0.2, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (flashAlpha > 0) drawFlashBox(ctx, -w * 0.46, -h, w * 0.92, h, flashColor, flashAlpha);
}

// ───────────────────────── 重裝魔法騎士 ─────────────────────────

export function drawKnightShape(ctx, o) {
  const h = o.h;
  const w = o.w || 136;
  const flashAlpha = o.flashAlpha || 0;
  const flashColor = o.flashColor || '#ffffff';

  // 貼圖優先：套用受擊硬直傾斜與蓄力紫光（對齊法杖紫晶位置）；無貼圖才回退幾何占位
  ctx.save();
  if (o.stunned) ctx.rotate(0.06);
  if (drawEnemySprite(ctx, 'knight', h, {
    bob: o.bob || 0,
    flashColor,
    flashAlpha,
    rimColor: o.windup ? '#c59cff' : '#9fc8ff',
    rimAlpha: o.windup ? 0.72 : 0.46,
  })) {
    if (o.windup) {
      const time = o.time || 0;
      const pulse = 0.75 + 0.25 * Math.sin(time * 16);
      const knightOrbScale = 2; // 蓄力紫光球純視覺放大 2 倍
      const ox = -h * 0.46;
      const oy = -h * 0.53;
      drawGlow(ctx, '#d99cff', ox, oy, w * 0.36 * pulse * knightOrbScale, 0.95);
      drawGlow(ctx, '#f3d9ff', ox, oy, w * 0.16 * pulse * knightOrbScale, 0.9);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ox, oy, Math.max(2, w * 0.045 * pulse * knightOrbScale), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }
  ctx.restore();

  ctx.save();
  if (o.stunned) ctx.rotate(0.06);
  drawGlow(ctx, o.windup ? '#b06cff' : '#7f8fb8', 0, -h * 0.55, w * (o.windup ? 2.4 : 1.2), o.windup ? 0.4 : 0.18);

  // 披風
  const wave = Math.sin((o.time || 0) * 3) * 10;
  ctx.beginPath();
  ctx.moveTo(-w * 0.26, -h * 0.7);
  ctx.quadraticCurveTo(-w * 0.62 + wave, -h * 0.45, -w * 0.52, -h * 0.12);
  ctx.lineTo(-w * 0.2, -h * 0.3);
  ctx.closePath();
  ctx.fillStyle = '#5b2d8f';
  ctx.fill();
  ctx.strokeStyle = '#b06cff';
  ctx.lineWidth = 3;
  ctx.stroke();

  // 腿
  ctx.fillStyle = '#3d4868';
  roundRect(ctx, -w * 0.27, -h * 0.26, w * 0.2, h * 0.26, 8);
  ctx.fill();
  roundRect(ctx, w * 0.07, -h * 0.26, w * 0.2, h * 0.26, 8);
  ctx.fill();
  ctx.fillStyle = '#222a44';
  roundRect(ctx, -w * 0.3, -h * 0.05, w * 0.26, h * 0.05, 6);
  ctx.fill();
  roundRect(ctx, w * 0.04, -h * 0.05, w * 0.26, h * 0.05, 6);
  ctx.fill();

  // 軀幹鎧甲
  const tg = ctx.createLinearGradient(0, -h * 0.68, 0, -h * 0.22);
  tg.addColorStop(0, '#a9bce8');
  tg.addColorStop(1, '#4a5a88');
  roundRect(ctx, -w * 0.3, -h * 0.68, w * 0.6, h * 0.46, 18);
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#c9d6ff';
  ctx.stroke();
  // 胸口紫水晶徽記
  drawGlow(ctx, '#b06cff', 0, -h * 0.47, w * 0.35, 0.6);
  ctx.fillStyle = '#d99cff';
  ctx.beginPath();
  ctx.moveTo(0, -h * 0.53);
  ctx.lineTo(w * 0.08, -h * 0.47);
  ctx.lineTo(0, -h * 0.41);
  ctx.lineTo(-w * 0.08, -h * 0.47);
  ctx.closePath();
  ctx.fill();

  // 肩甲
  ctx.fillStyle = '#8494c4';
  ctx.strokeStyle = '#c9d6ff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(-w * 0.38, -h * 0.64, w * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w * 0.38, -h * 0.64, w * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 頭盔
  roundRect(ctx, -w * 0.19, -h * 0.92, w * 0.38, h * 0.22, 18);
  ctx.fillStyle = '#9fb0de';
  ctx.fill();
  ctx.strokeStyle = '#dbe6ff';
  ctx.lineWidth = 4;
  ctx.stroke();
  // 頭盔羽飾
  ctx.beginPath();
  ctx.moveTo(0, -h * 0.92);
  ctx.quadraticCurveTo(w * 0.14, -h * 0.99, w * 0.3, -h * 0.9);
  ctx.quadraticCurveTo(w * 0.12, -h * 0.92, 0, -h * 0.89);
  ctx.fillStyle = '#b06cff';
  ctx.fill();
  // 面罩縫與紫光眼
  ctx.fillStyle = '#12162a';
  roundRect(ctx, -w * 0.14, -h * 0.83, w * 0.28, h * 0.045, 5);
  ctx.fill();
  drawGlow(ctx, '#c58cff', -w * 0.06, -h * 0.808, w * 0.14, 0.9);
  drawGlow(ctx, '#c58cff', w * 0.06, -h * 0.808, w * 0.14, 0.9);
  ctx.fillStyle = '#e6c4ff';
  ctx.fillRect(-w * 0.1, -h * 0.816, w * 0.07, h * 0.014);
  ctx.fillRect(w * 0.03, -h * 0.816, w * 0.07, h * 0.014);

  // 左手巨劍
  ctx.strokeStyle = '#dbe6ff';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-w * 0.5, -h * 0.46);
  ctx.lineTo(-w * 0.56, -h * 0.98);
  ctx.stroke();
  ctx.strokeStyle = '#8a98c8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-w * 0.5, -h * 0.46);
  ctx.lineTo(-w * 0.56, -h * 0.98);
  ctx.stroke();
  ctx.strokeStyle = '#b06cff';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(-w * 0.56, -h * 0.55);
  ctx.lineTo(-w * 0.42, -h * 0.52);
  ctx.stroke();

  // 蓄力紫光球（劍尖上方；純視覺放大 2 倍）
  if (o.windup) {
    const pulse = 0.75 + 0.25 * Math.sin((o.time || 0) * 16);
    const knightOrbScale = 2;
    drawGlow(ctx, '#d99cff', -w * 0.58, -h * 1.0, w * 0.42 * pulse * knightOrbScale, 0.95);
    drawGlow(ctx, '#f3d9ff', -w * 0.58, -h * 1.0, w * 0.2 * pulse * knightOrbScale, 0.9);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-w * 0.58, -h * 1.0, w * 0.05 * pulse * knightOrbScale, 0, Math.PI * 2);
    ctx.fill();
  }

  if (flashAlpha > 0) drawFlashBox(ctx, -w * 0.5, -h, w, h, flashColor, flashAlpha);
  ctx.restore();
}

// ───────────────────────── 關底 Boss：巨型暗黑魔像 ─────────────────────────

export function drawBossShape(ctx, o) {
  const h = o.h;
  const w = o.w || 260;
  const time = o.time || 0;
  const flashAlpha = o.flashAlpha || 0;
  const flashColor = o.flashColor || '#ffffff';

  // 貼圖優先：受擊以元素色剪影閃光、破防以金色輪廓光＋金光呈現；無貼圖才回退幾何占位
  ctx.save();
  const breakPulse = o.breakFlash ? 0.7 + 0.3 * Math.sin(time * 18) : 0;
  if (drawEnemySprite(ctx, 'boss', h, {
    bob: o.bob || 0,
    flashColor: o.breakFlash ? '#ffe27a' : flashColor,
    flashAlpha: o.breakFlash ? Math.max(flashAlpha, 0.4 * breakPulse) : flashAlpha,
    rimColor: o.breakFlash ? '#ffe27a' : '#b18cff',
    rimAlpha: o.breakFlash ? 0.85 : 0.46,
  })) {
    if (o.breakFlash) {
      drawGlow(ctx, '#ffe27a', 0, -h * 0.5, w * 0.85 * breakPulse, 0.45);
    }
    ctx.restore();
    return;
  }
  ctx.restore();

  const pulse = 0.7 + 0.3 * Math.sin(time * 4);
  drawGlow(ctx, o.breakFlash ? '#ffe27a' : '#ff4df0', 0, -h * 0.5, w * 1.45, o.breakFlash ? 0.65 : 0.3);

  // 腿
  const legG = ctx.createLinearGradient(0, -h * 0.28, 0, 0);
  legG.addColorStop(0, '#3a2e5e');
  legG.addColorStop(1, '#1c1533');
  ctx.fillStyle = legG;
  ctx.strokeStyle = '#7a5ccf';
  ctx.lineWidth = 5;
  roundRect(ctx, -w * 0.38, -h * 0.28, w * 0.3, h * 0.28, 20);
  ctx.fill();
  ctx.stroke();
  roundRect(ctx, w * 0.08, -h * 0.28, w * 0.3, h * 0.28, 20);
  ctx.fill();
  ctx.stroke();

  // 手臂（垂於兩側）
  ctx.fillStyle = '#2c2347';
  ctx.strokeStyle = '#6a50b8';
  roundRect(ctx, -w * 0.62, -h * 0.74, w * 0.2, h * 0.46, 22);
  ctx.fill();
  ctx.stroke();
  roundRect(ctx, w * 0.42, -h * 0.74, w * 0.2, h * 0.46, 22);
  ctx.fill();
  ctx.stroke();
  // 拳頭
  ctx.fillStyle = '#3d315c';
  ctx.beginPath();
  ctx.arc(-w * 0.52, -h * 0.27, w * 0.13, 0, Math.PI * 2);
  ctx.arc(w * 0.52, -h * 0.27, w * 0.13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 軀幹
  const tg = ctx.createLinearGradient(0, -h * 0.82, 0, -h * 0.2);
  tg.addColorStop(0, '#4a3b78');
  tg.addColorStop(0.6, '#30264f');
  tg.addColorStop(1, '#1e1736');
  roundRect(ctx, -w * 0.42, -h * 0.82, w * 0.84, h * 0.62, 34);
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#7a5ccf';
  ctx.stroke();

  // 肩巨岩
  ctx.fillStyle = '#352a5a';
  ctx.strokeStyle = '#8a6ee0';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(-w * 0.45, -h * 0.76, w * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w * 0.45, -h * 0.76, w * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 頭（嵌於雙肩之間）
  const hy = -h * 0.86;
  ctx.fillStyle = '#221a3c';
  ctx.strokeStyle = '#9a7cf0';
  ctx.lineWidth = 5;
  roundRect(ctx, -w * 0.15, hy - h * 0.075, w * 0.3, h * 0.15, 16);
  ctx.fill();
  ctx.stroke();
  // 洋紅雙眼
  drawGlow(ctx, '#ff4df0', -w * 0.055, hy, w * 0.16, 0.95);
  drawGlow(ctx, '#ff4df0', w * 0.055, hy, w * 0.16, 0.95);
  ctx.fillStyle = '#ffd0fb';
  ctx.beginPath();
  ctx.moveTo(-w * 0.105, hy + 8);
  ctx.lineTo(-w * 0.02, hy - 6);
  ctx.lineTo(-w * 0.03, hy + 12);
  ctx.closePath();
  ctx.moveTo(w * 0.105, hy + 8);
  ctx.lineTo(w * 0.02, hy - 6);
  ctx.lineTo(w * 0.03, hy + 12);
  ctx.closePath();
  ctx.fill();

  // 胸口魔力核心
  const coreY = -h * 0.52;
  drawGlow(ctx, '#ff4df0', 0, coreY, w * 0.42 * pulse, 0.95);
  ctx.fillStyle = '#ffd0fb';
  ctx.beginPath();
  ctx.arc(0, coreY, w * 0.075 * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,120,240,0.8)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, coreY, w * 0.13 * pulse, 0, Math.PI * 2);
  ctx.stroke();
  // 魔力裂紋
  ctx.strokeStyle = 'rgba(255,110,240,0.75)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, coreY - w * 0.1);
  ctx.lineTo(-w * 0.08, coreY - h * 0.13);
  ctx.lineTo(-w * 0.02, coreY - h * 0.2);
  ctx.moveTo(w * 0.03, coreY + w * 0.1);
  ctx.lineTo(w * 0.1, coreY + h * 0.11);
  ctx.lineTo(w * 0.06, coreY + h * 0.17);
  ctx.moveTo(-w * 0.12, coreY + h * 0.02);
  ctx.lineTo(-w * 0.22, coreY + h * 0.06);
  ctx.moveTo(w * 0.14, coreY - h * 0.02);
  ctx.lineTo(w * 0.24, coreY - h * 0.05);
  ctx.stroke();

  if (o.breakFlash) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = '#fff3b0';
    roundRect(ctx, -w * 0.46, -h * 0.92, w * 0.92, h * 0.92, 30);
    ctx.fill();
    ctx.restore();
  }
  if (flashAlpha > 0) drawFlashBox(ctx, -w * 0.44, -h * 0.94, w * 0.88, h * 0.94, flashColor, flashAlpha);
}

// ───────────────────────── 守護水晶與護盾 ─────────────────────────

export function drawCrystalShape(ctx, o) {
  const x = o.x || 0;
  const y = o.y || 0;
  const overload = !!o.overload;
  const color = overload ? '#ff7a4a' : '#7fe3ff';
  const white = overload ? '#ffe0c8' : '#e8fbff';
  ctx.save();
  ctx.translate(x, y);
  if (drawImageFallback(ctx, 'crystal', 150, o.flash ? '#ffffff' : null, o.flash ? 0.6 : 0)) {
    ctx.restore();
    return;
  }
  drawGlow(ctx, color, 0, 0, 130, overload ? 0.45 : 0.7);
  const g = ctx.createLinearGradient(0, -72, 0, 72);
  g.addColorStop(0, white);
  g.addColorStop(0.45, color);
  g.addColorStop(1, '#2a5bd8');
  ctx.beginPath();
  ctx.moveTo(0, -74);
  ctx.lineTo(48, 0);
  ctx.lineTo(0, 74);
  ctx.lineTo(-48, 0);
  ctx.closePath();
  ctx.fillStyle = overload ? g : g;
  ctx.globalAlpha = overload ? 0.8 : 1;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 4;
  ctx.strokeStyle = white;
  ctx.stroke();
  // 切面
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -74);
  ctx.lineTo(0, 74);
  ctx.moveTo(-48, 0);
  ctx.lineTo(48, 0);
  ctx.moveTo(0, -74);
  ctx.lineTo(-24, 0);
  ctx.lineTo(0, 74);
  ctx.stroke();
  if (o.flash) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -74);
    ctx.lineTo(48, 0);
    ctx.lineTo(0, 74);
    ctx.lineTo(-48, 0);
    ctx.closePath();
    ctx.fill();
  }
  if (overload) {
    ctx.strokeStyle = '#ffe0c8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-14, -34);
    ctx.lineTo(4, -8);
    ctx.lineTo(-8, 6);
    ctx.lineTo(10, 34);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawShieldBubble(ctx, h, time, latched, color = '#7fe3ff') {
  const cy = -h * 0.5;
  // 固定半徑：與 shields.js 的格擋邊界完全一致（脈動只做在亮度與描邊寬度，不改半徑）
  const r = h * GAME_CONFIG.defense.shieldRadiusRatio;
  const pulse = 0.5 + 0.5 * Math.sin(time * 6);
  const strength = (latched ? 0.9 : 0.6) * (0.88 + 0.12 * pulse);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(0, cy, r * 0.55, 0, cy, r);
  g.addColorStop(0, hexToRgba(color, 0));
  g.addColorStop(0.78, hexToRgba(color, 0.14 * strength));
  g.addColorStop(1, hexToRgba(color, 0.55 * strength));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = latched ? 'rgba(200,250,255,0.95)' : hexToRgba(color, 0.75);
  ctx.lineWidth = latched ? 5 : 3 + pulse * 1.2;
  ctx.beginPath();
  ctx.arc(0, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  // 緩慢旋轉的冰晶切面
  ctx.strokeStyle = hexToRgba('#d6f6ff', 0.35);
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const a = time * 0.9 + (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.lineTo(-Math.cos(a) * r, cy - Math.sin(a) * r);
    ctx.stroke();
  }
  if (latched) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 10]);
    ctx.beginPath();
    ctx.arc(0, cy, r + 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

// ───────────────────────── 血條 ─────────────────────────

export function drawEnemyHpBar(ctx, x, y, w, h, ratio, ghostRatio) {
  ctx.save();
  ctx.fillStyle = 'rgba(8,8,24,0.78)';
  roundRect(ctx, x - w / 2 - 3, y - 3, w + 6, h + 6, 6);
  ctx.fill();
  // 白色殘影
  if (ghostRatio > ratio) {
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    roundRect(ctx, x - w / 2, y, w * clamp(ghostRatio, 0, 1), h, 4);
    ctx.fill();
  }
  ctx.fillStyle = '#ff4d5c';
  roundRect(ctx, x - w / 2, y, Math.max(0, w * clamp(ratio, 0, 1)), h, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  roundRect(ctx, x - w / 2 - 3, y - 3, w + 6, h + 6, 6);
  ctx.stroke();
  ctx.restore();
}