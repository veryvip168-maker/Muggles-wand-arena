// 對局總控：狀態機、更新順序、勝負與演出計時
import { GAME_CONFIG } from '../core/config.js';
import { Clock } from '../core/clock.js';
import { STATE } from '../core/state.js';
import { pick, rand, swapRemove, clamp } from '../core/utils.js';
import { CHARACTERS } from './data/characters.js';
import { Player } from './entities/player.js';
import { ProjectileSystem } from './entities/projectile.js';
import { ParticleSystem } from './entities/particle.js';
import { CorpseSystem } from './entities/corpse.js';
import { resetEntityIds } from './entities/entity.js';
import { Barrier } from './systems/barrier.js';
import { Spawner } from './systems/spawner.js';
import {
  handleAction as performAction,
  resolvePendingCast,
  updateAttackShot,
  resolveAttackImpact,
  beginUltimateSequence,
  updateUltimateSequence,
} from './systems/skills.js';
import { resetShieldSeq, updateShields } from './systems/shields.js';
import { computeSettlement } from './systems/settlement.js';
import { loadSettings, clampSettings } from '../core/settings.js';
import { spellFireballPos } from './render/effects.js';
import { sound } from '../audio/soundManager.js';

export class Game {
  constructor() {
    this.handlers = {};
    this.state = STATE.TITLE;
    this.mode = 1;
    this.visualTime = 0;
    this.clock = new Clock();
    this.reset(1, loadSettings());
  }

  setHandlers(h) {
    this.handlers = h || {};
  }

  notifyState() {
    if (this.handlers && this.handlers.onStateChange) this.handlers.onStateChange(this.state);
  }

  reset(mode = 1, settings = null) {
    this.mode = mode;
    // 單局設定快照（波數、步行時間、中怪間隔、Boss 血量倍數等）
    this.settings = clampSettings(settings || loadSettings());
    this.clock = new Clock();
    resetEntityIds();
    resetShieldSeq();
    this.visualTime = 0;
    this.matchTime = 0; // 對局時間軸（真實時間，不受頓幀/慢動作影響；暫停時停止；本局已用時間）

    this.players = [];
    this.enemies = [];
    this.projectiles = new ProjectileSystem();
    this.particles = new ParticleSystem();
    this.corpses = new CorpseSystem();
    this.pendingCasts = [];
    this.ultPending = [];
    this.ultQueue = null;         // 大招「元素審判」由左至右順序連環處決排程
    this.ultEvents = [];          // 大招單目標分拍事件（0.08s 水柱 / 0.16s 天雷＋文字＋壓軸）
    this.ultField = null;         // 暗紫星光魔法領域地面光暈（active → afterglow 0.65s 淡出）
    this.shieldVolleyAudio = null; // 同批齊射格擋音高 Do→Re→Mi 的音序狀態
    sound.unduckBgm(0.15);        // 新局／回標題時解除任何殘留 BGM Ducking
    sound.stopWeakLoops(0.15);    // 新局／回標題時停止殘留弱點環境音
    this.beams = [];
    this.shockwaves = [];
    this.shieldBlocks = []; // 護盾邊界格擋回饋（碰撞點雙層光環，真實時間短命特效）
    this.spellFx = [];      // 三系普攻飛行彈道／雷雲＋命中演出（真實時間推進；命中幀結算傷害）

    this.barrier = new Barrier(GAME_CONFIG.barrier);
    this.spawner = new Spawner(this, this.settings);

    this.boss = null;
    this.bossDefeated = false;
    this.bossDeathTimer = 0;
    this.deathFxTimer = 0;
    this.bossDeathPos = null;
    this.finishing = false;
    this.victoryBy = null;
    this.over = false;

    this.cutIn = null;
    this.screenFlash = null;
    this.shakeTrauma = 0;
    this.banner = null;
    this.stats = { kills: 0, ults: 0, lv3: 0 };

    // 1 人模式：元素法師單人居中於左側高台
    const character = CHARACTERS.dad;
    const positions = GAME_CONFIG.playerPositions[mode] || GAME_CONFIG.playerPositions[1];
    this.players.push(new Player(character, positions[0], 0));
    this.dad = this.players[0];
  }

