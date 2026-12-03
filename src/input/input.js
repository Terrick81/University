export class InputController {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.events = new EventTarget();

    this.mouseX = 0;
    this.mouseY = 0;

    this.bind();
  }

  on(type, callback) {
    const handler = event => callback(event.detail);
    this.events.addEventListener(type, handler);

    return () => this.events.removeEventListener(type, handler);
  }

  emit(type, detail) {
    this.events.dispatchEvent(new CustomEvent(type, { detail }));
  }

  get locked() {
    return document.pointerLockElement === this.canvas;
  }

  async capture() {
    try {
      await this.canvas.requestPointerLock();
    } catch {
      this.emit('error', 'Не удалось включить управление мышью.');
    }
  }

  release() {
    if (this.locked) document.exitPointerLock();
    this.clear();
  }

  clear() {
    this.keys.clear();
    this.mouseX = 0;
    this.mouseY = 0;
  }

  readFrame() {
    const frame = {
      forward:
        Number(this.keys.has('KeyW')) -
        Number(this.keys.has('KeyS')),

      side:
        Number(this.keys.has('KeyD')) -
        Number(this.keys.has('KeyA')),

      running:
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight'),

      mouseX: this.mouseX,
      mouseY: this.mouseY
    };

    this.mouseX = 0;
    this.mouseY = 0;

    return frame;
  }

  bind() {
    document.addEventListener('pointerlockchange', () => {
      this.clear();
      this.emit('lockchange', this.locked);
    });

    document.addEventListener('pointerlockerror', () => {
      this.emit('error', 'Браузер заблокировал захват мыши.');
    });

    document.addEventListener('mousemove', event => {
      if (!this.locked) return;

      this.mouseX += event.movementX;
      this.mouseY += event.movementY;
    });

    document.addEventListener('keydown', event => {
      const target = event.target;

      const textEditing = target instanceof Element &&
        target.matches(
          'textarea, select, input:not([type="range"]), ' +
          '[contenteditable="true"]'
        );

      if (textEditing) return;

      if (event.code === 'KeyT' && !event.repeat) {
        event.preventDefault();
        this.emit('tablet');
        return;
      }

      if (event.code === 'Escape') {
        this.emit('escape');
        return;
      }

      if (target instanceof Element &&
          target.matches('input, select, textarea')) {
        return;
      }

      if (!this.locked) return;

      if (event.code === 'KeyC' && !event.repeat) {
        this.emit('placeCamera');
      }

      if ([
        'KeyW', 'KeyA', 'KeyS', 'KeyD',
        'ShiftLeft', 'ShiftRight'
      ].includes(event.code)) {
        event.preventDefault();
        this.keys.add(event.code);
      }
    });

    document.addEventListener('keyup', event => {
      this.keys.delete(event.code);
    });

    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => this.clear());
  }
}