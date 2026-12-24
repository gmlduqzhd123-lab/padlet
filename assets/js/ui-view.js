// 목록 순서·표시 옵션·작성자 표기처럼 화면과 저장이 함께 쓰는 계산.
import { authorAliases } from "./export.js?v=2026.12.18-9";
import { safeName } from "./security.js?v=2026.12.18-9";
import { readDate } from "./boards.js?v=2026.12.18-9";
import { S } from "./ui-state.js?v=2026.12.18-9";
import { $ } from "./ui-dom.js?v=2026.12.18-9";

// 화면·복사에 쓰는 글 한 건의 정리본. 본문은 저장 문서와 같은 bodyOrganized(직접 고친 내용 포함)를 쓴다.
export function formatPostOrganized(p, withComments = $("showComments").checked) {
  const lines = [];
  lines.push(`제목: ${p.titleOriginal || "[제목 없음]"}`);
  if ($("showAuthor")?.checked) {
    lines.push(`작성자: ${shownAuthor(p) || "원본에 정보 없음"}`);
  }
  if ($("showDate")?.checked) {
    lines.push(`작성일: ${p.createdAtOriginal || "원본에 정보 없음"}`);
  }
  if (p.sourceUrl) {
    lines.push(`원문 링크: ${p.sourceUrl}`);
  }
  lines.push("");
  lines.push(p.bodyOrganized || "[본문 없음]");
  if (withComments && p.commentsPlain)
    lines.push("", "댓글:", p.commentsPlain);
  return lines.join("\n");
}

// 목록 순서. 원본 순서가 아닌 것을 고르면 전체 글모음·섹션별/작성자별 글모음·복사·인쇄도 같은 순서를 따른다.
// 원문데이터.json과 게시물목록.csv는 항상 원본 순서다.
export function orderedPosts(mode) {
  const list = [...S.project.posts];
  const text = (a, b) => {
    if (!a !== !b) return a ? -1 : 1; // 값이 없는 글은 뒤로
    return String(a || "").localeCompare(String(b || ""), "ko");
  };
  if (mode === "section") {
    const order = new Map(S.project.sections.map((s, i) => [s.id, i]));
    list.sort((a, b) => order.get(a.sectionId) - order.get(b.sectionId));
  } else if (mode === "author")
    list.sort((a, b) => text(a.authorOriginal, b.authorOriginal));
  else if (mode === "title")
    list.sort((a, b) => text(a.titleOriginal, b.titleOriginal));
  else if (mode === "date") {
    // 원문 날짜 문자열을 해석할 수 있을 때만 비교하고, 해석 못 하는 글은 원본 순서대로 뒤에 둔다.
    // 달별 묶기와 같은 해석(readDate)을 쓴다. 글마다 한 번만 읽는다.
    const times = new Map(list.map((p) => [p, readDate(p.createdAtOriginal)?.time ?? Infinity]));
    list.sort((a, b) => {
      const x = times.get(a),
        y = times.get(b);
      return x === y ? 0 : x < y ? -1 : 1;
    });
  }
  return list;
}

// ‘작성일 순’에서 작성일을 읽지 못한 글 수. 순서가 바뀐 것처럼 보이지 않게 화면과 문서 안내에 쓴다.
export function undatedCount() {
  return S.project.posts.filter((p) => !readDate(p.createdAtOriginal)).length;
}
// 순서를 골랐을 때 목록 아래에 붙이는 안내. 작성일을 읽지 못한 글이 있으면 사실대로 적는다.
export function orderNote(mode) {
  if (!mode) return "";
  const same = " · 전체 글모음·복사·인쇄도 이 순서";
  if (mode !== "date") return same;
  const unread = undatedCount();
  if (!unread) return same;
  if (unread === S.project.posts.length)
    return " · 작성일을 읽을 수 있는 글이 없어 원본 순서 그대로입니다";
  return `${same} · 작성일을 읽지 못한 글 ${unread}개는 원본 순서대로 뒤에 두었습니다`;
}

export function options() {
  let sortMode = $("sortOrder").value;
  // 작성일을 하나도 읽지 못했으면 순서가 원본과 같다. 문서에 ‘작성일 순’이라고 적지 않는다.
  if (sortMode === "date" && undatedCount() === S.project.posts.length) sortMode = "";
  return {
    author: $("showAuthor").checked,
    date: $("showDate").checked,
    anonymize: $("anonymizeAuthors").checked,
    comments: $("showComments").checked,
    order: sortMode ? orderedPosts(sortMode).map((p) => p.id) : null,
    orderLabel: sortMode
      ? $("sortOrder").selectedOptions[0].textContent.trim()
      : "",
  };
}

// 저장·복사·인쇄 문서에 나갈 작성자 표기. 가리기를 켜면 ‘작성자N’으로 바꾼다.
// 화면의 목록·배지는 검토를 위해 원래 이름을 그대로 보여 준다.
export function shownAuthor(p) {
  if (!p.authorOriginal || !$("anonymizeAuthors").checked)
    return p.authorOriginal;
  return authorAliases(S.project).get(p.authorOriginal);
}

export function getExportBaseName() {
  const custom = $("exportName")?.value.trim();
  if (custom) {
    return safeName(custom) + "_패들렛정리";
  }
  return "패들렛정리_" + S.project.projectId;
}

export function checkSave() {
  if (!S.project || !S.project.posts.some((p) => p.selected))
    throw Error("먼저 저장할 게시물을 하나 이상 체크해 주세요.");
}
