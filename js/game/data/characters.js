import { GAME_CONFIG } from '../../core/config.js';

// 三角色資料表（1 人模式只使用 dad；mom / elsa 為多人預留）
export const CHARACTERS = {
  dad: {
    id: 'dad',
    name: '元素法師',
    title: '全元素法師',
    playerNo: 1,
    color: '#ffcf6a',
    accent: '#ff8a3c',
    robe: '#3f6fd8',
    heightRatio: GAME_CONFIG.heights.player,
    gcd: 0,
    attacks: [
      { action: 'attack1', name: '烈焰彈', element: 'fire', color: '#ff5a3c', glow: '#ff9a6a' },
      { action: 'attack2', name: '水流波', element: 'water', color: '#2b6cff', glow: '#6aa8ff' },
      { action: 'attack3', name: '雷電擊', element: 'lightning', color: '#ffe23a', glow: '#fff58a' },
    ],
    defense: { name: '元素護盾', color: '#7fe3ff' },
    ultimate: { name: '元素審判', color: '#ffd45c', desc: '全屏 80 傷害 · 清除所有敵方彈幕' },
  },

  mom: {
    id: 'mom',
    name: '自然女巫',
    title: '奧術自然女巫',
    playerNo: 2,
    color: '#c58cff',
    accent: '#48e39a',
    robe: '#5b2d8f',
    heightRatio: GAME_CONFIG.heights.player,
    gcd: 0,
    attacks: [
      { action: 'attack1', name: '奧術星彈', element: 'arcane', color: '#b06cff', glow: '#d7b0ff' },
      { action: 'attack2', name: '荊棘藤蔓', element: 'nature', color: '#4dff9a', glow: '#9dffc8' },
      { action: 'attack3', name: '月影光束', element: 'arcane', color: '#e07cff', glow: '#f2b8ff' },
    ],
    defense: { name: '自然屏障', color: '#7dffb8' },
    ultimate: { name: '星辰花園', color: '#e07cff', desc: '全屏 80 傷害 · 清除所有敵方彈幕' },
  },

  elsa: {
    id: 'elsa',
    name: '冰系法師',
    title: '冰雪法師',
    playerNo: 3,
    color: '#9fe8ff',
    accent: '#e8fbff',
    robe: '#3c8fd8',
    heightRatio: GAME_CONFIG.heights.player,
    gcd: GAME_CONFIG.elsaGcd,
    attacks: [
      { action: 'attack1', name: '寒冰魔箭', element: 'ice', color: '#7fe3ff', glow: '#d6f6ff' },
      { action: 'attack2', name: '地裂冰刺', element: 'ice', color: '#a8ecff', glow: '#e8fbff' },
      { action: 'attack3', name: '雪花旋風', element: 'ice', color: '#c8f4ff', glow: '#ffffff' },
    ],
    defense: { name: '冰晶菱鏡盾', color: '#a8ecff' },
    ultimate: { name: '極地冰雪風暴', color: '#bfefff', desc: '全屏 80 傷害 · 清除所有敵方彈幕' },
  },
};

export const ELEMENT_COLORS = {
  fire: '#ff5a3c',
  water: '#2b6cff',
  lightning: '#ffe23a',
  ice: '#7fe3ff',
  arcane: '#b06cff',
  nature: '#4dff9a',
};