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
import { setGameActivity } from "../../scripts/game-presence.js";
import { buzz, isSoundOn, letterGap, slamWord, tick, toggleSound, unlockSound } from "./effects.js";
import { clearRobot, fireEyes, isDoomed, placeRobot, robotIcon, setDoom } from "./doom.js";
import { attack, heal, revive, speak, strike } from "./battle.js";
import { CHARACTERS, faceSvg, setFace } from "./characters.js";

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
};
const SETTINGS_KEY = "kkungkungtta_settings";
const PRESENCE_FRESH_MS = 70_000;
// 서버의 READY_FRESH_MS(45초)보다 충분히 짧게 신호를 보낸다.
const READY_BEAT_MS = 15_000;
const READY_FRESH_MS = 45_000;
// 서버의 ROOM_ALIVE_MS와 같아야 한다.
const ROOM_ALIVE_MS = 10 * 60 * 1000;
const BOT_UID = "bot";
const CHARACTER_KEY = "kkungkungtta_character";
const COOP_LIVES = 3;
// 대기 화면에 보여줄 한 사람 몫의 체력. functions/coop.js와 같아야 한다.
const BOSS_HP = { easy: 1200, normal: 2000, hard: 2400, endless: 1000 };
const BOSS_LEVELS = { easy: "쉬움", normal: "보통", hard: "어려움", endless: "무한" };
// 캐릭터 말풍선이 떠 있는 시간
const SAY_MS = 10_000;
// 관전 채팅에서 사람마다 남겨두는 말의 수
const CHAT_KEEP = 8;

const elements = {
  shell: document.getElementById("app-shell"),
  soundButton: document.getElementById("sound-button"),
  effects: document.getElementById("effects"),
  rankingButton: document.getElementById("ranking-button"),
  rankingScreen: document.getElementById("ranking-screen"),
  rankingList: document.getElementById("ranking-list"),
  resultScore: document.getElementById("result-score"),
  typePicker: document.getElementById("type-picker"),
  typeField: document.getElementById("type-field"),
  gameType: document.getElementById("game-type"),
  mixedField: document.getElementById("mixed-field"),
  allowRetry: document.getElementById("allow-retry"),
  allowMixed: document.getElementById("allow-mixed"),
  characterButton: document.getElementById("character-button"),
  characterFace: document.getElementById("character-face"),
  characterDialog: document.getElementById("character-dialog"),
  characterList: document.getElementById("character-list"),
  battle: document.getElementById("battle"),
  bossRobot: document.getElementById("boss-robot"),
  bossField: document.getElementById("boss-field"),
  bossLevel: document.getElementById("boss-level"),
  bossName: document.getElementById("boss-name"),
  bossBar: document.querySelector(".boss-bar"),
  hpFill: document.getElementById("hp-fill"),
  hpValue: document.getElementById("hp-value"),
  turnOrder: document.getElementById("turn-order"),
  heroes: [document.getElementById("hero-0"), document.getElementById("hero-1")],
  botPicker: document.getElementById("bot-picker"),
  setupRobot: document.getElementById("setup-robot"),
  gameRobot: document.getElementById("game-robot"),
  resultRobot: document.getElementById("result-robot"),
  botField: document.getElementById("bot-field"),
  botLevel: document.getElementById("bot-level"),
  backButton: document.getElementById("back-button"),
  titleScreen: document.getElementById("title-screen"),
  titleWord: document.getElementById("title-word"),
  titleNotice: document.getElementById("title-notice"),
  watchButton: document.getElementById("watch-button"),
  chat: document.getElementById("chat"),
  chatWho: document.getElementById("chat-who"),
  chatList: document.getElementById("chat-list"),
  chatForm: document.getElementById("chat-form"),
  chatInput: document.getElementById("chat-input"),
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
  missed: document.getElementById("missed"),
  resultCopy: document.getElementById("result-copy"),
  loading: document.getElementById("loading"),
  loadingMessage: document.getElementById("loading-message"),
  appStatus: document.getElementById("app-status"),
  banner: document.getElementById("connection-banner"),
  settingsOpen: document.getElementById("settings-open"),
  confirmDialog: document.getElementById("confirm-dialog"),
  confirmText: document.getElementById("confirm-text"),
  confirmYes: document.getElementById("confirm-yes"),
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
// title: 첫 화면, ranking: 기록, setup: 방 설정, room: 대기와 게임
let screen = "title";
// solo: 혼자하기, duo: 같이하기, watch: 다른 사람의 혼자하기 관전
let mode = "duo";
let watchUid = null;
let chatKey = "";
let currentRoom = null;
let duoRoom = null;
let entering = false;
let insideRoom = false;
// 입장 응답보다 오래된 방 상태는 무시한다.
let minRoomStampMs = 0;
let soloUnsubscribe = null;
// 설정 첫 화면에서 고른 난이도나 게임 방식. 고르기 전에는 비어 있다.
let picked = "";
let myCharacter = readCharacter();
// 단어를 낸 사람의 얼굴은 글자가 다 찍힐 때까지 자리를 지킨다.
let speakerUid = null;
let speakerUntil = 0;
let speakerKey = "";
let myTurnSince = 0;
// 마지막으로 연출한 협동전 장면과, 마지막 일격을 보여주는 동안의 시각
let battleKey = null;
let finaleUntil = 0;
let hpTimer = null;
let wasPausing = false;
// 무한 모드에서 초인공지능이 쓰러져 있는 동안
let bossDownFrom = 0;
let bossDownUntil = 0;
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
let wordKey = "";
let rankingUnsubscribe = null;
let rankingBoards = null;
let rankingBot = "hard";
let feedbackTimer = null;

function readCharacter() {
  const saved = localStorage.getItem(CHARACTER_KEY);
  return CHARACTERS[saved] ? saved : "cat";
}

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
    allowMixed: value?.allowMixed !== false,
    allowRetry: value?.allowRetry !== false,
    gameType: value?.gameType === "coop" ? "coop" : "versus",
    bossLevel: BOSS_LEVELS[value?.bossLevel] ? value.bossLevel : "normal",
    botLevel: value?.botLevel === "easy" ? "easy" : "hard",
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
    allowMixed: elements.allowMixed.checked,
    allowRetry: elements.allowRetry.checked,
    bossLevel: elements.bossLevel.value,
    // 혼자하기의 보스전은 혼자 하는 협동전이다.
    gameType: mode === "solo" ? elements.botLevel.value : elements.gameType.value,
    botLevel: elements.botLevel.value,
    speedUpEnabled: elements.speedUpEnabled.checked,
    speedUpEvery: elements.speedUpEvery.value,
    speedUpSeconds: elements.speedUpSeconds.value,
    minTurnSeconds: elements.minTurnSeconds.value,
  });
}

// 난이도는 초인공지능의 체력을 깎는 방식일 때만 고른다.
function syncBossField() {
  elements.bossField.hidden = (mode === "solo" ? elements.botLevel : elements.gameType).value !== "coop";
}

