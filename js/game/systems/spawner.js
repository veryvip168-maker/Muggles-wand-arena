// 波次佇列、場上上限、Boss 登場清場、中怪共享攻擊排程
// 波次推進：純清場驅動（沒有時間軸強制推進、沒有固定總時長截止）
//   一波的所有怪物都已刷出（佇列空）且場上存活敵人為 0 → 經過 clearAdvanceDelay（1.5s）提示
//   → 進入下一波；清完設定的最後一波 → 1.5s「波次清空！Boss 即將降臨！」→ 召喚 Boss；擊殺 Boss 即勝利。
// 波次內容：由 settings 透過 buildWavePlan 動態生成（3～15 波）；
//   步行時間 T_wave(N) = T_base × (1 + k × ln N)，速度 = 1468 / T_wave(N)，關閉速度抖動；
//   空間扭曲現身：出生點鎖定在法術射程內 SAFE_SPAWN_X(=attackRangeX-60) ±30px，開波先鋒直接現身鋪滿軌道，
//   其餘排隊怪物在軌道有空位時自動補位（右側安全空位 ≥160px）。
import { ENEMY_TYPES } from '../data/enemies.js';
import {
  SMALL_TYPES,
  buildWavePlan,
  computeBossStats,
  computeBossFireInterval,
  walkTimeFor,
  speedForWalkTime,
  midInterleavePositions,
  SPEED_VARIATION,
  ATTACK_RANGE_X,
  SAFE_SPAWN_X,
  SPAWN_JITTER,
  SPAWN_BACKOFF_DISTANCE,
} from '../data/waves.js';
import { Enemy } from '../entities/enemy.js';
import { GAME_CONFIG } from '../../core/config.js';
import { computeCastTiming } from '../../core/timing.js';
import { rand } from '../../core/utils.js';
import { sound } from '../../audio/soundManager.js';

const PIONEER_COUNT = 4; // 開波先鋒鋪滿 4 條軌道

export class Spawner {
  constructor(game, settings) {
    this.game = game;
    this.settings = { ...settings };
    this.clearAdvanceDelay = GAME_CONFIG.pacing.clearAdvanceDelay ?? 1.5;

    this.plan = buildWavePlan(this.settings);
    this.totalWaves = this.plan.length;
    this.nextWaveIndex = 0;      // 下一個待觸發的波次索引
    this.currentWaveIndex = -1;  // 最後已觸發的波次索引（-1 = 尚未開始）
    this.queue = [];             // 待補位刷出項目 { type, lane, speed }
    this.pioneerSpawned = false; // 當前波先鋒是否已現身
    this.bossSpawned = false;
    this.advanceTimer = -1;      // -1 = 未啟動；否則為「清場過場」結束時刻
    this.laneCounter = 0;
    this.smallTypeCursor = 0;    // 小怪種類跨波全域循環游標
    this.knightSpawnSoundPending = false; // 同批多隻騎士只在首位刷出時響一次 knight_spawn
    this.backfillGrace = 0; // 開波補位冷卻（1.0s）；期間暫停右側排隊補位，防止先鋒左錯步誤觸發
    this.backfillDelay = 0; // 死亡後補位緩衝計時（0.5s）：擊殺瞬間刷新，期間暫停任何補位，留出擊飛消散視覺
    this.prevAliveCount = 0; // 上一幀場上存活怪物數（偵測死亡的基準）

    // 由設定推導的動態戰鬥數值
    this.midCastInterval = this.settings.midCastInterval;
    this.bossFireInterval = computeBossFireInterval(this.midCastInterval);
    // 中怪共享排程的前搖／飛行／防重疊排程（Boss 於建立實例時以自身間隔計算）
    this.knightTiming = computeCastTiming(this.midCastInterval);
    const bossStats = computeBossStats(this.settings);
    this.bossTotalHp = bossStats.maxHp;
    this.bossLayers = bossStats.layers;
    this.bossLayerHp = bossStats.layerHp;

    // 中怪（重裝魔法騎士）全域共享攻擊排程（真實時間 matchTime）
    // 每輪由「所有存活且可視」的騎士同步蓄力齊射（volley）；同批彈道共用 volleyId
    this.knightShare = {
      active: false,        // 是否已觀測到首位可視中怪並啟動排程
      nextWindupAt: null,   // 下一輪開始蓄力的 matchTime
      volleySeq: 0,         // 齊射批次編號（遞增）
      volley: null,         // 當前齊射：{ id, knights: [...], endsAt } | null
    };
  }

