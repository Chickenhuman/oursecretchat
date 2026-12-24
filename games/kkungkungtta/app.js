import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import {
  collection,
  doc,
  getFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-functions.js";
import { firebaseConfig } from "../../scripts/chat/config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, "asia-northeast3");
const callables = {
  join: httpsCallable(functions, "joinKungKungTta"),
  start: httpsCallable(functions, "startKungKungTta"),
  submit: httpsCallable(functions, "submitKungKungTtaWord"),
  timeout: httpsCallable(functions, "claimKungKungTtaTimeout"),
  forfeit: httpsCallable(functions, "forfeitKungKungTta"),
  leave: httpsCallable(functions, "leaveKungKungTta"),
  settings: httpsCallable(functions, "updateKungKungTtaSettings"),
};

const DEFAULT_SETTINGS = {
  wordLength: 3,
  allowProperNouns: true,
  baseTurnSeconds: 12,
  speedUpEnabled: true,
  speedUpEvery: 4,
  speedUpSeconds: 1,
  minTurnSeconds: 5,
};
const SETTINGS_KEY = "kkungkungtta_settings";
const PRESENCE_FRESH_MS = 70_000;
// 서버의 READY_FRESH_MS(45초)보다 충분히 짧게 신호를 보낸다.
const READY_BEAT_MS = 15_000;
const READY_FRESH_MS = 45_000;
// 서버의 ROOM_ALIVE_MS와 같아야 한다.
const ROOM_ALIVE_MS = 10 * 60 * 1000;
const BOT_UID = "bot";

const elements = {
  shell: document.getElementById("app-shell"),
  backButton: document.getElementById("back-button"),
  titleScreen: document.getElementById("title-screen"),
  titleWord: document.getElementById("title-word"),
  titleNotice: document.getElementById("title-notice"),
  soloButton: document.getElementById("solo-button"),
  duoButton: document.getElementById("duo-button"),
  setupForm: document.getElementById("setup-form"),
  setupTitle: document.getElementById("setup-title"),
  setupSubmit: document.getElementById("setup-submit"),
  settingsFields: document.getElementById("settings-fields"),
  settingsSlot: document.getElementById("settings-slot"),
  gameScreen: document.getElementById("game-screen"),
  result: document.getElementById("result"),
  resultTitle: document.getElementById("result-title"),
  resultCopy: document.getElementById("result-copy"),
  loading: document.getElementById("loading"),
  loadingMessage: document.getElementById("loading-message"),
  appStatus: document.getElementById("app-status"),
  banner: document.getElementById("connection-banner"),
  settingsOpen: document.getElementById("settings-open"),
  settingsDialog: document.getElementById("settings-dialog"),
  settingsClose: document.getElementById("settings-close"),
  settingsForm: document.getElementById("settings-form"),
  allowProperNouns: document.getElementById("allow-proper-nouns"),
  speedUpEnabled: document.getElementById("speed-up-enabled"),
  speedUpFields: document.getElementById("speed-up-fields"),
  wordLength: document.getElementById("word-length"),
  baseTurnSeconds: document.getElementById("base-turn-seconds"),
  speedUpEvery: document.getElementById("speed-up-every"),
  speedUpSeconds: document.getElementById("speed-up-seconds"),
  minTurnSeconds: document.getElementById("min-turn-seconds"),
  roundChip: document.getElementById("round-chip"),
  timerValue: document.getElementById("timer-value"),
  timerFill: document.getElementById("timer-fill"),
  wordDisplay: document.getElementById("word-display"),
  turnMessage: document.getElementById("turn-message"),
  feedback: document.getElementById("feedback"),
  history: document.getElementById("word-history"),
  answerForm: document.getElementById("answer-form"),
  wordInput: document.getElementById("word-input"),
  submitButton: document.getElementById("submit-button"),
  controlTitle: document.getElementById("control-title"),
  primaryAction: document.getElementById("primary-action"),
  forfeitButton: document.getElementById("forfeit-button"),
  loginAction: document.getElementById("login-action"),
};

let currentUser = null;
// title: 첫 화면, setup: 방 설정, room: 대기와 게임
let screen = "title";
let mode = "duo";
let currentRoom = null;
let duoRoom = null;
let entering = false;
let insideRoom = false;
// 입장 응답보다 오래된 방 상태는 무시한다.
let minRoomStampMs = 0;
let soloUnsubscribe = null;
let botTimer = null;
let botSequence = null;
let titleNoticeText = "";
let ignoreNextPop = false;
let leaving = Promise.resolve();
let presenceByUid = new Map();
let duoUnsubscribe = null;
let presenceUnsubscribe = null;
let presenceTimer = null;
let submitting = false;
let actionPending = false;
let nextTimeoutClaimAt = 0;
let serverOffsetMs = 0;
let bestClockRttMs = Infinity;
let myReady = false;
let focusedSequence = null;
let historyKey = "";
let feedbackTimer = null;

function serverNow() {
  return Date.now() + serverOffsetMs;
}

// 왕복 시간이 가장 짧았던 응답을 기준으로 서버와의 시계 차이를 잰다.
async function sampleClock() {
  const sentAt = Date.now();
  const response = await callables.submit({ warmup: true });
  const receivedAt = Date.now();
  const rtt = receivedAt - sentAt;
  if (rtt < bestClockRttMs && Number(response.data?.serverNowMs)) {
    bestClockRttMs = rtt;
    serverOffsetMs = Number(response.data.serverNowMs) - (sentAt + receivedAt) / 2;
  }
}

// 첫 요청은 잠든 서버를 깨우고, 나머지로 시계를 정확히 맞춘다.
async function syncClock() {
  bestClockRttMs = Infinity;
  try {
    for (let index = 0; index < 4; index += 1) await sampleClock();
  } catch (error) {
    console.warn("clock sync failed", error);
  }
}

function setLoading(message, visible = true) {
  elements.loadingMessage.textContent = message;
  elements.loading.hidden = !visible;
}

function setBanner(message = "") {
  elements.banner.textContent = message;
  elements.banner.hidden = !message;
}

function userMessage(error, fallback = "요청을 처리하지 못했어요. 잠시 후 다시 시도해주세요.") {
  return error?.details?.userMessage || error?.message?.replace(/^FirebaseError:\s*/i, "") || fallback;
}

function showFeedback(message, isError = false, duration = 3200) {
  clearTimeout(feedbackTimer);
  elements.feedback.textContent = message;
  elements.feedback.classList.toggle("error", isError);
  elements.feedback.hidden = !message;
  if (message && duration > 0) {
    feedbackTimer = setTimeout(() => { elements.feedback.hidden = true; }, duration);
  }
}

function parseSettings(value) {
  return {
    wordLength: Number(value?.wordLength ?? DEFAULT_SETTINGS.wordLength),
    baseTurnSeconds: Number(value?.baseTurnSeconds ?? DEFAULT_SETTINGS.baseTurnSeconds),
    allowProperNouns: value?.allowProperNouns !== false,
    speedUpEnabled: value?.speedUpEnabled !== false,
    speedUpEvery: Number(value?.speedUpEvery ?? DEFAULT_SETTINGS.speedUpEvery),
    speedUpSeconds: Number(value?.speedUpSeconds ?? DEFAULT_SETTINGS.speedUpSeconds),
    minTurnSeconds: Number(value?.minTurnSeconds ?? DEFAULT_SETTINGS.minTurnSeconds),
  };
}

function readSavedSettings() {
  try { return parseSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null")); }
  catch { return { ...DEFAULT_SETTINGS }; }
}

function readSettingsForm() {
  return parseSettings({
    wordLength: elements.wordLength.value,
    baseTurnSeconds: elements.baseTurnSeconds.value,
    allowProperNouns: elements.allowProperNouns.checked,
    speedUpEnabled: elements.speedUpEnabled.checked,
    speedUpEvery: elements.speedUpEvery.value,
    speedUpSeconds: elements.speedUpSeconds.value,
    minTurnSeconds: elements.minTurnSeconds.value,
  });
}

function fillSettingsForm(settingsInput) {
  const settings = parseSettings(settingsInput);
  elements.wordLength.value = String(settings.wordLength);
  elements.baseTurnSeconds.value = String(settings.baseTurnSeconds);
  elements.allowProperNouns.checked = settings.allowProperNouns;
  elements.speedUpEnabled.checked = settings.speedUpEnabled;
  elements.speedUpEvery.value = String(settings.speedUpEvery);
  elements.speedUpSeconds.value = String(settings.speedUpSeconds);
  elements.minTurnSeconds.value = String(settings.minTurnSeconds);
  elements.speedUpFields.hidden = !settings.speedUpEnabled;
}

// 제목 아래에 지금 방의 실제 설정을 보여준다. 예: 3글자 · 12초→5초 · 고유명사 O
function formatRules(settingsInput) {
  const settings = parseSettings(settingsInput);
  const length = settings.wordLength === 0 ? "글자 수 자유" : `${settings.wordLength}글자`;
  const shrinks = settings.speedUpEnabled && settings.minTurnSeconds < settings.baseTurnSeconds;
  const time = shrinks ? `${settings.baseTurnSeconds}초→${settings.minTurnSeconds}초` : `${settings.baseTurnSeconds}초`;
  return `${length} · ${time} · 고유명사 ${settings.allowProperNouns ? "O" : "X"}`;
}

function toMillis(value) {
  if (typeof value?.toMillis === "function") return value.toMillis();
  return Number(value || 0);
}

function playerFor(uid) {
  return currentRoom?.players?.find((player) => player.uid === uid) || null;
}

function myPlayer(room) {
  return room?.players?.find((player) => player.uid === currentUser?.uid && !player.left) || null;
}

function partnerOf(room) {
  return room?.players?.find((player) => player.uid !== currentUser?.uid) || null;
}

function lastSeenInRoom(player) {
  return Math.max(Number(player?.joinedAtMs) || 0, toMillis(presenceByUid.get(player?.uid)?.gameSeen));
}

// 상대가 열어둔 방이 있으면 그 상대를 돌려준다.
function waitingPartner() {
  return duoRoom?.players?.find((player) => {
    if (player.uid === currentUser?.uid || player.left) return false;
    return serverNow() - lastSeenInRoom(player) < ROOM_ALIVE_MS;
  }) || null;
}

function isOnline(uid) {
  if (!uid) return false;
  if (uid === BOT_UID) return true;
  if (uid === currentUser?.uid && document.visibilityState === "visible") return true;
  return serverNow() - lastSeenInRoom(playerFor(uid)) < PRESENCE_FRESH_MS;
}

function renderPlayers() {
  const players = currentRoom?.players || [];
  for (let index = 0; index < 2; index += 1) {
    const player = players[index];
    const card = document.getElementById(`player-card-${index}`);
    const name = document.getElementById(`player-name-${index}`);
    const state = document.getElementById(`player-state-${index}`);
    const active = currentRoom?.status === "playing" && currentRoom.turnUid === player?.uid;
    card.classList.toggle("active", active);
    card.classList.toggle("ready", Boolean(player) && currentRoom.status !== "playing" && isReady(currentRoom, player.uid));
    name.textContent = player?.name || "?";
    if (!player) state.textContent = "기다리는 중";
    else if (player.left) state.textContent = "나갔어요";
    else if (active) state.textContent = player.uid === currentUser?.uid ? "지금 내 차례" : "단어 생각 중";
    else if (currentRoom.status !== "playing" && isReady(currentRoom, player.uid)) state.textContent = "시작 눌렀어요";
    else state.textContent = isOnline(player.uid) ? "접속 중" : "자리 비움";
  }
}

const CROSS_SVG = '<svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M2 4C30 24 68 70 98 96M97 2C70 24 32 70 3 97"/></svg>';
const MARK_SVG = {
  right: '<svg role="img" aria-label="맞음" viewBox="0 0 32 32"><path d="M21 5C10 2 3 10 5 19C8 30 26 30 28 17C29 9 22 4 14 5"/></svg>',
  wrong: '<svg role="img" aria-label="틀림" viewBox="0 0 32 32"><path d="M5 6L27 27M27 5L6 27"/></svg>',
};

// 받아쓰기 칸에 한 글자씩 쓴다. mode: next(이어갈 글자 강조), count(카운트다운), wrong(크게 X표)
function setWordDisplay(word, mode = "") {
  const chars = Array.from(word || "쿵쿵따");
  elements.wordDisplay.textContent = "";
  elements.wordDisplay.className = `word ${word ? mode : "placeholder"}`;
  elements.wordDisplay.style.setProperty("--n", String(chars.length));
  chars.forEach((char, index) => {
    const cell = document.createElement("span");
    cell.textContent = char;
    if (word && mode === "next" && index === chars.length - 1) cell.className = "next";
    elements.wordDisplay.appendChild(cell);
  });
  if (word && mode === "wrong") elements.wordDisplay.insertAdjacentHTML("beforeend", CROSS_SVG);
}

function renderHistory(words = [], wrongEntry = "") {
  const key = JSON.stringify([words, wrongEntry]);
  if (key === historyKey) return;
  historyKey = key;
  elements.history.textContent = "";
  const entries = words.map((text) => ({ text, mark: "right" }));
  if (wrongEntry) entries.push({ text: wrongEntry, mark: "wrong" });
  entries.forEach(({ text, mark }, index) => {
    const row = document.createElement("li");
    row.className = mark;
    const number = document.createElement("b");
    number.textContent = `${index + 1}.`;
    const label = document.createElement("span");
    label.textContent = text;
    row.append(number, label);
    row.insertAdjacentHTML("beforeend", MARK_SVG[mark]);
    elements.history.appendChild(row);
  });
  requestAnimationFrame(() => { elements.history.scrollTop = elements.history.scrollHeight; });
}

// "로"와 "으로" 중 앞 글자의 받침에 맞는 조사를 붙인다.
function withDirectionParticle(syllable) {
  const final = (syllable.charCodeAt(0) - 0xac00) % 28;
  return `${syllable}${final === 0 || final === 8 ? "로" : "으로"}`;
}

// 입력창은 상대 차례에도 열어둔다. 모바일 키보드가 내려가지 않고 다음 단어를 미리 쓸 수 있다.
function setInputState({ open, canSubmit }) {
  elements.answerForm.hidden = !open;
  elements.wordInput.disabled = !open;
  elements.submitButton.disabled = !canSubmit || submitting || actionPending;
  elements.submitButton.textContent = submitting ? "판정 중" : "외치기";
}

function focusInput() {
  if (document.visibilityState === "visible" && !elements.settingsDialog.open) {
    elements.wordInput.focus({ preventScroll: true });
  }
}

function countdownRemaining(room) {
  if (room?.status !== "playing" || Number(room.turnNumber) !== 1) return 0;
  return Math.max(0, Number(room.turnStartsAtMs || 0) - serverNow());
}

function isReady(room, uid) {
  if (!uid) return false;
  if (uid === currentUser?.uid) return myReady;
  return serverNow() - Number(room?.readyAtMs?.[uid] || 0) < READY_FRESH_MS;
}

function renderStartControls(room) {
  const partner = partnerOf(room);
  const canStart = Boolean(partner) && !partner.left;
  const partnerName = partner?.name || "상대방";
  elements.forfeitButton.hidden = true;
  elements.settingsOpen.hidden = room.hostUid !== currentUser?.uid;
  elements.controlTitle.textContent = "";
  if (!partner) elements.controlTitle.textContent = "상대방을 기다리는 중";
  else if (partner.left) elements.controlTitle.textContent = `${partnerName}님이 나갔어요`;
  else if (mode === "duo" && myReady) elements.controlTitle.textContent = `${partnerName}님도 누르면 시작해요`;
  else if (mode === "duo" && isReady(room, partner.uid)) elements.controlTitle.textContent = `${partnerName}님이 시작을 눌렀어요!`;
  configurePrimary({ label: mode === "duo" && myReady ? "시작 취소" : "게임 시작", enabled: canStart });
}

function configurePrimary({ label, enabled = true, visible = true }) {
  elements.primaryAction.textContent = label;
  elements.primaryAction.disabled = !enabled || actionPending;
  elements.primaryAction.hidden = !visible;
}

function failureLabel(reason) {
  return { timeout: "시간 초과", forfeit: "포기" }[reason] || "";
}

function failureSentence(room) {
  const name = playerFor(room.loserUid)?.name || "상대방";
  return {
    timeout: `${name}님이 시간 안에 못 썼어요`,
    invalid_chars: `${name}님이 한글이 아닌 글자를 썼어요`,
    wrong_length: `${name}님이 글자 수를 틀렸어요`,
    wrong_start: `${name}님이 이어지지 않는 단어를 썼어요`,
    already_used: `${name}님이 이미 나온 단어를 썼어요`,
    not_in_dictionary: `${name}님이 사전에 없는 단어를 썼어요`,
    forfeit: `${name}님이 이번 판을 포기했어요`,
    word_limit: "단어 250개를 모두 이었어요",
  }[room.endReason] || "이번 판이 끝났어요";
}

function renderWaiting(room) {
  elements.roundChip.textContent = "";
  setWordDisplay("");
  renderHistory([]);
  setInputState({ open: myReady, canSubmit: false });
  elements.turnMessage.textContent = "";
  renderStartControls(room);
}

function renderPlaying(room) {
  const myTurn = room.turnUid === currentUser?.uid;
  const turnPlayer = playerFor(room.turnUid);
  elements.roundChip.textContent = `${room.turnNumber || 1}턴`;
  const countdown = countdownRemaining(room);
  if (countdown > 0) setWordDisplay(String(Math.min(3, Math.ceil(countdown / 1000))), "count");
  else setWordDisplay(room.lastWord || "", "next");
  renderHistory(room.usedWords || []);
  const starts = room.allowedStarts || [];
  const hint = starts.length > 1 ? ` · ${starts[0]} 또는 ${withDirectionParticle(starts[1])} 시작` : "";
  const whose = myTurn ? "내 차례" : `${turnPlayer?.name || "상대방"}님 차례`;
  elements.turnMessage.textContent = countdown > 0 ? `곧 시작! 첫 순서는 ${myTurn ? "나" : `${turnPlayer?.name || "상대방"}님`}` : `${whose}${hint}`;
  setInputState({ open: true, canSubmit: myTurn && countdown <= 0 });
  if (myTurn && focusedSequence !== room.turnSequence) {
    focusedSequence = room.turnSequence;
    focusInput();
  }
  elements.controlTitle.textContent = "";
  configurePrimary({ label: "게임 시작", visible: false });
  elements.settingsOpen.hidden = true;
  elements.forfeitButton.hidden = false;
  elements.forfeitButton.disabled = actionPending;
}

function renderEnded(room) {
  const winner = playerFor(room.winnerUid);
  setWordDisplay(room.failureWord || room.lastWord || "", room.failureWord ? "wrong" : "");
  renderHistory(room.usedWords || [], room.failureWord || failureLabel(room.endReason));
  setInputState({ open: myReady, canSubmit: false });
  elements.resultTitle.textContent = room.winnerUid ? `${winner?.name || "플레이어"} 승리!` : "무승부!";
  elements.resultCopy.textContent = failureSentence(room);
  elements.turnMessage.textContent = "";
  renderStartControls(room);
}

function renderRoom() {
  if (screen !== "room" || !currentRoom || !currentUser) return;
  const settings = parseSettings(currentRoom.settings);
  elements.appStatus.textContent = formatRules(settings);
  elements.wordInput.placeholder = settings.wordLength === 0 ? "한국어 단어" : `${settings.wordLength}글자 단어`;
  elements.shell.dataset.status = currentRoom.status;
  elements.result.hidden = currentRoom.status !== "ended";
  renderPlayers();
  if (currentRoom.status === "playing") renderPlaying(currentRoom);
  else if (currentRoom.status === "ended") renderEnded(currentRoom);
  else renderWaiting(currentRoom);
}

function renderTitle() {
  if (screen !== "title") return;
  const partner = currentUser ? waitingPartner() : null;
  const notice = !currentUser
    ? "채팅방에서 먼저 로그인해주세요"
    : partner ? `${partner.name}님이 방에서 기다려요!` : titleNoticeText;
  elements.titleNotice.textContent = notice;
  elements.titleNotice.hidden = !notice;
  elements.soloButton.hidden = !currentUser;
  elements.duoButton.hidden = !currentUser;
  elements.duoButton.textContent = partner ? "들어가기" : "같이하기";
  elements.loginAction.hidden = Boolean(currentUser);
}

function showScreen(next) {
  screen = next;
  elements.shell.dataset.screen = next;
  elements.titleScreen.hidden = next !== "title";
  elements.setupForm.hidden = next !== "setup";
  elements.gameScreen.hidden = next !== "room";
  if (next !== "room") {
    elements.appStatus.textContent = "";
    elements.shell.dataset.status = "waiting";
  }
  renderTitle();
}

function resetRoomState() {
  currentRoom = null;
  insideRoom = false;
  myReady = false;
  historyKey = "";
  focusedSequence = null;
  botSequence = null;
  clearTimeout(botTimer);
  soloUnsubscribe?.();
  soloUnsubscribe = null;
  elements.wordInput.value = "";
  elements.settingsDialog.close();
  showFeedback("");
}

function goToTitle(notice = "") {
  resetRoomState();
  titleNoticeText = notice;
  showScreen("title");
}

// 방이 사라지는 등 화면이 스스로 첫 화면으로 돌아갈 때는 쌓아둔 방문 기록도 함께 되돌린다.
function ejectToTitle(notice) {
  goToTitle(notice);
  if (history.state?.kkungkungtta) {
    ignoreNextPop = true;
    history.back();
  }
}

function openSetup(nextMode) {
  mode = nextMode;
  elements.setupForm.insertBefore(elements.settingsFields, elements.setupSubmit);
  fillSettingsForm(readSavedSettings());
  elements.setupTitle.textContent = mode === "solo" ? "혼자하기" : "방 만들기";
  elements.setupSubmit.textContent = mode === "solo" ? "게임 시작" : "방 만들기";
  history.pushState({ kkungkungtta: true }, "");
  showScreen("setup");
}

function callRoom(name, data = {}) {
  return callables[name]({ mode, ...data });
}

async function touchPresence() {
  if (!currentUser || document.visibilityState !== "visible") return;
  try {
    await setDoc(doc(db, "presence", currentUser.uid), {
      name: localStorage.getItem("chat_nickname") || currentUser.displayName || "플레이어",
      lastSeen: serverTimestamp(),
      ...(screen === "room" && mode === "duo" ? { gameSeen: serverTimestamp() } : {}),
    }, { merge: true });
  } catch (error) {
    console.warn("presence update failed", error);
  }
}

function startPresence() {
  clearInterval(presenceTimer);
  void touchPresence();
  presenceTimer = setInterval(touchPresence, 30_000);
  presenceUnsubscribe?.();
  presenceUnsubscribe = onSnapshot(collection(db, "presence"), (snapshot) => {
    presenceByUid = new Map(snapshot.docs.map((item) => [item.id, item.data()]));
    if (screen === "room") renderRoom();
    else renderTitle();
  }, () => {});
}

function applyRoom(room) {
  if (screen !== "room" || entering) return;
  if (Number(room?.serverNowMs || Infinity) < minRoomStampMs) return;
  if (!myPlayer(room)) {
    if (insideRoom) ejectToTitle("방이 닫혔어요");
    return;
  }

  const previous = currentRoom;
  currentRoom = room;
  insideRoom = true;
  if (room.status === "playing") {
    myReady = false;
    elements.settingsDialog.close();
    // 판이 바뀌면 지난 판에 쓰다 만 글자를 지운다.
    if (previous && previous.roundNumber !== room.roundNumber) elements.wordInput.value = "";
  }
  if (previous?.turnSequence !== room.turnSequence) nextTimeoutClaimAt = 0;
  // 결과는 결과 화면이 알려주므로 지난 안내 문구는 치운다.
  if (previous && previous.status !== room.status) showFeedback("");
  else if (previous && room.hostUid !== currentUser.uid && formatRules(previous.settings) !== formatRules(room.settings)) {
    showFeedback("방장이 설정을 바꿨어요");
  }
  renderRoom();
  scheduleBot();
}

function listenToDuoRoom() {
  duoUnsubscribe?.();
  duoUnsubscribe = onSnapshot(doc(db, "kungkungtta_rooms", "couple"), (snapshot) => {
    duoRoom = snapshot.exists() ? snapshot.data() : null;
    if (mode === "duo") applyRoom(duoRoom);
    renderTitle();
  }, (error) => {
    console.error("room listener failed", error);
    setBanner("게임 상태를 불러오지 못했어요. 새로고침해주세요.");
  });
}

function listenToSoloRoom() {
  soloUnsubscribe?.();
  soloUnsubscribe = onSnapshot(doc(db, "kungkungtta_rooms", `solo_${currentUser.uid}`), (snapshot) => {
    applyRoom(snapshot.exists() ? snapshot.data() : null);
  }, (error) => {
    console.error("solo room listener failed", error);
    setBanner("게임 상태를 불러오지 못했어요. 새로고침해주세요.");
  });
}

async function enterRoom({ settings, startNow = false } = {}) {
  if (entering) return;
  entering = true;
  resetRoomState();
  titleNoticeText = "";
  if (!history.state?.kkungkungtta) history.pushState({ kkungkungtta: true }, "");
  showScreen("room");
  if (startNow) {
    // 버튼을 누른 순간에 포커스를 줘야 iOS에서도 키보드가 열린다.
    myReady = true;
    setInputState({ open: true, canSubmit: false });
    focusInput();
  }
  setLoading(mode === "solo" ? "시작하는 중..." : "방에 들어가는 중...");
  try {
    const displayName = localStorage.getItem("chat_nickname") || currentUser.displayName || "플레이어";
    // 직전 방에서 나가는 요청이 새 방을 지우지 않도록 끝나기를 기다린다.
    await leaving;
    const { data } = await callRoom("join", { displayName, settings });
    minRoomStampMs = Number(data?.serverNowMs) || 0;
    if (startNow) await callRoom("start", { ready: true });
    entering = false;
    // 입장하는 동안 뒤로 가기를 눌렀다면 방도 정리한다.
    if (screen !== "room") {
      leaving = callRoom("leave").catch(() => {});
      return;
    }
    if (mode === "solo") listenToSoloRoom();
    else applyRoom(duoRoom);
    void touchPresence();
  } catch (error) {
    console.error("game join failed", error);
    entering = false;
    if (screen === "room") ejectToTitle(userMessage(error, "게임방에 들어가지 못했어요."));
  } finally {
    setLoading("", false);
  }
}

function leaveRoom() {
  leaving = callRoom("leave").catch((error) => console.warn("leave failed", error));
  goToTitle();
}

async function setReady(ready) {
  if (!currentRoom || currentRoom.status === "playing" || actionPending) return;
  myReady = ready;
  actionPending = true;
  renderRoom();
  // 버튼을 누른 순간에 포커스를 줘야 iOS에서도 키보드가 열린다.
  if (ready) focusInput();
  try {
    await callRoom("start", { ready });
  } catch (error) {
    myReady = !ready;
    showFeedback(userMessage(error), true, 4200);
  } finally {
    actionPending = false;
    renderRoom();
  }
}

function beatReady() {
  if (screen !== "room" || !myReady || entering || actionPending) return;
  if (document.visibilityState !== "visible" || currentRoom?.status === "playing") return;
  callRoom("start", { ready: true }).catch((error) => console.warn("ready beat failed", error));
}

async function saveRoomSettings() {
  const settings = readSettingsForm();
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  elements.settingsDialog.close();
  try { await callRoom("settings", { settings }); }
  catch (error) { showFeedback(userMessage(error), true, 4200); }
}

// 혼자하기에서 봇의 차례가 오면 잠깐 생각하는 척한 뒤 서버에 봇의 단어를 요청한다.
function scheduleBot() {
  if (mode !== "solo" || currentRoom?.status !== "playing" || currentRoom.turnUid !== BOT_UID) return;
  const sequence = currentRoom.turnSequence;
  if (botSequence === sequence) return;
  botSequence = sequence;
  const thinkMs = Math.min(Number(currentRoom.turnDurationMs) * 0.6, 900 + Math.random() * 1_900);
  const waitMs = Math.max(0, Number(currentRoom.turnStartsAtMs) - serverNow()) + thinkMs;
  clearTimeout(botTimer);
  botTimer = setTimeout(() => {
    callRoom("submit", { bot: true, turnSequence: sequence }).catch((error) => {
      console.warn("bot turn failed", error);
      botTimer = setTimeout(() => { botSequence = null; scheduleBot(); }, 1_500);
    });
  }, waitMs);
}

function rejectWord(word, message) {
  showFeedback(message, true, 2600);
  if (!elements.wordInput.value) elements.wordInput.value = word;
  elements.wordInput.select();
  elements.answerForm.classList.remove("shake");
  void elements.answerForm.offsetWidth;
  elements.answerForm.classList.add("shake");
}

async function submitWord(event) {
  event.preventDefault();
  if (currentRoom?.status !== "playing" || submitting) return;
  if (currentRoom.turnUid !== currentUser?.uid) {
    showFeedback("아직 상대방 차례예요. 미리 써두는 건 괜찮아요!", false, 1600);
    return;
  }
  if (countdownRemaining(currentRoom) > 0) return;

  const word = elements.wordInput.value;
  // 틀린 단어는 바로 패배이므로 실수로 빈 칸을 보낸 경우만 여기서 막는다.
  if (!word.trim()) return;

  submitting = true;
  elements.wordInput.value = "";
  renderRoom();
  try {
    const { data } = await callRoom("submit", { word, turnSequence: currentRoom.turnSequence });
    if (data?.accepted) showFeedback("좋아요! 인정된 단어예요.", false, 1400);
    else if (data?.retry) rejectWord(word, `${data.word}: ${data.message}`);
  } catch (error) {
    rejectWord(word, userMessage(error));
  } finally {
    submitting = false;
    renderRoom();
  }
}

async function claimTimeout() {
  if (currentRoom?.status !== "playing" || Date.now() < nextTimeoutClaimAt) return;
  if (currentRoom.turnUid === BOT_UID) return;
  const sequence = currentRoom.turnSequence;
  nextTimeoutClaimAt = Infinity;
  let retryAfterMs = 1_000;
  try {
    const { data } = await callRoom("timeout");
    retryAfterMs = Math.max(250, Number(data?.retryAfterMs) || retryAfterMs);
  } catch (error) {
    console.warn("timeout claim failed", error);
  }
  if (currentRoom?.turnSequence === sequence) nextTimeoutClaimAt = Date.now() + retryAfterMs;
}

async function forfeitRound() {
  if (!currentRoom || currentRoom.status !== "playing" || actionPending) return;
  if (!window.confirm("이번 판을 포기할까요?")) return;
  actionPending = true;
  renderRoom();
  try { await callRoom("forfeit"); }
  catch (error) { showFeedback(userMessage(error), true, 4500); }
  finally { actionPending = false; renderRoom(); }
}

let shownCountdown = 0;

function timerLoop() {
  if (currentRoom?.status === "playing") {
    const deadline = Number(currentRoom.turnDeadlineMs || 0);
    const duration = Math.max(1, Number(currentRoom.turnDurationMs || 1));
    const untilDeadline = deadline - serverNow();
    const remaining = Math.min(duration, Math.max(0, untilDeadline));
    elements.timerValue.textContent = (remaining / 1000).toFixed(1);
    elements.timerFill.style.setProperty("--left", (remaining / duration).toFixed(4));
    elements.timerFill.classList.toggle("urgent", remaining <= 3000);
    // 마감 직전에 보낸 단어가 도착할 시간을 준 뒤 시간 초과를 확정한다.
    if (untilDeadline <= -1_500) void claimTimeout();

    const countdown = Math.ceil(countdownRemaining(currentRoom) / 1000);
    if (countdown !== shownCountdown) {
      shownCountdown = countdown;
      renderRoom();
    }
  } else {
    elements.timerFill.classList.remove("urgent");
  }
  requestAnimationFrame(timerLoop);
}

elements.answerForm.addEventListener("submit", submitWord);
elements.wordInput.addEventListener("keydown", (event) => { if (event.isComposing && event.key === "Enter") event.preventDefault(); });
// 버튼을 눌러도 입력창 포커스가 유지되어 모바일 키보드가 닫히지 않는다.
elements.submitButton.addEventListener("pointerdown", (event) => event.preventDefault());
elements.submitButton.addEventListener("mousedown", (event) => event.preventDefault());
elements.primaryAction.addEventListener("click", () => { void setReady(!myReady); });
elements.forfeitButton.addEventListener("click", forfeitRound);
elements.settingsOpen.addEventListener("click", () => {
  elements.settingsSlot.appendChild(elements.settingsFields);
  fillSettingsForm(currentRoom?.settings);
  elements.settingsDialog.showModal();
});
elements.settingsClose.addEventListener("click", () => elements.settingsDialog.close());
elements.speedUpEnabled.addEventListener("change", () => { elements.speedUpFields.hidden = !elements.speedUpEnabled.checked; });
elements.settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void saveRoomSettings();
});
elements.setupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const settings = readSettingsForm();
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  void enterRoom({ settings, startNow: mode === "solo" });
});
elements.soloButton.addEventListener("click", () => openSetup("solo"));
elements.duoButton.addEventListener("click", () => {
  if (!waitingPartner()) { openSetup("duo"); return; }
  mode = "duo";
  void enterRoom();
});
elements.backButton.addEventListener("click", () => {
  if (screen === "title") location.href = "../index.html";
  else if (history.state?.kkungkungtta) history.back();
  else if (screen === "room") leaveRoom();
  else goToTitle();
});
// 휴대폰의 뒤로 가기도 화면 위 화살표와 똑같이 동작한다.
window.addEventListener("popstate", () => {
  if (ignoreNextPop) { ignoreNextPop = false; return; }
  if (screen === "setup") { goToTitle(); return; }
  if (screen !== "room") return;
  if (currentRoom?.status === "playing" && !window.confirm("게임 중에 나가면 져요. 나갈까요?")) {
    history.pushState({ kkungkungtta: true }, "");
    return;
  }
  if (entering) goToTitle();
  else leaveRoom();
});
elements.settingsDialog.addEventListener("click", (event) => {
  if (event.target === elements.settingsDialog) elements.settingsDialog.close();
});

