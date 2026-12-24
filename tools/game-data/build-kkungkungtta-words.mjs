// 표준국어대사전 XML(https://github.com/spellcheck-ko/korean-dict-nikl-stdict, CC BY-SA 2.0 KR)에서
// 잰갱따리잰갱따 판정용 표제어 목록을 만든다.
// 사용법: node tools/game-data/build-kkungkungtta-words.mjs <XML 폴더>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const sourceDir = process.argv[2];
if (!sourceDir) {
  console.error("XML 폴더 경로가 필요합니다.");
  process.exit(1);
}

const output = fileURLToPath(new URL("../../functions/data/words.txt.gz", import.meta.url));
const words = new Set();
const units = {};
let items = 0;

for (const file of readdirSync(sourceDir).filter((name) => name.endsWith(".xml"))) {
  const xml = readFileSync(join(sourceDir, file), "utf8");
  const pattern = /<word_info>\s*<word><!\[CDATA\[(.*?)\]\]><\/word>\s*<word_unit>(.*?)<\/word_unit>/g;
  for (const [, headword, unit] of xml.matchAll(pattern)) {
    items += 1;
    units[unit] = (units[unit] || 0) + 1;
    // 접사와 어미("-하다", "맨-")는 혼자 쓰는 단어가 아니므로 뺀다.
    if (unit !== "단어" || /^-|-\d*$/.test(headword)) continue;
    // 동음이의어는 "개나리01"처럼 뒤에 번호가 붙어 있다.
    const word = headword.normalize("NFC").replace(/\d+$/, "").replace(/[-^·ㆍ\s]/g, "");
    if (/^[가-힣]{2,}$/u.test(word)) words.add(word);
  }
}

const missing = ["개나리", "사과", "기차표", "자동차", "바다"].filter((word) => !words.has(word));
if (missing.length) throw new Error(`기본 단어가 빠졌습니다: ${missing.join(", ")}`);

const sorted = [...words].sort();
writeFileSync(output, gzipSync(sorted.join("\n"), { level: 9 }));
console.log({ items, units, words: sorted.length });
