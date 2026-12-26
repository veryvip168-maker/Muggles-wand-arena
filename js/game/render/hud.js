// HUD：計時、階段、Boss 街機血條、結界、能量晶石、橫幅、按鍵提示
import { GAME_CONFIG } from '../../core/config.js';
import { STATE } from '../../core/state.js';
import { clamp, formatElapsed, hexToRgba, roundRect } from '../../core/utils.js';
import { drawGlow, drawLabel } from './placeholders.js';

const FONT = '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC", "Segoe UI", sans-serif';

function panel(ctx, x, y, w, h, r = 16, fill = 'rgba(10,8,30,0.62)', stroke = 'rgba(160,150,255,0.35)') {
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function phaseText(game) {
  // 讀 Spawner 狀態（例：「第 2 / 5 波」、「BOSS 戰」）
  if (game.bossDefeated) return 'BOSS 討伐完成';
  if (game.spawner) return game.spawner.phaseLabel;
  return '準備中';
}

function drawCrystalIcon(ctx, x, y, color) {
  drawGlow(ctx, color, x, y, 34, 0.8);
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.lineTo(12, 0);
  ctx.lineTo(0, 18);
  ctx.lineTo(-12, 0);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawGem(ctx, x, y, r, filled, color, time, pulse) {
  ctx.save();
  ctx.translate(x, y);
  if (filled) {
    const k = pulse ? 1 + 0.12 * Math.sin(time * 8) : 1;
    ctx.scale(k, k);
    drawGlow(ctx, color, 0, 0, r * 2.4, 0.85);
  }
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.78, 0);
  ctx.lineTo(0, r);
  ctx.lineTo(-r * 0.78, 0);
  ctx.closePath();
  if (filled) {
    const g = ctx.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, '#fff6c8');
    g.addColorStop(0.5, color);
    g.addColorStop(1, '#d98b2a');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#fff6d8';
  } else {
    ctx.fillStyle = 'rgba(20,18,50,0.85)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(color, 0.45);
  }
  ctx.lineWidth = 3;
  ctx.stroke();
  // 內切面
  ctx.strokeStyle = filled ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(0, r);
  ctx.moveTo(-r * 0.78, 0);
  ctx.lineTo(r * 0.78, 0);
  ctx.stroke();
  ctx.restore();
}

function drawBossBar(ctx, game, boss) {
  const bx = 510;
  const by = 126;
  const bw = 900;
  const bh = 30;
  const layerNow = Math.max(1, Math.min(boss.layers, Math.ceil(boss.hp / boss.layerHp)));

  ctx.textAlign = 'left';
  ctx.font = `bold 26px ${FONT}`;
  ctx.fillStyle = '#ff9af5';
  ctx.fillText(boss.def.name, bx, by - 18);

  ctx.textAlign = 'right';
  ctx.font = `bold 21px ${FONT}`;
  ctx.fillStyle = '#e6d9ff';
  ctx.fillText(`第 ${layerNow} / ${boss.layers} 管 · ${Math.ceil(boss.hp)} / ${boss.maxHp}`, bx + bw, by - 18);

  // 底
  ctx.fillStyle = 'rgba(8,6,24,0.85)';
  roundRect(ctx, bx - 5, by - 5, bw + 10, bh + 10, 10);
  ctx.fill();

  // 白色殘影
  if (boss.displayHp > boss.hp) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    roundRect(ctx, bx, by, bw * clamp(boss.displayHp / boss.maxHp, 0, 1), bh, 6);
    ctx.fill();
  }

  const layerColors = {
    4: ['#ff3d5c', '#ff7a5c'],
    3: ['#ff7a3c', '#ffc23c'],
    2: ['#ffc23c', '#fff07a'],
    1: ['#ff4df0', '#ff9af5'],
  };
  const cols = layerColors[layerNow] || layerColors[1];
  const frac = clamp(boss.hp / boss.maxHp, 0, 1);
  const fg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
  fg.addColorStop(0, cols[0]);
  fg.addColorStop(1, cols[1]);
  ctx.fillStyle = fg;
  if (frac > 0) {
    roundRect(ctx, bx, by, bw * frac, bh, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    roundRect(ctx, bx + 3, by + 3, Math.max(0, bw * frac - 6), bh * 0.3, 4);
    ctx.fill();
  }

  // 分層分隔
  ctx.strokeStyle = 'rgba(8,6,24,0.9)';
  ctx.lineWidth = 4;
  for (let i = 1; i < boss.layers; i++) {
    const lx = bx + (bw * i) / boss.layers;
    ctx.beginPath();
    ctx.moveTo(lx, by);
    ctx.lineTo(lx, by + bh);
    ctx.stroke();
  }

  // 外框
  ctx.strokeStyle = 'rgba(255,180,250,0.8)';
  ctx.lineWidth = 3;
  roundRect(ctx, bx - 5, by - 5, bw + 10, bh + 10, 10);
  ctx.stroke();

  if (boss.stunTimer > 0) {
    drawLabel(ctx, '破防硬直！', bx + bw / 2, by + bh + 34, { color: '#ffe27a', size: 34 });
  }
}

