// Developer-only unit tests (no browser): assets/js/security.js.
// 파일 이름·경로·주소·표 칸을 안전하게 만드는 약속만 본다. 가상 자료만 쓴다.
// 이름을 몇 자에서 자르는지, 끝의 점·빈칸을 어떻게 다듬는지 같은 세부는 화면 시험(tests/safe.cjs 등)이 본다.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { safeName, validPath, safeUrl, escapeHtml, csv, organize, friendly } = await load("security");
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;

test("safeName: Windows 예약 이름을 그대로 내놓지 않는다", () => {
  for (const name of ["CON", "con.txt", "NUL", "nul.csv", "PRN", "Aux.md", "COM1", "com9.png", "LPT1.txt"]) {
    const out = safeName(name);
    assert.doesNotMatch(out, RESERVED, name);
    assert.notEqual(out, name);
  }
  // 예약 이름으로 시작만 하는 보통 이름은 건드리지 않는다.
  assert.equal(safeName("console.txt"), "console.txt");
  assert.equal(safeName("null값.csv"), "null값.csv");
});

test("safeName: 폴더를 벗어나거나 파일 이름에 못 쓰는 글자를 남기지 않는다", () => {
  for (const name of ['a<b>c:d"e/f\\g|h?i*j', "../../etc/passwd", "..\\..\\x", "a\u0000b\u001fc\u007fd", "C:\\Users\\x.txt"]) {
    const out = safeName(name);
    assert.doesNotMatch(out, /[<>:"/\\|?*\x00-\x1f\x7f]/, JSON.stringify(name));
    // 한 조각짜리 이름이므로 경로 검사도 그대로 통과해야 한다.
    assert.equal(validPath(out), out);
  }
});

test("safeName: 보통 이름은 그대로 두고, 풀린 한글은 합치고, 빈 값에는 대신 쓸 이름을 준다", () => {
  assert.equal(safeName("모둠 활동 사진.png"), "모둠 활동 사진.png");
  assert.equal(safeName("report-2026_final (1).docx"), "report-2026_final (1).docx");
  assert.equal(safeName("한글 이름.txt".normalize("NFD")), "한글 이름.txt");
  for (const empty of ["", null, undefined]) {
    const out = safeName(empty);
    assert.ok(out.length > 0);
    assert.equal(validPath(out), out);
  }
});

test("validPath: 안전한 상대 경로만 통과시킨다", () => {
  for (const ok of ["a.txt", "01_원문/원문데이터.json", "03_첨부자료/S-001_1모둠/P-0001_제목/A-0001_사진.png", "a/b/c/d.e.txt"])
    assert.equal(validPath(ok), ok);
  assert.equal(validPath("폴더/한글.txt".normalize("NFD")), "폴더/한글.txt");
});

test("validPath: 폴더 탈출·절대 경로·드라이브·제어 문자·빈 조각을 거절한다", () => {
  const bad = [
    "",
    "../a.txt",
    "a/../b.txt",
    "a/..",
    "./a.txt",
    "a/./b.txt",
    "/etc/passwd",
    "a//b.txt",
    "a/",
    "a\\b.txt",
    "..\\a.txt",
    "C:/x.txt",
    "C:x.txt",
    "a\u0000.txt",
    "a\nb.txt",
  ];
  for (const path of bad) assert.throws(() => validPath(path), /안전을 위해 열지 않았습니다/, JSON.stringify(path));
});

test("safeUrl: http·https 주소만 돌려주고 나머지는 null", () => {
  assert.equal(safeUrl("https://padlet.example/board/1?x=1#y"), "https://padlet.example/board/1?x=1#y");
  assert.equal(safeUrl("http://school.example/"), "http://school.example/");
  for (const bad of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html,<script>1</script>",
    "file:///etc/passwd",
    "blob:https://padlet.example/x",
    "ftp://files.example/a",
    "https://user:pw@padlet.example/",
    "https://user@padlet.example/",
    "//padlet.example/x",
    "그냥 글",
    "",
    null,
    undefined,
  ])
    assert.equal(safeUrl(bad), null, String(bad));
});

test("escapeHtml: 태그·속성으로 읽힐 글자를 모두 바꾼다", () => {
  assert.equal(
    escapeHtml(`<img src=x onerror="bad()" alt='a'> & 끝`),
    "&lt;img src=x onerror=&quot;bad()&quot; alt=&#39;a&#39;&gt; &amp; 끝",
  );
  assert.equal(escapeHtml("가상 학생의 글 123"), "가상 학생의 글 123");
});

// csv()가 만든 글에서 칸 값을 다시 읽는다(따옴표 두 개 → 하나).
const cells = (text) => {
  assert.equal(text[0], "\uFEFF");
  return text
    .slice(1)
    .split("\r\n")
    .map((line) => [...line.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)].map((m) => m[1].replace(/""/g, '"')));
};

test("csv: BOM으로 시작하고, 모든 칸을 따옴표로 싸고, 줄은 CRLF로 나눈다", () => {
  const text = csv([
    ["제목", "본문"],
    ['따옴표 "안" 글', "쉼표, 있는 글"],
    [null, undefined],
    [0, 12.5],
  ]);
  assert.equal(text, '\uFEFF"제목","본문"\r\n"따옴표 ""안"" 글","쉼표, 있는 글"\r\n"",""\r\n"0","12.5"');
  assert.deepEqual(cells(text)[1], ['따옴표 "안" 글', "쉼표, 있는 글"]);
});

test("csv: 수식으로 읽힐 수 있는 칸은 작은따옴표를 앞에 붙인다", () => {
  const risky = ["=1+1", "+1", "-1", "@SUM(A1)", "=HYPERLINK(\"http://bad.example\",\"눌러\")", "  =1+1", "\t=1+1", "\r=1+1", "\n=cmd"];
  const safe = ["가상 학생", "3-2반", "a=b", "1+1", "메일@example.invalid", "100"];
  const [first, second] = cells(csv([risky, safe]));
  risky.forEach((value, i) => assert.equal(first[i], "'" + value, JSON.stringify(value)));
  assert.deepEqual(second, safe);
});

test("organize: 줄 끝 빈칸과 지나친 빈 줄만 다듬고 글자는 바꾸지 않는다", () => {
  assert.equal(organize("  첫 줄  \r\n둘째 줄\t\r\r\n\n\n셋째 줄 123  \n"), "첫 줄\n둘째 줄\n\n셋째 줄 123");
  assert.equal(organize("한 줄"), "한 줄");
  assert.equal(organize("\n\n"), "");
});

test("friendly: 앱이 만든 한글 안내는 그대로, 영어 오류는 쉬운 안내 뒤에 붙인다", () => {
  assert.equal(friendly(Error("파일을 읽지 못했습니다."), "기본 안내"), "파일을 읽지 못했습니다.");
  const wrapped = friendly(Error("Unexpected token < in JSON"), "파일을 열지 못했습니다.");
  assert.ok(wrapped.startsWith("파일을 열지 못했습니다."));
  assert.ok(wrapped.includes("Unexpected token < in JSON"));
  assert.equal(friendly(undefined, "기본 안내"), "기본 안내");
});
