// 擊飛屍體：LF2 高拋物線旋轉擊飛、落地彈跳 1–2 下、化作金幣星星粒子
import { GAME_CONFIG } from '../../core/config.js';
import { Pool } from '../../core/pool.js';
import { clamp, rand, randInt, swapRemove } from '../../core/utils.js';
import { drawMobShape, drawKnightShape, drawShadow } from '../render/placeholders.js';
import { drawWeakResidual } from '../render/effects.js';

export class CorpseSystem {
  constructor() {
    this.active = [];
    this.pool = new Pool(
      () => ({}),
      (o) => { o.active = false; o.settled = true; },
      12,
      80
    );
  }

  spawnKnockback(game, enemy, opts = {}) {
    if (this.active.length >= 36) return null;
    const kb = GAME_CONFIG.knockbackForce;
    const c = this.pool.acquire();
    c.active = true;
    c.isCorpse = true;
    c.kind = 'mob';
    c.type = enemy.type;
    c.potGone = !!enemy.potGone; // 哥布林屍體維持死亡當下的戴鍋／掉鍋外觀
    c.pumpkinGone = !!enemy.pumpkinGone; // 南瓜怪屍體維持死亡當下的抱南瓜／掉南瓜外觀
    // 死亡時若帶有持續弱點狀態，屍體短暫繼承殘留特效（高拋期間保留後淡出）
    c.weakElement = enemy.weakState || null;
    c.weakTimer = enemy.weakState ? 0.7 : 0;
    c.weakMax = 0.7;
    c.x = enemy.x;
    c.groundY = enemy.footY;
    c.footY = enemy.footY;
    c.id = 1000000 - this.active.length; // 屍體排序用（穩定）
    c.z = 24;
    c.vx = (opts.vx ?? rand(520, 700)) * kb;
    c.vz = (opts.vz ?? rand(600, 760)) * Math.sqrt(kb);
    c.rot = 0;
    c.vr = rand(6, 11) * (Math.random() < 0.5 ? -1 : 1);
    c.bounces = opts.bounces ?? randInt(1, 2);
    c.height = enemy.height;
    c.width = enemy.width;
    c.flashColor = opts.flashColor || null;
    c.state = 'fly';
    c.timer = 0;
    c.coins = opts.coins ?? randInt(6, 9);
    c.fadeStart = 0.16;
    this.active.push(c);
    return c;
  }

  // Boss 降臨清場：全屏光波震飛（不觸發慢動作）
  spawnClearFling(game, enemy) {
    return this.spawnKnockback(game, enemy, {
      vx: rand(950, 1350),
      vz: rand(520, 760),
      bounces: 1,
      coins: enemy.def.kind === 'knight' ? 12 : randInt(5, 7),
      flashColor: '#ff7af0',
    });
  }

  spawnKnightFall(game, enemy) {
    if (this.active.length >= 36) return null;
    const c = this.pool.acquire();
    c.active = true;
    c.isCorpse = true;
    c.kind = 'knight';
    c.type = 'knight';
    c.x = enemy.x;
    c.groundY = enemy.footY;
    c.footY = enemy.footY;
    c.id = 1000000 - this.active.length;
    c.z = 16;
    c.vx = rand(120, 200);
    c.vz = rand(220, 320);
    c.rot = 0;
    c.vr = 0;
    c.height = enemy.height;
    c.width = enemy.width;
    c.timer = 0.95;
    c.coinRain = 24;
    c.coinTimer = 0;
    c.flashColor = null;
    c.state = 'knight';
    this.active.push(c);
    return c;
  }

  update(game, dt) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const c = this.active[i];
      if (c.weakTimer > 0) {
        c.weakTimer = Math.max(0, c.weakTimer - dt);
        if (c.weakTimer <= 0) c.weakElement = null;
      }
      if (c.kind === 'knight') {
        c.timer -= dt;
        c.x += c.vx * dt;
        if (c.z > 0 || c.vz > 0) {
          c.z = Math.max(0, c.z + c.vz * dt);
          c.vz -= 1600 * dt;
        }
        // 後仰倒地
        const targetRot = c.timer > 0.7 ? 0.25 : 1.28;
        c.rot += (targetRot - c.rot) * Math.min(1, dt * 10);
        c.coinTimer -= dt;
        if (c.coinTimer <= 0 && c.coinRain > 0) {
          c.coinTimer = 0.035;
          c.coinRain--;
          game.particles.spawnCoinRain(c.x + rand(-60, 60), c.groundY - c.height * rand(0.3, 0.8), 1, 30);
        }
        if (c.timer <= 0) {
          swapRemove(this.active, i);
          this.pool.release(c);
        }
        continue;
      }

      if (c.state === 'fly') {
        c.x += c.vx * dt;
        c.z += c.vz * dt;
        c.vz -= 1900 * dt;
        c.rot += c.vr * dt;
        if (c.z <= 0) {
          c.z = 0;
          if (c.bounces > 0 && Math.abs(c.vz) > 140) {
            c.bounces--;
            c.vz = Math.abs(c.vz) * 0.45;
            c.vx *= 0.55;
            c.vr *= 0.6;
            game.addShake(0.06);
            game.particles.spawnBurst(c.x, c.groundY, '#b9a8ff', 5, { speed: 140, size: 5, gravity: 300 });
          } else {
            c.state = 'dissolve';
            c.timer = c.fadeStart;
            c.vx = 0;
            c.vz = 0;
            c.vr = 0;
          }
        }
      } else if (c.state === 'dissolve') {
        c.timer -= dt;
        c.rot *= Math.max(0, 1 - 8 * dt);
        if (c.timer <= 0) {
          game.particles.spawnCoins(c.x, c.groundY - 30, c.coins);
          swapRemove(this.active, i);
          this.pool.release(c);
        }
      }
    }
  }

  renderOne(ctx, game, c) {
    if (c.kind === 'knight') {
      ctx.save();
      ctx.translate(c.x, c.groundY - c.z - c.height * 0.5);
      ctx.rotate(c.rot);
      ctx.translate(0, c.height * 0.5);
      drawKnightShape(ctx, { h: c.height, w: c.width, time: game.visualTime, stunned: true, windup: false });
      ctx.restore();
      return;
    }
    const fade = c.state === 'dissolve' ? clamp(c.timer / c.fadeStart, 0, 1) : 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(c.x, c.groundY);
    drawShadow(ctx, c.width * 0.42, 0.25 * fade);
    ctx.translate(0, -c.z - c.height * 0.5);
    ctx.rotate(c.rot);
    ctx.translate(0, c.height * 0.5);
    drawMobShape(ctx, c.type, {
      h: c.height,
      w: c.width,
      time: game.visualTime,
      potGone: c.potGone,
      pumpkinGone: c.pumpkinGone,
      flashColor: c.flashColor,
      flashAlpha: c.flashColor ? 0.35 : 0,
    });
    if (c.weakElement && c.weakTimer > 0) {
      drawWeakResidual(ctx, c.weakElement, c.height, c.width, game.visualTime, c.weakTimer / c.weakMax, c.id || 0);
    }
    ctx.restore();
  }
}
