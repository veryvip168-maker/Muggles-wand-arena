// 世界特效：光束、衝擊波、蓄力預警、Boss 死亡光、大招 Cut-in、護盾格擋光環、三系施法 FX、揮杖儀式特效
import { GAME_CONFIG } from '../../core/config.js';
import { clamp, hexToRgba, roundRect, rand } from '../../core/utils.js';
import { getAsset } from '../../core/assets.js';
import { drawGlow, drawDadShape, drawLabel } from './placeholders.js';

export function drawBeams(ctx, game) {
  if (!game.beams.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  const tNow = game.visualTime || 0;
  for (const b of game.beams) {
    const k = clamp(b.life / b.maxLife, 0, 1);
    // 主體強光（寬線）
    ctx.globalAlpha = k;
    ctx.strokeStyle = b.color;
    ctx.lineWidth = b.width * (0.62 + 0.38 * k);
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();

    // 水柱：沿路徑疊加動態正弦波浪水紋（青白雙股）
    if (b.wave) {
      const dx = b.x2 - b.x1;
      const dy = b.y2 - b.y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const ampBase = b.waveAmp ?? 0.5;
      const strands = [
        { color: '#9fe8ff', wMul: 0.17, ampMul: ampBase, phase: 0 },
        { color: '#ffffff', wMul: 0.10, ampMul: ampBase * 0.72, phase: 2.1 },
      ];
      const steps = 28;
      for (const s of strands) {
        ctx.globalAlpha = k * (s.color === '#ffffff' ? 0.9 : 0.82);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = Math.max(2, b.width * s.wMul * (0.72 + 0.28 * k));
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const q = i / steps;
          const along = q * len;
          const envelope = Math.sin(Math.PI * q);
          const off = Math.sin(along * 0.05 - tNow * 20 + s.phase + b.x1 * 0.013) * b.width * s.ampMul * envelope;
          const px = b.x1 + dx * q + nx * off;
          const py = b.y1 + dy * q + ny * off;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }

    // 亮白高壓內芯（外層光暈可設 core:false 避免重複白線）
    if (b.core !== false) {
      ctx.globalAlpha = k;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2, b.width * 0.32 * k);
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawShockwaves(ctx, game) {
  if (!game.shockwaves.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const s of game.shockwaves) {
    const t = 1 - clamp(s.life / s.maxLife, 0, 1);
    const r = s.maxR * (1 - (1 - t) * (1 - t));
    const a = 1 - t;
    ctx.globalAlpha = a * 0.8;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 4 + 16 * (1 - t);
    ctx.beginPath();
    ctx.arc(s.x, s.y, Math.max(1, r), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawTelegraphs(ctx, game) {
  for (const e of game.enemies) {
    if (!e.alive || e.state !== 'windup' || !e.windupTarget) continue;
    const def = e.def;
    const t = e.windupTarget;
    const tNow = game.visualTime;
    const prog = clamp(1 - e.windupTimer / Math.max(0.001, e.windupMax), 0, 1);
    const x1 = e.x;
    const y1 = e.footY - e.height * 0.62;
    const x2 = t.x;
    const y2 = t.footY - t.height * 0.55;
    const pulse = 0.3 + 0.35 * Math.abs(Math.sin(tNow * 12));
    const big = def.kind === 'boss';
    // Boss 預警改用紅／金色系（與騎士紫色區分）：金色預警線＋紅色外圈＋金色內圈
    const lineColor = big ? '#ffd23c' : def.projectileColor;
    const ringColor = big ? '#ff4d4d' : def.projectileColor;
    ctx.save();
    ctx.strokeStyle = hexToRgba(lineColor, big ? 0.45 + pulse : pulse);
    ctx.lineWidth = big ? 7 : 3;
    ctx.setLineDash([14, 12]);
    ctx.lineDashOffset = -tNow * 70;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 目標腳下預警圈
    const rx = t.height * 0.34;
    if (big) {
      const beat = Math.sin(tNow * 10) * 6;
      // 紅色外圈
      ctx.strokeStyle = hexToRgba('#ff4d4d', 0.9);
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.ellipse(t.x, t.footY - 4, rx * 1.28 + beat, rx * 0.43, 0, 0, Math.PI * 2);
      ctx.stroke();
      // 金色內圈
      ctx.strokeStyle = hexToRgba('#ffd23c', 0.95);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(t.x, t.footY - 4, rx + beat * 0.5, rx * 0.32, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = hexToRgba(ringColor, 0.85);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(t.x, t.footY - 4, rx + Math.sin(tNow * 10) * 5, (rx + 6) * 0.32, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 蓄力進度弧
    ctx.strokeStyle = hexToRgba(big ? '#ffe9a8' : '#ffffff', 0.9);
    ctx.lineWidth = big ? 4 : 3;
    ctx.beginPath();
    ctx.ellipse(t.x, t.footY - 4, rx * 0.72, rx * 0.24, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
    ctx.stroke();

    // 敵人頭上「!」
    drawLabel(ctx, '!', x1, y1 - e.height * 0.34, { color: big ? '#ff4d4d' : def.projectileColor, size: big ? 62 : 40 });
    ctx.restore();
  }
}

// 護盾邊界格擋回饋：碰撞點強光 ＋ 雙層高亮度擴散光環 ＋ 十字星芒
export function drawShieldBlocks(ctx, game) {
  if (!game.shieldBlocks || !game.shieldBlocks.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const b of game.shieldBlocks) {
    const k = 1 - clamp(b.timer / b.max, 0, 1); // 0 → 1 進度
    const fade = 1 - k;
    const sc = b.scale || 1; // 多發齊射時光環大小錯開
    // 碰撞點強光
    drawGlow(ctx, '#ffffff', b.x, b.y, (70 + 90 * k) * sc, fade * 0.95);
    drawGlow(ctx, '#bff4ff', b.x, b.y, (110 + 160 * k) * sc, fade * 0.75);
    // 外圈冰藍環（快、大）＋ 內圈純白環（小、亮）
    const e1 = 1 - (1 - k) * (1 - k);
    const r1 = (14 + 210 * e1) * sc;
    const r2 = (8 + 125 * e1) * sc;
    ctx.strokeStyle = '#bff4ff';
    ctx.globalAlpha = fade * 0.95;
    ctx.lineWidth = (3 + 10 * fade) * sc;
    ctx.beginPath();
    ctx.arc(b.x, b.y, Math.max(1, r1), 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = fade;
    ctx.lineWidth = (2 + 7 * fade) * sc;
    ctx.beginPath();
    ctx.arc(b.x, b.y, Math.max(1, r2), 0, Math.PI * 2);
    ctx.stroke();
    // 十字星芒
    const s = (46 + 100 * e1) * sc;
    ctx.strokeStyle = '#e8fbff';
    ctx.globalAlpha = fade * 0.85;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(b.x - s * 1.7, b.y);
    ctx.lineTo(b.x + s * 1.7, b.y);
    ctx.moveTo(b.x, b.y - s);
    ctx.lineTo(b.x, b.y + s);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawBossDeathGlow(ctx, game) {
  if (!game.bossDeathPos) return;
  const pos = game.bossDeathPos;
  const t = game.visualTime;
  const pulse = 0.6 + 0.4 * Math.sin(t * 22);
  drawGlow(ctx, '#ff7af0', pos.x, pos.y, 380 * pulse, 0.5);
  drawGlow(ctx, '#ffd23c', pos.x + 40, pos.y - 40, 220 * pulse, 0.45);
  drawGlow(ctx, '#7fe3ff', pos.x - 50, pos.y + 30, 200, 0.35);
}

// 大招「元素審判」第二幕～餘韻：全場地面暗紫星光魔法領域光暈（畫在角色後方）
// active：隨大招排程展開；afterglow：最後一擊演出 0.90s 後，於 0.65s 內緩慢淡出
export function drawUltimateField(ctx, game) {
  const f = game.ultField;
  if (!f) return;
  let alpha = 1;
  if (f.phase === 'active') alpha = Math.min(1, (f.elapsed || 0) / 0.12);
  else alpha = f.timer > f.fade ? 1 : clamp(f.timer / Math.max(0.001, f.fade), 0, 1);
  if (alpha <= 0.01) return;
  const t = game.visualTime || 0;
  const W = GAME_CONFIG.width;
  const H = GAME_CONFIG.height;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // 地面暗紫魔法光暈
  const grad = ctx.createLinearGradient(0, 610, 0, H);
  grad.addColorStop(0, 'rgba(122,72,224,0)');
  grad.addColorStop(0.35, `rgba(118,64,214,${0.14 * alpha})`);
  grad.addColorStop(1, `rgba(48,24,112,${0.24 * alpha})`);
  ctx.fillStyle = grad;
  ctx.fillRect(300, 600, W - 300, H - 600);
  drawGlow(ctx, '#8a5cff', 1120, 850, 760, 0.16 * alpha);
  drawGlow(ctx, '#c9a4ff', 1120, 840, 420, 0.10 * alpha);

  // 大型地面星陣（透視壓扁）
  ctx.save();
  ctx.translate(1120, 832);
  ctx.scale(1, 0.34);
  ctx.rotate(t * 0.16);
  ctx.strokeStyle = `rgba(196,160,255,${0.26 * alpha})`;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 610, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = `rgba(140,100,255,${0.2 * alpha})`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 470, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const x = Math.cos(a) * 610;
    const y = Math.sin(a) * 610;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  // 地面星點
  for (let i = 0; i < 28; i++) {
    const a = i * 2.399;
    const rr = 160 + ((i * 137) % 430);
    const px = Math.cos(a) * rr;
    const py = Math.sin(a) * rr;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * (1.4 + (i % 3) * 0.5) + i * 1.7));
    ctx.fillStyle = `rgba(236,224,255,${0.5 * tw * alpha})`;
    ctx.beginPath();
    ctx.arc(px, py, 3 + (i % 3) * 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 星塵餘燼（緩慢向上飄升，餘韻期間隨 alpha 淡出）
  for (let i = 0; i < 26; i++) {
    const ph = ((f.elapsed || 0) * 0.22 + i * 0.173) % 1;
    const ex = 360 + ((i * 197) % 1480) + Math.sin(t * 0.9 + i) * 26;
    const ey = 1010 - ph * 420;
    const a2 = Math.sin(Math.PI * ph) * alpha * (0.35 + (i % 4) * 0.12);
    ctx.fillStyle = i % 3 === 0 ? `rgba(255,236,180,${a2})` : `rgba(206,176,255,${a2})`;
    ctx.beginPath();
    ctx.arc(ex, ey, 2.2 + (i % 3), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawCutIn(ctx, game) {
  const c = game.cutIn;
  if (!c) return;
  const W = GAME_CONFIG.width;
  const H = GAME_CONFIG.height;
  const elapsed = Math.max(0, c.max - c.timer); // 0.00 ~ 0.80s
  const p = clamp(elapsed / Math.max(0.001, c.max), 0, 1);
  let alpha = 1;
  if (p < 0.12) alpha = p / 0.12;
  else if (p > 0.85) alpha = Math.max(0, (1 - p) / 0.15);
  if (alpha <= 0) return;
  const char = c.char;
  const color = char.ultimate.color;
  const cutinImg = getAsset(`${char.id}_cutin`) || getAsset('dad_cutin');
  // 第一幕動態：0.55~0.80s 衝刺段（立繪 scale 1.0→1.07＋蓄能微震）；放射光線隨進度加速旋轉並增亮
  const sprint = clamp((elapsed - 0.55) / 0.25, 0, 1);
  const sprintEase = 1 - (1 - sprint) * (1 - sprint);
  const portraitScale = 1 + 0.07 * sprintEase;
  const shakeAmp = 3.2 * sprintEase;
  const vt = game.visualTime || 0;
  const shx = Math.sin(vt * 95) * shakeAmp;
  const shy = Math.cos(vt * 83) * shakeAmp * 0.7;
  const rayRot = p * p * 1.15; // 加速旋轉
  const rayAlpha = 0.22 + 0.58 * p; // 增亮
  const rayWidth = 4 + 3 * p;

  ctx.save();
  ctx.globalAlpha = alpha;

  // 背景暗幕隨時間漸進加深：alpha 0.25 → 0.62
  const darkProg = clamp(p / 0.9, 0, 1);
  const darkA = 0.25 + 0.37 * darkProg;
  const bandA = 0.55 + 0.23 * p;
  ctx.fillStyle = `rgba(6,4,18,${bandA})`;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, 140);
  ctx.lineTo(0, 206);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(W, H);
  ctx.lineTo(W, H - 140);
  ctx.lineTo(0, H - 206);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = `rgba(6,4,18,${darkA})`;
  ctx.fillRect(0, 0, W, H);

  // 0.55~0.80s 蓄能衝刺微震（套用於面板／立繪／光線／文字）
  ctx.save();
  ctx.translate(shx, shy);

  if (cutinImg) {
    // ── 左側必殺技特寫面板（dad_cutin.png）＋右側技能名 ──
    const px = 80;
    const py = 74;
    const pw = 700;
    const ph = 930;
    const pcx = px + pw / 2;
    const pcy = py + ph * 0.52;

    // 放射光暈（隨進度加速旋轉並增亮）
    drawGlow(ctx, color, pcx, pcy, 620 + 90 * p, 0.4 + 0.25 * p);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = hexToRgba(color, rayAlpha);
    ctx.lineWidth = rayWidth;
    for (let i = 0; i < 12; i++) {
      const a = -Math.PI * 0.9 + (i / 11) * Math.PI * 1.8 + Math.sin(p * 6) * 0.05 + rayRot;
      const r1 = 300;
      const r2 = 1250 + 160 * p;
      ctx.beginPath();
      ctx.moveTo(pcx + Math.cos(a) * r1, pcy + Math.sin(a) * r1);
      ctx.lineTo(pcx + Math.cos(a) * r2, pcy + Math.sin(a) * r2);
      ctx.stroke();
    }
    ctx.restore();

    // 面板本體
    ctx.save();
    roundRect(ctx, px, py, pw, ph, 28);
    ctx.fillStyle = 'rgba(5,4,14,0.8)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(color, 0.95);
    ctx.lineWidth = 5;
    ctx.stroke();
    roundRect(ctx, px + 10, py + 10, pw - 20, ph - 20, 20);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 特寫圖（等比例 fit 面板內、底部對齊；由左滑入；0.55~0.80s 衝刺放大 1.0→1.07）
    const pad = 14;
    const availW = pw - pad * 2;
    const availH = ph - pad * 2;
    const sc = Math.min(availW / cutinImg.naturalWidth, availH / cutinImg.naturalHeight);
    const iw = cutinImg.naturalWidth * sc;
    const ih = cutinImg.naturalHeight * sc;
    const slide = (1 - Math.min(1, p / 0.18)) * -60;
    const ix = px + (pw - iw) / 2 + slide;
    const iy = py + ph - pad - ih;
    ctx.save();
    roundRect(ctx, px, py, pw, ph, 28);
    ctx.clip();
    ctx.translate(ix + iw / 2, iy + ih / 2);
    ctx.scale(portraitScale, portraitScale);
    ctx.drawImage(cutinImg, -iw / 2, -ih / 2, iw, ih);
    ctx.restore();
    ctx.restore();

    // 右側技能文字
    const tx = 1350;
    drawLabel(ctx, `${char.name} · 必殺奧義`, tx, 420, { color, size: 42 });
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 116px "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", "Segoe UI", sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 14;
    ctx.strokeStyle = 'rgba(8,6,20,0.92)';
    ctx.strokeText(char.ultimate.name, tx, 565);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(char.ultimate.name, tx, 565);
    ctx.restore();
    drawLabel(ctx, char.ultimate.desc, tx, 670, { color: '#dfe6ff', size: 32, weight: 'normal' });
  } else {
    // ── Fallback（無 dad_cutin.png）：沿用原本右側幾何立繪＋左側文字 ──
    drawGlow(ctx, color, 1430, 690, 820 + 90 * p, 0.45 + 0.25 * p);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = hexToRgba(color, rayAlpha);
    ctx.lineWidth = rayWidth;
    for (let i = 0; i < 12; i++) {
      const a = -Math.PI * 0.9 + (i / 11) * Math.PI * 1.8 + Math.sin(p * 6) * 0.05 + rayRot;
      const r1 = 260;
      const r2 = 1100 + 150 * p;
      ctx.beginPath();
      ctx.moveTo(1430 + Math.cos(a) * r1, 690 + Math.sin(a) * r1);
      ctx.lineTo(1430 + Math.cos(a) * r2, 690 + Math.sin(a) * r2);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(1430 - p * 80, 1010);
    const fallbackScale = 2.55 * portraitScale;
    ctx.scale(fallbackScale, fallbackScale);
    drawDadShape(ctx, {
      h: 270,
      w: 124,
      time: game.visualTime,
      pose: { color, timer: 1, max: 1, kind: 'ultimate', level: 3 },
      auraColor: color,
    });
    ctx.restore();

    drawLabel(ctx, `${char.name} · 必殺奧義`, 470, 470, { color, size: 40 });
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 116px "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", "Segoe UI", sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 14;
    ctx.strokeStyle = 'rgba(8,6,20,0.92)';
    ctx.strokeText(char.ultimate.name, 470, 575);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(char.ultimate.name, 470, 575);
    ctx.restore();
    drawLabel(ctx, char.ultimate.desc, 470, 675, { color: '#dfe6ff', size: 30, weight: 'normal' });
  }

  ctx.restore(); // 結束 0.55~0.80s 蓄能微震變換

  // 底部能量線（不隨微震偏移，隨進度填滿至 0.80s）
  ctx.fillStyle = hexToRgba(color, 0.85);
  ctx.fillRect(0, H - 14, W * clamp(p * 1.15, 0, 1), 8);

  ctx.restore();
}

// 火球／水龍波飛行位置公式（引擎與繪製共用）：支援半途轉火時由當前位置重新對齊剩餘時間（segStartT）
function shotPos(fx, baseArc) {
  const dur = fx.duration || 0.5;
  const segStart = fx.segStartT || 0;
  const span = Math.max(1e-6, dur - segStart);
  const p = clamp((fx.t - segStart) / span, 0, 1);
  const x = fx.x0 + (fx.tx - fx.x0) * p;
  const y = fx.y0 + (fx.ty - fx.y0) * p - Math.sin(p * Math.PI) * ((fx.arc ?? baseArc) || 0);
  return { x, y, p };
}

export function spellFireballPos(fx) {
  return shotPos(fx, 0);
}

export function spellWaterPos(fx) {
  return shotPos(fx, 0);
}

// ── 屬性相剋弱點殘留狀態（0.7s）：火苗＋微煙／高頻電弧／白色水蒸氣 ──
// 呼叫前 ctx 已 translate 到怪物腳底中心（local 座標 y 向上為負）；seed 用於錯開各怪相位
export function drawWeakResidual(ctx, element, h, w, time, alphaIn, seed = 0) {
  const alpha = clamp(alphaIn, 0, 1);
  if (alpha <= 0.01) return;
  const baseAlpha = ctx.globalAlpha;
  const ww = w || h * 0.36;
  ctx.save();
  if (element === 'fire') {
    // 跳動小火苗
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
      const ph = (time * 2.3 + i * 0.27 + seed * 0.13) % 1;
      const bx = (i - 2) * ww * 0.22 + Math.sin(time * 13 + i * 1.7 + seed) * ww * 0.06;
      const by = -h * (0.22 + 0.11 * (i % 3)) - ph * h * 0.42;
      const flick = 0.78 + 0.22 * Math.sin(time * 24 + i * 2.3);
      const r = h * 0.15 * flick * (1 - ph * 0.55);
      ctx.globalAlpha = baseAlpha * alpha;
      drawGlow(ctx, i % 2 === 0 ? '#ff5a3c' : '#ff9a3c', bx, by, r * 1.5, 0.78 * (1 - ph * 0.45));
      drawGlow(ctx, '#ffe08a', bx, by - r * 0.15, r * 0.62, 0.85 * (1 - ph * 0.6));
    }
    // 微煙
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 3; i++) {
      const ph = (time * 0.9 + i * 0.31 + seed * 0.07) % 1;
      const bx = (i - 1) * ww * 0.28 + Math.sin(time * 4 + i) * ww * 0.08;
      const by = -h * 0.62 - ph * h * 0.32;
      ctx.globalAlpha = baseAlpha * alpha * (0.2 * (1 - ph));
      ctx.fillStyle = '#b9b6c8';
      ctx.beginPath();
      ctx.arc(bx, by, h * (0.07 + 0.08 * ph), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (element === 'lightning') {
    // 高頻閃電麻痺電弧跳動
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = baseAlpha * alpha;
    drawGlow(ctx, '#7fdcff', 0, -h * 0.48, h * 0.52, 0.22);
    for (let a = 0; a < 4; a++) {
      const flick = Math.sin(time * 46 + a * 2.7 + seed) > -0.25 ? 1 : 0.35;
      const cx = (a % 2 === 0 ? -1 : 1) * ww * (0.12 + 0.1 * (a % 3));
      const cy = -h * (0.3 + 0.16 * (a % 3));
      const len = h * 0.28;
      const ang = -0.9 + a * 0.62 + Math.sin(time * 7 + a) * 0.2;
      const pts = [];
      const segs = 5;
      for (let i = 0; i <= segs; i++) {
        const q = i / segs;
        const jag = (i === 0 || i === segs) ? 0 : Math.sin(time * 61 + a * 4.1 + i * 2.9 + seed) * h * 0.055;
        pts.push({
          x: cx + Math.cos(ang) * len * q + Math.cos(ang + Math.PI / 2) * jag,
          y: cy + Math.sin(ang) * len * q + Math.sin(ang + Math.PI / 2) * jag,
        });
      }
      ctx.globalAlpha = baseAlpha * alpha * 0.65 * flick;
      ctx.strokeStyle = '#7fdcff';
      ctx.lineWidth = Math.max(2, h * 0.028);
      ctx.beginPath();
      pts.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
      ctx.stroke();
      ctx.globalAlpha = baseAlpha * alpha * 0.95 * flick;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.2, h * 0.012);
      ctx.beginPath();
      pts.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
      ctx.stroke();
    }
    // 零星電花
    for (let i = 0; i < 4; i++) {
      const ph = (time * 5.5 + i * 0.29 + seed * 0.17) % 1;
      const px = Math.sin(i * 2.4 + seed) * ww * 0.42;
      const py = -h * (0.2 + 0.5 * ((i * 0.37) % 1)) - ph * h * 0.12;
      ctx.globalAlpha = baseAlpha * alpha * (1 - ph);
      drawGlow(ctx, i % 2 ? '#ffffff' : '#9fe8ff', px, py, h * 0.05, 0.9);
    }
  } else if (element === 'water') {
    // 澆熄燭火後的白色水蒸氣煙霧向上飄散
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 6; i++) {
      const ph = (time * 1.15 + i * 0.19 + seed * 0.09) % 1;
      const bx = (i - 2.5) * ww * 0.16 + Math.sin(time * 3 + i * 1.9 + seed) * ww * 0.1;
      const by = -h * (0.22 + 0.08 * (i % 3)) - ph * h * 0.62;
      const r = h * (0.09 + 0.13 * ph);
      ctx.globalAlpha = baseAlpha * alpha * (0.34 * Math.sin(Math.PI * ph));
      ctx.fillStyle = i % 2 === 0 ? '#f2fbff' : '#d8f1ff';
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const ph = (time * 3.2 + i * 0.33 + seed * 0.1) % 1;
      const bx = Math.sin(i * 2.1 + seed) * ww * 0.3;
      const by = -h * 0.35 - ph * h * 0.38;
      ctx.globalAlpha = baseAlpha * alpha;
      drawGlow(ctx, '#9fe8ff', bx, by, h * 0.08 * (1 - ph * 0.5), 0.5 * (1 - ph));
    }
  }
  ctx.restore();
}

// ── 水魔法專用柔和水體筆觸（清澈天藍→柔和青白，圓潤流體、無鋸齒／無尖刺）──

// 筆直且圓潤的半透明流體水柱：垂直漸層本體＋柔光邊緣＋柔白內芯＋圓弧水浪紋＋半透明小水泡
function drawSoftWaterColumn(ctx, ax, ay, bx, by, width, alpha, tNow, flow = 1) {
  if (alpha <= 0.01) return;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const ang = Math.atan2(dy, dx);
  const w = width;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 柔光邊緣（淡天藍外暈）
  ctx.globalAlpha = 1;
  ctx.strokeStyle = `rgba(56,189,248,${0.10 * alpha})`;
  ctx.lineWidth = w * 1.5;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();

  // 流體水柱本體：沿寬度方向的垂直漸層（天藍→柔和青白→天藍）
  const grad = ctx.createLinearGradient(
    ax - nx * w * 0.5, ay - ny * w * 0.5,
    ax + nx * w * 0.5, ay + ny * w * 0.5
  );
  grad.addColorStop(0, `rgba(56,189,248,${0.34 * alpha})`);
  grad.addColorStop(0.28, `rgba(125,211,252,${0.52 * alpha})`);
  grad.addColorStop(0.5, `rgba(224,247,255,${0.72 * alpha})`);
  grad.addColorStop(0.72, `rgba(125,211,252,${0.52 * alpha})`);
  grad.addColorStop(1, `rgba(56,189,248,${0.34 * alpha})`);
  ctx.strokeStyle = grad;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();

  // 柔和內芯（淡青白，非刺眼純白電光）
  ctx.strokeStyle = `rgba(224,247,255,${0.42 * alpha})`;
  ctx.lineWidth = w * 0.42;
  ctx.beginPath();
  ctx.moveTo(ax + ux * w * 0.1, ay + uy * w * 0.1);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.strokeStyle = `rgba(255,255,255,${0.52 * alpha})`;
  ctx.lineWidth = Math.max(2, w * 0.12);
  ctx.beginPath();
  ctx.moveTo(ax + ux * w * 0.1, ay + uy * w * 0.1);
  ctx.lineTo(bx, by);
  ctx.stroke();

  // 圓弧水浪紋：光滑橢圓弧沿水柱向前流動
  const arcCount = Math.max(2, Math.min(8, Math.floor(len / 52)));
  for (let i = 0; i < arcCount; i++) {
    const spacing = len / arcCount;
    const s = (tNow * 170 * flow + i * spacing) % len;
    if (s < w * 0.35 || s > len - w * 0.25) continue;
    const q = s / len;
    const env = Math.sin(Math.PI * q);
    const px = ax + ux * s;
    const py = ay + uy * s;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.strokeStyle = `rgba(224,247,255,${(0.28 + 0.30 * env) * alpha})`;
    ctx.lineWidth = Math.max(1.6, w * 0.055);
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.17, w * 0.32 * (0.6 + 0.4 * env), 0, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();
    ctx.restore();
  }

  // 半透明小水泡：沿水柱內部向前漂浮（圓形，帶柔和高光）
  const bubbleCount = Math.max(5, Math.min(11, Math.floor(len / 42)));
  for (let i = 0; i < bubbleCount; i++) {
    const h1 = Math.abs(Math.sin(i * 12.9898 + 4.1414));
    const h2 = Math.abs(Math.sin(i * 78.233 + 1.337));
    const spacing = len + w * 0.6;
    const s = ((h1 * spacing + tNow * 78 * flow * (0.75 + 0.35 * h2)) % spacing) - w * 0.3;
    if (s < w * 0.15 || s > len - w * 0.15) continue;
    const q = clamp(s / len, 0, 1);
    const lat = (h2 - 0.5) * w * 0.62 + Math.sin(tNow * 3.2 + i * 1.7) * w * 0.05;
    const px = ax + ux * s + nx * lat;
    const py = ay + uy * s + ny * lat;
    const br = (1.8 + h1 * 2.8) * (w / 30);
    const env = Math.sin(Math.PI * q);
    ctx.fillStyle = `rgba(224,247,255,${0.26 * alpha * (0.4 + 0.6 * env)})`;
    ctx.strokeStyle = `rgba(255,255,255,${0.55 * alpha * (0.4 + 0.6 * env)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(px, py, Math.max(1.2, br), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// 圓潤半圓水浪拱頭（Rounded Surge Cap）＋周圍圓滾滾半透明小水珠（無尖刺）
function drawWaterSurgeCap(ctx, x, y, angle, width, tNow, alpha = 1) {
  if (alpha <= 0.01) return;
  const r = width * 0.62;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // 柔和光暈（非實心圓球）
  drawGlow(ctx, '#bae6fd', r * 0.35, 0, r * 1.55, 0.30 * alpha);

  // 飽滿圓潤半圓拱頭
  const grad = ctx.createLinearGradient(0, -r, 0, r);
  grad.addColorStop(0, `rgba(56,189,248,${0.50 * alpha})`);
  grad.addColorStop(0.35, `rgba(125,211,252,${0.72 * alpha})`);
  grad.addColorStop(0.55, `rgba(224,247,255,${0.86 * alpha})`);
  grad.addColorStop(0.8, `rgba(125,211,252,${0.70 * alpha})`);
  grad.addColorStop(1, `rgba(56,189,248,${0.48 * alpha})`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.quadraticCurveTo(-r * 0.45, r * 0.55, -r * 0.38, 0);
  ctx.quadraticCurveTo(-r * 0.45, -r * 0.55, 0, -r);
  ctx.closePath();
  ctx.fill();

  // 柔和輪廓光（只描圓弧前緣）
  ctx.strokeStyle = `rgba(240,250,255,${0.55 * alpha})`;
  ctx.lineWidth = Math.max(2, width * 0.06);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.92, -Math.PI * 0.42, Math.PI * 0.42);
  ctx.stroke();

  // 內部圓弧浪紋
  ctx.strokeStyle = `rgba(255,255,255,${0.42 * alpha})`;
  ctx.lineWidth = Math.max(1.5, width * 0.045);
  ctx.beginPath();
  ctx.ellipse(-r * 0.12, 0, r * 0.42, r * 0.66, 0, -Math.PI * 0.45, Math.PI * 0.45);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(-r * 0.28, 0, r * 0.24, r * 0.46, 0, -Math.PI * 0.42, Math.PI * 0.42);
  ctx.stroke();

  // 周圍圓滾滾半透明小水珠飛濺（純圓形）
  for (let i = 0; i < 6; i++) {
    const u = i / 5;
    const a = (u - 0.5) * 1.55 + Math.sin(tNow * 2.4 + i * 1.9) * 0.08;
    const out = r * (1.15 + 0.30 * Math.sin(tNow * 7 + i * 2.1) + 0.12 * Math.sin(i * 3.3));
    const dr = Math.max(2, r * (0.16 + 0.07 * Math.abs(Math.sin(i * 2.3 + tNow * 3))));
    const dx = r * 0.85 + Math.cos(a) * out;
    const dy = Math.sin(a) * out * 0.82;
    ctx.fillStyle = `rgba(224,247,255,${0.42 * alpha})`;
    ctx.strokeStyle = `rgba(255,255,255,${0.62 * alpha})`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(dx, dy, dr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = `rgba(255,255,255,${0.6 * alpha})`;
    ctx.beginPath();
    ctx.arc(dx - dr * 0.3, dy - dr * 0.3, dr * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// 三系普攻飛行演出（火球／清澈流體水柱／頭頂聚雷雲）＋命中天雷（鋸齒閃電＋分叉＋命中爆閃）
export function drawSpellFx(ctx, game) {
  const list = game.spellFx;
  if (!list || !list.length) return;
  const tNow = game.visualTime || 0;
  for (const fx of list) {
    if (fx.type === 'fireball') {
      const pos = spellFireballPos(fx);
      // 尾焰方向改用拋物弧線切線（前一時刻位置 → 當前位置），轉彎時尾焰也貼合弧線
      const prev = spellFireballPos({ ...fx, t: Math.max(0, fx.t - 0.04) });
      let dx = pos.x - prev.x;
      let dy = pos.y - prev.y;
      let len = Math.hypot(dx, dy);
      if (len < 0.001) {
        dx = fx.tx - fx.x0;
        dy = fx.ty - fx.y0;
        len = Math.hypot(dx, dy) || 1;
      }
      const ux = dx / len;
      const uy = dy / len;
      const sz = fx.size || 12;
      const level = fx.level || 1;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      // Lv.3：旋轉火環尾跡（沿切線方向排列的旋轉火環）
      if (level >= 3) {
        for (let r = 0; r < 3; r++) {
          const d = (0.55 + r * 0.8) * sz;
          ctx.save();
          ctx.translate(pos.x - ux * d, pos.y - uy * d);
          ctx.rotate(tNow * 7 + r * 1.1);
          ctx.globalAlpha = 0.78 - r * 0.16;
          ctx.strokeStyle = r % 2 === 0 ? '#ff7a2e' : '#ffd23c';
          ctx.lineWidth = Math.max(3, sz * 0.12);
          ctx.beginPath();
          ctx.ellipse(0, 0, sz * (0.9 + 0.16 * Math.sin(tNow * 9 + r)), sz * (0.46 + 0.1 * Math.cos(tNow * 11 + r)), 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        ctx.globalAlpha = 1;
      }
      // 加粗加長的曳光尾焰：深紅烈焰外層 → 橙紅 → 金黃高溫
      for (let i = 1; i <= 6; i++) {
        const d = i * sz * 0.85;
        const a = (1 - i / 7) * 0.75;
        const c = i <= 2 ? '#ff3b1f' : i <= 4 ? fx.color : fx.glow;
        drawGlow(ctx, c, pos.x - ux * d, pos.y - uy * d, sz * (2.3 - i * 0.26), a);
      }
      // 尾焰亮白火星點
      for (let i = 1; i <= 3; i++) {
        const d = i * sz * 0.8;
        ctx.globalAlpha = 0.75 / i;
        ctx.fillStyle = '#fff3c4';
        ctx.beginPath();
        ctx.arc(pos.x - ux * d + (i % 2 ? 7 : -7) * (sz / 20), pos.y - uy * d + (i % 2 ? -5 : 5) * (sz / 20), Math.max(2, sz * 0.13), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // 巨型火球本體：深紅烈焰外層光暈 → 橙紅外焰 → 金黃高溫 → 亮白核心
      drawGlow(ctx, '#c21a0a', pos.x, pos.y, sz * 5.6, 0.82);
      drawGlow(ctx, fx.color, pos.x, pos.y, sz * 4.4, 0.95);
      drawGlow(ctx, '#ffb22e', pos.x, pos.y, sz * 2.95, 0.95);
      drawGlow(ctx, '#fff6d8', pos.x, pos.y, sz * 1.55, 0.95);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, sz * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = Math.max(4, sz * 0.2);
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, sz * 1.02, 0, Math.PI * 2);
      ctx.stroke();
      // Lv.2／Lv.3：金色烈焰外輪廓（外層金色光暈＋亮金火環）
      if (level >= 2) {
        drawGlow(ctx, '#ffd23c', pos.x, pos.y, sz * (level >= 3 ? 6.4 : 5.9), 0.26);
        ctx.strokeStyle = '#ffd23c';
        ctx.lineWidth = Math.max(4, sz * (level >= 3 ? 0.2 : 0.16));
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, sz * (level >= 3 ? 1.3 : 1.2), 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#fff3c4';
        ctx.lineWidth = Math.max(2, sz * 0.07);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, sz * (level >= 3 ? 1.18 : 1.1), -2.2 + tNow * 3, 0.8 + tNow * 3);
        ctx.stroke();
      }
      ctx.restore();
    } else if (fx.type === 'waterWave') {
      // 清澈高壓水流：筆直圓潤的半透明流體水柱（垂直漸層＋柔光邊緣）
      // ＋內部圓弧水浪紋與半透明水泡＋前端圓潤半圓水浪拱頭與圓滾滾水珠（無鋸齒、無尖刺、無電光感）
      const pos = spellWaterPos(fx);
      const trail = fx.trail && fx.trail.length ? fx.trail : [{ x: fx.x0, y: fx.y0 }];
      const start = trail[0]; // 固定自魔杖尖端出發的筆直鎖定直線
      const big = !!fx.big;
      // 連擊三階寬度：Lv.1 28 / Lv.2 39 / Lv.3 50px
      const jetW = clamp(fx.width || (big ? 50 : 28), 20, 56);
      const k = clamp(fx.t / fx.duration, 0, 1); // 0.50s 飛行進度
      let dirX = pos.x - start.x;
      let dirY = pos.y - start.y;
      let dirLen = Math.hypot(dirX, dirY);
      if (dirLen < 1e-3) { dirX = fx.tx - fx.x0; dirY = fx.ty - fx.y0; dirLen = Math.hypot(dirX, dirY); }
      if (dirLen < 1e-3) { dirX = 1; dirY = 0; dirLen = 1; }
      const jetAng = Math.atan2(dirY, dirX);

      // 高壓噴射推進：前端沿鎖定直線高速前進；接近命中（k > 0.72）時尾部由杖尖快速向前收束，
      // 整條水柱最終匯入目標點，避免像固定長度的棍子在空中平移
      let tailK = 0;
      if (k > 0.72) {
        const u = clamp((k - 0.72) / 0.28, 0, 1);
        tailK = (u * u * (3 - 2 * u)) * 0.98;
      }
      const tailX = start.x + (pos.x - start.x) * tailK;
      const tailY = start.y + (pos.y - start.y) * tailK;
      const fade = k > 0.86 ? clamp(1 - ((k - 0.86) / 0.14) * 0.55, 0.45, 1) : 1;

      ctx.save();
      drawSoftWaterColumn(ctx, tailX, tailY, pos.x, pos.y, jetW, fade, tNow, 1 + tailK * 1.6);
      drawWaterSurgeCap(ctx, pos.x, pos.y, jetAng, jetW, tNow, fade);
      ctx.restore();
    } else if (fx.type === 'waterImpact') {
      // 撞擊瞬間：柔和圓形水花浪沫＋多層圓形水波擴散圈＋前 0.12s 貫穿全身的柔和流體水柱沖刷殘影
      const k = clamp(fx.t / fx.duration, 0, 1);
      const jetW = clamp(fx.width || 28, 20, 56);
      const ang = Math.atan2(fx.dirY, fx.dirX);
      const seed = fx.seed || 0;
      const fanR = (fx.big ? 170 : 140) * (0.5 + 0.5 * Math.min(1, fx.t / 0.12));
      const fanA = clamp(1 - k * 1.05, 0, 1);
      const eo = 1 - (1 - k) * (1 - k);

      ctx.save();
      ctx.translate(fx.x, fx.y);
      ctx.rotate(ang);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // 前 0.12s 貫穿全身高壓水柱沖刷殘影（筆直柔和水柱，無正弦鋸齒）
      const afterA = clamp(1 - fx.t / 0.12, 0, 1);
      if (afterA > 0.01) {
        drawSoftWaterColumn(ctx, -jetW * 4.0, 0, jetW * 3.4, 0, jetW, afterA, tNow, 1.25);
      }

      // 柔和水光暈
      drawGlow(ctx, '#bae6fd', 0, 0, fanR * 0.95, fanA * 0.42);
      drawGlow(ctx, '#e0f7ff', 0, 0, fanR * 0.55, fanA * 0.48);

      // 圓潤泡沫團（向外擴散的柔和圓形水花浪沫）
      const blobs = fx.big ? 14 : 11;
      for (let i = 0; i < blobs; i++) {
        const h1 = Math.abs(Math.sin(seed + i * 12.9898));
        const h2 = Math.abs(Math.sin(seed + i * 78.233));
        const h3 = Math.abs(Math.sin(seed + i * 37.719));
        const a = (i / blobs) * Math.PI * 2 + h1 * 0.5 + seed * 0.3;
        const dist = fanR * (0.18 + (0.35 + 0.5 * h2) * eo);
        const bx = Math.cos(a) * dist;
        const by = Math.sin(a) * dist * 0.9;
        const br = Math.max(3, (fx.big ? 30 : 24) * (0.55 + 0.45 * h3) * (1 - k * 0.5));
        ctx.fillStyle = `rgba(224,247,255,${(0.22 + 0.20 * h1) * fanA})`;
        ctx.strokeStyle = `rgba(255,255,255,${0.5 * fanA})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = `rgba(255,255,255,${0.35 * fanA})`;
        ctx.beginPath();
        ctx.arc(bx - br * 0.28, by - br * 0.3, br * 0.3, 0, Math.PI * 2);
        ctx.fill();
      }

      // 圓形飛濺小水珠
      for (let i = 0; i < 9; i++) {
        const h1 = Math.abs(Math.sin(seed * 1.7 + i * 6.13));
        const h2 = Math.abs(Math.sin(seed * 0.9 + i * 2.71));
        const a = (i / 9) * Math.PI * 2 + h1 * 0.7;
        const dist = fanR * (0.32 + 0.75 * eo) * (0.65 + 0.35 * h2);
        const dr = Math.max(1.8, (fx.big ? 5.5 : 4.5) * (0.65 + 0.35 * h1) * (1 - k * 0.35));
        const dx = Math.cos(a) * dist;
        const dy = Math.sin(a) * dist * 0.9 - 18 * eo * (0.4 + 0.6 * h2);
        ctx.fillStyle = `rgba(224,247,255,${0.52 * fanA})`;
        ctx.strokeStyle = `rgba(255,255,255,${0.6 * fanA})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(dx, dy, dr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // 多層柔和圓形水波擴散圈
      for (let r = 0; r < 3; r++) {
        const rr = fanR * (0.28 + 0.62 * eo + r * 0.15);
        ctx.strokeStyle = r === 0
          ? `rgba(240,250,255,${0.62 * fanA})`
          : r === 1
            ? `rgba(186,230,253,${0.52 * fanA})`
            : `rgba(56,189,248,${0.42 * fanA})`;
        ctx.lineWidth = Math.max(1.8, (5.2 - r * 1.2) * (1 - k * 0.5));
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1, rr), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    } else if (fx.type === 'ultimateBarrage') {
      // 元素審判（新）：逐元素全屏從天而降轟擊
      //   phase 0 (t=0.00): 🔥 火球雨  — 所有存活目標同時被從天上砸下的火球命中
      //   phase 1 (t=0.50): 💧 高壓水柱直灌 — 所有存活目標同時被水柱從天上直灌
      //   phase 2 (t=1.00): ⚡ 天雷劈頂 — 所有存活目標同時被天雷劈
      const totalT = fx.t;
      const targets = fx.targets || [];
      const finisher = !!fx.finisher;
      const colFire = '#ff5a3c';
      const colFireGlow = '#ff9a6a';
      const colWater = '#2b6cff';
      const colWaterGlow = '#6aa8ff';
      const colLight = '#ffe23a';
      const colLightGlow = '#fff58a';

      // 全域時間點（相對於大招開始）
      const FIRE_START = fx.fireTime ?? 0.00;
      const WATER_START = fx.waterTime ?? 0.50;
      const LIGHT_START = fx.lightningTime ?? 1.00;
      const FIRE_FALL = fx.fireballFallTime ?? 0.45;
      const WATER_FALL = fx.waterFallTime ?? 0.35;
      const LIGHT_FLASH = fx.lightningFlashTime ?? 0.55;

      const inFirePhase = totalT >= FIRE_START;
      const inWaterPhase = totalT >= WATER_START;
      const inLightPhase = totalT >= LIGHT_START;

      const fireElapsed = Math.max(0, totalT - FIRE_START);
      const waterElapsed = Math.max(0, totalT - WATER_START);
      const lightElapsed = Math.max(0, totalT - LIGHT_START);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // ── 🔥 Phase 0: 火球雨（從天空拋物線砸下）──
      if (inFirePhase && fireElapsed <= FIRE_FALL + 0.40) {
        for (const tgt of targets) {
          const h = tgt.height;
          const w = tgt.width;
          const fallDur = FIRE_FALL;
          const k = clamp(fireElapsed / fallDur, 0, 1);
          const x0 = tgt.x + Math.sin(tgt.seed * 2.1) * 40;
          const y0 = -40 - Math.abs(Math.sin(tgt.seed)) * 60;
          const tx = tgt.x;
          const ty = tgt.footY - h * 0.55;
          const arc = 220 + Math.sin(tgt.seed * 1.3) * 80;
          const fxPos = x0 + (tx - x0) * k;
          const fyPos = y0 + (ty - y0) * k - Math.sin(k * Math.PI) * arc;

          // 火球本體（Lv.3 大小 ×1.4）
          const sz = 24 * (finisher ? 1.3 : 1);
          drawGlow(ctx, '#c21a0a', fxPos, fyPos, sz * 5.6, 0.78);
          drawGlow(ctx, colFire, fxPos, fyPos, sz * 4.4, 0.92);
          drawGlow(ctx, colFireGlow, fxPos, fyPos, sz * 2.95, 0.92);
          drawGlow(ctx, '#fff6d8', fxPos, fyPos, sz * 1.55, 0.92);
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(fxPos, fyPos, sz * 0.62, 0, Math.PI * 2);
          ctx.fill();

          // 砸落尾焰（沿飛行軌跡往後延伸）
          if (k < 0.98) {
            const ux = tx - x0;
            const uy = ty - y0;
            const len = Math.hypot(ux, uy) || 1;
            const uxn = ux / len;
            const uyn = uy / len;
            for (let i = 1; i <= 4; i++) {
              const d = i * sz * 0.9;
              const a = (1 - i / 5) * 0.75;
              const cx = fxPos - uxn * d;
              const cy = fyPos - uyn * d + Math.sin((k - 0.05 * i) * Math.PI) * arc * 0.05;
              drawGlow(ctx, i <= 2 ? '#ff3b1f' : colFire, cx, cy, sz * (2.3 - i * 0.26), a);
            }
          }

          // 命中爆炸（k >= 1）
          if (k >= 1 && fireElapsed <= FIRE_FALL + 0.40) {
            const ek = clamp((fireElapsed - FIRE_FALL) / 0.40, 0, 1);
            const ea = 1 - ek;
            const fr = (90 + 130 * ek) * (0.7 + 0.3 * (w / 140)) * (finisher ? 1.5 : 1);
            ctx.globalAlpha = ea * 0.85;
            ctx.strokeStyle = '#ff4a1f';
            ctx.lineWidth = (10 - 5 * ek) * (finisher ? 1.5 : 1);
            ctx.beginPath();
            ctx.arc(tx, ty, fr, 0, Math.PI * 2);
            ctx.stroke();
            ctx.strokeStyle = '#ffd23c';
            ctx.lineWidth = (6 - 3 * ek) * (finisher ? 1.5 : 1);
            ctx.beginPath();
            ctx.arc(tx, ty, fr * 0.65, 0, Math.PI * 2);
            ctx.stroke();
            drawGlow(ctx, colFire, tx, ty, fr * 0.7, ea * 0.5);
            drawGlow(ctx, colFireGlow, tx, ty, fr * 0.45, ea * 0.6);
          }
        }
      }

      // ── 💧 Phase 1: 高壓水柱直灌（從天空垂直灌入）──
      if (inWaterPhase && waterElapsed <= WATER_FALL + 0.35) {
        for (const tgt of targets) {
          const h = tgt.height;
          const w = tgt.width;
          const x = tgt.x;
          const footY = tgt.footY;
          const rise = Math.min(1, waterElapsed / WATER_FALL);
          const topY = -30;
          const curY = topY + (footY - 8 - topY) * rise;
          const jetW = (42 + Math.min(16, w * 0.12)) * (finisher ? 1.35 : 1);
          const wobble = Math.sin(tNow * 28 + tgt.seed) * w * 0.035;

          // 高壓水柱本體（從天空往下灌）
          if (rise < 1) {
            drawSoftWaterColumn(ctx, x + wobble, topY, x + wobble, curY, jetW, 0.9, tNow, 1.8);
          } else {
            const impactK = clamp((waterElapsed - WATER_FALL) / 0.35, 0, 1);
            const impactA = 1 - impactK;
            drawSoftWaterColumn(ctx, x + wobble, footY - 8 - (footY - 8 - topY) * 0.35 * impactK, x + wobble, footY - 8, jetW, impactA * 0.85, tNow, 1.8);
            // 命中水花爆起
            const fanR = (180 + 120 * impactK) * (finisher ? 1.35 : 1);
            drawGlow(ctx, '#bfeaff', x, footY - 8, fanR * 0.9, impactA * 0.4);
            drawGlow(ctx, '#e0f7ff', x, footY - 8, fanR * 0.55, impactA * 0.5);
            for (let i = 0; i < 14; i++) {
              const ang = (i / 14) * Math.PI * 2 + tgt.seed * 0.3;
              const dist = fanR * (0.25 + 0.75 * impactK);
              const bx = x + Math.cos(ang) * dist;
              const by = footY - 8 + Math.sin(ang) * dist * 0.8 - impactK * 30;
              const br = 6 + impactK * 12;
              ctx.globalAlpha = impactA * 0.7;
              ctx.fillStyle = i % 2 === 0 ? '#e0f7ff' : '#9fe8ff';
              ctx.beginPath();
              ctx.arc(bx, by, br * (1 - impactK * 0.3), 0, Math.PI * 2);
              ctx.fill();
            }
            for (let r = 0; r < 3; r++) {
              const rr = fanR * (0.28 + 0.62 * impactK + r * 0.15);
              ctx.globalAlpha = impactA * (0.6 - r * 0.15);
              ctx.strokeStyle = r === 0 ? '#f0faff' : r === 1 ? '#bae6fd' : '#38bdf8';
              ctx.lineWidth = Math.max(2, (6 - r * 2) * (1 - impactK * 0.5));
              ctx.beginPath();
              ctx.arc(x, footY - 8, Math.max(1, rr), 0, Math.PI * 2);
              ctx.stroke();
            }
          }
        }
      }

      // ── ⚡ Phase 2: 天雷劈頂（從雲層同時劈下，持續閃爍）──
      if (inLightPhase && lightElapsed <= LIGHT_FLASH) {
        const boltA = clamp(1 - lightElapsed / LIGHT_FLASH, 0, 1);
        for (const tgt of targets) {
          const h = tgt.height;
          const headY = tgt.footY - h * 0.92;
          const groundY = tgt.footY;
          const x = tgt.x;

          if (!fx._bolts) fx._bolts = {};
          if (!fx._bolts[tgt.id]) {
            const sx = x + rand(-20, 20);
            const sy = -20;
            const segs = 10;
            const pts = [];
            for (let i = 0; i <= segs; i++) {
              const pr = i / segs;
              const jag = (i === 0 || i === segs) ? 0 : rand(-34, 34) * (0.4 + 0.6 * Math.sin(pr * Math.PI));
              pts.push({ x: sx + (x - sx) * pr + jag, y: sy + (headY - sy) * pr });
            }
            const branches = [];
            const branchCount = finisher ? 5 : 3;
            for (let b = 0; b < branchCount; b++) {
              const src = pts[5 + Math.floor(Math.random() * 4)] || pts[6];
              const dir = b % 2 === 0 ? 1 : -1;
              const br = [{ x: src.x, y: src.y }];
              let bx = src.x;
              let by = src.y;
              for (let j = 0; j < 4; j++) {
                bx += dir * rand(32, 62) + rand(-10, 10);
                by += Math.max(18, (groundY - src.y) / 5) * rand(0.9, 1.3);
                by = Math.min(groundY + 10, by);
                br.push({ x: bx, y: by });
              }
              branches.push(br);
            }
            fx._bolts[tgt.id] = { pts, branches };
          }
          const { pts, branches } = fx._bolts[tgt.id];
          const flick = Math.sin(lightElapsed * 190 + tNow * 40 + tgt.seed * 23) > -0.35 ? 1 : 0.6;
          const bw = (14 + Math.min(8, tgt.width * 0.04)) * (finisher ? 1.5 : 1);
          const trace = (pp) => {
            ctx.beginPath();
            pp.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
            ctx.stroke();
          };
          ctx.globalAlpha = boltA * 0.55 * flick;
          ctx.strokeStyle = '#ff9a1f';
          ctx.lineWidth = bw * 3.2;
          trace(pts);
          ctx.globalAlpha = boltA * 0.95 * flick;
          ctx.strokeStyle = colLight;
          ctx.lineWidth = bw * 2.0;
          trace(pts);
          ctx.globalAlpha = boltA * flick;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = bw * 0.85;
          trace(pts);
          for (const br of branches) {
            ctx.globalAlpha = boltA * 0.85 * flick;
            ctx.strokeStyle = '#ffb23c';
            ctx.lineWidth = bw * 1.3;
            trace(br);
            ctx.globalAlpha = boltA * 0.95 * flick;
            ctx.strokeStyle = colLightGlow;
            ctx.lineWidth = bw * 0.5;
            trace(br);
          }
          const flashPulse = clamp(1 - lightElapsed / 0.15, 0, 1);
          ctx.globalAlpha = 1;
          drawGlow(ctx, '#fff58a', x, headY, bw * (9 + 14 * (1 - boltA)), boltA * 0.95 * (1 + flashPulse * 0.3));
          drawGlow(ctx, colLight, x, headY, bw * (5 + 8 * (1 - boltA)), boltA * 0.9);
          drawGlow(ctx, '#ffffff', x, headY, bw * (3.5 + 4 * (1 - boltA)), boltA * 0.9);
        }
      }

      ctx.restore();
    } else if (fx.type === 'ultimateStrike') {
      // 元素審判（舊）：單一目標三拍時間錯位轟擊 — 保留僅供向後相容
      const ft = fx.t;
      const dur = fx.duration || 0.90;
      const k = clamp(ft / dur, 0, 1);
      const x = fx.x;
      const footY = fx.footY;
      const y = fx.y;
      const headY = fx.headY;
      const h = fx.height || 290;
      const w = fx.width || 100;
      const seed = fx.seed || 0;
      const seqScale = fx.scale || 1;
      const finisher = !!fx.finisher;
      const fireDelay = fx.fireDelay != null ? fx.fireDelay : 0.00;
      const waterDelay = fx.waterDelay != null ? fx.waterDelay : 0.08;
      const lightningDelay = fx.lightningDelay != null ? fx.lightningDelay : 0.16;

      // 1) 腳底三色元素共鳴法陣（0.00~0.90s；Finisher ×1.5）
      const ringA = clamp(1 - k * 0.85, 0, 1);
      const grow = Math.min(1, ft / 0.12);
      ctx.save();
      ctx.translate(x, footY - 4);
      ctx.scale(1, 0.36);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const R = (w * 0.95 + 26) * (0.7 + 0.3 * grow) * seqScale * (finisher ? 1.5 : 1);
      drawGlow(ctx, '#ffffff', 0, 0, R * 1.3, 0.25 * ringA);
      const triCols = ['#ff5a3c', '#4fa3ff', '#ffe23a'];
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.rotate(tNow * (1.6 + i * 0.7) * (i % 2 ? -1 : 1) + i * 2.094);
        ctx.globalAlpha = ringA * 0.85;
        ctx.strokeStyle = triCols[i];
        ctx.lineWidth = Math.max(3, R * 0.045);
        ctx.beginPath();
        ctx.arc(0, 0, R * (0.68 + i * 0.16), 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = Math.max(2, R * 0.03);
        ctx.beginPath();
        for (let j = 0; j < 3; j++) {
          const a = (j * Math.PI * 2) / 3;
          const rr = R * (0.52 + i * 0.13);
          const px = Math.cos(a) * rr;
          const py = Math.sin(a) * rr;
          if (j === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // 2) 🔥 火焰爆裂（t=0.00~0.45s）
      const fireT = ft - fireDelay;
      if (fireT >= 0 && fireT <= 0.45) {
        const fireA = clamp(1 - fireT / 0.45, 0, 1);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const fr = (70 + 85 * Math.min(1, fireT / 0.28)) * (0.7 + 0.3 * (w / 140)) * seqScale;
        drawGlow(ctx, '#ff3b1f', x, y, fr * 1.3, 0.55 * fireA);
        drawGlow(ctx, '#ff8a2e', x, y, fr * 0.86, 0.7 * fireA);
        drawGlow(ctx, '#ffe08a', x, y, fr * 0.46, 0.82 * fireA);
        const fk = clamp(fireT / 0.43, 0, 1);
        ctx.globalAlpha = (1 - fk) * 0.85;
        ctx.strokeStyle = '#ff4a1f';
        ctx.lineWidth = 10 * (1 - fk * 0.5) * seqScale;
        ctx.beginPath();
        ctx.arc(x, y, fr * (0.6 + fk * 0.85), 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#ffd23c';
        ctx.lineWidth = 6 * (1 - fk * 0.5) * seqScale;
        ctx.beginPath();
        ctx.arc(x, y, fr * (0.36 + fk * 0.64), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 3) 💧 高壓水柱噴湧水花（t=0.08~0.62s）
      const waterT = ft - waterDelay;
      if (waterT >= 0 && waterT <= 0.54) {
        const waterA = clamp(1 - waterT / 0.54, 0, 1);
        const rise = Math.min(1, waterT / 0.1);
        const topY = footY - 8 - (footY - headY + h * 0.14) * rise;
        const jetX = x + Math.sin(tNow * 28 + seed) * w * 0.035;
        const jetW = (20 + Math.min(10, w * 0.08)) * seqScale;
        drawSoftWaterColumn(ctx, x, footY - 8, jetX, topY, jetW, waterA * 0.9, tNow, 1.6);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        drawGlow(ctx, '#bfeaff', x, y, 52 * waterA * seqScale, 0.32 * waterA);
        for (let i = 0; i < 4; i++) {
          const ph = (waterT * 3.2 + i * 0.27 + seed * 0.13) % 1;
          const ang = i * 1.57 + seed;
          const dist = (16 + ph * 42) * (w / 140 + 0.5) * seqScale;
          ctx.globalAlpha = waterA * (1 - ph) * 0.65;
          ctx.fillStyle = i % 2 === 0 ? '#e0f7ff' : '#9fe8ff';
          ctx.beginPath();
          ctx.arc(x + Math.cos(ang) * dist, y + Math.sin(ang) * dist * 0.8 - ph * 26, (4 + ph * 6) * seqScale, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 4) ⚡ 頭頂粗壯分叉天雷（t=0.16~0.56s；Finisher ×1.5）
      const lightT = ft - lightningDelay;
      if (lightT >= 0 && lightT <= 0.40) {
        const boltA = clamp(1 - lightT / 0.40, 0, 1);
        if (!fx._bolt) {
          const sx = x + rand(-18, 18);
          const sy = -20;
          const segs = 10;
          const pts = [];
          for (let i = 0; i <= segs; i++) {
            const pr = i / segs;
            const jag = (i === 0 || i === segs) ? 0 : rand(-34, 34) * (0.4 + 0.6 * Math.sin(pr * Math.PI));
            pts.push({ x: sx + (x - sx) * pr + jag, y: sy + (headY - sy) * pr });
          }
          const branches = [];
          for (let b = 0; b < 3; b++) {
            const src = pts[5 + Math.floor(Math.random() * 4)] || pts[6];
            const dir = b % 2 === 0 ? 1 : -1;
            const br = [{ x: src.x, y: src.y }];
            let bx = src.x;
            let by = src.y;
            for (let j = 0; j < 4; j++) {
              bx += dir * rand(32, 62) + rand(-10, 10);
              by += Math.max(18, (footY - src.y) / 5) * rand(0.9, 1.3);
              by = Math.min(footY + 10, by);
              br.push({ x: bx, y: by });
            }
            branches.push(br);
          }
          fx._bolt = { pts, branches };
        }
        const pts = fx._bolt.pts;
        const branches = fx._bolt.branches;
        const flick = Math.sin(lightT * 190 + tNow * 40) > -0.35 ? 1 : 0.6;
        const bw = (12 + Math.min(7, w * 0.035)) * seqScale * (finisher ? 1.5 : 1);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const trace = (pp) => {
          ctx.beginPath();
          pp.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
          ctx.stroke();
        };
        ctx.globalAlpha = boltA * 0.55 * flick;
        ctx.strokeStyle = '#ff9a1f';
        ctx.lineWidth = bw * 3.2;
        trace(pts);
        ctx.globalAlpha = boltA * 0.95 * flick;
        ctx.strokeStyle = '#ffe23a';
        ctx.lineWidth = bw * 2.0;
        trace(pts);
        ctx.globalAlpha = boltA * flick;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = bw * 0.85;
        trace(pts);
        for (const br of branches) {
          ctx.globalAlpha = boltA * 0.85 * flick;
          ctx.strokeStyle = '#ffb23c';
          ctx.lineWidth = bw * 1.3;
          trace(br);
          ctx.globalAlpha = boltA * 0.95 * flick;
          ctx.strokeStyle = '#fff6c8';
          ctx.lineWidth = bw * 0.5;
          trace(br);
        }
        ctx.globalAlpha = 1;
        drawGlow(ctx, '#fff58a', x, headY, bw * (9 + 10 * (1 - boltA)), boltA * 0.95);
        drawGlow(ctx, '#ffe23a', x, headY, bw * (5 + 6 * (1 - boltA)), boltA * 0.9);
        ctx.restore();
      }
    } else if (fx.type === 'thunderCloud') {
      // 頭頂聚雷雲蓄雷：杖尖引雷電弧 → 翻滾紫金烏雲＋跳動靜電弧，持續跟隨目標 0.50s
      const k = clamp(fx.t / fx.duration, 0, 1);
      const cx = fx.cloudX;
      const cy = fx.cloudY ?? 60;
      const fadeIn = Math.min(1, k * 6);
      const grow = 0.45 + 0.55 * Math.min(1, k * 2.2);
      const big = !!fx.big;
      const lvl = fx.level || 1;
      const cloudScale = (lvl >= 3 ? 1.3 : lvl === 2 ? 1.15 : 1) * grow;
      const seed = fx.tetherSeed || 0;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // 引雷電弧：杖尖 → 雷雲（鋸齒跳動）
      const tx0 = fx.x0;
      const ty0 = fx.y0;
      const tx1 = cx;
      const ty1 = cy + 26 * cloudScale;
      const tetherPts = [];
      const tsegs = 8;
      for (let i = 0; i <= tsegs; i++) {
        const pr = i / tsegs;
        const jag = (i === 0 || i === tsegs) ? 0 : Math.sin(tNow * 43 + i * 7.3 + seed) * 26 * Math.sin(pr * Math.PI);
        tetherPts.push({ x: tx0 + (tx1 - tx0) * pr + jag * 0.35, y: ty0 + (ty1 - ty0) * pr + jag });
      }
      ctx.globalCompositeOperation = 'lighter';
      const trace = (pts) => {
        ctx.beginPath();
        pts.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
        ctx.stroke();
      };
      ctx.globalAlpha = fadeIn * 0.75;
      ctx.strokeStyle = '#b58cff';
      ctx.lineWidth = big ? 7 : 5;
      trace(tetherPts);
      ctx.globalAlpha = fadeIn * 0.92;
      ctx.strokeStyle = '#ffe98a';
      ctx.lineWidth = big ? 3 : 2.2;
      trace(tetherPts);

      // 烏雲本體（深紫翻滾雲團，source-over 保持厚重暗調）
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = fadeIn;
      const puffs = [
        [-52, 2, 32], [-25, -12, 38], [4, -4, 42], [34, -10, 36], [58, 4, 30],
        [20, 14, 34], [-18, 14, 30], [-42, -14, 26], [40, 16, 28],
      ];
      for (let i = 0; i < puffs.length; i++) {
        const ox = puffs[i][0];
        const oy = puffs[i][1];
        const r = puffs[i][2];
        const wob = Math.sin(tNow * (5 + (i % 3)) + i * 1.7 + seed) * 4;
        const px = cx + (ox + wob) * cloudScale;
        const py = cy + (oy + Math.cos(tNow * 4 + i) * 3) * cloudScale;
        const rr = r * cloudScale * (0.92 + 0.08 * Math.sin(tNow * 7 + i));
        ctx.fillStyle = i % 3 === 0 ? '#4a2f86' : i % 3 === 1 ? '#2f1d5c' : '#3a2570';
        ctx.beginPath();
        ctx.ellipse(px, py, rr * 1.18, rr * 0.82, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 紫金輝光與跳動靜電弧
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 1;
      drawGlow(ctx, '#7a4dff', cx, cy, 118 * cloudScale, fadeIn * (0.42 + 0.25 * k));
      drawGlow(ctx, '#ffd23c', cx + 8 * Math.sin(tNow * 9 + seed), cy - 4, 62 * cloudScale, fadeIn * (0.42 + 0.28 * k));
      drawGlow(ctx, '#ff6ce0', cx - 18, cy + 4, 52 * cloudScale, fadeIn * 0.4);
      ctx.lineWidth = 2.2;
      for (let a = 0; a < 3; a++) {
        const ax = cx + Math.sin(tNow * 17 + a * 2.1 + seed) * 44 * cloudScale;
        const ay = cy - 6 + Math.cos(tNow * 13 + a * 1.3) * 14 * cloudScale;
        const len = (34 + 14 * Math.sin(tNow * 23 + a)) * cloudScale;
        ctx.strokeStyle = a % 2 === 0 ? '#ffe98a' : '#c9a4ff';
        ctx.globalAlpha = fadeIn * (0.55 + 0.4 * Math.abs(Math.sin(tNow * 31 + a)));
        ctx.beginPath();
        ctx.moveTo(ax - len * 0.5, ay);
        ctx.lineTo(ax - len * 0.16, ay - 7 * cloudScale);
        ctx.lineTo(ax + len * 0.12, ay + 6 * cloudScale);
        ctx.lineTo(ax + len * 0.5, ay - 3 * cloudScale);
        ctx.stroke();
      }
      ctx.restore();
    } else if (fx.type === 'lightning') {
      const k = clamp(fx.t / fx.duration, 0, 1);
      const alpha = 1 - k * k;
      const flicker = Math.sin(fx.t * 190) > -0.35 ? 1 : 0.55;
      const tracePath = (pts) => {
        ctx.beginPath();
        pts.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
        ctx.stroke();
      };
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // 金橙強發光外暈（粗壯）
      ctx.globalAlpha = alpha * 0.55 * flicker;
      ctx.strokeStyle = '#ff9a1f';
      ctx.lineWidth = fx.width * 3.8;
      tracePath(fx.points);
      // 亮黃主閃電
      ctx.globalAlpha = alpha * 0.95 * flicker;
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = fx.width * 2.4;
      tracePath(fx.points);
      // 純白刺眼內芯
      ctx.globalAlpha = alpha * flicker;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(3, fx.width * 0.95);
      tracePath(fx.points);
      // 多重分叉電網（外暈＋亮白內芯）
      for (const br of fx.branches || []) {
        ctx.globalAlpha = alpha * 0.85 * flicker;
        ctx.strokeStyle = '#ffb23c';
        ctx.lineWidth = Math.max(3, fx.width * 1.5);
        tracePath(br);
        ctx.globalAlpha = alpha * 0.95 * flicker;
        ctx.strokeStyle = '#fff6c8';
        ctx.lineWidth = Math.max(2, fx.width * 0.62);
        tracePath(br);
      }
      // 命中頭頂爆閃（加大）
      const end = fx.points[fx.points.length - 1];
      ctx.globalAlpha = 1;
      drawGlow(ctx, fx.glow, end.x, end.y, fx.width * (11 + 16 * k), alpha * 0.95);
      drawGlow(ctx, fx.color, end.x, end.y, fx.width * (7 + 10 * k), alpha * 0.9);
      drawGlow(ctx, '#ffffff', end.x, end.y, fx.width * (3.5 + 4 * k), alpha * 0.9);
      ctx.restore();
    }
  }
}

// 主角三段式揮杖儀式特效（0.80s；local 座標＝腳底中心，已套用傾身／前傾變換）：
//   Phase 1（0.00–0.50s 蓄力）：周身元素氣焰＋雙層反向旋轉大魔法陣（外圈六芒星／符文環順時針、內圈逆時針加速）
//                                ＋10 顆元素光點高速匯聚吸入杖尖＋急速膨脹聚氣光球＋半月軌跡
//   Phase 2（0.50–0.65s 下劈）：亮眼元素揮杖弧光殘影（Wand Arc Trail，命中幀 0.50s）
//   Phase 3（0.65–0.80s 收勢）：持杖定格，杖尖冒出對應元素火星／水霧／電火花後淡出
export function drawWandSwingFx(ctx, sv, swing, time) {
  const { tip, shoulder, phase, p, scale, L, ang, upAng, downAng } = sv;
  const color = swing.color || '#ffd96a';
  const glow = swing.glow || '#fff3b0';
  const elem = swing.element || 'fire';
  const fxMul = 1.5; // 揮杖魔法陣／聚氣光球／弧光整體放大 1.5 倍
  const bodyH = sv.bodyH || 250;
  const windup = sv.windup || GAME_CONFIG.windup || 0.50;
  const spinSeed = (swing.id || 0) * 0.7;
  // 連擊前搖魔法陣層級：Lv.1 標準／Lv.2 半徑 ×1.2＋旋轉加快＋流光符文環／Lv.3 半徑 ×1.4＋三層大魔法陣＋金／元素共鳴外環
  const level = Math.min(3, Math.max(1, swing.level || 1));
  const circleTier = level >= 3 ? 1.4 : level === 2 ? 1.2 : 1.0;
  const spinMul = level >= 3 ? 1.65 : level === 2 ? 1.3 : 1.0;
  const auraBoost = level >= 3 ? 1.5 : level === 2 ? 1.22 : 1.0;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';

  // ── 蓄力周身元素氣焰微光（Phase 1；lighter 直接疊加於角色周身；Lv.2／Lv.3 更明顯）──
  if (phase === 1) {
    const pulse = 0.82 + 0.18 * Math.sin(time * 13 + spinSeed);
    const cx = 0;
    const cy = -bodyH * 0.46;
    const auraR = level >= 3 ? 1.1 : level === 2 ? 1.05 : 1.0;
    drawGlow(ctx, color, cx, cy, bodyH * (0.42 + 0.16 * p) * auraR, Math.min(1, (0.14 + 0.22 * p) * pulse * auraBoost));
    drawGlow(ctx, glow, cx, cy - bodyH * 0.04, bodyH * (0.24 + 0.10 * p) * auraR, Math.min(1, (0.10 + 0.20 * p) * pulse * auraBoost));
    // 升騰氣焰火舌（程序化閃爍，不佔粒子池；Lv.2 9 道、Lv.3 11 道）
    const rise = 0.35 + 0.65 * p;
    const wispCount = level >= 3 ? 11 : level === 2 ? 9 : 7;
    for (let i = 0; i < wispCount; i++) {
      const ph = (time * 1.9 + i * 0.37 + spinSeed * 0.11) % 1;
      const side = i % 2 === 0 ? 1 : -1;
      const bx = side * bodyH * (0.15 + 0.06 * Math.sin(i * 2.1 + spinSeed)) + Math.sin(time * 7 + i) * bodyH * 0.015;
      const by = -ph * bodyH * 0.86 - bodyH * 0.04;
      const r = bodyH * (0.065 + 0.055 * ph) * (0.9 + 0.1 * Math.sin(time * 12 + i * 1.7)) * (level >= 2 ? 1.12 : 1);
      drawGlow(ctx, i % 3 === 0 ? glow : color, bx, by, r, Math.min(1, (1 - ph) * rise * 0.42 * auraBoost));
    }
  }

  // ── 揮杖弧光／半月軌跡（寬度與亮度 ×1.5）──
  if (phase === 1) {
    // 起手：由目前杖角度往高舉角度的半月形淡軌，隨起手進度增長增亮
    ctx.globalAlpha = 0.3 + 0.48 * p;
    ctx.strokeStyle = color;
    ctx.lineWidth = (10 + 6 * p) * scale * fxMul;
    ctx.beginPath();
    ctx.arc(shoulder.x, shoulder.y, L, upAng, ang);
    ctx.stroke();
    ctx.strokeStyle = glow;
    ctx.lineWidth = (4 + 2 * p) * scale * fxMul;
    ctx.beginPath();
    ctx.arc(shoulder.x, shoulder.y, L, upAng, ang);
    ctx.stroke();
  } else if (phase === 2) {
    const fade = 1 - Math.max(0, (p - 0.55) / 0.45) * 0.45;
    ctx.globalAlpha = Math.min(1, 1.05 * fade);
    ctx.strokeStyle = color;
    ctx.lineWidth = 22 * scale * (0.72 + 0.28 * (1 - p)) * fxMul;
    ctx.beginPath();
    ctx.arc(shoulder.x, shoulder.y, L, upAng, ang);
    ctx.stroke();
    ctx.strokeStyle = glow;
    ctx.lineWidth = 10 * scale * (0.75 + 0.25 * (1 - p)) * fxMul;
    ctx.beginPath();
    ctx.arc(shoulder.x, shoulder.y, L, upAng, ang);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4 * scale * fxMul;
    ctx.beginPath();
    ctx.arc(shoulder.x, shoulder.y, L, Math.max(upAng, ang - 0.45), ang);
    ctx.stroke();
  } else if (phase === 3) {
    const fade = 1 - p;
    if (fade > 0.02) {
      ctx.globalAlpha = 0.5 * fade;
      ctx.strokeStyle = color;
      ctx.lineWidth = 16 * scale * fxMul;
      ctx.beginPath();
      ctx.arc(shoulder.x, shoulder.y, L, upAng, downAng);
      ctx.stroke();
      ctx.strokeStyle = glow;
      ctx.lineWidth = 7 * scale * fxMul;
      ctx.beginPath();
      ctx.arc(shoulder.x, shoulder.y, L, upAng, downAng);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // ── 杖尖雙層反向旋轉元素大魔法陣（半徑與線寬 ×1.5，外加元素光暈提升亮度）──
  //    外圈：六芒星＋符文刻度環，順時針旋轉
  //    內圈：反向旋轉魔法陣（倒五芒星＋刻度點），蓄力期間隨進度 p² 加速旋轉
  let circleAlpha = 0;
  if (phase === 1) circleAlpha = 0.45 + 0.55 * p;
  else if (phase === 2) circleAlpha = Math.max(0, 1 - p * 2.4) * 0.85;
  if (circleAlpha > 0.01) {
    const isCharge = phase === 1;
    // 前搖魔法陣半徑依連擊層級：Lv.1 ×1.0、Lv.2 ×1.2、Lv.3 ×1.4
    const outerR = (isCharge ? 14 + 12 * p : 26) * circleTier * fxMul;
    const innerR = outerR * 0.58;
    ctx.save();
    ctx.translate(tip.x, tip.y);
    drawGlow(ctx, color, 0, 0, outerR * (isCharge ? 3.0 : 2.4), circleAlpha * (isCharge ? 0.6 : 0.5) * (level >= 2 ? 1.15 : 1));

    // 外圈（順時針；Lv.2／Lv.3 旋轉加快）
    ctx.save();
    ctx.rotate(time * 2.4 * spinMul + spinSeed);
    ctx.globalAlpha = circleAlpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.2 * scale * fxMul;
    ctx.beginPath();
    ctx.arc(0, 0, outerR, 0, Math.PI * 2);
    ctx.stroke();
    // 六芒星（兩個交錯三角形）
    ctx.strokeStyle = glow;
    ctx.lineWidth = 2.0 * scale * fxMul;
    ctx.beginPath();
    for (let tri = 0; tri < 2; tri++) {
      for (let k = 0; k < 3; k++) {
        const a = tri * (Math.PI / 3) + k * (Math.PI * 2 / 3) - Math.PI / 2;
        const x = Math.cos(a) * outerR * 0.84;
        const y = Math.sin(a) * outerR * 0.84;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    ctx.stroke();
    // 符文刻度環（附於外圈外緣，隨外圈同步順時針）
    ctx.strokeStyle = isCharge ? glow : color;
    ctx.lineWidth = 1.8 * scale * fxMul;
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      const r0 = outerR * 1.06;
      const r1 = outerR * (i % 3 === 0 ? 1.20 : 1.13);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.stroke();
    }
    ctx.restore();

    // Lv.2／Lv.3：外圍新增一圈流光符文環（高速旋轉、流光閃爍）
    if (isCharge && level >= 2) {
      ctx.save();
      ctx.rotate(time * 4.2 * spinMul + spinSeed * 1.3);
      const runeR = outerR * 1.34;
      const runeColor = level >= 3 ? '#ffe27a' : glow;
      ctx.strokeStyle = runeColor;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const flow = 0.5 + 0.5 * Math.sin(time * 6.5 + i * 1.3 + spinSeed);
        ctx.globalAlpha = circleAlpha * (0.35 + 0.65 * flow);
        ctx.lineWidth = Math.max(1.4, 1.9 * scale);
        const rx = Math.cos(a) * runeR;
        const ry = Math.sin(a) * runeR;
        ctx.save();
        ctx.translate(rx, ry);
        ctx.rotate(a + Math.PI / 2);
        // 菱形符文 + 短刻線
        ctx.beginPath();
        ctx.moveTo(0, -4.6 * scale);
        ctx.lineTo(3.2 * scale, 0);
        ctx.lineTo(0, 4.6 * scale);
        ctx.lineTo(-3.2 * scale, 0);
        ctx.closePath();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, -8 * scale);
        ctx.lineTo(0, 8 * scale);
        ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = circleAlpha * 0.5;
      ctx.lineWidth = Math.max(1.4, 1.6 * scale);
      ctx.beginPath();
      ctx.arc(0, 0, runeR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 內圈（逆時針，蓄力中加速；Lv.2／Lv.3 旋轉加快）
    const innerSpin = isCharge ? -(time * 3.8 * spinMul + p * p * 11 * spinMul) : -(time * 2.6);
    ctx.save();
    ctx.rotate(innerSpin + spinSeed * 0.6);
    ctx.globalAlpha = circleAlpha * 0.92;
    ctx.strokeStyle = glow;
    ctx.lineWidth = 1.8 * scale * fxMul;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.stroke();
    // 內圈倒五芒星
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6 * scale * fxMul;
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + k * ((Math.PI * 4) / 5);
      const x = Math.cos(a) * innerR * 0.80;
      const y = Math.sin(a) * innerR * 0.80;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
    // 內圈刻度光點
    ctx.fillStyle = glow;
    for (let i = 0; i < 6; i++) {
      const a = i * (Math.PI / 3);
      ctx.beginPath();
      ctx.arc(Math.cos(a) * innerR, Math.sin(a) * innerR, Math.max(1.5, 2.2 * scale), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Lv.3：第三層華麗大魔法陣（八角星環）＋耀眼金色／元素雙色共鳴外環
    if (isCharge && level >= 3) {
      const midR = outerR * 0.80;
      ctx.save();
      ctx.rotate(time * 3.1 * spinMul + spinSeed * 0.4 + Math.PI / 4);
      ctx.globalAlpha = circleAlpha * 0.95;
      ctx.strokeStyle = glow;
      ctx.lineWidth = Math.max(1.8, 2.0 * scale);
      ctx.beginPath();
      ctx.arc(0, 0, midR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ffe27a';
      ctx.lineWidth = Math.max(1.6, 1.8 * scale);
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const x = Math.cos(a) * midR * 0.86;
        const y = Math.sin(a) * midR * 0.86;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      // 金色＋元素雙色共鳴外環（脈動耀光）
      const resR = outerR * 1.22 + Math.sin(time * 10 + spinSeed) * 2 * scale;
      ctx.save();
      ctx.globalAlpha = circleAlpha;
      drawGlow(ctx, '#ffd23c', 0, 0, resR * 1.35, 0.38 * circleAlpha);
      ctx.strokeStyle = '#ffe27a';
      ctx.lineWidth = Math.max(2.2, 2.6 * scale);
      ctx.setLineDash([12 * scale, 7 * scale]);
      ctx.lineDashOffset = -time * 95;
      ctx.beginPath();
      ctx.arc(0, 0, resR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = circleAlpha * 0.85;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2.4, 3.0 * scale);
      ctx.beginPath();
      ctx.arc(0, 0, resR * 1.10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // ── 蓄力吸聚光點：10 顆元素光點自四周高速匯聚吸入杖尖（Lv.2 12 顆／Lv.3 14 顆更明顯；純程序化）──
  if (phase === 1) {
    const rrCharge = (14 + 12 * p) * circleTier * fxMul;
    const reach = rrCharge * 3.4 + 46 * circleTier;
    const motes = level >= 3 ? 14 : level === 2 ? 12 : 10;
    const moteBoost = level >= 3 ? 1.3 : level === 2 ? 1.15 : 1;
    ctx.save();
    ctx.translate(tip.x, tip.y);
    for (let i = 0; i < motes; i++) {
      const off = (i * 0.6180339 + spinSeed * 0.07) % 1;
      const flow = time * 1.85 + off;
      const cyc = Math.floor(flow);
      const f = flow - cyc;
      const a = i * 2.399 + cyc * 1.71 + spinSeed;
      // 由外而內加速吸入（f^1.7）；拖尾取稍早進度位置
      const ease = Math.pow(f, 1.7);
      const dist = reach * (1 - ease * 0.96);
      const fPrev = Math.max(0, f - 0.10);
      const distPrev = reach * (1 - Math.pow(fPrev, 1.7) * 0.96);
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      const x = cosA * dist;
      const y = sinA * dist * 0.78;
      const xPrev = cosA * distPrev;
      const yPrev = sinA * distPrev * 0.78;
      const fade = Math.min(1, f * 5) * Math.min(1, (1 - f) * 4 + 0.3);
      ctx.globalAlpha = clamp(fade * (0.55 + 0.45 * p) * moteBoost, 0, 1);
      ctx.strokeStyle = i % 2 === 0 ? color : glow;
      ctx.lineWidth = Math.max(1, (2.4 - 1.2 * f) * scale * (level >= 2 ? 1.12 : 1));
      ctx.beginPath();
      ctx.moveTo(xPrev, yPrev);
      ctx.lineTo(x, y);
      ctx.stroke();
      drawGlow(ctx, i % 2 === 0 ? glow : color, x, y, (5.5 - 2.5 * f) * scale * (level >= 2 ? 1.12 : 1), 0.9);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1.2, (2.6 - 1.2 * f) * scale * (level >= 2 ? 1.1 : 1)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Lv.3：四濺火星／電弧／水珠粒子（依元素，程序化環繞魔法陣飛散）
    if (level >= 3) {
      ctx.save();
      ctx.translate(tip.x, tip.y);
      const rr3 = (14 + 12 * p) * circleTier * fxMul;
      const count = 12;
      for (let i = 0; i < count; i++) {
        const flow = time * 2.6 + i / count + spinSeed * 0.1;
        const cyc = Math.floor(flow);
        const ph = flow - cyc;
        const a = i * 2.399 + cyc * 1.7 + spinSeed;
        const dist = rr3 * (1.25 + ph * 1.3);
        const px = Math.cos(a) * dist;
        const py = Math.sin(a) * dist;
        const fade = Math.sin(Math.PI * ph);
        ctx.globalAlpha = clamp(fade * (0.65 + 0.35 * p), 0, 1);
        if (elem === 'fire') {
          drawGlow(ctx, i % 2 ? '#ffd23c' : '#ff7a3c', px, py, 8 * scale * (1 - ph * 0.35), 0.9);
          ctx.fillStyle = '#fff3c4';
          ctx.beginPath();
          ctx.arc(px, py, Math.max(1.4, 2.4 * scale * (1 - ph * 0.4)), 0, Math.PI * 2);
          ctx.fill();
        } else if (elem === 'lightning') {
          ctx.strokeStyle = i % 2 ? '#fff58a' : '#ffe23a';
          ctx.lineWidth = Math.max(1.6, 2.1 * scale);
          ctx.beginPath();
          ctx.moveTo(px - Math.cos(a) * 7 * scale, py - Math.sin(a) * 7 * scale);
          ctx.lineTo(px + Math.sin(a) * 4 * scale, py - Math.cos(a) * 4 * scale);
          ctx.lineTo(px + Math.cos(a) * 8 * scale, py + Math.sin(a) * 8 * scale);
          ctx.stroke();
          drawGlow(ctx, '#fff58a', px, py, 6 * scale, 0.85);
        } else {
          ctx.fillStyle = '#d6ecff';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(px, py, Math.max(2, 3.6 * scale * (1 - ph * 0.3)), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;

  // ── 聚氣光球（Phase 1 急速膨脹；Phase 2 釋放殘光；尺寸 ×1.5）──
  if (phase === 1) {
    const orbR = (6 + 16 * p) * scale * fxMul;
    drawGlow(ctx, color, tip.x, tip.y, orbR * 2.6, 0.95);
    drawGlow(ctx, glow, tip.x, tip.y, orbR * 1.5, 0.95);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, Math.max(2, orbR * 0.42), 0, Math.PI * 2);
    ctx.fill();
  } else if (phase === 2) {
    const orbR = 22 * scale * (1 - p * 0.6) * fxMul;
    drawGlow(ctx, color, tip.x, tip.y, orbR * 2.2, 0.85 * (1 - p * 0.5));
    drawGlow(ctx, glow, tip.x, tip.y, orbR * 1.2, 0.9 * (1 - p * 0.5));
  } else if (phase === 3) {
    // 定格餘韻：杖尖元素火星／水霧／電火花
    const fade = Math.min(1, (1 - p) * 2.2);
    drawGlow(ctx, color, tip.x, tip.y, 26 * scale * (0.85 + 0.15 * Math.sin(time * 18)), 0.6 * fade);
    drawGlow(ctx, glow, tip.x, tip.y, 14 * scale, 0.75 * fade);
    for (let i = 0; i < 5; i++) {
      const ph = (time * (elem === 'lightning' ? 14 : 8) + i * 1.7) % 1;
      const a = i * 1.3 + (swing.id || 0);
      const dist = (8 + ph * 34) * scale;
      const px = tip.x + Math.cos(a) * dist + Math.sin(time * 9 + i) * 4;
      const py = tip.y + Math.sin(a) * dist * 0.7 - ph * 10;
      ctx.globalAlpha = fade * (1 - ph) * 0.9;
      if (elem === 'fire') {
        ctx.fillStyle = i % 2 ? color : glow;
        ctx.beginPath();
        ctx.arc(px, py, 2.6 * scale * (1 - ph * 0.5), 0, Math.PI * 2);
        ctx.fill();
      } else if (elem === 'water') {
        ctx.fillStyle = i % 2 ? glow : '#d6ecff';
        ctx.beginPath();
        ctx.arc(px, py, 2.2 * scale, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = i % 2 ? color : '#fff58a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(a) * 7, py + Math.sin(a) * 7);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}