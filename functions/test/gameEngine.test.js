"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getAllowedStarts,
  getLastSyllable,
  getTurnDurationMs,
  getWordScore,
  getWrongPenalty,
  judgeWord,
  nextPlayerUid,
  normalizeSettings,
  normalizeWord,
  validateWordShape,
} = require("../gameEngine");
const dictionary = require("../dictionary");
const { pickBotWord, pickPromptWord } = require("../bot");
const { addScore } = require("../ranking");
const { changeHp, coopTurnMs, hpChange, isWiped, loseLife, newCoop, nextStage, turnAfter } = require("../coop");

test("단어를 NFC 한글 형태로 정규화한다", () => {
  assert.equal(normalizeWord("  기차표  "), "기차표");
  assert.equal(getLastSyllable("기차표"), "표");
});

test("기본 3글자 규칙과 이어지는 글자를 판정한다", () => {
  assert.deepEqual(validateWordShape({ word: "표고버", previousWord: "기차표", usedWords: [] }), {
    valid: true,
    word: "표고버",
    requiredSyllable: "표",
  });
  assert.equal(validateWordShape({ word: "자동차", previousWord: "기차표" }).code, "wrong_start");
  assert.equal(validateWordShape({ word: "표범", previousWord: "기차표" }).code, "wrong_length");
});

test("무제한 길이, 중복, 한글 외 문자를 판정한다", () => {
  assert.equal(validateWordShape({ word: "바다", wordLength: 0 }).valid, true);
  assert.equal(validateWordShape({ word: "바다", wordLength: 0, usedWords: ["바다"] }).code, "already_used");
  assert.equal(validateWordShape({ word: "KOREA", wordLength: 0 }).code, "invalid_chars");
});

test("설정은 서버 허용 범위로 제한된다", () => {
  assert.deepEqual(normalizeSettings({ wordLength: 0, baseTurnSeconds: 99, minTurnSeconds: 20 }), {
    wordLength: 0,
    allowProperNouns: true,
    allowMixed: true,
    allowRetry: true,
    gameType: "versus",
    bossLevel: "normal",
    botLevel: "hard",
    baseTurnSeconds: 30,
    speedUpEnabled: true,
    speedUpEvery: 4,
    speedUpSeconds: 1,
    minTurnSeconds: 15,
  });
});

test("가속 규칙은 설정한 턴 묶음마다 적용되고 최솟값에서 멈춘다", () => {
  const settings = { baseTurnSeconds: 12, speedUpEvery: 4, speedUpSeconds: 2, minTurnSeconds: 5 };
  assert.equal(getTurnDurationMs(settings, 1), 12000);
  assert.equal(getTurnDurationMs(settings, 4), 12000);
  assert.equal(getTurnDurationMs(settings, 5), 10000);
  assert.equal(getTurnDurationMs(settings, 100), 5000);
});

test("두 플레이어 사이에서 다음 차례를 고른다", () => {
  const players = [{ uid: "a" }, { uid: "b" }];
  assert.equal(nextPlayerUid(players, "a"), "b");
  assert.equal(nextPlayerUid(players, "b"), "a");
  assert.equal(nextPlayerUid([{ uid: "a" }], "a"), null);
});

test("두 사람이 번갈아 단어를 잇는 한 판 흐름", () => {
  const players = [{ uid: "me" }, { uid: "partner" }];
  const settings = normalizeSettings({ wordLength: 3, baseTurnSeconds: 12, speedUpEvery: 2, speedUpSeconds: 1 });
  let turnUid = "me";
  const usedWords = [];

  for (const word of ["자동차", "차고지", "지우개", "개나리"]) {
    const result = validateWordShape({ word, previousWord: usedWords.at(-1), usedWords, wordLength: settings.wordLength });
    assert.equal(result.valid, true);
    usedWords.push(result.word);
    turnUid = nextPlayerUid(players, turnUid);
  }

  assert.deepEqual(usedWords, ["자동차", "차고지", "지우개", "개나리"]);
  assert.equal(turnUid, "me");
  assert.equal(getTurnDurationMs(settings, 1), 12000);
  assert.equal(getTurnDurationMs(settings, 3), 11000);
  assert.equal(validateWordShape({ word: "자동차", previousWord: "개나리", usedWords, wordLength: 3 }).code, "wrong_start");
  assert.equal(validateWordShape({ word: "자동차", previousWord: "", usedWords, wordLength: 3 }).code, "already_used");
});

