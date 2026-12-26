// 技能執行：普攻連擊、防禦咒、蓄力大招
// 普攻為「0.50s 詠唱前搖 → 發射三系彈道／雷雲 → 0.50s 真實飛行 → 真實命中幀結算」
// 連擊採雙軌制：出手序列於發射當下推進決定 Lv.1/2/3；正式連擊與晶石於首次真實命中才結算
import { GAME_CONFIG } from '../../core/config.js';
import { selectTargets, isTargetable } from './targeting.js';
import { castDefense } from './shields.js';
import { damageEnemy, WEAK_TEXT } from './combat.js';
import { rand, clamp } from '../../core/utils.js';
import { getSwingVisual } from '../render/placeholders.js';
import { getAsset } from '../../core/assets.js';
import { getSpriteWandTipLocal } from '../render/dadSprites.js';
import { spellFireballPos, spellWaterPos } from '../render/effects.js';
import { STATE } from '../../core/state.js';
import { sound } from '../../audio/soundManager.js';

export function handleAction(game, player, action) {
  if (!player || !player.alive) return;
  const cfg = GAME_CONFIG;
  const char = player.character;

  // 施法冷卻（冰系法師 GCD）：期間按鍵無效且不重置連擊
  if (player.gcdRemaining > 0) {
    player.deniedTimer = 0.25;
    player.deniedText = '冷卻中';
    return;
  }

  if (action === 'attack1' || action === 'attack2' || action === 'attack3') {
    const atk = char.attacks.find((a) => a.action === action);
    if (!atk) return;

    // 按鍵當下只記錄「施放意圖」；0.50s 前搖結束才發射彈道，真實命中幀才結算傷害與正式連擊
    if (player.gcdMax > 0) player.gcdRemaining = player.gcdMax;

    // 揮杖儀式動作（0.80s）：0–0.50s 蓄力期間僅排隊不重置動作；0.50s 出手後（下劈／收勢中）再按才無縫重啟下一棒
    // 揮杖連擊縮放依「出手序列」暫定等級起手；發射時由 resolvePendingCast 以實際等級更新同一棒 swingId
    const sameKey = player.castComboKey === action;
    const tentativeLevel = sameKey ? Math.min(cfg.combo.maxLevel, player.castComboLevel + 1) : 1;
    const charging = player.swing && player.swing.t < cfg.windup;
    const swing = charging ? player.swing : player.startSwing(action, atk, tentativeLevel);
    // 0.00s 按鍵進入 0.50s 詠唱前搖第一幀：立即播放雙軌施法音效（人聲喊招＋魔法呼嘯）
    // 兩者覆蓋 0.50s 前搖＋0.50s 飛行；0.50s 發射幀不再重複觸發
    sound.play(`voice_${atk.element}`);
    sound.play(`cast_${atk.element}`);

    game.pendingCasts.push({
      kind: 'attack',
      player,
      action,
      element: atk.element,
      color: atk.color,
      glow: atk.glow,
      name: atk.name,
      swingId: swing.id,
      resolveAt: game.matchTime + cfg.windup,
    });
    return;
  }

  if (action === 'defense') {
    // 防禦咒 0 秒瞬發；只展開護盾，不覆蓋進行中的揮杖儀式動作。
    // 僅「非揮杖中」才切換 dad_guard 定格姿勢 0.38s（揮杖可隨時無縫打斷防禦定格）。
    if (player.gcdMax > 0) player.gcdRemaining = player.gcdMax;
    if (!player.swing) player.guardTimer = 0.38;
    castDefense(game, player);
    return;
  }

  if (action === 'ultimate') {
    if (game.barrier.overload) {
      player.deniedTimer = 0.4;
      player.deniedText = '過載修復中，大招鎖定';
      return;
    }
    if (player.gems < cfg.combo.maxGems) {
      player.deniedTimer = 0.4;
      player.deniedText = `能量不足（${player.gems}/${cfg.combo.maxGems}）`;
      return;
    }
    player.gems = 0;
    if (player.gcdMax > 0) player.gcdRemaining = player.gcdMax;
    player.setPose(char.ultimate.color, 0.7, 'ultimate', 3);
    game.startUltimate(player);
  }
}

