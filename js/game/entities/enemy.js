import { Entity } from './entity.js';
import { ENEMY_TYPES } from '../data/enemies.js';
import { MIN_LANE_GAP } from '../data/waves.js';
import { GAME_CONFIG } from '../../core/config.js';
import { computeCastTiming } from '../../core/timing.js';
import { rand, isVisibleX, clamp } from '../../core/utils.js';
import {
  drawShadow,
  drawGlow,
  drawLabel,
  drawMobShape,
  drawKnightShape,
  drawBossShape,
  drawEnemyHpBar,
} from '../render/placeholders.js';
import { drawWeakResidual } from '../render/effects.js';
import { sound } from '../../audio/soundManager.js';

export class Enemy extends Entity {
  constructor(type, x, footY, game, opts = {}) {
    super(x, footY);
    const def = ENEMY_TYPES[type];
    this.type = type;
    this.def = def;
    this.kind = def.kind;

    // 多人血量倍率只作用於中怪與 Boss；Boss 血量由 Spawner 依最後一波自動連動並以 opts.maxHp 覆寫
    const hpMul = (opts.maxHp == null && def.applyHpMul) ? (GAME_CONFIG.hpMultipliers[game.mode] ?? 1) : 1;
    this.maxHp = opts.maxHp != null ? Math.max(1, Math.round(opts.maxHp)) : Math.round(def.hp * hpMul);
    this.hp = this.maxHp;
    this.displayHp = this.maxHp; // 血條白色殘影
    this.height = def.height;
    this.width = def.width;

    // 步行速度：波次怪物由 Spawner 依設定公式以 opts.speed 覆寫（無速度抖動）
    const jitter = def.speedJitter || 0;
    this.speed = opts.speed != null
      ? opts.speed
      : def.speed * rand(1 - jitter, 1 + jitter) * GAME_CONFIG.monsterSpeedScale;
    this.stopX = def.kind === 'boss' ? GAME_CONFIG.stage.bossStopX : GAME_CONFIG.stage.monStopX;

    this.state = 'walk'; // walk / gnaw / stand / windup / stun
    this.afterStun = 'walk';
    this.stunTimer = 0;

    this.flashColor = '#ffffff';
    this.flashTimer = 0;
    this.breakFlash = 0;
    // 小怪純視覺受擊後仰回彈計時（0.15s 彈性回正；不影響實際 x 與移動）
    this.hitBackTimer = 0;
    this.hitBackMax = 0.15;
    // 屬性相剋持續弱點狀態：'fire' | 'lightning' | 'water' | null（直到死亡或遭錯誤屬性普通攻擊清除）
    this.weakState = null;
    // 是否已首次跨入可視線（x <= 1880）：只觸發一次電影風登場音（不影響任何座標或移動）
    this.enteredVisible = false;

    this.attackTimer = 0.5;
    this.attackAnim = 0;
    this.swayPhase = Math.random() * 6.28;
    this.animTimer = Math.random() * 3;

    this.potGone = false;
    this.pumpkinGone = false;
    // 空間扭曲現身動畫：0.35s 內 scale 0 → 1.12 → 1.0（Q 彈現身）
    this.spawnAnimMax = 0.35;
    this.spawnAnim = opts.spawnAnim ? this.spawnAnimMax : 0;
    // 哥布林掉鍋 / 南瓜怪掉南瓜：0.50s 延遲觸發（錯開命中瞬間音效）；走 realDt 不受頓幀影響
    this.pendingDropTimer = 0;
    this.pendingDropType = null; // 'pot' | 'pumpkin' | null

    // 遠程：Boss 使用自身 nextShotIn 計時；騎士的冷卻/蓄力/發射由 Spawner 中怪共享排程統一驅動（無單隻冷卻、無次數上限）
    this.nextShotIn = def.firstShotDelay || 0;
    this.windupTimer = 0;
    this.windupTarget = null;
    this.windupMax = def.windup || 1;

    // Boss 分層（Boss 實際血量與每管血量由 Spawner 覆寫；預設 4 管均分 maxHp）
    this.fireInterval = opts.fireInterval != null ? opts.fireInterval : (def.fireInterval || 0);
    // Boss 攻擊節奏共用公式：T_react / windup / flight / 防重疊冷却（中怪由 Spawner 共享排程持有）
    this.castTiming = def.kind === 'boss' ? computeCastTiming(this.fireInterval) : null;
    this.layers = opts.layers != null ? opts.layers : (def.layers || 0);
    this.layerHp = opts.layerHp != null
      ? opts.layerHp
      : (opts.maxHp != null && this.layers > 0 ? this.maxHp / this.layers : (def.layerHp || 0));
  }