  // ───────────── 對外控制 ─────────────

  // 每局開始時讀取最新設定（暫停中修改的設定於下一局生效）
  startRun(mode = 1, settings = null) {
    this.reset(mode, settings || loadSettings());
    this.state = STATE.PLAYING;
    this.notifyState();
  }

  restart() {
    this.startRun(this.mode);
  }

  toTitle() {
    this.reset(1, loadSettings());
    this.state = STATE.TITLE;
    this.notifyState();
  }

  togglePause() {
    if (this.state === STATE.PLAYING) {
      this.state = STATE.PAUSED;
      this.notifyState();
    } else if (this.state === STATE.PAUSED) {
      this.state = STATE.PLAYING;
      this.notifyState();
    }
  }

  handleAction(playerTag, action) {
    if (this.state !== STATE.PLAYING) return;
    if (this.bossDeathTimer > 0 || this.finishing) return;
    const p = this.players[0];
    if (!p) return;
    performAction(this, p, action);
  }

  // ───────────── 供系統呼叫的輔助 ─────────────

  addShake(amount) {
    this.shakeTrauma = clamp(this.shakeTrauma + amount, 0, 1);
  }

  showBanner(text, color = '#ffffff', duration = 1.8) {
    this.banner = { text, color, timer: duration, max: duration };
  }

  flashScreen(color, duration = 0.35, alpha = 0.55) {
    this.screenFlash = { color, timer: duration, max: duration, alpha };
  }

  addFloatingText(text, x, y, color = '#ffffff', size = 28, opts = null) {
    this.particles.spawnText(x, y, text, color, size, opts);
  }

  addShockwave(x, y, color, maxR = 400, life = 0.6) {
    this.shockwaves.push({ x, y, color, maxR, life, maxLife: life });
  }

  addShieldBlock(x, y, scale = 1) {
    this.shieldBlocks.push({ x, y, timer: 0.38, max: 0.38, scale });
  }

  addBeam(x1, y1, x2, y2, color, width = 6, life = 0.16, opts = {}) {
    this.beams.push({ x1, y1, x2, y2, color, width, life, maxLife: life, ...opts });
  }

  addSpellFx(fx) {
    this.spellFx.push(fx);
    return fx;
  }

  pickRandomPlayer() {
    return pick(this.players);
  }

  fieldMobCount() {
    let n = 0;
    for (const e of this.enemies) {
      if (e.alive && e.kind !== 'boss') n++;
    }
    return n;
  }

  onEnemyKilled() {
    this.stats.kills++;
  }

  onBossKilled(enemy) {
    this.bossDefeated = true;
    this.finishing = true;
    this.bossDeathTimer = 1.7;
    this.deathFxTimer = 0;
    this.bossDeathPos = { x: enemy.x, y: enemy.footY - enemy.height * 0.5 };
    this.pendingCasts.length = 0;
    this.ultPending.length = 0;
    this.ultQueue = null;
    this.finishUltimateField(); // 大招中途擊殺 Boss：該擊即為最後一擊，啟動餘韻淡出
    sound.play('boss_die'); // 1.7s 死亡煙火演出第一幀的 Boss 崩解音效
    this.addShake(1.0);
    this.clock.addHitstop(0.1, GAME_CONFIG.hitstop.cap);
    this.flashScreen('#ffffff', 0.5, 0.65);
    this.projectiles.clearAll(this);
    this.particles.spawnBurst(enemy.x, enemy.footY - enemy.height * 0.5, '#ff7af0', 44, { speed: 760, size: 10 });
  }