function fillSettingsForm(settingsInput) {
  const settings = parseSettings(settingsInput);
  elements.wordLength.value = String(settings.wordLength);
  elements.baseTurnSeconds.value = String(settings.baseTurnSeconds);
  elements.allowProperNouns.checked = settings.allowProperNouns;
  elements.botLevel.value = settings.gameType === "coop" ? "coop" : settings.botLevel;
  elements.botField.hidden = mode !== "solo";
  elements.allowMixed.checked = settings.allowMixed;
  elements.allowRetry.checked = settings.allowRetry;
  elements.bossLevel.value = settings.bossLevel;
  elements.mixedField.hidden = !settings.allowProperNouns;
  elements.gameType.value = settings.gameType;
  elements.typeField.hidden = mode !== "duo";
  syncBossField();
  elements.speedUpEnabled.checked = settings.speedUpEnabled;
  elements.speedUpEvery.value = String(settings.speedUpEvery);
  elements.speedUpSeconds.value = String(settings.speedUpSeconds);
  elements.minTurnSeconds.value = String(settings.minTurnSeconds);
  elements.speedUpFields.hidden = !settings.speedUpEnabled;
}

// 제목 아래에 지금 방의 실제 설정을 보여준다. 예: 3글자 · 12초→5초 · 고유명사 O
function formatRules(settingsInput) {
  const settings = parseSettings(settingsInput);
  const length = settings.wordLength === 0 ? "글자\u00a0수\u00a0자유" : `${settings.wordLength}글자`;
  const shrinks = settings.speedUpEnabled && settings.minTurnSeconds < settings.baseTurnSeconds;
  const time = shrinks ? `${settings.baseTurnSeconds}초→${settings.minTurnSeconds}초` : `${settings.baseTurnSeconds}초`;
  // 영어와 숫자가 든 단어는 고유명사 목록에만 있다.
  const mixed = settings.allowProperNouns ? ` · 영숫자\u00a0${settings.allowMixed ? "O" : "X"}` : "";
  const boss = settings.gameType === "coop" ? `${BOSS_LEVELS[settings.bossLevel]} · ` : "";
  return `${boss}${length} · ${time} · 고유명사\u00a0${settings.allowProperNouns ? "O" : "X"}${mixed}${settings.allowRetry ? "" : " · 재입력\u00a0X"}`;
}

function toMillis(value) {
  if (typeof value?.toMillis === "function") return value.toMillis();
  return Number(value || 0);
}

function isCoop(room = currentRoom) {
  return parseSettings(room?.settings).gameType === "coop";
}

// 협동전에서 단어가 끊긴 장면을 보여주는 중인지
function isPausing(room) {
  return room?.status === "playing" && ["miss", "stuck", "stage"].includes(room.lastResult?.kind)
    && serverNow() < Number(room.turnStartsAtMs || 0);
}

// 마지막 일격은 결과 화면보다 먼저 보여준다.
function viewStatus(room) {
  return room.status === "ended" && performance.now() < finaleUntil ? "playing" : room.status;
}

function playerFor(uid) {
  if (uid === BOT_UID && isCoop()) return { uid, name: "초인공지능" };
  return currentRoom?.players?.find((player) => player.uid === uid) || null;
}

// 화면의 주인공. 관전할 때는 플레이하는 사람이다.
function viewUid() {
  return mode === "watch" ? watchUid : currentUser?.uid;
}

function myPlayer(room) {
  return room?.players?.find((player) => player.uid === viewUid() && !player.left) || null;
}

function partnerOf(room) {
  return room?.players?.find((player) => player.uid !== viewUid()) || null;
}

function lastSeenInRoom(player) {
  return Math.max(Number(player?.joinedAtMs) || 0, toMillis(presenceByUid.get(player?.uid)?.gameSeen));
}

function isFresh(presence, field) {
  return serverNow() - toMillis(presence?.[field]) < PRESENCE_FRESH_MS;
}

