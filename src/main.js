import * as THREE from 'three';

import { PLAYER, CAMERAS, GRAPHICS } from './config.js';

import { createConcertHall } from './environment/concert-hall.js';
import { GraphicsRenderer } from './graphics/renderer.js';
import { InputController } from './input/input.js';
import { Navigation } from './physics/navigation.js';
import { PlayerController } from './player/player.js';
import { CameraSystem } from './cameras/camera-system.js';
import { Hud } from './ui/hud.js';
import { Tablet } from './ui/tablet.js';

const canvas = document.querySelector('#scene');

const environment = createConcertHall();

const graphics = new GraphicsRenderer(canvas, GRAPHICS);
const input = new InputController(canvas);
const navigation = new Navigation(environment);

const player = new PlayerController(
  navigation,
  PLAYER,
  environment.spawn
);

const cameras = new CameraSystem(
  environment.scene,
  navigation,
  CAMERAS
);

// Навигация получает геометрию препятствий,
// но не зависит от CameraSystem.
navigation.addObstacleProvider(
  () => cameras.getObstacles()
);

const hud = new Hud();
const tablet = new Tablet(cameras, CAMERAS);

// Пока существуют только два текущих режима.
// Режим схемы и сидение здесь ещё не реализованы.
const appState = {
  mode: 'walk'
};

function updateCrosshair() {
  hud.setCrosshair(
    appState.mode === 'walk' && input.locked
  );
}

function setTabletOpen(open) {
  appState.mode = open ? 'tablet' : 'walk';

  input.clear();

  if (open) input.release();

  tablet.setOpen(open);
  hud.setTabletOpen(open);
  updateCrosshair();
}

function placeCamera() {
  if (appState.mode !== 'walk') return;

  const result = cameras.place(player.getPose());
  hud.notify(result.message);
}

function resetPlayer() {
  input.clear();
  player.reset(environment.spawn);
  hud.updateHeight(player.getPose().feetY);
  hud.notify('Ты возвращён ко входу.');
}

hud.bind({
  enter: () => {
    if (appState.mode === 'walk') input.capture();
  },

  placeCamera,

  openTablet: () => {
    setTabletOpen(true);
  },

  reset: resetPlayer
});

tablet.bindClose(() => {
  setTabletOpen(false);
});

input.on('tablet', () => {
  setTabletOpen(appState.mode !== 'tablet');
});

input.on('escape', () => {
  if (appState.mode === 'tablet') {
    setTabletOpen(false);
  }
});

input.on('placeCamera', placeCamera);
input.on('lockchange', updateCrosshair);
input.on('error', message => hud.notify(message));

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;

  graphics.resize(width, height);
  player.resize(width, height);
}

window.addEventListener('resize', resize);

resize();
graphics.invalidateShadows();
hud.updateHeight(player.getPose().feetY);

const clock = new THREE.Clock();

function frame() {
  requestAnimationFrame(frame);

  const dt = Math.min(clock.getDelta(), 0.05);
  const controls = input.readFrame();

  player.update(
    dt,
    controls,
    appState.mode === 'walk' && input.locked
  );

  hud.updateHeight(player.getPose().feetY);

  if (appState.mode === 'tablet') {
    graphics.renderTablet(
      environment.scene,
      tablet.getViews(),
      cameras
    );
  } else {
    graphics.renderMain(
      environment.scene,
      player.camera
    );
  }
}

frame();