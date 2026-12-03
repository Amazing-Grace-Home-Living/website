const board = document.querySelector('canvas');
const context = board.getContext('2d');
const start = document.querySelector('#start');
const pause = document.querySelector('#pause');
const status = document.querySelector('#status');
const score = document.querySelector('#score');
const bestScore = document.querySelector('#best-score');
const saveStatus = document.querySelector('#save-status');
const modeSelect = document.querySelector('#patrol-mode');
const modes = {
  standard: { waves: 3, shields: 3, pace: 1, key: 'amazing-grace-relay-patrol-best-v1' },
  challenge: { waves: 4, shields: 2, pace: 1.2, key: 'amazing-grace-relay-patrol-challenge-best-v1' },
  holdout: { waves: 6, shields: 2, pace: 1.1, key: 'amazing-grace-relay-patrol-holdout-best-v1' }
};
let mode = modes.standard;
const sessionBests = new Map();

function readBest() {
  const session = sessionBests.get(mode.key) ?? 0;
  try {
    const stored = Number(localStorage.getItem(mode.key));
    const max = 100 * mode.waves * (7 + mode.waves);
    return Number.isInteger(stored) && stored >= 0 && stored <= max && stored % 100 === 0
      ? Math.max(stored, session)
      : session;
  } catch {
    saveStatus.textContent = 'Storage unavailable. Your best score lasts for this visit.';
    return session;
  }
}

function showBest(best) {
  bestScore.textContent = `Best completed round: ${best}`;
}

function selectMode() {
  mode = modes[modeSelect.value] ?? modes.standard;
  saveStatus.textContent = '';
  showBest(readBest());
  score.textContent = `Score 0 · Shields ${mode.shields} · Wave 1`;
  status.textContent = `Protect the relay through ${mode.waves} waves.`;
}
const shipY = 366;
const keys = { ArrowLeft: 'left', ArrowRight: 'right', Space: 'fire' };
const heldKeys = new Set();
const pointers = new Map();
let ship = 240;
let shields = 3;
let points = 0;
let wave = 1;
let time = 0;
let cooldown = 0;
let spawned = 0;
let drones = [];
let shots = [];
let running = false;
let lastFrame = 0;
let frameId = 0;
let paused = false;

function draw() {
  context.fillStyle = '#101826';
  context.fillRect(0, 0, board.width, board.height);
  context.fillStyle = '#30425a';
  for (let i = 0; i < 46; i++) context.fillRect(i * 83 % 479, i * 31 % 397, 2, 2);
  context.fillStyle = '#7ee8df';
  context.beginPath();
  context.moveTo(ship, shipY - 15);
  context.lineTo(ship + 15, shipY + 11);
  context.lineTo(ship - 15, shipY + 11);
  context.fill();
  context.fillStyle = '#ffe182';
  for (const shot of shots) context.fillRect(shot.x - 2, shot.y, 4, 10);
  context.fillStyle = '#ed9b8d';
  for (const drone of drones) {
    context.beginPath();
    context.moveTo(drone.x, drone.y + 12);
    context.lineTo(drone.x - 19, drone.y - 7);
    context.lineTo(drone.x + 19, drone.y - 7);
    context.fill();
  }
}

function clearControls() {
  heldKeys.clear();
  pointers.clear();
}

function finish(message) {
  const best = Math.max(points, readBest());
  if (points === best && points > 0) {
    sessionBests.set(mode.key, best);
    try { localStorage.setItem(mode.key, String(best)); }
    catch { saveStatus.textContent = 'Could not save your best score. It lasts for this visit.'; }
  }
  showBest(best);
  modeSelect.disabled = false;
  running = false;
  cancelAnimationFrame(frameId);
  pause.hidden = true;
  clearControls();
  status.textContent = message;
  start.hidden = false;
  start.textContent = 'Play again';
  start.focus();
}

