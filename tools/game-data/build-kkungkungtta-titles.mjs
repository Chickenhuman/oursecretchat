// 위키 문서 제목에서 잰갱따리잰갱따의 '고유명사 허용'용 단어 목록을 만든다.
// 사용법: node tools/game-data/build-kkungkungtta-titles.mjs <제목 파일>...   (한 줄에 제목 하나, .gz 가능)
// 출처와 라이선스는 games/kkungkungtta/README.md에 적어둔다.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";

const files = process.argv.slice(2);
if (!files.length) {
  console.error("제목 파일 경로가 필요합니다.");
  process.exit(1);
}

const MAX_LENGTH = 20; // 게임 입력창의 최대 글자 수
const dataUrl = (name) => new URL(`../../functions/data/${name}`, import.meta.url);
const read = (path) => {
  const buffer = readFileSync(path);
  return (buffer[0] === 0x1f && buffer[1] === 0x8b ? gunzipSync(buffer) : buffer).toString("utf8");
};

const known = new Set(read(dataUrl("words.txt.gz")).split("\n"));
const titles = new Set();
for (const file of files) {
  let added = 0;
  for (const line of read(file).split("\n")) {
    if (line.includes("/")) continue; // "제목/하위 문서"
    const word = line
      .normalize("NFC")
      .replace(/[\s_]*\([^()]*\)\s*$/u, "") // "사과(과일)" 같은 동음이의 설명
      .replace(/[\s_\p{P}\p{S}]+/gu, "")
      .toUpperCase(); // 게임도 입력을 대문자로 바꿔 비교한다
    // 이어갈 수 있도록 처음과 끝은 한글이어야 한다. 영어와 숫자는 중간에만 온다.
    if (!/^[가-힣]([가-힣A-Z0-9]*[가-힣])?$/u.test(word) || word.length < 2 || word.length > MAX_LENGTH) continue;
    if (known.has(word) || titles.has(word)) continue;
    titles.add(word);
    added += 1;
  }
  console.log(file, added);
}

const missing = ["손흥민", "포켓몬", "카카오톡", "리그오브레전드"].filter((word) => !titles.has(word));
if (missing.length) throw new Error(`대표 단어가 빠졌습니다: ${missing.join(", ")}`);

writeFileSync(dataUrl("titles.txt.gz"), gzipSync([...titles].sort().join("\n"), { level: 9 }));
console.log("titles", titles.size);
