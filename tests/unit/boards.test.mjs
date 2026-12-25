// Developer-only unit tests (no browser): assets/js/boards.js — 여러 보드 합치기의 기본 약속.
// 번호를 겹치지 않게 다시 매기는지, 이미 있는 글을 건드리지 않는지, 저장했다 다시 읽어도 같은지를 본다.
// 작성일을 읽는 표기 하나하나(readDate·monthOf·monthGroups)는 화면 시험 tests/boards.cjs가 본다.
// 여기서는 아주 긴 날짜 칸이 계산을 붙잡지 않는지와, 그때 쓰는 표기 몇 가지가 그대로 읽히는지만 본다.
import test from "node:test";
import assert from "node:assert/strict";
import { load, post, project, attachment } from "./load.mjs";

const B = await load("boards");
const clone = (value) => JSON.parse(JSON.stringify(value));

// 글 n편짜리 가상 보드 파일 하나. tag가 다르면 내용이 다른 보드다.
const boardFile = (tag, n, over = {}) =>
  project(
    Array.from({ length: n }, (_, i) =>
      post(i + 1, { titleOriginal: `${tag} 글 ${i + 1}`, bodyOriginal: `${tag} 본문 ${i + 1}`, bodyOrganized: `${tag} 본문 ${i + 1}`, sectionId: i % 2 ? "S-002" : "S-001" }),
    ),
    { board: { title: `${tag}.csv`, provenance: "export-file" }, ...over },
  );

test("cleanBoardTitle·boardTitleFrom: 한 줄로 다듬고, 섹션과 잇는 기호는 빼고, 비면 ‘보드’", () => {
  assert.equal(B.cleanBoardTitle("  9월\n 독서  보드 "), "9월 독서 보드");
  assert.equal(B.cleanBoardTitle("가 › 나"), "가 - 나");
  assert.equal(B.cleanBoardTitle(""), "보드");
  assert.equal(B.cleanBoardTitle(null), "보드");
  assert.equal([...B.cleanBoardTitle("가".repeat(200))].length, B.BOARD_TITLE_LIMIT);
  assert.equal(B.boardTitleFrom("가상보드_9월독서.csv"), "가상보드_9월독서");
  assert.equal(B.boardTitleFrom("가상.보드.XLSX"), "가상.보드");
  assert.equal(B.boardTitleFrom("확장자없음"), "확장자없음");
});

test("fingerprint: 글 내용이 같으면 같고, 한 글자라도 다르면 다르다", () => {
  const a = boardFile("독서", 3).posts;
  assert.equal(B.fingerprint(a), B.fingerprint(clone(a)));
  const changed = clone(a);
  changed[1].bodyOriginal += "!";
  assert.notEqual(B.fingerprint(a), B.fingerprint(changed));
  assert.notEqual(B.fingerprint(a), B.fingerprint(a.slice(0, 2)));
  // 선택 여부나 고친 정리본은 지문에 들어가지 않는다(같은 파일을 다시 올린 것으로 알아본다).
  const touched = clone(a);
  touched[0].selected = false;
  touched[0].bodyOrganized = "고친 글";
  assert.equal(B.fingerprint(a), B.fingerprint(touched));
});

test("보드가 하나뿐인 자료에는 아무것도 더하지 않는다", () => {
  const one = boardFile("독서", 2);
  assert.equal(B.isMerged(one), false);
  assert.equal(one.boards, undefined);
  const rows = B.boardStats(one);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "");
  assert.equal(rows[0].title, "독서");
  assert.equal(rows[0].posts, 2);
  assert.deepEqual(rows[0].postIds, ["P-0001", "P-0002"]);
  assert.equal(B.readBoards(one), null);
});