  // 供 HUD 顯示目前階段（例：「第 2 / 5 波」、「BOSS 戰」）
  get phaseLabel() {
    if (this.bossSpawned) return 'BOSS 戰';
    if (this.currentWaveIndex >= 0 && this.plan[this.currentWaveIndex]) {
      return `第 ${this.currentWaveIndex + 1} / ${this.totalWaves} 波`;
    }
    return '準備中';
  }

  update(dt, game) {
    const t = game.matchTime;
    // 開波補位冷卻遞減（真實時間；頓幀期間不補位）
    if (this.backfillGrace > 0) {
      this.backfillGrace = Math.max(0, this.backfillGrace - dt);
    }
    // 死亡後補位緩衝遞減（0.5s；擊殺瞬間刷新，期間暫停補位，留出擊飛消散視覺）
    if (this.backfillDelay > 0) {
      this.backfillDelay = Math.max(0, this.backfillDelay - dt);
    }

    // 0. 開局觸發第 1 波
    if (this.currentWaveIndex < 0 && !this.bossSpawned) {
      this.triggerWave(game, t);
    }

    // 1. 開波先鋒：直接現身鋪滿軌道（第 1 波 3 隻、第 2 波起 4 隻）
    if (!this.pioneerSpawned && this.currentWaveIndex >= 0) {
      this.spawnPioneers(game);
    }

    // 1.5 死亡偵測：場上存活怪物數較上一幀減少（有怪物被打掉）時，刷新 0.5s 擊飛消散緩衝
    //     （連續擊殺每次都會重置計時 → 每擊必有完整 0.5s 視覺緩衝，補位在緩衝結束後才執行）
    const aliveNow = game.fieldMobCount();
    if (aliveNow < this.prevAliveCount) {
      this.backfillDelay = 0.5;
    }
    this.prevAliveCount = aliveNow;

    // 2. 右側安全空位補位：排隊怪物在軌道有空位時自動現身
    this.processBackfill(game);

    // 3. 中怪全域共享攻擊排程（真實時間；頓幀期間照常運作）
    this.updateKnightShare(game);

    // 4. 純清場推進：1.5s 過場後進下一波 / 召喚 Boss
    if (this.bossSpawned || game.bossDefeated) return;
    if (this.advanceTimer >= 0) {
      if (t >= this.advanceTimer) {
        this.advanceTimer = -1;
        if (this.nextWaveIndex < this.plan.length) {
          this.triggerWave(game, t);
        } else {
          this.spawnBoss(game);
        }
      }
    } else if (this.currentWaveIndex >= 0 && this.queue.length === 0 && game.fieldMobCount() === 0) {
      const nextIsBoss = this.nextWaveIndex >= this.plan.length;
      this.advanceTimer = t + this.clearAdvanceDelay;
      game.showBanner(
        nextIsBoss ? '波次清空！Boss 即將降臨！' : '波次清空！下一波來襲！',
        '#9fe8ff',
        1.5
      );
    }
  }

  triggerWave(game, triggerTime) {
    const wave = this.plan[this.nextWaveIndex];
    if (!wave) return;
    this.currentWaveIndex = this.nextWaveIndex;
    this.nextWaveIndex++;
    this.advanceTimer = -1;
    this.pioneerSpawned = false;
    // 開波重置：歸零死亡後補位緩衝、同步上一幀存活數基準（不影響開波先鋒與波次過關判定）
    this.backfillDelay = 0;
    this.prevAliveCount = game.fieldMobCount();
    this.queueWave(wave, triggerTime);
    sound.play('wave_start');
  }

