// 分層繪製：背景 → 結界 → Y 排序實體 → 預警/彈道/光束/衝擊波/粒子 → HUD → 閃光/Cut-in/終極一擊
import { GAME_CONFIG } from '../../core/config.js';
import { STATE } from '../../core/state.js';
import { createBackground } from './background.js';
import { drawCrystalShape } from './placeholders.js';
import {
  drawBeams,
  drawSpellFx,
  drawShockwaves,
  drawShieldBlocks,
  drawTelegraphs,
  drawBossDeathGlow,
  drawCutIn,
  drawUltimateField,
} from './effects.js';
import { drawHud } from './hud.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    canvas.width = GAME_CONFIG.width;
    canvas.height = GAME_CONFIG.height;
    this.ctx = canvas.getContext('2d');
    this.bg = createBackground(GAME_CONFIG.width, GAME_CONFIG.height);
    this.sortList = [];
  }

  render(game) {
    const ctx = this.ctx;
    const W = GAME_CONFIG.width;
    const H = GAME_CONFIG.height;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#05040d';
    ctx.fillRect(0, 0, W, H);

    // 鏡頭震動（Trauma² 模型）
    let sx = 0;
    let sy = 0;
    if (game.shakeTrauma > 0.001) {
      const mag = GAME_CONFIG.shake.maxOffset * GAME_CONFIG.shake.scale * game.shakeTrauma * game.shakeTrauma;
      sx = (Math.random() * 2 - 1) * mag;
      sy = (Math.random() * 2 - 1) * mag;
    }

    ctx.save();
    ctx.translate(sx, sy);
    // 主場景背景：使用初版乾淨的程序化深藍夜空漸層背景（停用 assets/bg.jpg 手繪背景）
    ctx.drawImage(this.bg, 0, 0);
    if (game.state !== STATE.TITLE) this.drawWorld(ctx, game);
    ctx.restore();

    if (game.state !== STATE.TITLE) {
      drawHud(ctx, game);

      // 全屏閃光
      if (game.screenFlash) {
        const f = game.screenFlash;
        ctx.save();
        ctx.globalAlpha = Math.max(0, f.timer / f.max) * f.alpha;
        ctx.fillStyle = f.color;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }

      // 大招 Cut-in
      if (game.cutIn) drawCutIn(ctx, game);
    }
  }

  drawBarrier(ctx, game) {
    const st = GAME_CONFIG.stage;
    const b = game.barrier;
    const t = game.visualTime;
    const wallX = st.wallX;
    const topY = 628;
    const botY = 1012;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3);

    ctx.save();
    if (b.overload) {
      ctx.globalAlpha = 0.28 + 0.14 * Math.sin(t * 18);
      const grad = ctx.createLinearGradient(wallX - 16, 0, wallX + 16, 0);
      grad.addColorStop(0, 'rgba(255,90,60,0)');
      grad.addColorStop(0.5, 'rgba(255,110,70,0.95)');
      grad.addColorStop(1, 'rgba(255,90,60,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(wallX - 16, topY, 32, botY - topY);
    } else {
      const grad = ctx.createLinearGradient(wallX - 22, 0, wallX + 22, 0);
      grad.addColorStop(0, 'rgba(127,227,255,0)');
      grad.addColorStop(0.5, `rgba(127,227,255,${0.26 + 0.14 * pulse})`);
      grad.addColorStop(1, 'rgba(127,227,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(wallX - 22, topY, 44, botY - topY);
      ctx.strokeStyle = `rgba(190,245,255,${0.45 + 0.35 * pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(wallX, topY + 8);
      ctx.lineTo(wallX, botY - 8);
      ctx.stroke();
      // 結界符文節點
      for (let i = 0; i < 4; i++) {
        const ny = topY + 60 + i * 88;
        ctx.fillStyle = `rgba(170,240,255,${0.25 + 0.3 * Math.sin(t * 2.4 + i * 1.7)})`;
        ctx.beginPath();
        ctx.arc(wallX, ny, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (b.wallFlash > 0) {
      ctx.globalAlpha = Math.min(1, b.wallFlash / 0.3) * 0.65;
      ctx.fillStyle = '#ff6b6b';
      ctx.fillRect(wallX - 16, topY, 32, botY - topY);
    }
    ctx.restore();

    // 守護水晶
    const cx = st.crystalX;
    const cy = st.crystalBaseY - 150 + Math.sin(t * 2) * 8;
    drawCrystalShape(ctx, {
      x: cx,
      y: cy,
      time: t,
      overload: b.overload,
      flash: b.hitFlash > 0,
    });
  }

  drawWorld(ctx, game) {
    // 大招地面暗紫星光魔法領域（畫在角色後方）
    drawUltimateField(ctx, game);
    this.drawBarrier(ctx, game);

    // Y 軸排序（腳底 Y 由小到大；同 Y 以 id 穩定）
    const list = this.sortList;
    list.length = 0;
    for (const p of game.players) list.push(p);
    for (const e of game.enemies) if (e.alive) list.push(e);
    for (const c of game.corpses.active) list.push(c);

    for (let i = 1; i < list.length; i++) {
      const cur = list[i];
      let j = i - 1;
      while (
        j >= 0 &&
        (list[j].footY > cur.footY || (list[j].footY === cur.footY && list[j].id > cur.id))
      ) {
        list[j + 1] = list[j];
        j--;
      }
      list[j + 1] = cur;
    }

    for (const ent of list) {
      if (ent.isCorpse) game.corpses.renderOne(ctx, game, ent);
      else ent.render(ctx, game);
    }

    drawTelegraphs(ctx, game);
    game.projectiles.render(ctx, game);
    drawBeams(ctx, game);
    drawSpellFx(ctx, game);
    drawShockwaves(ctx, game);
    drawShieldBlocks(ctx, game);
    if (game.bossDeathTimer > 0 && game.bossDeathPos) drawBossDeathGlow(ctx, game);
    game.particles.render(ctx);
  }
}
