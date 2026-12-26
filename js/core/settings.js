// 遊戲設置：6 項滑桿定義、預設值、範圍/步進校正、localStorage 記憶
export const SETTINGS_STORAGE_KEY = 'magicDefense.settings.v1';

export const SETTING_DEFS = [
  { key: 'totalWaves', label: 'Boss 前總波數', min: 3, max: 15, step: 1, default: 5, unit: '波', decimals: 0 },
  { key: 'smallWalkBase', label: '小怪初始步行時間（第 1 波）', min: 30, max: 180, step: 10, default: 70, unit: '秒', decimals: 0 },
  { key: 'midWalkBase', label: '中怪初始步行時間（第 1 波）', min: 30, max: 180, step: 10, default: 90, unit: '秒', decimals: 0 },
  { key: 'walkGrowthK', label: '波次步行時間遞增係數', min: 0.1, max: 0.9, step: 0.1, default: 0.8, unit: '', decimals: 1 },
  { key: 'midCastInterval', label: '中怪共享施法間隔（Boss 間隔自動 = 0.6 倍）', min: 5, max: 30, step: 1, default: 13, unit: '秒', decimals: 0 },
  { key: 'bossHpMul', label: 'Boss 血量倍數（相對最後一波總血量）', min: 1.2, max: 2.0, step: 0.1, default: 1.5, unit: '倍', decimals: 1 },
  // 音量滑桿（即時生效、即時持久化；0% 完全靜音）
  { key: 'sfxVolume', label: '音效音量', min: 0, max: 100, step: 1, default: 75, unit: '%', decimals: 0, live: true },
  { key: 'bgmVolume', label: '背景音樂音量', min: 0, max: 100, step: 1, default: 40, unit: '%', decimals: 0, live: true },
];

export function getDefaultSettings() {
  const out = {};
  for (const def of SETTING_DEFS) out[def.key] = def.default;
  return out;
}

// 將單一數值量化到 min/max/step（避免 0.30000000000000004 等浮點尾差）
export function quantizeSetting(def, value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return def.default;
  const clamped = Math.min(def.max, Math.max(def.min, n));
  const steps = Math.round((clamped - def.min) / def.step);
  const q = Math.min(def.max, Math.max(def.min, def.min + steps * def.step));
  return Number(q.toFixed(def.decimals));
}

export function clampSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const def of SETTING_DEFS) {
    out[def.key] = src[def.key] === undefined ? def.default : quantizeSetting(def, src[def.key]);
  }
  return out;
}

export function formatSettingValue(def, value) {
  const v = quantizeSetting(def, value);
  const text = def.decimals > 0 ? v.toFixed(def.decimals) : String(Math.round(v));
  return def.unit ? `${text} ${def.unit}` : text;
}

export function loadSettings() {
  try {
    if (typeof localStorage === 'undefined') return getDefaultSettings();
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return getDefaultSettings();
    return clampSettings(JSON.parse(raw));
  } catch (err) {
    return getDefaultSettings();
  }
}

export function saveSettings(settings) {
  const clamped = clampSettings(settings);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(clamped));
    }
  } catch (err) {
    /* 私密瀏覽或儲存空間不可用時靜默忽略，仍套用本次設定 */
  }
  return clamped;
}

export function resetSettings() {
  const d = getDefaultSettings();
  saveSettings(d);
  return d;
}