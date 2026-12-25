// 여러 보드 합치기: 따로 내보낸 패들렛 파일 여러 개를 한 작업 자료로 잇는다.
// 화면(DOM)에 의존하지 않는 계산만 둔다. 이미 있는 글의 ID·선택·고친 내용은 건드리지 않고 뒤에 이어 붙인다.
// 보드가 둘 이상이면 섹션 이름 앞에 보드 이름을 붙여(“보드 › 섹션”) 어느 보드의 글인지 어디서나 보이게 한다.
// 보드가 하나뿐인 자료에는 아무것도 더하지 않는다(project.boards가 없다).
import { LIMITS } from "./config.js?v=2026.12.24";
import { utf8, sizeLabel } from "./security.js?v=2026.12.24";

export const BOARD_LIMIT = 20;
export const BOARD_TITLE_LIMIT = 60;
export const POST_LIMIT = LIMITS.entries * 4;
export const BOARD_SEP = " › ";
export const NO_MONTH = "날짜를 알 수 없는 글";

const clip = (value, max) => [...String(value ?? "")].slice(0, max).join("");

// 보드 이름: 한 줄로, 섹션 이름과 잇는 기호(›)는 빼고, 60자까지. 비면 ‘보드’.
export function cleanBoardTitle(value) {
  return (
    clip(
      String(value ?? "")
        .replace(/›/g, "-")
        .replace(/\s+/g, " ")
        .trim(),
      BOARD_TITLE_LIMIT,
    ).trim() || "보드"
  );
}
// 파일 이름에서 보드 이름을 만든다(확장자만 뗀다. 없는 정보를 지어내지 않는다).
export const boardTitleFrom = (fileName) =>
  cleanBoardTitle(String(fileName ?? "").replace(/\.(csv|xlsx|json)$/i, ""));

function uniqueTitle(title, taken) {
  if (!taken.has(title)) return title;
  for (let n = 2; ; n++) {
    const tail = ` (${n})`;
    const next = clip(title, BOARD_TITLE_LIMIT - tail.length).trim() + tail;
    if (!taken.has(next)) return next;
  }
}

// 같은 파일을 두 번 합치지 않게 글 내용으로 만든 지문. 글 수와 제목·본문·작성자·작성일이 모두 같으면 같은 보드로 본다.
export function fingerprint(posts) {
  let h = 0x811c9dc5;
  for (const p of posts)
    for (const part of [p.titleOriginal, p.bodyOriginal, p.authorOriginal, p.createdAtOriginal]) {
      const s = String(part ?? "") + "\u0001";
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
    }
  return posts.length + ":" + h.toString(16);
}

export const isMerged = (project) => Array.isArray(project?.boards) && project.boards.length > 1;

// 섹션 이름을 보드 구성에 맞게 다시 적는다. 보드가 하나면 원래 이름 그대로, 둘 이상이면 “보드 › 섹션”.
export function nameSections(project) {
  if (!Array.isArray(project.boards)) return;
  const titles = new Map(project.boards.map((b) => [b.id, b.title]));
  const many = project.boards.length > 1;
  for (const s of project.sections) {
    const local = String(s.localName ?? "");
    s.name = many ? (local ? titles.get(s.boardId) + BOARD_SEP + local : titles.get(s.boardId)) : local;
  }
}

const boardId = (n) => "B-" + String(n).padStart(2, "0");

// 보드 하나짜리 자료에 보드 기록을 단다(합치기 전의 준비). 이미 있으면 그대로 둔다.
export function toBoards(project, info = {}) {
  if (Array.isArray(project.boards)) return project.boards[0];
  const board = {
    id: boardId(1),
    title: cleanBoardTitle(info.title ?? boardTitleFrom(project.board?.title)),
    sourceFile: String(info.sourceFile ?? project.posts[0]?.provenance?.sourceFile ?? project.board?.title ?? ""),
    sheet: String(info.sheet ?? project.posts[0]?.provenance?.sheet ?? ""),
    notes: [...(info.notes || [])],
  };
  project.boards = [board];
  for (const p of project.posts) p.boardId = board.id;
  for (const s of project.sections) {
    s.boardId = board.id;
    s.localName = String(s.name ?? "");
  }
  nameSections(project);
  return board;
}

const textBytes = (posts) => posts.reduce((n, p) => n + utf8(p.bodyOriginal || "").length, 0);
const renumber = (id, offset, width) => id.slice(0, 2) + String(Number(id.slice(2)) + offset).padStart(width, "0");