// 혼자하기 중이라 구경할 수 있는 사람
function soloPlayer() {
  const found = [...presenceByUid].find(([uid, presence]) => uid !== currentUser?.uid && isFresh(presence, "soloSeen"));
  return found ? { uid: found[0], name: found[1].name || "상대방" } : null;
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

function formatPoints(points) {
  return `${(Number(points) || 0).toLocaleString()}점`;
}

function isHardBot(uid) {
  return uid === BOT_UID && (isCoop() || parseSettings(currentRoom?.settings).botLevel === "hard");
}

function characterOf(uid) {
  return uid === BOT_UID ? "bot" : playerFor(uid)?.character || "cat";
}

// 가운데 자리에는 지금 차례인 사람의 캐릭터가 선다.
function renderTurnFace(room) {
  const speaking = performance.now() < speakerUntil;
  const uid = room.status === "playing"
    ? (speaking ? speakerUid : room.turnUid)
    : mode === "duo" ? currentUser.uid : BOT_UID;
  if (isHardBot(uid)) {
    setFace(elements.gameRobot, "");
    placeRobot(elements.gameRobot, room.status === "playing" && room.turnUid === BOT_UID ? "think" : "idle");
  } else {
    clearRobot(elements.gameRobot);
    setFace(elements.gameRobot, characterOf(uid));
  }
}

function sayingOf(uid) {
  const say = presenceByUid.get(uid)?.gameSay;
  const age = serverNow() - Number(say?.atMs || 0);
  return say?.text && age < SAY_MS ? String(say.text).slice(0, 20) : "";
}

function renderBubble(bubble, room, player) {
  const text = mode === "duo" && viewStatus(room) === "playing" && player ? sayingOf(player.uid) : "";
  bubble.textContent = text;
  bubble.hidden = !text;
  // 내 차례에는 상대가 띄운 글자를 그대로 낼 수 있다.
  bubble.disabled = !(player && player.uid !== currentUser.uid && room.turnUid === currentUser.uid);
}

let shownMaxHp = 0;
// 이미 찍는 연출을 한 단어. 틀린 단어를 보여준 뒤 되돌아올 때 다시 찍지 않는다.
let slammedTurn = "";
let slipKey = 0;
let slipUntil = 0;
function setHp(hp, maxHp, delay = 0) {
  clearTimeout(hpTimer);
  hpTimer = setTimeout(() => {
    shownMaxHp = maxHp;
    elements.hpValue.textContent = `${hp.toLocaleString()} / ${maxHp.toLocaleString()}`;
    elements.hpFill.style.width = `${(hp / Math.max(maxHp, hp, 1)) * 100}%`;
    elements.battle.classList.toggle("overcharged", hp > maxHp);
    elements.battle.classList.toggle("critical", hp < maxHp * 0.25);
  }, delay);
}

// 협동전 화면의 왼쪽은 늘 나, 오른쪽은 상대다.
function battleTeam(room) {
  return [myPlayer(room), mode === "duo" ? partnerOf(room) : null];
}

function heroOf(uid) {
  return elements.heroes[uid === viewUid() ? 0 : 1];
}

function renderBattle(room) {
  const playing = room.status !== "waiting" && Boolean(room.coop);
  elements.battle.classList.toggle("alone", mode !== "duo");
  const myTurn = room.turnUid === currentUser.uid;
  battleTeam(room).forEach((player, index) => {
    const hero = elements.heroes[index];
    const lives = playing && player ? Number(room.coop.lives?.[player.uid]) || 0 : COOP_LIVES;
    const active = playing && Boolean(player) && room.turnUid === player.uid;
    hero.classList.toggle("active", active);
    hero.classList.toggle("fallen", lives <= 0);
    setFace(hero.querySelector(".hero-face"), player && !player.left ? characterOf(player.uid) : "");
    hero.querySelector(".hero-name").textContent = player?.name || "?";
    const hearts = hero.querySelector(".hearts");
    let note = "";
    if (!playing && player) note = player.left ? "나갔어요" : isReady(room, player.uid) ? "시작 눌렀어요" : "";
    const key = note || `lives${lives}`;
    if (hearts.dataset.key !== key) {
      hearts.dataset.key = key;
      if (note) hearts.textContent = note;
      else {
        hearts.innerHTML = Array.from({ length: COOP_LIVES }, (_, heart) => (
          `<svg class="${heart < lives ? "" : "lost"}" aria-hidden="true" viewBox="0 0 32 30"><path d="M16 27C3 18 2 10 5 6Q11 0 16 8Q21 0 27 6C30 10 29 18 16 27Z"/></svg>`
        )).join("");
        hearts.setAttribute("aria-label", `목숨 ${lives}개`);
      }
    }
    renderBubble(hero.querySelector(".bubble"), room, player);
  });
  const down = performance.now() > bossDownFrom && performance.now() < bossDownUntil;
  placeRobot(elements.bossRobot, down ? "dead" : room.turnUid === BOT_UID && !isPausing(room) ? "think" : "idle");

  const order = [...room.players.map((player) => player.uid).filter((uid) => uid !== BOT_UID), BOT_UID];
  const orderKey = order.map((uid) => `${uid}${characterOf(uid)}${uid === BOT_UID || !playing || room.coop.lives?.[uid] > 0}`).join();
  if (elements.turnOrder.dataset.key !== orderKey) {
    elements.turnOrder.dataset.key = orderKey;
    elements.turnOrder.innerHTML = order.map((uid) => (
      `<span data-uid="${uid === BOT_UID ? "bot" : uid === currentUser.uid ? "me" : "partner"}" class="${uid !== BOT_UID && playing && !(room.coop.lives?.[uid] > 0) ? "out" : ""}">${uid === BOT_UID ? robotIcon() : faceSvg(characterOf(uid))}</span>`
    )).join('<i aria-hidden="true">›</i>');
  }
  const turn = !playing ? "" : room.turnUid === BOT_UID ? "bot" : myTurn ? "me" : room.turnUid ? "partner" : "";
  elements.turnOrder.querySelectorAll("span").forEach((face) => face.classList.toggle("now", face.dataset.uid === turn));
  playBattle(room);
}

// 새로 벌어진 장면을 한 번만 연출한다.
function playBattle(room) {
  if (!room.coop) {
    const level = parseSettings(room.settings).bossLevel;
    const full = BOSS_HP[level] * (mode === "duo" ? 2 : 1);
    setHp(full, full);
    elements.bossName.textContent = "초인공지능";
    return;
  }
  const { hp, maxHp, level, stage } = room.coop;
  const event = room.lastResult || {};
  const bossName = level === "endless" ? `초인공지능 ${stage}단계` : "초인공지능";
  const key = `${event.kind}${event.atMs}`;
  if (key === battleKey) return;
  const arrived = battleKey === null;
  battleKey = key;
  if (event.kind !== "stage" || arrived) elements.bossName.textContent = bossName;
  if (arrived || event.kind === "start") { setHp(hp, maxHp); return; }
  const letters = Array.from(event.word || "").length;
  const stamped = letterGap(letters || 1) * letters + 180;
  if (event.kind === "accepted" && event.uid === BOT_UID) {
    heal({ bar: elements.bossBar, layer: elements.effects, amount: event.points, delay: stamped });
    setHp(hp, maxHp, stamped);
  } else if (["accepted", "stuck", "stage"].includes(event.kind)) {
    const stuck = event.kind === "stuck" || event.stuck === true;
    const hit = attack({
      word: elements.wordDisplay,
      hero: heroOf(event.uid).querySelector(".face"),
      character: characterOf(event.uid),
      boss: elements.bossRobot,
      layer: elements.effects,
      shell: elements.shell,
      damage: event.points,
      critical: stuck,
      delay: stuck ? 250 : stamped,
    });
    if (event.kind === "stage") {
      // 쓰러뜨린 뒤 더 강해져서 되살아난다.
      setHp(0, shownMaxHp || maxHp, hit);
      bossDownFrom = performance.now() + hit;
      bossDownUntil = bossDownFrom + 1_100;
      setTimeout(renderRoom, hit + 10);
      setTimeout(() => {
        renderRoom();
        if (battleKey !== key) return;
        elements.bossName.textContent = bossName;
        setHp(hp, maxHp);
        revive({ boss: elements.bossRobot, layer: elements.effects, shell: elements.shell, text: `${stage}단계` });
      }, hit + 1_120);
    } else setHp(hp, maxHp, hit);
  } else if (event.kind === "miss") {
    strike({ hero: heroOf(event.uid).querySelector(".hero-face"), layer: elements.effects, shell: elements.shell, delay: stamped });
  }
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
    state.classList.toggle("score", currentRoom?.status === "playing");
    name.textContent = player?.name || "?";
    renderBubble(card.querySelector(".bubble"), currentRoom || {}, player);
    setFace(document.getElementById(`player-face-${index}`), ...(!player ? [""] : isHardBot(player.uid) ? ["robot", robotIcon()] : [characterOf(player.uid)]));
    if (!player) state.textContent = "기다리는 중";
    else if (player.left) state.textContent = "나갔어요";
    else if (currentRoom.status === "playing") state.textContent = formatPoints(currentRoom.scores?.[player.uid]);
    else if (currentRoom.status !== "playing" && isReady(currentRoom, player.uid)) state.textContent = "시작 눌렀어요";
    else state.textContent = isOnline(player.uid) ? "접속 중" : "자리 비움";
  }
}

const CROSS_SVG = '<svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M2 4C30 24 68 70 98 96M97 2C70 24 32 70 3 97"/></svg>';
const MARK_SVG = {
  right: '<svg role="img" aria-label="맞음" viewBox="0 0 32 32"><path d="M21 5C10 2 3 10 5 19C8 30 26 30 28 17C29 9 22 4 14 5"/></svg>',
  wrong: '<svg role="img" aria-label="틀림" viewBox="0 0 32 32"><path d="M5 6L27 27M27 5L6 27"/></svg>',
};

function speakerFace() {
  return isCoop() ? heroOf(speakerUid).querySelector(".face") : elements.gameRobot.querySelector(".face");
}