// ───────────────────────── 普攻：0.50s 出手發射 ─────────────────────────

// 前搖結束（0.50s）僅負責發射：依出手序列決定 Lv.1/2/3（空放不推進），選取可視最靠左目標（Lv.3 最多 3 隻不重複）
export function resolvePendingCast(game, cast) {
  if (cast.kind !== 'attack') return;
  const cfg = GAME_CONFIG;
  const p = cast.player;

  // 出手序列（雙軌制 A）：同鍵升階；他鍵回 Lv.1；Lv.3 發射後重置
  const sameKey = p.castComboKey === cast.action;
  const level = sameKey ? Math.min(cfg.combo.maxLevel, p.castComboLevel + 1) : 1;
  const count = level >= cfg.combo.maxLevel ? cfg.combo.lv3Targets : 1;
  const targets = selectTargets(game.enemies, count);

  // 空放（發射當下無可視存活目標）：不發射、不推進出手序列、不動官方連擊與晶石
  if (!targets.length) return;

  if (level >= cfg.combo.maxLevel) {
    p.castComboKey = null;
    p.castComboLevel = 0;
  } else {
    p.castComboKey = cast.action;
    p.castComboLevel = level;
  }
  // 以出手等級更新對應揮杖弧光（僅當該棒仍是最新一棒；Lv3 魔法陣／弧光 ×1.5）
  p.setSwingLevel(cast.swingId, level);
  // 0.50s 發射瞬間啟動出招衝刺彈性（0.18s；realDt 遞減；受擊後仰時自動被 isHurt 優先級遮罩）
  p.dashTimer = p.dashMax;

  // 元素發射起點＝0.50s 出手瞬間的魔杖尖端座標（PNG 對齊杖尖；無圖回退幾何公式）
  const poseKey = cast.element === 'lightning' ? 'dad_cast' : 'dad_thrust';
  let releaseTip = getAsset(poseKey) ? getSpriteWandTipLocal(p.height, poseKey) : null;
  if (!releaseTip) {
    releaseTip = getSwingVisual(p.height, p.width, { t: cfg.windup, duration: 0.80, level }).tip;
  }
  const hx = p.x + releaseTip.x;
  const hy = p.footY + releaseTip.y;

  // 整波共享的結算狀態：多發彈道各自命中結算傷害／飄字／頓幀，但整波僅首次命中結算一次連擊升級與晶石
  const castState = {
    player: p,
    action: cast.action,
    element: cast.element,
    color: cast.color,
    glow: cast.glow,
    level,
    settled: false,
    shakeDone: false,
  };

  for (const t of targets) launchAttackShot(game, castState, t, hx, hy);
}

// 水系落點預判：依目標當下狀態估算飛行 0.50s 後的受擊座標（行走中依速度向左推進、不超過駐足點）
function projectedWaterPoint(target, time) {
  let px = target.x;
  if (target.state === 'walk' && target.speed) {
    const dist = Math.max(0, target.x - target.stopX);
    px -= Math.min(dist, target.speed * time);
  }
  return { x: px, y: target.footY - target.height * 0.55 };
}

