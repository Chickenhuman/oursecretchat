"use strict";

const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { gunzipSync } = require("node:zlib");

// 단어 목록은 외부 API를 거치지 않고 메모리에서 바로 판정한다.
// words: 표준국어대사전, 우리말샘, 위키낱말사전 표제어, titles: 위키 문서 제목(고유명사 허용일 때만 사용, words와 겹치지 않음)
// common: words 중 자막에 자주 나온 단어, 많이 쓰인 순(놓친 단어를 보여줄 때만 사용)
const lists = {};

function load(name) {
  if (lists[name]) return lists[name];
  const text = gunzipSync(readFileSync(join(__dirname, "data", `${name}.txt.gz`))).toString("utf8");
  const words = new Set(text.split("\n"));
  const startCounts = new Map();
  for (const word of words) {
    const any = `0${word[0]}`;
    const exact = `${word.length}${word[0]}`;
    startCounts.set(any, (startCounts.get(any) || 0) + 1);
    startCounts.set(exact, (startCounts.get(exact) || 0) + 1);
  }
  lists[name] = { words, startCounts };
  return lists[name];
}

function sources(allowProperNouns) {
  return allowProperNouns ? [load("words"), load("titles")] : [load("words")];
}

function hasWord(word, allowProperNouns = false) {
  return sources(allowProperNouns).some(({ words }) => words.has(word));
}

// 주어진 글자들 중 하나로 시작하는 단어 수. wordLength가 0이면 글자 수를 가리지 않는다.
function countWordsStartingWith(syllables, wordLength, allowProperNouns = false) {
  return sources(allowProperNouns).reduce(
    (total, { startCounts }) => total
      + syllables.reduce((sum, syllable) => sum + (startCounts.get(`${wordLength}${syllable}`) || 0), 0),
    0,
  );
}

function warmUp() {
  sources(true);
}

module.exports = { countWordsStartingWith, hasWord, load, warmUp };
