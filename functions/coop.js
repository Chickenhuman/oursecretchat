"use strict";

const { BOT_UID } = require("./bot");

// 협동전과 보스전(혼자 하는 협동전): 사람이 초인공지능의 체력을 깎는다. 초인공지능은 단어를 낼 때마다 체력을 회복한다.
const START_LIVES = 3;
// hp: 한 사람 몫의 체력, heal: 단어 점수 중 회복하는 비율, time: 제한 시간 배율, words: 초인공지능이 고르는 단어
const LEVELS = {
  easy: { hp: 1200, heal: 0.4, time: 1, words: "kind" },
  normal: { hp: 2000, heal: 0.5, time: 0.75, words: "mean" },
  hard: { hp: 2400, heal: 0.55, time: 0.65, words: "cruel" },
};
// 아무리 빨라져도 이보다 짧아지지 않는다.
const MIN_TURN_MS = 2_500;
// 초인공지능이 단어를 못 이으면 막아버린 단어의 피해가 모두 합쳐 세 배가 된다.
const STUCK_EXTRA = 2;

// 혼자하기 방의 참가자 목록에는 봇도 들어 있다.
function humansOf(players) {
  return players.filter((player) => player.uid !== BOT_UID);
}

// 무한 모드는 쓰러뜨릴 때마다 체력, 회복, 속도, 단어가 모두 조금씩 매서워진다.
function statsFor(level, stage) {
  if (level !== "endless") return LEVELS[level] || LEVELS.normal;
  return {
    hp: 700 + 300 * stage,
    heal: Math.min(0.7, 0.35 + 0.05 * stage),
    time: Math.max(0.45, 1.07 - 0.07 * stage),
    words: stage <= 2 ? "kind" : stage <= 4 ? "normal" : "mean",
  };
}

function bossFields(level, stage, humanCount) {
  const { hp, ...stats } = statsFor(level, stage);
  return { level, stage, hp: hp * humanCount, maxHp: hp * humanCount, ...stats };
}

function newCoop(players, level = "normal") {
  const humans = humansOf(players);
  return {
    ...bossFields(level, 1, humans.length),
    lives: Object.fromEntries(humans.map((player) => [player.uid, START_LIVES])),
  };
}

// 무한 모드의 다음 단계. 모두 목숨을 하나씩 되찾아 탈락한 사람도 돌아온다.
function nextStage(coop) {
  const uids = Object.keys(coop.lives);
  return {
    ...bossFields(coop.level, coop.stage + 1, uids.length),
    lives: Object.fromEntries(uids.map((uid) => [uid, Math.min(START_LIVES, coop.lives[uid] + 1)])),
  };
}

function coopTurnMs(durationMs, coop) {
  return coop ? Math.max(MIN_TURN_MS, Math.round((durationMs * (coop.time || 1)) / 100) * 100) : durationMs;
}

// 첫 번째 사람 → 두 번째 사람 → 초인공지능 순서. 목숨이 없는 사람은 건너뛴다.
function turnAfter(players, coop, uid) {
  const order = [...humansOf(players).map((player) => player.uid), BOT_UID];
  const from = order.indexOf(uid);
  for (let step = 1; step <= order.length; step += 1) {
    const next = order[(from + step) % order.length];
    if (next === BOT_UID || coop.lives[next] > 0) return next;
  }
  return BOT_UID;
}

// 단어 하나가 체력에 준 변화. 사람은 깎고(음수) 초인공지능은 채운다(양수).
function hpChange(coop, uid, points) {
  return uid === BOT_UID ? Math.round(points * (coop.heal ?? LEVELS.normal.heal)) : -points;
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

module.exports = { STUCK_EXTRA, changeHp, coopTurnMs, hpChange, humansOf, isWiped, loseLife, newCoop, nextStage, turnAfter };
