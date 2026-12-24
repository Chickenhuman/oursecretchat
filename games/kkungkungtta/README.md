# 잰갱따리잰갱따 MVP

채팅방의 승인된 Google 계정으로만 할 수 있습니다.

- **혼자하기**: 초보봇 또는 초인공지능과 대전하며 점수를 쌓습니다. 초인공지능은 이을 단어가 없을 때만 집니다. 방은 `solo_<uid>` 문서를 씁니다. 봇의 차례는 화면이 진행시키고 단어는 서버가 고릅니다.
- **같이하기**: 상대가 열어둔 방이 있으면 들어가고, 없으면 설정을 정해 새 방(`couple` 문서)을 만듭니다. 만든 사람이 방장이며, 나가면 남은 사람이 방장이 됩니다. 마지막 신호 뒤 10분이 지난 방은 비어 있는 것으로 봅니다.
- 두 사람이 모두 게임 시작을 눌러야 판이 시작됩니다. 판과 판 사이에는 방장이 설정을 바꿀 수 있고 두 화면에 바로 반영됩니다.
- 게임 중에 나가면 패배합니다.
- 카운트다운이 끝나면 국어사전 단어 중 이어가기 쉬운 제시어가 나옵니다.

## 점수와 랭킹

단어 점수는 `글자 수² × 10 × (1 + 남은 시간 비율)`입니다. 같이하기의 승패는 점수가 아니라 먼저 틀린 쪽으로 정합니다. 혼자하기 점수는 봇별로 상위 50개까지 `kungkungtta_rooms/ranking` 문서에 저장합니다.

## 구성

- `index.html`, `style.css`, `app.js`: 모바일/PC 게임 화면, Firestore 실시간 구독, 서버 함수 호출, 서버 시계에 맞춘 타이머
- `../../functions/index.js`: 방 입장/나가기, 설정 변경, 시작, 단어 제출, 시간 초과 확정, 포기 처리
- `doom.js`: 초인공지능을 고르면 켜지는 폐허 테마, 봇 얼굴과 눈빛 광선
- `effects.js`: 글자가 찍히는 연출, 효과음, 진동
- `../../functions/bot.js`: 봇이 낼 단어와 제시어 선택
- `../../functions/ranking.js`: 랭킹 정렬
- `../../functions/gameEngine.js`: 글자 수/끝말/두음법칙/중복/한방단어 판정, 가속 타이머 계산
- `../../functions/dictionary.js`, `../../functions/data/*.txt.gz`: 내장 단어 목록
- `../../firestore.rules`: 승인 사용자에게 게임 상태 읽기만 허용하고 모든 게임 쓰기는 서버로 제한

## 단어 판정

1. 한글로 시작하고 끝나는지(중간에는 영어와 숫자도 가능)
2. 설정한 글자 수(2~4글자 또는 무제한)가 맞는지
3. 이전 단어의 마지막 글자로 시작하는지 (두음법칙 허용: 력 → 역)
4. 현재 판에서 이미 사용했는지
5. 내장된 표준국어대사전 표제어인지 (설정에서 고유명사를 허용하면 위키 문서 제목도 인정, 기본값 켜짐)
6. 첫 턴이라면 이어갈 단어가 5개 이상 있는지 (한방단어 금지)

1~5번에 걸리면 바로 패배합니다. 빈 칸과 첫 턴 한방단어(6번)만 남은 시간 안에 다시 낼 수 있습니다. 마감 직전에 보낸 단어는 1초 늦게 도착해도 인정합니다.

## 단어 목록

국립국어원 표준국어대사전(2019년 6월 내려받기본, [XML 모음](https://github.com/spellcheck-ko/korean-dict-nikl-stdict))의 표제어만 뽑은 목록이며 [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/)을 따릅니다. 다시 만들려면 다음을 실행합니다.

```text
node tools/game-data/build-kkungkungtta-words.mjs <XML 폴더>
```

고유명사 목록(`titles.txt.gz`)은 문서 제목에서 띄어쓰기, 문장부호, 끝의 괄호 설명을 뺀 2~20글자 단어입니다. 처음과 끝은 한글이어야 하고, 영어(대문자로 통일)와 숫자는 중간에만 들어갑니다. 나무위키가 포함되어 있어 이 파일은 비영리로만 쓸 수 있습니다.

- 한국어 위키백과 [제목 덤프](https://dumps.wikimedia.org/kowiki/latest/) (2026년 12월, CC BY-SA 4.0)
- 나무위키 [2021년 3월 1일 덤프](https://huggingface.co/datasets/heegyu/namuwiki)의 `title` 열 (CC BY-NC-SA 2.0 KR)

```text
node tools/game-data/build-kkungkungtta-titles.mjs <위키백과 제목.gz> <나무위키 제목.txt>
```

## 배포

```text
firebase deploy --only functions --project lovechatproject-2db11
```

화면과 서버가 함께 바뀌므로 함수를 먼저 배포한 뒤 화면을 올립니다. 예전에 쓰던 `STDICT_API_KEY`와 `korean_word_cache`는 더 이상 사용하지 않습니다.

Cloud Functions 배포에는 Firebase Blaze 요금제가 필요합니다. 함수에는 `maxInstances: 5`를 설정해 소규모 개인용 게임에서 예상치 못한 확장을 제한했습니다.

## 검사

`functions` 폴더에서 의존성을 설치한 뒤 `pnpm test`를 실행하면 단어 정규화, 길이, 끝말 연결, 두음법칙, 중복, 내장 사전, 고유명사 허용, 한방단어, 설정 범위, 가속 타이머와 2인 턴 흐름을 검사합니다.
