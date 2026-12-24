"use strict";

const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const {
  FAILURE_MESSAGES,
  getAllowedStarts,
  getLastSyllable,
  getTurnDurationMs,
  getWordScore,
  getWrongPenalty,
  judgeWord,
  nextPlayerUid,
  normalizeSettings,
} = require("./gameEngine");
const dictionary = require("./dictionary");
const { BOT_NAMES, BOT_UID, pickBotWord, pickPromptWord } = require("./bot");
const { findMissedWords } = require("./missed");
const { addScore } = require("./ranking");
const { STUCK_EXTRA, changeHp, coopTurnMs, hpChange, humansOf, isWiped, loseLife, newCoop, nextStage, turnAfter } = require("./coop");

initializeApp();

const db = getFirestore();
const REGION = "asia-northeast3";
const ROOM_COLLECTION = "kungkungtta_rooms";
const ROOM_ID = "couple";
// 혼자하기 기록은 방 컬렉션의 문서 하나에 모아, 기존 읽기 규칙을 그대로 쓴다.
const RANKING_ID = "ranking";
const MAX_WORDS_PER_ROUND = 1000;
// 첫 턴 전 3-2-1 카운트다운과, 이후 턴에서 상대 화면에 단어가 도착할 때까지의 여유 시간.
const COUNTDOWN_MS = 3_500;
const HANDOFF_MS = 700;
// 카운트다운 뒤 제시어가 다 써질 때까지의 시간. 제한 시간에는 들어가지 않는다.
const PROMPT_REVEAL_MS = 900;
// 협동전에서 목숨을 잃거나 초인공지능이 막힌 장면을 보여준 뒤 새 제시어로 넘어간다.
const COOP_PAUSE_MS = 1_800;
// 무한 모드에서 쓰러졌다가 다음 단계로 되살아나는 장면
const STAGE_PAUSE_MS = 3_200;
const CHARACTERS = new Set(["cat", "dog", "rabbit", "bear", "chick", "dino"]);
// 마감 직전에 보낸 단어가 네트워크 지연으로 늦게 도착해도 받아주는 시간.
const LATE_SUBMIT_GRACE_MS = 1_000;
// 시간 초과 확정은 늦게 도착할 수 있는 단어보다 더 기다린다.
const TIMEOUT_CLAIM_GRACE_MS = 1_500;
// 준비 버튼을 누른 화면은 주기적으로 신호를 보낸다. 신호가 끊긴 준비는 무효다.
const READY_FRESH_MS = 45_000;
// 이 시간 안에 게임방 신호가 있었던 사람은 방에 있는 것으로 본다. 상대를 부르러 잠깐 나갔다 와도 방이 유지된다.
const ROOM_ALIVE_MS = 10 * 60 * 1000;
const RETRYABLE_CODES = new Set(["empty", "one_shot"]);
const callableOptions = {
  region: REGION,
  // 브라우저의 preflight 요청은 인증 토큰 없이 도착하므로 HTTP 진입점은 공개한다.
  // 실제 게임 요청은 각 함수 안에서 Firebase Auth와 승인 이메일을 검사한다.
  invoker: "public",
  // GitHub Pages의 게임 화면과 로컬 개발 환경에서만 Callable API를 호출할 수 있게 한다.
  cors: [
    "https://chickenhuman.github.io",
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
  ],
  maxInstances: 5,
  timeoutSeconds: 15,
};

function gameError(code, message) {
  return new HttpsError(code, message, { userMessage: message });
}

function nowFields(now = Date.now()) {
  return { serverNowMs: now, updatedAt: FieldValue.serverTimestamp() };
}

function sanitizeName(value) {
  const name = String(value || "플레이어").trim().replace(/\s+/g, " ").slice(0, 24);
  return name || "플레이어";
}

function requireVerifiedEmail(request) {
  if (!request.auth?.uid) {
    throw gameError("unauthenticated", "채팅방에서 Google 로그인을 먼저 해주세요.");
  }

  const email = String(request.auth.token?.email || "").trim().toLowerCase();
  if (!email || request.auth.token?.email_verified !== true) {
    throw gameError("permission-denied", "이메일 인증이 완료된 계정만 참여할 수 있어요.");
  }
  return email;
}

