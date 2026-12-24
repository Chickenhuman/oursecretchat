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
const roomRef = doc(db, "kungkungtta_rooms", "couple");
const callables = {
  join: httpsCallable(functions, "joinKungKungTta"),
  start: httpsCallable(functions, "startKungKungTta"),
  submit: httpsCallable(functions, "submitKungKungTtaWord"),
  timeout: httpsCallable(functions, "claimKungKungTtaTimeout"),
  forfeit: httpsCallable(functions, "forfeitKungKungTta"),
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

const elements = {
  shell: document.getElementById("app-shell"),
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
  controlCopy: document.getElementById("control-copy"),
  primaryAction: document.getElementById("primary-action"),
  forfeitButton: document.getElementById("forfeit-button"),
  loginAction: document.getElementById("login-action"),
};

let currentUser = null;
let currentRoom = null;
let presenceByUid = new Map();
let roomUnsubscribe = null;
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

function formatRules(settingsInput) {
  const settings = parseSettings(settingsInput);
  const length = settings.wordLength === 0 ? "글자 수 자유" : `${settings.wordLength}글자`;
  const speed = settings.speedUpEnabled ? ` · ${settings.speedUpEvery}턴마다 ${settings.speedUpSeconds}초 단축` : " · 고정 시간";
  return `${length} · ${settings.baseTurnSeconds}초${speed}${settings.allowProperNouns ? " · 고유명사 OK" : ""}`;
}

function toMillis(value) {
  if (typeof value?.toMillis === "function") return value.toMillis();
  return Number(value || 0);
}

function playerFor(uid) {
  return currentRoom?.players?.find((player) => player.uid === uid) || null;
}

function isOnline(uid) {
  if (!uid) return false;
  if (uid === currentUser?.uid && document.visibilityState === "visible") return true;
  return Date.now() - toMillis(presenceByUid.get(uid)?.lastSeen) < PRESENCE_FRESH_MS;
}

function renderPlayers() {
  const players = currentRoom?.players || [];
  for (let index = 0; index < 2; index += 1) {
    const player = players[index];
    const card = document.getElementById(`player-card-${index}`);
    const name = document.getElementById(`player-name-${index}`);
    const state = document.getElementById(`player-state-${index}`);
    const active = currentRoom?.status === "playing" && currentRoom.turnUid === player?.uid;
    const online = isOnline(player?.uid);
    card.classList.toggle("active", active);
    card.classList.toggle("ready", Boolean(player) && currentRoom.status !== "playing" && isReady(currentRoom, player.uid));
    name.textContent = player?.name || "입장 대기";
    if (!player) state.textContent = "비어 있음";
    else if (active) state.textContent = player.uid === currentUser?.uid ? "지금 내 차례" : "단어 생각 중";
    else if (currentRoom.status !== "playing" && isReady(currentRoom, player.uid)) state.textContent = "준비 완료";
    else state.textContent = online ? "접속 중" : "자리 등록됨";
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

function renderReadyControls(room) {
  const partner = room.players.find((player) => player.uid !== currentUser?.uid);
  const partnerReady = isReady(room, partner?.uid);
  const partnerName = partner?.name || "상대방";
  if (myReady) {
    elements.controlTitle.textContent = `${partnerName}님을 기다리는 중`;
    elements.controlCopy.textContent = "상대방도 준비를 누르면 3초 뒤에 시작해요.";
    configurePrimary({ label: "준비 취소" });
  } else {
    if (partnerReady) elements.controlTitle.textContent = `${partnerName}님은 준비 완료!`;
    configurePrimary({ label: room.status === "ended" ? "한 판 더" : "준비" });
  }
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
  const players = room.players || [];
  elements.roundChip.textContent = "";
  setWordDisplay("");
  renderHistory([]);
  setInputState({ open: myReady, canSubmit: false });
  elements.forfeitButton.hidden = true;
  elements.loginAction.hidden = true;

  if (players.length < 2) {
    elements.turnMessage.textContent = "상대방이 게임 탭에 들어오면 함께 시작할 수 있어요.";
    elements.controlTitle.textContent = "상대방을 기다리는 중";
    elements.controlCopy.textContent = "두 사람의 자리는 한 번 등록되면 유지돼요. 상대방도 게임 탭을 열어주세요.";
    configurePrimary({ label: `${players.length}/2 입장`, enabled: false });
  } else {
    elements.turnMessage.textContent = "둘 다 준비를 누르면 시작해요.";
    elements.controlTitle.textContent = "시작할 준비가 됐나요?";
    elements.controlCopy.textContent = "두 사람이 모두 준비해야 시작돼요.";
    renderReadyControls(room);
  }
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
  elements.controlCopy.textContent = "";
  configurePrimary({ label: "진행 중", visible: false });
  elements.loginAction.hidden = true;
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
  elements.controlTitle.textContent = "";
  elements.controlCopy.textContent = "";
  renderReadyControls(room);
  elements.forfeitButton.hidden = true;
  elements.loginAction.hidden = true;
}

function renderRoom() {
  if (!currentRoom || !currentUser) return;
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

function renderLoggedOut() {
  currentRoom = null;
  elements.shell.dataset.status = "logged-out";
  elements.result.hidden = true;
  setWordDisplay("");
  elements.appStatus.textContent = "로그인 필요";
  elements.controlTitle.textContent = "채팅방 로그인이 필요해요";
  elements.controlCopy.textContent = "두 사람만 쓰는 게임방이라 채팅방에서 승인된 Google 계정으로 먼저 로그인해주세요.";
  elements.primaryAction.hidden = true;
  elements.forfeitButton.hidden = true;
  elements.loginAction.hidden = false;
  elements.settingsOpen.disabled = true;
  elements.turnMessage.textContent = "채팅방에서 로그인한 뒤 다시 열어주세요.";
  setInputState({ open: false, canSubmit: false });
  setLoading("", false);
}

async function touchPresence() {
  if (!currentUser || document.visibilityState !== "visible") return;
  try {
    await setDoc(doc(db, "presence", currentUser.uid), {
      name: localStorage.getItem("chat_nickname") || currentUser.displayName || "플레이어",
      lastSeen: serverTimestamp(),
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
    renderPlayers();
  }, () => {});
}

function listenToRoom() {
  roomUnsubscribe?.();
  roomUnsubscribe = onSnapshot(roomRef, { includeMetadataChanges: true }, (snapshot) => {
    if (!snapshot.exists()) return;
    const previous = currentRoom;
    currentRoom = snapshot.data();
    if (currentRoom.status === "playing") {
      myReady = false;
      // 판이 바뀌면 지난 판에 쓰다 만 글자를 지운다.
      if (previous && previous.roundNumber !== currentRoom.roundNumber) elements.wordInput.value = "";
    }
    if (previous?.turnSequence !== currentRoom.turnSequence) nextTimeoutClaimAt = 0;
    // 결과는 결과 화면이 알려주므로 지난 안내 문구는 치운다.
    if (previous && previous.status !== currentRoom.status) showFeedback("");
    setBanner(snapshot.metadata.fromCache && !navigator.onLine ? "인터넷 연결을 기다리고 있어요. 연결되면 최신 게임 상태로 맞춰집니다." : "");
    renderRoom();
    setLoading("", false);
  }, (error) => {
    console.error("room listener failed", error);
    setBanner("게임 상태를 불러오지 못했어요. 새로고침하거나 채팅방 로그인을 확인해주세요.");
    setLoading("", false);
  });
}

async function joinRoom() {
  setLoading("둘만의 게임방에 입장하는 중...");
  const displayName = localStorage.getItem("chat_nickname") || currentUser.displayName || "플레이어";
  await callables.join({ displayName });
  listenToRoom();
  startPresence();
  void syncClock();
}

async function enterRoom() {
  try { await joinRoom(); }
  catch (error) {
    console.error("game join failed", error);
    setLoading("", false);
    setBanner(userMessage(error, "게임방에 입장하지 못했어요. 채팅방 로그인을 확인해주세요."));
    elements.controlTitle.textContent = "게임방에 들어가지 못했어요";
    elements.controlCopy.textContent = userMessage(error);
    configurePrimary({ label: "다시 시도", enabled: true });
    elements.primaryAction.onclick = () => { elements.primaryAction.onclick = null; void enterRoom(); };
  }
}

function readyPayload(ready) {
  const isHost = currentRoom.hostUid === currentUser?.uid;
  return isHost ? { ready, settings: readSavedSettings() } : { ready };
}

async function setReady(ready) {
  if (!currentRoom || currentRoom.status === "playing" || currentRoom.players?.length !== 2 || actionPending) return;
  myReady = ready;
  actionPending = true;
  renderRoom();
  // 버튼을 누른 순간에 포커스를 줘야 iOS에서도 키보드가 열린다.
  if (ready) focusInput();
  try {
    await callables.start(readyPayload(ready));
  } catch (error) {
    myReady = !ready;
    showFeedback(userMessage(error), true, 4200);
  } finally {
    actionPending = false;
    renderRoom();
  }
}

function beatReady() {
  if (!myReady || actionPending || document.visibilityState !== "visible" || currentRoom?.status === "playing") return;
  callables.start(readyPayload(true)).catch((error) => console.warn("ready beat failed", error));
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
    const { data } = await callables.submit({ word, turnSequence: currentRoom.turnSequence });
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
  const sequence = currentRoom.turnSequence;
  nextTimeoutClaimAt = Infinity;
  let retryAfterMs = 1_000;
  try {
    const { data } = await callables.timeout({});
    retryAfterMs = Math.max(250, Number(data?.retryAfterMs) || retryAfterMs);
  } catch (error) {
    console.warn("timeout claim failed", error);
  }
  if (currentRoom?.turnSequence === sequence) nextTimeoutClaimAt = Date.now() + retryAfterMs;
}

async function forfeitRound() {
  if (!currentRoom || currentRoom.status !== "playing" || actionPending) return;
  if (!window.confirm("이번 판을 포기할까요? 상대방의 승리로 끝납니다.")) return;
  actionPending = true;
  renderRoom();
  try { await callables.forfeit({}); }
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
  const canEdit = currentRoom?.hostUid === currentUser?.uid && currentRoom?.status !== "playing";
  const source = canEdit ? readSavedSettings() : parseSettings(currentRoom?.settings);
  fillSettingsForm(source);
  elements.settingsForm.querySelectorAll("select,input").forEach((control) => { control.disabled = !canEdit; });
  const saveButton = elements.settingsForm.querySelector('button[type="submit"]');
  saveButton.textContent = canEdit ? "설정 저장" : "확인";
  elements.settingsDialog.showModal();
});
elements.settingsClose.addEventListener("click", () => elements.settingsDialog.close());
elements.speedUpEnabled.addEventListener("change", () => { elements.speedUpFields.hidden = !elements.speedUpEnabled.checked; });
elements.settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (currentRoom?.hostUid === currentUser?.uid && currentRoom?.status !== "playing") {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(readSettingsForm()));
    showFeedback("다음 게임부터 적용해요.", false, 2200);
    beatReady();
  }
  elements.settingsDialog.close();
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
  if (currentRoom && currentRoom.status !== "playing") renderRoom();
}, READY_BEAT_MS);

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  elements.settingsOpen.disabled = !user;
  if (!user) {
    roomUnsubscribe?.();
    presenceUnsubscribe?.();
    clearInterval(presenceTimer);
    renderLoggedOut();
    return;
  }
  await enterRoom();
});

setWordDisplay("");
fillSettingsForm(readSavedSettings());
requestAnimationFrame(timerLoop);