function update(dt) {
  const controls = new Set([...heldKeys, ...pointers.values()]);
  ship = Math.max(18, Math.min(462, ship + (Number(controls.has('right')) - Number(controls.has('left'))) * 260 * dt));
  cooldown -= dt;
  if (controls.has('fire') && cooldown <= 0) {
    shots.push({ x: ship, y: shipY - 18 });
    cooldown = 0.16;
  }
  time += dt;
  const total = 6 + wave * 2;
  if (spawned < total && time >= spawned * (1.25 - wave * 0.15) / mode.pace) {
    const lanes = [240, 160, 320, 80, 400];
    drones.push({ x: lanes[spawned++ % lanes.length], y: -12 });
  }
  for (const shot of shots) shot.y -= 410 * dt;
  for (const drone of drones) drone.y += (42 + 16 * wave) * mode.pace * dt;
  for (const drone of drones) {
    const hit = shots.findIndex(shot => Math.abs(shot.x - drone.x) < 19 && Math.abs(shot.y - drone.y) < 12);
    if (hit !== -1) {
      shots.splice(hit, 1);
      drone.removed = true;
      points += 100;
    } else if (drone.y >= shipY + 12) {
      drone.removed = true;
      shields = Math.max(0, shields - 1);
    }
  }
  shots = shots.filter(shot => shot.y > -10);
  drones = drones.filter(drone => !drone.removed);
  if (shields === 0) finish('The relay fell. Try again.');
  else if (spawned === total && drones.length === 0) {
    if (wave === mode.waves) finish(`Relay defended. You cleared all ${mode.waves} waves.`);
    else {
      wave++;
      spawned = 0;
      time = -1;
      status.textContent = wave === mode.waves
        ? `Final wave incoming. Hold the relay through wave ${wave}.`
        : `Wave ${wave} incoming.`;
    }
  }
  const readout = `Score ${points} · Shields ${shields} · Wave ${wave}`;
  if (score.textContent !== readout) score.textContent = readout;
}

function frame(timestamp) {
  if (!running || paused) return;
  update(Math.min(0.05, (timestamp - (lastFrame || timestamp)) / 1000));
  lastFrame = timestamp;
  draw();
  if (running && !paused) frameId = requestAnimationFrame(frame);
}

modeSelect.addEventListener('change', selectMode);

start.addEventListener('click', () => {
  if (running) return;
  clearControls();
  ship = 240;
  shields = mode.shields;
  modeSelect.disabled = true;
  points = 0;
  wave = 1;
  time = cooldown = spawned = lastFrame = 0;
  drones = [];
  shots = [];
  status.textContent = 'Wave 1 incoming.';
  start.hidden = true;
  running = true;
  paused = false;
  pause.hidden = false;
  pause.textContent = "Pause patrol";
  board.focus();
  frameId = requestAnimationFrame(frame);
});
board.addEventListener('keydown', event => {
  if (!running || paused || !Object.hasOwn(keys, event.code)) return;
  event.preventDefault();
  heldKeys.add(keys[event.code]);
});
board.addEventListener('keyup', event => heldKeys.delete(keys[event.code]));
board.addEventListener('blur', () => heldKeys.clear());
function pausePatrol() {
  clearControls();
  if (!running || paused) return;
  paused = true;
  cancelAnimationFrame(frameId);
  pause.textContent = 'Resume patrol';
  status.textContent = 'Patrol paused. Resume when you are ready.';
}
function togglePause() {
  if (!running) return;
  if (!paused) return pausePatrol();
  clearControls();
  paused = false;
  lastFrame = 0;
  pause.textContent = 'Pause patrol';
  status.textContent = `Wave ${wave} in progress.`;
  board.focus();
  frameId = requestAnimationFrame(frame);
}
pause.addEventListener('click', togglePause);
board.addEventListener('keydown', event => {
  if (running && event.key === 'Escape') {
    event.preventDefault();
    togglePause();
  }
});
window.addEventListener('blur', pausePatrol);
document.addEventListener('visibilitychange', () => { if (document.hidden) pausePatrol(); });
for (const button of document.querySelectorAll('[data-control]')) {
  button.addEventListener('keydown', event => {
    if (!running || paused || (event.code !== 'Space' && event.code !== 'Enter')) return;
    event.preventDefault();
    heldKeys.add(button.dataset.control);
  });
  button.addEventListener('keyup', event => {
    if (event.code === 'Space' || event.code === 'Enter') heldKeys.delete(button.dataset.control);
  });
  button.addEventListener('blur', () => heldKeys.delete(button.dataset.control));
  button.addEventListener('pointerdown', event => {
    if (!running || paused || event.button !== 0) return;
    button.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, button.dataset.control);
  });
  for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(eventName, event => pointers.delete(event.pointerId));
  }
}
selectMode();
draw();

start.disabled = false;
