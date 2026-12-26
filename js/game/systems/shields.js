// 防禦咒智能補盾（定案：無連擊計數、不疊加多層盾）
// 順序：自己 → 冰系法師 → 戰士（3 人模式）；全員有盾 → 刷新最早獲得者（grantSeq 最小）
//
// 護盾幾何（視覺／碰撞／格擋邊界的唯一真實來源）：
//   圓心 = (player.x, player.footY - player.height * 0.5)
//   半徑 R = player.height * GAME_CONFIG.defense.shieldRadiusRatio
//   右側外緣邊界 X = player.x + R
//   敵方彈道飛抵此 X 平面即判定格擋，精確解出貝茲曲線交點並停在邊界銷毀（絕不穿入護盾內部）
import { GAME_CONFIG } from '../../core/config.js';
import { rand } from '../../core/utils.js';
import { sound } from '../../audio/soundManager.js';

let seq = 0;

export function resetShieldSeq() {
  seq = 0;
}

export function getShieldRadius(player) {
  return player.height * GAME_CONFIG.defense.shieldRadiusRatio;
}

export function getShieldCenter(player) {
  return { x: player.x, y: player.footY - player.height * 0.5 };
}

export function getShieldBoundaryX(player) {
  return player.x + getShieldRadius(player);
}

// 是否存在「敵方蓄力鎖定該玩家」或「飛行中彈道鎖定該玩家」的威脅
export function isThreatened(player, game) {
  for (const e of game.enemies) {
    if (e.alive && e.state === 'windup' && e.windupTarget === player) return true;
  }
  for (const p of game.projectiles.active) {
    if (p.active && p.target === player) return true;
  }
  return false;
}

function candidatesFor(caster, game) {
  const list = [caster];
  for (const p of game.players) {
    if (p !== caster && p.character.id === 'elsa' && !list.includes(p)) list.push(p);
  }
  for (const p of game.players) {
    if (p !== caster && p.character.id === 'mom' && !list.includes(p)) list.push(p);
  }
  return list;
}

export function castDefense(game, caster) {
  const candidates = candidatesFor(caster, game);
  let target = candidates.find((p) => !p.shield);
  if (!target) {
    // 全員有盾：刷新最早獲得者（grantSeq 最小，平手依候選順序）
    target = candidates.reduce((best, p) => (p.shield.grantSeq < best.shield.grantSeq ? p : best));
  }
  const latched = isThreatened(target, game);
  target.shield = {
    remainingHits: 1, // 保留欄位備用（單層盾設計）
    grantSeq: ++seq,
    mode: latched ? 'latched' : 'timed',
    timer: latched ? Infinity : GAME_CONFIG.defense.duration,
  };
  const center = getShieldCenter(target);
  game.particles.spawnBurst(center.x, center.y, '#7fe3ff', 14, { speed: 190, size: 6 });
  game.addFloatingText(latched ? '護盾展開（鎖定威脅）' : '護盾展開', target.x, target.footY - target.height - 34, '#9fe8ff', 24);
  sound.play('shield_open');
  return target;
}

export function updateShields(game, player, dt) {
  const s = player.shield;
  if (!s) return;
  if (s.mode === 'latched') {
    if (!isThreatened(player, game)) {
      // 威脅已解除 → 轉為 2 秒計時
      s.mode = 'timed';
      s.timer = GAME_CONFIG.defense.duration;
    }
    return;
  }
  s.timer -= dt;
  if (s.timer <= 0) {
    player.shield = null;
    const center = getShieldCenter(player);
    game.particles.spawnBurst(center.x, center.y, '#7fe3ff', 8, { speed: 120, size: 4 });
    sound.play('shield_fade');
  }
}

// 護盾邊界格擋特效（首發消耗護盾與同批次其餘彈道共用；不直接改動護盾狀態）
function spawnShieldImpactFx(game, contact, opts = {}) {
  const ringScale = opts.ringScale ?? 1;
  const pScale = opts.particleScale ?? 1;
  // 高亮度雙層擴散光環（effects.drawShieldBlocks 繪製；ringScale 讓多發齊射的光環錯開大小）
  game.addShieldBlock(contact.x, contact.y, ringScale);

  // 護盾能量碎片（旋轉矩形／星形）
  const shardCount = Math.max(4, Math.round(8 * pScale));
  for (let i = 0; i < shardCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = rand(240, 540);
    game.particles.spawn({
      x: contact.x + rand(-6, 6),
      y: contact.y + rand(-6, 6),
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s - 90,
      gravity: 950,
      drag: 1.2,
      life: rand(0.35, 0.62),
      size: rand(8, 14),
      color: i % 2 ? '#bff4ff' : '#ffffff',
      shape: i % 3 === 0 ? 'star' : 'rect',
      rot: rand(0, 6.28),
      vr: rand(-12, 12),
      glow: true,
      fade: true,
    });
  }
  // 火花爆裂
  game.particles.spawnBurst(contact.x, contact.y, '#e8fbff', Math.max(4, Math.round(12 * pScale)), { speed: 380, size: 6, glow: true, gravity: 420 });
  game.particles.spawnBurst(contact.x, contact.y, '#7fe3ff', Math.max(3, Math.round(10 * pScale)), { speed: 280, size: 7, glow: true, gravity: 520 });

  if (opts.text !== false) game.addFloatingText('格擋！', contact.x, contact.y - 90, '#bff4ff', 32);
  if (opts.shake) game.addShake(opts.shake);
}

// 首發格擋（目標有有效護盾）：消耗 1 次 remainingHits；若為齊射（volleyId）則記錄
// target.blockedVolleyId，讓同批次其餘彈道抵達時也判定格擋成功且不額外消耗護盾。
export function blockProjectileAtShield(game, target, contact, opts = {}) {
  if (!target || !target.shield) return false;
  target.shield.remainingHits -= 1;
  if (opts.volleyId != null) target.blockedVolleyId = opts.volleyId;

  spawnShieldImpactFx(game, contact, { ringScale: 1, particleScale: 1, text: true, shake: 0.18 });

  if (target.shield.remainingHits <= 0) {
    target.shield = null;
    game.particles.spawnBurst(contact.x, contact.y, '#7fe3ff', 8, { speed: 200, size: 5 });
  }
  return true;
}

// 同一批次（volleyId）其餘彈道：格擋成功但不消耗護盾次數、不重複顯示「格擋！」飄字；
// 光環大小略為錯開、粒子略減、震屏減弱，避免多發完全重疊或震暈。
export function blockVolleyFollowup(game, contact) {
  const ringScale = 0.72 + Math.random() * 0.26;
  spawnShieldImpactFx(game, contact, { ringScale, particleScale: 0.72, text: false, shake: 0.05 });
  return true;
}