function isSolo(request) {
  return request.data?.mode === "solo";
}

function roomRefFor(request) {
  const roomId = isSolo(request) ? `solo_${request.auth.uid}` : ROOM_ID;
  return db.collection(ROOM_COLLECTION).doc(roomId);
}

// 승인 여부와 방 상태를 한 번의 왕복으로 읽고, 참가자 본인의 요청만 처리한다.
async function withRoom(request, handler) {
  const email = requireVerifiedEmail(request);
  const uid = request.auth.uid;
  const roomRef = roomRefFor(request);
  const approvedRef = db.collection("approved_emails").doc(email);

  return db.runTransaction(async (transaction) => {
    const rankingRef = db.collection(ROOM_COLLECTION).doc(RANKING_ID);
    const [approved, snapshot, ranking] = await transaction.getAll(
      approvedRef,
      roomRef,
      ...(isSolo(request) ? [rankingRef] : []),
    );
    if (!approved.exists) {
      throw gameError("permission-denied", "이 채팅방에 승인된 계정만 참여할 수 있어요.");
    }
    if (!snapshot.exists) throw gameError("not-found", "게임방이 아직 없어요. 먼저 참가해주세요.");
    const room = snapshot.data();
    assertParticipant(room, uid);

    // 혼자하기 판이 끝나면 어떤 이유로 끝났든 점수를 랭킹에 남긴다.
    const recordSolo = (scores) => {
      const score = Number(scores?.[uid]) || 0;
      // 보스전의 점수는 준 피해라서 대결 랭킹과 섞지 않는다. 끝이 있는 난이도는 순위를 매기지 않는다.
      const endless = room.coop?.level === "endless";
      if (!isSolo(request) || (room.coop && !endless) || score <= 0) return null;
      const settings = normalizeSettings(room.settings);
      const entry = { uid, name: playerName(room, uid), score, settings, atMs: Date.now() };
      const { boards, rank } = addScore(ranking.data()?.boards, endless ? "endless" : settings.botLevel,
        endless ? { ...entry, stage: room.coop.stage } : entry);
      transaction.set(rankingRef, { boards, ...nowFields() });
      return rank;
    };

    return handler({
      room,
      uid,
      update: (fields) => {
        const ended = room.status === "playing" && fields.status === "ended";
        transaction.update(roomRef, ended ? { ...fields, soloRank: recordSolo(fields.scores || room.scores) } : fields);
      },
      remove: () => {
        if (room.status === "playing") recordSolo(room.scores);
        transaction.delete(roomRef);
      },
    });
  });
}

async function requireApprovedUser(request) {
  const email = requireVerifiedEmail(request);
  const [approved, profile] = await db.getAll(
    db.collection("approved_emails").doc(email),
    db.collection("profiles").doc(request.auth.uid),
  );
  if (!approved.exists) {
    throw gameError("permission-denied", "이 채팅방에 승인된 계정만 참여할 수 있어요.");
  }
  return {
    uid: request.auth.uid,
    character: CHARACTERS.has(request.data?.character) ? request.data.character : "cat",
    name: sanitizeName(profile.data()?.chatAlias || request.data?.displayName || request.auth.token?.name),
  };
}

function newRoom({ hostUid, players, settings, now }) {
  return {
    version: 1,
    status: "waiting",
    hostUid,
    players,
    settings: normalizeSettings(settings || {}),
    usedWords: [],
    wordPoints: [],
    scores: {},
    soloRank: null,
    coop: null,
    lastWord: "",
    requiredSyllable: "",
    turnUid: null,
    turnNumber: 0,
    turnSequence: 0,
    turnDurationMs: 0,
    turnStartsAtMs: null,
    turnDeadlineMs: null,
    readyAtMs: {},
    starterIndex: 0,
    roundNumber: 0,
    winnerUid: null,
    loserUid: null,
    endReason: null,
    failureWord: "",
    missed: null,
    lastResult: null,
    slip: null,
    createdAt: FieldValue.serverTimestamp(),
    ...nowFields(now),
  };
}

