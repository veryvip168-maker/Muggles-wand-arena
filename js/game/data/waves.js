// 超平滑漸進式波次配置（純清場推進：沒有時間軸強制推進、沒有固定總時長截止）
// 波次公式（1 人基準，N = 1..總波數）：
//   每波總數 = 3 * N（第 1 波 3 隻、第 2 波 6 隻、第 3 波 9 隻、第 4 波 12 隻、第 5 波 15 隻…）
//   中怪（重裝騎士）從第 3 波起登場，數量 = max(0, N - 2)（第 3 波 1 隻、第 4 波 2 隻、第 5 波 3 隻）
//   其餘為小怪（木乃伊／哥布林／南瓜循環分配）
// 步行時間：T_wave(N) = T_base × (1 + k × ln N)，速度 = 1468 / T_wave(N)（1468 = 1880 - 412）
// 小怪種類：木乃伊／哥布林／南瓜循環分配（由 Spawner 的跨波全域游標決定）
import { ENEMY_TYPES } from './enemies.js';
import { GAME_CONFIG } from '../../core/config.js';

export const SMALL_TYPES = ['mummy', 'goblin', 'pumpkin'];

// 畫面可視邊界（x=1880）到結界前線（x=412）的距離
export const WALK_DISTANCE_PX = 1468;

// 法術有效攻擊射程右邊界：怪物 x <= attackRangeX 才可被我方鎖定（= width - visibleMarginX）
export const ATTACK_RANGE_X = GAME_CONFIG.width - GAME_CONFIG.visibleMarginX;
// 安全出生基準點 = attackRangeX - 60；加 ±30 抖動後實際出生 X 嚴格 <= attackRangeX - 30，100% 在射程內
export const SAFE_SPAWN_X = ATTACK_RANGE_X - 60;
export const SPAWN_JITTER = 10;

// 安全空位補位距離：軌道最右側怪物左移超過此距離後，排隊怪物自動在該軌道現身
export const SPAWN_BACKOFF_DISTANCE = 180;

// 同跑道最小身體安全間距：出生排斥、行進防追尾、防線排隊停靠共用
export const MIN_LANE_GAP = 130;

export function waveSmallCount(n) {
  return 3 * n - Math.max(0, n - 2);
}

export function waveMidCount(n) {
  return Math.max(0, n - 2);
}

// 均勻穿插中怪：先鋒（前 4 隻全小怪）之後的補位區間長度 queueLen 內，
// 將 midCount 隻中怪按對稱步長分散到小怪之間（避免扎堆在佇列末尾同時登場），
// 回傳中怪應占的佇列索引集合。
export function midInterleavePositions(queueLen, midCount) {
  const positions = new Set();
  for (let i = 0; i < midCount; i++) {
    positions.add(Math.floor(((i + 0.5) * queueLen) / midCount));
  }
  return positions;
}

// 個體步速浮動倍率 ±6%（每隻怪物出生時套用一次，齊步走 → 自然半步交錯）
export const SPEED_VARIATION = 0.06;

// 全場防並排排斥：候選 spawnX 若與場上任何存活怪物水平距離 < MIN_LANE_GAP(125)px，
// 向左避讓 130px，最多嘗試 5 次；最終結果嚴格夾在右邊界 limit（= attackRangeX - 30）以內。
export function resolveAntiOverlapX(baseX, laneXs, limit) {
  let x = baseX;
  for (let attempt = 0; attempt < 5; attempt++) {
    const clash = laneXs.some((ox) => Math.abs(x - ox) < MIN_LANE_GAP);
    if (!clash) break;
    x -= 130;
  }
  return Math.min(x, limit);
}

export function walkTimeFor(baseSeconds, growthK, waveN) {
  return baseSeconds * (1 + growthK * Math.log(Math.max(1, waveN)));
}

export function speedForWalkTime(walkTime) {
  return WALK_DISTANCE_PX / Math.max(0.001, walkTime);
}

export function buildWavePlan(settings) {
  const total = Math.max(3, Math.min(15, Math.round(settings.totalWaves ?? 5)));
  const plan = [];
  for (let n = 1; n <= total; n++) {
    plan.push({
      index: n,
      name: `第 ${n} 波`,
      smallCount: waveSmallCount(n),
      midCount: waveMidCount(n),
    });
  }
  return plan;
}

// Boss 總血量 = 最後一波（1 人模式基準）全部怪物總血量 × Boss 血量倍數，均分 4 管
// 單人基準上限 900 HP（先封頂再乘多人人數倍率）
export function computeBossStats(settings) {
  const n = Math.max(3, Math.min(15, Math.round(settings.totalWaves ?? 5)));
  const smallCount = waveSmallCount(n);
  const midCount = waveMidCount(n);
  // 小怪權重鎖死為原本常數 50（不可讀 ENEMY_TYPES 的 75 HP）
  const BOSS_BASELINE_SMALL_HP = 50;
  const smallHp = BOSS_BASELINE_SMALL_HP;
  const knightHp = ENEMY_TYPES.knight.hp; // 150（1 人基準，維持不變）
  const baselineTotal = smallCount * smallHp + midCount * knightHp;
  // 單人基準封頂 600 HP
  const BASELINE_HP_CAP = 600;
  const cappedBaseline = Math.min(baselineTotal, BASELINE_HP_CAP);
  const maxHp = Math.max(1, Math.round(cappedBaseline * (settings.bossHpMul ?? 1)));
  const layers = 4;
  return { maxHp, layers, layerHp: maxHp / layers, baselineTotal, smallCount, midCount };
}

// Boss 施法間隔 = max(2.6, T_mid × 0.6)（避免 6×0.6=3.5999999999999996 之類的浮點尾差）
export function computeBossFireInterval(midCastInterval) {
  return Math.max(2.6, Math.round(midCastInterval * 0.6 * 1000) / 1000);
}