function launchAttackShot(game, cast, target, hx, hy) {
  const level = cast.level;
  const big = level >= 3;
  const tx = target.x;
  const ty = target.footY - target.height * 0.55;
  const base = {
    kind: 'attack',
    castState: cast,
    player: cast.player,
    element: cast.element,
    level: cast.level,
    color: cast.color,
    glow: cast.glow,
    t: 0,
    duration: 0.50, // 三系統一：真實時間飛行／蓄雷 0.50s
    x0: hx,
    y0: hy,
    originX: hx, // 初始杖尖（轉火重對齊不改；供水柱沖刷殘影方向參考）
    originY: hy,
    tx,
    ty,
    target,
    whiff: false, // 轉火失敗（全場無可視存活敵人）→ 飛往原座標空爆／消散
    segStartT: 0,
    x: hx,
    y: hy,
  };

  if (cast.element === 'fire') {
    // 三階視覺加粗：Lv.1 ×1.0 / Lv.2 ×1.35 / Lv.3 ×1.7（飛行時間與判定不變）
    const size = big ? 38 : level === 2 ? 30 : 22;
    game.addSpellFx({
      ...base,
      type: 'fireball',
      arc: 60, // 拋物弧線最高點高度（px）
      baseArc: 60,
      size,
      trailTimer: 0,
      count: big ? 32 : level === 2 ? 26 : 20,
    });
    return;
  }

  if (cast.element === 'water') {
    // 發射瞬間鎖定落點（杖尖→預判 0.50s 後受擊座標），飛行期間保持固定角度筆直推進、不逐幀追蹤目標
    const lock = projectedWaterPoint(target, base.duration);
    game.addSpellFx({
      ...base,
      type: 'waterWave',
      tx: lock.x,
      ty: lock.y,
      locked: true,
      arc: 0, // 筆直高壓水柱（無弧線）
      baseArc: 0,
      big,
      width: big ? 50 : level === 2 ? 39 : 28, // Lv.1/2/3：28 / 39 / 50px（約 ×1 / 1.4 / 1.8）
      trail: [{ x: hx, y: hy }],
    });
    return;
  }

  // 雷：杖尖射引雷電弧凝聚頭頂雷雲（y ≈ 60），持續跟隨目標蓄雷 0.50s 後劈下天雷
  // 三階粗度：Lv.1/2/3：10 / 14 / 18px（約 ×1 / 1.4 / 1.8）
  game.addSpellFx({
    ...base,
    type: 'thunderCloud',
    cloudX: target.x,
    cloudY: 60,
    width: big ? 18 : level === 2 ? 14 : 10,
    big,
    tetherSeed: Math.random() * 100,
  });
}

// 智慧轉火候選：可視存活最靠左；優先避開同波其他彈道已鎖定目標（最多 3 隻不重複）
function pickRetarget(game, fx) {
  const alive = game.enemies.filter((e) => isTargetable(e));
  if (!alive.length) return null;
  alive.sort((a, b) => (a.x - b.x) || (a.id - b.id));
  const taken = new Set();
  for (const o of game.spellFx) {
    if (o !== fx && o.kind === 'attack' && o.castState === fx.castState && o.target && o.target.alive) {
      taken.add(o.target);
    }
  }
  return alive.find((e) => !taken.has(e)) || alive[0];
}

// 半途轉火時由當前飛行位置重新對齊剩餘時間路徑（不瞬移）
function reanchorShot(fx, next) {
  const pos = fx.type === 'waterWave' ? spellWaterPos(fx) : spellFireballPos(fx);
  fx.x0 = pos.x;
  fx.y0 = pos.y;
  fx.segStartT = Math.min(fx.t, fx.duration);
  const remain = clamp((fx.duration - fx.segStartT) / fx.duration, 0.2, 1);
  fx.arc = (fx.baseArc ?? 0) * remain;
  fx.tx = next.x;
  fx.ty = next.footY - next.height * 0.55;
}

