import { Entity } from './entity.js';
import { GAME_CONFIG } from '../../core/config.js';
import { drawShadow, drawDadShape, drawShieldBubble, drawLabel, getSwingVisual } from '../render/placeholders.js';
import { drawWandSwingFx } from '../render/effects.js';
import { getAsset } from '../../core/assets.js';
import { drawDadSprite, getSpriteWandTipLocal } from '../render/dadSprites.js';

export class Player extends Entity {
  constructor(character, pos, index) {
    super(pos.x, pos.y);
    this.index = index;
    this.character = character;
    this.height = character.heightRatio * GAME_CONFIG.height;
    this.width = 124;

    // 正式連擊狀態（無時間超時；換普攻鍵才重置；Lv.3 釋放後重置）：於彈道首次真實命中幀才更新
    this.comboKey = null;
    this.comboLevel = 0;
    // 出手連擊序列（雙軌制）：於 0.50s 發射當下推進，決定該波彈道 Lv.1/2/3（空放不推進）
    this.castComboKey = null;
    this.castComboLevel = 0;
    this.gems = 0;

    // 施法冷卻（冰系法師 1.2s GCD；其他法師為 0）
    this.gcdMax = character.gcd || 0;
    this.gcdRemaining = 0;

    // 護盾 { remainingHits, grantSeq, mode: 'timed' | 'latched', timer }
    this.shield = null;
    // 已用單面護盾格擋過的齊射批次編號（同批其餘彈道抵達時也判定格擋，不再消耗護盾）
    this.blockedVolleyId = null;

    // 大招等施法姿勢（防禦咒不覆蓋揮杖動畫）
    this.castPose = null;
    // 三段式揮杖儀式動作（0.80s 真實時間）：{ id, t, duration, action, element, color, glow, level }
    // 0.00–0.50 蓄力起手／0.50–0.65 下劈釋放（命中幀）／0.65–0.80 持杖定格收勢
    this.swing = null;
    this.swingSeq = 0;
    // 防禦定格姿勢剩餘時間（dad_guard.png 0.38s；僅非揮杖中按防禦時觸發；揮杖可立即打斷）
    this.guardTimer = 0;

    this.deniedTimer = 0;
    this.deniedText = '';
    this.bob = Math.random() * 6.28;

    // 受擊後仰動畫（0.35s；實際扣血時觸發，開盾格擋不觸發；M2 家人角色通用接口）
    this.hurtAnimTimer = 0;
    this.hurtAnimMax = 0.35;
    // 出招衝刺彈性（0.18s；0.50s 彈道發射瞬間啟動；realDt 遞減；與 hurt 互斥）
    this.dashTimer = 0;
    this.dashMax = 0.18;
  }

  setPose(color, duration, kind = 'attack', level = 1) {
    this.castPose = { color, timer: duration, max: duration, kind, level };
  }

  // 目前應顯示的貼圖／姿勢 key：
  //   揮杖中：火／水 → dad_thrust、雷 → dad_cast；非揮杖且防禦定格中 → dad_guard；其餘 → dad_idle
  getSpriteKey() {
    if (this.swing) return this.swing.element === 'lightning' ? 'dad_cast' : 'dad_thrust';
    if (this.guardTimer > 0) return 'dad_guard';
    return 'dad_idle';
  }

  // 開始／重啟一棒揮杖動作（會立即中斷上一棒的收勢與防禦定格，零延遲；不影響 0.50s 發射判定）
  startSwing(action, atk, level = 1) {
    this.guardTimer = 0;
    this.swingSeq++;
    this.swing = {
      id: this.swingSeq,
      t: 0,
      duration: 0.80,
      action,
      element: atk.element,
      color: atk.color,
      glow: atk.glow,
      level: Math.min(3, Math.max(1, level)),
    };
    return this.swing;
  }

  // 命中幀結算後以實際連擊等級更新對應揮杖（只更新仍是最新的那一棒）
  setSwingLevel(swingId, level) {
    if (this.swing && this.swing.id === swingId) {
      this.swing.level = Math.min(3, Math.max(1, level));
    }
  }

