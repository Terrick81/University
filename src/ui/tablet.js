export class Tablet {
  constructor(cameraSystem, settings) {
    this.cameraSystem = cameraSystem;
    this.settings = settings;

    this.element = document.querySelector('#tablet');
    this.grid = document.querySelector('#grid');
    this.count = document.querySelector('#count');

    this.open = false;
    this.views = [];

    cameraSystem.onStructureChange(() => {
      if (this.open) this.rebuild();
    });
  }

  bindClose(callback) {
    document.querySelector('#closeTablet').onclick = callback;
  }

  setOpen(open) {
    this.open = open;
    this.element.hidden = !open;

    if (open) this.rebuild();
  }

  getViews() {
    return this.views;
  }

  addSlider(parent, {
    title,
    min,
    max,
    step,
    value,
    format,
    change
  }) {
    const label = document.createElement('label');
    const caption = document.createElement('span');
    const input = document.createElement('input');
    const output = document.createElement('output');

    caption.textContent = title;

    input.type = 'range';
    input.min = min;
    input.max = max;
    input.step = step;
    input.value = value;
    input.setAttribute('aria-label', title);

    output.textContent = format(Number(value));

    input.oninput = () => {
      const number = Number(input.value);
      output.textContent = format(number);
      change(number);
    };

    label.append(caption, input, output);
    parent.append(label);
  }

  rebuild() {
    this.grid.replaceChildren();
    this.views = [];

    const items = this.cameraSystem.list();

    this.count.textContent =
      `${items.length} / ${this.settings.maxCount}`;

    const columns =
      items.length <= 1 ? 1 :
      items.length <= 4 ? 2 : 3;

    const rows = Math.max(
      1,
      Math.ceil(items.length / columns)
    );

    this.grid.style.gridTemplateColumns =
      `repeat(${columns}, minmax(0, 1fr))`;

    this.grid.style.gridTemplateRows =
      `repeat(${rows}, minmax(0, 1fr))`;

    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.innerHTML =
        'Камер пока нет.<br>' +
        'Закрой планшет и нажми C на свободной площадке.';

      this.grid.append(empty);
      return;
    }

    const toDegrees = radians => radians * 180 / Math.PI;
    const toRadians = degrees => degrees * Math.PI / 180;

    for (const item of items) {
      const d = item.data;

      const card = document.createElement('article');
      card.className = 'card';

      const header = document.createElement('div');
      header.className = 'cardHeader';

      const title = document.createElement('strong');
      title.textContent = `CAM ${String(d.id).padStart(2, '0')}`;

      const live = document.createElement('span');
      live.textContent = `● LIVE · ${d.floorY.toFixed(2)} м`;

      const remove = document.createElement('button');
      remove.textContent = 'Удалить';

      remove.onclick = () => {
        this.cameraSystem.remove(d.id);
      };

      header.append(title, live, remove);

      const preview = document.createElement('div');
      preview.className = 'preview';

      const controls = document.createElement('div');
      controls.className = 'settings';

      this.addSlider(controls, {
        title: 'Зум',
        min: this.settings.minZoom,
        max: this.settings.maxZoom,
        step: 0.1,
        value: d.zoom,
        format: value => `${value.toFixed(1)}×`,
        change: zoom => {
          this.cameraSystem.setParameters(d.id, { zoom });
        }
      });

      this.addSlider(controls, {
        title: 'Поворот',
        min: -180,
        max: 180,
        step: 1,
        value: toDegrees(d.yaw - d.baseYaw),
        format: value => `${Math.round(value)}°`,
        change: value => {
          this.cameraSystem.setParameters(d.id, {
            yaw: d.baseYaw + toRadians(value)
          });
        }
      });

      this.addSlider(controls, {
        title: 'Наклон',
        min: -85,
        max: 85,
        step: 1,
        value: toDegrees(d.pitch),
        format: value => `${Math.round(value)}°`,
        change: value => {
          this.cameraSystem.setParameters(d.id, {
            pitch: toRadians(value)
          });
        }
      });

      card.append(header, preview, controls);
      this.grid.append(card);

      // Только связь области экрана с ID камеры.
      this.views.push({
        cameraId: d.id,
        element: preview
      });
    }
  }
}