  startUltimate(player) {
    this.stats.ults++;
    // 第一幕：BGM 避讓至 20%（0.15s），Cut-in 期間維持低音量直到大招與餘韻結束
    sound.duckBgm(0.15);
    sound.play('ult_cutin');
    // 大招 Cut-in：真實時間 0.8s，期間時間減速至 0.15x
    this.clock.addSlowmo(GAME_CONFIG.ultimate.cutInTime, GAME_CONFIG.ultimate.slowmoScale);
    this.cutIn = {
      timer: GAME_CONFIG.ultimate.cutInTime,
      max: GAME_CONFIG.ultimate.cutInTime,
      player,
      char: player.character,
    };
    this.ultPending.push({ player, timer: GAME_CONFIG.ultimate.resolveTime });
  }

  // ── 大招地面魔法領域與分拍事件排程（皆以真實時間推進，頓幀幀照常）──
  addUltEvent(delay, fn) {
    this.ultEvents.push({ timer: Math.max(0, delay), fn });
  }

  beginUltimateField() {
    this.ultField = {
      phase: 'active',
      elapsed: 0,
      timer: 0,
      hold: 0.90, // 最後一擊 ultimateStrike 演出 0.90s
      fade: 0.65, // 收尾餘韻淡出 0.65s
    };
  }

  finishUltimateField() {
    const f = this.ultField;
    if (!f || f.phase !== 'active') return;
    f.phase = 'afterglow';
    f.timer = f.hold + f.fade;
  }

  updateUltimateField(realDt) {
    const f = this.ultField;
    if (!f) return;
    f.elapsed += realDt;
    if (f.phase === 'afterglow') {
      f.timer -= realDt;
      if (f.timer <= 0) {
        this.ultField = null;
        sound.unduckBgm(0.6); // 餘韻完全結束後 BGM 平順恢復原音量（0.60s）
      }
    }
  }

  updateUltimateEvents(realDt) {
    for (let i = this.ultEvents.length - 1; i >= 0; i--) {
      const ev = this.ultEvents[i];
      ev.timer -= realDt;
      if (ev.timer <= 0) {
        swapRemove(this.ultEvents, i);
        try {
          ev.fn();
        } catch (err) {
          /* 忽略單一事件錯誤 */
        }
      }
    }
  }

  // ───────────── 更新 ─────────────

  update(realDt) {
    if (this.state === STATE.PAUSED) return;
    this.visualTime += realDt;

    if (this.state === STATE.PLAYING) {
      this.updatePlaying(realDt);
    } else if (this.state === STATE.SETTLEMENT) {
      const d = realDt * 0.6;
      this.updateDecays(d);
      this.particles.update(d);
      this.updateShockwaves(d);
    }
  }