function assertParticipant(room, uid) {
  if (!Array.isArray(room.players) || !room.players.some((player) => player.uid === uid && !player.left)) {
    throw gameError("permission-denied", "이 게임방의 참가자가 아니에요.");
  }
}

function playerName(room, uid) {
  return room.players?.find((player) => player.uid === uid)?.name || "플레이어";
}

function toMillis(value) {
  return typeof value?.toMillis === "function" ? value.toMillis() : Number(value) || 0;
}

// 상대가 열어둔 방이 있으면 들어가고, 없으면 보낸 설정으로 새 방을 만든다. 혼자하기는 늘 새 방이다.
exports.joinKungKungTta = onCall(callableOptions, async (request) => {
  const player = await requireApprovedUser(request);
  const roomRef = roomRefFor(request);
  const now = Date.now();
  const me = { ...player, joinedAtMs: now };
  const settings = request.data?.settings;

  if (isSolo(request)) {
    const players = [me, { uid: BOT_UID, name: BOT_NAMES[normalizeSettings(settings || {}).botLevel], joinedAtMs: now }];
    await roomRef.set(newRoom({ hostUid: player.uid, players, settings, now }));
    return { ok: true, created: true, serverNowMs: now };
  }

  const created = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(roomRef);
    const room = snapshot.exists ? snapshot.data() : null;
    const candidates = (room?.players || []).filter((item) => item.uid !== player.uid && !item.left);
    const presences = candidates.length
      ? await transaction.getAll(...candidates.map((item) => db.collection("presence").doc(item.uid)))
      : [];
    const others = candidates.filter((item, index) => {
      const seenAt = Math.max(
        Number(item.joinedAtMs) || 0,
        toMillis(presences[index].data()?.gameSeen),
      );
      return now - seenAt < ROOM_ALIVE_MS;
    });
    if (others.length >= 2) throw gameError("resource-exhausted", "두 명이 모두 입장한 게임방이에요.");

    if (!others.length) {
      transaction.set(roomRef, newRoom({ hostUid: player.uid, players: [me], settings, now }));
      return true;
    }

    const wasInside = room.players.some((item) => item.uid === player.uid && !item.left);
    if (wasInside) {
      transaction.update(roomRef, {
        players: room.players.map((item) => (item.uid === player.uid ? me : item)),
        ...nowFields(now),
      });
      return false;
    }

    // 새로 들어온 사람이 있으면 지난 판의 결과는 치우고 대기 화면부터 시작한다.
    transaction.set(roomRef, {
      ...newRoom({ hostUid: others[0].uid, players: [others[0], me], settings: room.settings, now }),
      turnSequence: (Number(room.turnSequence) || 0) + 1,
    });
    return false;
  });

  return { ok: true, created, serverNowMs: now };
});

exports.leaveKungKungTta = onCall(callableOptions, (request) => withRoom(request, ({ room, uid, update, remove }) => {
  const now = Date.now();
  const remaining = room.players.filter((player) => player.uid !== uid && player.uid !== BOT_UID && !player.left);
  if (!remaining.length) {
    remove();
    return { ok: true, serverNowMs: now };
  }

  const readyAtMs = { ...(room.readyAtMs || {}) };
  delete readyAtMs[uid];
  const endFields = room.status === "playing"
    ? endRoundFields({ room, loserUid: uid, code: "forfeit", message: "게임을 포기했어요.", now })
    : {};
  update({
    readyAtMs,
    ...endFields,
    hostUid: remaining[0].uid,
    players: room.players.map((player) => (player.uid === uid ? { ...player, left: true } : player)),
    ...nowFields(now),
  });
  return { ok: true, serverNowMs: now };
}));