// 每幀真實時間推進（由 game.updateSpellFx 於 dt<=0 早退前呼叫）：目標存活持續追蹤；陣亡則無縫轉火或標記空爆
export function updateAttackShot(game, fx, realDt) {
  const target = fx.target;
  if (target && target.alive) {
    // 水系：發射瞬間已鎖定落點，飛行期間不再逐幀跟隨目標平移；火／雷維持即時追蹤
    if (fx.type !== 'waterWave') {
      fx.tx = target.x;
      fx.ty = target.footY - target.height * 0.55;
    }
  } else if (!fx.whiff) {
    const next = pickRetarget(game, fx);
    if (next) {
      fx.target = next;
      if (fx.type === 'waterWave') {
        // 僅於原目標中途死亡轉火時，由當前前端位置平滑續飛並鎖定新目標剩餘時間後的落點
        const pos = spellWaterPos(fx);
        const remain = Math.max(0, fx.duration - fx.t);
        const lock = projectedWaterPoint(next, remain);
        fx.x0 = pos.x;
        fx.y0 = pos.y;
        fx.segStartT = Math.min(fx.t, fx.duration);
        fx.arc = 0;
        fx.tx = lock.x;
        fx.ty = lock.y;
      } else if (fx.type === 'fireball') {
        reanchorShot(fx, next);
      } else {
        fx.tx = next.x;
        fx.ty = next.footY - next.height * 0.55;
      }
    } else {
      // 全場無可視存活敵人：維持飛向原死亡座標，到點空爆／消散（不扣血、不觸發頓幀）
      fx.target = null;
      fx.whiff = true;
    }
  }

  if (fx.type === 'fireball') {
    const pos = spellFireballPos(fx);
    fx.x = pos.x;
    fx.y = pos.y;
  } else if (fx.type === 'waterWave') {
    const pos = spellWaterPos(fx);
    fx.x = pos.x;
    fx.y = pos.y;
    const trail = fx.trail;
    const last = trail[trail.length - 1];
    if (!last || Math.hypot(pos.x - last.x, pos.y - last.y) > 4) {
      trail.push({ x: pos.x, y: pos.y });
      if (trail.length > 40) trail.shift();
    }
  } else if (fx.type === 'thunderCloud') {
    // 雷雲水平平滑飄移跟隨目標（轉火時亦然）
    if (fx.target) {
      const k = Math.min(1, realDt * 10);
      fx.cloudX += (fx.target.x - fx.cloudX) * k;
    }
  }
}

// ───────────────────────── 普攻：真實命中幀結算 ─────────────────────────

// 官方連擊／晶石結算（雙軌制 B）：整波僅首次真實命中時呼叫一次
function settleCastOnHit(game, cast) {
  if (cast.settled) return;
  cast.settled = true;
  const cfg = GAME_CONFIG;
  const p = cast.player;
  if (cast.level >= cfg.combo.maxLevel) {
    p.comboKey = null;
    p.comboLevel = 0;
    p.gems = Math.min(cfg.combo.maxGems, p.gems + 1);
    game.stats.lv3++;
  } else {
    p.comboKey = cast.action;
    p.comboLevel = cast.level;
  }
}