  updateDecays(realDt) {
    if (this.shakeTrauma > 0) {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - GAME_CONFIG.shake.decay * realDt);
    }
    if (this.banner) {
      this.banner.timer -= realDt;
      if (this.banner.timer <= 0) this.banner = null;
    }
    if (this.screenFlash) {
      this.screenFlash.timer -= realDt;
      if (this.screenFlash.timer <= 0) this.screenFlash = null;
    }
    if (this.cutIn) {
      this.cutIn.timer -= realDt;
      if (this.cutIn.timer <= 0) this.cutIn = null;
    }
    for (let i = this.shieldBlocks.length - 1; i >= 0; i--) {
      const b = this.shieldBlocks[i];
      b.timer -= realDt;
      if (b.timer <= 0) swapRemove(this.shieldBlocks, i);
    }
    // updateSpellFx 於 updateRealTimers（clock.step 之前）執行，頓幀幀也照常推進並結算真實命中
    this.updateSpellFx(realDt);
    this.updateBeams(realDt); // 大招光束強光走真實時間
  }

  // 三系普攻飛行彈道／雷雲＋命中演出（真實時間，dt<=0 早退前仍執行）：
  //   飛行 0.50s：每幀追蹤目標、半途目標陣亡則智慧轉火（平滑重新對齊），全場無目標則飛往原座標空爆／消散
  //   到點（真實命中幀）：依施放順序逐發結算傷害／硬直／頓幀；同幀多發 maxHitstop 彙總後僅呼叫一次 addHitstop
  updateSpellFx(realDt) {
    const list = this.spellFx;
    if (!list.length) return;
    const arrived = [];
    for (let i = 0; i < list.length; i++) {
      const fx = list[i];
      fx.t += realDt;
      if (fx.kind === 'attack') {
        updateAttackShot(this, fx, realDt);
        if (fx.type === 'fireball' && fx.t < fx.duration) {
          // 火球長尾焰火星：0.016s 間隔保護粒子池
          fx.trailTimer -= realDt;
          if (fx.trailTimer <= 0) {
            fx.trailTimer = 0.016;
            const pos = spellFireballPos(fx);
            for (let s = 0; s < 2; s++) {
              this.particles.spawn({
                x: pos.x + rand(-10, 10),
                y: pos.y + rand(-10, 10),
                vx: rand(-70, 70),
                vy: rand(-70, 35),
                gravity: 90,
                drag: 2.0,
                life: rand(0.18, 0.36),
                size: rand(4, 9),
                color: s === 0 ? (Math.random() < 0.5 ? fx.color : '#ff3b1f') : fx.glow,
                shape: 'circle',
                glow: true,
                fade: true,
              });
            }
          }
        }
      }
      if (fx.t >= fx.duration) {
        fx.done = true;
        if (fx.kind === 'attack') arrived.push(fx);
      }
    }

    // 依陣列（發射）順序結算本幀到點彈道，避免同幀多發造成官方連擊順序錯亂
    let maxHitstop = 0;
    for (const fx of arrived) {
      const res = resolveAttackImpact(this, fx);
      if (res && res.hitstop > maxHitstop) maxHitstop = res.hitstop;
    }

    // 移除到期／已結算的 FX（resolveAttackImpact 新生成的命中演出不會被標記 done）
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].done) swapRemove(list, i);
    }

    if (maxHitstop > 0) {
      this.clock.addHitstop(maxHitstop * GAME_CONFIG.hitstop.scale, GAME_CONFIG.hitstop.cap);
    }
  }

  updateRealTimers(realDt) {
    this.updateDecays(realDt);
    // 大招單目標分拍事件（水柱 0.08s / 天雷＋數字＋壓軸 0.16s）與地面領域光暈
    this.updateUltimateEvents(realDt);
    this.updateUltimateField(realDt);
    for (let i = this.ultPending.length - 1; i >= 0; i--) {
      const u = this.ultPending[i];
      u.timer -= realDt;
      if (u.timer <= 0) {
        swapRemove(this.ultPending, i);
        // Cut-in 0.8s 結束第一幀：立即清彈幕、收集可視敵人並啟動順序連環排程
        beginUltimateSequence(this, u.player);
      }
    }
    // 大招順序引爆排程（真實時間推進；頓幀幀也照常前進；回合結束或 Boss 死亡即清空）
    updateUltimateSequence(this, realDt);
    // 三系持續弱點環境音：掃描場上存活、可視且帶弱點小怪，同系最多 1 聲道平滑開關
    sound.updateWeakLoops(this, realDt);
  }

  updatePlaying(realDt) {
    this.updateRealTimers(realDt);
    this.matchTime += realDt; // 對局時間軸走真實時間，不被頓幀拖慢

    const dt = this.clock.step(realDt);
    this.clock.gameTime += dt;

    // Boss 死亡煙火演出：只推進特效
    if (this.bossDeathTimer > 0) {
      this.updateBossDeathFx(realDt);
      this.particles.update(dt);
      this.corpses.update(this, dt);
      this.updateShockwaves(dt);
      if (this.bossDeathTimer <= 0) this.finishVictory('boss');
      return;
    }

    // ── 以真實/對局時間推進的系統（頓幀期間照常運作）──
    for (const p of this.players) {
      if (p.gcdRemaining > 0) p.gcdRemaining = Math.max(0, p.gcdRemaining - realDt);
      if (p.castPose) {
        p.castPose.timer -= realDt;
        if (p.castPose.timer <= 0) p.castPose = null;
      }
      // 三段式揮杖儀式動作（0.80s，真實時間；頓幀不凍結、不影響 0.50s 發射判定）
      if (p.swing) {
        p.swing.t += realDt;
        if (p.swing.t >= p.swing.duration) p.swing = null;
      }
      // 防禦定格姿勢（dad_guard 0.38s；揮杖可立即打斷）
      if (p.guardTimer > 0) p.guardTimer = Math.max(0, p.guardTimer - realDt);
      if (p.deniedTimer > 0) p.deniedTimer -= realDt;
      // 受擊後仰動畫（0.35s；realDt 驅動，頓幀不凍結；操作零卡頓）
      if (p.hurtAnimTimer > 0) p.hurtAnimTimer = Math.max(0, p.hurtAnimTimer - realDt);
      // 出招衝刺彈性（0.18s；realDt 驅動）
      if (p.dashTimer > 0) p.dashTimer = Math.max(0, p.dashTimer - realDt);
      updateShields(this, p, realDt);
    }

    // 待結算施法（前搖 0.50s 結束僅發射彈道；依施放順序推進出手連擊序列）
    while (this.pendingCasts.length && this.matchTime >= this.pendingCasts[0].resolveAt) {
      const c = this.pendingCasts.shift();
      resolvePendingCast(this, c);
    }

    // 波次 / Boss 登場清場（對局時間軸）
    this.spawner.update(realDt, this);
    // 結界過載修復倒數（真實時間）
    this.barrier.update(realDt, this);

    // 敵人更新（倒序，避免擊殺時改動陣列）：
    // dt → 位移/啃咬/硬直/受擊閃光；realDt → Boss 攻擊計時與蓄力（真實時間，頓幀凍結幀也照常推進）
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.alive) e.update(dt, realDt, this);
    }

    // 敵方彈道：進度與抵達護盾邊界結算走真實時間（頓幀凍結幀照常推進與結算）
    this.projectiles.update(realDt, this);

    // 頓幀凍結幀：以下動作層（屍體/粒子等）暫停
    if (dt <= 0) return;

    // 屍體、粒子、衝擊波（光束與 spellFx 在 updateRealTimers 以真實時間更新，頓幀幀亦推進）
    this.corpses.update(this, dt);
    this.particles.update(dt);
    this.updateShockwaves(dt);

    // 清理死亡敵人
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (!this.enemies[i].alive) swapRemove(this.enemies, i);
    }
  }

  updateBossDeathFx(realDt) {
    this.bossDeathTimer -= realDt;
    this.deathFxTimer -= realDt;
    if (this.deathFxTimer <= 0 && this.bossDeathPos) {
      this.deathFxTimer = 0.12;
      const colors = ['#ff4df0', '#ffd23c', '#7fe3ff', '#ff7a4a', '#b06cff', '#ffffff'];
      this.particles.spawnFireworkBurst(
        this.bossDeathPos.x + rand(-170, 170),
        this.bossDeathPos.y + rand(-230, 180),
        colors
      );
      this.addShake(0.18);
    }
  }

  updateBeams(dt) {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.life <= 0) swapRemove(this.beams, i);
    }
  }

  updateShockwaves(dt) {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life -= dt;
      if (s.life <= 0) swapRemove(this.shockwaves, i);
    }
  }

  finishVictory(method = 'boss') {
    if (this.over) return;
    this.over = true;
    this.victoryBy = method;
    this.state = STATE.SETTLEMENT;
    this.cutIn = null;
    this.ultQueue = null;
    this.ultPending.length = 0;
    this.ultField = null;
    this.ultEvents.length = 0;
    sound.stopWeakLoops(0.15);
    sound.play('victory');
    sound.fadeOutBgm(1.2); // fadeOutBgm 會同時解除 Ducking，下一局以正常音量開始
    const data = computeSettlement(this);
    if (this.handlers.onSettlement) this.handlers.onSettlement(data);
    this.notifyState();
  }
}