  queueWave(wave, triggerTime) {
    const game = this.game;
    const laneCount = GAME_CONFIG.stage.lanes.length || 1;
    const k = this.settings.walkGrowthK;
    const mul = (GAME_CONFIG.spawnCountMul[game.mode] ?? 1) * (GAME_CONFIG.spawnDensity || 1);
    const n = wave.index;

    // ── 小怪：種類循環分配、同波統一公式速度、關閉速度抖動 ──
    const smallActual = wave.smallCount > 0 ? Math.max(1, Math.round(wave.smallCount * mul)) : 0;
    const T_small = walkTimeFor(this.settings.smallWalkBase, k, n);
    const speedSmall = speedForWalkTime(T_small);

    // ── 中怪（重裝魔法騎士）：第 3 波起登場 ──
    const midActual = wave.midCount > 0 ? Math.max(1, Math.round(wave.midCount * mul)) : 0;
    this.knightSpawnSoundPending = midActual > 0;
    const T_mid = walkTimeFor(this.settings.midWalkBase, k, n);
    const speedMid = speedForWalkTime(T_mid);

    // 計算先鋒數量：第 1 波 3 隻、第 2 波起 4 隻
    const pioneerCount = Math.min(PIONEER_COUNT, smallActual);
    // 先鋒之後的小怪數量（排在隊列中後段）
    const remainingSmall = smallActual - pioneerCount;

    // 先建先鋒（全小怪）
    this.pioneerQueue = [];
    for (let i = 0; i < pioneerCount; i++) {
      const type = SMALL_TYPES[this.smallTypeCursor % SMALL_TYPES.length];
      this.smallTypeCursor++;
      this.pioneerQueue.push({ type, speed: speedSmall });
    }

    // 其餘排隊：中怪均勻穿插在補位區間的小怪之間（避免扎堆在隊列末尾同時登場）
    const queueLen = remainingSmall + midActual;
    const midPositions = midInterleavePositions(queueLen, midActual);
    this.queue.length = 0;
    for (let i = 0; i < queueLen; i++) {
      if (midPositions.has(i)) {
        this.queue.push({ type: 'knight', speed: speedMid });
      } else {
        const type = SMALL_TYPES[this.smallTypeCursor % SMALL_TYPES.length];
        this.smallTypeCursor++;
        this.queue.push({ type, speed: speedSmall });
      }
    }

    // 先鋒分配 4 條跑道 + 安全 X 槽位偏移（[0, -130, -260, -390]）隨機洗牌後逐一配給：
    //    每波斜線樣式隨機多變，槽位間距固定 130 → 100% 維持全場 >=120px 錯位秩序、開波首秒不觸碰原地推開
    const slotOffsets = [];
    for (let i = 0; i < this.pioneerQueue.length; i++) slotOffsets.push(-i * 130);
    // Fisher-Yates Shuffle（原地洗牌本次先鋒的槽位偏移）
    for (let i = slotOffsets.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [slotOffsets[i], slotOffsets[j]] = [slotOffsets[j], slotOffsets[i]];
    }
    for (let i = 0; i < this.pioneerQueue.length; i++) {
      this.pioneerQueue[i].lane = (this.laneCounter++) % laneCount;
      this.pioneerQueue[i].xOffset = slotOffsets[i];
    }
    // 候補排隊不再預綁固定軌道：補位時由 processBackfill 動態分配給當前有空位的軌道
    for (let i = 0; i < this.queue.length; i++) {
      this.queue[i].lane = -1; // -1 = 未分配，待補位時動態指定
    }
    // 開波首秒保護：僅生成先鋒，暫停右側排隊補位（防止先鋒左錯步 >160px 誤觸發補位）
    this.backfillGrace = 1.0;
    game.showBanner(`${wave.name} 來襲！`, '#ffd27a', 1.8);
  }