window.addEventListener("online", () => { setBanner(""); void touchPresence(); });
window.addEventListener("offline", () => setBanner("인터넷 연결이 끊겼어요. 입력하지 말고 연결이 돌아올 때까지 기다려주세요."));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    void touchPresence();
    void syncClock();
    renderRoom();
  } else if (myReady && currentRoom?.status !== "playing") {
    // 자리를 비운 사이에 판이 시작되지 않도록 준비를 푼다.
    void setReady(false);
  }
});
setInterval(() => {
  beatReady();
  if (currentRoom?.status !== "playing") renderRoom();
  renderTitle();
}, READY_BEAT_MS);

onAuthStateChanged(auth, (user) => {
  currentUser = user;
  if (user) {
    listenToDuoRoom();
    startPresence();
    void syncClock();
  } else {
    duoUnsubscribe?.();
    presenceUnsubscribe?.();
    clearInterval(presenceTimer);
    duoRoom = null;
    goToTitle();
  }
  renderTitle();
  setLoading("", false);
});

["잰갱따리", "잰갱따"].forEach((line) => {
  const row = document.createElement("div");
  Array.from(line).forEach((char) => {
    const cell = document.createElement("span");
    cell.textContent = char;
    if (char === "따") cell.className = "last";
    row.appendChild(cell);
  });
  elements.titleWord.appendChild(row);
});
setWordDisplay("");
fillSettingsForm(readSavedSettings());
requestAnimationFrame(timerLoop);
