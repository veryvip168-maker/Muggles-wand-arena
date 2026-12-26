// 靜態背景預渲染（一次畫好，之後每幀只 drawImage）
import { makeCanvas, rand, roundRect } from '../../core/utils.js';
import { GAME_CONFIG } from '../../core/config.js';

export function createBackground(W, H) {
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const st = GAME_CONFIG.stage;

  // ── 夜空 ──
  const sky = ctx.createLinearGradient(0, 0, 0, 700);
  sky.addColorStop(0, '#070a1e');
  sky.addColorStop(0.5, '#17123a');
  sky.addColorStop(1, '#2b1b4e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, 700);

  // 星星
  for (let i = 0; i < 170; i++) {
    const x = Math.random() * W;
    const y = Math.random() * 560;
    const r = Math.random() * 1.8 + 0.4;
    ctx.globalAlpha = rand(0.25, 0.9);
    ctx.fillStyle = Math.random() < 0.2 ? '#9fd8ff' : '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 月亮與光暈
  const mx = 1560;
  const my = 176;
  const mr = 76;
  const mg = ctx.createRadialGradient(mx, my, mr * 0.2, mx, my, mr * 4.2);
  mg.addColorStop(0, 'rgba(255,236,180,0.5)');
  mg.addColorStop(0.4, 'rgba(200,180,255,0.14)');
  mg.addColorStop(1, 'rgba(120,100,255,0)');
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.arc(mx, my, mr * 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff3cf';
  ctx.beginPath();
  ctx.arc(mx, my, mr, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(210,195,160,0.45)';
  ctx.beginPath();
  ctx.arc(mx - 22, my - 12, 14, 0, Math.PI * 2);
  ctx.arc(mx + 24, my + 18, 20, 0, Math.PI * 2);
  ctx.arc(mx + 6, my - 30, 9, 0, Math.PI * 2);
  ctx.fill();

  // ── 遠山剪影 ──
  ctx.fillStyle = '#140f30';
  ctx.beginPath();
  ctx.moveTo(0, 640);
  ctx.lineTo(0, 560);
  ctx.quadraticCurveTo(180, 470, 360, 560);
  ctx.quadraticCurveTo(520, 500, 700, 575);
  ctx.quadraticCurveTo(900, 490, 1120, 570);
  ctx.quadraticCurveTo(1320, 500, 1560, 560);
  ctx.quadraticCurveTo(1760, 510, W, 570);
  ctx.lineTo(W, 700);
  ctx.lineTo(0, 700);
  ctx.closePath();
  ctx.fill();

  // ── 遠處城堡 ──
  ctx.fillStyle = '#1b1440';
  const towers = [
    [760, 500, 46, 170], [836, 540, 70, 130], [980, 470, 40, 200],
    [1100, 520, 64, 150], [1230, 490, 44, 180], [1330, 550, 78, 110],
  ];
  for (const [tx, ty, tw, th] of towers) {
    ctx.fillRect(tx, ty, tw, th);
    ctx.beginPath();
    ctx.moveTo(tx - 8, ty);
    ctx.lineTo(tx + tw / 2, ty - 46);
    ctx.lineTo(tx + tw + 8, ty);
    ctx.closePath();
    ctx.fill();
    // 窗戶
    ctx.fillStyle = 'rgba(255,214,120,0.55)';
    ctx.fillRect(tx + tw * 0.38, ty + th * 0.28, 8, 12);
    ctx.fillRect(tx + tw * 0.38, ty + th * 0.55, 8, 12);
    ctx.fillStyle = '#1b1440';
  }

  // ── 地面 ──
  const gg = ctx.createLinearGradient(0, 630, 0, H);
  gg.addColorStop(0, '#2c1f56');
  gg.addColorStop(0.35, '#1b1238');
  gg.addColorStop(1, '#0b0820');
  ctx.fillStyle = gg;
  ctx.fillRect(0, 640, W, H - 640);

  // 地表交界光
  ctx.fillStyle = 'rgba(160,130,255,0.18)';
  ctx.fillRect(0, 638, W, 6);

  // 地面跑道線（僅視覺提示；依 GAME_CONFIG.stage.lanes 動態決定條數）
  for (const ly of st.lanes) {
    const lg = ctx.createLinearGradient(372, 0, W, 0);
    lg.addColorStop(0, 'rgba(150,125,255,0)');
    lg.addColorStop(0.25, 'rgba(150,125,255,0.09)');
    lg.addColorStop(1, 'rgba(150,125,255,0.05)');
    ctx.strokeStyle = lg;
    ctx.lineWidth = 30;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(372, ly + 18);
    ctx.lineTo(W, ly + 18);
    ctx.stroke();
  }
  // 兵線虛線
  ctx.strokeStyle = 'rgba(180,160,255,0.12)';
  ctx.lineWidth = 3;
  ctx.setLineDash([26, 34]);
  for (const ly of st.lanes) {
    ctx.beginPath();
    ctx.moveTo(420, ly + 18);
    ctx.lineTo(W, ly + 18);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // 地面符文與小石
  for (let i = 0; i < 26; i++) {
    const x = rand(460, W - 30);
    const y = rand(760, 1050);
    ctx.globalAlpha = rand(0.12, 0.3);
    ctx.strokeStyle = Math.random() < 0.5 ? '#9f8cff' : '#7fe3ff';
    ctx.lineWidth = 2;
    const s = rand(6, 16);
    ctx.beginPath();
    ctx.arc(x, y, s, 0, Math.PI * 2);
    if (Math.random() < 0.5) ctx.stroke();
    else ctx.fill();
  }
  ctx.globalAlpha = 1;

  // ── 左側我方高台 ──
  // 平台牆面
  const wallG = ctx.createLinearGradient(0, 728, 0, H);
  wallG.addColorStop(0, '#2a2154');
  wallG.addColorStop(1, '#120d2b');
  ctx.fillStyle = wallG;
  ctx.fillRect(0, 760, 372, H - 760);
  // 磚縫
  ctx.strokeStyle = 'rgba(130,110,220,0.16)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    const yy = 796 + i * 62;
    ctx.beginPath();
    ctx.moveTo(0, yy);
    ctx.lineTo(372, yy);
    ctx.stroke();
  }
  for (let i = 0; i < 8; i++) {
    const xx = 30 + i * 52;
    ctx.beginPath();
    ctx.moveTo(xx, 760);
    ctx.lineTo(xx, H);
    ctx.stroke();
  }
  // 平台右側暗面
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(372, 760, 16, H - 760);

  // 平台頂板
  const slabG = ctx.createLinearGradient(0, 718, 0, 772);
  slabG.addColorStop(0, '#6a5cb4');
  slabG.addColorStop(0.4, '#463b86');
  slabG.addColorStop(1, '#241d4c');
  ctx.fillStyle = slabG;
  roundRect(ctx, -24, 722, 400, 50, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(190,170,255,0.6)';
  ctx.lineWidth = 3;
  roundRect(ctx, -24, 722, 400, 50, 12);
  ctx.stroke();
  // 頂板魔力紋
  ctx.strokeStyle = 'rgba(140,220,255,0.28)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const xx = 24 + i * 92;
    ctx.beginPath();
    ctx.moveTo(xx, 738);
    ctx.lineTo(xx + 28, 738);
    ctx.lineTo(xx + 44, 754);
    ctx.lineTo(xx + 72, 754);
    ctx.stroke();
  }

  // 水晶基座
  ctx.fillStyle = '#3b3270';
  roundRect(ctx, 96, 664, 64, 62, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(190,170,255,0.55)';
  ctx.lineWidth = 2;
  roundRect(ctx, 96, 664, 64, 62, 10);
  ctx.stroke();
  ctx.fillStyle = 'rgba(127,227,255,0.25)';
  roundRect(ctx, 106, 654, 44, 12, 5);
  ctx.fill();

  // ── 暗角 ──
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.38, W / 2, H / 2, H * 0.88);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);

  return c;
}
