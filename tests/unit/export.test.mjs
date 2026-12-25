// Developer-only unit tests (no browser): assets/js/export.js — 저장 묶음을 만드는 계산의 기본 약속.
// 체크한 글만 나가는지, 이름 가리기·댓글 선택을 지키는지, 표·문서에 수식·태그가 살아 나가지 않는지,
// 저장을 확인하지 못한 것을 확인했다고 적지 않는지를 본다. 가상 자료만 쓴다.
// 묶음 안 파일 이름의 세부(이름을 몇 자에서 자르는지 등)는 여기서 정하지 않는다.
import test from "node:test";
import assert from "node:assert/strict";
import { load, post, project, attachment, requireFromRepo } from "./load.mjs";

const X = await load("export");
const { validPath, csv, utf8 } = await load("security");
const { parseCsv, zipEntryName, zipNameNote, restoreLinks } = await load("local-import");
const { APP_VERSION, LIMITS } = await load("config");
// 브라우저에서는 index.html이 먼저 불러 둔 ZIP 라이브러리. 여기서는 같은 파일을 직접 불러 둔다.
const fflate = requireFromRepo("./assets/vendor/fflate-0.8.2.js");
globalThis.fflate = fflate;

const text = (bytes) => new TextDecoder().decode(bytes);
const everything = (files) => [...files.entries()].map(([path, bytes]) => path + "\n" + text(bytes)).join("\n");
const byEnd = (files, end) => {
  const found = [...files.keys()].filter((path) => path.endsWith(end));
  assert.equal(found.length, 1, end);
  return text(files.get(found[0]));
};

const sample = () => {
  const posts = [
    post(1, { authorOriginal: "실명하나", titleOriginal: "=HYPERLINK(\"http://bad.example\",\"눌러\")", bodyOriginal: "<p>원문 <b>그대로</b> 1</p>", bodyOrganized: "원문 그대로 1", commentsOriginal: "<i>비밀댓글</i>", commentsPlain: "비밀댓글", sourceUrl: null, provenance: { sourceFile: "가상보드.csv", sheet: "", row: 2 } }),
    post(2, { authorOriginal: "실명둘", titleOriginal: "<script>bad()</script>", bodyOriginal: "정리 대상 본문 2", bodyOrganized: "정리 대상 본문 2", sectionId: "S-002", sourceUrl: null, provenance: { sourceFile: "가상보드.csv", sheet: "", row: 3 } }),
    post(3, { authorOriginal: "실명하나", titleOriginal: "체크하지 않은 글", bodyOriginal: "빼놓은본문", bodyOrganized: "빼놓은본문", selected: false, sourceUrl: null, provenance: { sourceFile: "가상보드.csv", sheet: "", row: 4 } }),
    post(4, { authorOriginal: null, titleOriginal: null, bodyOriginal: "", bodyOrganized: "", createdAtOriginal: null, sourceUrl: null, provenance: { sourceFile: "가상보드.csv", sheet: "", row: 5 } }),
  ];
  return project(posts);
};

test("authorAliases: 전체 글의 첫 등장 순서로 번호를 매긴다(체크를 바꿔도 번호가 그대로)", () => {
  const p = sample();
  assert.deepEqual([...X.authorAliases(p)], [["실명하나", "작성자1"], ["실명둘", "작성자2"]]);
  p.posts[0].selected = false;
  assert.deepEqual([...X.authorAliases(p)], [["실명하나", "작성자1"], ["실명둘", "작성자2"]]);
});

