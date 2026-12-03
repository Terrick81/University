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
import { LayoutStorage } from './storage/layout-storage.js';

const css = document.createElement('link');
css.rel = 'stylesheet';
css.href = new URL('./ui/camera-studio.css', import.meta.url).href;
document.head.append(css);

const canvas = document.querySelector('#scene');
const environment = createConcertHall();
const graphics = new StudioRenderer(canvas, GRAPHICS);
const input = new InputController(canvas);
const navigation = new Navigation(environment);
const player = new PlayerController(navigation, PLAYER, environment.spawn);
const cameras = new StudioCameras(environment.scene, navigation, CAMERAS);
navigation.addObstacleProvider(() => cameras.getObstacles());
const hud = new Hud();
const tablet = new Tablet(cameras, CAMERAS);
const storage = new LayoutStorage(cameras, message => hud.notify(message));
const state = { mode: 'walk', cameraId: null };
const arrows = new Set();
let tabletFrameTime = -Infinity;

const panel = document.createElement('section');
panel.id = 'cameraControls';
panel.hidden = true;
document.body.append(panel);

function clearInput() { input.clear(); arrows.clear(); }
function refreshUI() {
  const controlled = state.mode === 'camera';
  document.body.classList.toggle('camera-driving', controlled);
  hud.setTabletOpen(state.mode === 'tablet');
  hud.setCrosshair(state.mode !== 'tablet' && input.locked);
  panel.hidden = !controlled || input.locked;
  document.querySelector('#enter').textContent = controlled ? 'Управлять камерой' : 'Войти / продолжить';
}
function showTablet(open) {
  storage.flush();
  clearInput();
  state.mode = open ? 'tablet' : 'walk';
  state.cameraId = null;
  input.release();
  tablet.setOpen(open);
  tabletFrameTime = -Infinity;
  refreshUI();
}
function capture() {
  document.activeElement?.blur();
  input.capture();
}
function enterCamera(id) {
  if (!cameras.get(id)) return;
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
  note.textContent = 'WASD — движение · мышь — обзор · ↑/↓ — высота штатива · Shift — быстрее. Esc освобождает курсор или возвращает к планшету. T — планшет. Выдержка 1/50 с; диафрагма влияет на яркость, без размытия фона.';
  const resume = document.createElement('button');
  resume.textContent = 'Продолжить управление';
  resume.onclick = capture;
  const back = document.createElement('button');
  back.textContent = 'К планшету';
  back.onclick = () => showTablet(true);
  panel.append(note, resume, back);
  refreshUI();
  capture();
  hud.notify('WASD + мышь · ↑/↓ — высота · T — планшет · Esc — курсор');
}
function placeCamera() {
  if (state.mode !== 'walk') return;
  const result = cameras.place(player.getPose());
  hud.notify(result.message);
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
    if (!window.confirm('Заменить текущую расстановку содержимым JSON? При необходимости сначала экспортируй её.')) return;
    try {
      await storage.importFile(file);
      tabletFrameTime = -Infinity;
    } catch (error) { hud.notify(`Импорт не выполнен: ${error.message}`); }
  }
});
input.on('tablet', () => showTablet(state.mode !== 'tablet'));
input.on('escape', () => {
  if (state.mode === 'tablet') showTablet(false);
  else if (state.mode === 'camera') { input.release(); clearInput(); storage.flush(); refreshUI(); }
});
input.on('placeCamera', placeCamera);
input.on('lockchange', () => { arrows.clear(); storage.flush(); refreshUI(); });
input.on('error', message => hud.notify(message));

document.addEventListener('keydown', event => {
  if (state.mode !== 'camera' || !input.locked) return;
  if (event.code === 'ArrowUp' || event.code === 'ArrowDown') {
    event.preventDefault();
    arrows.add(event.code);
  }
});
document.addEventListener('keyup', event => arrows.delete(event.code));
window.addEventListener('blur', () => { arrows.clear(); storage.flush(); });
document.addEventListener('visibilitychange', () => arrows.clear());
cameras.onStructureChange(() => {
  graphics.invalidateShadows();
  tabletFrameTime = -Infinity;
});

function resize() {
  graphics.resize(window.innerWidth, window.innerHeight);
  player.resize(window.innerWidth, window.innerHeight);
  tabletFrameTime = -Infinity;
}
window.addEventListener('resize', resize);
resize();
storage.load();
graphics.invalidateShadows();
refreshUI();
const clock = new THREE.Clock();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  const controls = input.readFrame();
  player.update(dt, controls, state.mode === 'walk' && input.locked);
  hud.updateHeight(player.getPose().feetY);
  if (state.mode === 'camera') {
    const item = cameras.get(state.cameraId);
    if (!item) { showTablet(true); return; }
    if (input.locked) cameras.updateControlled(state.cameraId, dt, controls,
      Number(arrows.has('ArrowUp')) - Number(arrows.has('ArrowDown')));
    graphics.renderControlled(environment.scene, item, cameras);
  } else if (state.mode === 'tablet') {
    if (now - tabletFrameTime >= 1000 / 15) {
      graphics.renderTablet(environment.scene, tablet.getViews(), cameras);
      tabletFrameTime = now;
    }
  } else {
    graphics.renderMain(environment.scene, player.camera);
  }
}
requestAnimationFrame(frame);
