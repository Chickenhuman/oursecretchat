"use strict";

const { getAllowedStarts, getLastSyllable, hasMixed } = require("./gameEngine");

const SHOWN = 6;
// 흔한 단어 중 이만큼에서 무작위로 골라, 같은 글자로 져도 매번 다른 단어를 보여준다.
const COMMON_POOL = 18;

function shuffle(items, random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

// 판이 끝났을 때 마지막 단어에 이을 수 있었던 단어. 아는 단어가 먼저 보이도록 흔한 단어부터 채운다.
function findMissedWords({ room, settings, dictionary, random = Math.random }) {
  const { wordLength, allowProperNouns, allowMixed } = settings;
  const starts = getAllowedStarts(getLastSyllable(room.lastWord));
  const used = new Set(room.usedWords || []);
  const playable = (word) => (
    starts.includes(word[0])
    && (!wordLength || word.length === wordLength)
    && !used.has(word)
    && (allowMixed || !hasMixed(word))
  );
  const findIn = (name) => [...dictionary.load(name).words].filter(playable);

  const words = findIn("words");
  const titles = allowProperNouns ? findIn("titles") : [];
  const isVerb = (word) => word.endsWith("다");
  const picked = new Set();
  const fill = (candidates) => {
    for (const word of candidates) {
      if (picked.size >= SHOWN) return;
      picked.add(word);
    }
  };
  fill(shuffle(findIn("common").filter((word) => !isVerb(word)).slice(0, COMMON_POOL), random));
  fill(shuffle(words.filter((word) => !isVerb(word)), random));
  fill(shuffle(words, random));
  fill(shuffle(titles, random));
  return { starts, count: words.length + titles.length, words: [...picked] };
}

module.exports = { findMissedWords };
