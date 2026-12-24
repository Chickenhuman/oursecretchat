"use strict";

const { getAllowedStarts, getLastSyllable } = require("./gameEngine");

const BOT_UID = "bot";
const BOT_NAME = "연습봇";
// 상대가 이어갈 단어가 이보다 많은 단어를 골라 한방으로 끝나지 않게 한다.
const FRIENDLY_CONTINUATIONS = 30;
const MISTAKE_AFTER_TURN = 6;
const MISTAKE_CHANCE = 0.12;

// 봇이 낼 단어를 고른다. 이을 단어가 없으면 빈 문자열을 돌려준다.
function pickBotWord({ room, settings, dictionary, random = Math.random }) {
  const { wordLength, allowProperNouns } = settings;
  const used = new Set(room.usedWords || []);
  const starts = getAllowedStarts(getLastSyllable(room.lastWord));
  const candidates = [...dictionary.load("words").words].filter((word) => (
    (wordLength ? word.length === wordLength : word.length <= 4)
    && (!starts.length || starts.includes(word[0]))
    && !used.has(word)
  ));
  if (!candidates.length) return "";

  const friendly = candidates.filter((word) => (
    dictionary.countWordsStartingWith(getAllowedStarts(getLastSyllable(word)), wordLength, allowProperNouns)
      >= FRIENDLY_CONTINUATIONS
  ));
  const pool = friendly.length ? friendly : candidates;
  const word = pool[Math.floor(random() * pool.length)];

  // 사람도 이길 수 있도록 가끔 그럴듯하지만 없는 단어를 낸다.
  if (Number(room.turnNumber) > MISTAKE_AFTER_TURN && random() < MISTAKE_CHANCE) {
    for (const last of "뽁쿵룽깡뿅") {
      const wrong = word.slice(0, -1) + last;
      if (!dictionary.hasWord(wrong, true)) return wrong;
    }
  }
  return word;
}

module.exports = { BOT_NAME, BOT_UID, pickBotWord };
