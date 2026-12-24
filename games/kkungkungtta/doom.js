// 초인공지능을 상대로 고르면 공책이 타버리고 폐허로 바뀌는 테마와 봇 얼굴
import { letterGap, tone } from "./effects.js";

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const themeColor = document.querySelector('meta[name="theme-color"]');
const EYES = '<path class="eye" d="M50 78L90 90Q88 101 74 100Q56 97 50 78Z"/><path class="eye" d="M150 78L110 90Q112 101 126 100Q144 97 150 78Z"/>';

const robot = document.createElement("div");
robot.className = "robot";
robot.setAttribute("aria-hidden", "true");
const ROBOT_SVG = `<svg viewBox="0 0 200 176">
  <defs><radialGradient id="eye-glow"><stop offset="0" stop-color="#ff3a1c" stop-opacity=".95"/><stop offset="1" stop-color="#ff3a1c" stop-opacity="0"/></radialGradient></defs>
  <g class="cables"><path d="M58 32C40 20 34 8 12 12"/><path d="M48 46C28 38 20 30 2 40"/><path d="M142 32C158 18 170 10 184 2"/><path d="M152 46C172 40 176 26 198 34"/></g>
  <g class="jaw"><path fill="#3a322f" d="M54 122H146L137 158Q100 176 63 158Z"/><path fill="#120c0b" d="M64 124H136L131 143Q100 151 69 143Z"/><path fill="#a8988a" d="M70 141L72 130H80V145ZM84 146V132H93V148ZM97 148V132H106V148ZM110 147V132H118V145ZM122 144V130H129L130 141Z"/></g>
  <path fill="#5d524c" d="M36 66Q40 16 100 12Q160 16 164 66L170 96L148 128H52L30 96Z"/>
  <path fill="#7d6f66" d="M46 58Q54 24 98 20L94 34Q64 38 56 62Z"/>
  <path fill="#3a322f" d="M100 12Q160 16 164 66L170 96L148 128H122L136 104L146 66Q138 30 100 12Z"/>
  <path fill="#231b19" d="M18 72H34V104H22ZM182 72H166V104H178Z"/>
  <path fill="#120c0b" d="M40 70L95 88L92 108Q62 112 44 98ZM160 70L105 88L108 108Q138 112 156 98Z"/>
  <path fill="#120c0b" d="M94 110L100 98L106 110L103 117H97Z"/>
  <path fill="#a8988a" d="M62 118H74V127H62ZM77 118H88V130H77ZM91 118H99V131H91ZM102 118H110V131H102ZM113 118H124V130H113ZM127 118H138V127H127Z"/>
  <path class="crack" d="M112 14L106 30L118 40L110 54L116 64"/>
  <path class="wire" d="M136 36Q150 42 146 56M130 42Q140 48 139 60"/>
  <g class="glow"><circle cx="72" cy="91" r="34" fill="url(#eye-glow)"/><circle cx="128" cy="91" r="34" fill="url(#eye-glow)"/></g>
  <g class="eyes">${EYES}<g class="pupils"><ellipse cx="73" cy="92" rx="7" ry="3.6"/><ellipse cx="127" cy="92" rx="7" ry="3.6"/></g></g>
  <path fill="#6d6059" d="M36 62L96 80V90L38 74ZM164 62L104 80V90L162 74Z"/>
</svg>`;
robot.innerHTML = ROBOT_SVG;

let doomed = false;
let burning = null;

export function isDoomed() {
  return doomed;
}

// mood: idle(대기), think(단어 고르는 중), win(이김), dead(짐)
export function placeRobot(slot, mood) {
  if (robot.parentElement !== slot) slot.appendChild(robot);
  robot.dataset.mood = mood;
}

// 봇 차례가 아닐 때 그 자리를 비운다.
export function clearRobot(slot) {
  if (robot.parentElement === slot) robot.remove();
}

export function robotIcon() {
  return ROBOT_SVG;
}

function paint(on) {
  if (on) document.documentElement.dataset.theme = "doom";
  else delete document.documentElement.dataset.theme;
  themeColor.content = on ? "#1c0f0c" : "#ffd43b";
}

// 가장자리가 들쭉날쭉한 구멍. 점 개수가 같아야 크기가 부드럽게 커진다.
function charredHole(x, y, radius, jagged) {
  const points = jagged.map((scale, index) => {
    const angle = (index / jagged.length) * Math.PI * 2;
    return `${x + Math.cos(angle) * radius * scale}px ${y + Math.sin(angle) * radius * scale}px`;
  });
  return `polygon(${points.join(",")})`;
}