test("appendBoard: 글·섹션·첨부 번호를 겹치지 않게 이어 매기고 서로의 연결을 지킨다", () => {
  const base = boardFile("독서", 3);
  base.attachments = [attachment(1, ["P-0002"])];
  base.posts[1].attachmentIds = ["A-0001"];
  const part = boardFile("과학", 2);
  part.attachments = [attachment(1, ["P-0001"]), attachment(2, ["P-0001", "P-0002"])];
  part.posts[0].attachmentIds = ["A-0001", "A-0002"];
  part.posts[1].attachmentIds = ["A-0002"];
  const partBefore = clone(part);

  const result = B.appendBoard(base, part);
  assert.equal(result.added, true);
  assert.deepEqual([result.board.id, result.board.title], ["B-02", "과학"]);
  assert.equal(B.isMerged(base), true);
  assert.deepEqual(base.boards.map((b) => [b.id, b.title]), [["B-01", "독서"], ["B-02", "과학"]]);

  assert.deepEqual(base.posts.map((p) => p.id), ["P-0001", "P-0002", "P-0003", "P-0004", "P-0005"]);
  assert.deepEqual(base.posts.map((p) => p.boardId), ["B-01", "B-01", "B-01", "B-02", "B-02"]);
  assert.deepEqual(base.sections.map((s) => s.id), ["S-001", "S-002", "S-003", "S-004"]);
  assert.deepEqual(base.attachments.map((a) => a.id), ["A-0001", "A-0002", "A-0003"]);
  // 새로 붙은 글은 자기 보드의 섹션·첨부를 가리킨다.
  assert.deepEqual(base.posts.slice(3).map((p) => p.sectionId), ["S-003", "S-004"]);
  assert.deepEqual(base.posts[3].attachmentIds, ["A-0002", "A-0003"]);
  assert.deepEqual(base.posts[4].attachmentIds, ["A-0003"]);
  assert.deepEqual(base.attachments.map((a) => a.postIds), [["P-0002"], ["P-0004"], ["P-0004", "P-0005"]]);
  // 모든 연결이 실제로 있는 번호를 가리킨다.
  const postIds = new Set(base.posts.map((p) => p.id));
  const sectionIds = new Set(base.sections.map((s) => s.id));
  const attachmentIds = new Set(base.attachments.map((a) => a.id));
  for (const p of base.posts) {
    assert.ok(sectionIds.has(p.sectionId), p.id);
    for (const id of p.attachmentIds) assert.ok(attachmentIds.has(id), p.id + " → " + id);
  }
  for (const a of base.attachments) for (const id of a.postIds) assert.ok(postIds.has(id), a.id + " → " + id);
  // 글 내용은 그대로 옮긴다.
  assert.deepEqual(base.posts.slice(3).map((p) => p.bodyOriginal), ["과학 본문 1", "과학 본문 2"]);
  // 섹션 이름 앞에 보드 이름이 붙는다.
  assert.deepEqual(base.sections.map((s) => s.name), ["독서 › 1모둠", "독서 › 2모둠", "과학 › 1모둠", "과학 › 2모둠"]);
  assert.match(base.board.title, /2개/);
  assert.equal(base.coverage.observedPosts, 5);
  // 붙인 쪽 자료(part)는 고치지 않는다.
  assert.deepEqual(part, partBefore);
});

test("appendBoard: 이미 있는 글의 번호·선택·고친 내용을 건드리지 않는다", () => {
  const base = boardFile("독서", 3);
  base.posts[0].selected = false;
  base.posts[2].bodyOrganized = "선생님이 고친 글";
  base.posts[2].organizedEdited = true;
  const before = clone(base.posts);
  B.appendBoard(base, boardFile("과학", 2));
  for (const [i, old] of before.entries()) {
    const now = { ...base.posts[i] };
    assert.equal(now.boardId, "B-01");
    delete now.boardId;
    assert.deepEqual(now, old);
  }
});

test("appendBoard: 내용이 같은 보드는 다시 넣지 않는다(이름이 달라도)", () => {
  const base = boardFile("독서", 3);
  const again = B.appendBoard(base, clone(boardFile("독서", 3)), { title: "다른 이름" });
  assert.equal(again.added, false);
  assert.equal(again.same.title, "독서");
  assert.equal(base.posts.length, 3);
  assert.equal(base.boards, undefined);

  B.appendBoard(base, boardFile("과학", 2));
  const snapshot = clone(base);
  const second = B.appendBoard(base, boardFile("과학", 2));
  assert.deepEqual([second.added, second.same.id], [false, "B-02"]);
  assert.deepEqual(base, snapshot);
});