  // 雙向螢幕可視範圍：x <= width - visibleMarginX 才視為進入畫面
  onScreen() {
    return isVisibleX(this.x);
  }

  beginWindup(game, windupTime) {
    this.state = 'windup';
    this.windupTimer = windupTime;
    this.windupMax = windupTime;
    const players = game.players;
    this.windupTarget = players.length ? players[Math.floor(Math.random() * players.length)] : null;
  }

  // 僅供 Boss 破防大硬直使用；騎士蓄力不可被打斷，不呼叫此方法
  cancelWindup() {
    if (this.state !== 'windup') return;
    this.windupTarget = null;
    this.windupTimer = 0;
    if (this.kind === 'boss') {
      this.state = 'stand';
      this.nextShotIn = Math.max(this.nextShotIn, 1.2);
    } else {
      this.state = this.x <= this.stopX ? 'gnaw' : 'walk';
    }
  }

  // flightDuration：彈道飛行時長（中怪由 Spawner 傳入 timing.flight；Boss 用自身 castTiming.flight）
  // volleyId：中怪同步齊射的批次編號（同批共享；Boss 不帶）
  fire(game, flightDuration, volleyId = null) {
    const def = this.def;
    const target = this.windupTarget;
    this.windupTarget = null;
    const flight = flightDuration != null
      ? flightDuration
      : (this.castTiming ? this.castTiming.flight : def.projectileTravel);
    if (target) {
      game.projectiles.spawn(game, this, target, {
        duration: flight,
        color: def.projectileColor,
        size: def.projectileSize,
        kind: def.kind,
        arc: def.kind === 'boss' ? 120 : 190,
        volleyId,
      });
      const muzzleScale = def.kind === 'boss' ? 3 : def.kind === 'knight' ? 2 : 1; // 純視覺：中怪 2 倍、Boss 3 倍
      game.particles.spawnBurst(this.x, this.footY - this.height * 0.72, def.projectileColor, 9, { speed: 200, size: 6 * muzzleScale });
    }
    // 攻擊音效：騎士重劍揮砍 / Boss 暗黑符文彈發射瞬間
    // 同批次齊射只播放 1 次（M2 多人模式防多幀疊音爆音）
    if (def.kind === 'knight' && volleyId !== this._lastKnightVolley) {
      this._lastKnightVolley = volleyId;
      sound.play('enemy_knight_attack');
    } else if (def.kind === 'boss') {
      sound.play('enemy_boss_attack');
    }
    if (def.kind === 'knight') {
      // 無次數上限、無單隻冷卻：後續排程由 Spawner 共享計時器管理（含防重疊）
      this.state = this.x <= this.stopX ? 'gnaw' : 'walk';
      this.windupTimer = 0;
    } else {
      // Boss 獨立週期（真實時間）：發射後等待 castTiming.nextWindupDelay（= max(interval - windup, flight + 0.8)）
      // 才開始下一輪前搖；杜絕連續兩發彈道在空中重疊
      this.nextShotIn = this.castTiming ? this.castTiming.nextWindupDelay : Math.max(0, (this.fireInterval || 0) - (def.windup || 0));
      this.state = 'stand';
    }
  }

