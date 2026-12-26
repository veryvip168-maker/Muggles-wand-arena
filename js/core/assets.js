// 可選圖片載入：assets/manifest.js 定義 key -> 檔名；啟動時載入並替換占位
// 未列出的 key 直接使用幾何占位，不會產生 404 請求
import { ASSET_FILES, AVAILABLE_ASSETS } from '../../assets/manifest.js';

const images = new Map();

function fileForKey(key) {
  if (ASSET_FILES && typeof ASSET_FILES === 'object' && ASSET_FILES[key]) return ASSET_FILES[key];
  if (Array.isArray(AVAILABLE_ASSETS) && AVAILABLE_ASSETS.includes(key)) return `${key}.png`;
  return null;
}

export function loadOptionalAssets(keys) {
  const list = Array.isArray(keys) && keys.length
    ? keys
    : (ASSET_FILES && typeof ASSET_FILES === 'object' ? Object.keys(ASSET_FILES) : (AVAILABLE_ASSETS || []));
  for (const key of list) {
    const file = fileForKey(key);
    if (!file) continue;
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0) images.set(key, img);
    };
    img.onerror = () => {};
    img.src = `assets/${file}`;
  }
}

export function getAsset(key) {
  return images.get(key) || null;
}
