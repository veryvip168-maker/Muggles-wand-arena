// 時間系統：頓幀（全域凍結）與慢動作以真實時間計時，玩法一律吃遊戲 dt
export class Clock {
  constructor() {
    this.reset();
  }

  reset() {
    this.hitstop = 0;      // 剩餘頓幀（真實秒）
    this.slowmo = 0;       // 剩餘慢動作（真實秒）
    this.slowmoScale = 0.25;
    this.frozen = false;   // 本步是否處於頓幀
    this.gameTime = 0;     // 已累加的遊戲時間（秒）
  }

  // 傳入真實步長，回傳本步的遊戲 dt
  step(realDt) {
    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - realDt);
      this.frozen = true;
      return 0;
    }
    this.frozen = false;
    if (this.slowmo > 0) {
      this.slowmo = Math.max(0, this.slowmo - realDt);
      return realDt * this.slowmoScale;
    }
    return realDt;
  }

  // 頓幀不疊加，取最大值並封頂
  addHitstop(sec, cap = 0.12) {
    if (sec <= 0) return;
    this.hitstop = Math.min(cap, Math.max(this.hitstop, sec));
  }

  addSlowmo(sec, scale = 0.25) {
    if (sec <= 0) return;
    if (this.slowmo <= 0) this.slowmoScale = scale;
    this.slowmo = Math.max(this.slowmo, sec);
  }

  clearEffects() {
    this.hitstop = 0;
    this.slowmo = 0;
    this.frozen = false;
  }
}
