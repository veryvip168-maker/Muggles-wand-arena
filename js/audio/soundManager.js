// Web Audio 雙軌音效與雙場景 BGM 系統（本地真檔優先、零依賴合成 fallback）
// 本地音檔掛載（assets/audio/manifest.js，21 檔）：
//   - 首次解鎖／開始遊戲於背景一次預載全部音檔；極早期尚未載完先播合成 fallback（零延遲）
//   - 解碼後自動頭尾去空白（保留頭 2ms／尾 5ms）＋RMS 0.16 響度統一（峰值上限 0.92）
//   - 雙軌疊加（cast_* / shield_open / ult_cutin）、maxDuration 限時＋線性淡出
//   - 真檔 SFX 僅送 0.05 微量混響；真檔 BGM 直通繞過合成 Delay 回音與大廳混響
//   - 三系持續弱點環境音：全場同系最多 1 聲道、0.15s 淡入／淡出、暫停與結算同步停止
//   - 任一檔案載入失敗（含 file://）整個 key 永久回退內建合成，不反覆 fetch
// 合成 fallback／電影感升級（第二輪）：
//   - 共用古堡大廳 ConvolverNode 混響（1.6s 程式生成立體聲脈衝響應，reverbGain 0.42；送量 0.45~0.70 → 實際濕聲 20%~30%）
//   - 藍牙低頻甜區 125→58Hz / 190→85Hz 雙層 Sub-bass + WaveShaper 軟飽和重擊 bus
//   - _shimmer 星塵粒子串、_whoosh 高共振粉紅噪音掃頻、FM 護盾、D 小調 64 步雙段 BGM
//   - 次低音 Punch、±3% 音高微隨機、FM 金屬魔法護盾、寫實金屬裝備掉落
//   - BGM：Celesta 鋼片琴＋450Hz 低通大提琴鋪底；Boss 低音撥弦＋定音鼓＋低頻銅管（避開 800–3500Hz）
//   - 跨線登場音（全域 0.60s 冷卻、最多 2 併發）、enemy_die 延遲 0.09s 精準排程、Boss 死亡 boss_die
// 無 AudioContext（Node、舊瀏覽器、尚未解鎖）時全部方法靜默安全降級
import { AUDIO_FILES } from '../../assets/audio/manifest.js';

const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const nowMs = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
const getAudioCtor = () => {
  if (typeof window !== 'undefined') return window.AudioContext || window.webkitAudioContext || null;
  if (typeof globalThis !== 'undefined') return globalThis.AudioContext || globalThis.webkitAudioContext || null;
  return null;
};

// 真檔 SFX 送入古堡混響的濕聲送量（極微量，保留本地音檔清晰度）
const REAL_SFX_REVERB = 0.05;
// 音檔前處理參數：頭尾去空白門檻、保留 padding、RMS 目標與峰值上限
const TRIM_THRESHOLD = 0.025;
const TRIM_PRE_PAD = 0.002;
const TRIM_POST_PAD = 0.005;
const TARGET_RMS = 0.16;
const MAX_PEAK = 0.92;
const WEAK_LOOP_FADE = 0.15;
const WEAK_ELEMENTS = ['fire', 'lightning', 'water'];

// 解析 manifest 項目：支援單一檔名字串、單軌物件、軌道陣列、{ tracks:[...], ... } 包裝
function _normalizeTrack(item, defaults = {}) {
  if (typeof item === 'string') {
    if (!item) return null;
    return {
      file: item,
      gain: defaults.gain != null ? Number(defaults.gain) : 1,
      maxDuration: defaults.maxDuration != null ? Number(defaults.maxDuration) : null,
      fadeOut: defaults.fadeOut != null ? Number(defaults.fadeOut) : null,
      loop: !!defaults.loop,
      offset: 0,
    };
  }
  if (!item || typeof item !== 'object' || !item.file) return null;
  const pick = (prop, fallback) => (item[prop] != null ? item[prop] : fallback);
  const gain = Number(pick('gain', defaults.gain != null ? defaults.gain : 1));
  const maxRaw = pick('maxDuration', defaults.maxDuration);
  const fadeRaw = pick('fadeOut', defaults.fadeOut);
  const offRaw = pick('offset', defaults.offset);
  const offset = offRaw != null && Number.isFinite(Number(offRaw)) && Number(offRaw) >= 0 ? Number(offRaw) : 0;
  return {
    file: String(item.file),
    gain: Number.isFinite(gain) ? gain : 1,
    maxDuration: maxRaw != null && Number.isFinite(Number(maxRaw)) && Number(maxRaw) > 0 ? Number(maxRaw) : null,
    fadeOut: fadeRaw != null && Number.isFinite(Number(fadeRaw)) && Number(fadeRaw) >= 0 ? Number(fadeRaw) : null,
    loop: pick('loop', defaults.loop) != null ? !!pick('loop', defaults.loop) : false,
    offset,
  };
}

// 將 manifest 中單一 key 的設定正規化為軌道陣列（雙軌即同時播放所有軌道）
export function resolveAudioTracks(entry) {
  if (entry == null) return [];
  if (Array.isArray(entry)) return entry.map((t) => _normalizeTrack(t)).filter(Boolean);
  if (typeof entry === 'string') {
    const t = _normalizeTrack(entry);
    return t ? [t] : [];
  }
  if (typeof entry === 'object') {
    if (Array.isArray(entry.tracks)) {
      return entry.tracks.map((t) => _normalizeTrack(t, entry)).filter(Boolean);
    }
    const t = _normalizeTrack(entry);
    return t ? [t] : [];
  }
  return [];
}

// 各音效送入古堡大廳混響的濕聲送量（0~1；實際濕聲再乘共用 reverbGain 0.42 → 約 20%~30%）
const SYNTH_REVERB = {
  wave_start: 0.55,
  boss_spawn: 0.65,
  boss_die: 0.7,
  knight_spawn: 0.45,
  knight_charge: 0.5,
  charge_lv1: 0.45,
  charge_lv2: 0.48,
  charge_lv3: 0.52,
  voice_fire: 0.55,
  voice_water: 0.52,
  voice_lightning: 0.58,
  cast_fire: 0.55,
  cast_water: 0.52,
  cast_lightning: 0.58,
  hit_fire: 0.45,
  hit_water: 0.45,
  hit_lightning: 0.55,
  hit_weak: 0.6,
  drop_gear: 0.45,
  shield_open: 0.65,
  shield_block: 0.65,
  shield_fade: 0.5,
  barrier_hit: 0.4,
  barrier_overload: 0.55,
  ult_cutin: 0.6,
  ult_impact: 0.55,
  ult_finisher: 0.72,
  enemy_die: 0.55,
  boss_break: 0.6,
  victory: 0.68,
  mummy_enter: 0.55,
  goblin_enter: 0.55,
  pumpkin_enter: 0.58,
  warp_arrive: 0.6,
};

// ── bgm_normal：D 小調／和聲小調（含 C# 升七音）16 小節 A/B 雙段，64 步（約 20.5s）──
// 主旋律（Celesta）：A 段 0~31 神秘獨奏；B 段 32~63 弦樂高音聲部加入對話
// 音高：D5=74、C#5=73、Bb5=82、C#6=85、D6=86
const NORMAL_MELODY = [
  // A 段 bars 1-8
  74, 77, 81, 79,
  77, 74, 73, 76,
  74, 77, 82, 81,
  79, 77, null, 74,
  79, 82, 81, 77,
  74, 77, 79, 76,
  74, 76, 79, 81,
  81, 79, 73, 76,
  // B 段 bars 9-16
  86, 81, 79, 77,
  76, 74, 77, 81,
  82, 85, 84, 82,
  77, 74, 76, 79,
  79, 82, 86, 82,
  81, 79, 77, 74,
  76, 79, 81, 85,
  84, 81, 79, 74,
];
// B 段高音弦樂對答（32 步）
const NORMAL_STRINGS_B = [
  69, null, 74, null,
  65, null, 69, null,
  70, null, 74, null,
  65, null, 70, null,
  67, null, 74, null,
  70, null, 74, null,
  69, null, 73, null,
  64, null, 73, null,
];
// 16 小節和聲進行：Dm → Bbmaj7 → Gm7 → A7sus4 → A7（含 B 段變奏）
const NORMAL_PROG = [
  { bass: 38, pad: [50, 57, 62, 65] },
  { bass: 38, pad: [50, 57, 62, 65] },
  { bass: 46, pad: [46, 53, 58, 62, 65] },
  { bass: 46, pad: [46, 53, 58, 62, 65] },
  { bass: 43, pad: [43, 50, 55, 58, 62] },
  { bass: 43, pad: [43, 50, 55, 58, 62] },
  { bass: 45, pad: [45, 52, 57, 62, 64] },
  { bass: 45, pad: [45, 52, 57, 61, 64] },
  { bass: 38, pad: [50, 57, 62, 65] },
  { bass: 46, pad: [46, 53, 58, 62, 65] },
  { bass: 43, pad: [43, 50, 55, 58, 62] },
  { bass: 45, pad: [45, 52, 57, 62, 64] },
  { bass: 45, pad: [45, 52, 57, 61, 64] },
  { bass: 38, pad: [50, 57, 62, 65] },
  { bass: 43, pad: [43, 50, 55, 58, 62] },
  { bass: 45, pad: [45, 52, 57, 61, 64] },
];
// ── bgm_boss：D 小調急促切分 64 步（約 14s）戰歌 ──
// 低音大提琴跳弓 ostinato（A2~A3 = 110~220Hz 藍牙清晰低音區）
const BOSS_OSTINATO = [
  50, 50, 53, 50,
  57, 55, 53, 50,
  46, 46, 50, 46,
  53, 50, 46, 50,
  55, 55, 53, 50,
  55, 53, 50, 53,
  45, 45, 49, 45,
  52, 49, 45, 52,
  50, 53, 57, 53,
  50, 50, 53, 57,
  46, 50, 53, 50,
  46, 50, 53, 57,
  55, 53, 50, 53,
  45, 49, 52, 57,
  50, 53, 57, 53,
  57, 53, 49, 45,
];
const BOSS_BRASS_CHORDS = [
  [38, 45, 50], [38, 45, 50],
  [46, 53, 58], [46, 53, 58],
  [43, 50, 55], [43, 50, 55],
  [45, 52, 57], [45, 52, 57],
  [38, 45, 50], [38, 45, 50],
  [46, 53, 58], [46, 53, 58],
  [43, 50, 55], [45, 52, 57],
  [38, 45, 50], [45, 52, 57],
];
const BOSS_THEME_DM = [62, 65, 69, 70, 69, 65, 64, 61, 62, 65, 69, 72, 70, 69, 65, 64];
const SHIMMER_NOTES = [1479.98, 1568, 1760, 1975.5, 2093, 2349, 2637, 3136, 3520, 4186];

