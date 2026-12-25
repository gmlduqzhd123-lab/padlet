// Developer-only unit tests (no browser): assets/js/book.js — 문집의 뼈대(묶는 기준·번호·없는 정보는 빼기).
// 가상 자료만 쓴다. 달(작성일)로 묶는 기준은 날짜 읽기에 달려 있어 여기서 정하지 않는다(화면 시험 tests/book.cjs가 본다).
import test from "node:test";
import assert from "node:assert/strict";
import { load, post, project } from "./load.mjs";

const { BOOK_LIMITS, BOOK_DEFAULTS, NO_TITLE, cleanBook, bookModel, bookOutline } = await load("book");
const settings = (over = {}) => cleanBook({ title: "가상 문집", ...over });
const titles = (model) => model.chapters.map((c) => c.title);
const ids = (model) => model.chapters.map((c) => c.pieces.map((p) => p.id));
// 섹션·작성자를 알 수 없는 글을 모은 맨 뒤 묶음의 이름표. 이름표 글자는 화면 문구라 다듬어질 수 있으므로 글자를 고정하지 않고
// 약속만 본다: 앞의 묶음은 아는 이름 그대로이고, 맨 뒤 이름표는 비어 있지 않으며 실제 섹션·작성자 이름과 겹치지 않는다.
const leftoverLabel = (model, known) => {
  const all = titles(model);
  assert.deepEqual(all.slice(0, -1), known);
  const label = all.at(-1);
  assert.equal(typeof label, "string");
  assert.ok(label.trim().length > 0, "모르는 글 묶음에 이름표가 없다");
  assert.ok(!known.includes(label), "모르는 글 묶음의 이름표가 실제 이름과 겹친다: " + label);
  return label;
};

test("cleanBook: 모르는 값은 기본값으로, 글자는 한 줄·정해진 길이로 다듬는다", () => {
  assert.deepEqual(cleanBook(null), BOOK_DEFAULTS);
  assert.deepEqual(cleanBook("문자열"), BOOK_DEFAULTS);
  const c = cleanBook({
    title: "  우리 반\n 문집  ",
    subtitle: "가".repeat(200),
    preface: "첫 줄\r\n둘째 줄\r" + "나".repeat(5000),
    group: "없는 기준",
    breaks: "post",
    toc: 0,
    images: false,
    large: "yes",
  });
  assert.equal(c.title, "우리 반 문집");
  assert.equal([...c.subtitle].length, BOOK_LIMITS.line);
  assert.ok(c.preface.startsWith("첫 줄\n둘째 줄\n나"));
  assert.equal([...c.preface].length, BOOK_LIMITS.preface);
  assert.equal(c.group, BOOK_DEFAULTS.group);
  assert.equal(c.breaks, "post");
  // 켜고 끄는 값은 분명한 true/false일 때만 바뀐다.
  assert.deepEqual([c.toc, c.images, c.large], [true, false, false]);
  assert.equal(cleanBook({ large: true }).large, true);
  assert.equal(cleanBook({ toc: false }).toc, false);
});

const posts = [
  post(1, { sectionId: "S-002", authorOriginal: "이바다", createdAtOriginal: "가상 날짜 표기" }),
  post(2, { sectionId: "S-001", authorOriginal: "김하늘", titleOriginal: "  " }),
  post(3, { sectionId: "S-002", authorOriginal: "김하늘", commentsPlain: "가상 댓글" }),
  post(4, { sectionId: "S-009", authorOriginal: null, titleOriginal: null, createdAtOriginal: null }),
];
const book = project(posts);