  // 開波先鋒：直接在可視範圍內現身，鋪滿軌道
  spawnPioneers(game) {
    if (!this.pioneerQueue || this.pioneerQueue.length === 0) {
      this.pioneerSpawned = true;
      return;
    }
    const maxField = GAME_CONFIG.maxFieldEnemies[game.mode] ?? 18;
    while (this.pioneerQueue.length && game.fieldMobCount() < maxField) {
      const item = this.pioneerQueue.shift();
      this.spawnEnemy(game, item.type, item.lane, item);
    }
    this.pioneerSpawned = true;
  }

  // 右側安全空位補位：先保底湊滿最低存活數，再走常規右側增援；每幀由 update 呼叫
  processBackfill(game) {
    const laneCount = GAME_CONFIG.stage.lanes.length || 1;
    if (this.queue.length === 0) return;
    // 死亡後 0.5s 擊飛消散緩衝未結束 → 本幀不補位（保底與常規一律暫停）
    if (this.backfillDelay > 0) return;

    // ── 保底補滿 4 隻（優先級最高）：開波先鋒完成後，場上存活 < 4 且仍有排隊怪時，
    //    無視 backfillGrace 冷卻與同幀 1 隻上限，當幀連續補位直到湊滿 4 或排隊清空。
    //    （第 1 波總數僅 3 隻、queue 為空，自然停止不受影響）
    if (this.pioneerSpawned && game.fieldMobCount() < 4) {
      while (game.fieldMobCount() < 4 && this.queue.length > 0) {
        const item = this.queue.shift();
        const l = this.pickLeastCrowdedLane(game, laneCount);
        const x = this.findSpawnGap(game);
        this.spawnEnemy(game, item.type, l, { ...item, x });
      }
      return;
    }

    // ── 常規額外增援：場上已 >= 4，仍受開波冷卻與同幀 1 隻上限約束
    if (this.backfillGrace > 0) return;
    const maxField = GAME_CONFIG.maxFieldEnemies[game.mode] ?? 18;

    // 統計 4 條跑道存活數（僅 e.alive && !e.dying）並收集每條軌道最右側怪物（X 最大）
    const laneRightmost = new Array(laneCount).fill(null);
    const laneCounts = new Array(laneCount).fill(0);
    for (const e of game.enemies) {
      if (!e.alive || e.kind === 'boss') continue;
      const l = ((e.lane % laneCount) + laneCount) % laneCount;
      if (!e.dying) laneCounts[l]++;
      if (!laneRightmost[l] || e.x > laneRightmost[l].x) {
        laneRightmost[l] = e;
      }
    }

    // 跑道掃描順序：依「存活數由少到多」排序（count===0 的空跑道絕對優先）；同數維持原始跑道索引
    const laneOrder = Array.from({ length: laneCount }, (_, i) => i);
    laneOrder.sort((a, b) => (laneCounts[a] - laneCounts[b]) || (a - b));

    // 單趟掃描：依 laneOrder 檢查雙門檻，第一個通過者補 1 隻即停
    for (const l of laneOrder) {
      if (this.queue.length === 0) break;
      if (game.fieldMobCount() >= maxField) break;
      // 門檻A（本軌預留身位）：本軌無怪 or 最右側怪已從出生線左移 ≥ SPAWN_BACKOFF_DISTANCE
      const rm = laneRightmost[l];
      const doorA = !rm || (SAFE_SPAWN_X - rm.x) >= SPAWN_BACKOFF_DISTANCE;
      if (!doorA) continue;
      // 門檻B（全場縱向不重疊）：場上所有存活怪距離 1820 均 >= 125px（跨跑道 120px 錯開的出生保障）
      let doorB = true;
      for (const e of game.enemies) {
        if (!e.alive || e.kind === 'boss') continue;
        if (Math.abs(SAFE_SPAWN_X - e.x) < 125) { doorB = false; break; }
      }
      if (!doorB) continue;

      // 雙門檻通過：彈出隊首候補怪，賦予當前軌道 l
      const item = this.queue.shift();
      item.lane = l;
      item.xOffset = 0;
      this.spawnEnemy(game, item.type, l, item);
      break; // 同幀最多補 1 隻
    }
  }

