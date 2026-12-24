"use strict";

const { getAllowedStarts, getLastSyllable, hasMixed } = require("./gameEngine");

const BOT_UID = "bot";
const BOT_NAMES = { easy: "초보봇", hard: "초인공지능" };
const MISTAKE_AFTER_TURN = 6;
const MISTAKE_CHANCE = 0.12;
// 이어갈 단어가 이만큼은 있는 단어를 먼저 고른다. 봇이나 제시어 때문에 한방으로 끝나지 않게 한다.
const FRIENDLY_CONTINUATIONS = { easy: 30, hard: 5 };
// 보스전의 난이도별 단어. mean과 cruel은 국어사전에 이어갈 단어가 있긴 하지만 몇 개 안 되는 단어를 chance의 확률로 낸다.
const KIND_CONTINUATIONS = 100;
const TRAPS = {
  mean: { range: [8, 60], chance: 0.5 },
  cruel: { range: [5, 40], chance: 0.6 },
};
const PROMPT_CONTINUATIONS = 100;
const FREE_LENGTH_LIMIT = 4;

function continuations(word, wordLength, dictionary, allowProperNouns) {
  return dictionary.countWordsStartingWith(getAllowedStarts(getLastSyllable(word)), wordLength, allowProperNouns);
}

function pickRandom(items, random) {
  return items[Math.floor(random() * items.length)] || "";
}

// 봇이 낼 단어를 고른다. 이을 단어가 없으면 빈 문자열을 돌려준다.
function pickBotWord({ room, settings, dictionary, random = Math.random, words = "normal" }) {
  const { wordLength, allowProperNouns, allowMixed, botLevel } = settings;
  const used = new Set(room.usedWords || []);
  const starts = getAllowedStarts(getLastSyllable(room.lastWord));
  const maxLength = botLevel === "hard" ? Infinity : FREE_LENGTH_LIMIT;
  const findIn = (name) => [...dictionary.load(name).words].filter((word) => (
    (wordLength ? word.length === wordLength : word.length <= maxLength)
    && (!starts.length || starts.includes(word[0]))
    && !used.has(word)
    && (allowMixed !== false || !hasMixed(word))
  ));

  let candidates = findIn("words");
  // 사전의 동사와 형용사는 모두 "~다"로 끝나 문장처럼 보이므로, 다른 단어가 없을 때만 낸다.
  const withoutVerbs = candidates.filter((word) => !word.endsWith("다"));
  if (withoutVerbs.length) candidates = withoutVerbs;
  // 초인공지능은 국어사전에 이을 단어가 없으면 고유명사까지 뒤진다.
  if (!candidates.length && botLevel === "hard" && allowProperNouns) candidates = findIn("titles");
  if (!candidates.length) return "";

  const trap = TRAPS[words];
  if (trap && random() < trap.chance) {
    const mean = candidates.filter((word) => {
      const count = continuations(word, wordLength, dictionary, false);
      return count >= trap.range[0] && count <= trap.range[1];
    });
    if (mean.length) return pickRandom(mean, random);
  }
  const enough = words === "kind" ? KIND_CONTINUATIONS : FRIENDLY_CONTINUATIONS[botLevel];
  const friendly = candidates.filter((word) => (
    continuations(word, wordLength, dictionary, allowProperNouns) >= enough
  ));
  const word = pickRandom(friendly.length ? friendly : candidates, random);

  // 초보봇은 가끔 그럴듯하지만 없는 단어를 낸다.
  if (botLevel === "easy" && Number(room.turnNumber) > MISTAKE_AFTER_TURN && random() < MISTAKE_CHANCE) {
    for (const last of "뽁쿵룽깡뿅") {
      const wrong = word.slice(0, -1) + last;
      if (!dictionary.hasWord(wrong, true)) return wrong;
    }
  }
  return word;
}

// 판을 여는 제시어. 국어사전 단어 중 이어가기 쉬운 것만 고른다.
function pickPromptWord({ settings, dictionary, usedWords = [], random = Math.random }) {
  const { wordLength } = settings;
  const candidates = [...dictionary.load("words").words].filter((word) => (
    (wordLength ? word.length === wordLength : word.length <= FREE_LENGTH_LIMIT)
    && !word.endsWith("다")
    && !usedWords.includes(word)
    && continuations(word, wordLength, dictionary, false) >= PROMPT_CONTINUATIONS
  ));
  return pickRandom(candidates, random);
}

module.exports = { BOT_NAMES, BOT_UID, pickBotWord, pickPromptWord };