test("appendBoard: 이름이 같은 보드에는 번호를 붙여 구별한다", () => {
  const base = boardFile("독서", 2);
  const second = B.appendBoard(base, boardFile("과학", 2), { title: "독서" });
  const third = B.appendBoard(base, boardFile("미술", 2), { title: "독서" });
  assert.deepEqual([second.board.title, third.board.title], ["독서 (2)", "독서 (3)"]);
  assert.equal(new Set(base.boards.map((b) => b.title)).size, 3);
});

test("appendBoard: 보드 수 한도를 넘으면 아무것도 바꾸지 않고 알려 준다", () => {
  const base = boardFile("보드1", 1);
  for (let n = 2; n <= B.BOARD_LIMIT; n++) assert.equal(B.appendBoard(base, boardFile("보드" + n, 1)).added, true);
  assert.equal(base.boards.length, B.BOARD_LIMIT);
  const snapshot = clone(base);
  assert.throws(() => B.appendBoard(base, boardFile("넘치는 보드", 1)), new RegExp(`${B.BOARD_LIMIT}개까지`));
  assert.deepEqual(base, snapshot);
  // 번호는 끝까지 겹치지 않는다.
  assert.equal(new Set(base.posts.map((p) => p.id)).size, B.BOARD_LIMIT);
  assert.equal(base.boards.at(-1).id, "B-" + String(B.BOARD_LIMIT).padStart(2, "0"));
});

test("renameBoard: 섹션 이름이 따라 바뀌고, 겹치는 이름에는 번호가 붙고, 없는 보드는 그대로 둔다", () => {
  const base = boardFile("독서", 2);
  B.appendBoard(base, boardFile("과학", 2));
  assert.equal(B.renameBoard(base, "B-02", "  10월 › 과학 "), "10월 - 과학");
  assert.deepEqual(base.sections.map((s) => s.name), ["독서 › 1모둠", "독서 › 2모둠", "10월 - 과학 › 1모둠", "10월 - 과학 › 2모둠"]);
  assert.equal(B.renameBoard(base, "B-02", "독서"), "독서 (2)");
  assert.equal(B.renameBoard(base, "B-01", "독서"), "독서");
  const snapshot = clone(base);
  assert.equal(B.renameBoard(base, "B-09", "없는 보드"), "");
  assert.deepEqual(base, snapshot);
});

test("boardStats: 합친 자료는 보드마다 글 수·체크한 글 수·글 번호를 따로 센다", () => {
  const base = boardFile("독서", 3);
  base.posts[0].selected = false;
  B.appendBoard(base, boardFile("과학", 2));
  const rows = B.boardStats(base);
  assert.deepEqual(rows.map((r) => [r.id, r.title, r.posts, r.selected, r.sections]), [
    ["B-01", "독서", 3, 2, 2],
    ["B-02", "과학", 2, 2, 2],
  ]);
  assert.deepEqual(rows[1].postIds, ["P-0004", "P-0005"]);
});

test("readBoards·restoreBoards: 저장한 보드 기록을 다시 읽으면 같은 구성이 된다", () => {
  const merged = boardFile("독서", 3);
  B.appendBoard(merged, boardFile("과학", 2), { notes: ["가상 메모"] });
  const saved = B.readBoards(clone(merged));
  assert.deepEqual(saved.boards.map((b) => [b.id, b.title]), [["B-01", "독서"], ["B-02", "과학"]]);
  assert.deepEqual(saved.postBoards, ["B-01", "B-01", "B-01", "B-02", "B-02"]);

  // 저장 파일을 다시 읽어 만든 자료: 글과 섹션(저장된 이름)은 있고 보드 기록은 아직 없다.
  const reopened = clone(merged);
  delete reopened.boards;
  for (const p of reopened.posts) delete p.boardId;
  for (const s of reopened.sections) {
    delete s.boardId;
    delete s.localName;
  }
  assert.equal(B.restoreBoards(reopened, saved), true);
  assert.deepEqual(reopened.boards, merged.boards);
  assert.deepEqual(reopened.posts, merged.posts);
  assert.deepEqual(reopened.sections, merged.sections);
  assert.equal(B.restoreBoards(boardFile("독서", 1), null), false);
  // 글 수가 맞지 않으면 입히지 않는다.
  assert.throws(() => B.restoreBoards(boardFile("독서", 2), saved), /보드 기록이 깨져/);
});

