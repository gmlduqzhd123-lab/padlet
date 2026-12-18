// 화면 모듈들이 함께 쓰는 작업 상태. 브라우저 저장소에는 아무것도 남기지 않고 탭의 메모리에만 둔다.
// 한 모듈 안에서만 쓰는 상태(타이머, 보기 방식 등)는 그 모듈에 둔다.
export const S = {
  // 올린 게시물 파일을 읽은 결과(시트·행). 열 연결을 다시 적용할 때 쓴다.
  table: null,
  // 정리된 작업 자료(게시물·섹션·첨부 연결)와 올린 첨부파일.
  project: null,
  assets: [],
  // 상세에 열려 있는 글의 ID.
  active: null,
  busy: false,
  // 숫자 카드로 고른 빠른 필터(all · selected · assets · unresolved).
  quickFilter: "all",
  isSampleMode: false,
  detailOpen: false,
  listLimit: 200,
  editingPostId: null,
  // 이어하기 파일에서 넘어온 ‘이 첨부는 이 파일과 연결돼 있었다’는 기록과 다시 올릴 파일 이름.
  workHints: new Map(),
  workAssets: [],
  // 제출 현황에서 ‘글 보기’로 고른 글 묶음 { label, ids:Set }. 있으면 목록에 이 글들만 보인다.
  onlyPosts: null,
  // 인쇄 전용 문서에 지금 무엇이 들어 있는지. "book"(문집)·"folio"(포트폴리오)이면 그 문서를 그대로 인쇄하고,
  // 비어 있으면 보통 인쇄 문서를 새로 만든다.
  printMode: null,
};
// 목록은 한 번에 이만큼만 그리고 나머지는 ‘더 보기’로 이어 붙인다. 선택·저장 범위와는 무관하다.
export const LIST_PAGE = 200;