// 받아쓰기 칸에 한 글자씩 쓴다. mode: next(이어갈 글자 강조), count(카운트다운), wrong(크게 X표), empty(빈 칸)
// 같은 단어를 다시 그리지 않으므로 연출은 단어가 바뀔 때 한 번만 나온다.
function setWordDisplay(word, wordMode, { key = "", slam = false, points = 0, byBot = false } = {}) {
  const nextKey = `${wordMode}|${word}|${key}`;
  if (nextKey === wordKey) return;
  wordKey = nextKey;
  const chars = Array.from(word);
  elements.wordDisplay.textContent = "";
  elements.wordDisplay.className = `word ${wordMode}${wordMode === "next" && !slam ? " quiet" : ""}`;
  elements.wordDisplay.style.setProperty("--n", String(chars.length));
  elements.wordDisplay.style.setProperty("--cross-delay", `${letterGap(chars.length) * chars.length + 90}ms`);
  chars.forEach((char, index) => {
    const cell = document.createElement("span");
    const letter = document.createElement("i");
    letter.textContent = char.trim();
    cell.appendChild(letter);
    if (wordMode === "next" && index === chars.length - 1) cell.className = "next";
    elements.wordDisplay.appendChild(cell);
  });
  if (wordMode === "wrong") elements.wordDisplay.insertAdjacentHTML("beforeend", CROSS_SVG);
  if (slam) {
    slamWord({ word: elements.wordDisplay, layer: elements.effects, shell: elements.shell, points, wrong: wordMode === "wrong" });
    if (byBot && isDoomed()) fireEyes(elements.wordDisplay, elements.effects);
    else if (wordMode === "next") speak(speakerFace(), chars.length);
  }
}

