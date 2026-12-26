// 敵方施法節奏共用公式（寫死在底層；面板只提供施法間隔 interval）
//   T_react  = clamp(interval × 0.5, 3.0, 6.5)   從蓄力預警光圈亮起 → 彈道抵達護盾邊界的總反應時間
//   windup   = clamp(T_react × 0.4, 1.2, 2.2)    蓄力預警（前搖）時長
//   flight   = T_react - windup                  彈道飛行時長（精準抵達護盾邊界平面才結算）
//   nextWindupDelay = max(interval - windup, flight + 0.8)
//     = 發射後到「下一輪前搖啟動」的間隔；確保上一發彈道結算（= 發射 + flight）後至少 0.8s 才開始下一輪前搖，
//       杜絕同一排程內連續兩發彈道在空中重疊（等效發射週期 = max(interval, T_react + 0.8)）。
export function computeCastTiming(interval) {
  const i = Math.max(0.001, Number(interval) || 0);
  const react = Math.min(6.5, Math.max(3.0, i * 0.5));
  const windup = Math.min(2.2, Math.max(1.2, react * 0.4));
  const flight = react - windup;
  const nextWindupDelay = Math.max(i - windup, flight + 0.8);
  return { interval: i, react, windup, flight, nextWindupDelay };
}
