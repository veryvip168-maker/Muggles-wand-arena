// 粒子、金幣星、飄字：全部走物件池，戰鬥中零 new
import { Pool } from '../../core/pool.js';
import { clamp, pick, rand, roundRect, swapRemove } from '../../core/utils.js';
import { drawGlow, drawLabel } from '../render/placeholders.js';

const MAX_PARTICLES = 520;
const MAX_TEXTS = 60;
const FLOAT_FONT = '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC", "Segoe UI", sans-serif';

function drawStarPath(ctx, x, y, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = rot + (i * Math.PI) / 4;
    const rr = i % 2 === 0 ? r : r * 0.42;
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export class ParticleSystem {
  constructor() {
    this.active = [];
    this.texts = [];
    this.pool = new Pool(
      () => ({}),
      (o) => { o.active = false; },
      220,
      760
    );
    this.textPool = new Pool(
      () => ({}),
      (o) => { o.active = false; },
      30,
      120
    );
  }

  spawn(o) {
    if (this.active.length >= MAX_PARTICLES) return null;
    const p = this.pool.acquire();
    p.active = true;
    p.x = o.x ?? 0;
    p.y = o.y ?? 0;
    p.vx = o.vx ?? 0;
    p.vy = o.vy ?? 0;
    p.gravity = o.gravity ?? 0;
    p.drag = o.drag ?? 0;
    p.life = o.life ?? 0.5;
    p.maxLife = p.life;
    p.size = o.size ?? 6;
    p.color = o.color ?? '#ffffff';
    p.shape = o.shape ?? 'circle';
    p.rot = o.rot ?? 0;
    p.vr = o.vr ?? 0;
    p.fade = o.fade ?? true;
    p.glow = o.glow ?? false;
    p.alpha = o.alpha ?? 1;
    this.active.push(p);
    return p;
  }

  spawnBurst(x, y, color, count = 10, opts = {}) {
    const speed = opts.speed ?? 240;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * rand(0.35, 1);
      this.spawn({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - (opts.up ?? 0),
        gravity: opts.gravity ?? 500,
        drag: 1.4,
        life: rand(0.25, 0.55),
        size: (opts.size ?? 6) * rand(0.6, 1.3),
        color,
        shape: opts.shape ?? 'circle',
        glow: opts.glow ?? true,
        fade: true,
      });
    }
  }

  spawnTrail(x, y, color, size) {
    this.spawn({ x, y, vx: rand(-20, 20), vy: rand(-20, 20), life: 0.22, size, color, shape: 'circle', glow: true, fade: true, gravity: 0 });
  }

  spawnCoins(x, y, count = 8) {
    for (let i = 0; i < count; i++) {
      const a = -Math.PI / 2 + rand(-1.15, 1.15);
      const s = rand(260, 560);
      this.spawn({
        x: x + rand(-18, 18),
        y: y + rand(-12, 12),
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        gravity: 1300,
        life: rand(0.6, 1.05),
        size: rand(9, 15),
        color: Math.random() < 0.25 ? '#fff3a8' : '#ffcf3a',
        shape: Math.random() < 0.28 ? 'star' : 'coin',
        rot: rand(0, 6.28),
        vr: rand(-9, 9),
        fade: true,
        glow: true,
      });
    }
  }

  spawnCoinRain(x, y, count = 24, spread = 90) {
    for (let i = 0; i < count; i++) {
      this.spawn({
        x: x + rand(-spread, spread),
        y: y + rand(-spread * 0.5, spread * 0.3),
        vx: rand(-130, 130),
        vy: rand(-520, -240),
        gravity: 1350,
        life: rand(0.8, 1.3),
        size: rand(9, 15),
        color: Math.random() < 0.25 ? '#fff3a8' : '#ffcf3a',
        shape: Math.random() < 0.3 ? 'star' : 'coin',
        rot: rand(0, 6.28),
        vr: rand(-9, 9),
        fade: true,
        glow: true,
      });
    }
  }

  spawnPot(x, y, width) {
    this.spawn({
      x, y: y + 8,
      vx: rand(-190, -70),
      vy: rand(-720, -540),
      gravity: 1900,
      life: 1.15,
      size: width * 0.38,
      color: '#3a3a48',
      shape: 'pot',
      rot: 0,
      vr: rand(-14, -6),
      fade: false,
      glow: false,
    });
  }

  // 掉南瓜特效：一顆旋轉高拋飛出的「發光南瓜燈」獨立粒子（純視覺）
  spawnPumpkin(x, y, width) {
    this.spawn({
      x, y: y + 8,
      vx: rand(-220, -90),
      vy: rand(-760, -580),
      gravity: 1900,
      life: 1.15,
      size: width * 0.48,
      color: '#ff9a3a',
      shape: 'pumpkin',
      rot: 0,
      vr: rand(-13, -5),
      fade: false,
      glow: true,
    });
  }

  spawnFireworkBurst(x, y, colors) {
    const color = Array.isArray(colors) ? pick(colors) : colors;
    const n = 22;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.12, 0.12);
      const s = rand(180, 430);
      this.spawn({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        gravity: 240,
        drag: 1.6,
        life: rand(0.5, 0.95),
        size: rand(4, 8),
        color: Math.random() < 0.25 ? '#ffffff' : color,
        shape: 'circle',
        glow: true,
        fade: true,
      });
    }
    this.spawn({ x, y, vx: 0, vy: 0, gravity: 0, life: 0.35, size: 12, color, shape: 'ring', glow: true, fade: true });
  }

  spawnText(x, y, text, color = '#ffffff', size = 28, opts = null) {
    if (this.texts.length >= MAX_TEXTS) return;
    const t = this.textPool.acquire();
    t.active = true;
    t.x = x;
    t.y = y;
    t.vy = -72;
    t.life = 0.85;
    t.maxLife = 0.85;
    t.text = String(text);
    t.color = color;
    t.size = size;
    // 可選漸層字（例如 Lv.3「連擊 ×3！」金紅漸層）與自訂描邊色
    t.gradient = opts && Array.isArray(opts.gradient) && opts.gradient.length ? opts.gradient : null;
    t.stroke = opts && opts.stroke ? opts.stroke : null;
    this.texts.push(t);
  }

  update(dt) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.life -= dt;
      if (p.life <= 0) {
        swapRemove(this.active, i);
        this.pool.release(p);
        continue;
      }
      p.vy += p.gravity * dt;
      if (p.drag) {
        const f = Math.max(0, 1 - p.drag * dt);
        p.vx *= f;
        p.vy *= f;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      if (t.life <= 0) {
        swapRemove(this.texts, i);
        this.textPool.release(t);
        continue;
      }
      t.y += t.vy * dt;
      t.vy *= Math.max(0, 1 - 1.8 * dt);
    }
  }

  render(ctx) {
    for (const p of this.active) {
      const k = clamp(p.life / p.maxLife, 0, 1);
      const alpha = (p.fade ? clamp(k * 1.4, 0, 1) : 1) * p.alpha;
      if (alpha <= 0) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.glow) drawGlow(ctx, p.color, p.x, p.y, p.size * 3.2, 0.55);
      switch (p.shape) {
        case 'circle':
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.45 + 0.55 * k), 0, Math.PI * 2);
          ctx.fill();
          break;
        case 'rect':
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
          break;
        case 'star':
          drawStarPath(ctx, p.x, p.y, p.size * (0.6 + 0.4 * k), p.rot);
          ctx.fillStyle = p.color;
          ctx.fill();
          break;
        case 'coin':
          ctx.fillStyle = '#c98a12';
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.82, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fff6c2';
          ctx.beginPath();
          ctx.ellipse(p.x - p.size * 0.25, p.y - p.size * 0.25, p.size * 0.3, p.size * 0.16, -0.6, 0, Math.PI * 2);
          ctx.fill();
          break;
        case 'pot':
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = '#3a3a48';
          roundRect(ctx, -p.size / 2, -p.size * 0.4, p.size, p.size * 0.8, 8);
          ctx.fill();
          ctx.strokeStyle = '#8a8aa0';
          ctx.lineWidth = 3;
          ctx.stroke();
          break;
        case 'pumpkin': {
          // 旋轉高拋的發光南瓜燈
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          const r = p.size * 0.5;
          ctx.fillStyle = '#5f9a2f';
          ctx.fillRect(-r * 0.09, -r * 1.08, r * 0.18, r * 0.3);
          ctx.fillStyle = '#ff8a2a';
          ctx.beginPath();
          ctx.ellipse(0, 0, r * 1.08, r * 0.84, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffd08a';
          ctx.lineWidth = 2.5;
          ctx.stroke();
          ctx.strokeStyle = 'rgba(140,60,10,0.5)';
          ctx.lineWidth = 2;
          for (const kx of [-0.45, 0, 0.45]) {
            ctx.beginPath();
            ctx.ellipse(kx * r, 0, r * 0.2, r * 0.8, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          // 發光南瓜臉
          ctx.fillStyle = '#ffe36e';
          ctx.beginPath();
          ctx.moveTo(-r * 0.5, -r * 0.22);
          ctx.lineTo(-r * 0.22, -r * 0.42);
          ctx.lineTo(-r * 0.2, -r * 0.1);
          ctx.closePath();
          ctx.moveTo(r * 0.5, -r * 0.22);
          ctx.lineTo(r * 0.22, -r * 0.42);
          ctx.lineTo(r * 0.2, -r * 0.1);
          ctx.closePath();
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(-r * 0.48, r * 0.14);
          ctx.lineTo(-r * 0.2, r * 0.32);
          ctx.lineTo(0, r * 0.16);
          ctx.lineTo(r * 0.2, r * 0.32);
          ctx.lineTo(r * 0.48, r * 0.14);
          ctx.lineTo(r * 0.28, r * 0.46);
          ctx.lineTo(0, r * 0.34);
          ctx.lineTo(-r * 0.28, r * 0.46);
          ctx.closePath();
          ctx.fill();
          break;
        }
        case 'ring': {
          const r = p.size + (1 - k) * 130;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 3;
          ctx.globalAlpha = alpha * 0.7;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
        default:
          break;
      }
      ctx.restore();
    }

    for (const t of this.texts) {
      const k = clamp(t.life / t.maxLife, 0, 1);
      const scale = k > 0.82 ? 1 + (k - 0.82) * 2.6 : 1;
      ctx.save();
      ctx.globalAlpha = clamp(k * 1.7, 0, 1);
      ctx.translate(t.x, t.y);
      ctx.scale(scale, scale);
      if (t.gradient && t.gradient.length) {
        // 漸層飄字（如 Lv.3 連擊 → 金紅漸層大字）
        ctx.font = `bold ${t.size}px ${FLOAT_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        const sw = Math.max(5, Math.round(t.size * 0.2));
        ctx.lineWidth = sw + 3;
        ctx.strokeStyle = 'rgba(8,6,20,0.92)';
        ctx.strokeText(t.text, 0, 0);
        ctx.lineWidth = sw;
        ctx.strokeStyle = t.stroke || '#5a1408';
        ctx.strokeText(t.text, 0, 0);
        const lg = ctx.createLinearGradient(0, -t.size * 0.58, 0, t.size * 0.58);
        const stops = t.gradient;
        for (let i = 0; i < stops.length; i++) {
          lg.addColorStop(stops.length === 1 ? 0 : i / (stops.length - 1), stops[i]);
        }
        ctx.fillStyle = lg;
        ctx.fillText(t.text, 0, 0);
      } else {
        drawLabel(ctx, t.text, 0, 0, { color: t.color, size: t.size, strokeWidth: Math.max(4, Math.round(t.size * 0.18)) });
      }
      ctx.restore();
    }
  }
}