function drawBarrierPanel(ctx, game) {
  const b = game.barrier;
  panel(ctx, 24, 22, 412, 116, 16, 'rgba(10,8,30,0.66)', b.overload ? 'rgba(255,140,100,0.6)' : 'rgba(140,220,255,0.4)');

  drawCrystalIcon(ctx, 58, 54, b.overload ? '#ff7a4a' : '#7fe3ff');

  ctx.textAlign = 'left';
  ctx.font = `bold 24px ${FONT}`;
  ctx.fillStyle = '#dff6ff';
  ctx.fillText('守護水晶結界', 92, 46);

  const barX = 92;
  const barY = 62;
  const barW = 304;
  const barH = 20;
  ctx.fillStyle = 'rgba(4,6,20,0.85)';
  roundRect(ctx, barX, barY, barW, barH, 7);
  ctx.fill();

  if (b.overload) {
    const rep = clamp(1 - b.repairRemaining / GAME_CONFIG.barrier.repairTime, 0, 1);
    ctx.fillStyle = Math.sin(game.visualTime * 12) > 0 ? '#ff7a4a' : '#b84a2a';
    if (rep > 0) {
      roundRect(ctx, barX, barY, barW * rep, barH, 7);
      ctx.fill();
    }
  } else {
    const frac = clamp(b.energy / b.max, 0, 1);
    const bg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    bg.addColorStop(0, '#3d8bff');
    bg.addColorStop(1, '#7fe3ff');
    ctx.fillStyle = bg;
    if (frac > 0) {
      roundRect(ctx, barX, barY, barW * frac, barH, 7);
      ctx.fill();
    }
    // 星級門檻刻度（2★ 40%、3★ 80%）
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    for (const mark of [GAME_CONFIG.barrier.stars2 / b.max, GAME_CONFIG.barrier.stars3 / b.max]) {
      const mx = barX + barW * mark;
      ctx.beginPath();
      ctx.moveTo(mx, barY - 2);
      ctx.lineTo(mx, barY + barH + 2);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = b.overload ? 'rgba(255,160,120,0.8)' : 'rgba(160,230,255,0.55)';
  ctx.lineWidth = 2;
  roundRect(ctx, barX, barY, barW, barH, 7);
  ctx.stroke();

  ctx.font = `bold 18px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`${Math.round(b.energy)} / ${b.max}`, barX + barW, barY + barH + 20);
  ctx.textAlign = 'left';
  ctx.font = `bold 18px ${FONT}`;
  if (b.overload) {
    ctx.fillStyle = '#ffb08a';
    ctx.fillText(`⚠ 過載修復中 ${b.repairRemaining.toFixed(1)}s · 大招鎖定`, barX, barY + barH + 20);
  } else {
    ctx.fillStyle = '#9aa6d8';
    ctx.fillText('3★ ≥ 80　2★ ≥ 40', barX, barY + barH + 20);
  }
}

function drawGemPanel(ctx, game, p) {
  const b = game.barrier;
  const px = 24;
  const py = 924;
  const pw = 596;
  const ph = 122;
  panel(ctx, px, py, pw, ph, 16);

  ctx.textAlign = 'left';
  ctx.font = `bold 26px ${FONT}`;
  ctx.fillStyle = p.character.color;
  ctx.fillText(p.character.name, px + 22, py + 30);
  const nameW = ctx.measureText(p.character.name).width;

  const comboAtk = p.comboKey ? p.character.attacks.find((a) => a.action === p.comboKey) : null;
  ctx.font = `bold 23px ${FONT}`;
  ctx.fillStyle = comboAtk ? comboAtk.color : '#8f98c8';
  ctx.fillText(comboAtk ? `連擊 Lv.${p.comboLevel} · ${comboAtk.name}` : '待機', px + 22 + nameW + 16, py + 30);

  const maxGems = GAME_CONFIG.combo.maxGems;
  for (let i = 0; i < maxGems; i++) {
    const gx = px + 48 + i * 52;
    const gy = py + 80;
    const filled = i < p.gems;
    drawGem(ctx, gx, gy, 20, filled, p.character.ultimate.color, game.visualTime, filled && p.gems >= maxGems);
  }

  ctx.textAlign = 'left';
  ctx.font = `bold 21px ${FONT}`;
  if (p.gems >= maxGems) {
    if (b.overload) {
      ctx.fillStyle = '#ff9a6a';
      ctx.fillText('大招鎖定中（過載修復）', px + 330, py + 80);
    } else {
      ctx.fillStyle = Math.sin(game.visualTime * 8) > -0.35 ? '#ffe27a' : '#c9a84a';
      ctx.fillText('大招就緒！按 I 釋放', px + 330, py + 80);
    }
  } else {
    ctx.fillStyle = '#8f98c8';
    ctx.fillText('Lv.3 MAX 連擊 +1 晶石', px + 330, py + 80);
  }
}

export function drawHud(ctx, game) {
  const W = GAME_CONFIG.width;

  ctx.save();
  ctx.textBaseline = 'middle';

  // ── 本局已用時間（00:00 正計時）＋ 波次進度（右上角）──
  const panelW = 300;
  const panelX = W - 24 - panelW;
  const panelY = 14;
  const panelH = 122;
  const cx = panelX + panelW / 2;
  panel(ctx, panelX, panelY, panelW, panelH, 18);
  ctx.textAlign = 'center';
  ctx.font = `bold 18px ${FONT}`;
  ctx.fillStyle = '#9aa6d8';
  ctx.fillText('本局已用時間', cx, panelY + 24);
  ctx.font = `bold 52px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(formatElapsed(game.matchTime), cx, panelY + 61);
  ctx.font = `bold 22px ${FONT}`;
  ctx.fillStyle = '#bfc6ff';
  ctx.fillText(phaseText(game), cx, panelY + 101);

  // ── Boss 血條 ──
  const boss = game.boss;
  if (boss && boss.alive && !game.bossDefeated) drawBossBar(ctx, game, boss);

  // ── 結界面板 ──
  drawBarrierPanel(ctx, game);

  // ── 能量晶石面板 ──
  const p = game.players[0];
  if (p) drawGemPanel(ctx, game, p);

  // ── 過載中央提示（結算時不顯示，避免重疊）──
  if (game.barrier.overload && game.state !== STATE.SETTLEMENT) {
    ctx.save();
    ctx.globalAlpha = 0.78 + 0.22 * Math.sin(game.visualTime * 8);
    drawLabel(ctx, `⚠ 結界過載修復中 ${game.barrier.repairRemaining.toFixed(1)}s`, 960, 240, { color: '#ff9a6a', size: 52 });
    ctx.restore();
    drawLabel(ctx, '普攻與防禦咒仍可用 · 大招暫時鎖定', 960, 286, { color: '#ffd2b8', size: 26 });
  }

  // ── 波次 / Boss 橫幅 ──
  if (game.banner) {
    const bn = game.banner;
    const elapsed = bn.max - bn.timer;
    const alpha = Math.min(1, elapsed / 0.18) * Math.min(1, bn.timer / 0.35);
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    drawLabel(ctx, bn.text, 960, 356, { color: bn.color, size: 62, strokeWidth: 12 });
    ctx.restore();
  }

  // ── 按鍵提示 ──
  ctx.textAlign = 'center';
  ctx.font = `bold 22px ${FONT}`;
  ctx.fillStyle = 'rgba(220,226,255,0.62)';
  ctx.fillText('J / K / L 三系普攻　·　Space 防禦咒　·　I 蓄力大招　·　ESC 暫停', W / 2, 1048);

  ctx.restore();
}