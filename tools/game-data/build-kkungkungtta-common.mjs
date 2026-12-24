// 자막 빈도 목록에서 잰갱따리잰갱따의 '놓친 단어'를 고를 때 먼저 보여줄, 흔한 단어 목록을 만든다.
// 사용법: node tools/game-data/build-kkungkungtta-common.mjs <ko_full.txt>   (한 줄에 "단어 횟수", 많이 쓰인 순)
// 출처와 라이선스는 games/kkungkungtta/README.md에 적어둔다.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";

const source = process.argv[2];
if (!source) {
  console.error("빈도 목록 경로가 필요합니다.");
  process.exit(1);
}

const dataUrl = (name) => new URL(`../../functions/data/${name}`, import.meta.url);
const known = new Set(gunzipSync(readFileSync(dataUrl("words.txt.gz"))).toString("utf8").split("\n"));
// 게임이 먼저 권하는 단어이므로 욕설은 뺀다.
const RUDE = /새끼|[시씨]발|씨팔|병신|지랄|개년|쌍년|썅|좆|보지|자지|창녀|갈보|염병|니미|강간|섹스/;
const common = new Set();
for (const line of readFileSync(source, "utf8").split("\n")) {
  const word = line.trim().split(" ")[0].normalize("NFC");
  if (known.has(word) && !RUDE.test(word)) common.add(word);
}

const missing = ["이야기", "거짓말", "장난감"].filter((word) => !common.has(word));
if (missing.length) throw new Error(`대표 단어가 빠졌습니다: ${missing.join(", ")}`);

// 많이 쓰인 순서를 그대로 둔다.
writeFileSync(dataUrl("common.txt.gz"), gzipSync([...common].join("\n"), { level: 9 }));
console.log("common", common.size);