test("summary: 본 글·체크한 글·뺀 글, 첨부의 확보·미확보·링크를 있는 그대로 센다", () => {
  const p = sample();
  p.attachments = [
    attachment(1, ["P-0001"], { assetId: "F-1", status: "discovered" }),
    attachment(2, ["P-0001", "P-0002"], { assetId: "F-1", status: "discovered" }),
    attachment(3, ["P-0002"]),
    attachment(4, ["P-0002"], { status: "linked_only", sourceUrl: "https://padlet.example/x" }),
    attachment(5, ["P-0003"]),
  ];
  const s = X.summary(p, [], [{ status: "packed" }, { status: "packed" }, { status: "saved" }, { status: "failed" }]);
  assert.deepEqual(s, {
    postsObserved: 4,
    postsSelected: 3,
    textProcessed: 2,
    attachmentReferences: 4,
    uniqueAssets: 1,
    filesSaved: 1,
    filesPacked: 2,
    externalLinks: 1,
    unresolved: 1,
    unselected: 1,
  });
});

test("documents: 체크한 글만 나가고, 모든 경로가 안전하며, 원문은 바뀌지 않은 채 들어간다", () => {
  const p = sample();
  const before = JSON.stringify(p);
  const files = X.documents(p, []);
  assert.equal(JSON.stringify(p), before);
  for (const [path, bytes] of files) {
    assert.equal(validPath(path), path);
    assert.ok(bytes instanceof Uint8Array, path);
  }
  const all = everything(files);
  assert.ok(!all.includes("빼놓은본문") && !all.includes("체크하지 않은 글"));
  const data = JSON.parse(byEnd(files, "/원문데이터.json"));
  assert.deepEqual(data.posts.map((x) => x.id), ["P-0001", "P-0002", "P-0004"]);
  assert.equal(data.posts[0].bodyOriginal, "<p>원문 <b>그대로</b> 1</p>");
  assert.equal(data.authorsAnonymized, false);
  // 없는 작성자·작성일은 지어내지 않는다.
  assert.deepEqual([data.posts[2].authorOriginal, data.posts[2].createdAtOriginal], [null, null]);
});

test("documents: 표로 열리는 파일의 칸은 수식으로 읽히지 않게 막고, HTML에는 태그가 글자로만 들어간다", () => {
  const files = X.documents(sample(), []);
  const rows = parseCsv(byEnd(files, "/게시물목록.csv"));
  assert.deepEqual(rows[0].slice(0, 5), ["ID", "제목", "섹션", "작성자", "작성일"]);
  assert.equal(rows.length, 4);
  assert.equal(rows[1][1], "'=HYPERLINK(\"http://bad.example\",\"눌러\")");
  for (const row of rows) for (const cell of row) assert.doesNotMatch(cell, /^[\s\x00-\x1f]*[=+@-]/, cell);
  const html = byEnd(files, "/글_읽기.html");
  assert.ok(html.includes("&lt;script&gt;bad()&lt;/script&gt;"));
  assert.doesNotMatch(html, /<script|<a\s|<img|<iframe|\son\w+=/i);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
});

test("documents: 이름 가리기를 켜면 어떤 파일의 작성자 칸에도 원래 이름이 나가지 않는다", () => {
  const files = X.documents(sample(), [], { anonymize: true });
  const all = everything(files);
  assert.ok(!all.includes("실명하나") && !all.includes("실명둘"));
  assert.ok(all.includes("작성자1") && all.includes("작성자2"));
  const data = JSON.parse(byEnd(files, "/원문데이터.json"));
  assert.equal(data.authorsAnonymized, true);
  assert.deepEqual(data.posts.map((x) => x.authorOriginal), ["작성자1", "작성자2", null]);
  // 켜지 않으면 원래 이름 그대로 나간다(가렸다고 잘못 적지 않는다).
  assert.ok(everything(X.documents(sample(), [])).includes("실명하나"));
});

test("documents: 댓글은 고른 경우에만 넣는다", () => {
  assert.ok(!everything(X.documents(sample(), [])).includes("비밀댓글"));
  assert.ok(everything(X.documents(sample(), [], { comments: true })).includes("비밀댓글"));
});

test("documents: 작성자·작성일 표시를 끄면 글모음에 그 줄이 없다", () => {
  const on = byEnd(X.documents(sample(), []), "/전체_글모음.txt");
  assert.ok(on.includes("실명하나"));
  const off = byEnd(X.documents(sample(), [], { author: false, date: false }), "/전체_글모음.txt");
  assert.doesNotMatch(off, /작성자:|작성일:|실명하나/);
});