// 彈道／雷雲到點（真實命中幀）：扣血、白閃、硬直、頓幀、擊殺、飄字、連擊與晶石全部於此同步結算
// 回傳 { hitstop, hit }；同幀多發的 maxHitstop 由 game.updateSpellFx 彙總後僅呼叫一次 addHitstop
export function resolveAttackImpact(game, fx) {
  const cast = fx.castState;
  if (!cast) return { hitstop: 0, hit: false };
  const cfg = GAME_CONFIG;
  const p = cast.player;

  let target = fx.target;
  if (!target || !target.alive) {
    // 同幀稍早抵達的彈道可能剛擊殺目標 → 抵達瞬間再嘗試智慧轉火
    if (!fx.whiff) {
      const next = pickRetarget(game, fx);
      if (next) {
        fx.target = next;
        target = next;
        fx.tx = next.x;
        fx.ty = next.footY - next.height * 0.55;
      } else {
        fx.target = null;
        fx.whiff = true;
        target = null;
      }
    } else {
      target = null;
    }
  }

  let hitstop = 0;
  let hit = false;
  let ix = fx.tx;
  let iy = fx.ty;
  let groundY = fx.ty;

  if (target && target.alive) {
    hit = true;
    const tx = target.x;
    const ty = target.footY - target.height * 0.55;
    ix = tx;
    iy = cast.element === 'lightning' ? target.footY - target.height * 0.92 : ty;
    groundY = target.footY;

    const wasSettled = cast.settled;
    settleCastOnHit(game, cast);
    // 連擊升級飄字（每波 cast 首次真實命中、正式結算時跳出一次）：Lv.2 亮橙、Lv.3 金紅漸層大字
    if (!wasSettled && cast.level >= 2) {
      const px = p.x + p.height * 0.38;
      const py = p.footY - p.height * 1.02;
      if (cast.level >= 3) {
        game.addFloatingText('連擊 ×3！', px, py, '#ffe27a', 56, {
          gradient: ['#fffbe0', '#ffe27a', '#ff9a2e', '#ff3b1f'],
          stroke: '#5a1408',
        });
      } else {
        game.addFloatingText('連擊 ×2！', px, py, '#ffb347', 40);
      }
    }

    const baseDmg = cfg.combo.damage[cast.level];
    // 傳入 element：damageEnemy 會依目標種類自動套用相剋倍率（1.5x，只作用於對應小怪）並觸發弱點回饋
    const res = damageEnemy(game, target, baseDmg, cast.color, {
      level: cast.level,
      source: p,
      kind: 'attack',
      element: cast.element,
    });
    sound.play(`hit_${cast.element}`);
    if (res) {
      if (!res.killed) hitstop = Math.max(hitstop, res.hitstop);
      const shown = res.damage != null ? res.damage : baseDmg;
      game.addFloatingText(String(shown), tx + rand(-12, 12), ty - target.height * 0.28, cast.color, cast.level >= 3 ? 42 : 28);
    }
  }

  spawnImpactVisual(game, cast, fx, target, ix, iy, groundY, hit);

  if (!cast.shakeDone) {
    cast.shakeDone = true;
    game.addShake(cast.level >= 3 ? 0.2 : 0.06);
  }
  return { hitstop, hit };
}

