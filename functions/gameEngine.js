"use strict";

const DEFAULT_SETTINGS = Object.freeze({
  wordLength: 3,
  allowProperNouns: true,
  allowMixed: true,
  allowRetry: true,
  gameType: "versus",
  bossLevel: "normal",
  botLevel: "hard",
  baseTurnSeconds: 12,
  speedUpEnabled: true,
  speedUpEvery: 4,
  speedUpSeconds: 1,
  minTurnSeconds: 5,
});

// 첫 턴에는 이어갈 단어가 이보다 적은 단어(한방단어)를 낼 수 없다.
const MIN_FIRST_TURN_CONTINUATIONS = 5;

// 재입력을 켰을 때 틀릴 때마다 깎는 점수
const WRONG_WORD_PENALTY = 20;

const FAILURE_MESSAGES = Object.freeze({
  empty: "단어를 입력하지 않았어요.",
  invalid_chars: "첫 글자와 마지막 글자는 한글이어야 해요. 영어와 숫자는 중간에만 쓸 수 있어요.",
  mixed_off: "영어와 숫자는 쓸 수 없는 설정이에요.",
  wrong_length: "설정한 글자 수와 맞지 않아요.",
  wrong_start: "이어지지 않아요.",
  already_used: "이미 나온 단어예요.",
  not_in_dictionary: "사전에 없는 단어예요.",
  one_shot: "이을 단어가 거의 없는 한방단어예요. 첫 턴에는 낼 수 없어요.",
  timeout: "제한 시간 안에 단어를 내지 못했어요.",
});

function clampInteger(value, min, max, fallback) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function normalizeSettings(input = {}) {
  const rawLength = Number(input.wordLength);
  const wordLength = rawLength === 0 ? 0 : clampInteger(rawLength, 2, 4, DEFAULT_SETTINGS.wordLength);
  const baseTurnSeconds = clampInteger(input.baseTurnSeconds, 7, 30, DEFAULT_SETTINGS.baseTurnSeconds);
  const minTurnSeconds = Math.min(
    baseTurnSeconds,
    clampInteger(input.minTurnSeconds, 3, 15, DEFAULT_SETTINGS.minTurnSeconds),
  );

  return {
    wordLength,
    allowProperNouns: input.allowProperNouns !== false,
    allowMixed: input.allowMixed !== false,
    allowRetry: input.allowRetry !== false,
    gameType: input.gameType === "coop" ? "coop" : "versus",
    bossLevel: ["easy", "normal", "hard", "endless"].includes(input.bossLevel) ? input.bossLevel : "normal",
    botLevel: input.botLevel === "easy" ? "easy" : "hard",
    baseTurnSeconds,
    speedUpEnabled: input.speedUpEnabled !== false,
    speedUpEvery: clampInteger(input.speedUpEvery, 2, 10, DEFAULT_SETTINGS.speedUpEvery),
    speedUpSeconds: clampInteger(input.speedUpSeconds, 1, 5, DEFAULT_SETTINGS.speedUpSeconds),
    minTurnSeconds,
  };
}