// part(파일 하나를 읽어 만든 자료)를 base 뒤에 이어 붙인다.
//   돌려주는 값: { added:true, board } 또는 { added:false, same:이미 있는 보드 }(내용이 같은 보드는 다시 넣지 않는다)
//   한도를 넘으면 아무것도 바꾸지 않고 오류를 던진다.
export function appendBoard(base, part, info = {}) {
  const mark = fingerprint(part.posts);
  const same = boardStats(base).find(
    (b) => fingerprint(b.id ? base.posts.filter((p) => p.boardId === b.id) : base.posts) === mark,
  );
  if (same) return { added: false, same: { id: same.id, title: same.title } };
  if ((base.boards?.length || 1) >= BOARD_LIMIT)
    throw Error(`보드는 ${BOARD_LIMIT}개까지 합칠 수 있습니다. 나머지는 따로 정리해 주세요.`);
  if (base.posts.length + part.posts.length > POST_LIMIT)
    throw Error(`합친 글이 ${POST_LIMIT.toLocaleString("ko-KR")}편을 넘습니다. 보드를 나눠 따로 정리해 주세요.`);
  if (textBytes(base.posts) + textBytes(part.posts) > LIMITS.text)
    throw Error(`합친 글 전체가 ${sizeLabel(LIMITS.text)}를 넘습니다. 보드를 나눠 따로 정리해 주세요.`);
  toBoards(base);
  const board = {
    id: boardId(base.boards.length + 1),
    title: uniqueTitle(
      cleanBoardTitle(info.title ?? boardTitleFrom(part.board?.title)),
      new Set(base.boards.map((b) => b.title)),
    ),
    sourceFile: String(info.sourceFile ?? part.board?.title ?? ""),
    sheet: String(info.sheet ?? part.posts[0]?.provenance?.sheet ?? ""),
    notes: [...(info.notes || [])],
  };
  const offset = { P: base.posts.length, A: base.attachments.length, S: base.sections.length };
  for (const s of part.sections)
    base.sections.push({ ...s, id: renumber(s.id, offset.S, 3), boardId: board.id, localName: String(s.name ?? "") });
  for (const p of part.posts)
    base.posts.push({
      ...p,
      id: renumber(p.id, offset.P, 4),
      sectionId: renumber(p.sectionId, offset.S, 3),
      attachmentIds: p.attachmentIds.map((id) => renumber(id, offset.A, 4)),
      boardId: board.id,
    });
  for (const a of part.attachments)
    base.attachments.push({
      ...a,
      id: renumber(a.id, offset.A, 4),
      postIds: a.postIds.map((id) => renumber(id, offset.P, 4)),
    });
  base.boards.push(board);
  nameSections(base);
  base.board = { title: `여러 보드 합침 (${base.boards.length}개)`, provenance: "export-file" };
  base.coverage = { ...base.coverage, observedPosts: base.posts.length };
  return { added: true, board };
}

// 보드 이름을 바꾼다. 다른 보드와 겹치면 번호를 붙인다. 섹션 이름도 따라 바뀐다. 돌려주는 값: 실제로 정해진 이름.
export function renameBoard(project, id, title) {
  const board = project.boards?.find((b) => b.id === id);
  if (!board) return "";
  board.title = uniqueTitle(
    cleanBoardTitle(title),
    new Set(project.boards.filter((b) => b !== board).map((b) => b.title)),
  );
  nameSections(project);
  return board.title;
}