// 命中／空爆瞬間演出：火→火焰粒子＋衝擊波；水→大團水花＋水波圈；雷（命中）→天雷轟頂＋電光衝擊波
function spawnImpactVisual(game, cast, fx, target, ix, iy, groundY, hit) {
  const level = cast.level;
  const big = level >= 3;
  const color = cast.color;
  const glow = cast.glow;

  if (cast.element === 'fire') {
    const count = fx.count ?? 18;
    const tierF = level >= 3 ? 1.35 : level === 2 ? 1.15 : 1;
    game.particles.spawnBurst(ix, iy, color, count, { speed: 430, size: 10 * tierF, glow: true, gravity: 340 });
    game.particles.spawnBurst(ix, iy, glow, Math.round(count * 0.75), { speed: 320, size: 8 * tierF, glow: true, gravity: 240 });
    game.particles.spawnBurst(ix, iy, '#ffffff', Math.round(count * 0.4), { speed: 240, size: 6 * tierF, glow: true, gravity: 180 });
    game.addShockwave(ix, iy, '#ff4a1f', Math.round(270 * tierF), 0.36);
    game.addShockwave(ix, iy, '#ffd23c', Math.round(150 * tierF), 0.24);
    return;
  }

  if (cast.element === 'water') {
    // 撞擊瞬間：巨大扇形白色水幕浪花＋多層水波擴散圈＋約 0.12s 貫穿全身高壓水柱沖刷殘影
    // 水花與水波半徑依連擊三階（28/39/50 寬度）等比放大（純視覺）
    const wf = (fx.width || 28) / 28;
    game.particles.spawnBurst(ix, iy, color, big ? 28 : 20, { speed: 380, size: 9, glow: true, gravity: 560 });
    game.particles.spawnBurst(ix, iy, '#ffffff', big ? 30 : 22, { speed: 460, size: 10, glow: true, gravity: 520 });
    game.particles.spawnBurst(ix, iy, '#d6ecff', big ? 20 : 14, { speed: 300, size: 8, glow: true, gravity: 620 });
    game.particles.spawnBurst(ix, iy, '#2b6cff', big ? 14 : 9, { speed: 260, size: 6, glow: true, gravity: 520 });
    let dx = ix - (fx.originX ?? fx.x0);
    let dy = iy - (fx.originY ?? fx.y0);
    const dl = Math.hypot(dx, dy);
    if (dl > 1e-3) { dx /= dl; dy /= dl; } else { dx = 1; dy = 0; }
    game.addSpellFx({
      type: 'waterImpact',
      kind: 'fx',
      t: 0,
      duration: 0.22, // 扇形水幕淡出時長；貫穿沖刷殘影僅前 0.12s
      x: ix,
      y: iy,
      dirX: dx,
      dirY: dy,
      width: fx.width || 28,
      big,
      color,
      glow,
      seed: Math.random() * 10,
    });
    game.addShockwave(ix, iy, '#ffffff', Math.round(270 * wf), 0.30);
    game.addShockwave(ix, iy, color, Math.round(210 * wf), 0.36);
    game.addShockwave(ix, iy, '#9fe8ff', Math.round(145 * wf), 0.30);
    game.addShockwave(ix, iy, '#1e4fd6', Math.round(90 * wf), 0.24);
    return;
  }

  // 雷：全場無目標（空爆）→ 雷雲直接消散不落雷；命中 → 從雷雲劈下粗壯分叉天雷
  if (!hit || target == null) return;
  const tx = ix;
  const headY = iy;
  const segs = 9;
  const startX = (fx.cloudX != null ? fx.cloudX : tx) + rand(-24, 24);
  const startY = (fx.cloudY != null ? fx.cloudY : 60) + 28;
  const lw = fx.width || (level >= 3 ? 18 : level === 2 ? 14 : 10);
  const tierL = level >= 3 ? 1.35 : level === 2 ? 1.15 : 1;
  const points = [];
  for (let i = 0; i <= segs; i++) {
    const pr = i / segs;
    const jag = (i === 0 || i === segs) ? 0 : rand(-30, 30) * (0.4 + 0.6 * Math.sin(pr * Math.PI));
    points.push({ x: startX + (tx - startX) * pr + jag, y: startY + (headY - startY) * pr });
  }
  const branches = [];
  const branchCount = level >= 3 ? 4 : level === 2 ? 3 : 2;
  for (let b = 0; b < branchCount; b++) {
    const idx = 4 + Math.floor(Math.random() * 4);
    const src = points[idx];
    const dir = b % 2 === 0 ? 1 : -1;
    const br = [{ x: src.x, y: src.y }];
    let bx = src.x;
    let by = src.y;
    const steps = 4;
    for (let j = 0; j < steps; j++) {
      const remain = steps - j;
      bx += dir * (j < 2 ? rand(34, 70) : rand(-18, 26) * -dir) + rand(-12, 12);
      by += Math.max(16, (groundY - src.y) / (steps + 1)) * rand(0.9, 1.35);
      by = Math.min(groundY + 26, by);
      br.push({ x: bx + (tx - bx) * 0.12 * (1 / remain), y: by });
    }
    branches.push(br);
  }
  // 命中天雷為純演出（無 castState，不再進命中結算）
  game.addSpellFx({
    type: 'lightning',
    impact: true,
    t: 0,
    duration: 0.22,
    points,
    branches,
    color,
    glow,
    width: lw,
  });
  game.particles.spawnBurst(tx, headY, glow, big ? 22 : 16, { speed: 360, size: 8, glow: true, gravity: 260 });
  game.particles.spawnBurst(tx, headY, color, big ? 16 : 11, { speed: 280, size: 7, glow: true, gravity: 200 });
  game.particles.spawnBurst(tx, headY, '#ffffff', big ? 10 : 7, { speed: 220, size: 5, glow: true, gravity: 160 });
  game.addShockwave(target.x, groundY - 4, color, Math.round(230 * tierL), 0.38);
  game.addShockwave(target.x, groundY - 4, '#ffd23c', Math.round(130 * tierL), 0.26);
}