export class SoundManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.bgmGain = null;
    this.limiter = null;
    this.convolver = null;
    this.reverbGain = null;
    this.shaperInput = null;
    this.shaper = null;
    this.shaperOut = null;
    this.sfxMix = null; // 大招 20ms 靜音真空用的 SFX+混響總線（BGM 不受影響）
    this.unlocked = false;

    this.sfxVolume = 0.75;
    this.bgmVolume = 0.4;
    this.paused = false;
    this.bgmDuck = 1; // 大招 BGM 避讓倍率（1 = 正常，0.2 = Ducking 至 20%）

    // 本地音檔快取：fileBuffers（檔名 → 去空白＋RMS 統一後的 AudioBuffer）、
    // sfxBuffers（key → 完整軌道陣列 [{ file, gain, maxDuration, fadeOut, buffer }]）
    this.fileBuffers = new Map();
    this.fileLoading = new Map();
    this.failedFiles = new Set();
    this.sfxBuffers = new Map();
    this.bufferLoading = new Map();
    this.failedKeys = new Set();
    this.preloadPromise = null;
    this.lastPlayed = new Map();
    this.noiseBuffer = null;
    this.pinkNoiseBuffer = null;

    // 三系持續弱點環境音（全場同元素最多 1 聲道，淡入／淡出 0.15s）
    this.weakLoops = {
      fire: { source: null, gain: null, baseGain: 0, state: 'idle', token: 0 },
      lightning: { source: null, gain: null, baseGain: 0, state: 'idle', token: 0 },
      water: { source: null, gain: null, baseGain: 0, state: 'idle', token: 0 },
    };

    this._synthVol = 1;
    this._synthReverb = 0;
    this.bgmScene = 'none';
    this.pendingBgmScene = null;
    this.bgmEntry = null;

    // 怪物跨線登場音：全域冷卻 0.60s、併發上限 2
    this.enterCooldownUntil = 0;
    this.enterVoices = [];
  }

  // ── 音量與靜音（0～100 → 0～1；0% 完全靜音）──
  setVolumesFromSettings(settings) {
    if (!settings) return;
    this.setVolumes(settings.sfxVolume, settings.bgmVolume);
  }

  setVolumes(sfxPct, bgmPct) {
    if (sfxPct != null && Number.isFinite(Number(sfxPct))) this.sfxVolume = clamp(Number(sfxPct), 0, 100) / 100;
    if (bgmPct != null && Number.isFinite(Number(bgmPct))) this.bgmVolume = clamp(Number(bgmPct), 0, 100) / 100;
    this._applyGains();
  }

  _applyGains() {
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      if (this.sfxGain) {
        const g = this.sfxGain.gain;
        if (g.cancelScheduledValues) g.cancelScheduledValues(t);
        g.setTargetAtTime(this.sfxVolume, t, 0.02);
      }
      if (this.bgmGain) {
        const target = this.bgmVolume * (this.paused ? 0.5 : 1) * (this.bgmDuck != null ? this.bgmDuck : 1);
        const g = this.bgmGain.gain;
        if (g.cancelScheduledValues) g.cancelScheduledValues(t);
        g.setTargetAtTime(target, t, 0.04);
      }
    } catch (err) {
      /* 忽略 */
    }
  }

  // 平順調整 BGM 匯流排增益（Ducking 0.15s 壓低至 20%；恢復 0.60s）
  _rampBgmGain(duration = 0.15) {
    if (!this.ctx || !this.bgmGain) return;
    try {
      const t = this.ctx.currentTime;
      const target = this.bgmVolume * (this.paused ? 0.5 : 1) * (this.bgmDuck != null ? this.bgmDuck : 1);
      const g = this.bgmGain.gain;
      if (g.cancelScheduledValues) g.cancelScheduledValues(t);
      g.setValueAtTime(Math.max(0.0001, g.value), t);
      g.linearRampToValueAtTime(target, t + Math.max(0.01, duration));
    } catch (err) {
      /* 忽略 */
    }
  }

  // 大招啟動：BGM 避讓至原音量 20%（0.15s）
  duckBgm(duration = 0.15) {
    this.bgmDuck = 0.2;
    this._rampBgmGain(duration);
  }

  // 大招與餘韻結束：BGM 平順恢復原音量（0.60s）；相容暫停 ×0.5 與勝利淡出
  unduckBgm(duration = 0.6) {
    if (this.bgmDuck === 1) return;
    this.bgmDuck = 1;
    this._rampBgmGain(duration);
  }

  setPaused(paused) {
    const p = !!paused;
    if (this.paused === p) return;
    this.paused = p;
    this._applyGains();
    // 暫停時同步停止持續弱點環境音；恢復後由 updateWeakLoops 自動重新淡入
    if (p) this.stopWeakLoops(WEAK_LOOP_FADE);
  }

  // 大招 Cut-in 0.78s 收束：SFX+混響總線短暫歸零 20ms（BGM 不受影響），製造爆發前真空感
  _scheduleVacuum(at, duration = 0.02) {
    if (!this.ctx || !this.sfxMix) return;
    try {
      const g = this.sfxMix.gain;
      const t = Math.max(this.ctx.currentTime, at);
      g.setValueAtTime(1, Math.max(this.ctx.currentTime, t - 0.006));
      g.linearRampToValueAtTime(0.0001, t);
      g.setValueAtTime(0.0001, t + duration);
      g.linearRampToValueAtTime(1, t + duration + 0.006);
    } catch (err) {
      /* 忽略 */
    }
  }

  // ── 程式生成古堡大廳立體聲脈衝響應（約 1.6s 指數衰減，低通暗化）──
  _makeImpulseResponse(ctx, seconds = 1.6, decay = 2.8) {
    const sr = ctx.sampleRate || 44100;
    const len = Math.max(1, Math.floor(sr * seconds));
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let smooth = 0;
      for (let i = 0; i < len; i++) {
        const p = i / len;
        const env = Math.pow(1 - p, decay);
        const raw = Math.random() * 2 - 1;
        smooth = smooth * 0.62 + raw * 0.38; // 暗化高頻，較像石造城堡大廳
        data[i] = smooth * env;
      }
    }
    return buf;
  }

  // 輕度暖飽和失真曲線（WaveShaperNode）：重擊 bus 經軟飽和後再進 sfxGain，產生藍牙音響可聽到的諧波
  _makeSoftClipCurve(n = 1024) {
    const curve = new Float32Array(n);
    const k = 1.9;
    const norm = Math.tanh(k);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(k * x) / norm;
    }
    return curve;
  }

  // ── 首次手勢解鎖 AudioContext ──
  unlock() {
    const Ctor = getAudioCtor();
    if (!Ctor) return false;
    try {
      if (!this.ctx) {
        const ctx = new Ctor();
        this.ctx = ctx;
        const master = ctx.createGain();
        master.gain.value = 0.9;
        // 放寬母帶壓縮：保留打擊瞬間與混響尾巴的動態張力
        if (ctx.createDynamicsCompressor) {
          const comp = ctx.createDynamicsCompressor();
          comp.threshold.value = -8;
          comp.knee.value = 12;
          comp.ratio.value = 4;
          comp.attack.value = 0.008;
          comp.release.value = 0.3;
          master.connect(comp);
          comp.connect(ctx.destination);
          this.limiter = comp;
        } else {
          master.connect(ctx.destination);
        }
        this.master = master;
        this.sfxGain = ctx.createGain();
        this.bgmGain = ctx.createGain();
        // SFX + 混響共用 sfxMix（BGM 直通 master，不受大招 20ms 靜音真空影響）
        const sfxMix = ctx.createGain();
        sfxMix.gain.value = 1;
        this.sfxGain.connect(sfxMix);
        sfxMix.connect(master);
        this.sfxMix = sfxMix;
        this.bgmGain.connect(master);
        // 重擊 bus：soft-clip WaveShaper → 0.85 output → sfxGain（諧波增強、藍牙低頻甜區）
        this.shaperInput = null;
        this.shaper = null;
        this.shaperOut = null;
        if (ctx.createWaveShaper) {
          try {
            const shaperIn = ctx.createGain();
            shaperIn.gain.value = 1;
            const shaper = ctx.createWaveShaper();
            shaper.curve = this._makeSoftClipCurve(1024);
            shaper.oversample = '2x';
            const shaperOut = ctx.createGain();
            shaperOut.gain.value = 0.85;
            shaperIn.connect(shaper);
            shaper.connect(shaperOut);
            shaperOut.connect(this.sfxGain);
            this.shaperInput = shaperIn;
            this.shaper = shaper;
            this.shaperOut = shaperOut;
          } catch (err) {
            this.shaperInput = null;
            this.shaper = null;
            this.shaperOut = null;
          }
        }
        // 共用古堡大廳混響：ConvolverNode + reverbGain（濕聲匯流排 0.42，實際濕聲約 20%~30%）→ master → 限幅
        this.convolver = null;
        this.reverbGain = null;
        if (ctx.createConvolver && ctx.createBuffer) {
          try {
            const conv = ctx.createConvolver();
            conv.buffer = this._makeImpulseResponse(ctx, 1.6, 2.8);
            conv.normalize = true;
            const rg = ctx.createGain();
            rg.gain.value = 0.42;
            conv.connect(rg);
            rg.connect(this.sfxMix || master);
            this.convolver = conv;
            this.reverbGain = rg;
          } catch (err) {
            this.convolver = null;
            this.reverbGain = null;
          }
        }
      }
      if (this.ctx.state === 'suspended') {
        const p = this.ctx.resume();
        if (p && p.catch) p.catch(() => {});
      }
      this.unlocked = true;
      this._applyGains();
      if (this.pendingBgmScene) {
        const sc = this.pendingBgmScene;
        this.pendingBgmScene = null;
        this.bgmScene = 'none';
        this.setBgmScene(sc);
      }
      return true;
    } catch (err) {
      this.ctx = null;
      return false;
    }
  }

  // 將節點輸出接到指定 bus（預設 sfxGain），並依送量分流至共用 Convolver
  _out(node, o = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      // 重擊 bus（sat:true）先經軟飽和 WaveShaper 再進 sfxGain；BGM 走指定 bus
      const bus = o.bus || ((o.sat && this.shaperInput) ? this.shaperInput : (this.sfxGain || ctx.destination));
      node.connect(bus);
      const rv = o.reverb != null ? o.reverb : (o.bus ? 0 : (this._synthReverb || 0));
      if (rv > 0 && this.convolver) {
        const send = ctx.createGain();
        send.gain.value = rv;
        node.connect(send);
        send.connect(this.convolver);
      }
    } catch (err) {
      /* 忽略 */
    }
  }

  // ── 音檔前處理：頭尾靜音裁切（保留頭 2ms／尾 5ms padding，全靜音原樣返回）──
  _createBuffer(channels, length, sampleRate) {
    try {
      if (this.ctx && typeof this.ctx.createBuffer === 'function') {
        return this.ctx.createBuffer(channels, length, sampleRate);
      }
      if (typeof AudioBuffer !== 'undefined') {
        return new AudioBuffer({ numberOfChannels: channels, length, sampleRate });
      }
    } catch (err) {
      /* 忽略 */
    }
    return null;
  }

  trimSilence(audioBuffer, threshold = TRIM_THRESHOLD) {
    if (!audioBuffer) return audioBuffer;
    const channels = audioBuffer.numberOfChannels || 1;
    const len = audioBuffer.length || 0;
    const sr = audioBuffer.sampleRate || (this.ctx && this.ctx.sampleRate) || 44100;
    if (!len || typeof audioBuffer.getChannelData !== 'function') return audioBuffer;
    const thr = threshold > 0 ? threshold : TRIM_THRESHOLD;
    let startIdx = -1;
    let endIdx = -1;
    for (let ch = 0; ch < channels; ch++) {
      let data;
      try {
        data = audioBuffer.getChannelData(ch);
      } catch (err) {
        continue;
      }
      if (!data) continue;
      for (let i = 0; i < len; i++) {
        if (Math.abs(data[i]) >= thr) {
          if (startIdx < 0 || i < startIdx) startIdx = i;
          if (i > endIdx) endIdx = i;
        }
      }
    }
    if (startIdx < 0 || endIdx < 0) return audioBuffer; // 全靜音：不裁切
    const pre = Math.max(0, Math.round(sr * TRIM_PRE_PAD));
    const post = Math.max(0, Math.round(sr * TRIM_POST_PAD));
    const newStart = Math.max(0, startIdx - pre);
    const newEnd = Math.min(len - 1, endIdx + post);
    const newLen = newEnd - newStart + 1;
    if (newLen <= 0) return audioBuffer;
    if (newStart === 0 && newEnd === len - 1) return audioBuffer;
    const out = this._createBuffer(channels, newLen, sr);
    if (!out) return audioBuffer;
    for (let ch = 0; ch < channels; ch++) {
      const src = audioBuffer.getChannelData(ch);
      const dst = out.getChannelData(ch);
      for (let i = 0; i < newLen; i++) dst[i] = src[newStart + i];
    }
    return out;
  }

  // ── 音檔前處理：RMS 響度統一拉平（目標 0.16、峰值上限 0.92 防爆音；靜音不放大）──
  normalizeBufferRMS(audioBuffer, targetRMS = TARGET_RMS, maxPeak = MAX_PEAK) {
    if (!audioBuffer) return audioBuffer;
    const channels = audioBuffer.numberOfChannels || 1;
    const len = audioBuffer.length || 0;
    if (!len || typeof audioBuffer.getChannelData !== 'function') return audioBuffer;
    const chans = [];
    let sumSq = 0;
    let peak = 0;
    let count = 0;
    for (let ch = 0; ch < channels; ch++) {
      const data = audioBuffer.getChannelData(ch);
      if (!data) continue;
      chans.push(data);
      for (let i = 0; i < len; i++) {
        const s = data[i];
        sumSq += s * s;
        const a = Math.abs(s);
        if (a > peak) peak = a;
        count++;
      }
    }
    if (!count || peak < 1e-5) return audioBuffer; // 靜音不放大底噪
    const rms = Math.sqrt(sumSq / count);
    const target = targetRMS > 0 ? targetRMS : TARGET_RMS;
    const cap = maxPeak > 0 && maxPeak <= 1 ? maxPeak : MAX_PEAK;
    const gain = Math.min(target / Math.max(rms, 1e-6), cap / Math.max(peak, 1e-6));
    if (!Number.isFinite(gain) || gain <= 0) return audioBuffer;
    for (let c = 0; c < chans.length; c++) {
      const data = chans[c];
      for (let i = 0; i < len; i++) data[i] = clamp(data[i] * gain, -cap, cap);
    }
    return audioBuffer;
  }

  // ── 本地音檔載入：同一檔案只解碼、前處理一次；失敗永久回退合成（不反覆 fetch）──
  _loadFile(file) {
    if (!file) return Promise.resolve(null);
    if (this.fileBuffers.has(file)) return Promise.resolve(this.fileBuffers.get(file));
    if (this.fileLoading.has(file)) return this.fileLoading.get(file);
    if (this.failedFiles.has(file) || !this.ctx || typeof fetch !== 'function') return Promise.resolve(null);
    const ctx = this.ctx;
    const path = `assets/audio/${encodeURIComponent(file)}`;
    const p = Promise.resolve()
      .then(() => fetch(path))
      .then((r) => {
        if (!r || !r.ok) throw new Error('audio file missing');
        return r.arrayBuffer();
      })
      .then((ab) => new Promise((resolve, reject) => {
        let settled = false;
        const ok = (b) => { if (!settled) { settled = true; resolve(b); } };
        const bad = (e) => { if (!settled) { settled = true; reject(e); } };
        try {
          const ret = ctx.decodeAudioData(ab, ok, bad);
          if (ret && ret.then) ret.then(ok, bad);
        } catch (err) {
          bad(err);
        }
      }))
      .then((buf) => {
        if (!buf) return null;
        const trimmed = this.trimSilence(buf, TRIM_THRESHOLD);
        const norm = this.normalizeBufferRMS(trimmed, TARGET_RMS, MAX_PEAK);
        if (norm) this.fileBuffers.set(file, norm);
        return norm || null;
      })
      .catch(() => null);
    const done = p.then((buf) => {
      this.fileLoading.delete(file);
      if (!buf) this.failedFiles.add(file);
      return buf;
    }, () => {
      this.fileLoading.delete(file);
      this.failedFiles.add(file);
      return null;
    });
    this.fileLoading.set(file, done);
    return done;
  }

  // 載入單一 key 的全部軌道（雙軌需全部成功；任一失敗則整個 key 回退合成）
  _loadKey(key) {
    if (this.sfxBuffers.has(key)) return Promise.resolve(this.sfxBuffers.get(key));
    if (this.bufferLoading.has(key)) return this.bufferLoading.get(key);
    if (this.failedKeys.has(key)) return Promise.resolve(null);
    const raw = AUDIO_FILES && AUDIO_FILES[key];
    const tracks = resolveAudioTracks(raw);
    if (!tracks.length || !this.ctx || typeof fetch !== 'function') return Promise.resolve(null);
    const p = Promise.all(tracks.map((t) => this._loadFile(t.file).then((buf) => (buf ? Object.assign({}, t, { buffer: buf }) : null))))
      .then((list) => {
        this.bufferLoading.delete(key);
        if (!list.length || list.some((t) => !t)) {
          this.failedKeys.add(key);
          return null;
        }
        this.sfxBuffers.set(key, list);
        return list;
      }, () => {
        this.bufferLoading.delete(key);
        this.failedKeys.add(key);
        return null;
      });
    this.bufferLoading.set(key, p);
    return p;
  }

  // 向後相容：回傳該 key 第一軌緩衝
  _loadBuffer(key) {
    return this._loadKey(key).then((tracks) => (tracks && tracks[0] ? tracks[0].buffer : null));
  }

  // 背景一次預載 manifest 全部音檔（解鎖／開始遊戲時呼叫；5.5MB 輕量）
  preloadAudio() {
    if (!this.ctx || typeof fetch !== 'function') return Promise.resolve([]);
    if (this.preloadPromise) return this.preloadPromise;
    const keys = Object.keys(AUDIO_FILES || {});
    if (!keys.length) return Promise.resolve([]);
    this.preloadPromise = Promise.all(keys.map((k) => this._loadKey(k).catch(() => null)));
    return this.preloadPromise;
  }

  // 播放單一真實軌道：軌道 gain × opts.volume、±3% 微隨機、delay 精準排程、
  // maxDuration 限時＋線性淡出（避免尾端突然中斷）、SFX 僅送極微量混響 0.05
  _playTrack(track, opts = {}) {
    const ctx = this.ctx;
    const buf = track && track.buffer;
    if (!ctx || !buf) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const pitch = opts.pitch && opts.pitch > 0 ? opts.pitch : 1;
      const pr = pitch * (0.97 + Math.random() * 0.06);
      if (src.playbackRate) src.playbackRate.value = pr;
      const g = ctx.createGain();
      const baseGain = (track.gain != null ? track.gain : 1) * (opts.volume != null ? opts.volume : 1);
      const vol = Math.max(0.0001, baseGain);
      const delay = Math.max(0, opts.delay || 0);
      const when = ctx.currentTime + delay;
      const offset = track.offset != null && Number.isFinite(track.offset) && track.offset > 0 ? Number(track.offset) : 0;
      const maxRaw = track.maxDuration != null ? track.maxDuration : opts.maxDuration;
      const maxDur = maxRaw != null && Number.isFinite(Number(maxRaw)) && Number(maxRaw) > 0 ? Number(maxRaw) : null;
      const fadeRaw = track.fadeOut != null ? track.fadeOut : (opts.fadeOut != null ? opts.fadeOut : 0.08);
      const fadeOut = Number.isFinite(Number(fadeRaw)) ? Math.max(0, Number(fadeRaw)) : 0.08;
      const bufDur = Number.isFinite(buf.duration) && buf.duration > 0 ? buf.duration : 0;
      const availAfterOffset = bufDur > 0 ? Math.max(0.02, bufDur - offset) : 0;
      let useDur = maxDur;
      if (useDur != null && availAfterOffset > 0) {
        useDur = Math.min(useDur, Math.max(0.02, availAfterOffset / Math.max(0.01, pr)));
      } else if (maxDur != null) {
        useDur = maxDur;
      }
      const param = g.gain;
      if (useDur != null && useDur > 0) {
        const fadeDur = Math.min(fadeOut, Math.max(0, useDur * 0.8));
        if (param.setValueAtTime) param.setValueAtTime(vol, when);
        else param.value = vol;
        if (fadeDur > 0.001 && param.linearRampToValueAtTime) {
          const fadeAt = when + Math.max(0, useDur - fadeDur);
          if (param.setValueAtTime) param.setValueAtTime(vol, fadeAt);
          param.linearRampToValueAtTime(0.0001, when + useDur);
        }
        src.connect(g);
        this._out(g, { reverb: opts.reverb != null ? opts.reverb : REAL_SFX_REVERB });
        const startDur = useDur * Math.max(1, pr);
        const safeOffset = Math.min(offset, Math.max(0, bufDur - 0.01));
        try {
          src.start(when, safeOffset, startDur);
        } catch (err) {
          src.start(when, safeOffset);
        }
        if (src.stop) src.stop(when + useDur + 0.02);
      } else {
        param.value = vol;
        src.connect(g);
        this._out(g, { reverb: opts.reverb != null ? opts.reverb : REAL_SFX_REVERB });
        const safeOffset = Math.min(offset, Math.max(0, bufDur - 0.01));
        try {
          src.start(when, safeOffset);
        } catch (err) {
          src.start(when);
        }
      }
    } catch (err) {
      /* 忽略 */
    }
  }

  // 向後相容：以單一 AudioBuffer 播放
  _playBuffer(buf, opts = {}) {
    if (!buf) return;
    this._playTrack({ buffer: buf, gain: 1 }, opts);
  }

  // ── 播放音效（已載入真檔優先；預載尚未完成時立即播合成 fallback 零延遲）──
  play(key, opts = {}) {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      const p = this.ctx.resume();
      if (p && p.catch) p.catch(() => {});
    }
    // 防爆音冷卻：enemy_die 50ms（延遲 90ms 由呼叫端傳入 opts.delay）
    const minInt = key === 'enemy_die' ? 50 : (opts.minInterval || 0);
    if (minInt > 0) {
      const now = nowMs();
      const last = this.lastPlayed.get(key);
      if (last != null && now - last < minInt) return;
      this.lastPlayed.set(key, now);
    }
    const tracks = this.sfxBuffers.get(key);
    if (tracks && tracks.length) {
      for (let i = 0; i < tracks.length; i++) this._playTrack(tracks[i], opts);
      return;
    }
    const raw = AUDIO_FILES && AUDIO_FILES[key];
    if (raw != null && !this.failedKeys.has(key)) {
      // 極早期尚未載完（或尚未開始載入）：先播內建合成確保零延遲，同時在背景觸發載入
      this._loadKey(key).catch(() => null);
      this._synth(key, opts);
      return;
    }
    this._synth(key, opts);
  }

  // ── 持續弱點環境音：全場同元素最多 1 聲道，0.15s 平滑淡入／0.15s 淡出 ──
  _startWeakLoop(element) {
    const loop = this.weakLoops[element];
    if (!loop || !this.ctx) return;
    if (loop.state === 'on' || loop.state === 'starting') return;
    const key = `weak_loop_${element}`;
    const token = ++loop.token;
    const beginWith = (tracks) => {
      if (loop.token !== token || !this.ctx) return;
      const track = tracks && tracks[0];
      if (!track || !track.buffer) {
        loop.state = 'idle';
        return;
      }
      try {
        const ctx = this.ctx;
        const now = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = track.buffer;
        src.loop = true;
        if (src.playbackRate) src.playbackRate.value = 1;
        const g = ctx.createGain();
        const baseGain = track.gain != null ? track.gain : 0.4;
        if (g.gain.setValueAtTime) g.gain.setValueAtTime(0.0001, now);
        else g.gain.value = 0.0001;
        if (g.gain.linearRampToValueAtTime) g.gain.linearRampToValueAtTime(baseGain, now + WEAK_LOOP_FADE);
        else g.gain.value = baseGain;
        src.connect(g);
        this._out(g, { reverb: REAL_SFX_REVERB });
        src.start(now);
        loop.source = src;
        loop.gain = g;
        loop.baseGain = baseGain;
        loop.state = 'on';
      } catch (err) {
        loop.state = 'idle';
        loop.source = null;
        loop.gain = null;
      }
    };
    if (this.sfxBuffers.has(key)) {
      beginWith(this.sfxBuffers.get(key));
      return;
    }
    loop.state = 'starting';
    this._loadKey(key).then((tracks) => {
      if (loop.token !== token || loop.state !== 'starting') return;
      if (tracks && tracks[0]) {
        beginWith(tracks);
      } else {
        loop.state = 'idle';
      }
    }, () => {
      if (loop.token === token && loop.state === 'starting') loop.state = 'idle';
    });
  }

  _stopWeakLoop(element, fade = WEAK_LOOP_FADE) {
    const loop = this.weakLoops[element];
    if (!loop || loop.state === 'idle') return;
    loop.token++;
    if (loop.state === 'starting') {
      loop.state = 'idle';
      return;
    }
    const src = loop.source;
    const g = loop.gain;
    loop.state = 'idle';
    loop.source = null;
    loop.gain = null;
    loop.baseGain = 0;
    const ctx = this.ctx;
    if (!ctx || !src || !g) return;
    try {
      const now = ctx.currentTime;
      const fadeDur = Math.max(0.01, fade);
      const cur = Number.isFinite(g.gain.value) ? Math.max(0.0001, g.gain.value) : 0.0001;
      if (g.gain.cancelScheduledValues) g.gain.cancelScheduledValues(now);
      if (g.gain.setValueAtTime) g.gain.setValueAtTime(cur, now);
      else g.gain.value = cur;
      if (g.gain.linearRampToValueAtTime) g.gain.linearRampToValueAtTime(0.0001, now + fadeDur);
      else g.gain.value = 0.0001;
      if (src.stop) src.stop(now + fadeDur + 0.02);
      const timer = setTimeout(() => {
        try {
          g.disconnect();
          src.disconnect();
        } catch (err) {
          /* 忽略 */
        }
      }, Math.ceil((fadeDur + 0.08) * 1000));
      if (timer && typeof timer.unref === 'function') timer.unref();
    } catch (err) {
      /* 忽略 */
    }
  }

  stopWeakLoops(fade = WEAK_LOOP_FADE) {
    for (let i = 0; i < WEAK_ELEMENTS.length; i++) this._stopWeakLoop(WEAK_ELEMENTS[i], fade);
  }

  // 每幀（真實時間）掃描場上存活、可視且帶有持續弱點的小怪；三系各自開關環境音
  updateWeakLoops(game, realDt) {
    if (!this.ctx) return;
    if (!game || this.paused || (game.state && game.state !== 'PLAYING')) {
      this.stopWeakLoops(WEAK_LOOP_FADE);
      return;
    }
    const active = { fire: false, lightning: false, water: false };
    const list = game.enemies || [];
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !e.alive || e.kind !== 'mob' || !e.weakState) continue;
      if (!Object.prototype.hasOwnProperty.call(active, e.weakState)) continue;
      let visible = true;
      if (typeof e.onScreen === 'function') {
        try {
          visible = !!e.onScreen();
        } catch (err) {
          visible = false;
        }
      }
      if (visible) active[e.weakState] = true;
    }
    for (let i = 0; i < WEAK_ELEMENTS.length; i++) {
      const el = WEAK_ELEMENTS[i];
      if (active[el]) this._startWeakLoop(el);
      else this._stopWeakLoop(el, WEAK_LOOP_FADE);
    }
  }

  // 怪物首次跨入可視線（x <= 1880）登場音：全域冷卻 0.60s、最多 2 聲併發，滿額直接略過
  playEnter(type) {
    if (!this.ctx) return false;
    const now = nowMs();
    if (now < this.enterCooldownUntil) return false;
    this.enterVoices = (this.enterVoices || []).filter((t) => t > now);
    if (this.enterVoices.length >= 2) return false;
    this.enterCooldownUntil = now + 600;
    this.enterVoices.push(now + 800);
    this.play(`${type}_enter`);
    return true;
  }

  // ── 合成基礎：單音／噪音／FM 調頻／次低音 Punch ──
  _getNoiseBuffer(pink) {
    const ctx = this.ctx;
    const sr = ctx.sampleRate || 44100;
    if (pink) {
      if (!this.pinkNoiseBuffer) {
        const buf = ctx.createBuffer(1, Math.floor(sr * 1), sr);
        const data = buf.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < data.length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.969 * b2 + white * 0.153852;
          b3 = 0.8665 * b3 + white * 0.3104856;
          b4 = 0.55 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.016898;
          const pinkSample = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
          b6 = white * 0.115926;
          data[i] = clamp(pinkSample * 0.11, -1, 1);
        }
        this.pinkNoiseBuffer = buf;
      }
      return this.pinkNoiseBuffer;
    }
    if (!this.noiseBuffer) {
      const buf = ctx.createBuffer(1, Math.floor(sr * 1), sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }
    return this.noiseBuffer;
  }

  // 附加 LFO 顫動到 GainNode（AudioParam 疊加調變）
  _attachLfo(gainParam, at, dur, rate, depth) {
    const ctx = this.ctx;
    if (!ctx || !ctx.createOscillator || !rate || !depth) return;
    try {
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(rate, at);
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(depth, at);
      lfo.connect(lg);
      lg.connect(gainParam);
      lfo.start(at);
      lfo.stop(at + Math.max(0.05, dur) + 0.03);
    } catch (err) {
      /* 忽略 */
    }
  }

  _tone(freq, at, dur, o = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const vol = this._synthVol == null ? 1 : this._synthVol;
      const osc = ctx.createOscillator();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(Math.max(20, freq), at);
      if (o.endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.endFreq), at + Math.max(0.02, dur));
      if (o.detune) osc.detune.setValueAtTime(o.detune, at);
      const g = ctx.createGain();
      const peak = Math.max(0.0001, (o.gain != null ? o.gain : 0.12) * vol);
      const a = Math.max(0.001, Math.min(o.attack != null ? o.attack : 0.01, dur * 0.6));
      const d = Math.max(dur, a + 0.01);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(peak, at + a);
      g.gain.exponentialRampToValueAtTime(0.0001, at + d);
      if (o.lfoRate) this._attachLfo(g.gain, at, d, o.lfoRate, (o.lfoDepth != null ? o.lfoDepth : 0.3) * peak);
      let tail = osc;
      if (o.filter && ctx.createBiquadFilter) {
        const flt = ctx.createBiquadFilter();
        flt.type = o.filter;
        flt.frequency.setValueAtTime(Math.max(30, o.freq != null ? o.freq : 1200), at);
        if (o.endFreqFilter) flt.frequency.exponentialRampToValueAtTime(Math.max(30, o.endFreqFilter), at + d);
        flt.Q.setValueAtTime(o.q != null ? o.q : 1, at);
        tail.connect(flt);
        tail = flt;
      }
      if (o.pan != null && ctx.createStereoPanner) {
        const pan = ctx.createStereoPanner();
        pan.pan.value = o.pan;
        tail.connect(pan);
        tail = pan;
      }
      tail.connect(g);
      this._out(g, o);
      osc.start(at);
      osc.stop(at + d + 0.03);
    } catch (err) {
      /* 忽略 */
    }
  }

  _noise(at, dur, o = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const vol = this._synthVol == null ? 1 : this._synthVol;
      const src = ctx.createBufferSource();
      src.buffer = this._getNoiseBuffer(!!o.pink);
      src.loop = true;
      let tail = src;
      if (o.filter && ctx.createBiquadFilter) {
        const flt = ctx.createBiquadFilter();
        flt.type = o.filter;
        flt.frequency.setValueAtTime(Math.max(30, o.freq != null ? o.freq : 1000), at);
        if (o.endFreq) flt.frequency.exponentialRampToValueAtTime(Math.max(30, o.endFreq), at + Math.max(0.02, dur));
        flt.Q.setValueAtTime(o.q != null ? o.q : 1, at);
        tail.connect(flt);
        tail = flt;
      }
      if (o.pan != null && ctx.createStereoPanner) {
        const pan = ctx.createStereoPanner();
        pan.pan.value = o.pan;
        tail.connect(pan);
        tail = pan;
      }
      const g = ctx.createGain();
      const peak = Math.max(0.0001, (o.gain != null ? o.gain : 0.12) * vol);
      const a = Math.max(0.001, Math.min(o.attack != null ? o.attack : 0.005, dur * 0.5));
      const d = Math.max(dur, a + 0.01);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(peak, at + a);
      g.gain.exponentialRampToValueAtTime(0.0001, at + d);
      if (o.lfoRate) this._attachLfo(g.gain, at, d, o.lfoRate, (o.lfoDepth != null ? o.lfoDepth : 0.3) * peak);
      tail.connect(g);
      this._out(g, o);
      src.start(at);
      src.stop(at + d + 0.03);
    } catch (err) {
      /* 忽略 */
    }
  }

  // FM 頻率調變音色（Protego 金屬魔法護盾）：carrier + modulator，可左右聲部微失諧
  _fmTone(carrierFreq, at, dur, o = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const vol = this._synthVol == null ? 1 : this._synthVol;
      const mod = ctx.createOscillator();
      mod.type = o.modType || 'sine';
      const modRatio = o.modRatio != null ? o.modRatio : 2.01;
      mod.frequency.setValueAtTime(Math.max(20, carrierFreq * modRatio), at);
      if (o.modEndFreq) mod.frequency.exponentialRampToValueAtTime(Math.max(20, o.modEndFreq), at + Math.max(0.02, dur));
      const modGain = ctx.createGain();
      const depth = Math.max(0.001, o.fmDepth != null ? o.fmDepth : carrierFreq * 1.2);
      modGain.gain.setValueAtTime(depth, at);
      if (o.fmDecay) modGain.gain.exponentialRampToValueAtTime(Math.max(0.02, depth * 0.12), at + o.fmDecay);
      mod.connect(modGain);

      const carrier = ctx.createOscillator();
      carrier.type = o.type || 'sine';
      carrier.frequency.setValueAtTime(Math.max(20, carrierFreq), at);
      if (o.endFreq) carrier.frequency.exponentialRampToValueAtTime(Math.max(20, o.endFreq), at + Math.max(0.02, dur));
      if (o.detune) carrier.detune.setValueAtTime(o.detune, at);
      modGain.connect(carrier.frequency);

      const g = ctx.createGain();
      const peak = Math.max(0.0001, (o.gain != null ? o.gain : 0.12) * vol);
      const a = Math.max(0.001, Math.min(o.attack != null ? o.attack : 0.01, dur * 0.6));
      const d = Math.max(dur, a + 0.01);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(peak, at + a);
      g.gain.exponentialRampToValueAtTime(0.0001, at + d);

      let tail = carrier;
      if (o.filter && ctx.createBiquadFilter) {
        const flt = ctx.createBiquadFilter();
        flt.type = o.filter;
        flt.frequency.setValueAtTime(Math.max(30, o.freq != null ? o.freq : 1800), at);
        if (o.endFreqFilter) flt.frequency.exponentialRampToValueAtTime(Math.max(30, o.endFreqFilter), at + d);
        flt.Q.setValueAtTime(o.q != null ? o.q : 1, at);
        tail.connect(flt);
        tail = flt;
      }
      if (o.pan != null && ctx.createStereoPanner) {
        const pan = ctx.createStereoPanner();
        pan.pan.value = o.pan;
        tail.connect(pan);
        tail = pan;
      }
      tail.connect(g);
      this._out(g, o);
      mod.start(at);
      mod.stop(at + d + 0.03);
      carrier.start(at);
      carrier.stop(at + d + 0.03);
    } catch (err) {
      /* 忽略 */
    }
  }

  // 高頻星塵粒子串（Shimmer Granular）：10~14 顆 25~45ms 高音鐘琴粒子，左右立體聲微擺位＋長混響
  _shimmer(at, dur = 0.5, o = {}) {
    if (!this.ctx) return;
    const count = o.count != null ? o.count : 12;
    const gainBase = o.gain != null ? o.gain : 0.05;
    const notes = o.notes || SHIMMER_NOTES;
    const tail = o.reverb != null ? o.reverb : 0.68;
    for (let i = 0; i < count; i++) {
      const f = notes[Math.floor(Math.random() * notes.length)] * (0.985 + Math.random() * 0.03);
      const off = (i / Math.max(1, count)) * dur * (0.72 + Math.random() * 0.28);
      const d = 0.025 + Math.random() * 0.02; // 25~45ms 短促清脆粒子
      const start = at + off;
      const pan = -0.62 + Math.random() * 1.24;
      const g = gainBase * (0.6 + Math.random() * 0.65);
      this._tone(f, start, d, {
        type: i % 3 === 0 ? 'triangle' : 'sine',
        gain: g,
        attack: 0.002,
        pan,
        reverb: tail,
      });
      if (i % 3 === 0) {
        this._tone(f * 1.5, start, d * 0.8, { type: 'sine', gain: g * 0.35, attack: 0.002, pan: -pan, reverb: tail });
      }
    }
  }

  // 高共振濾波氣流掃頻（Whoosh）：粉紅／平滑噪音 → 帶通 Q 3.5~5.0 曲線掃頻
  _whoosh(at, dur = 0.45, o = {}) {
    if (!this.ctx) return;
    this._noise(at, dur, {
      filter: 'bandpass',
      freq: o.start != null ? o.start : 220,
      endFreq: o.end != null ? o.end : 1600,
      q: o.q != null ? o.q : 4.2,
      gain: o.gain != null ? o.gain : 0.18,
      attack: o.attack != null ? o.attack : Math.min(dur * 0.35, 0.15),
      pink: true,
      pan: o.pan,
      reverb: o.reverb,
      lfoRate: o.lfoRate,
      lfoDepth: o.lfoDepth,
    });
  }

  // 次低音 Punch（藍牙音響低頻甜區）：125→58Hz 與 190→85Hz 雙層胸腔重擊諧波，包絡 0.38~0.55s
  _subPunch(at, gain = 0.24, o = {}) {
    const dur = clamp(o.dur != null ? o.dur : 0.46, 0.38, 0.55);
    this._tone(125, at, dur, {
      type: 'sine',
      gain,
      endFreq: 58,
      attack: o.attack != null ? o.attack : 0.008,
      sat: true,
      reverb: o.reverb != null ? o.reverb : 0.12,
    });
    this._tone(190, at, Math.max(0.38, dur * 0.82), {
      type: 'sine',
      gain: gain * 0.55,
      endFreq: 85,
      attack: o.attack != null ? o.attack : 0.006,
      sat: true,
      reverb: o.reverb != null ? o.reverb : 0.12,
    });
  }

  // celesta 鋼片琴單音（BGM 用；bus = BGM input，不走 SFX 混響/飽和）
  _celesta(freq, at, bus, velScale = 1) {
    const v = (0.85 + Math.random() * 0.3) * velScale;
    this._tone(freq, at, 1.3, { type: 'sine', gain: 0.058 * v, attack: 0.003, bus });
    this._tone(freq * 2, at, 0.58, { type: 'sine', gain: 0.017 * v, attack: 0.003, bus });
    this._tone(freq * 3, at, 0.34, { type: 'sine', gain: 0.008 * v, attack: 0.003, bus });
    this._tone(freq * 4.1, at, 0.19, { type: 'triangle', gain: 0.004 * v, attack: 0.003, bus });
  }

  // 大提琴撥弦（Pizzicato Cello）：短促低頻撥弦，D2~A3 藍牙清晰區
  _pizzCello(freq, at, gain, dur, bus) {
    const v = 0.9 + Math.random() * 0.2;
    this._tone(freq, at, dur, {
      type: 'sawtooth', gain: gain * v, attack: 0.008, bus,
      filter: 'lowpass', freq: 720, endFreqFilter: 420, q: 1.1,
    });
    this._tone(freq * 2, at, dur * 0.8, {
      type: 'triangle', gain: gain * 0.35 * v, attack: 0.006, bus,
      filter: 'lowpass', freq: 900, q: 0.8,
    });
  }

  // 定音鼓（Boss BGM）：115Hz→52Hz 低頻打擊 + 低通鼓皮噪音
  _timpaniBgm(at, power, bus) {
    this._noise(at, 0.24, { filter: 'lowpass', freq: 150, endFreq: 55, gain: 0.14 * power, attack: 0.004, pink: true, bus });
    this._tone(115, at, 0.38, { type: 'sine', gain: 0.2 * power, endFreq: 52, attack: 0.004, bus });
    this._tone(230, at, 0.2, { type: 'triangle', gain: 0.055 * power, endFreq: 104, attack: 0.003, bus });
  }

  // ── 全套音效合成定義（寫實暗黑奇幻電影風）──
  _synth(key, opts = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.003 + Math.max(0, opts.delay || 0);
    const basePitch = opts.pitch && opts.pitch > 0 ? opts.pitch : 1;
    const p = basePitch * (0.97 + Math.random() * 0.06); // ±3% 微幅音高隨機
    this._synthVol = opts.volume != null ? opts.volume : 1;
    this._synthReverb = opts.reverb != null ? opts.reverb : (SYNTH_REVERB[key] != null ? SYNTH_REVERB[key] : 0.15);
    const T = (f, at, dur, o = {}) => this._tone(f, t + at, dur, o);
    const N = (at, dur, o = {}) => this._noise(t + at, dur, o);
    const FM = (f, at, dur, o = {}) => this._fmTone(f, t + at, dur, o);
    const SUB = (at, gain = 0.24, o = {}) => this._subPunch(t + at, gain, o);
    const SH = (at, dur = 0.5, o = {}) => this._shimmer(t + at, dur, o);
    const WH = (at, dur = 0.45, o = {}) => this._whoosh(t + at, dur, o);
    const M = (m) => midi(m) * p;
    try {
      switch (key) {
        case 'wave_start':
          [72, 76, 79, 84].forEach((m, i) => {
            T(M(m), i * 0.085, 0.42, { type: 'triangle', gain: 0.1, attack: 0.005 });
            T(M(m + 12), i * 0.085, 0.3, { type: 'sine', gain: 0.04, attack: 0.005 });
          });
          [60, 64, 67, 74].forEach((m, i) => T(M(m), 0.05 + i * 0.03, 1.35, { type: 'triangle', gain: 0.045, attack: 0.1, reverb: 0.65 }));
          T(110 * p, 0, 0.8, { type: 'triangle', gain: 0.06, attack: 0.09, filter: 'lowpass', freq: 600 });
          SH(0, 0.55, { count: 12, gain: 0.05, reverb: 0.66 });
          break;
        case 'boss_spawn':
          SUB(0, 0.34, { dur: 0.55, reverb: 0.2 });
          T(80 * p, 0, 1.1, { type: 'sawtooth', gain: 0.1, endFreq: 42 * p, attack: 0.05, filter: 'lowpass', freq: 320, q: 0.8, sat: true });
          N(0, 1.2, { filter: 'lowpass', freq: 200 * p, endFreq: 70 * p, gain: 0.17, pink: true });
          T(165 * p, 0.25, 0.9, { type: 'triangle', gain: 0.06, endFreq: 220 * p, attack: 0.18 });
          T(247 * p, 0.3, 0.8, { type: 'sawtooth', gain: 0.04, endFreq: 330 * p, attack: 0.2, filter: 'lowpass', freq: 650 });
          SH(0.2, 0.6, { count: 10, gain: 0.04, reverb: 0.66 });
          break;
        case 'mummy_enter':
          N(0, 0.78, { filter: 'bandpass', freq: 430 * p, endFreq: 240 * p, q: 0.9, gain: 0.12, attack: 0.14, pink: true });
          T(108 * p, 0, 0.72, { type: 'sine', gain: 0.07, endFreq: 80 * p, attack: 0.14, filter: 'lowpass', freq: 500 });
          T(160 * p, 0.12, 0.5, { type: 'triangle', gain: 0.03, endFreq: 120 * p, attack: 0.12 });
          break;
        case 'goblin_enter':
          N(0, 0.55, { filter: 'bandpass', freq: 1350 * p, endFreq: 600 * p, q: 1.8, gain: 0.1, attack: 0.05, pink: true });
          T(158 * p, 0, 0.5, { type: 'sawtooth', gain: 0.055, endFreq: 108 * p, attack: 0.05, filter: 'lowpass', freq: 520, q: 1.1 });
          T(240 * p, 0.06, 0.4, { type: 'triangle', gain: 0.025, endFreq: 165 * p, attack: 0.08 });
          break;
        case 'pumpkin_enter':
          N(0, 0.82, { filter: 'bandpass', freq: 760 * p, endFreq: 1500 * p, q: 1.1, gain: 0.07, attack: 0.12, pink: true });
          T(660 * p, 0, 0.65, { type: 'sine', gain: 0.028, endFreq: 880 * p, attack: 0.18 });
          T(990 * p, 0.16, 0.5, { type: 'sine', gain: 0.018, endFreq: 1320 * p, attack: 0.14 });
          break;
        case 'knight_spawn':
          N(0, 0.42, { filter: 'lowpass', freq: 180, endFreq: 80, gain: 0.25, pink: true });
          SUB(0, 0.24, { dur: 0.52, reverb: 0.15 });
          T(110 * p, 0.12, 0.58, { type: 'triangle', gain: 0.085, endFreq: 96 * p, attack: 0.05, filter: 'lowpass', freq: 700 });
          T(147 * p, 0.14, 0.52, { type: 'sawtooth', gain: 0.04, endFreq: 130 * p, attack: 0.06, filter: 'lowpass', freq: 620 });
          break;
        case 'knight_charge':
          T(108 * p, 0, 0.92, { type: 'sawtooth', gain: 0.08, endFreq: 360 * p, attack: 0.08, filter: 'lowpass', freq: 520, endFreqFilter: 1100 });
          T(216 * p, 0, 0.92, { type: 'sine', gain: 0.06, endFreq: 720 * p, attack: 0.1 });
          WH(0, 0.9, { start: 180, end: 900, q: 4.2, gain: 0.1, attack: 0.2 });
          SUB(0.35, 0.12, { dur: 0.48 });
          break;
        case 'charge_lv1':
          WH(0, 0.5, { start: 180, end: 420, q: 3.8, gain: 0.13, attack: 0.12 });
          SH(0.05, 0.42, { count: 10, gain: 0.045, reverb: 0.6 });
          T(150 * p, 0, 0.5, { type: 'triangle', gain: 0.11, endFreq: 320 * p, attack: 0.04 });
          T(75 * p, 0, 0.5, { type: 'sine', gain: 0.06, endFreq: 160 * p, attack: 0.04 });
          [62, 69, 76].forEach((m, i) => T(M(m), 0.08 + i * 0.015, 0.78, { type: i === 1 ? 'triangle' : 'sine', gain: 0.032, attack: 0.18, reverb: 0.55 }));
          break;
        case 'charge_lv2':
          WH(0, 0.5, { start: 170, end: 560, q: 4.2, gain: 0.16, attack: 0.11 });
          SH(0.03, 0.48, { count: 12, gain: 0.052, reverb: 0.62 });
          T(180 * p, 0, 0.5, { type: 'triangle', gain: 0.11, endFreq: 440 * p, attack: 0.04 });
          T(270 * p, 0, 0.5, { type: 'sine', gain: 0.07, endFreq: 660 * p, attack: 0.04 });
          [62, 65, 69, 76].forEach((m, i) => T(M(m), 0.08 + i * 0.015, 0.8, { type: i % 2 ? 'triangle' : 'sine', gain: 0.033, attack: 0.18, reverb: 0.56 }));
          break;
        case 'charge_lv3':
          WH(0, 0.52, { start: 160, end: 820, q: 4.6, gain: 0.19, attack: 0.1 });
          SH(0, 0.58, { count: 14, gain: 0.06, reverb: 0.66 });
          T(220 * p, 0, 0.5, { type: 'triangle', gain: 0.12, endFreq: 620 * p, attack: 0.04 });
          T(330 * p, 0, 0.5, { type: 'sine', gain: 0.075, endFreq: 930 * p, attack: 0.04 });
          T(440 * p, 0, 0.5, { type: 'sine', gain: 0.05, endFreq: 1240 * p, attack: 0.06 });
          T(880 * p, 0.1, 0.4, { type: 'triangle', gain: 0.035, endFreq: 1760 * p, attack: 0.08 });
          [62, 65, 69, 74, 76, 81].forEach((m, i) => T(M(m), 0.08 + i * 0.012, 0.85, { type: i % 2 ? 'triangle' : 'sine', gain: 0.034, attack: 0.2, reverb: 0.62 }));
          break;
        case 'voice_fire':
        case 'cast_fire':
          WH(0, 0.42, { start: 320, end: 1750, q: 4.6, gain: 0.22, attack: 0.14 });
          WH(0.04, 0.36, { start: 500, end: 900, q: 3.8, gain: 0.1, attack: 0.12 });
          N(0, 0.42, { filter: 'lowpass', freq: 700, endFreq: 180, gain: 0.14, pink: true, lfoRate: 7, lfoDepth: 0.25 });
          T(170 * p, 0, 0.32, { type: 'sawtooth', gain: 0.075, endFreq: 82 * p, attack: 0.02, filter: 'lowpass', freq: 800 });
          T(86 * p, 0, 0.32, { type: 'sine', gain: 0.05, endFreq: 60 * p, attack: 0.03 });
          break;
        case 'hit_fire':
          // 25ms 爆裂瞬態＋雙層飽和胸腔重擊＋6Hz LFO 烈焰燃燒氣浪 0.55s
          N(0, 0.028, { filter: 'bandpass', freq: 1800 * p, q: 1.1, gain: 0.34, attack: 0.002 });
          N(0, 0.032, { filter: 'lowpass', freq: 900 * p, gain: 0.25, attack: 0.002 });
          SUB(0, 0.3, { dur: 0.48 });
          N(0.01, 0.55, { filter: 'lowpass', freq: 900, endFreq: 220, gain: 0.17, attack: 0.03, pink: true, lfoRate: 6, lfoDepth: 0.35 });
          T(128 * p, 0, 0.32, { type: 'sine', gain: 0.24, endFreq: 42 * p, attack: 0.005, sat: true });
          T(256 * p, 0, 0.18, { type: 'triangle', gain: 0.055, endFreq: 88 * p, attack: 0.005 });
          break;
        case 'voice_water':
        case 'cast_water':
          WH(0, 0.46, { start: 900, end: 2100, q: 4.6, gain: 0.18, attack: 0.12 });
          WH(0.03, 0.42, { start: 600, end: 1300, q: 3.8, gain: 0.12, attack: 0.1 });
          T(470 * p, 0, 0.28, { type: 'sine', gain: 0.055, endFreq: 720 * p, attack: 0.035 });
          T(118 * p, 0, 0.32, { type: 'sine', gain: 0.055, endFreq: 92 * p, attack: 0.04 });
          break;
        case 'hit_water':
          // 雙層共振水浪掃頻＋120Hz 水壓衝擊＋多顆錯開高頻清澈水珠泛音（不用刺耳白噪音）
          WH(0, 0.42, { start: 1500, end: 620, q: 4.0, gain: 0.16, attack: 0.03 });
          WH(0.04, 0.35, { start: 700, end: 1400, q: 4.4, gain: 0.1, attack: 0.04 });
          SUB(0, 0.24, { dur: 0.44 });
          T(120 * p, 0, 0.36, { type: 'sine', gain: 0.16, endFreq: 74 * p, attack: 0.008, sat: true });
          [1175, 1568, 1976, 2349, 2637, 3136, 3520].forEach((f, i) => {
            T(f * p * (0.985 + Math.random() * 0.03), 0.02 + i * 0.026 + Math.random() * 0.01, 0.09 + Math.random() * 0.05, {
              type: 'sine', gain: 0.03 + Math.random() * 0.018, attack: 0.003,
            });
          });
          break;
        case 'voice_lightning':
        case 'cast_lightning':
          WH(0, 0.35, { start: 800, end: 3200, q: 4.8, gain: 0.2, attack: 0.06 });
          N(0, 0.2, { filter: 'highpass', freq: 2200, gain: 0.12 });
          T(1400 * p, 0, 0.22, { type: 'sawtooth', gain: 0.07, endFreq: 420 * p, attack: 0.005, filter: 'bandpass', freq: 1800 });
          T(110 * p, 0, 0.32, { type: 'sine', gain: 0.055, endFreq: 82 * p, attack: 0.02 });
          break;
        case 'hit_lightning':
          // 4 段錯開 0.035s 高壓電弧爆裂脈衝＋140→55Hz 飽和重擊＋0.65s 山谷滾雷尾音
          for (let i = 0; i < 4; i++) {
            const off = i * 0.035;
            N(off, 0.05, { filter: i % 2 === 0 ? 'highpass' : 'bandpass', freq: (i % 2 === 0 ? 2200 : 1700) * p, q: 2.2, gain: 0.22, attack: 0.002 });
            T((1300 - i * 170) * p, off, 0.045, { type: 'sawtooth', gain: 0.045, filter: 'bandpass', freq: 1900, q: 2 });
          }
          SUB(0, 0.32, { dur: 0.52 });
          T(140 * p, 0, 0.52, { type: 'sine', gain: 0.24, endFreq: 55 * p, attack: 0.006, sat: true });
          T(118 * p, 0, 0.26, { type: 'square', gain: 0.11, endFreq: 52 * p, attack: 0.004, filter: 'lowpass', freq: 700 });
          N(0.06, 0.65, { filter: 'lowpass', freq: 420 * p, endFreq: 65 * p, gain: 0.17, attack: 0.02, pink: true, reverb: 0.7 });
          break;
        case 'hit_weak':
          T(1568 * p, 0, 0.3, { type: 'sine', gain: 0.1, attack: 0.004 });
          T(3136 * p, 0, 0.2, { type: 'triangle', gain: 0.035, attack: 0.004 });
          T(1975.5 * p, 0.09, 0.34, { type: 'sine', gain: 0.085, attack: 0.004 });
          T(3951 * p, 0.09, 0.2, { type: 'triangle', gain: 0.028, attack: 0.004 });
          [72, 76, 79, 86].forEach((m, i) => T(M(m), 0.04 + i * 0.02, 0.85, { type: i % 2 ? 'triangle' : 'sine', gain: 0.04, attack: 0.04, reverb: 0.62 }));
          SH(0, 0.32, { count: 8, gain: 0.05, reverb: 0.66 });
          break;
        case 'drop_gear':
          // 寫實厚重金屬鐵器碰撞翻滾（無卡通下降滑音）：帶通噪音撞擊＋非諧波金屬泛音衰減
          N(0, 0.15, { filter: 'bandpass', freq: 2400 * p, q: 2.4, gain: 0.2 });
          T(742 * p, 0, 0.32, { type: 'triangle', gain: 0.1, attack: 0.003, filter: 'bandpass', freq: 1700, q: 1.5 });
          T(1180 * p, 0.012, 0.3, { type: 'sine', gain: 0.055, attack: 0.003 });
          T(2035 * p, 0.02, 0.22, { type: 'sine', gain: 0.035, attack: 0.003 });
          N(0.06, 0.32, { filter: 'bandpass', freq: 900 * p, endFreq: 600 * p, q: 1.4, gain: 0.075, pink: true });
          N(0.15, 0.12, { filter: 'bandpass', freq: 1900 * p, q: 2.2, gain: 0.07 });
          break;
        case 'drop_pot':
          // 哥布林掉鐵鍋（金屬 clang 撞擊）：真檔優先，此為合成 fallback — 重用 drop_gear 金屬參數＋略高 gain
          N(0, 0.15, { filter: 'bandpass', freq: 2600 * p, q: 2.6, gain: 0.24 });
          T(784 * p, 0, 0.30, { type: 'triangle', gain: 0.12, attack: 0.003, filter: 'bandpass', freq: 1800, q: 1.6 });
          T(1245 * p, 0.010, 0.28, { type: 'sine', gain: 0.065, attack: 0.003 });
          T(2200 * p, 0.018, 0.20, { type: 'sine', gain: 0.04, attack: 0.003 });
          N(0.05, 0.30, { filter: 'bandpass', freq: 950 * p, endFreq: 650 * p, q: 1.5, gain: 0.085, pink: true });
          break;
        case 'drop_pumpkin':
          // 南瓜怪掉南瓜（軟糯砸地 splat）：真檔優先，此為合成 fallback — 低頻軟撞＋粉紅噪音糊開
          N(0, 0.22, { filter: 'lowpass', freq: 800 * p, gain: 0.22, pink: true });
          T(180 * p, 0, 0.28, { type: 'sine', gain: 0.14, attack: 0.005, endFreq: 90 * p });
          N(0.04, 0.28, { filter: 'bandpass', freq: 1200 * p, endFreq: 400 * p, q: 1.0, gain: 0.1, pink: true });
          T(90 * p, 0.02, 0.24, { type: 'sine', gain: 0.08, attack: 0.008, endFreq: 55 * p });
          break;
        case 'shield_open':
          // FM 調頻魔法護盾（Protego）：雙振盪器 FM＋左右 ±4 cents＋150Hz 力場基座＋星塵反彈
          FM(392 * p, 0, 0.5, { modRatio: 1.5, fmDepth: 392 * p * 1.9, fmDecay: 0.28, detune: 4, pan: -0.45, type: 'sine', gain: 0.13, attack: 0.05 });
          FM(392 * p, 0, 0.5, { modRatio: 1.5, fmDepth: 392 * p * 1.9, fmDecay: 0.28, detune: -4, pan: 0.45, type: 'sine', gain: 0.13, attack: 0.05 });
          FM(587.3 * p, 0.02, 0.45, { modRatio: 2.02, fmDepth: 587.3 * p * 1.1, fmDecay: 0.25, detune: -4, pan: 0.35, type: 'sine', gain: 0.06, attack: 0.06 });
          FM(587.3 * p, 0.02, 0.45, { modRatio: 2.02, fmDepth: 587.3 * p * 1.1, fmDecay: 0.25, detune: 4, pan: -0.35, type: 'sine', gain: 0.06, attack: 0.06 });
          T(150 * p, 0, 0.55, { type: 'sine', gain: 0.14, endFreq: 120 * p, attack: 0.04, sat: true, reverb: 0.2 });
          SH(0.02, 0.38, { count: 10, gain: 0.05, reverb: 0.65 });
          break;
        case 'player_hurt':
          // 玩家受傷叫聲真檔優先；合成 fallback：短促人聲呻吟（快速下潛＋微弱氣息噪音）
          T(380 * p, 0, 0.18, { type: 'sawtooth', gain: 0.12, endFreq: 200 * p, attack: 0.005, filter: 'lowpass', freq: 900, q: 1.4 });
          T(190 * p, 0.01, 0.22, { type: 'sine', gain: 0.09, endFreq: 110 * p, attack: 0.005, sat: true });
          N(0.02, 0.18, { filter: 'highpass', freq: 1200 * p, gain: 0.05, pink: true });
          break;
        case 'shield_block':
          // 嗡——鏗！FM 偏折震顫＋短促星塵反彈＋150Hz 力場基座；pitch 保留 Do→Re→Mi 比例
          FM(523.25 * p, 0, 0.4, { modRatio: 2.01, fmDepth: 523.25 * p * 1.8, fmDecay: 0.2, detune: 4, pan: -0.42, type: 'sine', gain: 0.14, attack: 0.003 });
          FM(523.25 * p, 0, 0.4, { modRatio: 2.01, fmDepth: 523.25 * p * 1.8, fmDecay: 0.2, detune: -4, pan: 0.42, type: 'sine', gain: 0.14, attack: 0.003 });
          T(1046.5 * p, 0, 0.24, { type: 'triangle', gain: 0.055, attack: 0.003 });
          T(1568 * p, 0, 0.2, { type: 'sine', gain: 0.035, attack: 0.003 });
          T(150 * p, 0, 0.34, { type: 'sine', gain: 0.14, endFreq: 115 * p, attack: 0.005, sat: true, reverb: 0.2 });
          SH(0, 0.24, { count: 8, gain: 0.055, reverb: 0.66 });
          break;
        case 'shield_fade':
          N(0, 0.38, { filter: 'highpass', freq: 1200, gain: 0.06, attack: 0.08 });
          T(420 * p, 0, 0.32, { type: 'sine', gain: 0.04, endFreq: 255 * p, attack: 0.05 });
          break;
        case 'barrier_hit':
          T(86 * p, 0, 0.36, { type: 'sine', gain: 0.26, endFreq: 50 * p, attack: 0.005 });
          N(0, 0.22, { filter: 'lowpass', freq: 180, gain: 0.14 });
          SUB(0, 0.22, { dur: 0.42 });
          break;
        case 'barrier_overload':
          for (let i = 0; i < 4; i++) {
            T((i % 2 === 0 ? 440 : 330) * p, i * 0.14, 0.13, { type: 'square', gain: 0.075, attack: 0.006, filter: 'lowpass', freq: 1400 });
          }
          T(330 * p, 0, 0.6, { type: 'sawtooth', gain: 0.03, attack: 0.05, filter: 'lowpass', freq: 900 });
          break;
        case 'ult_cutin':
          // 兩拍蓄能：0.00 起音鋪底 → 0.55s 反向高共振氣流凝聚 → 0.78s 收束 → 0.78~0.80s 20ms 靜音真空
          [60, 64, 67, 71].forEach((m, i) => {
            T(M(m), 0, 0.74, { type: 'triangle', gain: 0.07, attack: 0.08 + i * 0.02 });
            T(M(m + 12), 0.15, 0.56, { type: 'sine', gain: 0.035, attack: 0.1 });
          });
          T(220 * p, 0, 0.72, { type: 'sine', gain: 0.055, endFreq: 880 * p, attack: 0.2 });
          SUB(0.2, 0.16, { dur: 0.5 });
          SH(0.04, 0.48, { count: 12, gain: 0.05, reverb: 0.66 });
          // Reverse Whoosh：粉紅噪音高 Q 帶通由低頻向超高頻凝聚，包絡在 0.77s 達峰
          WH(0.55, 0.22, { start: 600, end: 4200, q: 4.8, gain: 0.2, attack: 0.2, reverb: 0.35 });
          this._scheduleVacuum(t + 0.78, 0.02);
          break;
        case 'ult_finisher':
          // 壓軸最後一擊：大混響雷鳴和弦＋飽和重擊＋星塵
          SUB(0, 0.34, { dur: 0.55 });
          N(0, 0.5, { filter: 'lowpass', freq: 1900, endFreq: 110, gain: 0.3, attack: 0.003 });
          N(0.04, 0.7, { filter: 'lowpass', freq: 430, endFreq: 65, gain: 0.17, attack: 0.02, pink: true, reverb: 0.75 });
          T(112 * p, 0, 0.82, { type: 'sine', gain: 0.23, endFreq: 48 * p, attack: 0.008, sat: true });
          [62, 65, 69, 74].forEach((m, i) => T(M(m), 0, 1.05, { type: i % 2 ? 'triangle' : 'sine', gain: 0.066, attack: 0.035, reverb: 0.68 }));
          [50, 57].forEach((m) => T(M(m), 0, 1.1, { type: 'sawtooth', gain: 0.042, attack: 0.05, filter: 'lowpass', freq: 720, reverb: 0.55 }));
          SH(0, 0.55, { count: 14, gain: 0.052, reverb: 0.7 });
          break;
        case 'ult_impact':
          N(0, 0.5, { filter: 'lowpass', freq: 1700 * p, endFreq: 130, gain: 0.3 });
          T(118 * p, 0, 0.48, { type: 'sine', gain: 0.26, endFreq: 38 * p, attack: 0.004, sat: true });
          T(236 * p, 0, 0.32, { type: 'triangle', gain: 0.075, endFreq: 78 * p, attack: 0.004 });
          N(0.06, 0.25, { filter: 'bandpass', freq: 2400 * p, q: 1.5, gain: 0.08 });
          SUB(0, 0.3, { dur: 0.52 });
          SH(0, 0.4, { count: 8, gain: 0.04, reverb: 0.62 });
          break;
        case 'enemy_die':
          // 延遲 0.09s 由呼叫端排程；低沉魔力下潛 180→48Hz（gain 0.22）＋魔法灰燼飄散濾波噪音
          T(180 * p, 0, 0.36, { type: 'sine', gain: 0.22, endFreq: 48 * p, attack: 0.008, sat: true });
          T(360 * p, 0, 0.2, { type: 'triangle', gain: 0.05, endFreq: 120 * p, attack: 0.008 });
          N(0.02, 0.5, { filter: 'bandpass', freq: 1100 * p, endFreq: 320 * p, q: 0.9, gain: 0.085, attack: 0.04, pink: true });
          SUB(0.02, 0.16, { dur: 0.42 });
          break;
        case 'enemy_knight_attack':
          // 重裝騎士重劍揮砍真檔優先；合成 fallback：金屬劍氣破風＋低沉劍鋒共鳴
          N(0, 0.22, { filter: 'bandpass', freq: 2800 * p, endFreq: 1200 * p, q: 1.8, gain: 0.22, pink: true });
          T(220 * p, 0, 0.30, { type: 'sawtooth', gain: 0.10, attack: 0.003, filter: 'lowpass', freq: 800, q: 1.2 });
          T(880 * p, 0.02, 0.22, { type: 'triangle', gain: 0.08, endFreq: 520 * p, attack: 0.003 });
          N(0.06, 0.18, { filter: 'highpass', freq: 1800 * p, gain: 0.12 });
          break;
        case 'enemy_boss_attack':
          // Boss 暗黑符文彈真檔優先；合成 fallback：壓迫感深魔音＋符文嗡鳴＋冷電弧
          T(72 * p, 0, 0.55, { type: 'sine', gain: 0.25, endFreq: 40 * p, attack: 0.008, sat: true });
          T(144 * p, 0.01, 0.40, { type: 'sawtooth', gain: 0.08, endFreq: 60 * p, attack: 0.005, filter: 'lowpass', freq: 600, q: 1.4 });
          N(0, 0.35, { filter: 'bandpass', freq: 1800 * p, endFreq: 500 * p, q: 1.0, gain: 0.10, pink: true });
          SUB(0, 0.28, { dur: 0.6 });
          SH(0, 0.5, { count: 6, gain: 0.03, reverb: 0.55 });
          break;
        case 'boss_break':
          N(0, 0.3, { filter: 'bandpass', freq: 900, q: 1.4, gain: 0.26 });
          T(140 * p, 0, 0.52, { type: 'triangle', gain: 0.22, endFreq: 46 * p, attack: 0.005, sat: true });
          N(0.05, 0.22, { filter: 'highpass', freq: 2600, gain: 0.1 });
          SUB(0, 0.32, { dur: 0.55 });
          break;
        case 'boss_die':
          // Boss 死亡專用：巨石魔像崩解低音轟鳴與碎石聲，銜接勝利號角
          SUB(0, 0.36, { dur: 0.55, reverb: 0.25 });
          T(64 * p, 0, 1.42, { type: 'sine', gain: 0.28, endFreq: 32 * p, attack: 0.02, sat: true, reverb: 0.25 });
          T(96 * p, 0, 1.2, { type: 'sawtooth', gain: 0.12, endFreq: 38 * p, attack: 0.04, filter: 'lowpass', freq: 300, q: 0.9, sat: true });
          N(0, 1.25, { filter: 'lowpass', freq: 260 * p, endFreq: 75 * p, gain: 0.2, attack: 0.02, pink: true });
          N(0.12, 0.22, { filter: 'bandpass', freq: 1100 * p, q: 1.3, gain: 0.18 });
          N(0.42, 0.26, { filter: 'bandpass', freq: 780 * p, q: 1.2, gain: 0.15 });
          N(0.78, 0.3, { filter: 'bandpass', freq: 520 * p, q: 1.1, gain: 0.12 });
          T(110 * p, 0.4, 0.84, { type: 'triangle', gain: 0.07, endFreq: 60 * p, attack: 0.1, sat: true });
          break;
        case 'victory': {
          const chord = [60, 64, 67, 72];
          chord.forEach((m, i) => {
            T(M(m), i * 0.05, 0.95, { type: 'triangle', gain: 0.1, attack: 0.02 });
            T(M(m + 12), i * 0.05 + 0.05, 0.8, { type: 'sine', gain: 0.05, attack: 0.02 });
          });
          [72, 76, 79, 84].forEach((m, i) => T(M(m), 0.35 + i * 0.1, 0.55, { type: 'triangle', gain: 0.08, attack: 0.008 }));
          [60, 64, 67, 72, 74].forEach((m, i) => T(M(m), 0.1 + i * 0.02, 1.45, { type: i % 2 ? 'triangle' : 'sine', gain: 0.055, attack: 0.08, reverb: 0.68 }));
          N(0, 0.25, { filter: 'highpass', freq: 3200, gain: 0.035, attack: 0.05 });
          T(110 * p, 0, 1.0, { type: 'sawtooth', gain: 0.045, attack: 0.08, filter: 'lowpass', freq: 600 });
          SH(0, 0.7, { count: 14, gain: 0.055, reverb: 0.7 });
          break;
        }
        case 'warp_arrive':
          // 空間扭曲傳送音效：低沉反向氣流凝聚＋幽藍魔法裂縫嗡鳴
          WH(0, 0.28, { start: 200, end: 1400, q: 3.2, gain: 0.14, attack: 0.12 });
          N(0, 0.3, { filter: 'lowpass', freq: 600, endFreq: 1200, gain: 0.08, pink: true });
          T(110 * p, 0, 0.32, { type: 'sine', gain: 0.10, endFreq: 180 * p, attack: 0.08 });
          T(220 * p, 0.04, 0.24, { type: 'triangle', gain: 0.05, endFreq: 330 * p, attack: 0.06 });
          SH(0, 0.22, { count: 5, gain: 0.03, reverb: 0.6 });
          break;
        default:
          break;
      }
    } catch (err) {
      /* 忽略單一音效錯誤，不影響遊戲 */
    } finally {
      this._synthVol = 1;
      this._synthReverb = 0;
    }
  }

  // ── BGM：雙場景循環＋crossfade（Celesta＋大提琴 / Boss 低音撥弦＋定音鼓＋低銅管）──
  setBgmScene(scene) {
    if (scene !== 'normal' && scene !== 'boss' && scene !== 'none') return;
    if (!this.ctx || !this.unlocked) {
      this.pendingBgmScene = scene === 'none' ? null : scene;
      this.bgmScene = scene;
      return;
    }
    if (this.bgmScene === scene && (scene === 'none' ? !this.bgmEntry : !!this.bgmEntry)) return;
    this.bgmScene = scene;
    this._transitionBgm(scene);
  }

  _transitionBgm(scene) {
    const ctx = this.ctx;
    if (!ctx) return;
    const old = this.bgmEntry;
    this.bgmEntry = null;
    if (old) this._fadeOutEntry(old, 0.9);
    if (scene === 'none') return;
    try {
      const now = ctx.currentTime;
      const input = ctx.createGain();
      input.gain.value = 1;
      const out = ctx.createGain();
      out.gain.setValueAtTime(0.0001, now);
      out.gain.linearRampToValueAtTime(1, now + 0.95);
      input.connect(out);
      out.connect(this.bgmGain);
      // 鋼片琴輕微立體聲回音（僅 normal 場景）
      let delayNode = null;
      let echoWet = null;
      let echoFb = null;
      if (scene === 'normal' && ctx.createDelay) {
        try {
          delayNode = ctx.createDelay(1.0);
          delayNode.delayTime.value = 0.26;
          echoWet = ctx.createGain();
          echoWet.gain.value = 0.24;
          echoFb = ctx.createGain();
          echoFb.gain.value = 0.2;
          input.connect(delayNode);
          delayNode.connect(echoWet);
          echoWet.connect(out);
          delayNode.connect(echoFb);
          echoFb.connect(delayNode);
        } catch (err) {
          delayNode = echoWet = echoFb = null;
        }
      }
      const bgmKey = scene === 'boss' ? 'bgm_boss' : 'bgm_normal';
      const hasFile = !!(AUDIO_FILES && AUDIO_FILES[bgmKey]);
      // BGM 送入古堡混響（僅合成 fallback 使用 0.28；真檔完全跳過大廳混響避免糊掉）
      let revSend = null;
      if (this.convolver) {
        try {
          revSend = ctx.createGain();
          revSend.gain.value = hasFile ? 0 : 0.28;
          out.connect(revSend);
          revSend.connect(this.convolver);
        } catch (err) {
          revSend = null;
        }
      }
      const entry = {
        scene,
        gain: out,
        input,
        timer: null,
        source: null,
        trackGain: null,
        step: 0,
        nextTime: 0,
        delayNode,
        echoWet,
        echoFb,
        revSend,
      };
      this.bgmEntry = entry;
      if (hasFile) {
        this._loadKey(bgmKey)
          .then((tracks) => {
            if (this.bgmEntry !== entry) return;
            const track = tracks && tracks[0];
            if (track && track.buffer) {
              try {
                // 真檔 BGM：源頭直接進 out（繞過 input 的合成 Delay 回音），revSend 已設 0 跳過混響
                const src = ctx.createBufferSource();
                src.buffer = track.buffer;
                src.loop = true;
                const tg = ctx.createGain();
                tg.gain.value = track.gain != null ? track.gain : 1;
                src.connect(tg);
                tg.connect(out);
                src.start();
                entry.source = src;
                entry.trackGain = tg;
              } catch (err) {
                this._startSynthBgm(entry);
              }
            } else {
              this._startSynthBgm(entry);
            }
          })
          .catch(() => {
            if (this.bgmEntry === entry) this._startSynthBgm(entry);
          });
      } else {
        this._startSynthBgm(entry);
      }
    } catch (err) {
      this.bgmEntry = null;
    }
  }

  _fadeOutEntry(entry, dur) {
    if (!entry) return;
    if (entry.timer) {
      clearInterval(entry.timer);
      entry.timer = null;
    }
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      const g = entry.gain.gain;
      if (g.cancelScheduledValues) g.cancelScheduledValues(t);
      g.setValueAtTime(Math.max(0.0001, g.value), t);
      g.linearRampToValueAtTime(0.0001, t + dur);
    } catch (err) {
      /* 忽略 */
    }
    setTimeout(() => {
      try {
        if (entry.source && entry.source.stop) entry.source.stop();
        if (entry.trackGain) entry.trackGain.disconnect();
        entry.gain.disconnect();
        entry.input.disconnect();
        if (entry.delayNode) entry.delayNode.disconnect();
        if (entry.echoWet) entry.echoWet.disconnect();
        if (entry.echoFb) entry.echoFb.disconnect();
        if (entry.revSend) entry.revSend.disconnect();
      } catch (err) {
        /* 忽略 */
      }
    }, Math.ceil((dur + 0.1) * 1000));
  }

  _startSynthBgm(entry) {
    const ctx = this.ctx;
    if (!ctx || this.bgmEntry !== entry) return;
    this._synthVol = 1;
    this._synthReverb = 0;
    // 真檔載入失敗回退合成時，恢復合成版大廳混響送量（input→echo 路徑原本已接好）
    if (entry.revSend) {
      try {
        entry.revSend.gain.value = 0.28;
      } catch (err) {
        /* 忽略 */
      }
    }
    entry.step = 0;
    entry.nextTime = ctx.currentTime + 0.06;
    const tick = () => this._scheduleBgm(entry);
    entry.timer = setInterval(tick, 80);
    tick();
  }

  _scheduleBgm(entry) {
    const ctx = this.ctx;
    if (!ctx || this.bgmEntry !== entry) return;
    const isBoss = entry.scene === 'boss';
    const stepDur = isBoss ? 14 / 64 : 0.32; // Boss 64 步 ≈ 14s；Normal 64 步 ≈ 20.5s
    const len = 64;
    let guard = 0;
    while (entry.nextTime < ctx.currentTime + 0.34 && guard++ < 8) {
      this._bgmStep(entry, entry.step, entry.nextTime, isBoss);
      entry.nextTime += stepDur;
      entry.step = (entry.step + 1) % len;
    }
  }

  _bgmStep(entry, step, at, isBoss) {
    this._synthVol = 1;
    this._synthReverb = 0;
    const bus = entry.input;
    const seq = step % 64;
    const s = seq % 4;           // 每小節 4 步
    const bar = Math.floor(seq / 4); // 0~15 小節
    if (!isBoss) {
      // ── bgm_normal：D 小調 Celesta 主旋律＋大提琴撥弦低音＋溫暖弦樂 Pad（16 小節 A/B）──
      const melody = NORMAL_MELODY[seq];
      if (melody != null) this._celesta(midi(melody), at, bus, 1);
      // 大提琴撥弦（Pizzicato Cello）：D2~A3 藍牙清晰低音區，三拍子／切分低音
      const prog = NORMAL_PROG[bar % NORMAL_PROG.length];
      if (s === 0) {
        this._pizzCello(midi(prog.bass), at, 0.055, 0.55, bus);
      } else if (s === 1) {
        this._pizzCello(midi(prog.bass + 7), at, 0.045, 0.46, bus); // 五度（三拍子第二拍）
      } else if (s === 2) {
        this._pizzCello(midi(prog.bass + 12), at, 0.04, 0.42, bus); // 八度／三拍子第三拍
      } else if (bar % 2 === 1) {
        this._pizzCello(midi(prog.bass + 7), at + 0.06, 0.026, 0.3, bus); // 切分弱拍導音
      }
      // 溫暖弦樂群 Pad：Dm → Bbmaj7 → Gm7 → A7sus4 → A7（低通 780Hz，避開 900–3200Hz）
      if (s === 0) {
        for (const cm of prog.pad) {
          this._tone(midi(cm - 12), at, 1.55, {
            type: 'sawtooth', gain: 0.019, attack: 0.55, bus,
            filter: 'lowpass', freq: 780, q: 0.7,
          });
          this._tone(midi(cm), at, 1.5, {
            type: 'triangle', gain: 0.011, attack: 0.5, bus,
            filter: 'lowpass', freq: 780, q: 0.7,
          });
        }
      }
      // B 段（seq 32~63）：弦樂高音聲部加入對話
      if (seq >= 32) {
        const sm = NORMAL_STRINGS_B[seq - 32];
        if (sm != null) {
          this._tone(midi(sm), at, 0.95, {
            type: 'sawtooth', gain: 0.015, attack: 0.14, bus,
            filter: 'lowpass', freq: 1600, q: 0.7, detune: 5,
          });
          this._tone(midi(sm), at, 0.95, {
            type: 'triangle', gain: 0.014, attack: 0.16, bus,
            filter: 'lowpass', freq: 1600, q: 0.7, detune: -5,
          });
        }
      }
    } else {
      // ── bgm_boss：D 小調急促切分戰歌（64 步 ≈ 14s）──
      // 1) 低音大提琴急促跳弓 Spiccato Ostinato（A2~A3 = 110~220Hz）
      const bassNote = BOSS_OSTINATO[seq];
      const bf = midi(bassNote);
      const accent = s === 0 ? 1.15 : (seq >= 32 ? 1.05 : 0.95);
      this._tone(bf, at, 0.16, {
        type: 'sawtooth', gain: 0.044 * accent, attack: 0.006, bus,
        filter: 'lowpass', freq: 650, endFreqFilter: 340, q: 1.2,
      });
      this._tone(bf * 2, at, 0.13, { type: 'triangle', gain: 0.014 * accent, attack: 0.005, bus });
      // 2) 定音鼓史詩三連音／重拍：每小節重拍＋隔小節第三拍三連音滾奏
      if (s === 0) {
        this._timpaniBgm(at, 1.0, bus);
      } else if (s === 2 && bar % 2 === 1) {
        this._timpaniBgm(at, 0.55, bus);
        this._timpaniBgm(at + 0.05, 0.65, bus);
        this._timpaniBgm(at + 0.1, 0.82, bus);
      }
      // 3) 厚實低音銅管和弦（低通 ≤ 720Hz，避開 800–3500Hz 中高頻，不搶施法與打擊音效）
      if (s === 0) {
        const chord = BOSS_BRASS_CHORDS[bar % BOSS_BRASS_CHORDS.length];
        for (const cm of chord) {
          this._tone(midi(cm), at, 0.95, {
            type: 'sawtooth', gain: 0.026, attack: 0.07, bus,
            filter: 'lowpass', freq: 720, q: 0.8, detune: 5,
          });
          this._tone(midi(cm), at, 0.95, {
            type: 'sawtooth', gain: 0.02, attack: 0.07, bus,
            filter: 'lowpass', freq: 720, q: 0.8, detune: -5,
          });
        }
        // 4) 低音銅管主題動機（五度與 D 小調主題，低通 750Hz）
        const horn = BOSS_THEME_DM[bar % BOSS_THEME_DM.length];
        this._tone(midi(horn), at, 0.82, {
          type: 'triangle', gain: 0.03, attack: 0.05, bus,
          filter: 'lowpass', freq: 750, q: 0.7,
        });
        this._tone(midi(horn - 12), at, 0.85, {
          type: 'sawtooth', gain: 0.021, attack: 0.05, bus,
          filter: 'lowpass', freq: 700, q: 0.7, detune: -4,
        });
      }
    }
  }

  fadeOutBgm(dur = 1.0) {
    this.pendingBgmScene = null;
    this.bgmScene = 'none';
    // 勝利淡出／停止時解除大招 Ducking，下一場景以正常音量開始
    this.bgmDuck = 1;
    this._rampBgmGain(0.08);
    const entry = this.bgmEntry;
    this.bgmEntry = null;
    if (entry) this._fadeOutEntry(entry, dur);
  }

  stopBgm(dur = 0.35) {
    this.fadeOutBgm(dur);
  }
}

export const sound = new SoundManager();
export default sound;