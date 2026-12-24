"use strict";

const MAX_ENTRIES = 50;

// 봇별 기록에 새 점수를 끼워 넣고 순위를 돌려준다. 순위권 밖이면 rank는 null이다.
function addScore(boards, botLevel, entry) {
  const current = Array.isArray(boards?.[botLevel]) ? boards[botLevel] : [];
  const sorted = [...current, entry].sort((a, b) => b.score - a.score || a.atMs - b.atMs).slice(0, MAX_ENTRIES);
  const index = sorted.indexOf(entry);
  return { boards: { ...(boards || {}), [botLevel]: sorted }, rank: index < 0 ? null : index + 1 };
}

module.exports = { addScore };
