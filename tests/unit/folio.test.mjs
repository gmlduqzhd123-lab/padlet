// Developer-only unit tests (no browser): assets/js/folio.js — 학생별 포트폴리오의 기본 약속.
// 누구의 글인지 나누는 기준, 모르는 글을 따로 두는 것, 만든 파일의 경로·글자가 안전한지를 본다. 가상 자료만 쓴다.
// 묶음 크기 어림(folioWeight)과 첨부 파일에 붙는 이름의 세부는 여기서 정하지 않는다(화면 시험 tests/folio.cjs가 본다).
import test from "node:test";
import assert from "node:assert/strict";
import { load, post, project } from "./load.mjs";

const F = await load("folio");
const { validPath, utf8 } = await load("security");
const { parseRoster, matchRoster } = await load("roster");
const text = (bytes) => new TextDecoder().decode(bytes);

const posts = [
  post(1, { authorOriginal: "김하늘", sectionId: "S-001", createdAtOriginal: "가상 날짜 표기" }),
  post(2, { authorOriginal: "이바다", sectionId: "S-002", titleOriginal: null, createdAtOriginal: null }),
  post(3, { authorOriginal: " 김 하늘 ", sectionId: "S-002", commentsPlain: "가상 댓글" }),
  post(4, { authorOriginal: null, sectionId: "S-009" }),
  post(5, { authorOriginal: "KIM", sectionId: "S-001" }),
  post(6, { authorOriginal: "kim", sectionId: "S-001" }),
];
const folio = project(posts);
const shape = (grouping) => grouping.groups.map((g) => [g.label, g.known, g.posts.map((p) => p.id)]);

test("cleanFolio: 제목은 한 줄·정해진 길이로, 켜고 끄는 값은 분명한 false일 때만 끈다", () => {
  assert.deepEqual(F.cleanFolio(null), F.FOLIO_DEFAULTS);
  const c = F.cleanFolio({ title: "  1학기\n 글모음 " + "가".repeat(200), images: 0, files: false });
  assert.ok(c.title.startsWith("1학기 글모음 가"));
  assert.equal([...c.title].length, F.FOLIO_LIMITS.title);
  assert.deepEqual([c.images, c.files], [true, false]);
});

test("folioGroups(작성자): 빈칸·대소문자만 다른 표기는 한 학생으로, 작성자를 모르는 글은 맨 뒤 따로", () => {
  const before = JSON.stringify(posts);
  const g = F.folioGroups(posts);
  assert.equal(g.basis, "author");
  assert.equal(g.absent, 0);
  const groups = shape(g);
  assert.equal(groups.length, 4);
  assert.deepEqual(groups.at(-1), [F.NO_AUTHOR, false, ["P-0004"]]);
  const of = (label) => groups.find((x) => x[0] === label);
  assert.deepEqual(of("김하늘"), ["김하늘", true, ["P-0001", "P-0003"]]);
  assert.deepEqual(of("이바다"), ["이바다", true, ["P-0002"]]);
  assert.deepEqual(of("KIM"), ["KIM", true, ["P-0005", "P-0006"]]);
  // 모든 글이 정확히 한 묶음에 들어간다.
  assert.deepEqual(g.groups.flatMap((x) => x.posts.map((p) => p.id)).sort(), posts.map((p) => p.id));
  assert.equal(JSON.stringify(posts), before);
});

test("folioGroups(작성자): 이름 가리기를 켜면 묶음 이름에 원래 이름이 나오지 않는다", () => {
  const alias = new Map([["김하늘", "작성자1"], ["이바다", "작성자2"], [" 김 하늘 ", "작성자1"], ["KIM", "작성자3"], ["kim", "작성자3"]]);
  const g = F.folioGroups(posts, { authorOf: (p) => alias.get(p.authorOriginal) || "" });
  assert.deepEqual(g.groups.map((x) => x.label).sort(), ["작성자1", "작성자2", "작성자3", F.NO_AUTHOR].sort());
});

test("folioGroups(명단): 명단 순서를 따르고, 낼 글이 없는 학생 수와 연결하지 못한 글을 따로 알려 준다", () => {
  const roster = parseRoster("1 이바다\n2 박산\n3 김하늘\n4 최강").students;
  const { students } = matchRoster(posts, roster);
  const g = F.folioGroups(posts, { basis: "roster", students });
  assert.equal(g.basis, "roster");
  assert.deepEqual(shape(g), [
    ["1 이바다", true, ["P-0002"]],
    ["3 김하늘", true, ["P-0001", "P-0003"]],
    [F.NO_MATCH, false, ["P-0004", "P-0005", "P-0006"]],
  ]);
  assert.equal(g.absent, 2);
  // 체크한 글만 넘기면 그 글만 모은다(명단 대조 결과에 다른 글이 있어도).
  const few = F.folioGroups([posts[2]], { basis: "roster", students });
  assert.deepEqual(shape(few), [["3 김하늘", true, ["P-0003"]]]);
  assert.equal(few.absent, 3);
});

