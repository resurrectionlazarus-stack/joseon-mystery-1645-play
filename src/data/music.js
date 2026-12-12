// 배경 음악 12곡 — 파일은 ./assets/audio/bgm/{id}.m4a (AAC 128kbps, 곡마다 3분 안팎으로 돌아 이어진다).
// 노드의 `music` 필드는 이 ID만 쓴다(검증기 검사). 그 곡은 다른 `music` 노드가 나올 때까지 이어지고, 이어하기에도 남는다.
// 퍼즐 · 순찰 · 엔딩 카드 · 처음 화면은 엔진이 MUSIC_RULES 로 잠시 바꿨다가 노드의 곡으로 돌아온다.
// 단일 파일 프리뷰(dist/play_mobile.html)에는 음악이 들어가지 않는다(약 31MB) — 그때는 지금처럼 합성 배경 소리만 난다.
export const MUSIC = {
  bgm_title: { title: '프롤로그 A — 신비로운 밤의 서막', use: '처음 화면 · 5막 회화나무 아래(마지막 선택)' },
  bgm_prologue: { title: '프롤로그 B — 음습한 고딕 서막', use: '1막 첫머리(숙소 · 행각)' },
  bgm_explore: { title: '사월의 자시 (메인 탐색)', use: '1막 침전 · 약방, 2막 2차 투약, 3막 3차 투약 전의 거짓 고요' },
  bgm_paranoia: { title: '사월의 자시 — 음습 변형', use: '2막 침의와의 대치, 3막 폭우의 밤' },
  bgm_puzzle: { title: '황동 톱니 (과학 퍼즐)', use: '퍼즐(엔진 규칙)' },
  bgm_damp: { title: '차가운 강가 — 현장 검시 · 의혹', use: '2막 첫머리(비 · 약장 · 은비녀 시험)' },
  bgm_hiding: { title: '창호지 너머 — 숨죽인 은신', use: '4막 승정원, 5막 새벽의 관측대 · 선인문' },
  bgm_patrol: { title: '창호지 너머 — 야경 순찰', use: '순찰 노드(엔진 규칙)' },
  bgm_rebuttal: { title: '검은 피의 반증 (심문 돌파)', use: '물증으로 말을 깨는 퍼즐(contradiction, 엔진 규칙)' },
  bgm_tragedy: { title: '버드나무 아래 돌 — 금기와 참극', use: '3막 끝 숨이 멎는 밤, 4막 회화나무 아래' },
  bgm_guilt: { title: '돌의 무게 — 죄책감', use: '4막 첫 번째 붕괴(은수저가 검다), 5막 기억의 몽타주' },
  bgm_letter: { title: '베이징으로 보낸 편지 (엔딩)', use: '막 엔딩 카드(엔진 규칙), 5막 저하의 기억' },
};

// 노드의 곡 위에 잠시 얹는 장면 규칙. fade 는 들어오는 데 걸리는 초.
export const MUSIC_RULES = {
  title: { id: 'bgm_title', fade: 2.4 },
  ending: { id: 'bgm_letter', fade: 2.8 },
  patrol: { id: 'bgm_patrol', fade: 0.5 },
  puzzle: { id: 'bgm_puzzle', fade: 1.2 },
  contradiction: { id: 'bgm_rebuttal', fade: 1.0 },
};
