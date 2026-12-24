"use strict";

const { BOT_UID } = require("./bot");

// 협동전: 두 사람이 초인공지능의 체력을 깎는다. 초인공지능은 단어를 낼 때마다 체력을 회복한다.
const START_HP = 3000;
const START_LIVES = 3;
const HEAL_RATE = 0.5;
// 초인공지능이 단어를 못 이으면 막아버린 단어의 피해가 모두 합쳐 세 배가 된다.
const STUCK_EXTRA = 2;

function newCoop(players) {
  return {
    hp: START_HP,
    maxHp: START_HP,
    lives: Object.fromEntries(players.map((player) => [player.uid, START_LIVES])),
  };
}

// 첫 번째 사람 → 두 번째 사람 → 초인공지능 순서. 목숨이 없는 사람은 건너뛴다.
function turnAfter(players, coop, uid) {
  const order = [...players.map((player) => player.uid), BOT_UID];
  const from = order.indexOf(uid);
  for (let step = 1; step <= order.length; step += 1) {
    const next = order[(from + step) % order.length];
    if (next === BOT_UID || coop.lives[next] > 0) return next;
  }
  return BOT_UID;
}

// 단어 하나가 체력에 준 변화. 사람은 깎고(음수) 초인공지능은 채운다(양수).
function hpChange(uid, points) {
  return uid === BOT_UID ? Math.round(points * HEAL_RATE) : -points;
}

function changeHp(coop, amount) {
  return { ...coop, hp: Math.max(0, coop.hp + amount) };
}

function loseLife(coop, uid) {
  return { ...coop, lives: { ...coop.lives, [uid]: Math.max(0, (coop.lives[uid] || 0) - 1) } };
}

function isWiped(coop) {
  return Object.values(coop.lives).every((lives) => lives <= 0);
}

module.exports = { START_HP, START_LIVES, STUCK_EXTRA, changeHp, hpChange, isWiped, loseLife, newCoop, turnAfter };
