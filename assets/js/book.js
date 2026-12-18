// 문집: 체크한 글을 표지·머리말·차례·묶음(장)으로 엮는 인쇄용 문서의 뼈대를 만든다.
// 화면(DOM)에 의존하지 않는 계산만 둔다. 게시물 자료는 읽기만 하고 고치지 않는다.
// 없는 정보(작성자·작성일)는 지어내지 않고 그 줄을 뺀다.
import { monthOf, monthLabel, NO_MONTH } from "./boards.js?v=2026.12.18-8";

export const BOOK_LIMITS = { title: 60, line: 60, preface: 2000 };
// 묶는 기준: 섹션(모둠) · 글쓴이 · 보드(여러 보드를 합친 자료) · 달(작성일) · 묶지 않기.
export const BOOK_GROUPS = ["section", "author", "board", "month", "none"];
export const BOOK_BREAKS = ["chapter", "post", "none"];
export const BOOK_DEFAULTS = {
  title: "",
  subtitle: "",
  editor: "",
  date: "",
  preface: "",
  group: "section",
  breaks: "chapter",
  toc: true,
  images: true,
  large: false,
};
export const NO_TITLE = "(제목 없음)";
const NO_SECTION = "그 밖의 글";
const NO_AUTHOR = "글쓴이를 알 수 없는 글";

const clip = (value, max) => [...String(value ?? "")].slice(0, max).join("");
const oneLine = (value, max) => clip(String(value ?? "").replace(/\s+/g, " ").trim(), max);

// 입력 칸이나 이어하기 파일에서 온 설정을 정해진 모양으로 다듬는다. 모르는 값은 기본값으로 돌린다.
export function cleanBook(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    title: oneLine(r.title, BOOK_LIMITS.title),
    subtitle: oneLine(r.subtitle, BOOK_LIMITS.line),
    editor: oneLine(r.editor, BOOK_LIMITS.line),
    date: oneLine(r.date, BOOK_LIMITS.line),
    preface: clip(String(r.preface ?? "").replace(/\r\n?/g, "\n"), BOOK_LIMITS.preface).trim(),
    group: BOOK_GROUPS.includes(r.group) ? r.group : BOOK_DEFAULTS.group,
    breaks: BOOK_BREAKS.includes(r.breaks) ? r.breaks : BOOK_DEFAULTS.breaks,
    toc: r.toc !== false,
    images: r.images !== false,
    large: r.large === true,
  };
}

// 문집의 뼈대.
//   posts     실을 글(체크한 글)을 실을 순서대로.
//   settings  cleanBook()을 거친 설정.
//   view      { author, date, comments } 표시 여부와 authorOf(글) → 문서에 나갈 작성자 표기(이름 가리기 반영).
//   images    Map(글 ID → [{ assetId, name }]) 그 글에 연결된 첨부 가운데 실을 수 있는 그림.
// 돌려주는 값: { title, chapters:[{ title, pieces:[…] }], grouped, pieces, images, bylines }
export function bookModel(project, posts, settings, view = {}, images = new Map()) {
  const authorOf = view.authorOf || ((p) => p.authorOriginal);
  const sectionName = new Map(project.sections.map((s) => [s.id, String(s.name ?? "").trim()]));
  const order = new Map(project.sections.map((s, i) => [s.id, i]));
  const buckets = new Map();
  const put = (key, title, rank, post) => {
    if (!buckets.has(key)) buckets.set(key, { title, rank, posts: [] });
    buckets.get(key).posts.push(post);
  };
  for (const p of posts) {
    if (settings.group === "section") {
      const name = sectionName.get(p.sectionId) || "";
      // 섹션 이름이 없는 글은 한 묶음으로 모아 맨 뒤에 둔다.
      if (name) put("s:" + p.sectionId, name, order.get(p.sectionId) ?? 0, p);
      else put("s:", NO_SECTION, Infinity, p);
    } else if (settings.group === "author") {
      const name = String(authorOf(p) ?? "").trim();
      if (name) put("a:" + name, name, name, p);
      else put("a:", NO_AUTHOR, null, p);
    } else if (settings.group === "board") {
      // 보드 기록은 여러 보드를 합친 자료에만 있다. 없으면 나눌 기준이 없는 것으로 본다.
      const index = (project.boards || []).findIndex((b) => b.id === p.boardId);
      if (index >= 0) put("b:" + p.boardId, project.boards[index].title, index, p);
      else put("b:", "", Infinity, p);
    } else if (settings.group === "month") {
      const key = monthOf(p.createdAtOriginal);
      if (key) put("m:" + key, monthLabel(key), key, p);
      else put("m:", NO_MONTH, null, p);
    } else put("all", "", 0, p);
  }
  let list = [...buckets.entries()].map(([key, b]) => ({ key, ...b }));
  if (settings.group === "section" || settings.group === "board") list.sort((a, b) => a.rank - b.rank);
  else if (settings.group === "month")
    list.sort((a, b) => (a.rank === null) - (b.rank === null) || String(a.rank).localeCompare(String(b.rank)));
  else if (settings.group === "author")
    list.sort((a, b) => (a.rank === null) - (b.rank === null) || String(a.rank).localeCompare(String(b.rank), "ko", { numeric: true }));
  // 나눌 기준이 없으면(전부 섹션 없음, 전부 작성자 없음, ‘나누지 않기’) 묶음 제목 없이 이어서 싣는다.
  const grouped = settings.group !== "none" && !(list.length === 1 && ["s:", "a:", "b:", "m:"].includes(list[0].key));
  let no = 0,
    imageCount = 0,
    bylines = 0;
  const chapters = list.map((b) => ({
    title: grouped ? b.title : "",
    pieces: b.posts.map((p) => {
      const author = view.author === false ? "" : String(authorOf(p) ?? "").trim();
      // 작성자별로 묶으면 묶음 제목이 곧 글쓴이이므로 글마다 되풀이하지 않는다.
      const byline = grouped && settings.group === "author" ? "" : author;
      if (byline) bylines++;
      const pics = settings.images ? images.get(p.id) || [] : [];
      imageCount += pics.length;
      return {
        no: ++no,
        id: p.id,
        title: String(p.titleOriginal ?? "").trim() || NO_TITLE,
        byline,
        date: view.date === false ? "" : String(p.createdAtOriginal ?? "").trim(),
        body: p.bodyOrganized || "",
        comments: view.comments && p.commentsPlain ? p.commentsPlain : "",
        images: pics,
      };
    }),
  }));
  return {
    title: settings.title,
    chapters,
    grouped,
    pieces: no,
    images: imageCount,
    bylines,
  };
}

// 차례에 들어갈 줄. 쪽 번호는 브라우저가 인쇄할 때 정하므로 알 수 없다. 대신 글 번호를 적는다.
export function bookOutline(model) {
  const lines = [];
  for (const c of model.chapters) {
    if (c.title) lines.push({ kind: "chapter", text: c.title, count: c.pieces.length });
    for (const p of c.pieces) lines.push({ kind: "piece", no: p.no, text: p.title, byline: p.byline });
  }
  return lines;
}
