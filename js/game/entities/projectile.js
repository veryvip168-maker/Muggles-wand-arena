// 敵方遠程彈道：二次貝茲曲線飛行
// - 終點 = 目標玩家護盾右側外緣邊界平面（player.x + R、護盾圓心高度）
//   飛行時長 = 呼叫端傳入的 flightDuration（與蓄力前搖合計 = T_react，從亮圈到抵達邊界精準可預期）
// - 進度以真實時間 matchTime 計算（頓幀／慢動作不拖慢）；t >= 1 才在邊界平面結算：
//   目標有護盾 → 邊界精準格擋；無護盾 → 邊界爆炸漏過扣結界能量（不再飛往玩家身體中心）
// - 頓幀幀不生成尾焰粒子（避免粒子池在凍結時於路徑上累積）
import { GAME_CONFIG } from '../../core/config.js';
import { Pool } from '../../core/pool.js';
import { hexToRgba, swapRemove } from '../../core/utils.js';
import { drawGlow } from '../render/placeholders.js';
import { getShieldBoundaryX, blockProjectileAtShield, blockVolleyFollowup } from '../systems/shields.js';
import { sound } from '../../audio/soundManager.js';

// 同批齊射格擋音高：Do → Re → Mi 逐發上升
const SHIELD_BLOCK_PITCH = [1, 587.33 / 523.25, 659.25 / 523.25];

export class ProjectileSystem {
  constructor() {
    this.active = [];
    this.pool = new Pool(
      () => ({}),
      (o) => { o.active = false; o.target = null; },
      40,
      120
    );
  }

  spawn(game, enemy, target, cfg) {
    const o = this.pool.acquire();
    o.active = true;
    o.target = target;
    o.fromX = enemy.x;
    o.fromY = enemy.footY - enemy.height * 0.66;
    // 終點＝護盾右側外緣邊界平面、護盾圓心高度
    o.toX = getShieldBoundaryX(target);
    o.toY = target.footY - target.height * 0.5;
    o.ctrlX = (o.fromX + o.toX) / 2;
    o.ctrlY = Math.min(o.fromY, o.toY) - (cfg.arc ?? 180);
    o.duration = Math.max(0.001, cfg.duration);
    o.spawnAt = game.matchTime;
    o.t = 0;
    o.color = cfg.color;
    o.size = cfg.size;
    o.kind = cfg.kind || 'knight';
    // 純視覺放大倍率：中怪 2 倍、Boss 3 倍（判定半徑/飛行/抵達時序與數值完全不變）
    o.visualScale = o.kind === 'boss' ? 3 : 2;
    o.volleyId = cfg.volleyId != null ? cfg.volleyId : null; // 中怪同步齊射批次編號（同批共用）
    o.trailTimer = 0;
    o.x = o.fromX;
    o.y = o.fromY;
    this.active.push(o);
    return o;
  }

  posAtT(p, t) {
    const tt = Math.min(1, Math.max(0, t));
    const u = 1 - tt;
    return {
      x: u * u * p.fromX + 2 * u * tt * p.ctrlX + tt * tt * p.toX,
      y: u * u * p.fromY + 2 * u * tt * p.ctrlY + tt * tt * p.toY,
    };
  }

  posAt(p) {
    return this.posAtT(p, p.t);
  }

  // realDt 僅用於尾焰節奏；主進度由真實時間 matchTime 決定（精準抵達邊界）
  update(realDt, game) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      const elapsed = game.matchTime - p.spawnAt;
      const tNew = Math.min(1, elapsed / p.duration);
      p.t = tNew;
      const pos = this.posAtT(p, tNew);

      // 抵達護盾邊界平面：格擋與漏過都在此刻、此地結算
      if (tNew >= 1) {
        const contact = { x: p.toX, y: p.toY };
        p.x = contact.x;
        p.y = contact.y;
        const target = p.target;
        if (target && p.volleyId != null && target.blockedVolleyId === p.volleyId) {
          // 同批次齊射已由第一發觸發格擋：其餘彈道也判定格擋成功（不額外消耗護盾、不漏傷）
          blockVolleyFollowup(game, contact);
          sound.play('shield_block', { pitch: this.shieldBlockPitch(game, p) });
        } else if (target && target.shield) {
          // 首發／單發：消耗護盾；若為齊射則記錄 blockedVolleyId 供同批其餘彈道使用
          blockProjectileAtShield(game, target, contact, { volleyId: p.volleyId });
          sound.play('shield_block', { pitch: this.shieldBlockPitch(game, p) });
        } else {
          this.resolveLeak(game, p, contact);
        }
        swapRemove(this.active, i);
        this.pool.release(p);
        continue;
      }

      p.x = pos.x;
      p.y = pos.y;
      if (!game.clock.frozen) {
        p.trailTimer -= realDt;
        if (p.trailTimer <= 0) {
          p.trailTimer = 0.035;
          const vs = p.visualScale || 1;
          game.particles.spawnTrail(pos.x, pos.y, p.color, p.size * 0.45 * vs);
        }
      }
    }
  }

  // 同批齊射格擋音高序列（Do → Re → Mi；Boss 單發固定 Do）
  shieldBlockPitch(game, p) {
    if (p.volleyId == null) return SHIELD_BLOCK_PITCH[0];
    let a = game.shieldVolleyAudio;
    if (!a || a.volleyId !== p.volleyId) {
      a = { volleyId: p.volleyId, count: 0 };
      game.shieldVolleyAudio = a;
    }
    const idx = a.count++;
    return SHIELD_BLOCK_PITCH[Math.min(idx, SHIELD_BLOCK_PITCH.length - 1)];
  }

  resolveLeak(game, p, pos) {
    game.barrier.damage(GAME_CONFIG.barrier.leakDamage, game, { x: pos.x, y: pos.y - 40 });
    game.particles.spawnBurst(pos.x, pos.y, p.color, 14, { speed: 240, size: 6 });
    sound.play('barrier_hit');
  }

  clearAll(game) {
    let count = 0;
    for (const p of this.active) {
      if (!p.active) continue;
      const pos = { x: p.x, y: p.y };
      game.particles.spawnBurst(pos.x, pos.y, '#ffffff', 8, { speed: 200, size: 5 });
      game.particles.spawnBurst(pos.x, pos.y, p.color, 6, { speed: 150, size: 5 });
      count++;
      this.pool.release(p);
    }
    this.active.length = 0;
    return count;
  }

  render(ctx, game) {
    for (const p of this.active) {
      const pos = { x: p.x || p.fromX, y: p.y || p.fromY };
      const vs = p.visualScale || 1; // 中怪 2 倍、Boss 3 倍（純視覺）
      ctx.save();
      drawGlow(ctx, p.color, pos.x, pos.y, p.size * 3.6 * vs, 0.8);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, p.size * 0.45 * vs, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 5 * vs;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, p.size * 0.8 * vs, 0, Math.PI * 2);
      ctx.stroke();
      if (p.kind === 'boss') {
        ctx.strokeStyle = hexToRgba('#ff9af5', 0.65);
        ctx.lineWidth = 3 * vs;
        const rr = p.size * 1.25 * vs + Math.sin(game.visualTime * 12) * 5 * vs;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, rr, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}