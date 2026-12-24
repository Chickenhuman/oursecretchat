export const firebaseConfig = {
  apiKey: "AIzaSyDTMfB6Fl6QiiJdcTjpcU9nha2GP4Ne_6o",
  authDomain: "lovechatproject-2db11.firebaseapp.com",
  projectId: "lovechatproject-2db11",
  storageBucket: "lovechatproject-2db11.firebasestorage.app",
  messagingSenderId: "1069136590072",
  appId: "1:1069136590072:web:7712e718db03c70bff370d",
  measurementId: "G-ERG2LL283F"
};

export const googleWebClientId = "1069136590072-5u6dvoeegaes22bc88pqe9osqdffs0fd.apps.googleusercontent.com";

export const STICKER_PACKS = [
    {
        name: "토끼와 곰돌이",
        icon: "🐰🐻",
        url: "https://github.com/Chickenhuman/oursecretchat/blob/main/emoticon1.png?raw=true",
        totalWidth: 1024,
        totalHeight: 559,
        cols: 4,
        count: 8
    },
    {
        name: "러블리 곰",
        icon: "🐻",
        url: "https://raw.githubusercontent.com/ChickenHuman/oursecretchat/main/stickers_bear.png",
        hidden: true, // 이미지 파일이 저장소에 없음. 파일을 올린 뒤 이 줄을 지우면 다시 보인다.
        totalWidth: 1024,
        totalHeight: 512,
        cols: 4,
        count: 8
    },
    {
        // images: 낱개 파일 팩. 보낸 메시지는 순서 번호로 저장되므로 새 스티커는 맨 뒤에만 추가한다.
        name: "찹쌀떡",
        icon: "🍡",
        images: [
            "stickers/mochi-heart-animated.svg",
            "stickers/mochi-miss-animated.svg",
            "stickers/mochi-sulk-animated.svg",
            "stickers/mochi-sleep-animated.svg",
            "stickers/mochi-hungry-animated.svg",
            "stickers/mochi-run-animated.svg",
            "stickers/mochi-sorry-animated.svg",
            "stickers/mochi-best-animated.svg",
            "stickers/mochi-angry-animated.svg"
        ]
    }
];

export const emojiList = ["❤️","🧡","💛","💚","💙","💜","🤎","🖤","🤍","🥰","😍","😘","😊","🤣","😂","🥲","🥺","👍","👎","👏","🙏","🎉","🎂","🎁","💋","💍"];

export const CURRENT_VERSION = "1.31";
export const RELEASE_DATE = "2026/12/24";
export const PATCH_NOTES = [
    "그림판에 색상 6개, 굵기 3단계, 지우개, 실행 취소를 추가했어요. 선이 더 부드럽고 선명해졌고, 전송에 실패해도 그리던 그림이 사라지지 않아요.",
    "움직이는 찹쌀떡 스티커 9개를 추가했어요. 스티커 창의 🍡 탭에서 보낼 수 있어요.",
    "크리스마스 테마 두 가지(빨간 니트, 눈 오는 밤)를 추가했어요. 12월 31일이 지나면 원래 쓰던 테마로 돌아가고, 그 뒤에도 설정의 테마 선택에서 다시 고를 수 있어요.",
    "인터넷이 끊겨도 로그아웃되지 않고, 메시지를 계속 보낼 수 있어요. 전송 중인 메시지는 흐리게 보이고 다시 연결되면 전송돼요. 전송이 끝나기 전에는 앱을 닫지 말아주세요.",
    "옛 대화를 보는 중에 새 메시지가 와도 화면이 내려가지 않고 '새 메시지 보기' 버튼이 떠요. 읽음 표시 1이 안 사라지거나 잘못 사라지던 문제도 고쳤어요.",
    "대화 전체 삭제 요청을 취소할 수 있고, 24시간 안에 상대방이 동의하지 않으면 자동으로 무효가 돼요.",
    "4MB 이하 GIF는 움직이는 그대로 보내지고, 작은따옴표가 든 메시지에 답장이 안 되던 문제, 캘린더가 2월을 건너뛰던 문제, 연말에 다음 해 식단을 못 찾던 문제를 고쳤어요.",
    "대화 검색이 예전 대화까지 전부 찾아요. 결과를 누르면 그 메시지로 바로 이동하고, 답장 인용을 눌러도 오래된 원문까지 찾아가요.",
    "사진 원본이 4MB를 넘어도 자동 압축해서 보낼 수 있고, 사진이 늦게 떠도 대화가 맨 아래에 붙어 있어요.",
    "앱을 내려둔 사이 온 메시지가 빠지던 문제, 메시지가 두 번 전송되던 문제, 대화 삭제가 멈추던 문제를 고쳤어요.",
    "캘린더에서 새벽 시간대에 오늘 날짜와 일정 알림이 하루 어긋나던 문제를 고쳤어요.",
    "사진을 누르면 새 창 대신 전체화면 뷰어로 열려요. 회전, 저장, 좌우로 넘기기, 두 손가락·두 번 탭 확대를 지원하고 뒤로가기나 아래로 쓸어내리기로 닫을 수 있어요.",
    "게임 탭에 승인된 두 사람만 참여하는 잰갱따리잰갱따를 추가했어요. 글자 수와 제한 시간을 바꾸고, 서버 사전 판정과 점점 빨라지는 턴을 지원합니다.",
    "기존 비밀번호 입장 방식을 없애고 Google 승인 로그인으로 바꿔, 허용한 계정만 채팅과 캘린더에 들어올 수 있게 했어요.",
    "별칭을 계정 프로필로 관리하고, 새 이미지/문서는 저장 URL 대신 storagePath만 저장하도록 바꿨어요.",
    "이미지 자동 압축, 문서 타입/용량 제한, Firestore·Storage 보안 규칙 정비로 업로드 안전장치를 강화했어요.",
    "GitHub Pages에서도 모바일 브라우저 Google 로그인이 더 안정적으로 이어지도록 Google Identity Services 기반 로그인 흐름을 추가했어요."
];
export const UPDATE_SIGNATURE = `${CURRENT_VERSION}|${RELEASE_DATE}|${PATCH_NOTES.join("||")}`;
