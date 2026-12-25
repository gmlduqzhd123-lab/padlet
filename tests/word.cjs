// Developer-only regression checks (2026-12-18): 워드 문서(.docx)로 저장.
// What is checked: the document skeleton and XML (escaping, control characters, page breaks, picture sizes),
// the three downloads (글모음 · 문집 · 학생별 포트폴리오) unzipped and compared paragraph by paragraph with the
// print document made from the same screen, that display options and name masking are followed, how pictures
// are redrawn (orientation, size cap, file information dropped, unreadable files left out and reported),
// that the files hold no links, fields, macros or outside references, the size limit,
// and that nothing is stored or sent. Added 2026-12-24: the portfolio file opens each linked picture once
// (not once to check and again to embed), shows the picture progress from the start, and print reuses them.
// Fictional names and posts only.
// Local temporary HTTP origin and headless Chromium; touch is emulated.
// The files are NOT opened in Microsoft Word here. Set PADLET_WORD_OUT=<folder> to keep the downloaded files
// for checking with other tools.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  zlib = require("zlib"),
  assert = require("assert");
const { chromium, launchOptions, asciiCopy, openSaveOptions, tmp } = require("./helpers.cjs");
const fflate = require("../assets/vendor/fflate-0.8.2.js");
const versionTool = require("../tools/set-version.cjs");
const root = path.resolve(__dirname, "..");
const fixture = (name) => asciiCopy(path.join(__dirname, "fixtures", name));
const keep = process.env.PADLET_WORD_OUT;
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(req.url.split("?")[0]).replace(/^\/repo\//, "");
  const file = path.resolve(root, name || "index.html");
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (error, bytes) => {
    if (error) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream" });
    res.end(bytes);
  });
});
// 한 가지 색으로 채운 PNG(가상 그림). note를 주면 파일 속 정보(tEXt)로 넣는다.
function png(w, h, rgb, note) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes) => {
    let c = 0xffffffff;
    for (const x of bytes) c = table[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: w }, () => Buffer.from(rgb)))]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    ...(note ? [chunk("tEXt", Buffer.from("Comment\0" + note, "latin1"))] : []),
    chunk("IDAT", zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
// 1×1 GIF(가상 그림).
const GIF = Buffer.from("47494638396101000100800000ffffff00000021f90401000000002c00000000010001000002024401003b", "hex");
const MARK_PNG = "SECRET-MARK-PNG",
  MARK_JPG = "SECRET-MARK-JPG";
// JPEG 맨 앞에 ‘오른쪽으로 눕혀 찍음(방향 6)’ 정보와 메모를 끼워 넣는다.
function tagJpeg(bytes) {
  const exif = Buffer.concat([
    Buffer.from("Exif\0\0", "latin1"),
    Buffer.from("4d4d002a00000008", "hex"),
    Buffer.from("0001", "hex"),
    Buffer.from("011200030000000100060000", "hex"),
    Buffer.from("00000000", "hex"),
  ]);
  const seg = (marker, data) => {
    const len = Buffer.alloc(2);
    len.writeUInt16BE(data.length + 2);
    return Buffer.concat([Buffer.from([0xff, marker]), len, data]);
  };
  return Buffer.concat([bytes.subarray(0, 2), seg(0xe1, exif), seg(0xfe, Buffer.from(MARK_JPG)), bytes.subarray(2)]);
}
const pngSize = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)];
function jpegSize(b) {
  for (let i = 2; i < b.length - 8; ) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
const unescapeXml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
// .docx 하나를 풀어 읽기 쉬운 모양으로 바꾼다.
function openDocx(bytes, name) {
  if (keep) {
    fs.mkdirSync(keep, { recursive: true });
    fs.writeFileSync(path.join(keep, name), bytes);
  }
  const zip = fflate.unzipSync(new Uint8Array(bytes));
  const names = Object.keys(zip);
  const file = (n) => Buffer.from(zip[n]);
  const xml = (n) => file(n).toString("utf8");
  const rels = Object.fromEntries([...xml("word/_rels/document.xml.rels").matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const main = xml("word/document.xml");
  const body = main.slice(main.indexOf("<w:body>") + 8, main.lastIndexOf("<w:sectPr>"));
  const paras = body
    .split("</w:p>")
    .filter(Boolean)
    .map((p) => {
      const rid = (p.match(/r:embed="([^"]+)"/) || [])[1];
      return {
        style: (p.match(/<w:pStyle w:val="([^"]+)"/) || [])[1],
        brk: p.includes("<w:pageBreakBefore/>"),
        text: rid
          ? unescapeXml((p.match(/descr="([^"]*)"/) || [])[1])
          : [...p.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>|<w:br\/>|<w:tab\/>/g)]
              .map((m) => (m[0] === "<w:br/>" ? "\n" : m[0] === "<w:tab/>" ? "\t" : unescapeXml(m[1])))
              .join(""),
        media: rid ? "word/" + rels[rid] : undefined,
        size: rid ? [Number((p.match(/<wp:extent cx="(\d+)"/) || [])[1]), Number((p.match(/<wp:extent cx="\d+" cy="(\d+)"/) || [])[1])] : undefined,
      };
    });
  // 빈 줄로 나뉜 본문·댓글 문단을 다시 한 덩어리로 잇는다(인쇄 문서와 견주기 위해).
  const flat = [];
  for (const p of paras) {
    const last = flat[flat.length - 1];
    if (last && !p.brk && p.style === last[0] && (p.style === "Body" || p.style === "Comment")) last[1] += "\n\n" + p.text;
    else flat.push([p.style, p.text]);
  }
  return { bytes, names, file, xml, rels, main, paras, flat, sect: main.slice(main.lastIndexOf("<w:sectPr>")) };
}
const tidy = (s) => s.replace(/\r\n?/g, "\n").replace(/\n[ \t]*\n+/g, "\n\n").replace(/^\n+|\n+$/g, "");
const ALLOWED = /^(\[Content_Types\]\.xml|_rels\/\.rels|docProps\/core\.xml|word\/(document|styles|settings|footer1)\.xml|word\/_rels\/document\.xml\.rels|word\/media\/image\d+\.(png|jpeg|gif))$/;
// 문서 안에 링크·필드·매크로·바깥 자료·만든 사람 정보가 없는지 본다.
function assertInert(doc, label) {
  assert.equal(doc.names[0], "[Content_Types].xml", label + ": content types come first");
  for (const n of doc.names) assert(ALLOWED.test(n), `${label}: unexpected part ${n}`);
  // ZIP 첫 항목의 시각은 고정값(2020-01-01 00:00)이다. 만든 때를 남기지 않는다.
  assert.equal(doc.bytes.subarray(10, 14).toString("hex"), "00002150", label + ": fixed entry time");
  const relsText = doc.xml("word/_rels/document.xml.rels") + doc.xml("_rels/.rels");
  assert(!/TargetMode|Target="[^"]*(:|\.\.)/.test(relsText), label + ": no outside or escaping targets");
  for (const target of Object.values(doc.rels)) assert(doc.names.includes("word/" + target), `${label}: relationship target ${target} exists`);
  assert(!/<w:hyperlink|w:fldSimple|w:instrText|w:fldChar|<w:object|w:altChunk|<script|<w:control|w:attachedTemplate/i.test(doc.main), label + ": no links, fields, objects or scripts in the body");
  assert(!/macro|vba|activeX|oleObject/i.test(doc.xml("[Content_Types].xml")), label + ": no macro or embedded-object types");
  assert(!/creator|lastModifiedBy|dcterms|created|modified/i.test(doc.xml("docProps/core.xml")), label + ": no author or time in the properties");
  assert(!doc.names.includes("docProps/app.xml"));
}

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch(launchOptions);
  const checks = [];
  const pass = (name) => {
    checks.push(name);
    console.log("PASS " + name);
  };
  try {
    const site = `http://127.0.0.1:${server.address().port}/repo/`;
    const { version } = versionTool.check();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    const pageErrors = [],
      external = [],
      sent = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    page.on("dialog", (d) => d.accept());
    context.on("request", (r) => {
      if (!r.url().startsWith(site) && !/^(blob|data):/.test(r.url())) external.push(r.url());
      sent.push(r.url() + "\n" + (r.postData() || ""));
    });
    const fakePrint = () => {
      window.__printCalls = 0;
      window.print = () => {
        window.__printCalls++;
      };
    };
    await page.addInitScript(fakePrint);
    await page.goto(site + "index.html");
    await page.waitForFunction(() => document.documentElement.dataset.appReady === "1");
    const text = (id) => page.locator("#" + id).textContent();
    const STATUS = { "#saveDocx": "saveResult", "#bookDocx": "bookStatus", "#folioDocx": "folioStatus" };
    const grab = async (selector) => {
      const [download] = await Promise.all([page.waitForEvent("download"), page.locator(selector).click()]);
      // 이 시험 환경의 브라우저는 한글 파일 이름을 알려 주지 않으므로, 이름은 화면의 안내에서 읽는다.
      const bytes = fs.readFileSync(await download.path());
      const status = await text(STATUS[selector]);
      const name = (status.match(/^✅ '([^']+)' 다운로드가 시작되었습니다/) || [])[1];
      assert(name, "the status names the downloaded file");
      return { name, status, doc: openDocx(bytes, name) };
    };
    // 문서 안의 XML이 모두 올바른 XML인지 브라우저의 XML 해석기로 확인한다.
    const wellFormed = async (doc, label) => {
      const parts = doc.names.filter((n) => /\.(xml|rels)$/.test(n));
      const bad = await page.evaluate(
        (list) => list.filter(([, s]) => new DOMParser().parseFromString(s, "application/xml").getElementsByTagName("parsererror").length).map(([n]) => n),
        parts.map((n) => [n, doc.xml(n)]),
      );
      assert.deepEqual(bad, [], label + ": every XML part is well formed");
      assert(parts.length >= 6);
    };
    const home = async () => {
      await page.locator(".reset-btn:visible").first().click();
      await page.locator("#startScreen").waitFor({ state: "visible" });
    };
    const afterPrint = () => page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    const print = async (selector) => {
      const before = await page.evaluate(() => window.__printCalls);
      await page.locator(selector).click();
      await page.waitForFunction((n) => window.__printCalls > n, before);
    };
    // 인쇄 전용 문서를 워드 문서와 견줄 수 있는 [문단 모양, 글자] 목록으로 읽는다.
    const printedFlat = (grouped) =>
      page.evaluate((grouped) => {
        const kinds = [
          [".print-doc > h1", "Title"],
          [".print-basis", "Subtitle"],
          ["#printDoc > article > h2", "Heading1"],
          [".print-comments", "Comment"],
          [".print-body", "Body"],
          [".print-meta", "Meta"],
          [".book-cover-sub", "CoverSub"],
          [".book-cover h1", "CoverTitle"],
          [".book-cover-foot p", "CoverNote"],
          [".book-preface h2, .book-toc h2, .book-chapter-title", "Heading1"],
          [".book-piece h3", grouped ? "Heading2" : "Heading1"],
          [".book-byline", "Meta"],
          [".book-comments", "Comment"],
          [".book-text", "Body"],
          [".folio-kicker", "Kicker"],
          [".folio-student > h1", "Heading1"],
          [".folio-count, .folio-meta", "Meta"],
          [".folio-piece h2", "Heading2"],
          [".folio-comments", "Comment"],
          [".folio-text", "Body"],
        ];
        const out = [];
        for (const el of document.querySelectorAll("#printDoc *")) {
          if (el.tagName === "IMG") out.push(["Picture", el.alt]);
          else if (el.matches("li.book-toc-chapter")) out.push(["TocChapter", `${el.children[0].textContent} (${el.children[1].textContent})`]);
          else if (el.matches("li.book-toc-piece"))
            out.push(["TocPiece", `${el.children[0].textContent} ${el.children[1].textContent}` + (el.children[2] ? ` — ${el.children[2].textContent}` : "")]);
          else {
            const kind = kinds.find(([sel]) => el.matches(sel));
            if (kind) out.push([kind[1], el.textContent]);
          }
        }
        return out;
      }, grouped);
    const same = (doc, printed, label) => {
      if (process.env.PADLET_WORD_DEBUG) {
        const a = doc.flat.map(([s, t]) => [s, tidy(t)]), b = printed.map(([s, t]) => [s, tidy(t)]);
        for (let i = 0; i < Math.max(a.length, b.length); i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) { console.log(label, i, "docx", a[i], "print", b[i]); break; }
      }
      assert.deepEqual(
        doc.flat.map(([s, t]) => [s, tidy(t)]),
        printed.map(([s, t]) => [s, tidy(t)]),
        label + ": same paragraphs as the print document",
      );
    };

    // 1) 계산(화면 없이): 글자 바꾸기, 뼈대와 쪽 나눔, XML과 그림 크기.
    const unit = await page.evaluate(async (v) => {
      const m = await import(`./assets/js/docx.js?v=${v}`);
      const dec = (bytes) => new TextDecoder().decode(bytes);
      const piece = (no, title, extra = {}) => ({ no, title, byline: "가온", date: "2026-09-01", body: "본문 " + no, comments: "", images: [], ...extra });
      const model = {
        grouped: true,
        chapters: [
          { title: "1모둠", pieces: [piece(1, "가", { images: [{ assetId: "A", name: "a.png" }] }), piece(2, "나", { comments: "다람: 좋아요" })] },
          { title: "2모둠", pieces: [piece(3, "다", { images: [{ assetId: "A", name: "again.png" }, { assetId: "BAD", name: "못 여는 그림.jpg" }, { assetId: "WIDE", name: "w.png" }, { assetId: "TALL", name: "t.png" }] })] },
        ],
      };
      const outline = [
        { kind: "chapter", text: "1모둠", count: 2 },
        { kind: "piece", no: 1, text: "가", byline: "가온" },
        { kind: "piece", no: 2, text: "나", byline: "" },
      ];
      const settings = { title: "문집 <b>&</b>", subtitle: "윗줄", editor: "엮은이", date: "2026년", preface: "첫 문단\n둘째 줄\n\n\n둘째 문단", toc: true, breaks: "chapter" };
      const frozen = JSON.stringify([settings, model, outline]);
      const breaks = (mode, grouped = true) =>
        m
          .bookBlocks({ ...settings, breaks: mode, preface: "", toc: false }, grouped ? model : { grouped: false, chapters: [{ title: "", pieces: model.chapters.flatMap((c) => c.pieces) }] }, outline)
          .filter((b) => /^Heading/.test(b.style || ""))
          .map((b) => `${b.style.slice(-1)}${b.breakBefore ? "!" : ""}${b.text}`);
      const pics = {
        A: { bytes: new Uint8Array([1, 2, 3]), ext: "png", width: 300, height: 150 },
        WIDE: { bytes: new Uint8Array([4]), ext: "jpeg", width: 3000, height: 300 },
        TALL: { bytes: new Uint8Array([5]), ext: "gif", width: 300, height: 3000 },
        // 형식을 모르는 그림과 크기가 없는 그림은 넣지 않는다.
        BAD: { bytes: new Uint8Array([6]), ext: "svg", width: 10, height: 10 },
      };
      const blocks = m.bookBlocks(settings, model, outline);
      const made = m.docxFiles(blocks, { title: "문집\n<제목>", large: true, pageNumbers: true, cover: true, pictureOf: (id) => pics[id] || null });
      const doc = dec(made.files.get("word/document.xml"));
      const bare = m.docxFiles(m.plainBlocks({ title: "t", basis: "b", pieces: [{ title: "가", meta: "m", body: "x\ty\n\n=1+1", comments: "", attach: "" }] }));
      const folio = m.folioBlocks(
        { title: "묶음" },
        [
          { label: "가온", note: "", pieces: [{ title: "", section: "국어", date: "", body: "b", images: [], files: [{ name: "a.hwp" }], missing: ["없음.pdf"], comments: "c" }] },
          { label: "나래", note: "표기 2가지", pieces: [] },
        ],
        (s) => `글 ${s.pieces.length}편`,
      );
      return {
        safe: [m.xmlSafe("a\u0000b\u0001c\u000bd\ud800e\ufffff\tg\nh😀"), m.xmlText(`<a href="x">&'`), m.xmlSafe(null), m.xmlText(7)],
        blocks: blocks.map((b) => (b.image ? `img:${b.image}` : `${b.style}${b.breakBefore ? "!" : ""}`)).join(" "),
        chapter: breaks("chapter"),
        post: breaks("post"),
        none: breaks("none"),
        flatPost: breaks("post", false),
        flatNone: breaks("none", false),
        untouched: JSON.stringify([settings, model, outline]) === frozen,
        ids: m.blockImages(blocks),
        names: [...made.files.keys()].sort(),
        images: made.images,
        dropped: made.dropped,
        media: [...made.files.keys()].filter((k) => k.startsWith("word/media/")).map((k) => [k, [...made.files.get(k)].join(",")]),
        extents: [...doc.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g)].map((x) => [Number(x[1]), Number(x[2])]),
        embeds: [...doc.matchAll(/r:embed="([^"]+)"/g)].map((x) => x[1]),
        escaped: doc.includes("문집 &lt;b&gt;&amp;&lt;/b&gt;") && !doc.includes("<b>"),
        preface: [...doc.matchAll(/<w:pStyle w:val="Body"\/><\/w:pPr><w:r>(.*?)<\/w:r>/g)].map((x) => x[1])[0],
        titlePg: doc.includes("<w:titlePg/>"),
        footerRef: doc.includes('<w:footerReference w:type="default" r:id="rIdFooter"/>'),
        footer: dec(made.files.get("word/footer1.xml")).includes(" PAGE "),
        types: dec(made.files.get("[Content_Types].xml")),
        large: /<w:rPrDefault><w:rPr>.*?<w:sz w:val="28"\/>/.test(dec(made.files.get("word/styles.xml"))),
        normal: /<w:rPrDefault><w:rPr>.*?<w:sz w:val="22"\/>/.test(dec(bare.files.get("word/styles.xml"))),
        core: dec(made.files.get("docProps/core.xml")),
        bareNames: [...bare.files.keys()].sort(),
        bareSect: dec(bare.files.get("word/document.xml")).match(/<w:sectPr>.*<\/w:sectPr>/)[0],
        bareBody: [...dec(bare.files.get("word/document.xml")).matchAll(/<w:pStyle w:val="Body"\/><\/w:pPr>(.*?)<\/w:p>/g)].map((x) => x[1]),
        weight: [m.docxBytes(bare.files) === [...bare.files.values()].reduce((n, b) => n + b.length, 0), m.docxBytes(new Map([["a", new Uint8Array(5)], ["b", new Uint8Array(7)]]))],
        folio: folio.map((b) => `${b.style}${b.breakBefore ? "!" : ""}:${b.text}`),
        mime: m.DOCX_MIME,
      };
    }, version);
    // XML에 둘 수 없는 글자(제어 문자, 짝 없는 대리 문자, U+FFFF)는 빠지고 탭·줄바꿈·그림 글자는 남는다.
    assert.deepEqual(unit.safe, ["abcdef\tg\nh😀", "&lt;a href=&quot;x&quot;&gt;&amp;'", "", "7"]);
    assert.equal(
      unit.blocks,
      "CoverSub CoverTitle CoverNote CoverNote Heading1! Body Heading1! TocChapter TocPiece TocPiece Heading1! Heading2 Meta Body img:A Heading2 Meta Body Comment Heading1! Heading2 Meta Body img:A img:BAD img:WIDE img:TALL",
    );
    // 쪽 나눔: 묶음마다 / 글마다(묶음의 첫 글은 묶음 제목과 같은 쪽) / 이어서(본문 첫머리만).
    assert.deepEqual(unit.chapter, ["1!1모둠", "21. 가", "22. 나", "1!2모둠", "23. 다"]);
    assert.deepEqual(unit.post, ["1!1모둠", "21. 가", "2!2. 나", "1!2모둠", "23. 다"]);
    assert.deepEqual(unit.none, ["1!1모둠", "21. 가", "22. 나", "12모둠", "23. 다"]);
    assert.deepEqual(unit.flatPost, ["1!1. 가", "1!2. 나", "1!3. 다"]);
    assert.deepEqual(unit.flatNone, ["1!1. 가", "12. 나", "13. 다"]);
    assert.equal(unit.untouched, true);
    assert.deepEqual(unit.ids, ["A", "BAD", "WIDE", "TALL"]);
    assert.deepEqual(unit.names, [
      "[Content_Types].xml",
      "_rels/.rels",
      "docProps/core.xml",
      "word/_rels/document.xml.rels",
      "word/document.xml",
      "word/footer1.xml",
      "word/media/image1.png",
      "word/media/image2.jpeg",
      "word/media/image3.gif",
      "word/settings.xml",
      "word/styles.xml",
    ]);
    // 같은 그림을 두 번 써도 파일은 하나만 담는다. 넣을 수 없는 그림은 이름을 돌려준다.
    assert.equal(unit.images, 4);
    assert.deepEqual(unit.dropped, ["못 여는 그림.jpg"]);
    assert.deepEqual(unit.media, [
      ["word/media/image1.png", "1,2,3"],
      ["word/media/image2.jpeg", "4"],
      ["word/media/image3.gif", "5"],
    ]);
    assert.deepEqual(unit.embeds, ["rIdImg1", "rIdImg1", "rIdImg2", "rIdImg3"]);
    // 96dpi 기준 크기. 폭(5731510)과 높이(5000000) 한도 안으로 비율을 지켜 줄인다.
    assert.deepEqual(unit.extents, [
      [2857500, 1428750],
      [2857500, 1428750],
      [5731510, 573151],
      [500000, 5000000],
    ]);
    assert.equal(unit.escaped, true);
    assert.equal(unit.preface, '<w:t xml:space="preserve">첫 문단</w:t><w:br/><w:t xml:space="preserve">둘째 줄</w:t>');
    assert.deepEqual([unit.titlePg, unit.footerRef, unit.footer, unit.large, unit.normal], [true, true, true, true, true]);
    assert.match(unit.types, /Extension="png" ContentType="image\/png".*Extension="jpeg" ContentType="image\/jpeg".*Extension="gif" ContentType="image\/gif".*footer1\.xml/);
    assert(unit.core.includes("<dc:title>문집 &lt;제목&gt;</dc:title>") && !/creator|created|modified/.test(unit.core));
    // 쪽 번호를 켜지 않으면 바닥글 파일도 없다.
    assert.deepEqual(unit.bareNames, ["[Content_Types].xml", "_rels/.rels", "docProps/core.xml", "word/_rels/document.xml.rels", "word/document.xml", "word/settings.xml", "word/styles.xml"]);
    assert(!/footerReference|titlePg/.test(unit.bareSect) && unit.bareSect.includes('<w:pgSz w:w="11906" w:h="16838"/>'));
    // 탭은 탭으로, 수식처럼 보이는 글(=1+1)은 글자 그대로.
    assert.deepEqual(unit.bareBody, ['<w:r><w:t xml:space="preserve">x</w:t><w:tab/><w:t xml:space="preserve">y</w:t></w:r>', '<w:r><w:t xml:space="preserve">=1+1</w:t></w:r>']);
    assert.deepEqual(unit.weight, [true, 12]);
    assert.deepEqual(unit.folio, [
      "Kicker:묶음",
      "Heading1:가온",
      "Meta:글 1편",
      "Heading2:제목 없음",
      "Meta:국어",
      "Body:b",
      "Meta:첨부 파일: a.hwp, 없음.pdf (올린 파일 없음)",
      "Comment:댓글\nc",
      "Kicker!:묶음",
      "Heading1:나래",
      "Meta:글 0편 · 표기 2가지",
    ]);
    assert.equal(unit.mime, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    pass("skeleton and XML: characters XML cannot hold are removed, markup stays text, page breaks follow the chosen mode, pictures keep their ratio inside the page, one copy per picture, inputs not modified");

    // 2) 글모음: ‘인쇄 · PDF로 저장’과 같은 내용이 워드 문서로 나온다.
    const ATTACHMENTS = [
      { name: "소풍.png", mimeType: "image/png", buffer: png(600, 360, [120, 180, 110], MARK_PNG) },
      // 이름은 그림이지만 열 수 없는 파일.
      { name: "실험.jpg", mimeType: "image/jpeg", buffer: Buffer.from("fictional bytes, not a picture") },
      { name: "위험.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="window.bad=3"><rect width="9" height="9"/></svg>') },
    ];
    const load = async () => {
      await page.setInputFiles("#attachments", ATTACHMENTS);
      await page.setInputFiles("#dataFile", fixture("가상문집.csv"));
      await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "8");
    };
    await load();
    await page.fill("#exportName", "가상 5학년 글");
    const readPlainPrint = async () => {
      await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
      const flat = await printedFlat(false);
      await afterPrint();
      return flat;
    };
    let { name, doc } = await grab("#saveDocx");
    assert.equal(name, "가상 5학년 글_패들렛정리.docx");
    assertInert(doc, "plain");
    await wellFormed(doc, "plain");
    same(doc, await readPlainPrint(), "plain");
    assert.deepEqual(doc.flat.slice(0, 3), [
      ["Title", "가상 5학년 글"],
      ["Subtitle", "내보내기 파일 기준 · 게시물 8개"],
      ["Heading1", "봄 소풍"],
    ]);
    assert.equal(doc.paras.filter((p) => p.style === "Heading1").length, 8);
    // 꾸민 태그와 수식처럼 보이는 글이 글자 그대로 들어간다.
    assert(doc.flat.some(([s, t]) => s === "Heading1" && t === '<img src=x onerror="window.bad=1">'));
    // 본문의 <script>는 가져올 때 이미 지워진다. 수식처럼 보이는 줄은 글자 그대로 남는다.
    assert(doc.flat.some(([s, t]) => s === "Body" && t === '=HYPERLINK("http://example.com")\n꾸민 태그가 글자로만 보여야 합니다.'));
    assert(!doc.main.includes("window.bad=2"));
    assert(doc.flat.some(([s, t]) => s === "Heading1" && t === "[제목 없음]"));
    // 글모음에는 그림을 넣지 않고 첨부 이름만 적는다. 쪽 번호는 넣되 표지(첫 쪽 예외)는 없다.
    assert(!doc.names.some((n) => n.startsWith("word/media/")));
    assert(doc.flat.some(([s, t]) => s === "Meta" && t === "첨부: 소풍.png"));
    assert(doc.names.includes("word/footer1.xml") && doc.sect.includes("footerReference") && !doc.sect.includes("titlePg"));
    assert(doc.xml("docProps/core.xml").includes("<dc:title>가상 5학년 글</dc:title>"));
    let status = await text("saveResult");
    assert.match(status, /^✅ '가상 5학년 글_패들렛정리\.docx' 다운로드가 시작되었습니다\. \(글 8편\) 다운로드 시작만 확인했으며/);
    assert.match(status, /MS 워드 형식\(\.docx\).*다른 프로그램에서는 모양이 다르게 보이거나 열리지 않을 수 있으며, 그 부분은 앱이 확인하지 못했습니다/);
    assert(!/저장했습니다|저장 완료|저장되었습니다/.test(status), "never claims the file was saved");
    assert.equal(await page.locator("#saveDocx").isDisabled(), false);
    pass("글모음: the Word file has the same paragraphs as the print document, markup and formula-like text stay plain text, no pictures, page numbers, and the status claims only that the download started");

    // 3) 표시 옵션과 이름 가리기, 체크와 정렬을 따른다.
    await openSaveOptions(page);
    const authors = () => doc.flat.filter(([s, t]) => s === "Meta" && t.startsWith("섹션:")).map(([, t]) => t);
    assert(authors()[0].includes("작성자: 김하늘") && authors()[0].includes("작성일: 2026-04-02"));
    assert(!doc.flat.some(([s]) => s === "Comment"), "comments are off by default");
    await page.locator("#showComments").check();
    await page.locator("#showDate").uncheck();
    await page.locator("#anonymizeAuthors").check();
    ({ doc } = await grab("#saveDocx"));
    same(doc, await readPlainPrint(), "plain with options");
    assert(doc.flat.some(([s, t]) => s === "Comment" && t.startsWith("댓글:\n") && t.includes("다음에도 같이 가자")));
    assert(authors().every((t) => !t.includes("작성일")));
    assert(!doc.main.includes("김하늘") || doc.flat.some(([s, t]) => s === "Comment" && t.includes("김하늘")) || false, "masked names leave the meta lines");
    assert(authors().every((t) => !/김하늘|이바다|박산|최강|정들|한별/.test(t)), "author names are masked in the Word file");
    await page.locator("#showAuthor").uncheck();
    await page.locator("#anonymizeAuthors").uncheck();
    await page.locator("#showComments").uncheck();
    await page.locator("#posts .post", { hasText: "우리 집 강아지" }).locator("input[type=checkbox]").uncheck();
    await page.selectOption("#sortOrder", "title");
    ({ doc } = await grab("#saveDocx"));
    same(doc, await readPlainPrint(), "plain sorted");
    assert.equal(doc.flat[1][1], "내보내기 파일 기준 · 게시물 7개");
    assert(!doc.main.includes("우리 집 강아지") && !doc.main.includes("작성자:"));
    await page.selectOption("#sortOrder", "");
    await page.locator("#showAuthor").check();
    await page.locator("#showDate").check();
    await page.locator("#posts .post", { hasText: "우리 집 강아지" }).locator("input[type=checkbox]").check();
    // 체크한 글이 없으면 만들지 않고 이유를 알린다.
    await page.click("#selectNone");
    await page.click("#saveDocx");
    await page.waitForFunction(() => document.getElementById("saveResult").textContent.includes("먼저 저장할 게시물을 하나 이상 체크해 주세요."));
    assert.equal(await page.locator("#saveDocx").isDisabled(), false);
    await page.click("#selectAll");
    pass("글모음 follows the display options, name masking, the checked posts and the list order; with nothing checked it explains instead of making an empty file");

    // 4) 문집: 표지 · 머리말 · 차례 · 묶음. 인쇄용 문집과 같은 내용, 고른 쪽 나눔과 큰 글씨를 따른다.
    await page.locator("#bookDrawer > summary").click();
    await page.locator("#bookOutline li").first().waitFor();
    await page.fill("#bookTitle", "가상의 숲에서");
    await page.fill("#bookSubtitle", "2026학년도 5학년 1반");
    await page.fill("#bookEditor", "엮은이 가상 선생님");
    await page.fill("#bookDate", "2026년 12월");
    // 머리말에 XML에 둘 수 없는 제어 문자를 섞는다(붙여 넣은 글에 가끔 들어 있다).
    await page.evaluate(() => {
      const el = document.getElementById("bookPreface");
      el.value = "한 해 동안 쓴 글을 모았습니다.\u0001\u000b\n\n<머리말> & 둘째 문단";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.locator("#showComments").check();
    let got = await grab("#bookDocx");
    doc = got.doc;
    assert.equal(got.name, "가상의 숲에서_문집.docx");
    assertInert({ ...doc, main: doc.main }, "book");
    await wellFormed(doc, "book");
    await print("#bookPrint");
    let printed = await printedFlat(true);
    await afterPrint();
    // 인쇄 문서는 제어 문자를 그대로 두지만 워드 문서에서는 뺀다.
    same(doc, printed.map(([s, t]) => [s, t.replace(/[\u0001\u000b]/g, "")]), "book");
    assert.deepEqual(
      doc.paras.slice(0, 6).map((p) => [p.style, p.brk, p.text]),
      [
        ["CoverSub", false, "2026학년도 5학년 1반"],
        ["CoverTitle", false, "가상의 숲에서"],
        ["CoverNote", false, "엮은이 가상 선생님"],
        ["CoverNote", false, "2026년 12월"],
        ["Heading1", true, "머리말"],
        ["Body", false, "한 해 동안 쓴 글을 모았습니다."],
      ],
    );
    const breaks = () => doc.paras.filter((p) => p.brk).map((p) => p.text);
    assert.deepEqual(breaks(), ["머리말", "차례", "1모둠", "2모둠", "3모둠", "그 밖의 글"]);
    assert(doc.flat.some(([s, t]) => s === "TocChapter" && t === "1모둠 (3편)") && doc.flat.some(([s, t]) => s === "TocPiece" && t === "1. 봄 소풍 — 김하늘"));
    // 그림: 열 수 있는 것만 넣고, 못 넣은 것은 알린다. 쪽 번호는 표지를 뺀다.
    assert.deepEqual(doc.paras.filter((p) => p.media).map((p) => [p.text, p.media]), [["소풍.png", "word/media/image1.png"]]);
    assert(doc.sect.includes("<w:titlePg/>") && doc.names.includes("word/footer1.xml"));
    status = got.status;
    assert.match(status, /^✅ '가상의 숲에서_문집\.docx' 다운로드가 시작되었습니다\. \(글 8편, 그림 1장\)/);
    assert.match(status, /그림 1장은 열 수 없어 뺐습니다\(실험\.jpg\)\..*쪽 번호는 표지를 빼고 아래 가운데에 들어갑니다\./);
    assert(/<w:rPrDefault><w:rPr>.*?<w:sz w:val="22"\/>/.test(doc.xml("word/styles.xml")));
    await page.selectOption("#bookBreak", "post");
    await page.locator("#bookLarge").check();
    await page.locator("#bookToc").uncheck();
    await page.locator("#bookImages").uncheck();
    ({ doc } = await grab("#bookDocx"));
    assert.deepEqual(breaks(), ["머리말", "1모둠", "2. 우리 집 강아지", "3. 이름을 적지 않은 글", "2모둠", "5. (제목 없음)", "3모둠", "7. 긴 글: 일 년을 돌아보며", "그 밖의 글"]);
    assert(/<w:rPrDefault><w:rPr>.*?<w:sz w:val="28"\/>/.test(doc.xml("word/styles.xml")), "large print");
    assert(!doc.names.some((n) => n.startsWith("word/media/")) && !doc.flat.some(([s]) => s === "TocPiece" || s === "Picture"));
    assert(!(await text("bookStatus")).includes("그림"));
    await page.selectOption("#bookGroup", "none");
    await page.selectOption("#bookBreak", "none");
    ({ doc } = await grab("#bookDocx"));
    assert.deepEqual(breaks(), ["머리말", "1. 봄 소풍"]);
    assert.equal(doc.paras.filter((p) => p.style === "Heading1").length, 9, "ungrouped pieces are top-level headings");
    await print("#bookPrint");
    printed = await printedFlat(false);
    await afterPrint();
    same(doc, printed.map(([s, t]) => [s, t.replace(/[\u0001\u000b]/g, "")]), "book without groups");
    // 이름 가리기를 켜면 문집 워드 문서에도 이름이 나오지 않는다.
    await page.locator("#anonymizeAuthors").check();
    await page.locator("#showComments").uncheck();
    ({ doc } = await grab("#bookDocx"));
    assert(!/김하늘|이바다|박산|최강|정들|한별/.test(doc.main), "masked book");
    await page.locator("#anonymizeAuthors").uncheck();
    pass("문집: cover, preface, contents and chapters match the print book; page breaks, large print, pictures and name masking follow the settings; control characters are dropped; no page number on the cover");
    await home();
    assert.equal(await text("saveResult"), "");
    assert.equal(await text("bookStatus"), "");

    // 5) 그림을 문서에 넣는 방법: 다시 그려 넣는다(방향·크기·파일 속 정보), 작은 GIF만 그대로.
    const drawn = await page.evaluate(async () => {
      const make = async (w, h, type, clear) => {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#3a7";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#fd4";
        ctx.fillRect(0, 0, w / 3, h / 2);
        if (clear) ctx.clearRect(w / 2, 0, w / 2, h);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.9));
        return [blob.type, [...new Uint8Array(await blob.arrayBuffer())]];
      };
      return { jpeg: await make(300, 100, "image/jpeg"), webp: await make(200, 100, "image/webp"), clearWebp: await make(200, 100, "image/webp", true) };
    });
    assert.deepEqual([drawn.jpeg[0], drawn.webp[0], drawn.clearWebp[0]], ["image/jpeg", "image/webp", "image/webp"]);
    const source = {
      "메모.png": png(600, 360, [120, 180, 110], MARK_PNG),
      "큰그림.png": png(2400, 1200, [200, 120, 90]),
      "눕힌사진.jpg": tagJpeg(Buffer.from(drawn.jpeg[1])),
      "웹사진.webp": Buffer.from(drawn.webp[1]),
      "투명.webp": Buffer.from(drawn.clearWebp[1]),
      "움직임.gif": GIF,
      // 이름은 JPG지만 내용은 PNG인 파일, 이름은 PNG지만 그림이 아닌 파일.
      "이름만.jpg": png(50, 40, [10, 20, 30]),
      "가짜.png": Buffer.from("fictional bytes, not a picture"),
    };
    assert(source["눕힌사진.jpg"].includes(MARK_JPG) && source["메모.png"].includes(MARK_PNG));
    const picRows = ["제목,본문,작성자,첨부", ...Object.keys(source).map((n, i) => `그림 글 ${i + 1},가상 본문,가온,${n}`), "같은 그림 다시,가상 본문,나래,메모.png"];
    await page.setInputFiles("#attachments", Object.entries(source).map(([n, buffer]) => ({ name: n, mimeType: "application/octet-stream", buffer })));
    await page.setInputFiles("#dataFile", { name: "pictures.csv", mimeType: "text/csv", buffer: Buffer.from("\uFEFF" + picRows.join("\n")) });
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "9");
    await page.locator("#bookDrawer > summary").click();
    await page.locator("#bookOutline li").first().waitFor();
    await page.locator("#bookToc").uncheck();
    got = await grab("#bookDocx");
    doc = got.doc;
    assertInert(doc, "pictures");
    await wellFormed(doc, "pictures");
    const pics = Object.fromEntries(doc.paras.filter((p) => p.media).map((p) => [p.text, p]));
    assert.deepEqual(Object.keys(pics), ["메모.png", "큰그림.png", "눕힌사진.jpg", "웹사진.webp", "투명.webp", "움직임.gif", "이름만.jpg"]);
    const media = (n) => doc.file(pics[n].media);
    const isPng = (b) => b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    const isJpeg = (b) => b.subarray(0, 3).toString("hex") === "ffd8ff";
    // PNG: 다시 그려서 파일 속 메모가 따라오지 않는다.
    assert(isPng(media("메모.png")) && !media("메모.png").includes(MARK_PNG));
    assert.deepEqual(pngSize(media("메모.png")), [600, 360]);
    assert.deepEqual(pics["메모.png"].size, [5715000, 3429000]);
    // 큰 그림: 긴 변 1600픽셀로 줄이고 쪽 폭에 맞춘다.
    assert.deepEqual(pngSize(media("큰그림.png")), [1600, 800]);
    assert.deepEqual(pics["큰그림.png"].size, [5731510, 2865755]);
    // 눕혀 찍은 사진(300×100, 방향 6): 바로 세워(100×300) JPG로 다시 그리고 메모·방향 정보는 남기지 않는다.
    assert(isJpeg(media("눕힌사진.jpg")) && pics["눕힌사진.jpg"].media.endsWith(".jpeg"));
    assert.deepEqual(jpegSize(media("눕힌사진.jpg")), [100, 300]);
    assert(!media("눕힌사진.jpg").includes(MARK_JPG) && !media("눕힌사진.jpg").includes("Exif"));
    assert.deepEqual(pics["눕힌사진.jpg"].size, [952500, 2857500]);
    // WEBP는 워드가 읽지 못하므로 바꿔 넣는다: 투명한 곳이 없으면 JPG, 있으면 PNG.
    assert(isJpeg(media("웹사진.webp")) && pics["웹사진.webp"].media.endsWith(".jpeg"));
    assert.deepEqual(jpegSize(media("웹사진.webp")), [200, 100]);
    assert(isPng(media("투명.webp")) && pics["투명.webp"].media.endsWith(".png"));
    assert.deepEqual(pngSize(media("투명.webp")), [200, 100]);
    // 작은 GIF는 원본 그대로.
    assert(media("움직임.gif").equals(GIF) && pics["움직임.gif"].media.endsWith(".gif"));
    assert.deepEqual(pics["움직임.gif"].size, [9525, 9525]);
    // 이름이 아니라 내용으로 형식을 정한다.
    assert(isPng(media("이름만.jpg")) && pics["이름만.jpg"].media.endsWith(".png"));
    // 같은 그림을 두 글에 써도 파일은 하나.
    assert.equal(doc.paras.filter((p) => p.media === pics["메모.png"].media).length, 2);
    assert.equal(doc.names.filter((n) => n.startsWith("word/media/")).length, 7);
    assert.match(await text("bookStatus"), /\(글 9편, 그림 8장\).*그림 1장은 열 수 없어 뺐습니다\(가짜\.png\)\./);
    assert.match(doc.xml("[Content_Types].xml"), /Extension="png".*Extension="jpeg".*Extension="gif"/);
    // 다시 받아도 같은 그림 파일이 나온다(다시 그린 결과를 기억한다).
    const again = (await grab("#bookDocx")).doc;
    assert(again.file(pics["눕힌사진.jpg"].media).equals(media("눕힌사진.jpg")));
    pass("pictures: redrawn so file comments and camera orientation data are not carried over, a sideways photo stands upright, long side capped at 1600px, WEBP converted, small GIF kept as is, type decided by content, unreadable file left out and named");
    await home();

    // 6) 학생별 포트폴리오: 학생마다 새 쪽, 인쇄용 포트폴리오와 같은 내용.
    const FOLIO_FILES = [
      { name: "그림일기.png", mimeType: "image/png", buffer: png(600, 360, [120, 180, 110]) },
      { name: "지도.png", mimeType: "image/png", buffer: png(400, 400, [110, 150, 200]) },
      { name: "설명.hwp", mimeType: "application/octet-stream", buffer: Buffer.from("fictional hwp bytes") },
      { name: "관찰.jpg", mimeType: "image/jpeg", buffer: Buffer.from("fictional bytes, not a picture") },
      { name: "위험.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="window.bad=3"><rect width="9" height="9"/></svg>') },
    ];
    await page.setInputFiles("#attachments", FOLIO_FILES);
    await page.setInputFiles("#dataFile", fixture("가상포트폴리오.csv"));
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "9");
    await page.fill("#exportName", "가상 2학기");
    await page.locator("#folioDrawer > summary").click();
    await page.locator("#folioList li").first().waitFor();
    await page.fill("#folioTitle", "묶음제목전용문장");
    await openSaveOptions(page);
    await page.locator("#showComments").check();
    // 그림을 여는 횟수와 상태 줄에 적힌 글을 센다.
    await page.evaluate(() => {
      window.__opened = 0;
      const open = window.createImageBitmap;
      window.createImageBitmap = function (...args) {
        window.__opened++;
        return open.apply(this, args);
      };
      window.__said = [];
      const status = document.getElementById("folioStatus");
      new MutationObserver(() => window.__said.push(status.textContent)).observe(status, { childList: true, characterData: true, subtree: true });
    });
    got = await grab("#folioDocx");
    doc = got.doc;
    assert.equal(got.name, "가상 2학기_학생별포트폴리오.docx");
    // 이름이 그림인 파일 3개(그림 2장과 열 수 없는 파일 1개)를 한 번씩만 연다. 그림인지 확인하느라 한 번, 넣느라 또 한 번 열지 않는다.
    assert.equal(await page.evaluate(() => window.__opened), 3, "each linked picture is opened once");
    // 그림을 여는 동안 기다리는 까닭을 처음부터 보여 준다.
    const folioSaid = await page.evaluate(() => window.__said.splice(0));
    assert.deepEqual(folioSaid.slice(0, 2), ["워드 문서를 만드는 중입니다…", "워드 문서를 만드는 중입니다… (그림 0/3)"], folioSaid.join(" | "));
    assert.equal(folioSaid.filter((t) => t.startsWith("✅")).length, 1);
    assertInert(doc, "folio");
    await wellFormed(doc, "folio");
    await print("#folioPrint");
    printed = await printedFlat(true);
    await afterPrint();
    assert.equal(await page.evaluate(() => window.__opened), 3, "the print document reuses the pictures prepared for Word");
    // 워드 문서의 댓글에는 ‘댓글’ 머리말을 붙인다(인쇄에서는 점선으로 구분한다).
    same(doc, printed.map(([s, t]) => (s === "Comment" ? [s, "댓글\n" + t] : [s, t])), "folio");
    const students = doc.paras.filter((p) => p.style === "Heading1").map((p) => p.text);
    assert(students.length >= 6 && students.includes("김하늘") && students.includes("..\\..\\evil/../x:con"));
    // 학생마다 묶음 제목 줄에서 새 쪽을 시작한다(첫 학생 제외). 쪽 번호는 넣지 않는다.
    assert.deepEqual(doc.paras.filter((p) => p.brk).map((p) => [p.style, p.text]), students.slice(1).map(() => ["Kicker", "묶음제목전용문장"]));
    assert(!doc.names.includes("word/footer1.xml") && !doc.sect.includes("footerReference"));
    // 그림 두 장은 문서 안에, 그림이 아닌 파일과 올린 적 없는 파일은 이름만.
    assert.deepEqual(doc.paras.filter((p) => p.media).map((p) => p.text), ["그림일기.png", "지도.png"]);
    assert(doc.flat.some(([s, t]) => s === "Meta" && t === "첨부 파일: 설명.hwp") && doc.flat.some(([s, t]) => s === "Meta" && t === "첨부 파일: 관찰.jpg"));
    assert(doc.flat.some(([s, t]) => s === "Meta" && t === "첨부 파일: 없는파일.pdf (올린 파일 없음)"));
    status = got.status;
    assert.match(status, new RegExp(`^✅ '가상 2학기_학생별포트폴리오\\.docx' 다운로드가 시작되었습니다\\. \\(학생 묶음 ${students.length}개, 글 9편, 그림 2장\\)`));
    assert.match(status, /학생마다 새 쪽에서 시작합니다\. 학생 이름과 글이 들어 있는 파일입니다\./);
    // 묶음 제목을 비우면 저장 이름을 쓰고, 그것도 없으면 학생 이름 줄에서 새 쪽을 시작한다. 이름 가리기를 켜면 이름이 나오지 않는다.
    await page.fill("#folioTitle", "");
    ({ doc } = await grab("#folioDocx"));
    assert(doc.paras.filter((p) => p.brk).every((p) => p.style === "Kicker" && p.text === "가상 2학기"));
    await page.fill("#exportName", "");
    await page.locator("#anonymizeAuthors").check();
    await page.locator("#showComments").uncheck();
    got = await grab("#folioDocx");
    doc = got.doc;
    assert.equal(got.name, "패들렛_학생별포트폴리오.docx");
    const pageStarts = doc.paras.filter((p) => p.brk);
    assert(pageStarts.every((p) => p.style === "Heading1") && pageStarts.length === doc.paras.filter((p) => p.style === "Heading1").length - 1 && pageStarts.length >= 5);
    assert(!doc.paras.some((p) => p.style === "Kicker"));
    // (‘박산의 실험’은 글 제목이라 그대로 남는다.)
    assert(!/김하늘|김 하늘|이바다|evil/.test(doc.main), "masked portfolio");
    assert(doc.paras.filter((p) => p.style === "Heading1").every((p) => !/박산|하늘|바다/.test(p.text)), "masked student headings");
    assert(!doc.main.includes("묶음제목전용문장"));
    assert.equal(await page.evaluate(() => window.__opened), 3, "later files reuse the pictures prepared before");
    await page.locator("#anonymizeAuthors").uncheck();
    pass(`학생별 포트폴리오: ${students.length} students each start a new page, same paragraphs as the print portfolio, pictures inside and other files by name only, masking followed, no page numbers`);

    // 7) 누르는 동안 잠기고, 끝나면 풀린다. 다른 저장 방법과 섞이지 않는다.
    const lockedDownload = page.waitForEvent("download");
    const locked = await page.evaluate(async () => {
      const ids = ["saveDocx", "bookDocx", "folioDocx", "saveZip", "printDocBtn"];
      document.getElementById("saveDocx").click();
      const during = ids.map((id) => document.getElementById(id).disabled);
      const busy = document.body.classList.contains("is-busy");
      const note = document.getElementById("saveResult").textContent;
      // 잠긴 동안 다시 눌러도 두 번 만들지 않는다.
      document.getElementById("bookDocx").click();
      document.getElementById("folioDocx").click();
      return { during, busy, note };
    });
    assert.deepEqual(locked.during, [true, true, true, true, true]);
    assert.equal(locked.busy, true);
    assert.equal(locked.note, "워드 문서를 만드는 중입니다…");
    await lockedDownload;
    await page.waitForFunction(() => !document.body.classList.contains("is-busy") && !document.getElementById("saveDocx").disabled);
    const zip = await (async () => {
      const [download] = await Promise.all([page.waitForEvent("download"), page.click("#saveZip")]);
      return fflate.unzipSync(new Uint8Array(fs.readFileSync(await download.path())));
    })();
    assert(Object.keys(zip).length > 5 && !Object.keys(zip).some((n) => /\.docx$/.test(n)), "the ordinary ZIP holds no Word file");
    pass("while a Word file is being made every save button is locked and a second press does nothing; the ordinary ZIP is unchanged");

    // 8) 브라우저에 남기지 않고 어디로도 보내지 않는다.
    const stored = await page.evaluate(async () => ({
      local: localStorage.length,
      session: sessionStorage.length,
      dbs: indexedDB.databases ? (await indexedDB.databases()).length : 0,
      caches: await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url))),
    }));
    assert.deepEqual([stored.local, stored.session, stored.dbs], [0, 0, 0]);
    assert(!JSON.stringify(stored.caches).includes(".docx"));
    const wire = sent.join("\n");
    for (const secret of ["묶음제목전용문장", "가상의 숲에서", "김하늘", MARK_JPG]) assert(!wire.includes(secret) && !wire.includes(encodeURIComponent(secret)), "sent: " + secret);
    assert.deepEqual(external, []);
    await home();
    assert.equal(await text("folioStatus"), "");
    pass("nothing is left in browser storage and no request carries the document; returning to the start clears the messages");

    // 9) 100편 보드도 한 문서로 나온다. 100MB를 넘는 문서는 만들지 않고 방법을 알린다.
    await page.setInputFiles("#dataFile", fixture("가상100.csv"));
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "100");
    ({ doc } = await grab("#saveDocx"));
    assert.equal(doc.paras.filter((p) => p.style === "Heading1").length, 100);
    await wellFormed(doc, "hundred");
    assert(doc.bytes.length < doc.main.length, "the text parts are compressed");
    await home();
    // 그대로 넣는 GIF 세 개(가상 40MB씩, 그림 뒤에 빈 바이트를 붙인 것)가 들어가면 문서가 100MB를 넘는다.
    // (큰 파일은 시험 도구가 메모리로 넘기지 못해 임시 폴더에 적어 두고 올린다.)
    const bigPaths = [1, 2, 3].map((n) => {
      const file = path.join(tmp, `big${n}.gif`);
      fs.writeFileSync(file, Buffer.concat([GIF, Buffer.alloc(40 * 1024 * 1024, n)]));
      return file;
    });
    await page.setInputFiles("#attachments", bigPaths);
    await page.setInputFiles("#dataFile", {
      name: "big.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("\uFEFF" + ["제목,본문,작성자,첨부", ...[1, 2, 3].map((n) => `글${n},가상 본문,가온,big${n}.gif`)].join("\n")),
    });
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "3");
    await page.locator("#bookDrawer > summary").click();
    await page.locator("#bookOutline li").first().waitFor();
    await page.click("#bookDocx");
    await page.waitForFunction(() => /넘어 만들 수 없습니다|다운로드가 시작/.test(document.getElementById("bookStatus").textContent));
    assert.match(await text("bookStatus"), /^워드 문서가 100\s?MB를 넘어 만들 수 없습니다\(어림 120\s?MB\)\. 그림 넣기를 끄거나 글의 체크를 줄여 나눠 만들어 주세요\.$/);
    assert.equal(await page.locator("#bookDocx").isDisabled(), false, "the buttons are released after a refusal");
    await page.locator("#bookImages").uncheck();
    ({ doc } = await grab("#bookDocx"));
    assert.equal(doc.paras.filter((p) => p.media).length, 0);
    await home();
    pass("a 100-post board becomes one compressed document; a document over 100MB is refused with the way out and works once pictures are left out");

    // 가상의 공격 글(<img onerror>, <script>, SVG onload)이 들어 있었지만 실행되지 않았다.
    assert.equal(await page.evaluate(() => window.bad), undefined);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(external, []);
    await context.close();

    // 10) 휴대폰(390px, 터치 흉내): 가로 넘침 없음, 누를 곳 44px 이상, 워드 저장이 된다.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true });
    const mp = await phone.newPage();
    mp.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    mp.on("pageerror", (e) => pageErrors.push(String(e)));
    await mp.addInitScript(fakePrint);
    await mp.goto(site + "index.html");
    await mp.waitForFunction(() => document.documentElement.dataset.appReady === "1");
    await mp.setInputFiles("#attachments", ATTACHMENTS);
    await mp.setInputFiles("#dataFile", fixture("가상문집.csv"));
    await mp.waitForFunction(() => document.getElementById("metricTotal").textContent === "8");
    await mp.locator("#bookDrawer > summary").tap();
    await mp.locator("#bookOutline li").first().waitFor();
    await mp.locator("#folioDrawer > summary").tap();
    await mp.locator("#folioList li").first().waitFor();
    const layout = await mp.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const main = [...document.querySelectorAll(".result-main-buttons button")].filter((el) => el.offsetParent);
      const word = ["saveDocx", "bookDocx", "folioDocx"].map((id) => document.getElementById(id));
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        small: [...main, ...word].filter((el) => box(el).height < 44).map((el) => el.id),
        outside: [...main, ...word].filter((el) => box(el).right > innerWidth || box(el).left < 0).map((el) => el.id),
        // ZIP 한 줄, 그 아래 복사·인쇄 / 워드·이어하기가 두 칸씩(리셋은 휴대폰에서 상단바에 있다).
        rows: [...new Set(main.map((el) => Math.round(box(el).top)))].map((top) => main.filter((el) => Math.round(box(el).top) === top).map((el) => el.id)),
        clipped: word.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.id),
      };
    });
    assert(layout.overflow <= 0, "horizontal overflow " + layout.overflow);
    assert.deepEqual(layout.small, []);
    assert.deepEqual(layout.outside, []);
    assert.deepEqual(layout.clipped, []);
    assert.deepEqual(layout.rows, [["saveZip"], ["quickCopyAll", "printDocBtn"], ["saveDocx", "saveWork"]]);
    for (const [selector, pattern] of [
      ["#saveDocx", /_패들렛정리\.docx$/],
      ["#bookDocx", /_문집\.docx$/],
      ["#folioDocx", /_학생별포트폴리오\.docx$/],
    ]) {
      const [download] = await Promise.all([mp.waitForEvent("download"), mp.locator(selector).tap()]);
      const bytes = fs.readFileSync(await download.path());
      const shown = ((await mp.locator("#" + STATUS[selector]).textContent()).match(/^✅ '([^']+)' 다운로드가 시작되었습니다/) || [])[1] || "";
      assert.match(shown, pattern);
      const made = openDocx(bytes, "phone-" + shown);
      assertInert(made, "phone " + selector);
      assert.equal(made.paras.filter((p) => /^Heading/.test(p.style) && !["머리말", "차례"].includes(p.text)).length >= 8, true);
    }
    assert.deepEqual(pageErrors, []);
    await phone.close();
    pass("phone width 390px: no sideways scrolling, the save buttons sit two to a row at 44px or taller, and all three Word files download");

    console.log(`\n${checks.length} checks passed (fictional names and posts, local origin, emulated touch; the files were not opened in Microsoft Word)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