test("folioGroups(명단): 같은 이름이 명단에 둘이면 가르지 않고 한 묶음으로 두며 그 사실을 적는다", () => {
  const roster = parseRoster("김하늘\n김하늘\n이바다").students;
  const { students } = matchRoster(posts, roster);
  const g = F.folioGroups(posts, { basis: "roster", students });
  const twins = g.groups.find((x) => x.label.includes("김하늘"));
  assert.deepEqual(twins.posts.map((p) => p.id), ["P-0001", "P-0003"]);
  assert.match(twins.note, /같은 이름이 2명/);
  assert.equal(g.groups.filter((x) => x.label.includes("김하늘")).length, 1);
});

const links = new Map([
  ["P-0001", { files: [{ assetId: "F-1", name: "가상그림.png", image: true }, { assetId: "F-2", name: "가상문서.pdf", image: false }], missing: ["못 찾은 파일.hwp"] }],
  ["P-0003", { files: [{ assetId: "F-2", name: "가상문서.pdf", image: false }], missing: [] }],
]);
const model = (settings = {}, view = {}) => F.folioModel(folio, F.folioGroups(posts), { ...F.cleanFolio({ title: "가상 글모음" }), ...settings }, view, links);

test("folioModel: 학생마다 번호·폴더·글 수를 매기고 합계가 맞는다", () => {
  const m = model();
  assert.equal(m.title, "가상 글모음");
  assert.equal(m.students.length, 4);
  assert.equal(m.known, 3);
  assert.deepEqual(m.students.map((s) => s.no), [1, 2, 3, 4]);
  assert.equal(m.posts, 6);
  assert.equal(m.posts, m.students.reduce((n, s) => n + s.posts, 0));
  assert.equal(m.images, m.students.reduce((n, s) => n + s.images, 0));
  assert.equal(m.files, m.students.reduce((n, s) => n + s.files, 0));
  // 폴더 이름은 번호로 시작하는 한 조각짜리 안전한 이름이고 서로 겹치지 않는다.
  for (const s of m.students) {
    assert.match(s.folder, new RegExp(`^0${s.no}_`));
    assert.equal(validPath(s.folder), s.folder);
    assert.ok(!s.folder.includes("/"));
  }
  assert.equal(new Set(m.students.map((s) => s.folder)).size, 4);
});

test("folioModel: 제목이 없으면 ‘(제목 없음)’, 작성일·섹션을 모르면 비워 두고, 댓글·작성일은 고른 대로", () => {
  const pieces = (m) => new Map(m.students.flatMap((s) => s.pieces).map((p) => [p.id, p]));
  const plain = pieces(model());
  assert.equal(plain.get("P-0002").title, F.NO_TITLE);
  assert.equal(plain.get("P-0002").date, "");
  assert.equal(plain.get("P-0001").date, "가상 날짜 표기");
  assert.equal(plain.get("P-0001").section, "1모둠");
  assert.equal(plain.get("P-0004").section, "");
  assert.equal(plain.get("P-0003").comments, "");
  const shown = pieces(model({}, { comments: true, date: false }));
  assert.equal(shown.get("P-0003").comments, "가상 댓글");
  assert.equal(shown.get("P-0001").date, "");
});

test("folioModel: 그림은 그려 넣고 다른 파일은 이름으로 적는다. 그림을 끄면 그림도 이름으로만 적는다", () => {
  const first = (m) => m.students.flatMap((s) => s.pieces).find((p) => p.id === "P-0001");
  const on = first(model());
  assert.deepEqual([on.images.map((f) => f.assetId), on.files.map((f) => f.assetId), on.missing], [["F-1"], ["F-2"], ["못 찾은 파일.hwp"]]);
  const off = first(model({ images: false }));
  assert.deepEqual([off.images, off.files.map((f) => f.assetId)], [[], ["F-1", "F-2"]]);
  assert.deepEqual([model().images, model().files], [1, 2]);
  assert.deepEqual([model({ images: false }).images, model({ images: false }).files], [0, 3]);
});

test("folioCount: 없는 것은 세어 적지 않는다", () => {
  assert.equal(F.folioCount({ posts: 3, images: 0, files: 0 }), "글 3편");
  assert.equal(F.folioCount({ posts: 3, images: 2, files: 1 }), "글 3편 · 그림 2장 · 첨부 파일 1개");
});

