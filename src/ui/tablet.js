import { OPTICS } from '../cameras/studio-cameras.js';

export function addOptics(parent, system, id) {
  const specs = [ ['focalLength', 'Объектив, мм', 1], ['aperture', 'Диафрагма, f/', 0.1], ['iso', 'ISO', 100] ];
  for (const [key, title, step] of specs) {
    const label = document.createElement('label');
    const caption = document.createElement('span');
    caption.textContent = title;
    const input = document.createElement('input');
    input.type = 'number';
    input.min = OPTICS[key][0];
    input.max = OPTICS[key][1];
    input.step = step;
    input.value = system.get(id).data[key];
    input.setAttribute('aria-label', title);
    input.onchange = () => {
      if (input.value !== '' && input.checkValidity()) system.setParameters(id, { [key]: input.valueAsNumber });
      input.value = system.get(id)?.data[key] ?? '';
    };
    label.append(caption, input);
    parent.append(label);
  }
}

export class Tablet {
  constructor(cameraSystem, settings) {
    this.cameraSystem = cameraSystem;
    this.settings = settings;
    this.element = document.querySelector('#tablet');
    this.grid = document.querySelector('#grid');
    this.count = document.querySelector('#count');
    this.open = false;
    this.views = [];
    this.enter = () => {};
    cameraSystem.onStructureChange(() => { if (this.open) this.rebuild(); });
  }
  bindClose(callback) { document.querySelector('#closeTablet').onclick = callback; }
  bindActions({ enter, exportLayout, importLayout }) {
    this.enter = enter;
    const header = document.querySelector('#tabletHeader');
    const save = document.createElement('button');
    save.textContent = 'Экспорт JSON';
    save.onclick = exportLayout;
    const load = document.createElement('button');
    load.textContent = 'Импорт JSON';
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.hidden = true;
    load.onclick = () => input.click();
    input.onchange = async () => {
      const file = input.files[0];
      if (file) await importLayout(file);
      input.value = '';
    };
    header.insertBefore(save, document.querySelector('#closeTablet'));
    header.insertBefore(load, document.querySelector('#closeTablet'));
    header.append(input);
  }
  setOpen(open) {
    this.open = open;
    this.element.hidden = !open;
    if (open) this.rebuild();
  }
  getViews() { return this.views; }
  rebuild() {
    this.grid.replaceChildren();
    this.grid.style.gridTemplateColumns = '';
    this.grid.style.gridTemplateRows = '';
    this.views = [];
    const items = this.cameraSystem.list();
    this.count.textContent = `${items.length} / ${this.settings.maxCount} · 16:9 · автосохранение`;
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Камер пока нет. Закрой планшет и нажми C на свободной площадке.';
      this.grid.append(empty);
    }
    for (const { data: d } of items) {
      const card = document.createElement('article');
      card.className = 'card';
      const header = document.createElement('div');
      header.className = 'cardHeader';
      const title = document.createElement('strong');
      title.textContent = `CAM ${d.id}`;
      const info = document.createElement('span');
      info.textContent = `Высота ${d.lensHeight.toFixed(2)} м`;
      const remove = document.createElement('button');
      remove.textContent = 'Удалить';
      remove.onclick = () => this.cameraSystem.remove(d.id);
      header.append(title, info, remove);
      const preview = document.createElement('button');
      preview.className = 'preview';
      preview.type = 'button';
      preview.setAttribute('aria-label', `Войти в камеру ${d.id}`);
      preview.title = 'Нажми для управления камерой';
      preview.onclick = () => this.enter(d.id);
      const controls = document.createElement('div');
      controls.className = 'settings';
      addOptics(controls, this.cameraSystem, d.id);
      const enter = document.createElement('button');
      enter.textContent = 'Войти в камеру · WASD + мышь';
      enter.onclick = () => this.enter(d.id);
      controls.append(enter);
      card.append(header, preview, controls);
      this.grid.append(card);
      this.views.push({ cameraId: d.id, element: preview });
    }
  }
}