  // dt = 遊戲時間（位移/啃咬/硬直/閃光，受頓幀凍結）；realDt = 真實時間（Boss 攻擊計時與蓄力，不受頓幀/慢動作影響）
  update(dt, realDt, game) {
    if (this.flashTimer > 0) this.flashTimer -= dt;
    if (this.hitBackTimer > 0) this.hitBackTimer = Math.max(0, this.hitBackTimer - dt);
    if (this.breakFlash > 0) this.breakFlash -= dt;
    if (this.attackAnim > 0) this.attackAnim -= dt;
    if (this.spawnAnim > 0) this.spawnAnim = Math.max(0, this.spawnAnim - dt);
    this.animTimer += dt;
    if (this.displayHp > this.hp) {
      this.displayHp = Math.max(this.hp, this.displayHp - this.maxHp * 0.55 * dt);
    }

    // 延遲掉裝備（哥布林掉鍋 / 南瓜怪掉南瓜）：0.50s 後以當前座標觸發
    // 若延遲期間怪物死亡 → 自動取消（屍體不會有憑空飛出的裝備）
    if (this.pendingDropTimer > 0) {
      this.pendingDropTimer -= realDt;
      if (!this.alive) {
        this.pendingDropTimer = 0;
        this.pendingDropType = null;
      } else if (this.pendingDropTimer <= 0 && this.pendingDropType) {
        const type = this.pendingDropType;
        this.pendingDropTimer = 0;
        this.pendingDropType = null;
        if (type === 'pot') {
          this.potGone = true;
          game.particles.spawnPot(this.x, this.footY - this.height, this.width);
          const topY = this.footY - this.height * 1.10;
          game.addShockwave(this.x, topY, '#dff3ff', this.height * 0.34, 0.3);
          game.particles.spawnBurst(this.x, topY - 10, '#ffffff', 7, { speed: 190, size: 6, glow: true, gravity: -60 });
          game.particles.spawnBurst(this.x, topY - 10, '#9fd8ff', 5, { speed: 140, size: 5, glow: true, gravity: -40 });
          game.addFloatingText('鍋飛了！', this.x, this.footY - this.height - 40, '#ffd27a', 26);
          sound.play('drop_pot');
        } else if (type === 'pumpkin') {
          this.pumpkinGone = true;
          game.particles.spawnPumpkin(this.x - this.width * 0.18, this.footY - this.height * 0.52, this.width);
          game.addFloatingText('南瓜飛了！', this.x, this.footY - this.height - 40, '#ffb347', 26);
          sound.play('drop_pumpkin');
        }
      }
    }

    // 硬直（騎士受擊硬直 / Boss 破防硬直）：計時吃 dt；期間攻擊計時暫停
    if (this.stunTimer > 0) {
      this.stunTimer -= dt;
      if (this.stunTimer <= 0) {
        this.state = this.afterStun;
        if (this.kind === 'boss') {
          this.state = 'stand';
          this.nextShotIn = Math.max(this.nextShotIn, 1.2);
        }
      }
      return;
    }

    switch (this.state) {
      case 'walk': {
        this.x -= this.speed * dt;
        // 行進夾緊：同軌前方怪貢獻 +MIN_LANE_GAP(130)，全場其他任何跑道前方怪貢獻 +120（領頭怪永遠明顯突出）
        let minX = -Infinity;
        for (const o of game.enemies) {
          if (o === this || !o.alive || o.dying) continue;
          if (o.x >= this.x) continue;
          if (o.lane === this.lane) {
            minX = Math.max(minX, o.x + MIN_LANE_GAP);
          } else {
            minX = Math.max(minX, o.x + 120);
          }
        }
        if (minX > -Infinity) {
          this.x = Math.max(this.x, minX);
        }
        if (this.x <= this.stopX) {
          this.x = this.stopX;
          if (this.kind === 'boss') {
            // Boss 駐足 stopX 後才開始計時（firstShotDelay → 預警 → 第一發）
            this.state = 'stand';
            this.nextShotIn = this.def.firstShotDelay;
          } else {
            this.state = 'gnaw';
            this.attackTimer = 0.45;
          }
        }
        // 中怪（騎士）移動期間不自行計時：攻擊排程完全由 Spawner 共享計時器驅動（真實時間）
        break;
      }
      case 'gnaw': {
        this.attackTimer -= dt;
        if (this.attackTimer <= 0) {
          this.attackTimer += GAME_CONFIG.barrier.gnawInterval;
          this.attackAnim = 0.25;
          game.barrier.damage(GAME_CONFIG.barrier.gnawDamage, game, {
            x: this.x - 40,
            y: this.footY - this.height * 0.5,
          });
        }
        break;
      }
      case 'stand': {
        // Boss：需在可視範圍內才計時；計時與預警走真實時間（頓幀/慢動作不拖慢）
        if (this.kind === 'boss' && this.onScreen()) {
          this.nextShotIn -= realDt;
          if (this.nextShotIn <= 0) {
            this.beginWindup(game, this.castTiming ? this.castTiming.windup : this.def.windup);
          }
        }
        break;
      }
      case 'windup': {
        if (this.kind === 'boss') {
          // Boss 蓄力走真實時間；普通攻擊不可打斷，僅破防大硬直會呼叫 cancelWindup
          this.windupTimer -= realDt;
          if (this.windupTimer <= 0) this.fire(game);
        }
        // 騎士蓄力由 Spawner.updateKnightShare 每幀更新 windupTimer 並準時呼叫 fire()
        break;
      }
      default:
        break;
    }
    // 普通小怪首次從畫面右側跨入可視線（x <= 1880）那一幀（位移後）觸發登場音
    // 騎士／Boss 維持各自原觸發時機（knight_spawn / boss_spawn）；不影響座標與移動
    if (!this.enteredVisible && this.onScreen()) {
      this.enteredVisible = true;
      if (this.kind === 'mob') sound.playEnter(this.type);
    }
  }

