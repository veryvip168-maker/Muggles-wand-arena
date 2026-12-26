// 通用物件池：acquire / release，避免戰鬥中反覆配置物件
export class Pool {
  constructor(factory, reset, initial = 0, max = 2000) {
    this.factory = factory;
    this.reset = reset || (() => {});
    this.max = max;
    this.free = [];
    for (let i = 0; i < initial; i++) this.free.push(factory());
  }

  acquire() {
    return this.free.length ? this.free.pop() : this.factory();
  }

  release(obj) {
    if (this.free.length >= this.max) return;
    this.reset(obj);
    this.free.push(obj);
  }
}
