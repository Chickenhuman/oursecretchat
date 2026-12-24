"use strict";

const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const {
  DEFAULT_SETTINGS,
  FAILURE_MESSAGES,
  getAllowedStarts,
  getLastSyllable,
  getTurnDurationMs,
  judgeWord,
  nextPlayerUid,
  normalizeSettings,
} = require("./gameEngine");
const dictionary = require("./dictionary");

initializeApp();

const db = getFirestore();
const REGION = "asia-northeast3";
const ROOM_COLLECTION = "kungkungtta_rooms";
const ROOM_ID = "couple";
const MAX_WORDS_PER_ROUND = 250;
// 첫 턴 전 3-2-1 카운트다운과, 이후 턴에서 상대 화면에 단어가 도착할 때까지의 여유 시간.
const COUNTDOWN_MS = 3_500;
const HANDOFF_MS = 700;
// 마감 직전에 보낸 단어가 네트워크 지연으로 늦게 도착해도 받아주는 시간.
const LATE_SUBMIT_GRACE_MS = 1_000;
// 시간 초과 확정은 늦게 도착할 수 있는 단어보다 더 기다린다.
const TIMEOUT_CLAIM_GRACE_MS = 1_500;
// 준비 버튼을 누른 화면은 주기적으로 신호를 보낸다. 신호가 끊긴 준비는 무효다.
const READY_FRESH_MS = 45_000;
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

// 승인 여부와 방 상태를 한 번의 왕복으로 읽고, 참가자 본인의 요청만 처리한다.
async function withRoom(request, handler) {
  const email = requireVerifiedEmail(request);
  const uid = request.auth.uid;
  const roomRef = db.collection(ROOM_COLLECTION).doc(ROOM_ID);
  const approvedRef = db.collection("approved_emails").doc(email);

  return db.runTransaction(async (transaction) => {
    const [approved, snapshot] = await transaction.getAll(approvedRef, roomRef);
    if (!approved.exists) {
      throw gameError("permission-denied", "이 채팅방에 승인된 계정만 참여할 수 있어요.");
    }
    if (!snapshot.exists) throw gameError("not-found", "게임방이 아직 없어요. 먼저 참가해주세요.");
    const room = snapshot.data();
    assertParticipant(room, uid);
    return handler({ room, uid, update: (fields) => transaction.update(roomRef, fields) });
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
    name: sanitizeName(profile.data()?.chatAlias || request.data?.displayName || request.auth.token?.name),
  };
}

function newRoom(player, now) {
  return {
    version: 1,
    status: "waiting",
    hostUid: player.uid,
    players: [{ ...player, joinedAtMs: now }],
    settings: { ...DEFAULT_SETTINGS },
    usedWords: [],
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
    lastResult: null,
    createdAt: FieldValue.serverTimestamp(),
    ...nowFields(now),
  };
}

function assertParticipant(room, uid) {
  if (!Array.isArray(room.players) || !room.players.some((player) => player.uid === uid)) {
    throw gameError("permission-denied", "이 게임방의 참가자가 아니에요.");
  }
}

function playerName(room, uid) {
  return room.players?.find((player) => player.uid === uid)?.name || "플레이어";
}

exports.joinKungKungTta = onCall(callableOptions, async (request) => {
  const player = await requireApprovedUser(request);
  const roomRef = db.collection(ROOM_COLLECTION).doc(ROOM_ID);
  const now = Date.now();

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(roomRef);
    if (!snapshot.exists) {
      transaction.set(roomRef, newRoom(player, now));
      return;
    }

    const room = snapshot.data();
    const players = Array.isArray(room.players) ? [...room.players] : [];
    const existingIndex = players.findIndex((item) => item.uid === player.uid);

    if (existingIndex >= 0) {
      players[existingIndex] = { ...players[existingIndex], name: player.name, lastJoinedAtMs: now };
    } else {
      if (players.length >= 2) throw gameError("resource-exhausted", "두 명이 모두 입장한 게임방이에요.");
      players.push({ ...player, joinedAtMs: now });
    }

    transaction.update(roomRef, {
      players,
      hostUid: room.hostUid || players[0].uid,
      ...nowFields(now),
    });
  });

  return { ok: true, roomId: ROOM_ID, serverNowMs: now };
});

