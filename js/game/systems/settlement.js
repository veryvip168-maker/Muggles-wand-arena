import { GAME_CONFIG } from '../../core/config.js';

// 純清場推進：唯一通關方式為擊殺關底 Boss（無時間截止、無終極一擊）
export function computeSettlement(game) {
  const energy = Math.round(game.barrier.energy);
  const stars = energy >= GAME_CONFIG.barrier.stars3 ? 3 : energy >= GAME_CONFIG.barrier.stars2 ? 2 : 1;
  const timeUsed = game.matchTime;
  return {
    victory: true,
    method: '擊殺關底 Boss',
    methodKey: 'boss',
    stars,
    energy,
    maxEnergy: GAME_CONFIG.barrier.max,
    timeUsed,
    kills: game.stats.kills,
    ults: game.stats.ults,
    lv3: game.stats.lv3,
  };
}