test("finalize: 묶음에 앱 버전을 적고, 폴더에 실제로 쓴 것을 모두 확인했을 때만 ‘디스크 확인’으로 적는다", () => {
  const manifest = (mode, records) => {
    const files = new Map();
    X.finalize(sample(), [], files, records, mode);
    const m = JSON.parse(byEnd(files, "/manifest.json"));
    assert.equal(m.appVersion, APP_VERSION);
    assert.deepEqual(m.records, records);
    return m;
  };
  const record = (status) => ({ path: "01_원문/가상.txt", bytes: 3, status });
  assert.equal(manifest("zip", [record("packed"), record("packed")]).diskConfirmed, false);
  assert.equal(manifest("zip-split", [record("packed"), record("planned")]).diskConfirmed, false);
  assert.equal(manifest("folder", [record("saved"), record("failed")]).diskConfirmed, false);
  assert.equal(manifest("folder", [record("saved"), record("packed")]).diskConfirmed, false);
  assert.equal(manifest("folder", [record("saved"), record("saved")]).diskConfirmed, true);
  const files = new Map();
  X.finalize(sample(), [], files, [record("saved"), record("failed")], "folder");
  const result = JSON.parse(byEnd(files, "/수집결과.json"));
  assert.deepEqual([result.writeFailures, result.filesSaved, result.postsSelected], [1, 1, 3]);
});

test("makeZip: 묶었다 풀면 같은 파일이 나오고, 한도를 넘으면 만들지 않고 알려 준다", () => {
  const files = X.documents(sample(), []);
  X.finalize(sample(), [], files, [], "zip");
  assert.equal(X.totalBytes(files), [...files.values()].reduce((n, b) => n + b.length, 0));
  const unzipped = fflate.unzipSync(X.makeZip(files));
  assert.deepEqual(Object.keys(unzipped).sort(), [...files.keys()].sort());
  for (const [path, bytes] of files) assert.deepEqual(unzipped[path], bytes, path);
  const huge = new Map([["a.bin", { length: LIMITS.zip + 1 }]]);
  assert.throws(() => X.makeZip(huge), /ZIP 하나로 만들 수 없습니다/);
});

test("splitPlan: 큰 자료는 여러 ZIP으로 나누되 모든 파일이 정확히 한 곳에 들어가고, 받았는지 모르는 조각은 planned로 적는다", () => {
  const p = sample();
  const files = X.documents(p, []);
  for (let i = 1; i <= 7; i++) files.set(`03_첨부자료/S-001_1모둠/P-0001_가상/A-000${i}_가상${i}.bin`, new Uint8Array(400));
  files.set("99_미연결파일/F-9_가상.bin", new Uint8Array(400));
  const paths = [...files.keys()];
  const documentBytes = paths.filter((x) => !x.startsWith("03_") && !x.startsWith("99_")).reduce((n, x) => n + files.get(x).length, 0);
  const limit = Math.ceil(documentBytes / 0.95) + 100;
  const groups = X.splitPlan(p, [], files, "가상_정리", limit);
  assert.ok(groups.length >= 2);
  assert.deepEqual(groups.map((g) => g.part), groups.map((_, i) => i + 1));
  assert.deepEqual(groups.map((g) => g.name), groups.map((_, i) => `가상_정리_${i + 1}-${groups.length}.zip`));
  // 처음 있던 파일은 빠짐없이, 겹치지 않게 나뉜다.
  assert.deepEqual(groups.flatMap((g) => g.paths).sort(), [...paths].sort());
  // 1번에는 글·목록만, 첨부는 2번부터.
  assert.ok(groups[0].paths.every((x) => !x.startsWith("03_") && !x.startsWith("99_")));
  assert.ok(groups.slice(1).every((g) => g.paths.every((x) => x.startsWith("03_") || x.startsWith("99_"))));
  for (const g of groups) {
    assert.equal(g.bytes, g.paths.reduce((n, x) => n + files.get(x).length, 0));
    assert.ok(g.bytes <= limit || g.paths.length === 1, `${g.name}: ${g.bytes} > ${limit}`);
  }
  const manifest = JSON.parse(byEnd(files, "/manifest.json"));
  assert.equal(manifest.mode, "zip-split");
  assert.equal(manifest.diskConfirmed, false);
  assert.equal(manifest.split.parts, groups.length);
  const first = new Set(groups[0].paths);
  for (const r of manifest.records) assert.equal(r.status, first.has(r.path) ? "packed" : "planned", r.path);
  assert.equal(manifest.split.filesInOtherParts, paths.length - first.size);
  // 조각마다 따로 묶어도 자기 몫과 안내 파일만 들어 있다(1번에는 목록 두 개가 더).
  groups.forEach((g, i) => {
    const names = Object.keys(fflate.unzipSync(X.makePartZip(files, g)));
    assert.equal(names.length, g.count, g.name);
    for (const x of g.paths) assert.ok(names.includes(x), x);
    assert.equal(names.some((x) => x.endsWith("/manifest.json")), i === 0);
    assert.equal(names.filter((x) => x.endsWith("/나눠받기_안내.txt")).length, 1);
  });
});

