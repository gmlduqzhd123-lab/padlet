// Developer-only unit tests (no browser): assets/js/docx.js — 워드 문서 안에 들어갈 XML의 기본 약속.
// 원문의 글자가 태그로 읽히지 않는지, 워드가 열지 못하는 글자를 빼는지, 필요한 파일이 빠짐없이 있는지를 본다.
// 실제 MS 워드에서 열리는지는 여기서 확인하지 못한다(NOT_RUN). 가상 자료만 쓴다.
import test from "node:test";
import assert from "node:assert/strict";
import { load, wellFormed } from "./load.mjs";

const D = await load("docx");
const text = (bytes) => new TextDecoder().decode(bytes);
const documentXml = (result) => text(result.files.get("word/document.xml"));
// 문서에 실제로 보이는 글자(<w:t> 안의 글)를 XML 글자에서 원래 글자로 되돌려 잇는다.
const shownText = (xml) =>
  [...xml.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)]
    .map((m) => m[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"))
    .join("");

test("xmlSafe: XML에 둘 수 없는 글자만 빼고 나머지는 그대로 둔다", () => {
  assert.equal(D.xmlSafe("가\u0000나\u0008다\u000b라\u001f마\ufffe바\uffff"), "가나다라마바");
  assert.equal(D.xmlSafe("짝 없는 \ud83d 대리 문자 \udc00 끝"), "짝 없는  대리 문자  끝");
  const kept = "탭\t줄\n바꿈\r 한글 ABC 123 😀 𠀀 ‘따옴표’";
  assert.equal(D.xmlSafe(kept), kept);
  assert.equal(D.xmlSafe(null), "");
  assert.equal(D.xmlSafe(undefined), "");
  assert.equal(D.xmlSafe(12), "12");
});

test("xmlText: 태그·속성으로 읽힐 글자를 모두 바꾼다", () => {
  assert.equal(D.xmlText(`<w:t>&"끝"</w:t>`), "&lt;w:t&gt;&amp;&quot;끝&quot;&lt;/w:t&gt;");
  assert.equal(D.xmlText("&amp;"), "&amp;amp;");
  assert.equal(D.xmlText("보통 글 123"), "보통 글 123");
  assert.equal(D.xmlText("가\u0001<"), "가&lt;");
});

test("plainBlocks: 제목·기준 줄 다음에 글마다 제목·정보·본문, 댓글과 첨부 줄은 있을 때만", () => {
  const blocks = D.plainBlocks({
    title: "가상 글모음",
    basis: "내보내기 파일 기준",
    pieces: [
      { title: "글 1", meta: "1모둠", body: "본문 1", comments: "댓글 1", attach: "첨부 파일: 가상.png" },
      { title: "글 2", meta: "2모둠", body: "본문 2", comments: "", attach: "" },
    ],
  });
  assert.deepEqual(blocks.map((b) => b.style), ["Title", "Subtitle", "Heading1", "Meta", "Body", "Comment", "Meta", "Heading1", "Meta", "Body"]);
  assert.deepEqual(blocks.filter((b) => b.style === "Heading1").map((b) => b.text), ["글 1", "글 2"]);
});

const piece = (no, over = {}) => ({ no, id: "P-000" + no, title: `글 ${no}`, byline: "", date: "", body: `본문 ${no}`, comments: "", images: [], ...over });
const bookSettings = { title: "가상 문집", subtitle: "", editor: "", date: "", preface: "", toc: false, breaks: "chapter" };
const grouped = {
  grouped: true,
  chapters: [
    { title: "1모둠", pieces: [piece(1), piece(2)] },
    { title: "2모둠", pieces: [piece(3)] },
  ],
};
const breaks = (blocks) => blocks.filter((b) => b.breakBefore).map((b) => b.text);

test("bookBlocks: 표지 줄·머리말·차례는 적은 것만 넣는다", () => {
  const bare = D.bookBlocks(bookSettings, grouped, []);
  assert.equal(bare[0].style, "CoverTitle");
  assert.ok(!bare.some((b) => ["CoverSub", "CoverNote", "TocChapter", "TocPiece"].includes(b.style)));
  assert.ok(!bare.some((b) => b.text === "머리말" || b.text === "차례"));

  const outline = [
    { kind: "chapter", text: "1모둠", count: 2 },
    { kind: "piece", no: 1, text: "글 1", byline: "김하늘" },
    { kind: "piece", no: 2, text: "글 2", byline: "" },
  ];
  const full = D.bookBlocks({ ...bookSettings, subtitle: "윗줄", editor: "엮은이", date: "가상 날짜", preface: "머리말 글", toc: true }, grouped, outline);
  assert.deepEqual(full.slice(0, 4).map((b) => [b.style, b.text]), [["CoverSub", "윗줄"], ["CoverTitle", "가상 문집"], ["CoverNote", "엮은이"], ["CoverNote", "가상 날짜"]]);
  assert.deepEqual(full.filter((b) => b.style.startsWith("Toc")).map((b) => b.text), ["1모둠 (2편)", "1. 글 1 — 김하늘", "2. 글 2"]);
  // 머리말과 차례는 각각 새 쪽에서 시작한다.
  assert.deepEqual(breaks(full).slice(0, 2), ["머리말", "차례"]);
});

test("bookBlocks: 쪽 나눔은 고른 대로 — 묶음마다 · 글마다 · 이어서", () => {
  const of = (value, model = grouped) => breaks(D.bookBlocks({ ...bookSettings, breaks: value }, model, []));
  assert.deepEqual(of("chapter"), ["1모둠", "2모둠"]);
  // 글마다 나눠도 묶음의 첫 글은 묶음 제목과 같은 쪽에 둔다.
  assert.deepEqual(of("post"), ["1모둠", "2. 글 2", "2모둠"]);
  // 이어서 싣더라도 본문은 표지 다음 새 쪽에서 시작한다.
  assert.deepEqual(of("none"), ["1모둠"]);
  const flat = { grouped: false, chapters: [{ title: "", pieces: [piece(1), piece(2), piece(3)] }] };
  assert.deepEqual(of("chapter", flat), ["1. 글 1"]);
  assert.deepEqual(of("post", flat), ["1. 글 1", "2. 글 2", "3. 글 3"]);
  assert.deepEqual(of("none", flat), ["1. 글 1"]);
});

test("bookBlocks: 글쓴이·작성일·본문·댓글은 있는 것만 넣는다(빈 줄을 만들지 않는다)", () => {
  const model = { grouped: false, chapters: [{ title: "", pieces: [piece(1, { body: "" }), piece(2, { byline: "김하늘", date: "가상 날짜", comments: "댓글", images: [{ assetId: "F-1", name: "가상.png" }] })] }] };
  const blocks = D.bookBlocks(bookSettings, model, []).slice(1);
  assert.deepEqual(
    blocks.map((b) => (b.image ? ["그림", b.image] : [b.style, b.text])),
    [["Heading1", "1. 글 1"], ["Heading1", "2. 글 2"], ["Meta", "김하늘 · 가상 날짜"], ["Body", "본문 2"], ["그림", "F-1"], ["Comment", "댓글\n댓글"]],
  );
});

test("folioBlocks: 학생마다 새 쪽에서 시작한다(첫 학생은 빼고)", () => {
  const student = (label, over = {}) => ({ label, note: "", pieces: [{ title: "글", section: "1모둠", date: "", body: "본문", images: [], files: [], missing: [], comments: "" }], ...over });
  const students = [student("김하늘"), student("이바다", { note: "가상 메모" }), student("박산")];
  const countOf = () => "글 1편";
  const titled = D.folioBlocks({ title: "가상 글모음" }, students, countOf);
  assert.deepEqual(breaks(titled), ["가상 글모음", "가상 글모음"]);
  assert.equal(titled.filter((b) => b.style === "Kicker").length, 3);
  const untitled = D.folioBlocks({ title: "" }, students, countOf);
  assert.deepEqual(breaks(untitled), ["이바다", "박산"]);
  assert.ok(!untitled.some((b) => b.style === "Kicker"));
  assert.ok(untitled.some((b) => b.style === "Meta" && b.text === "글 1편 · 가상 메모"));
  // 첨부는 이름으로 적고, 올린 파일이 없는 것은 그렇다고 적는다.
  const withFiles = D.folioBlocks({ title: "" }, [student("최강", { pieces: [{ title: "", section: "", date: "", body: "", images: [{ assetId: "F-1", name: "가상.png" }], files: [{ name: "가상.pdf" }], missing: ["없음.hwp"], comments: "" }] })], countOf);
  assert.deepEqual(withFiles.slice(2).map((b) => (b.image ? ["그림", b.image] : [b.style, b.text])), [["Heading2", "제목 없음"], ["그림", "F-1"], ["Meta", "첨부 파일: 가상.pdf, 없음.hwp (올린 파일 없음)"]]);
});

test("docxFiles: 워드 문서에 있어야 하는 파일이 빠짐없이 있고, 서로를 가리키는 이름이 맞는다", () => {
  const result = D.docxFiles([{ style: "Title", text: "가상 문서" }, { style: "Body", text: "본문" }], { title: "가상 문서" });
  const names = [...result.files.keys()].sort();
  assert.deepEqual(names, ["[Content_Types].xml", "_rels/.rels", "docProps/core.xml", "word/_rels/document.xml.rels", "word/document.xml", "word/settings.xml", "word/styles.xml"].sort());
  for (const name of names) {
    const xml = text(result.files.get(name));
    assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'), name);
    assert.equal(wellFormed(xml), "", name);
  }
  assert.deepEqual([result.images, result.dropped], [0, []]);
  // 관계 파일이 가리키는 대상이 모두 실제로 있다.
  const targets = [...text(result.files.get("word/_rels/document.xml.rels")).matchAll(/Target="([^"]+)"/g)].map((m) => "word/" + m[1]);
  assert.deepEqual(targets.sort(), ["word/settings.xml", "word/styles.xml"]);
  for (const m of text(result.files.get("_rels/.rels")).matchAll(/Target="([^"]+)"/g)) assert.ok(result.files.has(m[1]), m[1]);
  // 종류 목록에 적힌 파일도 모두 있다.
  for (const m of text(result.files.get("[Content_Types].xml")).matchAll(/PartName="\/([^"]+)"/g)) assert.ok(result.files.has(m[1]), m[1]);
  assert.equal(D.docxBytes(result.files), names.reduce((n, name) => n + result.files.get(name).length, 0));
});

test("docxFiles: 원문의 태그·제어 문자가 문서 구조를 바꾸지 못한다", () => {
  const hostile = '</w:t></w:r></w:p><w:p><w:r><w:t>끼워 넣기 & "따옴표" \u0000\u0007\u001b 끝';
  const clean = hostile.replace(/[\u0000\u0007\u001b]/g, "");
  const blocks = [
    { style: "Title", text: hostile },
    { style: "Body", text: hostile },
    { style: "Comment", text: hostile },
    { style: "Meta", text: hostile },
  ];
  const result = D.docxFiles(blocks, { title: hostile });
  const xml = documentXml(result);
  assert.equal(wellFormed(xml), "");
  // 문단 수는 블록 수 그대로다(끼워 넣은 문단이 생기지 않는다).
  assert.equal((xml.match(/<w:p>/g) || []).length, 4);
  assert.equal(shownText(xml), clean.repeat(4));
  assert.doesNotMatch(xml, /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
  const core = text(result.files.get("docProps/core.xml"));
  assert.equal(wellFormed(core), "");
  assert.ok(core.includes("&lt;/w:t&gt;"));
  assert.doesNotMatch(core, /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
});

test("docxFiles: 줄바꿈은 줄 나눔으로, 탭은 탭으로, 빈 줄로 나뉜 본문은 문단 여러 개로 옮긴다", () => {
  const xml = documentXml(D.docxFiles([{ style: "Body", text: "첫 문단 첫 줄\n첫 문단 둘째 줄\r\n\r\n둘째\t문단\n\n\n\n셋째 문단" }]));
  assert.equal((xml.match(/<w:p>/g) || []).length, 3);
  assert.equal((xml.match(/<w:br\/>/g) || []).length, 1);
  assert.equal((xml.match(/<w:tab\/>/g) || []).length, 1);
  assert.equal(shownText(xml), "첫 문단 첫 줄첫 문단 둘째 줄둘째문단셋째 문단");
  // 새 쪽 시작 표시는 나뉜 문단 가운데 첫 문단에만 붙는다.
  const broken = documentXml(D.docxFiles([{ style: "Body", text: "하나\n\n둘", breakBefore: true }]));
  assert.equal((broken.match(/<w:pageBreakBefore\/>/g) || []).length, 1);
});

test("docxFiles: 링크·매크로·바깥 자료를 넣지 않고, 문서 속성에는 제목만 적는다", () => {
  const result = D.docxFiles([{ style: "Body", text: "https://padlet.example/board 를 보세요" }], { title: "가상 문서", pageNumbers: true, cover: true });
  const all = [...result.files.entries()].map(([name, bytes]) => name + "\n" + text(bytes)).join("\n");
  assert.doesNotMatch(all, /TargetMode="External"|<w:hyperlink|vbaProject|macroEnabled|<w:instrText[^>]*>(?! PAGE )/);
  assert.ok(![...result.files.keys()].some((name) => /\.(bin|vbs|js|exe)$/i.test(name)));
  const core = text(result.files.get("docProps/core.xml"));
  assert.ok(core.includes("<dc:title>가상 문서</dc:title>"));
  assert.doesNotMatch(core, /creator|lastModifiedBy|created|modified|revision/i);
});

test("docxFiles: 쪽 번호를 고르면 바닥글이 생기고, 표지가 있으면 첫 쪽에는 찍지 않는다", () => {
  const blocks = [{ style: "Body", text: "본문" }];
  const plain = D.docxFiles(blocks);
  assert.ok(!plain.files.has("word/footer1.xml"));
  assert.doesNotMatch(documentXml(plain), /footerReference|titlePg/);
  const numbered = D.docxFiles(blocks, { pageNumbers: true });
  assert.ok(numbered.files.has("word/footer1.xml"));
  assert.equal(wellFormed(text(numbered.files.get("word/footer1.xml"))), "");
  assert.match(documentXml(numbered), /<w:footerReference w:type="default" r:id="rIdFooter"\/>/);
  assert.doesNotMatch(documentXml(numbered), /titlePg/);
  assert.match(text(numbered.files.get("word/_rels/document.xml.rels")), /Id="rIdFooter"[^>]*Target="footer1\.xml"/);
  assert.match(text(numbered.files.get("[Content_Types].xml")), /PartName="\/word\/footer1\.xml"/);
  assert.match(documentXml(D.docxFiles(blocks, { pageNumbers: true, cover: true })), /<w:titlePg\/>/);
  // 쪽 번호 없이 표지만 있으면 첫 쪽을 따로 다룰 것이 없다.
  assert.doesNotMatch(documentXml(D.docxFiles(blocks, { cover: true })), /titlePg/);
});

test("docxFiles: 큰 글씨를 고르면 글자 크기가 함께 커진다", () => {
  const size = (options) => Number(/<w:rPrDefault><w:rPr>.*?<w:sz w:val="(\d+)"\/>/.exec(text(D.docxFiles([], options).files.get("word/styles.xml")))[1]);
  assert.ok(size({ large: true }) > size({}));
  assert.equal(wellFormed(text(D.docxFiles([], { large: true }).files.get("word/styles.xml"))), "");
});

test("docxFiles: 그림은 넣을 수 있는 것만 넣고, 넣지 못한 그림은 이름을 돌려준다", () => {
  const png = new Uint8Array([137, 80, 78, 71]);
  const pictures = {
    "F-1": { bytes: png, ext: "png", width: 400, height: 300 },
    "F-2": { bytes: png, ext: "svg", width: 400, height: 300 },
    "F-3": { bytes: png, ext: "jpeg", width: 0, height: 300 },
    "F-4": { bytes: new Uint8Array(0), ext: "gif", width: 10, height: 10 },
    "F-5": { bytes: png, ext: "jpeg", width: 4000, height: 9000 },
  };
  const blocks = [
    { image: "F-1", name: '가상 "그림" <1>.png' },
    { image: "F-2", name: "벡터.svg" },
    { image: "F-3", name: "크기 모름.jpg" },
    { image: "F-4", name: "빈 파일.gif" },
    { image: "F-9", name: "없는 파일.png" },
    { image: "F-5", name: "아주 큰 그림.jpg" },
    { image: "F-1", name: "같은 그림 다시.png" },
  ];
  assert.deepEqual(D.blockImages(blocks), ["F-1", "F-2", "F-3", "F-4", "F-9", "F-5"]);
  const result = D.docxFiles(blocks, { pictureOf: (id) => pictures[id] || null });
  assert.equal(result.images, 3);
  assert.deepEqual(result.dropped, ["벡터.svg", "크기 모름.jpg", "빈 파일.gif", "없는 파일.png"]);
  // 같은 그림은 한 번만 담고 두 번 그린다.
  const media = [...result.files.keys()].filter((name) => name.startsWith("word/media/")).sort();
  assert.deepEqual(media, ["word/media/image1.png", "word/media/image2.jpeg"]);
  assert.equal(result.files.get("word/media/image1.png"), png);
  const xml = documentXml(result);
  assert.equal(wellFormed(xml), "");
  assert.equal((xml.match(/<w:drawing>/g) || []).length, 3);
  assert.equal((xml.match(/r:embed="rIdImg1"/g) || []).length, 2);
  assert.ok(xml.includes('descr="가상 &quot;그림&quot; &lt;1&gt;.png"'));
  // 관계·종류 목록에 그림이 적혀 있고, 가리키는 파일이 실제로 있다.
  const rels = text(result.files.get("word/_rels/document.xml.rels"));
  for (const m of rels.matchAll(/Target="([^"]+)"/g)) assert.ok(result.files.has("word/" + m[1]), m[1]);
  assert.match(rels, /Id="rIdImg1"[^>]*Target="media\/image1\.png"/);
  const types = text(result.files.get("[Content_Types].xml"));
  assert.match(types, /Extension="png" ContentType="image\/png"/);
  assert.match(types, /Extension="jpeg" ContentType="image\/jpeg"/);
  assert.doesNotMatch(types, /svg|gif/);
  // 큰 그림은 쪽 안에 들어오게 줄이되 가로세로 비율을 지킨다. 작은 그림은 키우지 않는다.
  const extents = [...xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(extents[0], [400 * 9525, 300 * 9525]);
  const [cx, cy] = extents[1];
  assert.ok(cx < 4000 * 9525 && cy < 9000 * 9525);
  assert.ok(Math.abs(cx / cy - 4000 / 9000) < 0.001);
  assert.ok(cx <= 7560000 && cy <= 10692000, "A4 쪽(여백 포함)보다 크지 않다");
});
