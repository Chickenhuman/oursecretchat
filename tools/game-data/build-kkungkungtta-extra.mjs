// 우리말샘과 위키낱말사전의 단어를 잰갱따리잰갱따의 국어사전 목록(words.txt.gz)에 더한다.
// 사용법: node tools/game-data/build-kkungkungtta-extra.mjs <우리말샘 words.txt> <위키낱말사전 제목.gz>
// build-kkungkungtta-words.mjs 다음에 실행한다. 출처와 라이선스는 games/kkungkungtta/README.md에 적어둔다.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";

const [opendict, wiktionary] = process.argv.slice(2);
if (!opendict || !wiktionary) {
  console.error("우리말샘 목록과 위키낱말사전 제목 파일 경로가 필요합니다.");
  process.exit(1);
}

const MAX_LENGTH = 20; // 게임 입력창의 최대 글자 수
const EXCLUDED = 1 | 2 | 4 | 8; // 방언, 옛말, 북한어, 고유 명사
const dataUrl = (name) => new URL(`../../functions/data/${name}`, import.meta.url);
const readList = (name) => gunzipSync(readFileSync(dataUrl(name))).toString("utf8").split("\n");
const save = (name, words) => writeFileSync(dataUrl(name), gzipSync([...words].sort().join("\n"), { level: 9 }));

const words = new Set(readList("words.txt.gz"));
const before = words.size;
const add = (raw) => {
  const word = raw.normalize("NFC").replace(/[\s_\p{P}\p{S}]+/gu, "");
  if (/^[가-힣]{2,}$/u.test(word) && word.length <= MAX_LENGTH) words.add(word);
};

// 한 줄에 "첫글자<탭>나머지[,표시]<탭>나머지[,표시]..."
for (const line of readFileSync(opendict, "utf8").split("\n")) {
  const [first, ...rest] = line.split("\t");
  for (const item of rest) {
    const [tail, flags] = item.split(",");
    if (!(Number(flags || 0) & EXCLUDED)) add(first + tail);
  }
}
const afterOpendict = words.size;

for (const title of gunzipSync(readFileSync(wiktionary)).toString("utf8").split("\n")) {
  // 접사와 어미("-하다", "맨-")는 혼자 쓰는 단어가 아니므로 뺀다.
  if (!title.includes("/") && !/^-|-$/.test(title)) add(title);
}

const missing = ["갓생", "점메추", "저메추", "혼밥"].filter((word) => !words.has(word));
if (missing.length) throw new Error(`대표 단어가 빠졌습니다: ${missing.join(", ")}`);

save("words.txt.gz", words);
// 두 목록이 겹치지 않아야 이을 단어 수가 맞는다.
const titles = readList("titles.txt.gz").filter((word) => !words.has(word));
save("titles.txt.gz", titles);
console.log({ before, opendict: afterOpendict - before, wiktionary: words.size - afterOpendict, words: words.size, titles: titles.length });