exports.updateKungKungTtaSettings = onCall(callableOptions, (request) => withRoom(request, ({ room, uid, update }) => {
  const now = Date.now();
  if (room.hostUid !== uid) throw gameError("permission-denied", "방장만 설정을 바꿀 수 있어요.");
  if (room.status === "playing") throw gameError("failed-precondition", "게임 중에는 설정을 바꿀 수 없어요.");
  const settings = normalizeSettings(request.data?.settings || {});
  const players = room.players.map((player) => (
    player.uid === BOT_UID ? { ...player, name: BOT_NAMES[settings.botLevel] } : player
  ));
  update({ settings, players, ...nowFields(now) });
  return { ok: true, serverNowMs: now };
}));

function endRoundFields({ room, loserUid, code, message, now, word = "" }) {
  return {
    status: "ended",
    winnerUid: room.coop ? BOT_UID : nextPlayerUid(room.players, loserUid),
    loserUid,
    endReason: code,
    failureWord: word,
    // 스스로 포기한 판에는 놓친 단어를 보여주지 않는다.
    missed: code === "forfeit" ? null : findMissedWords({ room, settings: normalizeSettings(room.settings), dictionary }),
    turnUid: null,
    turnStartsAtMs: null,
    turnDeadlineMs: null,
    turnSequence: (Number(room.turnSequence) || 0) + 1,
    readyAtMs: {},
    pendingSubmission: FieldValue.delete(),
    lastResult: { kind: "failure", code, message, uid: loserUid, word, atMs: now },
    ...nowFields(now),
  };
}

// 새 제시어를 던지고 다음 사람에게 차례를 넘긴다. 협동전에서 단어가 끊겼을 때 쓴다.
function newPromptFields({ room, coop, afterUid, now, pauseMs = COOP_PAUSE_MS }) {
  const settings = normalizeSettings(room.settings);
  const promptWord = pickPromptWord({ settings, dictionary, usedWords: room.usedWords });
  const promptLast = getLastSyllable(promptWord);
  const turnNumber = (Number(room.turnNumber) || 1) + 1;
  const turnDurationMs = coopTurnMs(getTurnDurationMs(settings, turnNumber), coop);
  const turnStartsAtMs = now + pauseMs;
  return {
    coop,
    usedWords: [...room.usedWords, promptWord],
    wordPoints: [...room.wordPoints, 0],
    lastWord: promptWord,
    requiredSyllable: promptLast,
    allowedStarts: getAllowedStarts(promptLast),
    turnUid: turnAfter(room.players, coop, afterUid),
    turnNumber,
    turnSequence: (Number(room.turnSequence) || 0) + 1,
    turnDurationMs,
    turnStartsAtMs,
    turnDeadlineMs: turnStartsAtMs + PROMPT_REVEAL_MS + turnDurationMs,
    ...nowFields(now),
  };
}

// 틀리거나 시간이 지났을 때의 변화. 대결은 바로 끝나고, 협동전은 목숨을 하나 잃는다.
function missFields({ room, uid, code, message, now, word = "" }) {
  if (!room.coop) return endRoundFields({ room, loserUid: uid, code, message, now, word });
  const coop = loseLife(room.coop, uid);
  if (isWiped(coop)) return { ...endRoundFields({ room, loserUid: uid, code, message, now, word }), coop };
  return {
    ...newPromptFields({ room, coop, afterUid: uid, now }),
    lastResult: { kind: "miss", code, message, uid, word, atMs: now },
  };
}

// 틀렸지만 다시 낼 수 있을 때. 차례와 남은 시간은 그대로 두고, 틀린 단어를 모든 화면에 보여준다.
function slipFields({ room, uid, code, word, now }) {
  const score = Number(room.scores?.[uid]) || 0;
  const points = RETRYABLE_CODES.has(code) ? 0 : getWrongPenalty(score);
  return {
    scores: { ...(room.scores || {}), [uid]: score - points },
    slip: { uid, code, word, points, turnSequence: Number(room.turnSequence) || 0, atMs: now },
    ...nowFields(now),
  };
}