  // 保底補位：挑選「場上存活怪物最少」的跑道（全空優先），回傳跑道索引
  // 僅統計 e.alive && !e.dying（瀕死屍體不佔跑道）
  pickLeastCrowdedLane(game, laneCount) {
    const counts = new Array(laneCount).fill(0);
    for (const e of game.enemies) {
      if (!e.alive || e.dying || e.kind === 'boss') continue;
      const l = ((e.lane % laneCount) + laneCount) % laneCount;
      counts[l]++;
    }
    let best = 0;
    for (let l = 1; l < laneCount; l++) {
      if (counts[l] < counts[best]) best = l;
    }
    return best;
  }

  // 保底補位：動態尋找合法 X 空檔（1820 起每次向左步進 130px，掃描至最左邊界 1250），
  // 回傳與場上所有存活怪物水平距離 >= 120px 的第一個候選座標；
  // 若全區皆滿則取「與現存怪最小距離最大」的最佳空隙，並保證不超過 ATTACK_RANGE_X - 30。
  findSpawnGap(game) {
    const candidates = [];
    for (let x = SAFE_SPAWN_X; x >= 1250; x -= 130) candidates.push(x);
    for (const cx of candidates) {
      let ok = true;
      for (const e of game.enemies) {
        if (!e.alive) continue;
        if (Math.abs(cx - e.x) < 120) { ok = false; break; }
      }
      if (ok) return cx;
    }
    // 全區皆滿：取與現存怪最小距離最大的最佳空隙
    let best = null;
    for (const cx of candidates) {
      let minDist = Infinity;
      for (const e of game.enemies) {
        if (!e.alive) continue;
        minDist = Math.min(minDist, Math.abs(cx - e.x));
      }
      if (!best || minDist > best.minDist) best = { x: cx, minDist: minDist };
    }
    return Math.min(best.x, ATTACK_RANGE_X - 30);
  }

  spawnEnemy(game, type, lane, opts = {}) {
    const st = GAME_CONFIG.stage;
    const laneCount = st.lanes.length || 1;
    const l = ((lane % laneCount) + laneCount) % laneCount;
    const y = st.lanes[l] + rand(-st.laneJitter, st.laneJitter);
    const xOffset = opts.xOffset || 0;
    // 空間扭曲現身：opts.x 指定時精確現身（保底補位動態空檔，維持全場 >=120px 錯開）；
    // 否則走原公式 SAFE_SPAWN_X + xOffset（先鋒負向交錯、補位為 0）± SPAWN_JITTER
    let spawnX = opts.x != null
      ? opts.x
      : SAFE_SPAWN_X + xOffset + rand(-SPAWN_JITTER, SPAWN_JITTER);
    // 已停用左推亂排斥（resolveAntiOverlapX）：先鋒固定斜線、補位固定出生線，避免最後一隻掉隊斷層
    spawnX = Math.min(spawnX, ATTACK_RANGE_X - 30);
    const enemyOpts = {};
    // 個體步速 ±6% 浮動（每隻一次；不影響受擊／減速／冰凍後續狀態計算）
    if (opts.speed != null) enemyOpts.speed = opts.speed * rand(1 - SPEED_VARIATION, 1 + SPEED_VARIATION);
    // 開啟空間扭曲現身動畫
    enemyOpts.spawnAnim = true;
    const e = new Enemy(type, spawnX, y, game, enemyOpts);
    e.lane = l;
    game.enemies.push(e);

    // 空間扭曲漩渦現身特效
    game.addShockwave(spawnX, y - e.height * 0.5, '#b06cff', e.width * 1.2, 0.40);
    game.addShockwave(spawnX, y - e.height * 0.5, '#7fdcff', e.width * 0.8, 0.30);
    game.particles.spawnBurst(spawnX, y - e.height * 0.5, '#b06cff', 10, { speed: 180, size: 5, glow: true });
    game.particles.spawnBurst(spawnX, y - e.height * 0.5, '#7fdcff', 6, { speed: 140, size: 4, glow: true });

    // 空間傳送音效（帶防爆音冷卻）
    sound.play('warp_arrive');

    if (type === 'knight' && this.knightSpawnSoundPending) {
      this.knightSpawnSoundPending = false;
      sound.play('knight_spawn');
    }
    return e;
  }

