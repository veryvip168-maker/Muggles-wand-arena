// 傷害結算、元素相剋、弱點回饋、元素閃爍、頓幀值、硬直、破管、擊殺獎勵
import { GAME_CONFIG } from '../../core/config.js';
import { rand } from '../../core/utils.js';
import { sound } from '../../audio/soundManager.js';

// 弱點金色飄字（只對三系相剋小怪觸發）
export const WEAK_TEXT = {
  fire: '弱點灼燒！',
  lightning: '鐵鍋導電！',
  water: '澆熄燭火！',
};

// 屬性相剋判定：火→木乃伊、雷→哥布林、水→南瓜怪；騎士與 Boss 不在表內 → 永遠 1.0x
export function isElementWeak(element, enemy) {
  return !!element && !!enemy && GAME_CONFIG.elementWeakness[element] === enemy.type;
}

// 套用相剋倍率（各自四捨五入；非相剋維持原值，絕不減傷）
export function getElementDamage(baseDamage, element, enemy) {
  if (!isElementWeak(element, enemy)) return baseDamage;
  return Math.round(baseDamage * (GAME_CONFIG.weakMultiplier ?? 1.5));
}

// 相剋命中：瞬間元素粒子＋金色弱點飄字＋掛上「持續弱點狀態」（直到死亡或遭錯誤屬性普通攻擊清除）
// 金色弱點字只在每次正確屬性命中那一幀跳出，不在持續期間重複刷屏
export function triggerWeaknessFx(game, enemy, element, opts = {}) {
  if (!isElementWeak(element, enemy)) return false;
  enemy.weakState = element;

  const cx = enemy.x;
  const cy = enemy.footY - enemy.height * 0.55;
  if (element === 'fire') {
    game.particles.spawnBurst(cx, cy, '#ff9a3c', 10, { speed: 330, size: 8, glow: true, gravity: 240 });
    game.particles.spawnBurst(cx, cy, '#ffe08a', 6, { speed: 250, size: 6, glow: true, gravity: 180 });
  } else if (element === 'lightning') {
    game.particles.spawnBurst(cx, cy, '#bfe6ff', 10, { speed: 380, size: 7, glow: true, gravity: 160 });
    game.particles.spawnBurst(cx, cy, '#ffffff', 6, { speed: 300, size: 5, glow: true, gravity: 160 });
  } else {
    game.particles.spawnBurst(cx, cy, '#9fe8ff', 10, { speed: 300, size: 8, glow: true, gravity: 520 });
    game.particles.spawnBurst(cx, cy, '#e0f7ff', 6, { speed: 240, size: 7, glow: true, gravity: 560 });
  }
  // 大招可延後至雷劈終結拍（t=0.16s）再跳金色弱點字與共鳴音
  if (!opts.suppressWeakText) {
    game.addFloatingText(WEAK_TEXT[element], enemy.x, enemy.footY - enemy.height - 24, '#ffd23c', 30);
    sound.play('hit_weak');
  }
  return true;
}