// 체력이 0이 됐을 때. 무한 모드면 다음 단계로 넘어가고, 아니면 이긴다.
function coopWinFields({ room, coop, now, afterUid, lastResult }) {
  if (coop.level === "endless") {
    return {
      ...newPromptFields({ room, coop: nextStage(coop), afterUid, now, pauseMs: STAGE_PAUSE_MS }),
      lastResult: { ...lastResult, stuck: lastResult.kind === "stuck", kind: "stage" },
    };
  }
  return {
    coop,
    lastResult,
    status: "ended",
    winnerUid: null,
    loserUid: BOT_UID,
    endReason: "hp_zero",
    failureWord: "",
    turnUid: null,
    turnStartsAtMs: null,
    turnDeadlineMs: null,
    turnSequence: (Number(room.turnSequence) || 0) + 1,
    readyAtMs: {},
    ...nowFields(now),
  };
}

// 초인공지능이 단어를 잇지 못하면 막아버린 단어의 피해를 더 받는다.
function stuckFields({ room, now }) {
  const damage = Math.abs(Number(room.wordPoints.at(-1)) || 0) * STUCK_EXTRA;
  const coop = changeHp(room.coop, -damage);
  const lastResult = { kind: "stuck", uid: room.lastResult?.uid || null, word: room.lastWord, points: damage, atMs: now };
  if (coop.hp <= 0) return coopWinFields({ room, coop, now, afterUid: BOT_UID, lastResult });
  return { ...newPromptFields({ room, coop, afterUid: BOT_UID, now }), lastResult };
}

// 게임 시작을 누르거나 취소한다. 두 사람이 모두 누른 순간 3-2-1 카운트다운과 함께 판이 시작된다.
exports.startKungKungTta = onCall({ ...callableOptions, memory: "512MiB" }, (request) => withRoom(request, ({ room, uid, update }) => {
  const now = Date.now();
  // 준비 유지 신호가 판이 시작된 직후에 도착할 수 있으므로 오류로 보지 않는다.
  if (room.status === "playing") return { ok: true, started: true, serverNowMs: now };
  if (!Array.isArray(room.players) || room.players.filter((player) => !player.left).length !== 2) {
    throw gameError("failed-precondition", "두 명이 모두 입장해야 시작할 수 있어요.");
  }

  const settings = normalizeSettings(room.settings);
  const readyAtMs = { ...(room.readyAtMs || {}) };
  if (request.data?.ready === false) delete readyAtMs[uid];
  else readyAtMs[uid] = now;

  const everyoneReady = room.players.every((player) => player.uid === BOT_UID
    || now - Number(readyAtMs[player.uid] || 0) < READY_FRESH_MS);
  if (!everyoneReady) {
    update({ readyAtMs, ...nowFields(now) });
    return { ok: true, started: false, serverNowMs: now };
  }

  const previousStarter = Number(room.starterIndex) === 1 ? 1 : 0;
  const starterIndex = room.status === "ended" ? (previousStarter + 1) % 2 : previousStarter;
  const coop = settings.gameType === "coop" ? newCoop(room.players, settings.bossLevel) : null;
  const humans = humansOf(room.players);
  const turnUid = (coop ? humans[starterIndex % humans.length] : room.players[starterIndex]).uid;
  const turnDurationMs = coopTurnMs(getTurnDurationMs(settings, 1), coop);
  const turnStartsAtMs = now + COUNTDOWN_MS;
  const promptWord = pickPromptWord({ settings, dictionary });
  const promptLast = getLastSyllable(promptWord);

  update({
    status: "playing",
    settings,
    readyAtMs: {},
    usedWords: [promptWord],
    wordPoints: [0],
    scores: Object.fromEntries(room.players.map((player) => [player.uid, 0])),
    soloRank: null,
    coop,
    lastWord: promptWord,
    requiredSyllable: promptLast,
    allowedStarts: getAllowedStarts(promptLast),
    turnUid,
    turnNumber: 1,
    turnSequence: (Number(room.turnSequence) || 0) + 1,
    turnDurationMs,
    turnStartsAtMs,
    turnDeadlineMs: turnStartsAtMs + PROMPT_REVEAL_MS + turnDurationMs,
    starterIndex,
    roundNumber: (Number(room.roundNumber) || 0) + 1,
    winnerUid: null,
    loserUid: null,
    endReason: null,
    failureWord: "",
    missed: null,
    pendingSubmission: FieldValue.delete(),
    lastResult: { kind: "start", message: `${playerName(room, turnUid)}님부터 시작해요!`, atMs: now },
    ...nowFields(now),
  });
  return { ok: true, started: true, serverNowMs: now };
}));