  // ───────────── 中怪全域共享攻擊排程（同步齊射）─────────────
  // 真實時間 matchTime；無單隻冷卻、無次數上限
  // 首位中怪進入可視範圍 → 等 firstShotDelay(1.5s) → 所有存活且可視騎士同步蓄力（windup）
  // → 同步齊射（同批彈道共用 volleyId）→ 共享冷卻（防重疊 nextWindupDelay）→ 下一輪
  // 蓄力中不可被打斷；部分被擊殺時其餘存活者照常完成齊射；
  // 僅當本輪所有蓄力騎士全數在發射前被擊殺，才取消本輪並設共享冷卻 1.5s。
  resetKnightShare() {
    const ks = this.knightShare;
    if (ks.volley) {
      for (const k of ks.volley.knights) {
        if (k.alive) {
          k.windupTarget = null;
          k.windupTimer = 0;
          if (k.state === 'windup') k.state = k.x <= k.stopX ? 'gnaw' : 'walk';
        }
      }
    }
    ks.active = false;
    ks.nextWindupAt = null;
    ks.volley = null;
  }

  onKnightKilled(enemy) {
    const ks = this.knightShare;
    const v = ks.volley;
    if (!v) return;
    const idx = v.knights.indexOf(enemy);
    if (idx < 0) return;
    // 部分死亡：移除該員，其餘存活蓄力者照常完成齊射
    v.knights.splice(idx, 1);
    enemy.windupTarget = null;
    enemy.windupTimer = 0;
    // 全數死亡：取消本輪、不發射、共享冷卻 1.5s 由之後的可視中怪接力
    if (!v.knights.some((k) => k.alive)) {
      ks.volley = null;
      ks.active = true;
      ks.nextWindupAt = this.game.matchTime + (ENEMY_TYPES.knight.deathCancelCooldown ?? 1.5);
    }
  }

  // 所有「存活且已進入可視範圍」的中怪（依 X 由左至右、id 穩定排序）
  findVisibleKnights(game) {
    const list = [];
    for (const e of game.enemies) {
      if (e.alive && e.kind === 'knight' && e.onScreen()) list.push(e);
    }
    list.sort((a, b) => (a.x - b.x) || (a.id - b.id));
    return list;
  }