// 回傳 { killed, hitstop, brokeLayer, damage, weak }
// opts.element 提供元素名稱（'fire' / 'water' / 'lightning'）時自動套用相剋倍率與弱點回饋
export function damageEnemy(game, enemy, amount, elementColor, opts = {}) {
  if (!enemy.alive) return null;
  const def = enemy.def;
  const cfg = GAME_CONFIG;

  const element = opts.element;
  const weak = isElementWeak(element, enemy);
  const dmg = getElementDamage(amount, element, enemy);

  enemy.flashColor = elementColor;
  enemy.flashTimer = 0.09;
  // 小怪純視覺受擊後仰回彈（不改變實際座標、不擊退）
  if (def.kind === 'mob') {
    enemy.hitBackTimer = 0.15;
    enemy.hitBackMax = 0.15;
  }

  const hpBefore = enemy.hp;
  enemy.hp = Math.max(0, enemy.hp - dmg);
  const killed = enemy.hp <= 0;

  // Boss 分層：跨過一整管血門檻（每管血量以 Spawner 動態覆寫的 enemy.layerHp 為準）
  let brokeLayer = false;
  const layerHp = enemy.layerHp || def.layerHp;
  if (def.kind === 'boss' && layerHp) {
    const beforeLayers = Math.ceil(hpBefore / layerHp);
    const afterLayers = Math.ceil(enemy.hp / layerHp);
    if (enemy.hp > 0 && afterLayers < beforeLayers) brokeLayer = true;
  }

  // 弱點回饋需在擊殺前觸發（即使此擊致命也要顯示弱點飄字與粒子，並讓屍體繼承殘留狀態）
  if (weak) {
    triggerWeaknessFx(game, enemy, element, opts);
  } else if (opts.kind === 'attack' && element && enemy.weakState) {
    // 持續弱點狀態：被錯誤屬性的普通攻擊命中 → 立即熄滅（大招段不套用此清除規則）
    enemy.weakState = null;
  }

  if (killed) {
    killEnemy(game, enemy, elementColor, opts);
    return { killed: true, hitstop: 0, brokeLayer, damage: dmg, weak };
  }

  // 頂鍋哥布林：血量過半時預約 0.50s 後掉鍋（錯開命中瞬間音效）；dead 時自動取消
  if (enemy.type === 'goblin' && !enemy.potGone && !enemy.pendingDropTimer && enemy.hp <= enemy.maxHp * 0.5) {
    enemy.pendingDropTimer = 0.50;
    enemy.pendingDropType = 'pot';
  }

  // 抱南瓜小怪：血量過半時預約 0.50s 後掉南瓜（錯開命中瞬間音效）；dead 時自動取消
  if (enemy.type === 'pumpkin' && !enemy.pumpkinGone && !enemy.pendingDropTimer && enemy.hp <= enemy.maxHp * 0.5) {
    enemy.pendingDropTimer = 0.50;
    enemy.pendingDropType = 'pumpkin';
  }

  let hitstop = 0;
  if (def.kind === 'mob') {
    hitstop = opts.level >= 3 ? cfg.hitstop.max : rand(cfg.hitstop.min, cfg.hitstop.max);
  } else if (def.kind === 'knight') {
    if (enemy.state === 'windup') {
      // 蓄力預警期間霸體：普通受擊與硬直均不可打斷，只扣血與受擊閃光，蓄力照常完成並準時發射
      hitstop = cfg.hitstop.max;
    } else {
      // 非蓄力時：0.3–0.5s 受擊硬直
      enemy.state = 'stun';
      enemy.afterStun = enemy.x <= enemy.stopX ? 'gnaw' : 'walk';
      enemy.stunTimer = Math.max(enemy.stunTimer, rand(0.3, 0.5));
      hitstop = cfg.hitstop.max;
    }
  } else if (def.kind === 'boss') {
    hitstop = cfg.hitstop.boss;
  }

  if (brokeLayer && def.kind === 'boss') {
    // 破防大硬直 1.0s，打斷蓄力
    if (enemy.state === 'windup') enemy.cancelWindup();
    enemy.state = 'stun';
    enemy.afterStun = 'stand';
    enemy.stunTimer = def.breakStun;
    enemy.breakFlash = 0.5;
    game.addShake(0.6);
    game.addFloatingText('破防！', enemy.x, enemy.footY - enemy.height * 0.9, '#fff07a', 48);
    game.particles.spawnBurst(enemy.x, enemy.footY - enemy.height * 0.55, '#ff7af0', 24, { speed: 440, size: 8 });
    game.clock.addHitstop(0.08, cfg.hitstop.cap);
    hitstop = Math.max(hitstop, 0.08);
    sound.play('boss_break');
  }

  return { killed: false, hitstop, brokeLayer, damage: dmg, weak };
}

export function killEnemy(game, enemy, elementColor, opts = {}) {
  if (!enemy.alive) return;
  enemy.alive = false;
  const def = enemy.def;
  game.onEnemyKilled(enemy, elementColor);
  // 延遲 0.09s 精準排程，避開同一毫秒命中爆炸聲的遮蔽；soundManager 內建 50ms 防爆音冷卻
  if (def.kind !== 'boss') sound.play('enemy_die', { delay: 0.09 });

  if (def.kind === 'mob') {
    // LF2 高拋物線旋轉擊飛；落地彈跳後化作金幣星星粒子
    game.corpses.spawnKnockback(game, enemy, { flashColor: elementColor });
  } else if (def.kind === 'knight') {
    // 通知中怪共享排程：若被擊殺者正在蓄力 → 取消本次攻擊並設共享冷卻 1.5s；否則僅從接力池移除
    if (game.spawner && game.spawner.onKnightKilled) game.spawner.onKnightKilled(enemy);
    game.corpses.spawnKnightFall(game, enemy);
    game.particles.spawnCoinRain(enemy.x, enemy.footY - enemy.height * 0.5, 24, enemy.height * 0.35);
    game.clock.addSlowmo(0.15, 0.25);
    game.addShake(0.35);
    game.addFloatingText('擊破！', enemy.x, enemy.footY - enemy.height - 30, '#ffd27a', 34);
  } else if (def.kind === 'boss') {
    game.onBossKilled(enemy, elementColor);
  }
}