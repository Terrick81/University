import * as THREE from 'three';
import { PLAYER, CAMERAS, GRAPHICS } from './config.js';
import { createConcertHall } from './environment/concert-hall.js';
import { StudioRenderer } from './graphics/studio-renderer.js';
import { InputController } from './input/input.js';
import { Navigation } from './physics/navigation.js';
import { PlayerController } from './player/player.js';
import { StudioCameras } from './cameras/studio-cameras.js';
import { Hud } from './ui/hud.js';
import { Tablet, addOptics } from './ui/tablet.js';
import { LayoutStorage } from './storage/layout-storage.js?layout-fix=4';
import { Seating } from './editor/seating.js';
import { LayoutEditor } from './editor/layout-editor.js';
import { installChairInteraction } from './player/chair-interaction.js';
import './editor/objects-stage.js';

function required(selector) {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`Не найден элемент ${selector}`);
  return element;
}

const css = document.createElement('link');
css.rel = 'stylesheet';
css.href = new URL('./ui/camera-studio.css', import.meta.url).href;
document.head.append(css);

const canvas = required('#scene');
const environment = createConcertHall();
const graphics = new StudioRenderer(canvas, GRAPHICS);
const input = new InputController(canvas);
const navigation = new Navigation(environment);
const player = new PlayerController(
  navigation, PLAYER, environment.spawn
);
const cameras = new StudioCameras(
  environment.scene, navigation, CAMERAS
);

navigation.addObstacleProvider(() => cameras.getObstacles());

const hud = new Hud();
const tablet = new Tablet(cameras, CAMERAS);
const seating = new Seating(environment.scene, navigation, graphics);
const storage = new LayoutStorage(
  cameras,
  message => hud.notify(message),
  seating
);

const state = { mode: 'walk', cameraId: null };
const arrows = new Set();
let tabletFrameTime = -Infinity;

const chairInteraction = installChairInteraction({
  player,
  seating,
  input,
  state,
  notify: message => hud.notify(message)
});

const panel = document.createElement('section');
panel.id = 'cameraControls';
panel.hidden = true;
document.body.append(panel);

const editor = new LayoutEditor({
  environment,
  graphics,
  seating,
  storage,
  notify: message => hud.notify(message),
  exit: () => showTablet(false)
});

function clearInput() {
  input.clear();
  arrows.clear();
}

function refreshUI() {
  const controlled = state.mode === 'camera';
  const layout = state.mode === 'layout';
  const tabletOpen = state.mode === 'tablet';

  document.body.classList.toggle('camera-driving', controlled);
  document.body.classList.toggle('layout-editing', layout);

  hud.setTabletOpen(tabletOpen || layout);
  hud.setCrosshair(
    (state.mode === 'walk' || controlled) && input.locked
  );

  panel.hidden = !controlled || input.locked;
  required('#enter').textContent = controlled
    ? 'Управлять камерой'
    : 'Войти / продолжить';
}

function showTablet(open) {
  if (!chairInteraction.stand()) return;  
  if (editor.active) editor.close();

  storage.flush();
  clearInput();
  state.mode = open ? 'tablet' : 'walk';
  state.cameraId = null;

  input.release();
  tablet.setOpen(open);
  tabletFrameTime = -Infinity;
  graphics.invalidateShadows();
  refreshUI();
}

function openEditor() {
  if (!chairInteraction.stand()) return;
  if (editor.active) return;

  const source = state.mode === 'camera'
    ? (cameras.get(state.cameraId)?.camera ?? player.camera)
    : player.camera;

  document.activeElement?.blur();
  clearInput();
  input.release();
  tablet.setOpen(false);

  state.mode = 'layout';
  state.cameraId = null;

  try {
    editor.open(source);
    refreshUI();
    hud.notify('Схема: выбери предмет и нажми «Поставить предмет».');
  } catch (error) {
    if (editor.active) editor.close();
    state.mode = 'walk';
    refreshUI();
    throw error;
  }
}

function capture() {
  if (state.mode !== 'walk' && state.mode !== 'camera') return;
  document.activeElement?.blur();
  input.capture();
}

