// 화면 코드의 시작점. 기능별 모듈을 불러와 연결한다. 모듈마다 자기 버튼·입력의 동작을 직접 붙인다.
//   ui-state   공유 작업 상태          ui-dom     작은 화면 도구
//   ui-view    순서·옵션·작성자 표기   ui-project 결과 화면 전환·리셋·처리 중 잠금
//   ui-import  가져오기·첨부 추가      ui-sample  예시 자료
//   ui-list    숫자 카드·목록·필터     ui-detail  글 상세·고치기·첨부 연결
//   ui-docs    모아보기·파일 미리 보기 ui-save    ZIP·이어하기·폴더·인쇄
//   ui-roster  제출 현황(명단 대조). 계산은 roster.js
//   ui-book    문집 만들기(표지·차례가 있는 인쇄 문서). 계산은 book.js
//   ui-folio   학생별 포트폴리오(학생별 인쇄 쪽·파일 묶음). 계산은 folio.js
//   ui-boards  여러 보드 합치기(파일 여러 개를 한 자료로). 계산은 boards.js
//   ui-word    워드 문서(.docx)로 저장(글모음·문집·포트폴리오). 문서 만들기는 docx.js
//   ui-print   문집·포트폴리오가 함께 쓰는 인쇄 문서 절차
import { initRewritePrep } from "./rewrite-ui.js?v=2026.12.18-8";
import { S } from "./ui-state.js?v=2026.12.18-8";
import { $ } from "./ui-dom.js?v=2026.12.18-8";
import "./ui-project.js?v=2026.12.18-8";
import "./ui-import.js?v=2026.12.18-8";
import "./ui-sample.js?v=2026.12.18-8";
import "./ui-list.js?v=2026.12.18-8";
import "./ui-detail.js?v=2026.12.18-8";
import "./ui-docs.js?v=2026.12.18-8";
import "./ui-save.js?v=2026.12.18-8";
import "./ui-roster.js?v=2026.12.18-8";
import "./ui-book.js?v=2026.12.18-8";
import "./ui-folio.js?v=2026.12.18-8";
import "./ui-boards.js?v=2026.12.18-8";
import "./ui-word.js?v=2026.12.18-8";

initRewritePrep({
  getProject: () => S.project,
  isBusy: () => S.busy,
  exportName: () => $("exportName").value.trim(),
});

// 여기까지 왔으면 화면 코드가 정상적으로 시작된 것이다. app-guard.js가 이 표시를 본다.
document.documentElement.dataset.appReady = "1";