test("두음법칙으로 바뀐 글자도 이어갈 수 있다", () => {
  const cases = { 력: ["력", "역"], 리: ["리", "이"], 락: ["락", "낙"], 녀: ["녀", "여"], 론: ["론", "논"], 례: ["례", "예"], 나: ["나"], 레: ["레"], 표: ["표"] };
  for (const [syllable, expected] of Object.entries(cases)) assert.deepEqual(getAllowedStarts(syllable), expected);
  assert.equal(validateWordShape({ word: "역도산", previousWord: "보온력" }).valid, true);
  assert.equal(validateWordShape({ word: "역도산", previousWord: "기차역" }).valid, true);
  assert.equal(validateWordShape({ word: "력도산", previousWord: "기차역" }).code, "wrong_start");
});

test("내장 사전으로 단어를 판정한다", () => {
  for (const word of ["개나리", "자동차", "기차표", "사과", "컴퓨터"]) assert.equal(dictionary.hasWord(word), true, word);
  for (const word of ["표고버", "뷁뷁뷁", "", "개나리01"]) assert.equal(dictionary.hasWord(word), false, word);
});

test("우리말샘과 위키낱말사전의 단어는 고유명사를 꺼도 인정한다", () => {
  for (const word of ["갓생", "점메추", "저메추", "혼밥", "워라밸"]) assert.equal(dictionary.hasWord(word), true, word);
});

test("고유명사는 허용했을 때만 인정한다", () => {
  for (const word of ["손흥민", "포켓몬", "카카오톡", "리그오브레전드"]) {
    assert.equal(dictionary.hasWord(word), false, word);
    assert.equal(dictionary.hasWord(word, true), true, word);
  }
  assert.equal(dictionary.hasWord("개나리", true), true);
  assert.equal(dictionary.hasWord("뷁뷁뷁", true), false);
  const input = { word: "손흥민", wordLength: 3, turnNumber: 2, dictionary };
  assert.equal(judgeWord({ ...input, allowProperNouns: true }).valid, true);
  assert.equal(judgeWord({ ...input, allowProperNouns: false }).code, "not_in_dictionary");
  assert.equal(normalizeSettings({ allowProperNouns: false }).allowProperNouns, false);
});

test("한방단어는 첫 턴에만 막는다", () => {
  const input = { word: "새벽녘", wordLength: 3, dictionary };
  assert.equal(judgeWord({ ...input, turnNumber: 1 }).code, "one_shot");
  assert.equal(judgeWord({ ...input, turnNumber: 2 }).valid, true);
  assert.equal(judgeWord({ ...input, word: "자동차", turnNumber: 1 }).valid, true);
  assert.equal(judgeWord({ ...input, word: "뷁뷁뷁", turnNumber: 1 }).code, "not_in_dictionary");
});

test("초보봇은 가끔 틀리고 초인공지능은 이을 단어가 있으면 틀리지 않는다", () => {
  for (const botLevel of ["easy", "hard"]) {
    for (const wordLength of [0, 2, 3, 4]) {
      const settings = normalizeSettings({ wordLength, botLevel });
      const room = { turnNumber: 2, lastWord: "보온력", usedWords: ["역도산"] };
      const word = pickBotWord({ room, settings, dictionary });
      const verdict = judgeWord({ dictionary, wordLength, allowProperNouns: true, word, previousWord: "보온력", usedWords: ["역도산"], turnNumber: 2 });
      assert.equal(verdict.valid, true, word);
    }
  }
  const pick = (botLevel, lastWord, extra = {}) => pickBotWord({
    room: { turnNumber: 99, lastWord }, settings: normalizeSettings({ botLevel, ...extra }), dictionary, random: () => 0.01,
  });
  assert.equal(dictionary.hasWord(pick("easy", "개나리"), true), false);
  assert.equal(dictionary.hasWord(pick("hard", "개나리"), true), true);
  assert.equal(pick("hard", "새벽녘"), "", "한방단어에는 초인공지능도 진다");
});

