"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getAllowedStarts,
  getLastSyllable,
  getTurnDurationMs,
  judgeWord,
  nextPlayerUid,
  normalizeSettings,
  normalizeWord,
  validateWordShape,
} = require("../gameEngine");
const dictionary = require("../dictionary");
const { pickBotWord } = require("../bot");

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
  for (const word of ["표고버", "가나다라", "", "개나리01"]) assert.equal(dictionary.hasWord(word), false, word);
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

test("봇은 규칙에 맞는 단어를 내고 가끔 틀린다", () => {
  for (const wordLength of [0, 2, 3, 4]) {
    const settings = normalizeSettings({ wordLength });
    const base = { dictionary, wordLength, allowProperNouns: true };
    const first = pickBotWord({ room: { turnNumber: 1 }, settings, dictionary });
    assert.equal(judgeWord({ ...base, word: first, turnNumber: 1 }).valid, true, first);
    const room = { turnNumber: 2, lastWord: "보온력", usedWords: ["역도산"] };
    const next = pickBotWord({ room, settings, dictionary });
    assert.equal(judgeWord({ ...base, word: next, previousWord: "보온력", usedWords: ["역도산"], turnNumber: 2 }).valid, true, next);
  }
  const settings = normalizeSettings({});
  const wrong = pickBotWord({ room: { turnNumber: 9, lastWord: "개나리" }, settings, dictionary, random: () => 0.01 });
  assert.equal(judgeWord({ dictionary, allowProperNouns: true, wordLength: 3, word: wrong, previousWord: "개나리", turnNumber: 9 }).code, "not_in_dictionary");
  assert.equal(pickBotWord({ room: { turnNumber: 3, lastWord: "새벽녘" }, settings, dictionary }), "");
});
