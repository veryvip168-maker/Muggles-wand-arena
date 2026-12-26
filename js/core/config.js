// 全域設定：所有手感、規則、舞台座標與預留接口集中於此
export const GAME_CONFIG = {
  width: 1920,
  height: 1080,
  // 雙向螢幕可視範圍：怪物 x <= width - visibleMarginX（= 1880）才可被我方鎖定、才開始計算/發動攻擊
  visibleMarginX: 40,

  // ── 割草模式預留接口（LF2 經典割草模式：entityScale 0.18、高密度怪潮）──
  entityScale: 1.0,
  hitBoxScale: 1.0,
  spawnDensity: 1.0,
  knockbackForce: 1.0,

  // ── 單位比例（佔畫布高度）──
  heights: {
    player: 0.25, // 22% ~ 28%
    mob: 0.27,    // 25% ~ 32%
    knight: 0.32,
    boss: 0.50,   // 45% ~ 55%
  },

  // ── 1 / 2 / 3 人模式（多人倍率只作用於中怪與 Boss；小怪固定 50 HP）──
  hpMultipliers: { 1: 1.0, 2: 1.4, 3: 1.8 },
  spawnCountMul: { 1: 1.0, 2: 1.4, 3: 1.8 },
  // 同屏怪物上限：1 人 = 18（確保第 15 波 14 小 + 4 中 = 18 隻完整進場不卡佇列）
  // 2／3 人為 M2 預留（本輪僅運作 1 人模式）
  maxFieldEnemies: { 1: 18, 2: 25, 3: 32 },

  // ── 波次推進（純清場驅動，沒有時間軸強制推進、沒有固定總時長截止）──
  // clearAdvanceDelay：一波所有怪物已刷出且場上存活為 0 後，經過此過場時間進入下一波 / 召喚 Boss
  pacing: {
    clearAdvanceDelay: 1.5,
  },

  // ── 手感 ──
  hitstop: { min: 0.04, max: 0.07, boss: 0.03, cap: 0.12, scale: 1.0 },
  shake: { maxOffset: 12, decay: 1.2, scale: 1.0 },
  monsterSpeedScale: 1.0,
  elsaGcd: 1.2,
  elsaGcdMin: 0.5,
  elsaGcdMax: 2.0,

  // ── 施法規則 ──
  windup: 0.50, // 普攻前搖：按下後 0.50s 命中結算（揮杖動作 0–0.50 蓄力／0.50–0.65 下劈／0.65–0.80 收勢）
  combo: {
    damage: [0, 10, 15, 25],
    maxLevel: 3,
    lv3Targets: 3,
    maxGems: 4,
  },
  // ── 三系元素相剋（只賞不罰：1.5x，只作用於對應小怪；騎士與 Boss 永遠 1.0x）──
  elementWeakness: {
    fire: 'mummy',
    lightning: 'goblin',
    water: 'pumpkin',
  },
  weakMultiplier: 1.5,
  ultimate: {
    damage: 81, // 火 27 + 水 27 + 雷 27（非相剋目標合計 81；相剋小怪 41+27+27=95）
    segments: [
      { element: 'fire', damage: 27, color: '#ff5a3c', glow: '#ff9a6a' },
      { element: 'water', damage: 27, color: '#2b6cff', glow: '#6aa8ff' },
      { element: 'lightning', damage: 27, color: '#ffe23a', glow: '#fff58a' },
    ],
    cutInTime: 0.8,
    resolveTime: 0.8,
    slowmoScale: 0.15,
    elementGap: 0.50,       // 三段元素間隔（逐元素全場轟擊）
    fireballFallTime: 0.45, // 火球從天空落下的飛行時間
    waterFallTime: 0.35,    // 水柱從天空灌入的時間
    lightningFlashTime: 0.55, // 天雷閃電演出持續
  },
  defense: {
    duration: 2.0,
    // 護盾半徑 = player.height * shieldRadiusRatio（視覺、碰撞、格擋邊界的唯一真實來源）
    shieldRadiusRatio: 0.62,
  },

  // ── 舞台座標（1920×1080）──
  stage: {
    wallX: 380,          // 結界光牆
    monStopX: 412,       // 怪物啃咬結界的位置
    spawnX: 2040,        // 出怪點（畫面右側外）
    // 4 條地面跑道（Y 軸等距錯層 115px，接近半個小怪完整高度；渲染時再依 footY 嚴格由小到大排序）
    lanes: [600, 715, 830, 945],
    laneJitter: 0,
    platformY: 728,      // 我方高台腳底
    crystalX: 128,
    crystalBaseY: 728,
    bossSpawnX: 1760,
    bossStopX: 1550, // Boss 駐足螢幕右側對轟
    bossY: 806,
  },
  playerPositions: {
    1: [{ x: 228, y: 728 }],
    2: [{ x: 196, y: 742 }, { x: 296, y: 716 }],
    3: [{ x: 176, y: 748 }, { x: 250, y: 700 }, { x: 320, y: 738 }],
  },

  // ── 守護水晶結界（方案 A：無挫敗保底）──
  barrier: {
    max: 100,
    gnawDamage: 5,
    gnawInterval: 1.0,
    leakDamage: 20,
    repairTime: 5.0,
    repairRestore: 50,
    stars3: 80,
    stars2: 40,
  },

  // ── 按鍵（e.code；M2 將由自訂面板覆蓋）──
  defaultBindings: {
    p1: { attack1: 'KeyJ', attack2: 'KeyK', attack3: 'KeyL', defense: 'KeyU', ultimate: 'KeyI' },
  },

  // ── 可選 PNG 替換鍵（放入 assets/<key>.png 即自動生效）──
  assetKeys: ['dad_idle', 'dad_thrust', 'dad_cast', 'dad_guard', 'dad_cutin', 'mummy', 'goblin_pot', 'goblin_nopot', 'pumpkin', 'pumpkin_nopumpkin', 'knight', 'boss'],
};