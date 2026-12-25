// Developer-only unit tests (no browser): assets/js/roster.js — 명단 읽기와 게시물 대조의 기본 약속.
// 가상 이름만 쓴다. 학번처럼 긴 번호나 “N반 N번” 같은 표기를 어떻게 읽는지는 여기서 정하지 않는다(화면 시험 tests/roster.cjs가 본다).
import test from "node:test";
import assert from "node:assert/strict";
import { load, post } from "./load.mjs";

const { ROSTER_LIMIT, NAME_LIMIT, nameKey, parseRoster, matchRoster, rosterTable, rosterText, statusLabel } = await load("roster");
const names = (r) => r.students.map((s) => s.name);

test("nameKey: 풀린 한글·빈칸·보이지 않는 글자·대소문자 차이를 같은 이름으로 본다", () => {
  assert.equal(nameKey(" 김 하늘 "), "김하늘");
  assert.equal(nameKey("김하늘".normalize("NFD")), "김하늘");
  assert.equal(nameKey("김\u200b하늘\ufeff"), "김하늘");
  assert.equal(nameKey("Kim HaNeul"), "kimhaneul");
  assert.equal(nameKey(null), "");
});

test("parseRoster: 한 줄에 한 명, 빈 줄은 건너뛴다", () => {
  const r = parseRoster("김하늘\n\n이바다\r\n  박산  \n");
  assert.deepEqual(names(r), ["김하늘", "이바다", "박산"]);
  assert.deepEqual(r.students.map((s) => s.no), ["", "", ""]);
  assert.deepEqual(r.notes, []);
  assert.equal(r.students[0].key, nameKey("김하늘"));
});

test("parseRoster: 앞의 번호는 번호로 떼고 이름만 남긴다", () => {
  const r = parseRoster("1. 김하늘\n2번 이바다\n(3) 박산\n4 최강\n15: 정들\n");
  assert.deepEqual(names(r), ["김하늘", "이바다", "박산", "최강", "정들"]);
  assert.deepEqual(r.students.map((s) => s.no), ["1", "2", "3", "4", "15"]);
  // 번호 뒤의 ‘번’은 숫자에 붙어 있거나 띄어 쓴 뒤 빈칸이 올 때만 번호 표시다. ‘번’으로 시작하는 이름(가상)을 자르지 않는다.
  const beon = parseRoster("1 번개\n(2) 번영\n3 번 박산\n4번 번개둘\n5번김하늘\n6. 번지\n[7] 번 한별\n8\t번개셋");
  assert.deepEqual(names(beon), ["번개", "번영", "박산", "번개둘", "김하늘", "번지", "한별", "번개셋"]);
  assert.deepEqual(beon.students.map((s) => s.no), ["1", "2", "3", "4", "5", "6", "7", "8"]);
});

test("parseRoster: 쉼표로 나눈 이름과 표에서 복사한 줄(탭)을 읽고 머리글·숫자만 있는 칸은 이름으로 세지 않는다", () => {
  assert.deepEqual(names(parseRoster("김하늘, 이바다，박산; 최강")), ["김하늘", "이바다", "박산", "최강"]);
  const table = parseRoster("번호\t이름\n1\t김하늘\n2\t이바다\n3\t\n");
  assert.deepEqual(names(table), ["김하늘", "이바다"]);
  assert.deepEqual(table.students.map((s) => s.no), ["1", "2"]);
  assert.deepEqual(names(parseRoster("이름\n성명\n12\n김하늘")), ["김하늘"]);
});

test("parseRoster: 같은 이름·너무 긴 줄·인원 한도를 알려 준다(조용히 버리지 않는다)", () => {
  const dup = parseRoster("김하늘\n이바다\n김 하늘");
  assert.deepEqual(dup.students.map((s) => s.dup), [true, false, true]);
  assert.equal(dup.notes.length, 1);
  assert.match(dup.notes[0], /같은 이름/);

  const long = parseRoster("김하늘\n" + "가".repeat(NAME_LIMIT + 1));
  assert.deepEqual(names(long), ["김하늘"]);
  assert.equal(long.notes.length, 1);

  const many = parseRoster(Array.from({ length: ROSTER_LIMIT + 5 }, (_, i) => `가상학생${String.fromCharCode(0xac00 + i)}`).join("\n"));
  assert.equal(many.students.length, ROSTER_LIMIT);
  assert.equal(many.notes.length, 1);
  assert.match(many.notes[0], /5명/);
});

const roster = parseRoster("1 김하늘\n2 이바다\n3 박산\n4 최강").students;

test("matchRoster: 같은 이름(빈칸·대소문자 차이 무시)이면 그 학생의 글로 센다", () => {
  const posts = [post(1, { authorOriginal: "김하늘" }), post(2, { authorOriginal: " 김 하늘 " }), post(3, { authorOriginal: "이바다" })];
  const r = matchRoster(posts, roster);
  const row = (name) => r.students.find((s) => s.name === name);
  assert.deepEqual(row("김하늘").postIds, ["P-0001", "P-0002"]);
  assert.deepEqual(row("김하늘").kinds, ["exact"]);
  assert.equal(row("김하늘").status, "done");
  assert.equal(row("이바다").count, 1);
  assert.equal(row("박산").status, "none");
  assert.deepEqual(r.students.map((s) => s.name), ["김하늘", "이바다", "박산", "최강"]);
  const expected = { roster: 4, done: 2, none: 2, check: 0, posts: 3, withAuthor: 3, matchedPosts: 3, unmatchedPosts: 0, titleMatches: 0 };
  for (const [name, value] of Object.entries(expected)) assert.equal(r.summary[name], value, name);
  assert.deepEqual(r.authors, []);
});

