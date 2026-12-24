"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const dictionary = require("../dictionary");
const { normalizeSettings } = require("../gameEngine");
const { findMissedWords } = require("../missed");

const find = (lastWord, settings = {}, usedWords = [lastWord]) => findMissedWords({
  room: { lastWord, usedWords }, settings: normalizeSettings({ wordLength: 3, ...settings }), dictionary,
});

test("놓친 단어는 이을 수 있고 아직 안 나온 흔한 단어다", () => {
  const common = dictionary.load("common").words;
  const { starts, count, words } = find("표현력");
  assert.deepEqual(starts, ["력", "역"]);
  assert.equal(count, dictionary.countWordsStartingWith(starts, 3, true));
  assert.equal(new Set(words).size, 6);
  assert.ok(words.every((word) => word.length === 3 && starts.includes(word[0]) && common.has(word)));
  assert.equal(find("표현력", {}, ["표현력", "역사책"]).count, count - 1);
});

test("이을 단어가 적으면 모두, 없으면 빈 목록을 준다", () => {
  const few = find("한여름", { allowProperNouns: false });
  assert.ok(few.count > 0 && few.count < 10);
  assert.equal(few.words.length, Math.min(6, few.count));
  assert.deepEqual(find("배고픔"), { starts: ["픔"], count: 0, words: [] });
});

test("영어·숫자를 막으면 놓친 단어에서도 뺀다", () => {
  assert.ok(find("바나나", { wordLength: 0, allowMixed: false }).count < find("바나나", { wordLength: 0 }).count);
});
