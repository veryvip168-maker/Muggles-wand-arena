// 已處理並放入 assets/ 的資源清單（key -> 檔名）；啟動時自動載入替換占位
// 未列出的 key 直接使用幾何占位，不會產生 404 請求
export const ASSET_FILES = {
  // bg.jpg 已停用：主場景恢復使用程序化深藍夜空背景（見 js/game/render/background.js）
  dad_idle: 'dad_idle.png',
  dad_thrust: 'dad_thrust.png',
  dad_cast: 'dad_cast.png',
  dad_guard: 'dad_guard.png',
  dad_cutin: 'dad_cutin.png',
  // 怪物／Boss 貼圖（tools/process_assets.py 去背正規化；1024×1024 RGBA）
  mummy: 'mummy.png',
  goblin_pot: 'goblin_pot.png',
  goblin_nopot: 'goblin_nopot.png',
  pumpkin: 'pumpkin.png',
  pumpkin_nopumpkin: 'pumpkin_nopumpkin.png',
  knight: 'knight.png',
  boss: 'boss.png',
};

// 相容舊介面（key 陣列）
export const AVAILABLE_ASSETS = Object.keys(ASSET_FILES);
