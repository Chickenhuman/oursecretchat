// 단어가 한 글자씩 찍히는 연출. 글자가 많을수록 갈수록 커지고 세진다.
const SOUND_KEY = "kkungkungtta_sound";
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const INK = ["#d3202b", "#23303f", "#2f9e78", "#ffd43b"];
const EMBERS = ["#ff5a36", "#ffb347", "#8a2a14", "#e8dccb"];

let audio = null;
let soundOn = true;
try { soundOn = localStorage.getItem(SOUND_KEY) !== "off"; } catch { /* 저장소를 못 쓰면 켜진 채로 둔다 */ }

export function isSoundOn() {
  return soundOn;
}

export function toggleSound() {
  soundOn = !soundOn;
  try { localStorage.setItem(SOUND_KEY, soundOn ? "on" : "off"); } catch { /* 이번 방문에만 적용 */ }
  return soundOn;
}

// 브라우저는 사용자가 화면을 누른 뒤에만 소리를 허용한다.
export function unlockSound() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  audio ||= new AudioContextClass();
  if (audio.state === "suspended") void audio.resume();
}

export function tone({ at, from, to, length, volume, type }) {
  if (!soundOn || audio?.state !== "running") return;
  const start = audio.currentTime + at / 1000;
  const end = start + length / 1000;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, start);
  oscillator.frequency.exponentialRampToValueAtTime(to, end);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, end);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(end);
}

// 글자 사이 간격. 긴 단어는 더 촘촘해서 전체가 0.7초를 넘지 않는다.
export function letterGap(length) {
  return Math.max(35, Math.min(95, 620 / length));
}

export function shake(target, strength, delay) {
  const frames = [0, 1, -0.8, 0.55, -0.35, 0.15, 0].map((amount, index) => ({
    transform: `translate(${amount * strength}px, ${(index % 2 ? 1 : -1) * amount * strength * 0.7}px)`,
  }));
  target.animate(frames, { duration: 200 + strength * 12, delay, easing: "ease-out" });
}

function splash(layer, { x, y }, amount, power, delay) {
  const colors = document.documentElement.dataset.theme === "doom" ? EMBERS : INK;
  for (let index = 0; index < amount; index += 1) {
    const drop = document.createElement("i");
    const size = 5 + Math.random() * (5 + power);
    const angle = Math.random() * Math.PI * 2;
    const distance = 50 + Math.random() * (40 + power * 16);
    drop.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size}px;background:${colors[index % colors.length]};opacity:0`;
    layer.appendChild(drop);
    drop.animate([
      { transform: "translate(-50%, -50%)", opacity: 1 },
      { transform: `translate(${Math.cos(angle) * distance}px, ${Math.sin(angle) * distance + 50}px) scale(.3)`, opacity: 0 },
    ], { duration: 420 + Math.random() * 320, delay, easing: "cubic-bezier(.1,.7,.4,1)" }).finished
      .finally(() => drop.remove());
  }
}

export function popText(layer, { x, y }, text, size, delay) {
  const label = document.createElement("b");
  label.textContent = text;
  label.style.cssText = `left:${x}px;top:${y}px;font-size:${size}px;opacity:0`;
  layer.appendChild(label);
  label.animate([
    { transform: "translate(-50%, -20%) scale(.4)", opacity: 0 },
    { transform: "translate(-50%, -70%) scale(1.25) rotate(-6deg)", opacity: 1, offset: 0.2 },
    { transform: "translate(-50%, -80%) scale(1) rotate(-4deg)", opacity: 1, offset: 0.7 },
    { transform: "translate(-50%, -150%) scale(1) rotate(-4deg)", opacity: 0 },
  ], { duration: 950, delay, easing: "ease-out" }).finished.finally(() => label.remove());
}

// 칸에 글자를 타다닥 찍고 마지막에 크게 때린다. wrong이면 X표와 함께 떨어지는 소리를 내고 points만큼 깎인다.
export function slamWord({ word, layer, shell, points = 0, wrong = false }) {
  const cells = [...word.querySelectorAll("span")];
  const count = cells.length;
  const gap = letterGap(count);
  const finish = gap * (count - 1) + 90;
  const power = Math.min(12, count);

  cells.forEach((cell, index) => {
    tone({ at: index * gap, from: 260 + index * 55, to: 130 + index * 30, length: 60, volume: 0.1 + index * 0.012, type: "square" });
    if (reducedMotion.matches) return;
    const letter = cell.firstElementChild;
    letter.animate([
      { transform: `scale(${1.7 + index * 0.3}) rotate(${index % 2 ? 9 : -9}deg)`, opacity: 0 },
      { transform: "scale(.86)", opacity: 1, offset: 0.55 },
      { transform: "scale(1)", opacity: 1 },
    ], { duration: 150, delay: index * gap, easing: "ease-in", fill: "backwards" });
    if (index < count - 1) shake(shell, 1 + index * 0.7, index * gap + 80);
  });

  if (wrong) tone({ at: finish, from: 210, to: 55, length: 480, volume: 0.22, type: "sawtooth" });
  else tone({ at: finish, from: 170 + power * 6, to: 42, length: 170 + power * 22, volume: Math.min(0.5, 0.2 + power * 0.03), type: "triangle" });
  if (reducedMotion.matches) return;

  const box = word.getBoundingClientRect();
  const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  word.animate([
    { transform: "scale(1)" },
    { transform: `scale(${1.05 + power * 0.018})`, offset: 0.25 },
    { transform: "scale(1)" },
  ], { duration: 260, delay: finish, easing: "ease-out" });
  shake(shell, wrong ? 14 : 3 + power * 1.5, finish);
  splash(layer, center, wrong ? 0 : 6 + power * 4, power, finish);
  if (points > 0) {
    popText(layer, { x: center.x, y: box.top + 8 }, wrong ? `-${points.toLocaleString()}점` : `+${points.toLocaleString()}`, wrong ? 40 : Math.min(76, 34 + power * 4), finish);
  }
  setTimeout(() => navigator.vibrate?.(wrong ? [60, 40, 120] : 12 + power * 5), finish);
}

// 단어를 보내지 못했을 때
export function buzz() {
  tone({ at: 0, from: 180, to: 110, length: 150, volume: 0.16, type: "sawtooth" });
  navigator.vibrate?.(40);
}

export function tick(last = false) {
  tone({ at: 0, from: last ? 880 : 520, to: last ? 860 : 500, length: 110, volume: 0.12, type: "square" });
}