// 단어 목록을 메모리에 올려두므로 이 함수만 메모리를 넉넉히 잡는다.
exports.submitKungKungTtaWord = onCall({ ...callableOptions, memory: "1GiB" }, async (request) => {
  // 도착 시각을 가장 먼저 기록해 서버 처리 시간이 플레이어의 제한 시간을 깎지 않게 한다.
  const receivedAtMs = Date.now();
  requireVerifiedEmail(request);

  // 입장할 때 서버를 미리 깨우고 시계를 맞추는 요청. 방 상태는 건드리지 않는다.
  if (request.data?.warmup === true) {
    dictionary.warmUp();
    return { ok: true, serverNowMs: Date.now() };
  }

  return withRoom(request, ({ room, uid: callerUid, update }) => {
    // 혼자하기와 협동전에서는 화면이 봇의 차례를 진행시키고, 단어는 서버가 고른다.
    const botTurn = (isSolo(request) || Boolean(room.coop)) && request.data?.bot === true;
    const uid = botTurn ? BOT_UID : callerUid;
    if (room.status !== "playing") throw gameError("failed-precondition", "진행 중인 게임이 아니에요.");
    if (room.turnUid !== uid) throw gameError("permission-denied", "지금은 상대방 차례예요.");

    const turnSequence = Number(room.turnSequence);
    const turnNumber = Number(room.turnNumber) || 1;
    // 이전 턴에 보낸 요청이 늦게 도착해 다음 내 차례에 처리되는 것을 막는다.
    if (request.data?.turnSequence !== undefined && Number(request.data.turnSequence) !== turnSequence) {
      throw gameError("aborted", "이미 다음 차례로 넘어갔어요.");
    }
    if (turnNumber === 1 && receivedAtMs < Number(room.turnStartsAtMs || 0) - 300) {
      throw gameError("failed-precondition", "아직 시작 전이에요.");
    }
    const settings = normalizeSettings(room.settings);
    const submitted = botTurn ? pickBotWord({
      room,
      settings: room.coop ? { ...settings, botLevel: "hard" } : settings,
      dictionary,
      words: room.coop?.words,
    }) : request.data?.word;
    const late = receivedAtMs > Number(room.turnDeadlineMs || 0) + LATE_SUBMIT_GRACE_MS;
    if (botTurn && !submitted && room.coop) {
      update(stuckFields({ room, now: receivedAtMs }));
      return { accepted: false, code: "stuck", serverNowMs: Date.now() };
    }
    if (botTurn ? !submitted : late) {
      const message = FAILURE_MESSAGES.timeout;
      update(missFields({ room, uid, code: "timeout", message, now: receivedAtMs }));
      return { accepted: false, ended: !room.coop, code: "timeout", message, serverNowMs: Date.now() };
    }

    const verdict = judgeWord({
      word: submitted,
      previousWord: room.lastWord,
      usedWords: room.usedWords,
      wordLength: settings.wordLength,
      allowProperNouns: settings.allowProperNouns,
      allowMixed: settings.allowMixed,
      turnNumber,
      dictionary,
    });
    if (!verdict.valid) {
      const { code, message, word } = verdict;
      const now = Date.now();
      // 빈 칸과 첫 턴 한방단어는 틀린 단어가 아니다. 재입력을 켜면 사람은 제한 시간 안에서 몇 번이든 다시 낼 수 있다.
      if (!botTurn && (settings.allowRetry || RETRYABLE_CODES.has(code))) {
        if (code !== "empty") update(slipFields({ room, uid, code, word, now }));
        return { accepted: false, retry: true, code, word, message, serverNowMs: now };
      }
      update(missFields({ room, uid, code, message, now, word }));
      return { accepted: false, ended: !room.coop, code, word, message, serverNowMs: now };
    }

    const { word } = verdict;
    const now = Date.now();
    const usedWords = [...(room.usedWords || []), word];
    const points = getWordScore({
      word,
      remainingMs: Number(room.turnDeadlineMs) - receivedAtMs,
      durationMs: Number(room.turnDurationMs),
    });
    // 협동전의 wordPoints에는 점수 대신 체력 변화(피해는 음수)를 적는다.
    const change = room.coop ? hpChange(room.coop, uid, points) : points;
    const coop = room.coop ? changeHp(room.coop, change) : null;
    const wordFields = {
      coop,
      usedWords,
      wordPoints: [...(room.wordPoints || []), change],
      scores: { ...(room.scores || {}), [uid]: (Number(room.scores?.[uid]) || 0) + Math.abs(change) },
      lastWord: word,
      requiredSyllable: getLastSyllable(word),
      allowedStarts: getAllowedStarts(getLastSyllable(word)),
      turnSequence: turnSequence + 1,
      pendingSubmission: FieldValue.delete(),
      ...nowFields(now),
    };

    const accepted = { kind: "accepted", uid, word, points: Math.abs(change), atMs: now };
    if (coop?.hp <= 0) {
      const killed = { ...room, usedWords: wordFields.usedWords, wordPoints: wordFields.wordPoints };
      update({ ...wordFields, ...coopWinFields({ room: killed, coop, now, afterUid: uid, lastResult: accepted }) });
      return { accepted: true, ended: coop.level !== "endless", points, serverNowMs: now };
    }

    if (usedWords.length >= MAX_WORDS_PER_ROUND) {
      update({
        ...wordFields,
        status: "ended",
        winnerUid: null,
        loserUid: null,
        endReason: "word_limit",
        turnUid: null,
        turnStartsAtMs: null,
        turnDeadlineMs: null,
        readyAtMs: {},
        lastResult: { kind: "draw", message: `${MAX_WORDS_PER_ROUND}개 단어를 이어 무승부로 끝났어요!`, word, uid, atMs: now },
      });
      return { accepted: true, ended: true, serverNowMs: now };
    }

    const nextTurnNumber = turnNumber + 1;
    const turnDurationMs = coopTurnMs(getTurnDurationMs(settings, nextTurnNumber), coop);
    const turnStartsAtMs = now + HANDOFF_MS;
    update({
      ...wordFields,
      turnUid: coop ? turnAfter(room.players, coop, uid) : nextPlayerUid(room.players, uid),
      turnNumber: nextTurnNumber,
      turnDurationMs,
      turnStartsAtMs,
      turnDeadlineMs: turnStartsAtMs + turnDurationMs,
      lastResult: accepted,
    });
    return { accepted: true, points, serverNowMs: now };
  });
});

