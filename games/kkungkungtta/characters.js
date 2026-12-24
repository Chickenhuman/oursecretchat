// 플레이어가 고르는 공책 낙서 캐릭터. 봇 얼굴(doom.js)과 같은 크기의 그림판을 쓴다.
const EYES = '<g class="face-eyes" fill="#23303f" stroke="none"><circle cx="72" cy="92" r="8"/><circle cx="128" cy="92" r="8"/><circle cx="75" cy="89" r="2.6" fill="#fff"/><circle cx="131" cy="89" r="2.6" fill="#fff"/></g>';
const CHEEKS = '<g fill="#f49aa8" stroke="none" opacity=".8"><ellipse cx="52" cy="112" rx="10" ry="6"/><ellipse cx="148" cy="112" rx="10" ry="6"/></g>';
const mouth = (y) => `<path class="face-mouth" d="M88 ${y}Q100 ${y + 7} 112 ${y}Q110 ${y + 17} 100 ${y + 17}Q90 ${y + 17} 88 ${y}Z" fill="#8f1d2a" stroke-width="5"/>`;

const DRAWINGS = {
  cat: `<path fill="#f3a64b" d="M36 74L34 18L76 42Q100 36 124 42L166 18L164 74Q180 106 160 136Q138 162 100 162Q62 162 40 136Q20 106 36 74Z"/><path fill="none" d="M100 40V60M84 42L87 56M116 42L113 56"/><path fill="none" stroke-width="4" d="M44 118L14 112M44 128L18 134M156 118L186 112M156 128L182 134"/><path fill="#e0607a" stroke-width="4" d="M92 106H108L100 115Z"/>${mouth(121)}`,
  dog: `<path fill="#fff" d="M100 26Q156 26 162 88Q164 160 100 162Q36 160 38 88Q44 26 100 26Z"/><path fill="#b9793f" stroke="none" d="M104 30Q150 32 157 82Q150 114 126 114Q100 108 104 30Z"/><path fill="#8a5528" d="M56 36Q18 34 14 84Q14 122 32 124Q50 116 50 70ZM144 36Q182 34 186 84Q186 122 168 124Q150 116 150 70Z"/><ellipse fill="#23303f" cx="100" cy="110" rx="12" ry="8"/>${mouth(124)}`,
  rabbit: `<path fill="#fff" d="M66 72Q38 4 62 4Q88 6 92 64H108Q112 6 138 4Q162 4 134 72Q168 88 164 122Q156 164 100 164Q44 164 36 122Q32 88 66 72Z"/><path fill="#f7bcc6" stroke="none" d="M70 58Q54 16 64 15Q76 20 80 56ZM130 58Q146 16 136 15Q124 20 120 56Z"/><path fill="#e0607a" stroke-width="4" d="M93 107H107L100 115Z"/>${mouth(122)}`,
  bear: `<path fill="#a86f45" d="M48 50Q24 48 26 28Q34 8 56 18Q66 24 70 34Q100 26 130 34Q134 24 144 18Q166 8 174 28Q176 48 152 50Q170 76 164 112Q154 162 100 162Q46 162 36 112Q30 76 48 50Z"/><ellipse fill="#f1d8b4" stroke-width="5" cx="100" cy="126" rx="34" ry="27"/><ellipse fill="#23303f" cx="100" cy="110" rx="11" ry="7"/>${mouth(124)}`,
  chick: `<path fill="none" d="M100 32Q94 14 82 12M100 32Q102 12 114 8"/><path fill="#ffd43b" d="M100 30Q166 32 168 100Q164 162 100 162Q36 162 32 100Q34 32 100 30Z"/><path fill="#f3a64b" d="M34 104Q14 112 14 130Q30 134 44 126ZM166 104Q186 112 186 130Q170 134 156 126Z"/><path class="face-mouth" fill="#f07f2e" d="M80 112Q100 98 120 112Q112 132 100 132Q88 132 80 112Z"/>`,
  dino: `<path fill="#ffd43b" d="M66 36L70 8L88 28L100 2L112 28L130 8L134 36Z"/><path fill="#56b487" d="M100 28Q160 30 166 92Q176 162 100 162Q24 162 34 92Q40 30 100 28Z"/><path fill="#bfe6cf" stroke="none" d="M50 122Q100 100 150 122Q148 158 100 158Q52 158 50 122Z"/><path fill="none" d="M88 108V109M112 108V109"/><path class="face-mouth" fill="#8f1d2a" stroke-width="5" d="M62 126Q100 140 138 126Q130 148 100 150Q70 148 62 126Z"/><path fill="#fff" stroke="none" d="M76 131L82 142L88 134ZM112 134L118 142L124 131Z"/>`,
  // 초보봇
  bot: `<path fill="none" d="M100 38V16"/><circle fill="#ffd43b" cx="100" cy="12" r="8"/><path fill="#b9c4cd" d="M20 84H36V116H20ZM164 84H180V116H164Z"/><path fill="#dfe8ee" d="M46 38H154Q166 40 166 52V146Q164 160 152 160H48Q36 160 34 146V52Q34 40 46 38Z"/><path fill="#fff" stroke-width="5" d="M52 70H148V112H52Z"/><path class="face-mouth" fill="#b9c4cd" stroke-width="5" d="M76 126H124V142H76Z"/><path stroke-width="4" d="M92 126V142M108 126V142"/>`,
};

export const CHARACTERS = { cat: "고양이", dog: "강아지", rabbit: "토끼", bear: "곰", chick: "병아리", dino: "공룡" };

export function faceSvg(id) {
  const key = DRAWINGS[id] ? id : "cat";
  return `<svg aria-hidden="true" viewBox="0 0 200 176" stroke="#23303f" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${DRAWINGS[key]}${EYES}${key === "bot" ? "" : CHEEKS}</svg>`;
}

// 같은 얼굴이면 다시 그리지 않아 움직임이 끊기지 않는다. id가 비면 자리를 비운다.
export function setFace(slot, id, svg = "") {
  let face = slot.querySelector(":scope > .face");
  if (!id) { face?.remove(); return; }
  if (!face) {
    face = document.createElement("div");
    face.className = "face";
    slot.appendChild(face);
  }
  if (face.dataset.face === id) return;
  face.dataset.face = id;
  face.innerHTML = svg || faceSvg(id);
}
