// 本地音檔配置清單（key -> 單軌物件 / 軌道陣列 / 檔名字串）
// 播放時優先使用本地檔（解碼後自動去頭尾靜音＋RMS 響度統一）；未列出的 key
// （drop_gear、wave_start、victory 等）自動沿用 soundManager.js 內建 Web Audio 合成器。
// 每個 track：{ file, gain, maxDuration?, fadeOut?, loop? }
export const AUDIO_FILES = {
  // ── A0. 施法前搖人聲喊招（0.00s 按鍵第一幀觸發；限時 0.85s、末尾 0.08s 淡出、gain 1.20）──
  voice_fire: { file: 'fireboll.wav', gain: 1.20, maxDuration: 0.85, fadeOut: 0.08 },
  voice_water: { file: 'water.wav', gain: 1.20, maxDuration: 0.85, fadeOut: 0.08 },
  voice_lightning: { file: 'thunder.wav', gain: 1.20, maxDuration: 0.85, fadeOut: 0.08 },

  // ── A1. 離杖飛行魔法呼嘯／電流音（0.50s 發射幀觸發；限時 0.65s、gain 0.85）──
  cast_fire: { file: 'floraphonic-fireball-whoosh-5-179129.mp3', gain: 0.85, maxDuration: 0.65, fadeOut: 0.08 },
  cast_water: { file: 'waterspell-whoosh.mp3', gain: 0.85, maxDuration: 0.65, fadeOut: 0.08 },
  cast_lightning: { file: 'virtual_vibes-electric-shock-404227.mp3', gain: 0.85, maxDuration: 0.65, fadeOut: 0.08 },

  // ── A2. 防禦咒與大招雙軌疊加音（去空白＋限時播放＋末尾淡出）──
  shield_open: [
    { file: 'shield.wav', gain: 1.15, maxDuration: 1.0, fadeOut: 0.08 },
    { file: 'yodguard-healing-magic-4-378668.mp3', gain: 0.75, maxDuration: 1.0, fadeOut: 0.08 },
  ],
  ult_cutin: [
    { file: 'cutin.wav', gain: 1.15, maxDuration: 1.5, fadeOut: 0.10 },
    { file: 'shifa.mp3', gain: 0.85, maxDuration: 1.5, fadeOut: 0.10 },
  ],

  // ── B. 單軌戰鬥重擊與怪物音效（去空白＋限時淡出，音量倍數 1.0）──
  hit_fire: { file: 'dragon-studio-explosion-sound-effect-425455.mp3', gain: 1.0, maxDuration: 0.95, fadeOut: 0.08, offset: 0.10 },
  hit_water: { file: 'universfield-water-splash-199583.mp3', gain: 1.0, maxDuration: 0.90, fadeOut: 0.08, offset: 0.22 },
  hit_lightning: { file: 'dragon-studio-lightning-strike-386161.mp3', gain: 1.0, maxDuration: 1.1, fadeOut: 0.08 },
  shield_block: { file: 'freesound_community-shield-block-6963.mp3', gain: 1.0, maxDuration: 0.8, fadeOut: 0.08 },
  enemy_die: { file: '666herohero-monster-death-grunt-131480.mp3', gain: 1.0, maxDuration: 0.9, fadeOut: 0.08 },
  drop_pot: { file: 'freesound_community-metal-clang-88652.mp3', gain: 1.10, maxDuration: 0.95, fadeOut: 0.08 },
  drop_pumpkin: { file: 'universfield-cartoon-splat-310479.mp3', gain: 1.10, maxDuration: 0.95, fadeOut: 0.08 },
  ult_impact: { file: 'daviddumaisaudio-large-underwater-explosion-190270.mp3', gain: 1.0, maxDuration: 1.3, fadeOut: 0.10 },
  enemy_knight_attack: { file: 'yodguard-heavy-greatsword-slash-in-the-air-2-450243.mp3', gain: 1.0, maxDuration: 0.80, fadeOut: 0.08 },
  enemy_boss_attack: { file: 'rescopicsound-elemental-magic-spell-impact-outgoing-228342.mp3', gain: 1.0, maxDuration: 1.0, fadeOut: 0.08 },
  player_hurt: { file: 'hurt.wav', gain: 1.20, maxDuration: 0.50, fadeOut: 0.08 },

  // ── C. 三系持續弱點環境音（無縫循環，全場同系最多 1 聲道）──
  weak_loop_fire: { file: 'dragon-studio-fire-crackling-sounds-427410.mp3', gain: 0.80, loop: true },
  weak_loop_lightning: { file: 'vadim_makes_sound-cyberpunk-neon-sign-flicker-and-electric-buzz-546577.mp3', gain: 0.38, loop: true },
  weak_loop_water: { file: 'mdksfx-pressure-cooker-air-release-608671.mp3', gain: 0.60, loop: true },

  // ── D. 雙場景電影級 BGM（完整無縫循環，不裁切 1.0s；真檔跳過合成回音與大廳混響）──
  bgm_normal: { file: 'sonican-enchanted-fantasy-30-sec-classical-music-535322.mp3', gain: 1.0, loop: true },
  bgm_boss: { file: 'alexzavesa-epic-cinematic-loop-26s-601009.mp3', gain: 1.0, loop: true },
};