test("readBoards: 손댄 흔적이 있는 보드 기록은 열지 않는다", () => {
  const merged = boardFile("독서", 2);
  B.appendBoard(merged, boardFile("과학", 2));
  const broken = (change) => {
    const copy = clone(merged);
    change(copy);
    assert.throws(() => B.readBoards(copy), /보드 기록이 깨져/);
  };
  broken((p) => (p.boards = "B-01"));
  broken((p) => (p.boards = []));
  broken((p) => (p.boards[1].id = "B-07"));
  broken((p) => (p.boards[0] = null));
  broken((p) => (p.boards[0].title = 123));
  broken((p) => (p.boards[0].notes = "메모"));
  broken((p) => (p.boards = Array.from({ length: B.BOARD_LIMIT + 1 }, (_, i) => ({ id: "B-" + String(i + 1).padStart(2, "0"), title: "보드" }))));
  broken((p) => (p.posts[0].boardId = "B-03"));
  broken((p) => delete p.posts[1].boardId);
  // 한 보드의 글이 흩어져 있으면(B-02 다음에 B-01) 손댄 파일이다.
  broken((p) => ([p.posts[1].boardId, p.posts[2].boardId] = ["B-02", "B-01"]));
});

test("readDate: 아주 긴 날짜 칸 하나가 계산을 붙잡지 않는다(시간이 길이의 제곱으로 늘지 않는다)", () => {
  // 조작된 파일의 날짜 칸: 날짜 뒤에 쉼표·빈칸·T가 수만 자 이어지고 시각이 아닌 글자로 끝난다.
  // 고치기 전에는 6만 자에 10초가 넘게 걸렸다(8천 자 0.2초, 3만 2천 자 3.7초).
  const n = 60000;
  const tails = [", ".repeat(n / 2) + "x", " ".repeat(n) + "x", ",".repeat(n), "T".repeat(n) + "x", " (화) ".repeat(n / 5), " 3시" + " ".repeat(n) + "x", " 오후" + " ".repeat(n) + "x"];
  for (const tail of tails) {
    const started = performance.now();
    const read = B.readDate("2026-10-20" + tail);
    const ms = performance.now() - started;
    assert.ok(ms < 1000, `${JSON.stringify(tail.slice(0, 6))}… ${n}자: ${Math.round(ms)}ms`);
    // 날짜는 그대로 읽는다(달을 잃지 않는다).
    assert.deepEqual([read.year, read.month], [2026, 10]);
  }
  for (const whole of [" ".repeat(n) + "2026", "2026" + " ".repeat(n) + "x", "2026-10" + " ".repeat(n) + "x", "2026 ".repeat(n / 5)]) {
    const started = performance.now();
    B.readDate(whole);
    assert.ok(performance.now() - started < 1000, JSON.stringify(whole.slice(0, 8)));
  }
  // 날짜 뒤의 구분 글자와 시각 표기는 전처럼 읽는다.
  const time = (text) => B.readDate(text)?.time ?? null;
  const base = time("2026-10-20 15:21");
  assert.equal(typeof base, "number");
  for (const same of [
    "2026-10-20T15:21",
    "2026-10-20, 15:21",
    "2026-10-20 ,  15:21",
    "2026-10-20 T 15:21",
    "2026.10.20 (화) 15:21",
    "2026.10.20 (화), 15:21",
    "2026년 10월 20일 화요일 오후 3시 21분",
    "2026년 10월 20일, 오후 3시 21분",
    "2026. 10. 20. 오후 3:21:00",
    "2026-10-20 3:21 pm",
    "2026-10-20 15:21" + " ".repeat(200) + "뒤에 붙은 긴 글",
  ])
    assert.equal(time(same), base, same);
  assert.equal(time("2026-10-20 15:21:00 UTC"), time("2026-10-20T15:21:00Z"));
  assert.equal(time("2026-10-20 15:21 KST"), time("2026-10-20T06:21:00Z"));
  assert.equal(time("2026-10-20T15:21:00+09:00"), time("2026-10-20T06:21:00Z"));
  // 시각이 아닌 꼬리는 날짜만 읽는다(시각을 지어내지 않는다).
  assert.equal(time("2026-10-20, , , x"), time("2026-10-20"));
});
