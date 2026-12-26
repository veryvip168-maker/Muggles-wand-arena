let nextId = 1;

export function nextEntityId() {
  return nextId++;
}

export function resetEntityIds() {
  nextId = 1;
}

export class Entity {
  constructor(x, footY) {
    this.id = nextEntityId();
    this.x = x;
    this.footY = footY;
    this.alive = true;
  }
}
