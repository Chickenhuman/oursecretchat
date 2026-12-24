// 협동전 연출. 우리가 낸 단어의 글자들이 초인공지능에게 날아가 꽂힌다.
import { letterGap, popText, shake, tone } from "./effects.js";
import { eyeBeams } from "./doom.js";

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const COLORS = { cat: "#ffb347", dog: "#f0e4d2", rabbit: "#ff9db0", bear: "#e0a06c", chick: "#ffd43b", dino: "#7fe0ae" };
const FLIGHT_MS = 240;

export function centerOf(node) {
  const box = node.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function slash(layer, { x, y }, color, delay, size) {
  [-52, -38].forEach((angle, index) => {
    const mark = document.createElement("u");
    mark.style.cssText = `left:${x - size / 2}px;top:${y - 5 + index * 24 - 12}px;width:${size}px;background:${color};opacity:0`;
    layer.appendChild(mark);
    mark.animate([
      { transform: `rotate(${angle}deg) scaleX(0)`, opacity: 1 },
      { transform: `rotate(${angle}deg) scaleX(1)`, opacity: 1, offset: 0.35 },
      { transform: `rotate(${angle}deg) scaleX(1) scaleY(.2)`, opacity: 0 },
    ], { duration: 340, delay: delay + index * 70, easing: "ease-out" }).finished.finally(() => mark.remove());
  });
}

// 맞는 순간까지 걸리는 시간(ms)을 돌려준다. 체력은 그때 깎인다.
export function attack({ word, hero, character, boss, layer, shell, damage, critical = false, delay = 0 }) {
  const cells = [...word.querySelectorAll("span")];
  const color = COLORS[character] || COLORS.cat;
  const step = Math.max(28, Math.min(80, 480 / cells.length));
  const hit = delay + (cells.length - 1) * step + FLIGHT_MS;
  const target = centerOf(boss);
  const power = Math.min(12, cells.length) + (critical ? 5 : 0);
  popText(layer, { x: target.x, y: target.y }, `-${damage.toLocaleString()}`, Math.min(80, 36 + power * 3), hit);
  tone({ at: hit, from: 240, to: 38, length: 240 + power * 24, volume: Math.min(0.5, 0.24 + power * 0.025), type: "sawtooth" });
  if (reducedMotion.matches) return 0;

  const from = hero && centerOf(hero);
  if (from) {
    const lunge = Math.sign(target.x - from.x) * 26;
    hero.animate([
      { transform: "none" },
      { transform: `translate(${-lunge * 0.4}px, 4px) scale(.94)`, offset: 0.25 },
      { transform: `translate(${lunge}px, -14px) scale(1.2)`, offset: 0.6 },
      { transform: "none" },
    ], { duration: 460, delay: Math.max(0, delay - 120), easing: "ease-out" });
  }
  cells.forEach((cell, index) => {
    const start = centerOf(cell);
    const at = delay + index * step;
    const shot = document.createElement("b");
    shot.textContent = cell.textContent;
    shot.style.cssText = `left:${start.x}px;top:${start.y}px;font-size:46px;color:${color};opacity:0`;
    layer.appendChild(shot);
    shot.animate([
      { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
      { transform: `translate(-50%, -50%) translate(${target.x - start.x}px, ${target.y - start.y}px) rotate(${index % 2 ? 260 : -260}deg) scale(.75)`, opacity: 1 },
    ], { duration: FLIGHT_MS, delay: at, easing: "cubic-bezier(.5,0,.9,.5)" }).finished.finally(() => shot.remove());
    tone({ at: at + FLIGHT_MS, from: 420 + index * 45, to: 90, length: 80, volume: 0.13, type: "square" });
    boss.animate([
      { transform: "none", filter: "none" },
      { transform: `translate(${index % 2 ? 7 : -7}px, -5px) rotate(${index % 2 ? 5 : -5}deg)`, filter: "brightness(1.9)", offset: 0.3 },
      { transform: "none", filter: "none" },
    ], { duration: 130, delay: at + FLIGHT_MS });
  });
  slash(layer, target, color, hit, 110 + power * 9);
  if (critical) slash(layer, target, "#fff2d0", hit + 160, 210);
  shake(shell, 5 + power * 1.6, hit);
  setTimeout(() => navigator.vibrate?.(20 + power * 6), hit);
  return hit;
}

// 초인공지능이 체력을 채우는 순간
export function heal({ bar, layer, amount, delay }) {
  const at = centerOf(bar);
  popText(layer, { x: at.x, y: at.y + 34 }, `+${amount.toLocaleString()}`, 34, delay);
  tone({ at: delay, from: 90, to: 210, length: 260, volume: 0.14, type: "triangle" });
}

// 무한 모드에서 초인공지능이 더 강해져 되살아난다.
export function revive({ boss, layer, shell, text }) {
  popText(layer, centerOf(boss), text, 58, 0);
  tone({ at: 0, from: 50, to: 320, length: 700, volume: 0.28, type: "sawtooth" });
  if (reducedMotion.matches) return;
  boss.animate([
    { transform: "scale(.7)", filter: "brightness(.3)" },
    { transform: "scale(1.35)", filter: "brightness(2)", offset: 0.5 },
    { transform: "none", filter: "none" },
  ], { duration: 640, easing: "ease-out" });
  shake(shell, 12, 200);
}

// 틀린 사람은 초인공지능의 광선을 맞고 목숨을 하나 잃는다.
export function strike({ hero, layer, shell, delay }) {
  tone({ at: delay, from: 1_300, to: 70, length: 420, volume: 0.2, type: "sawtooth" });
  if (reducedMotion.matches) return;
  eyeBeams(centerOf(hero), layer, delay, 420);
  hero.animate([
    { transform: "none", filter: "none" },
    { transform: "translate(-9px, 3px) rotate(-10deg)", filter: "brightness(2.4)", offset: 0.2 },
    { transform: "translate(9px, 0) rotate(9deg)", filter: "brightness(.6)", offset: 0.45 },
    { transform: "translate(-5px, 0) rotate(-5deg)", offset: 0.7 },
    { transform: "none", filter: "none" },
  ], { duration: 620, delay: delay + 80 });
  shake(shell, 13, delay + 80);
  setTimeout(() => navigator.vibrate?.([70, 40, 130]), delay);
}

// 글자가 찍히는 동안 낸 사람의 캐릭터가 통통 튄다.
export function speak(face, letters) {
  if (!face || reducedMotion.matches) return;
  const gap = letterGap(letters);
  for (let index = 0; index < letters; index += 1) {
    face.animate([
      { transform: "none" }, { transform: `translateY(${-6 - index}px) scale(1.06, .97)`, offset: 0.4 }, { transform: "none" },
    ], { duration: gap + 40, delay: index * gap });
    face.querySelector(".face-mouth")?.animate([
      { transform: "none" }, { transform: "scaleY(1.7)", offset: 0.4 }, { transform: "none" },
    ], { duration: gap + 30, delay: index * gap });
  }
}