// 놓친 단어를 찾느라 고유명사 목록까지 읽으므로 메모리를 넉넉히 잡는다.
exports.claimKungKungTtaTimeout = onCall({ ...callableOptions, memory: "1GiB" }, (request) => withRoom(request, ({ room, update }) => {
  const now = Date.now();
  if (room.status !== "playing") return { timedOut: false, serverNowMs: now };

  // 초인공지능의 차례는 제출 요청이 진행시킨다.
  if (room.coop && room.turnUid === BOT_UID) return { timedOut: false, serverNowMs: now };

  const claimableAtMs = Number(room.turnDeadlineMs || 0) + TIMEOUT_CLAIM_GRACE_MS;
  if (now < claimableAtMs) {
    return { timedOut: false, retryAfterMs: claimableAtMs - now, serverNowMs: now };
  }

  update(missFields({ room, uid: room.turnUid, code: "timeout", message: FAILURE_MESSAGES.timeout, now }));
  return { timedOut: true, serverNowMs: now };
}));

exports.forfeitKungKungTta = onCall(callableOptions, (request) => withRoom(request, ({ room, uid, update }) => {
  const now = Date.now();
  if (room.status !== "playing") throw gameError("failed-precondition", "진행 중인 게임이 아니에요.");
  update(endRoundFields({ room, loserUid: uid, code: "forfeit", message: "게임을 포기했어요.", now }));
  return { ok: true, serverNowMs: now };
}));