test("초인공지능은 글자 수가 자유면 긴 단어도 낸다", () => {
  const settings = normalizeSettings({ wordLength: 0, botLevel: "hard" });
  const lengths = Array.from({ length: 200 }, () => pickBotWord({ room: { turnNumber: 2, lastWord: "사과" }, settings, dictionary }).length);
  assert.ok(Math.max(...lengths) > 4);
});

test("제시어는 국어사전 단어이고 이어가기 쉽다", () => {
  for (const wordLength of [0, 2, 3, 4]) {
    const word = pickPromptWord({ settings: normalizeSettings({ wordLength }), dictionary });
    assert.equal(dictionary.hasWord(word), true, word);
    if (wordLength) assert.equal(word.length, wordLength);
    assert.ok(dictionary.countWordsStartingWith(getAllowedStarts(getLastSyllable(word)), wordLength) >= 100, word);
  }
});

test("점수는 길고 빠를수록 높다", () => {
  const score = (word, remainingMs) => getWordScore({ word, remainingMs, durationMs: 10000 });
  assert.equal(score("기차표", 0), 90);
  assert.equal(score("기차표", 10000), 180);
  assert.equal(score("기차표", 99999), 180);
  assert.equal(score("기차표", -500), 90);
  assert.ok(score("리그오브레전드", 0) > score("기차표", 10000));
});

test("랭킹은 봇별로 점수순이고 50위까지만 남긴다", () => {
  let boards;
  let rank;
  for (let score = 1; score <= 50; score += 1) ({ boards, rank } = addScore(boards, "hard", { score, atMs: score }));
  assert.equal(rank, 1);
  assert.equal(addScore(boards, "hard", { score: 0, atMs: 99 }).rank, null);
  assert.equal(addScore(boards, "hard", { score: 48, atMs: 99 }).rank, 4, "동점이면 먼저 세운 기록이 위");
  ({ boards, rank } = addScore(boards, "easy", { score: 5, atMs: 1 }));
  assert.equal(rank, 1);
  assert.equal(boards.hard.length, 50);
});

test("영어와 숫자는 단어 중간에만 쓸 수 있다", () => {
  const code = (word) => validateWordShape({ word, wordLength: 0 }).code || "ok";
  assert.equal(code("코로나19바이러스"), "ok");
  assert.equal(code("코로나19"), "invalid_chars");
  assert.equal(code("19세기"), "invalid_chars");
  assert.equal(code("가-나"), "invalid_chars");
  assert.equal(normalizeWord("한글a타자"), "한글A타자");
  assert.equal(validateWordShape({ word: "가b나", usedWords: ["가B나"], wordLength: 3 }).code, "already_used");
});

test("영어와 숫자 허용을 끄면 사람도 봇도 쓸 수 없다", () => {
  const input = { word: "코로나19바이러스", wordLength: 0, turnNumber: 2, allowProperNouns: true, dictionary };
  assert.equal(judgeWord({ ...input, allowMixed: false }).code, "mixed_off");
  const load = (name) => ({ words: new Set(name === "titles" ? ["가1나", "가나나"] : []) });
  const fake = { load, hasWord: () => true, countWordsStartingWith: () => 9 };
  const settings = normalizeSettings({ wordLength: 3, allowMixed: false });
  for (let index = 0; index < 20; index += 1) {
    assert.equal(pickBotWord({ room: { lastWord: "가" }, settings, dictionary: fake }), "가나나");
  }
});