test("bookModel(섹션): 섹션 순서대로 묶고, 섹션을 알 수 없는 글은 맨 뒤 한 묶음으로 둔다", () => {
  const before = JSON.stringify(posts);
  const model = bookModel(book, posts, settings({ group: "section" }));
  leftoverLabel(model, ["1모둠", "2모둠"]);
  assert.deepEqual(ids(model), [["P-0002"], ["P-0001", "P-0003"], ["P-0004"]]);
  assert.equal(model.grouped, true);
  assert.equal(model.pieces, 4);
  // 글 번호는 묶음을 넘어 1부터 이어진다.
  assert.deepEqual(model.chapters.flatMap((c) => c.pieces.map((p) => p.no)), [1, 2, 3, 4]);
  // 게시물 자료는 읽기만 한다.
  assert.equal(JSON.stringify(posts), before);
});

test("bookModel: 제목이 없으면 ‘(제목 없음)’, 작성자·작성일이 없으면 지어내지 않고 비워 둔다", () => {
  const model = bookModel(book, posts, settings({ group: "none" }));
  const [p1, p2, , p4] = model.chapters[0].pieces;
  assert.equal(p2.title, NO_TITLE);
  assert.equal(p4.title, NO_TITLE);
  assert.deepEqual([p4.byline, p4.date], ["", ""]);
  // 적혀 있는 작성일은 적힌 글자 그대로 싣는다(다른 꼴로 바꾸지 않는다).
  assert.equal(p1.date, "가상 날짜 표기");
  assert.equal(model.bylines, 3);
});

test("bookModel(나누지 않기): 묶음 제목 없이 실을 순서 그대로 싣는다", () => {
  const order = [posts[2], posts[0], posts[3], posts[1]];
  const model = bookModel(book, order, settings({ group: "none" }));
  assert.equal(model.grouped, false);
  assert.deepEqual(titles(model), [""]);
  assert.deepEqual(ids(model), [["P-0003", "P-0001", "P-0004", "P-0002"]]);
});

test("bookModel(작성자): 작성자마다 한 묶음, 모르는 글은 맨 뒤. 묶음 제목이 작성자이므로 글마다 되풀이하지 않는다", () => {
  const model = bookModel(book, posts, settings({ group: "author" }));
  const unknown = leftoverLabel(model, ["김하늘", "이바다"]);
  // 섹션을 모르는 글의 이름표와 작성자를 모르는 글의 이름표는 서로 다른 말이다(무엇을 모르는지 알 수 있게).
  assert.notEqual(unknown, leftoverLabel(bookModel(book, posts, settings({ group: "section" })), ["1모둠", "2모둠"]));
  assert.deepEqual(ids(model), [["P-0002", "P-0003"], ["P-0001"], ["P-0004"]]);
  assert.equal(model.bylines, 0);
  assert.ok(model.chapters.every((c) => c.pieces.every((p) => p.byline === "")));
});

test("bookModel: 이름 가리기(authorOf)와 표시 옵션(작성자·작성일·댓글)을 따른다", () => {
  const alias = new Map([["김하늘", "작성자1"], ["이바다", "작성자2"]]);
  const authorOf = (p) => alias.get(p.authorOriginal) || "";
  const hidden = bookModel(book, posts, settings({ group: "author" }), { authorOf });
  // 가린 이름으로 묶이고, 모르는 글 묶음의 이름표는 가리기 전과 같다(가리는 것은 이름뿐이다).
  assert.equal(leftoverLabel(hidden, ["작성자1", "작성자2"]), bookModel(book, posts, settings({ group: "author" })).chapters.at(-1).title);
  assert.deepEqual(ids(hidden), [["P-0002", "P-0003"], ["P-0001"], ["P-0004"]]);
  assert.ok(!JSON.stringify(hidden).includes("김하늘") && !JSON.stringify(hidden).includes("이바다"));

  const bare = bookModel(book, posts, settings({ group: "section" }), { author: false, date: false });
  const pieces = bare.chapters.flatMap((c) => c.pieces);
  assert.ok(pieces.every((p) => p.byline === "" && p.date === ""));
  assert.equal(bare.bylines, 0);
  // 댓글은 고른 경우에만 싣는다.
  assert.ok(pieces.every((p) => p.comments === ""));
  const withComments = bookModel(book, posts, settings({ group: "section" }), { comments: true });
  assert.deepEqual(withComments.chapters.flatMap((c) => c.pieces).filter((p) => p.comments).map((p) => [p.id, p.comments]), [["P-0003", "가상 댓글"]]);
});