// 大招「元素審判」四幕劇：
//   第一幕 Cut-in 0.00~0.80s（BGM Ducking 至 20%、暗幕 .25→.62、0.55s 衝刺放大、反向 whoosh、0.78s 真空）
//   第二幕 0.80s 首幀：清彈幕、鋪開暗紫星光魔法領域、輕震 trauma+0.35
//   第三幕 逐元素全屏從天而降（每段間隔 0.50s）：
//     phase 0 (t=0.00): 🔥 火球雨 → 全場活怪同時被火球從天上砸下（27 傷）
//     phase 1 (t=0.50): 💧 高壓水柱直灌 → 全場活怪同時被水柱從天上直灌（27 傷）
//     phase 2 (t=1.00): ⚡ 天雷劈頂 → 全場活怪同時被天雷劈（27 傷）+ Finisher
//   收尾：天雷結束後等 0.50s 讓 FX 播完，領域與星塵餘燼淡出 0.65s，BGM 0.60s 恢復

export function beginUltimateSequence(game, player) {
  const char = player.character;
  const color = char.ultimate.color;
  game.projectiles.clearAll(game);
  const targets = game.enemies
    .filter((e) => isTargetable(e))
    .sort((a, b) => (a.x - b.x) || (a.id - b.id));
  game.ultQueue = {
    player,
    targets,
    alive: targets.slice(),
    phase: 0,
    phaseTimer: 0,
    hitstopDone: false,
  };
  if (game.beginUltimateField) game.beginUltimateField();
  game.addShake(0.35);
  const hx = player.x + player.height * 0.24;
  const hy = player.footY - player.height * 0.6;
  game.particles.spawnBurst(hx, hy, color, 14, { speed: 440, size: 8, glow: true });
}

// 由 Game.updateRealTimers（真實時間、dt<=0 早退前）每幀推進；階段 0→1→2 逐元素全屏轟擊
export function updateUltimateSequence(game, realDt) {
  const q = game.ultQueue;
  if (!q) return;
  if (game.over || game.finishing || game.bossDeathTimer > 0 || game.state !== STATE.PLAYING) {
    game.ultQueue = null;
    if (game.finishUltimateField) game.finishUltimateField();
    return;
  }
  q.phaseTimer += realDt;
  const cfg = GAME_CONFIG;
  const GAP = cfg.ultimate.elementGap;

  if (q.phase === 0) {
    executeUltimatePhase(game, q, 0);
    q.phase = 1;
    q.phaseTimer = 0;
  } else if (q.phase === 1 && q.phaseTimer >= GAP) {
    executeUltimatePhase(game, q, 1);
    q.phase = 2;
    q.phaseTimer = 0;
  } else if (q.phase === 2 && q.phaseTimer >= GAP) {
    executeUltimatePhase(game, q, 2);
    q.phase = 3;
    q.phaseTimer = 0;
  } else if (q.phase === 3) {
    if (q.phaseTimer >= 0.55) {
      game.ultQueue = null;
      if (game.finishUltimateField) game.finishUltimateField();
    }
  }
}