// 시각 뒤에 적힌 시간대를 분으로 바꾼다. 낱말(Z·UTC·GMT는 0, KST는 +9시간)과 숫자(+09:00, +0900, 낱말 뒤의 +9).
// 시간대로 볼 수 없으면 null(적힌 시각을 그대로 쓴다): 낱말 없이 시간만 적힌 “-3”, 14시간을 넘는 “15:21-16:00”(시간 범위) 등.
function zoneMinutes(word, offset) {
  const base = word ? (word.toLowerCase() === "kst" ? 540 : 0) : null;
  if (!offset) return base;
  const digits = offset.slice(1).replace(":", "");
  if (digits.length <= 2 && base === null) return null;
  const hours = +(digits.length <= 2 ? digits : digits.slice(0, -2)),
    minutes = digits.length <= 2 ? 0 : +digits.slice(-2);
  if (hours > 14 || minutes > 59) return base;
  return (offset[0] === "-" ? -1 : 1) * (hours * 60 + minutes);
}
// 원문에 적힌 작성일을 읽는다. 달별 묶기와 ‘작성일 순’이 같은 해석을 쓰도록 한곳에 둔다.
// 읽을 수 있으면 { year, month, time }(time은 순서 비교용 숫자), 읽을 수 없으면 null. 날짜를 지어내지 않는다.
// 읽는 표기: 2026-10-20, 2026-10-20 15:21, 2026-10-20T15:21:00+09:00, 2026/10/02 09:30, 2026. 10. 20. 오후 3:21:00,
// 2026년 10월 20일 (오후 3시 21분), 2026-10-20, 15:21, 2026-10-20 15:21:00 UTC(GMT·KST·GMT+0900 포함), 해와 달만 적힌 2026-09.
// 그 밖에는 브라우저가 읽고 그 해가 원문에 네 자리로 적혀 있을 때만 믿는다.
// 해가 두 자리인 10/20/26 같은 표기는 달과 날의 순서를 알 수 없어 읽지 않는다.
const TIME_SPAN = 80;
export function readDate(value) {
  const s = String(value ?? "").trim();
  if (!s) return null;
  const w = s.match(/^(\d{4})\s*[-./년]\s*(\d{1,2})(?!\d)(?:\s*[-./월]\s*(\d{1,2})(?!\d)\s*[일.]?)?/);
  if (w && +w[2] >= 1 && +w[2] <= 12) {
    // 적힌 글자를 그대로 따른다(시간대 계산으로 달이 바뀌지 않게).
    const year = +w[1],
      month = +w[2],
      day = w[3] && +w[3] >= 1 && +w[3] <= 31 ? +w[3] : 0;
    let hour = 0,
      minute = 0,
      second = 0,
      zone = null;
    // 시각은 날짜 바로 뒤 몇십 자 안에 있다. 그 뒤는 보지 않는다(아주 긴 칸 하나가 화면을 멈추지 않게).
    // 빈칸·쉼표는 자리마다 한 묶음만 받는다. 같은 글자를 받는 묶음을 나란히 두면 긴 쉼표 줄에 시간이 제곱으로 든다.
    const rest = day ? s.slice(w[0].length, w[0].length + TIME_SPAN) : "";
    const t = rest.match(
      /^[\s,]*(?:(?:\([^)]{1,4}\)|[월화수목금토일]요일)[\s,]*)?(?:T\s*)?(?:(오전|오후|am|pm)\s*)?(\d{1,2})\s*(?::\s*(\d{2})(?:\s*:\s*(\d{2})(?:[.,]\d+)?)?|시(?:\s*(\d{1,2})\s*분)?(?:\s*(\d{1,2})\s*초)?)\s*(오전|오후|am|pm)?\s*(?:(z|utc|gmt|kst)(?![a-z]))?\s*([+-]\d{2}:?\d{2}|[+-]\d{1,2}(?![\d:]))?/i,
    );
    if (t) {
      const half = (t[1] || t[7] || "").toLowerCase();
      let h = +t[2];
      const mi = +(t[3] ?? t[5] ?? 0),
        se = +(t[4] ?? t[6] ?? 0);
      const pm = half === "오후" || half === "pm",
        am = half === "오전" || half === "am";
      if ((pm || am) && h >= 1 && h <= 12) h = (h % 12) + (pm ? 12 : 0);
      if (h <= 23 && mi <= 59 && se <= 59) {
        hour = h;
        minute = mi;
        second = se;
        zone = zoneMinutes(t[8], t[9]);
      }
    }
    let time;
    if (zone !== null) {
      // 시간대가 적힌 시각은 그 시간대 기준의 절대 시각으로 비교한다.
      time = Date.UTC(year, month - 1, day || 1, hour, minute, second) - zone * 60000;
    } else time = new Date(year, month - 1, day || 1, hour, minute, second).getTime();
    return { year, month, time };
  }
  const t = Date.parse(s);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  // 브라우저는 “3”이나 “12345” 같은 숫자도 날짜로 읽는다. 읽어 낸 해가 원문에 네 자리로 적혀 있을 때만 믿는다.
  const inText = (year) => year >= 1900 && year <= 2200 && new RegExp(`(^|\\D)${year}(\\D|$)`).test(s);
  if (!inText(d.getFullYear()) && !inText(d.getUTCFullYear())) return null;
  return { year: d.getFullYear(), month: d.getMonth() + 1, time: t };
}
// 원문에 적힌 작성일에서 “2026-09” 같은 해·달을 읽는다. 읽을 수 없으면 ""(지어내지 않는다).
export function monthOf(value) {
  const d = readDate(value);
  return d ? `${d.year}-${String(d.month).padStart(2, "0")}` : "";
}
export const monthLabel = (key) => (key ? `${+key.slice(0, 4)}년 ${+key.slice(5)}월` : NO_MONTH);

