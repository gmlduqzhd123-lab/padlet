// ‘✨ 예시 자료로 1초 체험하기’: 가상의 게시물 3건과 첨부 3개를 화면에 올린다. 파일을 읽지 않는다.
import { normalize } from "./local-import.js?v=2026.12.18-4";
import { utf8 } from "./security.js?v=2026.12.18-4";
import { S } from "./ui-state.js?v=2026.12.18-4";
import { $, node } from "./ui-dom.js?v=2026.12.18-4";
import { mapping } from "./ui-import.js?v=2026.12.18-4";
import { installProject } from "./ui-project.js?v=2026.12.18-4";

const SAMPLE_PNG_BYTES = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAABLSURBVHhe7c6xCQAgDAVRR7H/pnbxEHCQ8JJv5s4c6Nba+wYICBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAgScGt7sB8W6N5nUAAAAASUVORK5CYII=",
  ),
  (c) => c.charCodeAt(0),
);

if ($("loadSampleBtn")) {
  $("loadSampleBtn").addEventListener("click", () => {
    if (S.busy) return;
    const sampleRows = [
      ["제목", "본문", "섹션", "작성자", "작성일", "원문 링크", "첨부", "id"],
      [
        "우리 학교 분리배출 캠페인 아이디어",
        "우유팩을 씻어서 말린 뒤 모아두는 전용 수거함을 급식실 앞에 설치하면 좋겠습니다.\n\n- 역할 분담: 환경 동아리\n- 준비물: 안내 포스터와 수거 바구니",
        "1모둠 · 학교 환경 지키기",
        "김하늘",
        "2026-10-18",
        "https://padlet.com/example/board-abcdefghijklmnop",
        "캠페인_포스터_예시.png\n활동계획서_1모둠.txt",
        "sample-1",
      ],
      [
        "교실 일회용품 줄이기 실천 기록",
        "일주일 동안 개인 물병(텀블러) 쓰기 챌린지를 진행했습니다.\n\n학급 전체 참여율이 92%로 높아졌고 쓰레기통이 훨씬 깨끗해졌습니다.",
        "1모둠 · 학교 환경 지키기",
        "이바다",
        "2026-10-19",
        "https://padlet.com/example/board-abcdefghijklmnop",
        "",
        "sample-2",
      ],
      [
        "우리 동네 공원 생태 탐사 보고서",
        "학교 옆 근린공원에서 관찰한 식물과 곤충 목록을 정리했습니다.\n\n단풍나무, 은행나무, 무당벌레, 참새를 관찰하고 특징을 기록했습니다.",
        "2모둠 · 우리 동네 생태 지도",
        "박초록",
        "2026-10-20",
        "https://padlet.com/example/board-abcdefghijklmnop",
        "생태탐사_관찰기록.txt",
        "sample-3",
      ],
    ];
    const sampleTable = {
      sourceFile: "5학년1반_환경수업_예시.csv",
      sheets: [{ name: "게시물", rows: sampleRows, links: {} }],
    };
    const sampleAssets = [
      {
        id: "F-0001",
        input: "예시첨부.zip",
        path: "캠페인_포스터_예시.png",
        name: "캠페인_포스터_예시.png",
        bytes: SAMPLE_PNG_BYTES,
      },
      {
        id: "F-0002",
        input: "예시첨부.zip",
        path: "활동계획서_1모둠.txt",
        name: "활동계획서_1모둠.txt",
        bytes: utf8(
          "[1모둠 활동계획서]\n1. 목표: 우유팩 재활용 수거함 운영\n2. 기간: 10월 3주~4주",
        ),
      },
      {
        id: "F-0003",
        input: "예시첨부.zip",
        path: "생태탐사_관찰기록.txt",
        name: "생태탐사_관찰기록.txt",
        bytes: utf8(
          "[2모둠 생태탐사 기록]\n관찰 장소: 학교 옆 근린공원\n관찰 생물: 단풍나무, 은행나무, 무당벌레",
        ),
      },
    ];
    S.table = sampleTable;
    $("sheet").replaceChildren(node("option", "게시물"));
    $("sheet").firstChild.value = 0;
    $("sheet").disabled = true;
    const map = mapping();
    const next = normalize(sampleTable, 0, map, sampleAssets);
    if ($("exportName")) $("exportName").value = "5학년1반_환경수업_예시";
    installProject(next, sampleAssets, true);
  });
}
