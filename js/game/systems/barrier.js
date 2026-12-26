import { GAME_CONFIG } from '../../core/config.js';
import { clamp } from '../../core/utils.js';
import { sound } from '../../audio/soundManager.js';

// 守護水晶結界（方案 A：無挫敗保底）
export class Barrier {
  constructor(cfg) {
    this.cfg = cfg;
    this.max = cfg.max;
    this.energy = cfg.max;
    this.overload = false;
    this.repairRemaining = 0;
    this.hitFlash = 0;
    this.wallFlash = 0;
  }

  damage(amount, game, pos) {
    // 過載修復期間：能量鎖 0，不重置 5 秒計時
    if (this.overload) return;
    const amt = Math.round(amount);
    this.energy = clamp(this.energy - amt, 0, this.max);
    this.hitFlash = 0.25;
    this.wallFlash = 0.3;
    if (game) {
      game.addShake(amt >= GAME_CONFIG.barrier.leakDamage ? 0.3 : 0.1);
      const tx = pos && pos.x != null ? pos.x : GAME_CONFIG.stage.crystalX;
      const ty = pos && pos.y != null ? pos.y : GAME_CONFIG.stage.crystalBaseY - 150;
      game.addFloatingText(`-${amt}`, tx, ty, '#ff6b6b', amt >= 20 ? 32 : 22);
      // 統一受擊視聽反饋入口（遠程彈道漏過 / 近戰啃咬 / 未來 M2 任何扣血路徑，自動受益）
      sound.play('player_hurt', { minInterval: 250 });
      if (game.players) {
        for (const pl of game.players) {
          if (pl.hurtAnimMax != null) pl.hurtAnimTimer = pl.hurtAnimMax;
        }
      }
    }
    if (this.energy <= 0) {
      this.overload = true;
      this.repairRemaining = this.cfg.repairTime;
      sound.play('barrier_overload');
      if (game) {
        game.showBanner('結界過載！大招鎖定中，5 秒後自動修復', '#ff8a5c', 2.2);
        game.addShake(0.6);
        game.flashScreen('#ff5c5c', 0.35, 0.35);
      }
    }
  }

  update(dt, game) {
    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt);
    if (this.wallFlash > 0) this.wallFlash = Math.max(0, this.wallFlash - dt);
    if (this.overload) {
      this.repairRemaining -= dt;
      if (this.repairRemaining <= 0) {
        this.overload = false;
        this.repairRemaining = 0;
        this.energy = clamp(this.cfg.repairRestore, 0, this.max);
        if (game) {
          game.showBanner('結界修復完成！能量恢復至 50%', '#7fe3ff', 1.8);
          game.addShockwave(GAME_CONFIG.stage.crystalX, GAME_CONFIG.stage.crystalBaseY - 150, '#7fe3ff', 340, 0.55);
        }
      }
    }
  }

  get stars() {
    if (this.energy >= this.cfg.stars3) return 3;
    if (this.energy >= this.cfg.stars2) return 2;
    return 1;
  }
}