// 달별 글 묶음(이른 달부터, 날짜를 알 수 없는 글은 맨 뒤).
export function monthGroups(posts) {
  const byMonth = new Map();
  for (const p of posts) {
    const key = monthOf(p.createdAtOriginal);
    if (!byMonth.has(key)) byMonth.set(key, []);
    byMonth.get(key).push(p.id);
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => !a - !b || a.localeCompare(b))
    .map(([key, ids]) => ({ key, label: monthLabel(key), ids }));
}

// 보드별 글 수와 날짜 범위. 보드 기록이 없는 자료(보드 하나)는 한 줄로 돌려준다.
export function boardStats(project) {
  const boards = Array.isArray(project.boards)
    ? project.boards
    : [
        {
          id: "",
          title: boardTitleFrom(project.board?.title),
          sourceFile: project.posts[0]?.provenance?.sourceFile || project.board?.title || "",
          sheet: "",
          notes: [],
        },
      ];
  return boards.map((b) => {
    const posts = b.id ? project.posts.filter((p) => p.boardId === b.id) : project.posts;
    const months = posts.map((p) => monthOf(p.createdAtOriginal)).filter(Boolean).sort();
    return {
      id: b.id,
      title: b.title,
      sourceFile: b.sourceFile,
      sheet: b.sheet,
      notes: b.notes || [],
      posts: posts.length,
      selected: posts.filter((p) => p.selected).length,
      postIds: posts.map((p) => p.id),
      sections: new Set(posts.map((p) => p.sectionId)).size,
      from: months[0] || "",
      to: months.at(-1) || "",
      undated: posts.length - months.length,
    };
  });
}

const BROKEN = "보드 기록이 깨져 있어 이 파일을 열 수 없습니다. 파일을 고치지 않았는지 확인해 주세요.";

// 저장해 둔 JSON(이어하기 파일·원문데이터)에 적힌 보드 기록을 읽어 검사한다. 없으면 null.
//   돌려주는 값: { boards:[{ id, title, sourceFile, sheet, notes }], postBoards:[글 순서대로 보드 ID] }
export function readBoards(source) {
  if (source?.boards === undefined || source?.boards === null) return null;
  const list = source.boards;
  if (!Array.isArray(list) || !list.length || list.length > BOARD_LIMIT) throw Error(BROKEN);
  const line = (v, max) => {
    if (v === undefined || v === null) return "";
    if (typeof v !== "string" || v.length > max) throw Error(BROKEN);
    return v;
  };
  const taken = new Set();
  const boards = list.map((b, i) => {
    if (!b || typeof b !== "object" || b.id !== boardId(i + 1)) throw Error(BROKEN);
    const title = uniqueTitle(cleanBoardTitle(line(b.title, 200)), taken);
    taken.add(title);
    if (b.notes !== undefined && (!Array.isArray(b.notes) || b.notes.length > 10)) throw Error(BROKEN);
    return {
      id: b.id,
      title,
      sourceFile: line(b.sourceFile, 300),
      sheet: line(b.sheet, 300),
      notes: (b.notes || []).map((n) => line(n, 500)),
    };
  });
  const ids = new Set(boards.map((b) => b.id));
  const postBoards = source.posts.map((p) => {
    if (!ids.has(p?.boardId)) throw Error(BROKEN);
    return p.boardId;
  });
  // 보드는 글 순서대로 이어져 있어야 한다(한 보드의 글이 흩어져 있으면 손댄 파일이다).
  let last = 0;
  for (const id of postBoards) {
    const n = Number(id.slice(2));
    if (n < last) throw Error(BROKEN);
    last = n;
  }
  return { boards, postBoards };
}

// 다시 만든 자료(project)에 readBoards()의 결과를 입힌다.
export function restoreBoards(project, saved) {
  if (!saved) return false;
  if (saved.postBoards.length !== project.posts.length) throw Error(BROKEN);
  project.boards = saved.boards.map((b) => ({ ...b, notes: [...b.notes] }));
  project.posts.forEach((p, i) => {
    p.boardId = saved.postBoards[i];
  });
  const titles = new Map(project.boards.map((b) => [b.id, b.title]));
  const many = project.boards.length > 1;
  for (const s of project.sections) {
    const first = project.posts.find((p) => p.sectionId === s.id);
    s.boardId = first ? first.boardId : project.boards[0].id;
    const title = titles.get(s.boardId);
    const name = String(s.name ?? "");
    // 저장할 때 붙인 “보드 › ”를 떼어 원래 섹션 이름을 되찾는다.
    s.localName = !many ? name : name === title ? "" : name.startsWith(title + BOARD_SEP) ? name.slice((title + BOARD_SEP).length) : name;
  }
  nameSections(project);
  if (many) project.board = { title: `여러 보드 합침 (${project.boards.length}개)`, provenance: "export-file" };
  return true;
}