function renderHistory(room, wrongEntry = "") {
  const words = room?.usedWords || [];
  const points = room?.wordPoints || [];
  const key = JSON.stringify([words, wrongEntry]);
  if (key === historyKey) return;
  historyKey = key;
  elements.history.textContent = "";
  const entries = words.map((text, index) => ({
    text,
    mark: "right",
    // 협동전에서는 음수가 우리가 준 피해다.
    note: points[index] ? `${points[index] > 0 ? "+" : "-"}${Math.abs(points[index]).toLocaleString()}` : "제시어",
  }));
  if (wrongEntry) entries.push({ text: wrongEntry, mark: "wrong", note: "" });
  entries.forEach(({ text, mark, note }, index) => {
    const row = document.createElement("li");
    row.className = mark;
    const number = document.createElement("b");
    number.textContent = `${index + 1}.`;
    const label = document.createElement("span");
    label.textContent = text;
    const tag = document.createElement("em");
    tag.textContent = note;
    row.append(number, label, tag);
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
function setInputState({ open, canSubmit, talking = false }) {
  elements.answerForm.hidden = !open;
  elements.wordInput.disabled = !open;
  elements.submitButton.disabled = !canSubmit || submitting || actionPending;
  elements.submitButton.textContent = submitting ? "판정 중" : talking ? "말하기" : "외치기";
}

function focusInput() {
  // 채팅을 쓰던 글자가 답으로 나가지 않게 한다.
  if (document.activeElement === elements.chatInput) return;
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
  if (mode === "watch") {
    elements.forfeitButton.hidden = true;
    elements.settingsOpen.hidden = true;
    elements.controlTitle.textContent = "";
    configurePrimary({ label: "게임 시작", visible: false });
    return;
  }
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
  return missSentence({ uid: room.loserUid, code: room.endReason });
}

function missSentence({ uid, code }) {
  const name = playerFor(uid)?.name || "상대방";
  return {
    timeout: `${name}님이 시간 안에 못 썼어요`,
    invalid_chars: `${name}님이 쓸 수 없는 글자를 썼어요`,
    wrong_length: `${name}님이 글자 수를 틀렸어요`,
    wrong_start: `${name}님이 이어지지 않는 단어를 썼어요`,
    already_used: `${name}님이 이미 나온 단어를 썼어요`,
    not_in_dictionary: `${name}님이 사전에 없는 단어를 썼어요`,
    one_shot: `${name}님이 한방단어를 썼어요`,
    forfeit: `${name}님이 이번 판을 포기했어요`,
    word_limit: "단어 1,000개를 모두 이었어요",
    mixed_off: `${name}님이 영어나 숫자를 썼어요`,
    hp_zero: "초인공지능을 쓰러뜨렸어요",
  }[code] || "이번 판이 끝났어요";
}

function renderWaiting(room) {
  elements.roundChip.textContent = "";
  if (isCoop(room)) renderBattle(room);
  setWordDisplay(" ".repeat(parseSettings(room.settings).wordLength || 3), "empty");
  renderHistory(null);
  setInputState({ open: myReady, canSubmit: false });
  elements.turnMessage.textContent = "";
  renderStartControls(room);
}

function renderPlaying(room) {
  const myTurn = room.turnUid === currentUser?.uid;
  const turnPlayer = playerFor(room.turnUid);
  elements.roundChip.textContent = `${room.turnNumber || 1}턴`;
  const countdown = countdownRemaining(room);
  const event = room.lastResult || {};
  const coop = isCoop(room);
  const pausing = isPausing(room);
  const finale = room.status === "ended";
  // 제시어는 아무도 낸 단어가 아니므로 조용히 나타난다.
  const isPrompt = !room.wordPoints?.at(-1);
  const wordTurn = `${room.roundNumber}-${room.usedWords?.length}`;
  const fresh = !isPrompt && !pausing && countdown <= 0 && event.kind === "accepted" && speakerKey !== wordTurn;
  if (fresh) {
    speakerKey = wordTurn;
    speakerUid = event.uid;
    const holdMs = letterGap(room.lastWord.length) * room.lastWord.length + 420;
    speakerUntil = performance.now() + holdMs;
    setTimeout(renderRoom, holdMs + 20);
  }
  const slip = room.slip?.turnSequence === room.turnSequence && !finale ? room.slip : null;
  if (slip && slip.atMs !== slipKey) {
    slipKey = slip.atMs;
    // 도중에 들어온 화면에는 지나간 오답을 보여주지 않는다.
    if (serverNow() - slip.atMs < 3_000) {
      const holdMs = letterGap(slip.word.length) * slip.word.length + 700;
      slipUntil = performance.now() + holdMs;
      setTimeout(renderRoom, holdMs + 20);
    }
  }
  const slipping = Boolean(slip) && performance.now() < slipUntil;
  if (!coop) renderTurnFace(room);
  if (countdown > 0) setWordDisplay(String(Math.min(3, Math.ceil(countdown / 1000))), "count");
  else if (slipping) setWordDisplay(slip.word, "wrong", { key: `slip${slip.atMs}`, slam: true, points: slip.points });
  else if (pausing && event.kind === "miss") {
    setWordDisplay(event.word || failureLabel(event.code), "wrong", { key: room.turnSequence, slam: true });
  } else if ((pausing || finale) && (event.kind === "stuck" || event.stuck)) setWordDisplay(event.word, "plain", { key: "stuck" });
  else if (pausing) {
    speakerUid = event.uid;
    setWordDisplay(event.word, "next", { key: `stage${room.turnSequence}`, slam: true });
  }
  else {
    setWordDisplay(room.lastWord || "", "next", {
      key: wordTurn,
      slam: !isPrompt && slammedTurn !== wordTurn,
      // 협동전의 숫자는 초인공지능이 맞을 때 뜬다.
      points: coop ? 0 : room.wordPoints?.at(-1),
      byBot: event.uid === BOT_UID,
    });
    slammedTurn = wordTurn;
  }
  if (coop) renderBattle(room);
  renderHistory(countdown > 0 ? null : pausing ? { ...room, usedWords: room.usedWords.slice(0, -1) } : room);
  const starts = room.allowedStarts || [];
  const hint = starts.length > 1 ? ` · ${starts[0]} 또는 ${withDirectionParticle(starts[1])} 시작` : "";
  const whose = finale ? "" : myTurn ? "내 차례" : `${turnPlayer?.name || "상대방"}님 차례`;
  const turnName = `${turnPlayer?.name || "상대방"}님`;
  if (countdown > 0) elements.turnMessage.textContent = `곧 시작! 첫 순서는 ${myTurn ? "나" : turnName}`;
  else if (pausing) elements.turnMessage.textContent = event.kind === "miss" ? missSentence(event)
    : event.kind === "stage" ? `${room.coop.stage - 1}단계를 쓰러뜨렸어요!` : "초인공지능이 막혔어요!";
  else if (slipping && !myTurn) elements.turnMessage.textContent = missSentence(slip);
  else elements.turnMessage.textContent = `${isPrompt ? "제시어 · " : ""}${whose}${finale ? "" : hint}`;
  const talking = mode === "duo" && !myTurn && !finale;
  setInputState({ open: mode !== "watch", talking, canSubmit: talking || (myTurn && countdown <= 0 && !pausing) });
  if (myTurn && focusedSequence !== room.turnSequence) {
    focusedSequence = room.turnSequence;
    myTurnSince = performance.now();
    focusInput();
  }
  elements.controlTitle.textContent = "";
  configurePrimary({ label: "게임 시작", visible: false });
  elements.settingsOpen.hidden = true;
  elements.forfeitButton.hidden = mode === "watch";
  elements.forfeitButton.disabled = actionPending;
}

function renderEnded(room) {
  const winner = playerFor(room.winnerUid);
  const myPoints = formatPoints(room.scores?.[viewUid()]);
  setWordDisplay(room.failureWord || room.lastWord || "   ", room.failureWord ? "wrong" : "plain", {
    key: room.turnSequence,
    slam: Boolean(room.failureWord),
  });
  renderHistory(room, room.failureWord || failureLabel(room.endReason));
  setInputState({ open: myReady, canSubmit: false });
  elements.resultCopy.textContent = failureSentence(room);
  if (isCoop(room)) {
    elements.resultTitle.textContent = room.endReason === "hp_zero" ? "승리!" : room.coop?.level === "endless" ? `${room.coop.stage}단계!`
      : room.endReason === "word_limit" ? "무승부!" : "패배…";
    elements.resultScore.textContent = room.players
      .filter((player) => player.uid !== BOT_UID)
      .map((player) => `${player.name} 피해 ${(room.scores?.[player.uid] || 0).toLocaleString()}`).join(" · ")
      + (room.soloRank ? ` · 무한 랭킹 ${room.soloRank}위` : "");
  } else if (mode !== "duo") {
    elements.resultTitle.textContent = `${myPoints}!`;
    elements.resultScore.textContent = room.soloRank ? `${partnerOf(room)?.name} 랭킹 ${room.soloRank}위` : "";
  } else {
    elements.resultTitle.textContent = room.winnerUid ? `${winner?.name || "플레이어"} 승리!` : "무승부!";
    elements.resultScore.textContent = room.players
      .map((player) => `${player.name} ${formatPoints(room.scores?.[player.uid])}`).join(" : ");
  }
  elements.turnMessage.textContent = "";
  renderStartControls(room);
}

// 판이 끝나면 마지막 단어에 이을 수 있었던 단어를 알려준다.
function renderMissed(room) {
  const missed = room?.missed;
  elements.missed.hidden = !missed;
  elements.missed.textContent = "";
  if (!missed) return;
  const { starts, count, words } = missed;
  const strong = (text) => Object.assign(document.createElement("b"), { textContent: text });
  const title = document.createElement("p");
  starts.forEach((start, index) => title.append(index ? " 또는 " : "", strong(start)));
  const particle = withDirectionParticle(starts.at(-1)).slice(1);
  title.append(`${particle} ${!count ? "시작하는 단어는 없었어요" : count <= words.length ? `${count}개뿐이었어요` : "이런 단어가 있었어요"}`);
  elements.missed.append(title);
  if (words.length) {
    const list = document.createElement("ul");
    list.dataset.long = String(words.some((word) => word.length > 4));
    words.forEach((word) => {
      const item = document.createElement("li");
      item.append(strong(word[0]), word.slice(1));
      list.append(item);
    });
    elements.missed.append(list);
  }
  const rest = count - words.length;
  const note = !count ? (room.loserUid === BOT_UID ? "한방단어로 이겼어요!" : "한방단어에 당했어요!")
    : rest > 0 ? `이 밖에 ${rest.toLocaleString()}개` : "";
  if (note) elements.missed.append(Object.assign(document.createElement("small"), { textContent: note }));
}

// 초인공지능을 상대하는 동안만 폐허 테마를 켠다.
function syncTheme(onPaint) {
  let doom = false;
  if (screen === "setup") {
    doom = picked === "hard" || picked === "coop";
    if (doom) placeRobot(elements.setupRobot, "idle");
  } else if (screen === "room") {
    // 입장하는 동안에는 들어갈 방의 설정을 미리 본다.
    const upcoming = mode === "watch" ? { botLevel: "easy" } : mode === "duo" && waitingPartner() ? duoRoom.settings : readSavedSettings();
    const settings = parseSettings(currentRoom?.settings || upcoming);
    doom = settings.gameType === "coop" || (mode !== "duo" && settings.botLevel === "hard");
    if (doom && currentRoom && viewStatus(currentRoom) === "ended") {
      placeRobot(elements.resultRobot, currentRoom.loserUid === BOT_UID ? "dead" : "win");
    }
  }
  setDoom(doom, elements.effects, onPaint);
}

// 구경하는 사람과 플레이하는 사람의 말을 시간순으로 모은다.
function chatMessages() {
  const since = Number(myPlayer(currentRoom)?.joinedAtMs) || 0;
  return [...presenceByUid].flatMap(([uid, presence]) => (
    presence.gameChat?.room === viewUid()
      ? (presence.gameChat.items || []).map((item) => ({ ...item, uid, name: presence.name || "플레이어" }))
      : []
  )).filter((item) => item.atMs >= since).sort((a, b) => a.atMs - b.atMs);
}

function renderChat() {
  const inRoom = screen === "room" && mode !== "duo" && Boolean(currentRoom);
  const watchers = inRoom
    ? [...presenceByUid].filter(([, presence]) => presence.watching === viewUid() && isFresh(presence, "lastSeen"))
    : [];
  const messages = inRoom ? chatMessages() : [];
  elements.chat.hidden = !(inRoom && (mode === "watch" || watchers.length || messages.length));
  if (elements.chat.hidden) return;
  elements.chatWho.textContent = mode === "watch"
    ? `${myPlayer(currentRoom)?.name}님 구경 중`
    : watchers.length ? `${watchers.map(([, presence]) => presence.name).join(", ")}님이 구경 중` : "";
  const key = messages.map((item) => `${item.uid}${item.atMs}`).join();
  if (key === chatKey) return;
  chatKey = key;
  elements.chatList.textContent = "";
  messages.forEach(({ uid, name, text }) => {
    const row = document.createElement("li");
    row.className = uid === currentUser.uid ? "mine" : "";
    const who = document.createElement("b");
    who.textContent = name;
    row.append(who, String(text));
    elements.chatList.appendChild(row);
  });
  elements.chatList.scrollTop = elements.chatList.scrollHeight;
}

function sendChat(event) {
  event.preventDefault();
  const text = elements.chatInput.value.trim();
  if (!text || !currentRoom) return;
  elements.chatInput.value = "";
  const mine = presenceByUid.get(currentUser.uid)?.gameChat;
  const items = [...(mine?.room === viewUid() ? mine.items || [] : []), { text, atMs: serverNow() }].slice(-CHAT_KEEP);
  setDoc(doc(db, "presence", currentUser.uid), { gameChat: { room: viewUid(), items } }, { merge: true })
    .catch((error) => showFeedback(userMessage(error), true));
}

function renderRoom() {
  if (screen !== "room" || !currentRoom || !currentUser) return;
  syncTheme();
  const settings = parseSettings(currentRoom.settings);
  elements.appStatus.textContent = formatRules(settings);
  elements.wordInput.placeholder = settings.wordLength === 0 ? "한국어 단어" : `${settings.wordLength}글자 단어`;
  const status = viewStatus(currentRoom);
  const coop = isCoop();
  elements.shell.dataset.status = status;
  elements.shell.dataset.game = coop ? "coop" : mode === "duo" ? "duel" : "versus";
  elements.battle.hidden = !coop || status === "ended";
  elements.result.hidden = status !== "ended";
  renderMissed(status === "ended" ? currentRoom : null);
  renderPlayers();
  if (status === "waiting" && !coop) renderTurnFace(currentRoom);
  if (status === "playing") renderPlaying(currentRoom);
  else if (status === "ended") renderEnded(currentRoom);
  else renderWaiting(currentRoom);
  renderChat();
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
  const soloing = currentUser ? soloPlayer() : null;
  elements.watchButton.hidden = !soloing;
  elements.watchButton.textContent = soloing ? `${soloing.name}님 구경하기` : "";
  elements.duoButton.hidden = !currentUser;
  elements.rankingButton.hidden = !currentUser;
  elements.characterButton.hidden = !currentUser;
  elements.duoButton.textContent = partner ? "들어가기" : "같이하기";
  elements.loginAction.hidden = Boolean(currentUser);
}

// 채팅방 상태창에 보여줄, 지금 하고 있는 일
function currentActivity() {
  if (screen === "ranking") return "기록 보는 중";
  if (screen === "setup") return mode === "solo" ? "혼자하기 준비 중" : "방 만드는 중";
  if (screen !== "room") return "";
  if (mode === "watch") return "관람 중";
  if (mode === "solo") return isCoop() ? "혼자 보스전 중" : "혼자하기 중";
  const kind = isCoop() ? "협동전" : "대결";
  if (currentRoom.status === "playing") return `${kind} 중`;
  const partner = partnerOf(currentRoom);
  return partner && !partner.left ? `${kind} 준비 중` : `${kind} 기다리는 중`;
}

function syncActivity() {
  // 방에 들어가는 동안에는 방 상태를 받을 때까지 기다린다.
  if (screen === "room" && !currentRoom) return;
  setGameActivity(currentActivity());
}

function showScreen(next) {
  screen = next;
  elements.shell.dataset.screen = next;
  elements.titleScreen.hidden = next !== "title";
  elements.setupForm.hidden = next !== "setup";
  elements.rankingScreen.hidden = next !== "ranking";
  elements.gameScreen.hidden = next !== "room";
  if (next !== "room") {
    elements.effects.replaceChildren();
    elements.appStatus.textContent = "";
    elements.shell.dataset.status = "waiting";
    elements.shell.dataset.game = "versus";
  }
  syncTheme();
  renderChat();
  renderTitle();
  syncActivity();
}

function resetRoomState() {
  currentRoom = null;
  insideRoom = false;
  myReady = false;
  historyKey = "";
  wordKey = "";
  speakerKey = "";
  speakerUntil = 0;
  slammedTurn = "";
  slipUntil = 0;
  battleKey = null;
  bossDownUntil = 0;
  finaleUntil = 0;
  clearTimeout(hpTimer);
  focusedSequence = null;
  botSequence = null;
  clearTimeout(botTimer);
  soloUnsubscribe?.();
  soloUnsubscribe = null;
  elements.wordInput.value = "";
  elements.chatInput.value = "";
  elements.settingsDialog.close();
  elements.confirmDialog.close();
  showFeedback("");
}

function goToTitle(notice = "") {
  resetRoomState();
  rankingUnsubscribe?.();
  rankingUnsubscribe = null;
  titleNoticeText = notice;
  showScreen("title");
  // 혼자하기나 관전이 끝난 것을 바로 알린다.
  void touchPresence();
}

// 방이 사라지는 등 화면이 스스로 첫 화면으로 돌아갈 때는 쌓아둔 방문 기록도 함께 되돌린다.
function ejectToTitle(notice) {
  goToTitle(notice);
  if (history.state?.kkungkungtta) {
    ignoreNextPop = true;
    history.back();
  }
}

// 혼자하기는 난이도, 같이하기는 게임 방식을 먼저 고른다. 고르기 전에는 나머지 설정을 숨긴다.
function pick(level) {
  picked = level;
  if (level) (mode === "solo" ? elements.botLevel : elements.gameType).value = level;
  [[elements.botPicker, "solo"], [elements.typePicker, "duo"]].forEach(([picker, forMode]) => {
    picker.hidden = mode !== forMode;
    picker.querySelectorAll("button").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.level === level));
    });
  });
  elements.botField.hidden = true;
  elements.typeField.hidden = true;
  syncBossField();
  // 폐허로 바뀔 때는 화면이 다 탄 뒤에 설정을 펼쳐, 밝은 설정 화면이 먼저 보이지 않게 한다.
  syncTheme(() => {
    if (picked !== level) return;
    elements.setupForm.classList.toggle("picking", !level);
    elements.settingsFields.hidden = !level;
    elements.setupSubmit.hidden = !level;
  });
}