function endRoundFields({ room, loserUid, code, message, now, word = "" }) {
  return {
    status: "ended",
    winnerUid: nextPlayerUid(room.players, loserUid),
    loserUid,
    endReason: code,
    failureWord: word,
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

// 준비 상태를 바꾼다. 두 사람이 모두 준비한 순간 3-2-1 카운트다운과 함께 판이 시작된다.
exports.startKungKungTta = onCall(callableOptions, (request) => withRoom(request, ({ room, uid, update }) => {
  const now = Date.now();
  // 준비 유지 신호가 판이 시작된 직후에 도착할 수 있으므로 오류로 보지 않는다.
  if (room.status === "playing") return { ok: true, started: true, serverNowMs: now };
  if (!Array.isArray(room.players) || room.players.length !== 2) {
    throw gameError("failed-precondition", "두 명이 모두 입장해야 시작할 수 있어요.");
  }

  const settings = normalizeSettings(
    room.hostUid === uid && request.data?.settings ? request.data.settings : room.settings,
  );
  const readyAtMs = { ...(room.readyAtMs || {}) };
  if (request.data?.ready === false) delete readyAtMs[uid];
  else readyAtMs[uid] = now;

  const everyoneReady = room.players.every((player) => now - Number(readyAtMs[player.uid] || 0) < READY_FRESH_MS);
  if (!everyoneReady) {
    update({ readyAtMs, settings, ...nowFields(now) });
    return { ok: true, started: false, serverNowMs: now };
  }

  const previousStarter = Number(room.starterIndex) === 1 ? 1 : 0;
  const starterIndex = room.status === "ended" ? (previousStarter + 1) % 2 : previousStarter;
  const turnUid = room.players[starterIndex].uid;
  const turnDurationMs = getTurnDurationMs(settings, 1);
  const turnStartsAtMs = now + COUNTDOWN_MS;

  update({
    status: "playing",
    settings,
    readyAtMs: {},
    usedWords: [],
    lastWord: "",
    requiredSyllable: "",
    allowedStarts: [],
    turnUid,
    turnNumber: 1,
    turnSequence: (Number(room.turnSequence) || 0) + 1,
    turnDurationMs,
    turnStartsAtMs,
    turnDeadlineMs: turnStartsAtMs + turnDurationMs,
    starterIndex,
    roundNumber: (Number(room.roundNumber) || 0) + 1,
    winnerUid: null,
    loserUid: null,
    endReason: null,
    failureWord: "",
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

  return withRoom(request, ({ room, uid, update }) => {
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
    if (receivedAtMs > Number(room.turnDeadlineMs || 0) + LATE_SUBMIT_GRACE_MS) {
      const message = FAILURE_MESSAGES.timeout;
      update(endRoundFields({ room, loserUid: uid, code: "timeout", message, now: receivedAtMs }));
      return { accepted: false, ended: true, code: "timeout", message, serverNowMs: Date.now() };
    }

    const settings = normalizeSettings(room.settings);
    const verdict = judgeWord({
      word: request.data?.word,
      previousWord: room.lastWord,
      usedWords: room.usedWords,
      wordLength: settings.wordLength,
      allowProperNouns: settings.allowProperNouns,
      turnNumber,
      dictionary,
    });
    if (!verdict.valid) {
      const { code, message, word } = verdict;
      const now = Date.now();
      // 빈 칸과 첫 턴 한방단어는 틀린 단어가 아니므로 다시 내게 한다. 나머지는 바로 패배다.
      if (RETRYABLE_CODES.has(code)) return { accepted: false, retry: true, code, word, message, serverNowMs: now };
      update(endRoundFields({ room, loserUid: uid, code, message, now, word }));
      return { accepted: false, ended: true, code, word, message, serverNowMs: now };
    }

    const { word } = verdict;
    const now = Date.now();
    const usedWords = [...(room.usedWords || []), word];
    const wordFields = {
      usedWords,
      lastWord: word,
      requiredSyllable: getLastSyllable(word),
      allowedStarts: getAllowedStarts(getLastSyllable(word)),
      turnSequence: turnSequence + 1,
      pendingSubmission: FieldValue.delete(),
      ...nowFields(now),
    };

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
        lastResult: { kind: "draw", message: "250개 단어를 이어 무승부로 끝났어요!", word, uid, atMs: now },
      });
      return { accepted: true, ended: true, serverNowMs: now };
    }

    const nextTurnNumber = turnNumber + 1;
    const turnDurationMs = getTurnDurationMs(settings, nextTurnNumber);
    const turnStartsAtMs = now + HANDOFF_MS;
    update({
      ...wordFields,
      turnUid: nextPlayerUid(room.players, uid),
      turnNumber: nextTurnNumber,
      turnDurationMs,
      turnStartsAtMs,
      turnDeadlineMs: turnStartsAtMs + turnDurationMs,
      lastResult: { kind: "accepted", message: "좋아요! 다음 차례로 넘어갑니다.", uid, word, atMs: now },
    });
    return { accepted: true, serverNowMs: now };
  });
});

exports.claimKungKungTtaTimeout = onCall(callableOptions, (request) => withRoom(request, ({ room, update }) => {
  const now = Date.now();
  if (room.status !== "playing") return { timedOut: false, serverNowMs: now };

  const claimableAtMs = Number(room.turnDeadlineMs || 0) + TIMEOUT_CLAIM_GRACE_MS;
  if (now < claimableAtMs) {
    return { timedOut: false, retryAfterMs: claimableAtMs - now, serverNowMs: now };
  }

  update(endRoundFields({ room, loserUid: room.turnUid, code: "timeout", message: FAILURE_MESSAGES.timeout, now }));
  return { timedOut: true, serverNowMs: now };
}));

exports.forfeitKungKungTta = onCall(callableOptions, (request) => withRoom(request, ({ room, uid, update }) => {
  const now = Date.now();
  if (room.status !== "playing") throw gameError("failed-precondition", "진행 중인 게임이 아니에요.");
  update(endRoundFields({ room, loserUid: uid, code: "forfeit", message: "게임을 포기했어요.", now }));
  return { ok: true, serverNowMs: now };
}));
