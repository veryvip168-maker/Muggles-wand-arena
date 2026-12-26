// 純 X 軸索敵：完全無視兵線 / Y 軸，最靠左（離防線最近）優先
// 命中幀才選取目標 → 天然防鞭屍重定向（原目標已死不在此清單中）
// 雙向螢幕可視範圍規則：只有進入畫面可視範圍（x <= width - visibleMarginX）的怪物才可被鎖定
import { isVisibleX } from '../../core/utils.js';

export function isTargetable(enemy) {
  return !!enemy && enemy.alive && isVisibleX(enemy.x);
}

export function selectTargets(enemies, count) {
  const alive = enemies.filter((e) => isTargetable(e));
  alive.sort((a, b) => (a.x - b.x) || (a.id - b.id));
  return alive.slice(0, Math.max(0, count));
}

export function nearestTarget(enemies) {
  return selectTargets(enemies, 1)[0] || null;
}
