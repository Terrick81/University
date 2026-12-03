export class Hud {
  constructor() {
    this.toolbar = document.querySelector('#toolbar');
    this.help = document.querySelector('#help');
    this.height = document.querySelector('#height');
    this.crosshair = document.querySelector('#crosshair');
    this.toast = document.querySelector('#toast');

    this.timer = null;
    this.lastHeight = '';
  }

  bind(actions) {
    document.querySelector('#enter').onclick = actions.enter;
    document.querySelector('#place').onclick = actions.placeCamera;
    document.querySelector('#openTablet').onclick = actions.openTablet;
    document.querySelector('#reset').onclick = actions.reset;
  }

  setTabletOpen(open) {
    this.toolbar.style.display = open ? 'none' : 'flex';
    this.help.style.display = open ? 'none' : 'block';
    this.height.style.display = open ? 'none' : 'block';
  }

  setCrosshair(visible) {
    this.crosshair.style.display = visible ? 'block' : 'none';
  }

  updateHeight(value) {
    const text = `Уровень пола: ${value.toFixed(2)} м`;

    if (text !== this.lastHeight) {
      this.height.textContent = text;
      this.lastHeight = text;
    }
  }

  notify(message) {
    this.toast.textContent = message;
    this.toast.style.opacity = 1;

    clearTimeout(this.timer);

    this.timer = setTimeout(() => {
      this.toast.style.opacity = 0;
    }, 3000);
  }
}