test("workFile: 이어하기 파일에는 첨부 파일의 내용을 넣지 않고 이름과 크기만 적는다", () => {
  const p = sample();
  p.attachments = [attachment(1, ["P-0001"], { assetId: "F-1" }), attachment(2, ["P-0002"])];
  const secret = "첨부파일의비밀내용";
  const assets = [{ id: "F-1", path: "가상폴더/가상그림.png", bytes: utf8(secret) }];
  const work = JSON.parse(text(X.workFile(p, assets, { exportName: "가상", comments: 1, sort: "title" })));
  assert.equal(work.kind, "padlet-organizer-work");
  assert.equal(work.appVersion, APP_VERSION);
  assert.deepEqual(work.assets, [{ path: "가상폴더/가상그림.png", size: utf8(secret).length }]);
  assert.deepEqual(work.links, [
    { id: "A-0001", match: "unmatched", asset: { path: "가상폴더/가상그림.png", size: utf8(secret).length } },
    { id: "A-0002", match: "unmatched", asset: null },
  ]);
  assert.deepEqual(work.options, { author: true, date: true, comments: true, anonymize: false, sort: "title" });
  assert.ok(!JSON.stringify(work).includes(secret));
  // 체크하지 않은 글도 함께 담는다(이어서 작업하려면 필요).
  assert.equal(work.project.posts.length, 4);
});

test("csv ↔ parseCsv: 따옴표·쉼표·줄바꿈이 든 칸도 저장했다 다시 읽으면 같은 칸이 된다", () => {
  const rows = [
    ["제목", "본문", "작성자"],
    ['따옴표 "안" 글', "쉼표, 있는 글", "가상학생1"],
    ["여러\n줄\r\n글", "", "가상학생2"],
    ["탭\t있는 글", " 앞뒤 빈칸 ", ""],
  ];
  assert.deepEqual(parseCsv(csv(rows)), rows);
  assert.throws(() => parseCsv('"닫히지 않은 따옴표,가상'), /따옴표 짝이 맞지 않아/);
});

