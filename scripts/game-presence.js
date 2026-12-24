// 게임 페이지를 보고 있는 동안 presence 문서에 게임 이름을 남겨 채팅방 상태창에 보이게 한다.
// 사용법: <script type="module" src="../../scripts/game-presence.js" data-game-title="게임 이름"></script>
// 게임 안에서 무엇을 하는지도 알리려면 setGameActivity("대결 중")처럼 부른다.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { doc, getFirestore, serverTimestamp, setDoc } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { firebaseConfig } from "./chat/config.js";

const HEARTBEAT_MS = 30_000;
const title = document.querySelector("script[data-game-title]").dataset.gameTitle;

// 게임이 같은 설정으로 먼저 초기화했으면 그 앱을 그대로 돌려받는다.
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
let activity = "";

function report() {
    const user = auth.currentUser;
    if (!user) return;
    const visible = document.visibilityState === "visible";
    const data = visible
        ? {
            name: localStorage.getItem("chat_nickname") || user.displayName || "플레이어",
            lastSeen: serverTimestamp(),
            playing: { title, activity, at: serverTimestamp() }
        }
        : { playing: null };
    setDoc(doc(db, "presence", user.uid), data, { merge: true })
        .catch((error) => console.warn("게임 접속 상태 저장 실패:", error));
}

export function setGameActivity(next) {
    if (next === activity) return;
    activity = next;
    if (document.visibilityState === "visible") report();
}

onAuthStateChanged(auth, report);
document.addEventListener("visibilitychange", report);
setInterval(() => {
    if (document.visibilityState === "visible") report();
}, HEARTBEAT_MS);