function openSetup(nextMode) {
  mode = nextMode;
  elements.setupForm.insertBefore(elements.settingsFields, elements.setupSubmit);
  fillSettingsForm(readSavedSettings());
  pick("");
  elements.setupTitle.textContent = mode === "solo" ? "혼자하기" : "방 만들기";
  elements.setupSubmit.textContent = mode === "solo" ? "게임 시작" : "방 만들기";
  history.pushState({ kkungkungtta: true }, "");
  showScreen("setup");
}

function renderRanking() {
  document.querySelectorAll(".tabs button").forEach((tab) => {
    tab.setAttribute("aria-pressed", String(tab.dataset.bot === rankingBot));
  });
  elements.rankingList.textContent = "";
  const entries = rankingBoards?.[rankingBot] || [];
  if (rankingBoards && !entries.length) {
    const none = document.createElement("li");
    none.className = "none";
    none.textContent = "아직 기록이 없어요";
    elements.rankingList.appendChild(none);
  }
  entries.forEach((entry, index) => {
    const row = document.createElement("li");
    const date = new Date(entry.atMs);
    const parts = {
      b: String(index + 1),
      span: entry.name,
      strong: formatPoints(entry.score),
      small: `${entry.stage ? `${entry.stage}단계 · ` : ""}${formatRules(entry.settings)} · ${date.getMonth() + 1}/${date.getDate()}`,
    };
    Object.entries(parts).forEach(([tag, text]) => {
      const part = document.createElement(tag);
      part.textContent = text;
      row.appendChild(part);
    });
    elements.rankingList.appendChild(row);
  });
}