  render(ctx, game) {
    const t = game.visualTime;
    const def = this.def;
    const flashA = this.flashTimer > 0 ? Math.min(1, this.flashTimer / 0.07) : 0;
    const jx = flashA > 0 ? rand(-4, 4) : 0;
    const jy = flashA > 0 ? rand(-2, 2) : 0;

    if (def.kind === 'mob') {
      // 空間扭曲現身縮放：0 → 1.12 → 1.0（0.35s Q 彈現身）
      const spawnK = this.spawnAnim > 0 ? 1 - (this.spawnAnim / this.spawnAnimMax) : 1;
      const spawnScale = spawnK < 0.5 ? spawnK * 2 * 1.12 : 1.12 - (spawnK - 0.5) * 0.24;
      // 視覺受擊後仰：向後頓挫約 9px＋後仰約 8°（0.14rad），以帶輕微回彈的曲線於 0.15s 內回正；不改變 this.x
      const hbK = this.hitBackMax > 0 ? clamp(this.hitBackTimer / this.hitBackMax, 0, 1) : 0;
      const recoil = hbK > 0 ? hbK * Math.cos((1 - hbK) * Math.PI) : 0;
      const recoilX = 9 * recoil;
      const recoilRot = 0.14 * recoil;
      const swaySpeed = this.type === 'mummy' ? 2.4 : this.type === 'goblin' ? 4.2 : 3.0;
      // 持續弱點狀態：哥布林帶電期間高頻微幅視覺震動（不改 actual x）
      const weakActive = !!this.weakState;
      const weakShakeX = weakActive && this.weakState === 'lightning'
        ? Math.sin(t * 58 + this.id * 1.7) * 2.4
        : 0;
      ctx.save();
      ctx.translate(this.x + jx + recoilX + weakShakeX, this.footY + jy);
      drawShadow(ctx, Math.max(this.width * 0.42, this.height * 0.21), 0.36);
      const gnawLean = this.state === 'gnaw' && this.attackAnim > 0 ? -0.1 : 0;

      // 分品種走路變換（以腳底中心為軸心；與 hitBack / weakShake 無縫疊加）
      const swayT = this.animTimer * swaySpeed + this.swayPhase;
      let mobRot = 0;
      let mobScaleY = 1;
      let bob = 0;

      if (this.type === 'mummy') {
        // 木乃伊：±6° 左右搖擺 + 微幅上下起伏（繃帶怪蹣跚感）
        mobRot = Math.sin(swayT) * 0.105; // ±6° ≈ 0.105 rad
        bob = Math.sin(swayT) * 2.0;
      } else if (this.type === 'goblin' || this.type === 'pumpkin') {
        // 哥布林／南瓜：拋物線小跳步（向上 7px）+ 觸地瞬間 Y 壓扁 0.94
        const jumpRaw = Math.sin(swayT);                    // -1 → 1
        bob = -Math.abs(jumpRaw) * 7;                        // 0 → -7 → 0（向上為負）
        const squash = (jumpRaw < 0) ? Math.abs(jumpRaw) : 0; // 下降沿 >0
        mobScaleY = 1 - 0.06 * squash;                       // 觸地時 1.0 → 0.94
      } else {
        // 南瓜怪預設（同上但稍緩）
        bob = Math.sin(swayT) * 2.6;
      }

      ctx.translate(0, bob);
      ctx.rotate(mobRot + gnawLean + recoilRot);
      ctx.scale(spawnScale, spawnScale * mobScaleY);
      if (this.state === 'gnaw') ctx.translate(-4, 0);

      drawMobShape(ctx, this.type, {
        h: this.height,
        w: this.width,
        time: this.animTimer,
        potGone: this.potGone,
        pumpkinGone: this.pumpkinGone,
        bob: 0,
        flashColor: this.flashColor,
        flashAlpha: flashA,
      });
      ctx.restore();
      // 持續弱點狀態特效（常駐至死亡或遭錯誤屬性普通攻擊：火苗＋微煙／高頻電弧／白色水蒸氣）
      if (weakActive) {
        ctx.save();
        ctx.translate(this.x + weakShakeX, this.footY + jy);
        drawWeakResidual(ctx, this.weakState, this.height, this.width, t, 1, this.id || 0);
        ctx.restore();
      }
      // 普通小怪不顯示常駐名稱標籤（避免同屏文字重疊；僅中怪與 Boss 保留名稱／血條）
      return;
    }

    if (def.kind === 'knight') {
      // 空間扭曲現身縮放：0 → 1.12 → 1.0（0.35s Q 彈現身）
      const spawnK = this.spawnAnim > 0 ? 1 - (this.spawnAnim / this.spawnAnimMax) : 1;
      const spawnScale = spawnK < 0.5 ? spawnK * 2 * 1.12 : 1.12 - (spawnK - 0.5) * 0.24;
      const isStun = this.state === 'stun';
      // 沉重呼吸：用 ctx.scale(±2%) 取代像素級 bob，體現重甲厚重感
      const knightBreath = Math.sin(this.animTimer * 3 + this.swayPhase) * 0.02;
      ctx.save();
      ctx.translate(this.x + jx, this.footY + jy);
      drawShadow(ctx, Math.max(this.width * 0.42, this.height * 0.20), 0.38);
      if (this.state === 'gnaw' && this.attackAnim > 0) ctx.translate(-6, 0);
      ctx.scale(spawnScale * (1 - knightBreath), spawnScale * (1 + knightBreath));
      drawKnightShape(ctx, {
        h: this.height,
        w: this.width,
        time: t,
        bob: 0,
        flashColor: this.flashColor,
        flashAlpha: flashA,
        stunned: isStun,
        windup: this.state === 'windup',
      });
      ctx.restore();
      // 頭頂血條（白色殘影）+ 名稱
      ctx.save();
      const bx = this.x;
      const by = this.footY - this.height - 36;
      drawEnemyHpBar(ctx, bx, by, 130, 11, this.hp / this.maxHp, this.displayHp / this.maxHp);
      drawLabel(ctx, isStun ? `${def.name}（硬直）` : def.name, bx, by - 22, { color: isStun ? '#ffe27a' : '#c9d6ff', size: 20 });
      ctx.restore();
      return;
    }

    // Boss
    // 沉重呼吸：用 ctx.scale(±2%) 取代像素級 bob，體現巨像重量感
    const bossBreath = this.state === 'walk' ? Math.sin(this.animTimer * 2.2 + this.swayPhase) * 0.02 : 0;
    ctx.save();
    ctx.translate(this.x + jx, this.footY + jy);
    drawShadow(ctx, Math.max(this.width * 0.44, this.height * 0.20), 0.42);
    // 蓄力預警：胸口紅／金核心光球（純視覺半徑放大為原本 3 倍，判定與時序不變）
    if (this.state === 'windup') {
      const pulse = 0.65 + 0.35 * Math.sin(t * 16);
      const bossOrbScale = 3;
      drawGlow(ctx, '#ff4d4d', 0, -this.height * 0.52, this.width * 1.05 * pulse * bossOrbScale, 0.52);
      drawGlow(ctx, '#ffd23c', 0, -this.height * 0.52, this.width * 0.6 * pulse * bossOrbScale, 0.58);
      drawGlow(ctx, '#fff3c4', 0, -this.height * 0.52, this.width * 0.26 * pulse * bossOrbScale, 0.55);
    }
    ctx.scale(1 - bossBreath, 1 + bossBreath);
    drawBossShape(ctx, {
      h: this.height,
      w: this.width,
      time: t,
      bob: 0,
      flashColor: this.flashColor,
      flashAlpha: flashA,
      breakFlash: this.breakFlash > 0,
      stun: this.stunTimer > 0,
    });
    ctx.restore();
  }
}