function enterCamera(id) {
  const item = cameras.get(id);
  if (!item) return;
  if (editor.active) editor.close();

  clearInput();
  state.mode = 'camera';
  state.cameraId = id;
  tablet.setOpen(false);
  panel.replaceChildren();

  const title = document.createElement('strong');
  title.textContent = `CAM ${id} · 16:9 · сенсор 36 мм`;
  panel.append(title);
  addOptics(panel, cameras, id);

  const note = document.createElement('small');
  note.textContent =
    'WASD — движение · мышь — обзор · ↑/↓ — высота · ' +
    'Shift — быстрее · Esc — настройки · T — планшет · M — схема.';

  const resume = document.createElement('button');
  resume.type = 'button';
  resume.textContent = 'Продолжить управление';
  resume.onclick = capture;

  const back = document.createElement('button');
  back.type = 'button';
  back.textContent = 'К планшету';
  back.onclick = () => showTablet(true);

  const scheme = document.createElement('button');
  scheme.type = 'button';
  scheme.textContent = 'Схема / рассадка · M';
  scheme.onclick = openEditor;

  panel.append(note, resume, back, scheme);
  refreshUI();
  capture();
}

function placeCamera() {
  if (state.mode !== 'walk') return;
  hud.notify(cameras.place(player.getPose()).message);
}

hud.bind({
  enter: capture,
  placeCamera,
  openTablet: () => showTablet(true),
  reset: () => {
    if (state.mode !== 'walk') return;
    clearInput();
    player.reset(environment.spawn);
    hud.notify('Ты возвращён ко входу.');
  }
});

tablet.bindClose(() => showTablet(false));
tablet.bindActions({
  enter: enterCamera,
  exportLayout: () => storage.exportFile(),
  importLayout: async file => {
    if (!window.confirm(
      'Заменить камеры и рассадку содержимым JSON? ' +
      'При необходимости сначала экспортируй текущую расстановку.'
    )) return;

    try {
      await storage.importFile(file);
      tabletFrameTime = -Infinity;
      graphics.invalidateShadows();
    } catch (error) {
      hud.notify(`Импорт не выполнен: ${error.message}`);
    }
  }
});

input.on('tablet', () => showTablet(state.mode !== 'tablet'));
input.on('escape', () => {
  if (state.mode === 'layout' || state.mode === 'tablet') {
    showTablet(false);
  } else if (state.mode === 'camera') {
    input.release();
    clearInput();
    storage.flush();
    refreshUI();
  }
});
input.on('placeCamera', placeCamera);
input.on('lockchange', () => {
  arrows.clear();
  storage.flush();
  refreshUI();
});
input.on('error', message => hud.notify(message));

function editingField(target) {
  return target instanceof Element && Boolean(target.closest(
    'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
  ));
}

document.addEventListener('keydown', event => {
  if (editingField(event.target)) return;

  if (
    event.code === 'KeyM' && !event.repeat &&
    !event.ctrlKey && !event.metaKey && !event.altKey
  ) {
    event.preventDefault();
    if (editor.active) showTablet(false);
    else openEditor();
    return;
  }

  if (state.mode !== 'camera' || !input.locked) return;
  if (event.code === 'ArrowUp' || event.code === 'ArrowDown') {
    event.preventDefault();
    arrows.add(event.code);
  }
});

document.addEventListener('keyup', event => {
  arrows.delete(event.code);
});
window.addEventListener('blur', () => {
  arrows.clear();
  storage.flush();
});
document.addEventListener('visibilitychange', () => {
  arrows.clear();
});

cameras.onStructureChange(() => {
  graphics.invalidateShadows();
  tabletFrameTime = -Infinity;
});

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  graphics.resize(width, height);
  player.resize(width, height);
  tabletFrameTime = -Infinity;
}

window.addEventListener('resize', resize);
resize();
storage.load();
graphics.invalidateShadows();
refreshUI();

// Подключаем именно существующие кнопки из index.html.
for (const selector of ['#openLayout', '#openLayoutTablet']) {
  const button = required(selector);
  button.onclick = openEditor;
  button.disabled = false;
}

const clock = new THREE.Clock();

function frame(now) {
  const dt = Math.min(clock.getDelta(), 0.05);
  const controls = input.readFrame();

  player.update(dt, controls, state.mode === 'walk' && input.locked);
  hud.updateHeight(player.getPose().feetY);

  if (state.mode === 'layout') {
    editor.render(dt);
  } else if (state.mode === 'camera') {
    const item = cameras.get(state.cameraId);
    if (!item) {
      showTablet(true);
    } else {
      if (input.locked) {
        cameras.updateControlled(
          state.cameraId,
          dt,
          controls,
          Number(arrows.has('ArrowUp')) - Number(arrows.has('ArrowDown'))
        );
      }
      graphics.renderControlled(environment.scene, item, cameras);
    }
  } else if (state.mode === 'tablet') {
    if (now - tabletFrameTime >= 1000 / 15) {
      graphics.renderTablet(environment.scene, tablet.getViews(), cameras);
      tabletFrameTime = now;
    }
  } else {
    graphics.renderMain(environment.scene, player.camera);
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
console.info('[University layout-fix=4] Редактор подключён. M — схема.');