test("협동전은 사람, 사람, 초인공지능 순서로 돌고 탈락한 사람은 건너뛴다", () => {
  const players = [{ uid: "a" }, { uid: "b" }];
  let coop = newCoop(players);
  assert.deepEqual(["a", "b", "bot"].map((uid) => turnAfter(players, coop, uid)), ["b", "bot", "a"]);
  for (let index = 0; index < 3; index += 1) coop = loseLife(coop, "b");
  assert.equal(coop.lives.b, 0);
  assert.equal(isWiped(coop), false);
  assert.deepEqual(["a", "b", "bot"].map((uid) => turnAfter(players, coop, uid)), ["bot", "bot", "a"]);
  for (let index = 0; index < 3; index += 1) coop = loseLife(coop, "a");
  assert.equal(isWiped(coop), true);
});

test("협동전에서 사람은 체력을 깎고 초인공지능은 절반만 회복한다", () => {
  const coop = newCoop([{ uid: "a" }, { uid: "b" }]);
  assert.equal(changeHp(coop, hpChange(coop, "a", 180)).hp, 3820);
  assert.equal(changeHp(coop, hpChange(coop, "bot", 175)).hp, 4088);
  assert.equal(changeHp(coop, hpChange(coop, "a", 99999)).hp, 0);
});

test("보스전은 혼자서 봇과 번갈아 하고 체력도 한 사람 몫이다", () => {
  const players = [{ uid: "a" }, { uid: "bot" }];
  const coop = newCoop(players);
  assert.equal(coop.hp, 2000);
  assert.deepEqual(coop.lives, { a: 3 });
  assert.equal(turnAfter(players, coop, "a"), "bot");
  assert.equal(turnAfter(players, coop, "bot"), "a");
});

test("보스 난이도가 오를수록 체력과 회복이 늘고 시간이 준다", () => {
  const [easy, normal, hard] = ["easy", "normal", "hard"].map((level) => newCoop([{ uid: "a" }], level));
  assert.ok(easy.hp < normal.hp && normal.hp < hard.hp);
  assert.ok(easy.heal < normal.heal && normal.heal < hard.heal);
  assert.deepEqual([easy, normal, hard].map((coop) => coopTurnMs(12000, coop)), [12000, 9000, 7800]);
  assert.equal(coopTurnMs(3000, hard), 2500);
  assert.equal(coopTurnMs(12000, null), 12000);
});

test("무한 모드는 단계마다 강해지고 목숨을 하나씩 돌려준다", () => {
  let coop = loseLife(newCoop([{ uid: "a" }, { uid: "b" }], "endless"), "b");
  coop = loseLife(loseLife(coop, "b"), "b");
  const next = nextStage({ ...coop, hp: 0 });
  assert.equal(next.stage, 2);
  assert.deepEqual(next.lives, { a: 3, b: 1 });
  assert.equal(next.hp, next.maxHp);
  assert.ok(next.hp > coop.maxHp && next.heal > coop.heal && next.time < coop.time);
});

for (const [words, min, max] of [["mean", 8, 60], ["cruel", 5, 40]]) test(`보스의 ${words} 단어는 이을 단어가 있지만 적다`, () => {
  const settings = normalizeSettings({ wordLength: 3 });
  for (let index = 0; index < 5; index += 1) {
    const word = pickBotWord({ room: { lastWord: "바나나" }, settings, dictionary, words, random: () => index / 15 });
    const count = dictionary.countWordsStartingWith(getAllowedStarts(word.at(-1)), 3);
    assert.ok(count >= min && count <= max, `${word} ${count}`);
  }
});

test("틀릴 때마다 20점씩 깎고 0점 아래로는 내려가지 않는다", () => {
  assert.deepEqual([500, 20, 7, 0, undefined].map(getWrongPenalty), [20, 20, 7, 0, 0]);
});