test("zipEntryName·zipNameNote: UTF-8 표시가 없는 ZIP 이름은 UTF-8 → EUC-KR 순으로 읽고, 그렇게 읽은 수를 알린다", () => {
  // ‘캠페인.png’를 CP949(EUC-KR)로 적은 바이트와 UTF-8로 적은 바이트(가상 파일 이름).
  const cp949 = Uint8Array.from(Buffer.from("c4b7c6e4c0ce2e706e67", "hex"));
  const utf8Bytes = new TextEncoder().encode("캠페인.png");
  assert.deepEqual(zipEntryName(cp949, false), { name: "캠페인.png", raw: "Ä·ÆäÀÎ.png", encoding: "euc-kr" });
  assert.equal(zipEntryName(utf8Bytes, false).name, "캠페인.png");
  assert.equal(zipEntryName(utf8Bytes, false).encoding, "utf-8");
  assert.deepEqual(zipEntryName(utf8Bytes, true), { name: "캠페인.png", raw: "캠페인.png", encoding: "utf-8" });
  assert.deepEqual(zipEntryName(new TextEncoder().encode("plain.txt"), false), { name: "plain.txt", raw: "plain.txt", encoding: "" });
  // 어느 쪽으로도 읽을 수 없는 바이트는 추측하지 않고 한 글자씩 그대로 둔다.
  assert.deepEqual(zipEntryName(Uint8Array.from([0xff, 0xfe, 0x2e, 0x70, 0x6e, 0x67]), false), { name: "\u00ff\u00fe.png", raw: "\u00ff\u00fe.png", encoding: "" });
  assert.equal(zipNameNote([{ path: "a.png" }, { path: "b.png", nameEncoding: "" }]), "");
  assert.match(zipNameNote([{ nameEncoding: "euc-kr" }, { nameEncoding: "euc-kr" }, {}]), /^첨부 ZIP 안의 파일 이름 2개를 한국어 EUC-KR\/CP949로 읽었습니다\./);
});

test("restoreLinks: 이전 버전이 깨진 글자로 적어 둔 ZIP 안 이름도 같은 파일이면 다시 잇는다(이름과 크기가 모두 맞을 때만)", () => {
  // 이전 버전은 CP949 이름의 바이트를 한 글자씩 옮겨 적었다: ‘캠페인.png’ → ‘Ä·ÆäÀÎ.png’.
  const old = Buffer.from("c4b7c6e4c0ce2e706e67", "hex").toString("latin1");
  const run = (hintPath, files, match = "exact") => {
    const p = { attachments: [{ id: "A-0001", reference: "x", assetId: null, match: { status: "unmatched" }, status: "manual_required" }] };
    const assets = files.map(([path, size], i) => ({ id: "F-" + i, path, bytes: new Uint8Array(size) }));
    const hints = new Map([["A-0001", { path: hintPath, size: 5, match }]]);
    const linked = restoreLinks(p, assets, hints);
    return [linked, p.attachments[0].assetId, p.attachments[0].match.status, hints.size];
  };
  assert.deepEqual(run(old, [["캠페인.png", 5]]), [1, "F-0", "exact", 0]);
  assert.deepEqual(run("zip/" + old, [["다른 폴더/캠페인.png", 5]], "user_confirmed"), [1, "F-0", "user_confirmed", 0]);
  // 한글이 바르게 적힌 경로는 이전 버전의 깨진 이름이 아니다(다시 읽지 않는다).
  assert.deepEqual(run("묶음/" + old, [["묶음/캠페인.png", 5]]), [0, null, "unmatched", 1]);
  // 이름이 다르거나 크기가 다르거나 후보가 둘이면 잇지 않고 기록을 남겨 둔다(나중에 맞는 파일을 올리면 이어진다).
  assert.deepEqual(run(old, [["계획서.txt", 5]]), [0, null, "unmatched", 1]);
  assert.deepEqual(run(old, [["캠페인.png", 6]]), [0, null, "unmatched", 1]);
  assert.deepEqual(run(old, [["가/캠페인.png", 5], ["나/캠페인.png", 5]]), [0, null, "unmatched", 1]);
  // 적힌 그대로의 이름을 가진 파일이 있으면 그 파일이 먼저다. 보통 이름은 전과 같다.
  assert.deepEqual(run(old, [[old, 5], ["캠페인.png", 5]]), [1, "F-0", "exact", 0]);
  assert.deepEqual(run("사진.png", [["사진.png", 5]]), [1, "F-0", "exact", 0]);
  assert.deepEqual(run("사진.png", [["캠페인.png", 5]]), [0, null, "unmatched", 1]);
  assert.deepEqual(run("photo.png", [["캠페인.png", 5]]), [0, null, "unmatched", 1]);
});
