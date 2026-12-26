// 元素法師貼圖正規化錨點與法杖尖端座標（由 tools/process_assets.py 產生）
// 四張戰鬥動作圖（dad_idle / dad_thrust / dad_cast / dad_guard）皆輸出為 1024×1024，
// 深色角色本體（兜帽頂到靴底）統一為 680px、靴底基準線 Y=900、身體中心 X=480。
// 遊戲端以固定比例 player.height / 680 繪製，切換動作時人物大小與腳底高度完全一致。
export const DAD_SPRITE_NORM = {
  canvasW: 1024,
  canvasH: 1024,
  centerX: 480,
  baselineY: 900,
  bodyH: 680,
};

// wandTip：正規化畫布上的法杖寶石／杖頭中心（用於魔法陣、聚氣光球、弧光與元素施放起點對齊）
export const DAD_SPRITE_META = {
  dad_idle: { wandTip: { x: 815, y: 410 } },
  dad_thrust: { wandTip: { x: 915, y: 490 } },
  dad_cast: { wandTip: { x: 840, y: 270 } },
  dad_guard: { wandTip: { x: 712, y: 215 } },
};

export function getSpriteDisplayScale(playerHeight) {
  return playerHeight / DAD_SPRITE_NORM.bodyH;
}

// 回傳該貼圖法杖尖端在「玩家 local 座標（原點＝腳底中心，y 向上為負）」的位置；無資料則 null
export function getSpriteWandTipLocal(playerHeight, spriteKey) {
  const meta = DAD_SPRITE_META[spriteKey];
  if (!meta || !meta.wandTip) return null;
  const s = getSpriteDisplayScale(playerHeight);
  return {
    x: (meta.wandTip.x - DAD_SPRITE_NORM.centerX) * s,
    y: (meta.wandTip.y - DAD_SPRITE_NORM.baselineY) * s,
  };
}

// 以腳底中心為原點繪製正規化貼圖（呼叫前 ctx 已 translate 到 player.x / footY）
// 柔和暖金色外發光輪廓光（依 PNG alpha 輪廓發光），讓深色兜帽長袍與背景石台分離、浮出前景
export function drawDadSprite(ctx, img, playerHeight, bobOffset = 0) {
  if (!img) return false;
  const s = getSpriteDisplayScale(playerHeight);
  ctx.save();
  ctx.shadowColor = 'rgba(255, 215, 120, 0.55)';
  ctx.shadowBlur = 14;
  ctx.drawImage(
    img,
    -DAD_SPRITE_NORM.centerX * s,
    -DAD_SPRITE_NORM.baselineY * s + bobOffset,
    DAD_SPRITE_NORM.canvasW * s,
    DAD_SPRITE_NORM.canvasH * s
  );
  ctx.restore();
  ctx.shadowBlur = 0;
  return true;
}