  updateKnightShare(game) {
    const ks = this.knightShare;
    const def = ENEMY_TYPES.knight;
    const now = game.matchTime;
    const timing = this.knightTiming;
    const windupTime = timing.windup;       // clamp(T_react * 0.4, 1.2, 2.2)
    const cooldown = timing.nextWindupDelay; // max(T_mid - windup, flight + 0.8)（防重疊）
    const firstDelay = def.firstShotDelay ?? 1.5;
    const deathCooldown = def.deathCancelCooldown ?? 1.5;

    let anyAlive = false;
    for (const e of game.enemies) {
      if (e.alive && e.kind === 'knight') { anyAlive = true; break; }
    }

    // 全場已無存活中怪 → 重置共享排程（下一批中怪入場重新等 firstShotDelay）
    if (!anyAlive) {
      if (ks.active || ks.volley) this.resetKnightShare();
      return;
    }

    // 齊射蓄力中：過濾掉已死亡者；若全滅（未經 onKnightKilled 的兜底）→ 冷卻 1.5s
    if (ks.volley) {
      ks.volley.knights = ks.volley.knights.filter((k) => k.alive);
      if (!ks.volley.knights.length) {
        ks.volley = null;
        ks.active = true;
        ks.nextWindupAt = now + deathCooldown;
      }
    }

    // 尚未啟動：等首位「存活且進入可視範圍」的中怪出現後，再等 firstShotDelay 開始第一輪蓄力
    if (!ks.active) {
      if (!this.findVisibleKnights(game).length) return;
      ks.active = true;
      ks.nextWindupAt = now + firstDelay;
      return;
    }

    // 齊射蓄力中：更新所有蓄力者預警進度，到點全體同步發射（同 volleyId）
    if (ks.volley) {
      const v = ks.volley;
      for (const k of v.knights) k.windupTimer = Math.max(0, v.endsAt - now);
      if (now >= v.endsAt) {
        ks.volley = null;
        for (const k of v.knights) {
          if (!k.alive) continue;
          k.windupTimer = 0;
          k.fire(game, timing.flight, v.id);
        }
        ks.nextWindupAt = now + cooldown;
      }
      return;
    }

    // 到點：所有「存活且可視」騎士同步進入 windup（含 gnaw 啃咬中、硬直中 → 覆蓋剩餘硬直）
    if (ks.nextWindupAt != null && now >= ks.nextWindupAt) {
      const shooters = this.findVisibleKnights(game);
      if (!shooters.length) return; // 目前沒有可視中怪：保持到期，有騎士入場即接手
      const id = ++ks.volleySeq;
      const endsAt = now + windupTime;
      const players = game.players;
      const target = players.length ? players[Math.floor(Math.random() * players.length)] : null;
      for (const e of shooters) {
        e.state = 'windup';
        e.stunTimer = 0; // 覆蓋剩餘硬直
        e.afterStun = e.x <= e.stopX ? 'gnaw' : 'walk';
        e.windupTimer = windupTime;
        e.windupMax = windupTime;
        e.windupTarget = target;
      }
      ks.volley = { id, knights: shooters, endsAt };
      sound.play('knight_charge');
    }
  }

  spawnBoss(game) {
    if (this.bossSpawned) return null;
    this.bossSpawned = true;
    this.advanceTimer = -1;
    this.resetKnightShare();

    const st = GAME_CONFIG.stage;
    this.queue.length = 0;

    // Boss 降臨全屏光波清場（正常於最後一波清空後觸發，場上已無怪；保留演出與防禦性清場）
    for (const e of game.enemies) {
      if (e.alive) {
        e.alive = false;
        game.corpses.spawnClearFling(game, e);
      }
    }
    game.enemies.length = 0;

    // 衝擊波與特效
    const bx = st.bossSpawnX;
    const by = st.bossY - GAME_CONFIG.heights.boss * GAME_CONFIG.height * 0.5;
    game.addShockwave(bx, by, '#ff4df0', 1700, 0.85);
    game.addShockwave(bx, by, '#ffffff', 1100, 0.6);
    game.addShake(0.7);
    game.flashScreen('#ffffff', 0.3, 0.35);
    game.showBanner('關底大 Boss 降臨！', '#ff7af0', 2.6);
    sound.play('boss_spawn');
    sound.setBgmScene('boss'); // BGM 平滑 crossfade 為關底決戰變奏

    // Boss 總血量／4 管血條／施法間隔全部由設定連動
    const boss = new Enemy('boss', st.bossSpawnX, st.bossY, game, {
      maxHp: this.bossTotalHp,
      layers: this.bossLayers,
      layerHp: this.bossLayerHp,
      fireInterval: this.bossFireInterval,
    });
    boss.lane = 1;
    game.enemies.push(boss);
    game.boss = boss;
    return boss;
  }
}