function executeUltimatePhase(game, q, phase) {
  const cfg = GAME_CONFIG;
  const player = q.player;
  const char = player.character;
  const color = char.ultimate.color;
  const seg = cfg.ultimate.segments[phase];

  const alive = q.alive.filter((t) => t.alive);
  if (!alive.length && phase < 2) {
    return;
  }

  if (phase === 0) {
    game.addSpellFx({
      type: 'ultimateBarrage',
      kind: 'fx',
      t: 0,
      duration: cfg.ultimate.elementGap * 2 + cfg.ultimate.lightningFlashTime + 0.20,
      targets: q.targets.map((t) => ({
        id: t.id,
        x: t.x,
        footY: t.footY,
        height: t.height,
        width: t.width,
        isBoss: t.kind === 'boss' || (t.def && t.def.kind === 'boss'),
        seed: Math.random() * 100,
      })),
      fireTime: 0.00,
      waterTime: cfg.ultimate.elementGap,
      lightningTime: cfg.ultimate.elementGap * 2,
      elementGap: cfg.ultimate.elementGap,
      fireballFallTime: cfg.ultimate.fireballFallTime,
      waterFallTime: cfg.ultimate.waterFallTime,
      lightningFlashTime: cfg.ultimate.lightningFlashTime,
      finisher: alive.some((t) => t.kind === 'boss' || (t.def && t.def.kind === 'boss')) || alive.length === 1,
      color,
    });
  }

  let phaseHitstop = 0;
  let phaseWeakElement = null;
  let totalDamage = 0;

  for (const t of alive) {
    if (!t.alive) continue;
    const res = damageEnemy(game, t, seg.damage, seg.color || color, {
      level: 3,
      source: player,
      kind: 'ultimate',
      element: seg.element,
      suppressWeakText: phase < 2,
    });
    if (!res) continue;
    if (res.weak) phaseWeakElement = seg.element;
    totalDamage += res.damage != null ? res.damage : seg.damage;
    if (!res.killed) phaseHitstop = Math.max(phaseHitstop, res.hitstop);
  }

  q.alive = q.alive.filter((t) => t.alive);

  if (phase === 0) {
    game.addShake(0.40);
    sound.play('ult_impact', { volume: 0.9 });
    for (const t of alive) {
      game.particles.spawnBurst(t.x, t.footY - t.height * 0.55, '#ff8a3c', 5, { speed: 320, size: 8, glow: true, gravity: 320 });
    }
  } else if (phase === 1) {
    game.addShake(0.40);
    sound.play('hit_water', { volume: 0.5 });
    for (const t of alive) {
      game.particles.spawnBurst(t.x, t.footY - t.height * 0.55, '#9fe8ff', 4, { speed: 300, size: 8, glow: true, gravity: 520 });
    }
  } else {
    game.addShake(0.70);
    for (const t of alive) {
      game.particles.spawnBurst(t.x, t.footY - t.height * 0.92, '#fff6c8', 3, { speed: 260, size: 6, glow: true, gravity: 200 });
    }

    const currentAlive = q.alive;
    const hasBoss = currentAlive.some((t) => t.kind === 'boss' || (t.def && t.def.kind === 'boss'));
    const isFinisher = hasBoss || currentAlive.length === 0;

    if (isFinisher) {
      game.flashScreen('#fff4c2', 0.28, 0.42);
      game.addShake(0.75);
      game.clock.addHitstop(0.10, cfg.hitstop.cap);
      q.hitstopDone = true;
      sound.play('ult_finisher', { volume: 1.0 });
    } else {
      sound.play('hit_lightning', { volume: 0.55 });
      if (phaseHitstop > 0 && !q.hitstopDone) {
        q.hitstopDone = true;
        game.clock.addHitstop(Math.max(phaseHitstop, 0.08), cfg.hitstop.cap);
      }
    }

    if (phaseWeakElement) {
      const targetsForText = currentAlive.length ? currentAlive : alive;
      for (const t of targetsForText) {
        if (!t.alive) continue;
        game.addFloatingText(WEAK_TEXT[phaseWeakElement] || '弱點！', t.x, t.footY - t.height - 24, '#ffd23c', 30);
      }
      sound.play('hit_weak', { volume: 0.55 });
    }
  }
}

// 相容舊入口：開始順序排程並立即處理第一幀（後續由 Game.updateRealTimers 推進）
export function resolveUltimate(game, player) {
  beginUltimateSequence(game, player);
  updateUltimateSequence(game, 0);
}