function openRanking() {
  history.pushState({ kkungkungtta: true }, "");
  showScreen("ranking");
  renderRanking();
  rankingUnsubscribe?.();
  rankingUnsubscribe = onSnapshot(doc(db, "kungkungtta_rooms", "ranking"), (snapshot) => {
    rankingBoards = snapshot.exists() ? snapshot.data().boards || {} : {};
    renderRanking();
  }, (error) => {
    console.error("ranking listener failed", error);
    setBanner("랭킹을 불러오지 못했어요. 새로고침해주세요.");
  });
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
      soloSeen: screen === "room" && mode === "solo" ? serverTimestamp() : null,
      watching: screen === "room" && mode === "watch" ? watchUid : null,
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
    if (screen === "room") {
      renderRoom();
      // 말풍선이 제때 사라지게 한다.
      if (mode === "duo") setTimeout(renderRoom, SAY_MS + 100);
    } else renderTitle();
  }, () => {});
}

function applyRoom(room) {
  if (screen !== "room" || entering) return;
  if (Number(room?.serverNowMs || Infinity) < minRoomStampMs) return;
  if (!myPlayer(room)) {
    if (mode === "watch") ejectToTitle("구경하던 게임이 끝났어요");
    else if (insideRoom) ejectToTitle("방이 닫혔어요");
    return;
  }

  const previous = currentRoom;
  if (room.endReason === "hp_zero" && previous?.status === "playing") {
    finaleUntil = performance.now() + 2_400;
    setTimeout(renderRoom, 2_420);
  }
  currentRoom = room;
  insideRoom = true;
  if (room.status === "playing") {
    myReady = false;
    elements.settingsDialog.close();
    // 판이 바뀌면 지난 판에 쓰다 만 글자를 지운다.
    if (previous && previous.roundNumber !== room.roundNumber) elements.wordInput.value = "";
  }
  if (room.status !== "playing") elements.confirmDialog.close();
  if (previous?.turnSequence !== room.turnSequence) nextTimeoutClaimAt = 0;
  // 결과는 결과 화면이 알려주므로 지난 안내 문구는 치운다.
  if (previous && previous.status !== room.status) showFeedback("");
  else if (previous && mode === "duo" && room.hostUid !== currentUser.uid && formatRules(previous.settings) !== formatRules(room.settings)) {
    showFeedback("방장이 설정을 바꿨어요");
  }
  renderRoom();
  syncActivity();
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

// 다른 사람의 혼자하기를 읽기만 한다. 서버에는 아무 요청도 보내지 않는다.
function watch(uid) {
  resetRoomState();
  mode = "watch";
  watchUid = uid;
  minRoomStampMs = 0;
  history.pushState({ kkungkungtta: true }, "");
  showScreen("room");
  listenToSoloRoom();
  void touchPresence();
}

function listenToSoloRoom() {
  soloUnsubscribe?.();
  soloUnsubscribe = onSnapshot(doc(db, "kungkungtta_rooms", `solo_${viewUid()}`), (snapshot) => {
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
    const { data } = await callRoom("join", { displayName, settings, character: myCharacter });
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
  if (mode === "watch") { goToTitle(); return; }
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

// 혼자하기와 협동전에서 봇의 차례가 오면 잠깐 생각하는 척한 뒤 서버에 봇의 단어를 요청한다.
function scheduleBot() {
  if (mode === "watch" || currentRoom?.status !== "playing" || currentRoom.turnUid !== BOT_UID) return;
  const sequence = currentRoom.turnSequence;
  if (botSequence === sequence) return;
  botSequence = sequence;
  const coop = isCoop();
  const isHard = isHardBot(BOT_UID);
  const opening = Number(currentRoom.turnNumber) === 1;
  // 초인공지능은 앞 단어가 나온 뒤 1~2초 안에 답한다. 왕복 시간을 감안해 조금 일찍 보낸다.
  const thinkMs = isHard
    ? 800 + Math.random() * 900
    : Math.min(Number(currentRoom.turnDurationMs) * 0.6, 1_600 + Math.random() * 1_900);
  let waitMs = (opening ? countdownRemaining(currentRoom) + 500 : 0) + thinkMs;
  if (coop) {
    // 공격 연출이 끝난 뒤에 답한다. 보통 방장의 화면이 진행시키고, 방장이 자리를 비우면 상대 화면이 대신한다.
    waitMs += isPausing(currentRoom) ? Number(currentRoom.turnStartsAtMs) - serverNow() : 600;
    if (currentRoom.hostUid !== currentUser.uid) waitMs += 3_000;
  }
  clearTimeout(botTimer);
  botTimer = setTimeout(() => {
    callRoom("submit", { bot: true, turnSequence: sequence }).catch((error) => {
      console.warn("bot turn failed", error);
      botTimer = setTimeout(() => { botSequence = null; scheduleBot(); }, 1_500);
    });
  }, waitMs);
}

function rejectWord(message) {
  showFeedback(message, true, 2600);
  buzz();
  elements.answerForm.classList.remove("shake");
  void elements.answerForm.offsetWidth;
  elements.answerForm.classList.add("shake");
}

async function submitWord(event) {
  event.preventDefault();
  if (currentRoom?.status !== "playing" || submitting) return;
  if (currentRoom.turnUid !== currentUser?.uid) {
    if (mode === "duo") say(elements.wordInput.value);
    else showFeedback("아직 상대방 차례예요. 미리 써두는 건 괜찮아요!", false, 1600);
    return;
  }
  // 말하려던 글자가 차례가 바뀌는 순간 답으로 나가지 않게 한다.
  if (mode === "duo" && performance.now() - myTurnSince < 400) return;
  await sendWord(elements.wordInput.value);
}

// 같이하기에서 내 차례가 아닐 때 쓴 글자를 내 캐릭터 위에 띄운다.
function say(value) {
  const text = value.trim().slice(0, 20);
  if (!text) return;
  elements.wordInput.value = "";
  setDoc(doc(db, "presence", currentUser.uid), { gameSay: { text, atMs: serverNow() } }, { merge: true })
    .catch((error) => showFeedback(userMessage(error), true));
}

// 상대가 띄운 글자를 그대로 낸다. 틀린 단어면 낸 사람이 책임진다.
function useSaying() {
  if (mode !== "duo" || currentRoom?.turnUid !== currentUser.uid || submitting) return;
  const text = sayingOf(partnerOf(currentRoom)?.uid);
  if (text) void sendWord(text);
}

async function sendWord(word) {
  if (countdownRemaining(currentRoom) > 0 || isPausing(currentRoom)) return;
  // 틀린 단어는 바로 패배이므로 실수로 빈 칸을 보낸 경우만 여기서 막는다.
  if (!word.trim()) return;

  submitting = true;
  elements.wordInput.value = "";
  renderRoom();
  try {
    const { data } = await callRoom("submit", { word, turnSequence: currentRoom.turnSequence });
    // 틀린 단어는 방 상태로 돌아와 X표와 함께 찍힌다. 여기서는 까닭만 알린다.
    if (data?.retry) showFeedback(data.message, true, 2600);
  } catch (error) {
    // 틀린 게 아니라 보내지 못한 것이므로 쓴 단어를 돌려준다.
    if (!elements.wordInput.value) elements.wordInput.value = word;
    rejectWord(userMessage(error));
  } finally {
    submitting = false;
    renderRoom();
  }
}

async function claimTimeout() {
  if (mode === "watch") return;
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

// 브라우저 기본 창 대신 게임 화면에 맞춘 확인 창. 묻는 동안에도 게임은 계속 흐른다.
function askConfirm(text, yesLabel) {
  const dialog = elements.confirmDialog;
  elements.confirmText.textContent = text;
  elements.confirmYes.textContent = yesLabel;
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      const yes = dialog.returnValue === "yes";
      if (!yes && currentRoom?.status === "playing") focusInput();
      resolve(yes);
    }, { once: true });
  });
}

async function confirmLeave() {
  // 묻는 중에 뒤로 가기를 또 누르면 창만 닫는다.
  if (elements.confirmDialog.open) { elements.confirmDialog.close(); return; }
  if (!await askConfirm("게임 중에 나가면 져요.\n나갈까요?", "나가기") || screen !== "room") return;
  leaveRoom();
  if (history.state?.kkungkungtta) {
    ignoreNextPop = true;
    history.back();
  }
}

async function forfeitRound() {
  if (!currentRoom || currentRoom.status !== "playing" || actionPending) return;
  if (!await askConfirm("이번 판을 포기할까요?", "포기하기")) return;
  if (currentRoom?.status !== "playing") return;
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
    // 두 화면이 동시에 알리면 서버에서 서로 기다리느라 늦어지므로, 상대 화면은 한 박자 뒤에 대신한다.
    if (untilDeadline <= (currentRoom.turnUid === currentUser?.uid ? -1_500 : -3_200)) void claimTimeout();

    const pausing = isPausing(currentRoom);
    if (pausing !== wasPausing) {
      wasPausing = pausing;
      renderRoom();
    }
    const countdown = Math.ceil(countdownRemaining(currentRoom) / 1000);
    if (countdown !== shownCountdown) {
      shownCountdown = countdown;
      if (countdown > 0) tick(countdown === 1);
      renderRoom();
    }
  } else {
    elements.timerFill.classList.remove("urgent");
  }
  requestAnimationFrame(timerLoop);
}