function normalizeWord(value) {
  return String(value ?? "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, "")
    .toUpperCase();
}

function hasMixed(word) {
  return /[A-Z0-9]/.test(word);
}

function getLastSyllable(word) {
  const chars = Array.from(normalizeWord(word));
  return chars.at(-1) || "";
}

const HANGUL_BASE = 0xac00;
const HANGUL_LAST = 0xd7a3;
const INITIAL_BLOCK = 588;
const INITIAL_NIEUN = 2;
const INITIAL_RIEUL = 5;
const INITIAL_IEUNG = 11;
const Y_VOWELS = new Set([2, 6, 7, 12, 17, 20]); // ㅑ ㅕ ㅖ ㅛ ㅠ ㅣ
const PLAIN_VOWELS = new Set([0, 1, 8, 11, 13, 18]); // ㅏ ㅐ ㅗ ㅚ ㅜ ㅡ

// 두음법칙을 적용해 다음 단어가 시작할 수 있는 글자를 모두 돌려준다. 예: 력 → 력, 역
function getAllowedStarts(syllable) {
  if (!syllable) return [];
  const code = syllable.charCodeAt(0);
  if (code < HANGUL_BASE || code > HANGUL_LAST) return [syllable];
  const offset = code - HANGUL_BASE;
  const initial = Math.floor(offset / INITIAL_BLOCK);
  const vowel = Math.floor((offset % INITIAL_BLOCK) / 28);
  let replacement = null;
  if ((initial === INITIAL_RIEUL || initial === INITIAL_NIEUN) && Y_VOWELS.has(vowel)) replacement = INITIAL_IEUNG;
  else if (initial === INITIAL_RIEUL && PLAIN_VOWELS.has(vowel)) replacement = INITIAL_NIEUN;
  if (replacement === null) return [syllable];
  return [syllable, String.fromCharCode(HANGUL_BASE + replacement * INITIAL_BLOCK + (offset % INITIAL_BLOCK))];
}

function validateWordShape({ word, previousWord = "", usedWords = [], wordLength = 3, allowMixed = true }) {
  const normalized = normalizeWord(word);
  if (!normalized) return failure("empty", normalized);
  if (!/^[가-힣]([가-힣A-Z0-9]*[가-힣])?$/u.test(normalized)) return failure("invalid_chars", normalized);
  if (!allowMixed && hasMixed(normalized)) return failure("mixed_off", normalized);

  const length = Array.from(normalized).length;
  if (wordLength !== 0 && length !== wordLength) return failure("wrong_length", normalized);

  const required = getLastSyllable(previousWord);
  if (required && !getAllowedStarts(required).includes(Array.from(normalized)[0])) return failure("wrong_start", normalized);

  const normalizedUsedWords = new Set(usedWords.map(normalizeWord));
  if (normalizedUsedWords.has(normalized)) return failure("already_used", normalized);

  return { valid: true, word: normalized, requiredSyllable: required };
}

// 모양 검사에 더해 사전 등재 여부와 첫 턴 한방단어까지 판정한다.
function judgeWord({ dictionary, turnNumber, allowProperNouns = false, ...input }) {
  const shape = validateWordShape(input);
  if (!shape.valid) return shape;
  if (!dictionary.hasWord(shape.word, allowProperNouns)) return failure("not_in_dictionary", shape.word);
  if (turnNumber === 1) {
    const starts = getAllowedStarts(getLastSyllable(shape.word));
    if (dictionary.countWordsStartingWith(starts, input.wordLength, allowProperNouns) < MIN_FIRST_TURN_CONTINUATIONS) {
      return failure("one_shot", shape.word);
    }
  }
  return shape;
}

function failure(code, word) {
  return { valid: false, code, word, message: FAILURE_MESSAGES[code] || "사용할 수 없는 단어예요." };
}

function getTurnDurationMs(settingsInput, turnNumber) {
  const settings = normalizeSettings(settingsInput);
  const safeTurnNumber = Math.max(1, Number(turnNumber) || 1);
  const completedGroups = settings.speedUpEnabled
    ? Math.floor((safeTurnNumber - 1) / settings.speedUpEvery)
    : 0;
  const seconds = Math.max(
    settings.minTurnSeconds,
    settings.baseTurnSeconds - completedGroups * settings.speedUpSeconds,
  );
  return seconds * 1000;
}

// 글자 수의 제곱에 비례하고, 빨리 낼수록 최대 두 배까지 오른다.
function getWordScore({ word, remainingMs, durationMs }) {
  const length = Array.from(normalizeWord(word)).length;
  const speed = Math.min(1, Math.max(0, remainingMs / Math.max(1, durationMs)));
  return Math.round(length * length * 10 * (1 + speed));
}

// 틀린 단어로 깎을 점수. 점수는 0 아래로 내려가지 않는다.
function getWrongPenalty(score) {
  return Math.min(WRONG_WORD_PENALTY, Math.max(0, Number(score) || 0));
}

function nextPlayerUid(players, currentUid) {
  if (!Array.isArray(players) || players.length !== 2) return null;
  return players.find((player) => player.uid !== currentUid)?.uid || null;
}

module.exports = {
  DEFAULT_SETTINGS,
  FAILURE_MESSAGES,
  getAllowedStarts,
  getLastSyllable,
  getTurnDurationMs,
  getWordScore,
  getWrongPenalty,
  hasMixed,
  judgeWord,
  nextPlayerUid,
  normalizeSettings,
  normalizeWord,
  validateWordShape,
};
