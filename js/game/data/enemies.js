import { GAME_CONFIG } from '../../core/config.js';

const H = GAME_CONFIG.height;
const mobH = GAME_CONFIG.heights.mob * H;   // 291.6
const knightH = GAME_CONFIG.heights.knight * H; // 345.6
const bossH = GAME_CONFIG.heights.boss * H; // 540

// 5 種去版權 PvZ 行動方式怪物（全部地面單位）
export const ENEMY_TYPES = {
  // 注意：小怪與中怪的「步行速度」由 Spawner 依設定面板公式 1468 / T_wave(N) 逐波覆寫並關閉速度抖動；
  // 此處的 speed 僅作為手動生成（測試／工具）時的後備值。
  mummy: {
    id: 'mummy',
    kind: 'mob',
    name: '小木乃伊',
    hp: 75, // 相剋（火）連擊 3 下死、非相剋連擊 5 下死；Boss 基準權重仍鎖常數 50
    speed: 38,
    speedJitter: 0,
    height: mobH,
    width: 96,
    showHpBar: false,
    applyHpMul: false,
    bodyColor: '#ded8bd',
    accent: '#8fdc6a',
  },
  goblin: {
    id: 'goblin',
    kind: 'mob',
    name: '頂鍋哥布林',
    hp: 75,
    speed: 46,
    speedJitter: 0,
    height: mobH,
    width: 104,
    showHpBar: false,
    applyHpMul: false,
    bodyColor: '#6fbf4d',
    accent: '#ffd23c',
  },
  pumpkin: {
    id: 'pumpkin',
    kind: 'mob',
    name: '抱南瓜小怪',
    hp: 75,
    speed: 42,
    speedJitter: 0,
    height: mobH,
    width: 108,
    showHpBar: false,
    applyHpMul: false,
    bodyColor: '#4a3a6b',
    accent: '#ff9b3d',
  },
  knight: {
    id: 'knight',
    kind: 'knight',
    name: '重裝魔法騎士',
    hp: 150,
    speed: 30,
    speedJitter: 0,
    height: knightH,
    width: 136,
    showHpBar: true,
    applyHpMul: true,
    bodyColor: '#7f8fb8',
    accent: '#b06cff',
    // 中怪全域共享攻擊排程（由 Spawner 計時，真實時間 matchTime）：
    // 無單隻冷卻、無次數上限；只要場上有存活且可視的中怪就持續威脅
    // 首位中怪進入可視範圍 → 等 firstShotDelay 1.5s → 1.0s 蓄力預警 → 發射
    // 之後共享冷卻 = T_mid - 1.0（T_mid 由設置面板提供，預設 8s → 冷卻 7.0s、總週期 8.0s）→ 全場最多 1 發
    // 蓄力中不可被打斷；僅蓄力中怪被擊殺時取消本次並設 deathCancelCooldown 1.5s 由其他中怪接力
    firstShotDelay: 1.5,
    deathCancelCooldown: 1.5,
    windup: 1.0,
    projectileTravel: 3.0,
    projectileColor: '#b06cff',
    projectileSize: 22,
    // 手動生成時的生成 X 抖動（波次生成由 Spawner 依 T_wave 決定 0–10 或 0–60）
    spawnJitterX: 10,
  },
  boss: {
    id: 'boss',
    kind: 'boss',
    name: '巨型暗黑魔像',
    hp: 1200,
    speed: 42,
    speedJitter: 0,
    height: bossH,
    width: 260,
    showHpBar: false, // 使用 HUD 頂部街機血條
    // Boss 總血量由最後一波（1 人基準）總血量 × Boss 血量倍數自動連動，由 Spawner 以 maxHp 覆寫
    applyHpMul: false,
    bodyColor: '#3d315c',
    accent: '#ff4df0',
    layers: 4,
    layerHp: 300, // 後備值；實際由 maxHp / 4 覆寫
    breakStun: 1.0,
    // 走到 stopX = 1550 駐足後才開始計時：firstShotDelay 1.0s → 預警 1.4s → 第一發（駐足後 2.4s）
    // 之後施法間隔 = max(2.6, T_mid × 0.6)（預設 T_mid 8 → 4.8s：冷卻 3.4s + 預警 1.4s），由 Spawner 覆寫
    firstShotDelay: 1.0,
    fireInterval: 4.8,
    windup: 1.4,
    projectileTravel: 2.2,
    projectileColor: '#ff4df0',
    projectileSize: 38,
    spawnJitterX: 0,
  },
};