test("bookModel: 나눌 기준이 없는 자료는 묶음 제목을 만들지 않는다", () => {
  // 섹션 이름이 모두 비어 있는 자료.
  const flat = project(posts, { sections: [{ id: "S-001", name: "" }, { id: "S-002", name: "  " }] });
  const bySection = bookModel(flat, posts, settings({ group: "section" }));
  assert.equal(bySection.grouped, false);
  assert.deepEqual(titles(bySection), [""]);
  assert.equal(bySection.pieces, 4);
  // 보드 기록이 없는 자료(보드 하나)를 보드별로 묶으라고 해도 마찬가지다.
  const byBoard = bookModel(book, posts, settings({ group: "board" }));
  assert.equal(byBoard.grouped, false);
  assert.deepEqual(titles(byBoard), [""]);
  // 작성자가 아무도 없는 자료.
  const anonymous = posts.map((p) => ({ ...p, authorOriginal: null }));
  const byAuthor = bookModel(book, anonymous, settings({ group: "author" }));
  assert.equal(byAuthor.grouped, false);
});

test("bookModel(보드): 합친 자료는 보드 순서대로 묶는다", () => {
  const merged = project(
    posts.map((p, i) => ({ ...p, boardId: i < 2 ? "B-02" : "B-01" })),
    { boards: [{ id: "B-01", title: "9월 독서" }, { id: "B-02", title: "10월 과학" }] },
  );
  const model = bookModel(merged, merged.posts, settings({ group: "board" }));
  assert.deepEqual(titles(model), ["9월 독서", "10월 과학"]);
  assert.deepEqual(ids(model), [["P-0003", "P-0004"], ["P-0001", "P-0002"]]);
});

test("bookModel: 그림은 넣기로 했을 때만, 그 글에 연결된 것만 싣는다", () => {
  const images = new Map([["P-0001", [{ assetId: "F-1", name: "가상그림1.png" }, { assetId: "F-2", name: "가상그림2.png" }]]]);
  const withImages = bookModel(book, posts, settings({ group: "none" }), {}, images);
  assert.equal(withImages.images, 2);
  assert.deepEqual(withImages.chapters[0].pieces.map((p) => p.images.length), [2, 0, 0, 0]);
  const without = bookModel(book, posts, settings({ group: "none", images: false }), {}, images);
  assert.equal(without.images, 0);
  assert.ok(without.chapters[0].pieces.every((p) => p.images.length === 0));
});

test("bookOutline: 차례는 묶음 줄(글 수)과 글 줄(글 번호)로 이루어지고, 실린 글과 하나도 어긋나지 않는다", () => {
  const model = bookModel(book, posts, settings({ group: "section" }));
  const outline = bookOutline(model);
  // 묶음 줄은 문집의 묶음 제목 그대로다(모르는 글 묶음의 이름표 글자는 여기서 고정하지 않는다).
  assert.deepEqual(outline.filter((l) => l.kind === "chapter").map((l) => [l.text, l.count]), [["1모둠", 1], ["2모둠", 2], [leftoverLabel(model, ["1모둠", "2모둠"]), 1]]);
  assert.deepEqual(outline.filter((l) => l.kind === "piece").map((l) => l.no), [1, 2, 3, 4]);
  assert.equal(outline[0].kind, "chapter");
  assert.deepEqual(outline[1], { kind: "piece", no: 1, text: NO_TITLE, byline: "김하늘" });
  // 묶지 않은 문집의 차례에는 묶음 줄이 없다.
  const flat = bookOutline(bookModel(book, posts, settings({ group: "none" })));
  assert.deepEqual(flat.map((l) => l.kind), ["piece", "piece", "piece", "piece"]);
});