  render(ctx, game) {
    const t = game.visualTime;
    const pose = this.castPose && this.castPose.timer > 0 ? this.castPose : null;
    const ultPose = pose && pose.kind === 'ultimate' ? pose : null;
    const swing = this.swing;
    const spriteKey = this.getSpriteKey();
    const spriteImg = getAsset(spriteKey);
    // 有真實貼圖時，揮杖特效的杖尖對準貼圖上的法杖頂端（PNG 錨點）；沒有貼圖則用幾何占位公式
    const tipOverride = swing && spriteImg ? getSpriteWandTipLocal(this.height, spriteKey) : null;
    const sv = swing ? getSwingVisual(this.height, this.width, swing, tipOverride ? { tipOverride } : undefined) : null;
    const useSwingFx = !ultPose;

    ctx.save();
    ctx.translate(this.x, this.footY);
    // 強化腳底接觸面深色橢圓投影（rgba(0,0,0,0.55)），讓人物明確浮在背景石台前方
    drawShadow(ctx, this.height * 0.25, 0.55);

    // GCD 充能光環（冰系法師用）
    if (this.gcdMax > 0 && this.gcdRemaining > 0) {
      const ratio = 1 - this.gcdRemaining / this.gcdMax;
      ctx.save();
      ctx.strokeStyle = 'rgba(160,230,255,0.9)';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(0, 8, this.height * 0.38, this.height * 0.11, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();
      ctx.restore();
    }

    // 身體（腳底中心為軸心；所有 scale 在 translate(x, footY) 之後，確保雙腳穩踩不漂移）
    ctx.save();
    const isHurt = this.hurtAnimTimer > 0;

    if (isHurt) {
      // 受傷後仰（最高優先級：跳過呼吸／蓄力／衝刺，避免後仰身體再伸縮穿幫）
      const hk = 1 - this.hurtAnimTimer / this.hurtAnimMax;
      const phase1Dur = 0.08 / this.hurtAnimMax;
      let hurtK, hurtEased;
      if (hk <= phase1Dur) {
        hurtK = hk / phase1Dur;
        hurtEased = 1 - Math.pow(1 - hurtK, 2);
      } else {
        hurtK = (hk - phase1Dur) / (1 - phase1Dur);
        hurtEased = 1 - Math.pow(1 - hurtK, 3);
      }
      const leanRad = (-16 * Math.PI / 180) * (1 - hurtEased);
      const backX = -15 * (1 - hurtEased);
      ctx.translate(backX, 0);
      ctx.rotate(leanRad);

    } else if (sv) {
      // 揮杖中：叠加 getSwingVisual 的 lean + shiftX，再補蓄力 squat / 出招 dash
      ctx.translate(sv.shiftX, 0);
      ctx.rotate(sv.lean);
      // 詠唱蓄力 Phase 1（0→0.50s）：重心下壓 Y scale 1.0 → 0.96，X 反向微脹保持體積
      if (swing.t < 0.50) {
        const squatP = swing.t / 0.50;
        ctx.scale(1 + 0.02 * squatP, 1 - 0.04 * squatP);
      }
      // 出招衝刺彈性（dashTimer：0.50s 發射瞬間啟動 0.18s）：前探 lean + Y 微拉伸 1.04 → 回 1.0
      if (this.dashTimer > 0) {
        const dk = 1 - this.dashTimer / this.dashMax;
        const de = 1 - Math.pow(1 - dk, 3);
        ctx.rotate((8 * Math.PI / 180) * (1 - de));
        ctx.scale(1 + 0.04 * (1 - de), 1 + 0.04 * (1 - de));
      }

    } else {
      // 待機呼吸律動（防禦定格時跳過縮放，僅保留像素級上下浮動）
      const bob = this.guardTimer > 0 ? 0 : Math.sin(t * 2.2 + this.bob) * 3;
      ctx.translate(0, bob);
      if (this.guardTimer <= 0) {
        const breath = Math.sin(t * 2.2 + this.bob) * 0.025;
        ctx.scale(1 - breath, 1 + breath);
      }
    }

    if (spriteImg) {
      drawDadSprite(ctx, spriteImg, this.height, 0);
    } else {
      drawDadShape(ctx, {
        h: this.height,
        w: this.width,
        time: t,
        pose: ultPose,
        swing: useSwingFx ? swing : null,
        auraColor: this.character.accent,
      });
    }
    // 受擊紅閃（前 0.15s）：疊加半透明紅色高光，不影響護盾與名牌
    if (this.hurtAnimTimer > this.hurtAnimMax - 0.15) {
      const flashK = (this.hurtAnimTimer - (this.hurtAnimMax - 0.15)) / 0.15;
      const flashAlpha = 0.35 * flashK;
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = `rgba(255, 60, 60, ${flashAlpha})`;
      ctx.fillRect(-this.width * 0.7, -this.height, this.width * 1.4, this.height);
      ctx.restore();
    }
    if (sv && useSwingFx) drawWandSwingFx(ctx, sv, swing, t);
    ctx.restore();

    // 護盾氣泡與文字標籤維持正立（不隨傾身旋轉）
    if (this.shield) drawShieldBubble(ctx, this.height, t, this.shield.mode === 'latched', this.character.defense.color);

    // 名牌高度依貼圖整體視覺（舉杖/特效可能高於頭頂）略往上放
    drawLabel(ctx, this.character.name, 0, -this.height - 24, { color: this.character.color, size: 24 });
    if (this.deniedTimer > 0 && this.deniedText) {
      drawLabel(ctx, this.deniedText, 0, -this.height * 0.52, { color: '#ff8a8a', size: 26 });
    }
    ctx.restore();
  }
}