function burn(layer, onPaint) {
  const cover = document.createElement("div");
  cover.className = "burn";
  cover.innerHTML = `<div class="burn-fire"></div><div class="burn-ash"></div><svg viewBox="40 66 120 46">${EYES}</svg>`;
  layer.appendChild(cover);
  const [fire, ash, eyes] = cover.children;
  const x = innerWidth / 2;
  const y = innerHeight * 0.3;
  const jagged = Array.from({ length: 110 }, () => 0.94 + Math.random() * 0.1);
  const reach = Math.hypot(innerWidth, innerHeight) * 1.25;
  const spread = { duration: 620, easing: "cubic-bezier(.5,0,.8,.6)", fill: "both" };
  const grow = [{ clipPath: charredHole(x, y, 0, jagged) }, { clipPath: charredHole(x, y, reach, jagged) }];
  fire.animate(grow, spread);
  ash.animate(grow, { ...spread, delay: 28 });
  eyes.animate([
    { transform: "scaleY(0)", opacity: 0 },
    { transform: "scaleY(.12)", opacity: 1, offset: 0.35 },
    { transform: "scaleY(1)", opacity: 1 },
  ], { duration: 260, delay: 760, easing: "ease-out", fill: "both" });
  const fade = cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, delay: 1_260, fill: "both" });
  tone({ at: 0, from: 90, to: 32, length: 900, volume: 0.3, type: "sawtooth" });
  tone({ at: 760, from: 60, to: 240, length: 420, volume: 0.22, type: "square" });
  const swap = setTimeout(() => { paint(true); onPaint(); }, 700);
  const stop = () => { clearTimeout(swap); cover.remove(); };
  fade.onfinish = stop;
  return stop;
}

// onPaint는 색이 바뀌는 순간(화면이 다 가려졌을 때) 불린다.
export function setDoom(on, layer, onPaint = () => {}) {
  if (on === doomed) { onPaint(); return; }
  doomed = on;
  burning?.();
  burning = null;
  if (!on || reducedMotion.matches) {
    paint(on);
    onPaint();
    return;
  }
  burning = burn(layer, onPaint);
}

function beam(layer, from, to, delay, duration = 170) {
  const ray = document.createElement("s");
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  ray.style.cssText = `left:${from.x}px;top:${from.y - 3}px;width:${length}px;transform:rotate(${angle}rad)`;
  layer.appendChild(ray);
  ray.animate([{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration, delay, fill: "both" })
    .finished.finally(() => ray.remove());
}

function eyeCenters() {
  return [...robot.querySelectorAll(".eye")].map((node) => {
    const box = node.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
}

export function eyeBeams(target, layer, delay, duration) {
  if (robot.isConnected) eyeCenters().forEach((eye) => beam(layer, eye, target, delay, duration));
}

// 봇이 단어를 뱉을 때 글자마다 눈이 번쩍이고 광선이 그 칸에 글자를 새긴다.
export function fireEyes(word, layer) {
  if (!robot.isConnected) return;
  const cells = [...word.querySelectorAll("span")];
  const gap = letterGap(cells.length);
  const center = (node) => {
    const box = node.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  };
  cells.forEach((_, index) => tone({ at: index * gap, from: 1_500 - index * 60, to: 180, length: 90, volume: 0.07, type: "sawtooth" }));
  if (reducedMotion.matches) return;
  const eyes = eyeCenters();
  const strength = Math.min(1, 0.35 + cells.length * 0.09);
  cells.forEach((cell, index) => {
    const delay = index * gap;
    eyes.forEach((eye) => beam(layer, eye, center(cell), delay));
    robot.querySelector(".glow").animate([
      { transform: "scale(1.15)", opacity: 1 },
      { transform: "scale(.8)", opacity: 0.45 },
    ], { duration: gap + 60, delay });
    robot.querySelector(".jaw").animate([
      { transform: "translateY(0)" }, { transform: "translateY(9px)", offset: 0.4 }, { transform: "translateY(0)" },
    ], { duration: gap + 30, delay });
  });
  // 마지막 글자에서 눈이 가장 크게 터진다.
  robot.querySelector(".glow").animate([
    { transform: `scale(${1 + strength * 1.5})`, opacity: 1 },
    { transform: "scale(.8)", opacity: 0.45 },
  ], { duration: 520, delay: cells.length * gap + 60, easing: "ease-out" });
  robot.firstElementChild.animate([
    { transform: "scale(1)" }, { transform: `scale(${1 + strength * 0.16})`, offset: 0.25 }, { transform: "scale(1)" },
  ], { duration: 300, delay: (cells.length - 1) * gap + 90 });
}