// 원문은 믿지 않는 자료다. 태그·스크립트처럼 생긴 글자가 그대로 나가도 글자로만 보여야 한다.
const hostile = (() => {
  const bad = [
    post(1, {
      authorOriginal: '<img src=x onerror="bad()">',
      titleOriginal: "<script>bad()</script>",
      bodyOrganized: '</div><script src="https://bad.example/x.js"></script> & 끝',
      commentsPlain: "<iframe src=//bad.example></iframe>",
      sectionId: "S-001",
    }),
  ];
  const p = project(bad, { sections: [{ id: "S-001", name: "<b>모둠</b>" }] });
  const hostileLinks = new Map([["P-0001", { files: [{ assetId: "F-1", name: '"><svg onload=bad()>.png', image: true }, { assetId: "F-2", name: "<a href=x>.pdf", image: false }], missing: ["<u>없음</u>"] }]]);
  return F.folioModel(p, F.folioGroups(bad), F.cleanFolio({ title: "<h1>제목</h1>" }), { comments: true }, hostileLinks);
})();

test("folioHtml: 원문의 태그는 글자로만 들어가고, 스크립트·링크·바깥 자료를 넣지 않는다", () => {
  const html = F.folioHtml(hostile.title, hostile.students[0], (id) => (id === "F-1" ? { mime: "image/png", bytes: new Uint8Array([1, 2, 3]) } : null));
  // 앱이 만든 태그만 남는다.
  const tags = new Set([...html.matchAll(/<\/?([a-zA-Z][\w-]*)/g)].map((m) => m[1].toLowerCase()));
  const allowed = ["html", "head", "meta", "title", "style", "body", "header", "p", "h1", "h2", "article", "div", "figure", "img", "figcaption", "footer"];
  assert.deepEqual([...tags].filter((t) => !allowed.includes(t)), []);
  assert.ok(html.includes("&lt;script&gt;bad()&lt;/script&gt;"));
  assert.ok(html.includes("&lt;h1&gt;제목&lt;/h1&gt;"));
  // 모든 ‘<’는 앱이 만든 태그의 시작이고, 그 태그에는 정해진 속성만 있다(onerror 같은 속성이 생기지 않는다).
  const TAG = /<!doctype html>|<\/[a-z][\w-]*>|<[a-z][\w-]*((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>/y;
  const attributes = new Set();
  for (let at = html.indexOf("<"); at >= 0; at = html.indexOf("<", at + 1)) {
    TAG.lastIndex = at;
    const tag = TAG.exec(html);
    assert.ok(tag, "앱이 만들지 않은 ‘<’: " + html.slice(at, at + 40));
    for (const m of (tag[1] || "").matchAll(/\s+([\w-]+)(?:="[^"]*")?/g)) attributes.add(m[1]);
    at = TAG.lastIndex - 1;
  }
  assert.deepEqual([...attributes].filter((name) => !["lang", "charset", "http-equiv", "content", "name", "class", "alt", "src"].includes(name)), []);
  // 그림은 파일 안에 담은 것(data:)만 쓰고, 문서 스스로 바깥 주소를 부르지 못하게 막아 둔다.
  const sources = [...html.matchAll(/<img[^>]*\ssrc="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(sources, ["data:image/png;base64,AQID"]);
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">/);
  assert.equal((html.match(/<article>/g) || []).length, 1);
});

test("folioHtml: 읽을 수 없는 그림은 빼고 이름만 적는다(깨진 그림을 넣지 않는다)", () => {
  const m = model();
  const student = m.students.find((s) => s.label === "김하늘");
  const html = F.folioHtml(m.title, student, () => null);
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("가상그림.png"));
  assert.ok(html.includes("못 찾은 파일.hwp (올린 파일 없음)"));
});

test("folioText: 학생 이름·글 수·글 제목과 본문이 차례로 들어간다", () => {
  const m = model({}, { comments: true });
  const student = m.students.find((s) => s.label === "김하늘");
  const lines = F.folioText(m.title, student).split("\n");
  assert.deepEqual(lines.slice(0, 3), ["가상 글모음", "김하늘", F.folioCount(student)]);
  const body = lines.join("\n");
  for (const expected of ["1. 가상 글 1", "2. 가상 글 3", "가상 본문 1", "가상 본문 3", "[댓글]", "가상 댓글", "못 찾은 파일.hwp (올린 파일 없음)"])
    assert.ok(body.includes(expected), expected);
  assert.ok(body.indexOf("가상 본문 1") < body.indexOf("가상 본문 3"));
});

test("folioTable: 머리글 한 줄과 학생마다 한 줄", () => {
  const m = model();
  const table = F.folioTable(m);
  assert.deepEqual(table[0], ["번호", "학생", "글 수", "그림 수", "첨부 파일 수", "폴더"]);
  assert.equal(table.length, m.students.length + 1);
  for (const [i, s] of m.students.entries()) assert.deepEqual(table[i + 1], [String(s.no), s.label, String(s.posts), String(s.images), String(s.files), s.folder]);
});

test("folioPackage: 학생마다 HTML·TXT를 만들고, 모든 경로가 묶음 폴더 안의 안전한 경로다", () => {
  const m = model();
  const bytesOf = (id) => utf8("가상 파일 내용 " + id);
  const { files, copied } = F.folioPackage(m, { dataOf: () => ({ mime: "image/png", bytes: new Uint8Array([1]) }), bytesOf });
  const paths = [...files.keys()];
  for (const path of paths) {
    assert.equal(validPath(path), path);
    assert.ok(files.get(path) instanceof Uint8Array, path);
  }
  for (const s of m.students) {
    const mine = paths.filter((p) => p.startsWith(s.folder + "/"));
    assert.equal(mine.filter((p) => p.endsWith("_글모음.html")).length, 1, s.folder);
    assert.equal(mine.filter((p) => p.endsWith("_글모음.txt")).length, 1, s.folder);
    assert.equal(mine.filter((p) => p.endsWith(".docx")).length, 0);
  }
  // 학생 폴더 밖에는 목록과 안내 파일만 있다.
  const folders = new Set(m.students.map((s) => s.folder));
  assert.deepEqual(paths.filter((p) => !folders.has(p.split("/")[0])).sort(), ["읽어주세요.txt", "학생별_목록.csv"].sort());
  // 원본 파일은 그 학생의 글에 연결된 것만, 한 번씩만 넣는다(F-2는 김하늘의 글 두 편에 걸려 있다).
  const originals = paths.filter((p) => p.includes("/첨부/"));
  assert.equal(copied, 1);
  assert.equal(originals.length, 1);
  assert.ok(originals[0].startsWith(m.students.find((s) => s.label === "김하늘").folder + "/첨부/"));
  assert.equal(text(files.get(originals[0])), "가상 파일 내용 F-2");
  // 목록은 BOM이 붙은 CSV다.
  assert.ok(text(files.get("학생별_목록.csv")).includes('"번호","학생"'));
  assert.deepEqual([...files.get("학생별_목록.csv").slice(0, 3)], [0xef, 0xbb, 0xbf]);
});

test("folioPackage: 원본 파일을 넣지 않기로 하면 넣지 않고 안내에 그렇게 적는다. 워드 문서는 건네받은 것만 넣는다", () => {
  const m = model();
  const without = F.folioPackage(m, { bytesOf: () => utf8("x"), withFiles: false });
  assert.equal(without.copied, 0);
  assert.ok(![...without.files.keys()].some((p) => p.includes("/첨부/")));
  assert.match(text(without.files.get("읽어주세요.txt")), /원본 첨부 파일은 넣지 않았습니다/);
  const withWord = F.folioPackage(m, { wordOf: (s) => (s.no === 1 ? utf8("가상 워드") : null) });
  const docx = [...withWord.files.keys()].filter((p) => p.endsWith(".docx"));
  assert.equal(docx.length, 1);
  assert.ok(docx[0].startsWith(m.students[0].folder + "/"));
});

test("folioPackage: 이름에 경로·예약어·태그가 들어 있어도 폴더 밖으로 나가지 않는다", () => {
  const names = ["../../밖으로", "CON", "a/b\\c:d", "..", "<script>", "정상 이름"];
  const bad = names.map((name, i) => post(i + 1, { authorOriginal: name }));
  const p = project(bad);
  const badLinks = new Map([["P-0001", { files: [{ assetId: "F-1", name: "../../../탈출.txt", image: false }, { assetId: "F-2", name: "NUL", image: false }], missing: [] }]]);
  const m = F.folioModel(p, F.folioGroups(bad), F.cleanFolio({}), {}, badLinks);
  const { files, copied } = F.folioPackage(m, { bytesOf: () => utf8("x") });
  assert.equal(copied, 2);
  const folders = new Set(m.students.map((s) => s.folder));
  assert.equal(folders.size, names.length);
  for (const path of files.keys()) {
    assert.equal(validPath(path), path);
    const parts = path.split("/");
    assert.ok(parts.length === 1 || folders.has(parts[0]), path);
    assert.ok(parts.length <= 3, path);
    for (const part of parts) assert.doesNotMatch(part, /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i, path);
  }
});