elements.answerForm.addEventListener("submit", submitWord);
elements.wordInput.addEventListener("keydown", (event) => {
  if (event.key !== "Tab" || event.shiftKey || mode !== "duo" || currentRoom?.turnUid !== currentUser?.uid) return;
  if (!sayingOf(partnerOf(currentRoom)?.uid)) return;
  event.preventDefault();
  useSaying();
});
document.querySelectorAll(".bubble").forEach((bubble) => {
  bubble.addEventListener("click", useSaying);
  // 말풍선을 눌러도 키보드가 내려가지 않게 한다.
  bubble.addEventListener("pointerdown", (event) => event.preventDefault());
  bubble.addEventListener("mousedown", (event) => event.preventDefault());
});
elements.botLevel.addEventListener("change", syncBossField);
elements.gameType.addEventListener("change", syncBossField);
elements.allowProperNouns.addEventListener("change", () => { elements.mixedField.hidden = !elements.allowProperNouns.checked; });
elements.wordInput.addEventListener("keydown", (event) => { if (event.isComposing && event.key === "Enter") event.preventDefault(); });
// 버튼을 눌러도 입력창 포커스가 유지되어 모바일 키보드가 닫히지 않는다.
elements.submitButton.addEventListener("pointerdown", (event) => event.preventDefault());
elements.submitButton.addEventListener("mousedown", (event) => event.preventDefault());
elements.primaryAction.addEventListener("click", () => { void setReady(!myReady); });
elements.forfeitButton.addEventListener("click", forfeitRound);
elements.settingsOpen.addEventListener("click", () => {
  elements.settingsSlot.appendChild(elements.settingsFields);
  elements.settingsFields.hidden = false;
  fillSettingsForm(currentRoom?.settings);
  elements.settingsDialog.showModal();
});
elements.settingsClose.addEventListener("click", () => elements.settingsDialog.close());
elements.speedUpEnabled.addEventListener("change", () => { elements.speedUpFields.hidden = !elements.speedUpEnabled.checked; });
document.querySelectorAll(".bot-picker button").forEach((button) => {
  button.addEventListener("click", () => pick(button.dataset.level));
});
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
elements.rankingButton.addEventListener("click", openRanking);
function renderCharacters() {
  setFace(elements.characterFace, myCharacter);
  elements.characterList.querySelectorAll("button").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.character === myCharacter));
  });
}
Object.entries(CHARACTERS).forEach(([id, name]) => {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.character = id;
  button.setAttribute("aria-label", name);
  button.innerHTML = faceSvg(id);
  button.addEventListener("click", () => {
    myCharacter = id;
    localStorage.setItem(CHARACTER_KEY, id);
    renderCharacters();
    elements.characterDialog.close();
  });
  elements.characterList.appendChild(button);
});
renderCharacters();
elements.characterButton.addEventListener("click", () => elements.characterDialog.showModal());
elements.characterDialog.addEventListener("click", (event) => {
  if (event.target === elements.characterDialog) elements.characterDialog.close();
});
document.querySelectorAll(".tabs button").forEach((tab) => tab.addEventListener("click", () => {
  rankingBot = tab.dataset.bot;
  renderRanking();
}));
elements.soundButton.setAttribute("aria-pressed", String(isSoundOn()));
elements.soundButton.addEventListener("click", () => {
  elements.soundButton.setAttribute("aria-pressed", String(toggleSound()));
});
document.addEventListener("pointerdown", unlockSound, { passive: true });
document.addEventListener("keydown", unlockSound);
elements.watchButton.addEventListener("click", () => { const player = soloPlayer(); if (player) watch(player.uid); });
elements.chatForm.addEventListener("submit", sendChat);
elements.chatInput.addEventListener("keydown", (event) => { if (event.isComposing && event.key === "Enter") event.preventDefault(); });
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
  if (screen === "setup" || screen === "ranking") { goToTitle(); return; }
  if (screen !== "room") return;
  if (mode !== "watch" && currentRoom?.status === "playing") {
    history.pushState({ kkungkungtta: true }, "");
    void confirmLeave();
    return;
  }
  if (entering) goToTitle();
  else leaveRoom();
});
[elements.settingsDialog, elements.confirmDialog].forEach((dialog) => dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
}));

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
// 휴대폰 키보드가 올라오면 남은 공간에 화면을 맞춰, 위쪽의 체력과 목숨이 밀려나지 않게 한다.
function fitViewport() {
  const view = window.visualViewport;
  if (!view || view.scale > 1.01) return;
  elements.shell.style.height = `${view.height}px`;
  elements.shell.style.top = `${view.pageTop}px`;
  elements.shell.classList.toggle("compact", view.height < 560);
}
window.visualViewport?.addEventListener("resize", fitViewport);
window.visualViewport?.addEventListener("scroll", fitViewport);
fitViewport();

fillSettingsForm(readSavedSettings());
requestAnimationFrame(timerLoop);
