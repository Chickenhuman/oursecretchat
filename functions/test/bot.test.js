"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { pickBotWord } = require("../bot");
const { normalizeSettings } = require("../gameEngine");

function fakeDictionary(words) {
  return { load: () => ({ words: new Set(words) }), countWordsStartingWith: () => 100, hasWord: (word) => words.includes(word) };
}

test("봇은 다른 단어가 있으면 '~다'로 끝나는 단어를 내지 않는다", () => {
  for (const botLevel of ["easy", "hard"]) {
    const settings = normalizeSettings({ wordLength: 4, botLevel });
    const pick = (words) => pickBotWord({ room: { turnNumber: 2, lastWord: "사과" }, settings, dictionary: fakeDictionary(words), random: () => 0 });
    assert.equal(pick(["과감하다", "과격하다", "과일가게"]), "과일가게");
    assert.equal(pick(["과감하다"]), "과감하다", "남은 단어가 그것뿐이면 낸다");
  }
});