test("matchRoster: 작성자 표기 안에 이름이 하나만 들어 있으면 연결하고 근거를 남긴다. 둘 이상이면 연결하지 않는다", () => {
  const posts = [post(1, { authorOriginal: "3모둠 이바다" }), post(2, { authorOriginal: "김하늘이랑 박산" }), post(3, { authorOriginal: "지나가던 사람" })];
  const r = matchRoster(posts, roster);
  assert.deepEqual(r.students.find((s) => s.name === "이바다").kinds, ["contains"]);
  const group = (label) => r.authors.find((a) => a.label === label);
  assert.equal(group("3모둠 이바다").kind, "contains");
  assert.equal(group("3모둠 이바다").student, "이바다");
  assert.equal(group("김하늘이랑 박산").kind, "ambiguous");
  assert.deepEqual(group("김하늘이랑 박산").candidates.sort(), ["김하늘", "박산"]);
  assert.equal(group("김하늘이랑 박산").unmatched, 1);
  assert.equal(group("지나가던 사람").kind, "unmatched");
  assert.equal(r.summary.matchedPosts, 1);
  assert.equal(r.summary.unmatchedPosts, 2);
});

test("matchRoster: 제목의 이름은 고른 경우에만 쓰고, 작성자 칸이 빈 글은 따로 센다", () => {
  const posts = [post(1, { authorOriginal: "", titleOriginal: "박산의 독후감" }), post(2, { authorOriginal: "", titleOriginal: "제목만 있는 글" })];
  const off = matchRoster(posts, roster);
  assert.equal(off.summary.matchedPosts, 0);
  assert.equal(off.noAuthor.count, 2);
  assert.deepEqual(off.noAuthor.postIds, ["P-0001", "P-0002"]);
  const on = matchRoster(posts, roster, { useTitle: true });
  assert.deepEqual(on.students.find((s) => s.name === "박산").kinds, ["title"]);
  assert.equal(on.summary.titleMatches, 1);
  assert.equal(on.noAuthor.unmatched, 1);
  assert.deepEqual(on.noAuthor.postIds, ["P-0002"]);
});

test("matchRoster: 직접 정한 연결이 먼저이고, ‘명단에 없는 사람’으로 정하면 제목으로도 찾지 않는다", () => {
  const posts = [post(1, { authorOriginal: "별명왕" }), post(2, { authorOriginal: "옆 반 친구", titleOriginal: "최강에게" })];
  const manual = new Map([
    [nameKey("별명왕"), nameKey("박산")],
    [nameKey("옆 반 친구"), ""],
  ]);
  const r = matchRoster(posts, roster, { useTitle: true, manual });
  assert.deepEqual(r.students.find((s) => s.name === "박산").kinds, ["manual"]);
  assert.equal(r.students.find((s) => s.name === "최강").count, 0);
  assert.equal(r.authors.find((a) => a.label === "옆 반 친구").kind, "excluded");
  assert.equal(r.summary.matchedPosts, 1);
});

test("matchRoster: 명단에 같은 이름이 둘이면 글이 있어도 ‘확인 필요’로 둔다. 글자 하나짜리 이름은 ‘들어 있음’ 판단에 쓰지 않는다", () => {
  const twins = parseRoster("김하늘\n김하늘\n이바다").students;
  const r = matchRoster([post(1, { authorOriginal: "김하늘" })], twins);
  assert.deepEqual(r.students.map((s) => s.status), ["check", "check", "none"]);
  assert.equal(r.summary.check, 2);
  assert.match(statusLabel("check"), /확인 필요/);

  const short = parseRoster("산\n이바다").students;
  const s = matchRoster([post(1, { authorOriginal: "등산 동아리" })], short);
  assert.equal(s.summary.matchedPosts, 0);
});

test("matchRoster: 게시물 자료를 고치지 않는다", () => {
  const posts = [post(1, { authorOriginal: "김하늘" }), post(2, { authorOriginal: "모르는 사람" })];
  const before = JSON.stringify(posts);
  matchRoster(posts, roster, { useTitle: true });
  assert.equal(JSON.stringify(posts), before);
});

test("rosterTable·rosterText: 머리글 한 줄, 연결하지 못한 작성자는 표 아래에, 수식으로 읽힐 칸은 막는다", () => {
  const posts = [post(1, { authorOriginal: "김하늘" }), post(2, { authorOriginal: "=HYPERLINK(\"http://bad.example\")" }), post(3, { authorOriginal: "+82\t10\n1234" }), post(4, { authorOriginal: "" })];
  const result = matchRoster(posts, roster);
  const table = rosterTable(result);
  assert.deepEqual(table[0], ["번호", "이름", "낸 글 수", "상태", "비고"]);
  assert.deepEqual(table[1].slice(0, 3), ["1", "김하늘", "1"]);
  assert.deepEqual(table.slice(1, 5).map((row) => row[1]), ["김하늘", "이바다", "박산", "최강"]);
  const below = table.slice(5).map((row) => row[1]);
  assert.ok(below.includes('=HYPERLINK("http://bad.example")') && below.includes("+82\t10\n1234"), "unmatched authors are listed below the roster");
  const lines = rosterText(result).split("\n");
  assert.equal(lines.length, table.length);
  for (const line of lines) for (const cell of line.split("\t")) assert.doesNotMatch(cell, /^\s*[=+@-]/, cell);
  assert.ok(lines.some((l) => l.split("\t")[1] === "'=HYPERLINK(\"http://bad.example\")"));
  // 칸 안의 탭·줄바꿈이 표의 칸·줄을 늘리지 않는다.
  assert.ok(lines.every((l) => l === "" || l.split("\t").length === 5));
});
