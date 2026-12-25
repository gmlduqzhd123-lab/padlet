// Developer-only regression checks (2026-12-18): 문집 만들기.
// What is checked: the book skeleton (cover, preface, contents, chapters), grouping and page-break options,
// that the display options (author, date, comments, name masking) and list order are followed,
// linked pictures (PNG kept, unreadable file dropped and reported, SVG never drawn), real PDF page counts
// made by headless Chromium, the work file round trip, and that nothing is stored or sent.
// Added 2026-12-24: a phone-sized photo goes into the print document re-drawn (long side 1600px, no camera
// data, shared with the Word file), with a progress line, under the uploaded file's name.
// Fictional names and posts only. Local temporary HTTP origin and headless Chromium; touch is emulated.
// window.print is replaced by a counter: the real print dialog and a real printer are not exercised.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  zlib = require("zlib"),
  assert = require("assert");
const { chromium, launchOptions, asciiCopy, openSaveOptions } = require("./helpers.cjs");
const fflate = require("../assets/vendor/fflate-0.8.2.js");
const versionTool = require("../tools/set-version.cjs");
const root = path.resolve(__dirname, "..");
const fixture = (name) => asciiCopy(path.join(__dirname, "fixtures", name));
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
// 한 가지 색으로 채운 작은 PNG(가상 그림).
function png(w, h, rgb) {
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
    chunk("IDAT", zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const ATTACHMENTS = [
  { name: "소풍.png", mimeType: "image/png", buffer: png(600, 360, [120, 180, 110]) },
  // 이름은 그림이지만 열 수 없는 파일.
  { name: "실험.jpg", mimeType: "image/jpeg", buffer: Buffer.from("fictional bytes, not a picture") },
  { name: "위험.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="window.bad=3"><rect width="9" height="9"/></svg>') },
];
// 가상의 촬영 정보(EXIF의 기기 이름 한 칸)를 JPEG 맨 앞에 끼운다. 표식 글자가 결과물에 남는지로 따라갔는지를 가린다.
const CAMERA = "FICTIONAL-CAMERA-4402";
function withCameraData(jpeg) {
  const model = Buffer.from(CAMERA + "\0");
  const t = Buffer.alloc(26 + model.length);
  t.write("II", 0);
  t.writeUInt16LE(42, 2);
  t.writeUInt32LE(8, 4);
  t.writeUInt16LE(1, 8);
  t.writeUInt16LE(0x0110, 10);
  t.writeUInt16LE(2, 12);
  t.writeUInt32LE(model.length, 14);
  t.writeUInt32LE(26, 18);
  model.copy(t, 26);
  const body = Buffer.concat([Buffer.from("Exif\0\0"), t]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)]);
}
const PREFACE = "한 해 동안 쓴 글을 모았습니다.\n\n머리말전용문장 을 여기에 적습니다.";
const SECRET = "머리말전용문장";
const pdfPages = (bytes) => (bytes.toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;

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
    await page.addInitScript(() => {
      window.__printCalls = 0;
      window.print = () => {
        window.__printCalls++;
      };
    });
    await page.goto(site + "index.html");
    await page.waitForFunction(() => document.documentElement.dataset.appReady === "1");
    const text = (id) => page.locator("#" + id).textContent();
    const grab = async (selector) => {
      const [download] = await Promise.all([page.waitForEvent("download"), page.locator(selector).click()]);
      return fs.readFileSync(await download.path());
    };
    const outline = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("#bookOutline li")].map((li) => [...li.children].map((c) => c.textContent).join("|")),
      );
    // 접이식 메뉴를 펼치고 차례 미리 보기가 그려질 때까지 기다린다(펼침 이벤트는 누른 뒤에 온다).
    const openBook = async () => {
      await page.locator("#bookDrawer > summary").click();
      await page.locator("#bookOutline li").first().waitFor();
    };
    // ‘문집 인쇄’를 누르고 인쇄 전용 문서가 만들어질 때까지 기다린다.
    const printBook = async () => {
      const before = await page.evaluate(() => window.__printCalls);
      await page.click("#bookPrint");
      await page.waitForFunction((n) => window.__printCalls > n, before);
    };
    const printed = () =>
      page.evaluate(() => {
        const doc = document.getElementById("printDoc");
        const all = (sel) => [...doc.querySelectorAll(sel)].map((el) => el.textContent);
        return {
          cls: doc.className,
          order: [...doc.children].map((el) => el.className),
          cover: all(".book-cover > *, .book-cover-foot > p"),
          preface: all(".book-preface .book-text"),
          toc: all(".book-toc li"),
          chapters: all(".book-chapter-title"),
          titles: all(".book-piece h3"),
          bylines: all(".book-byline"),
          bodies: all(".book-piece > .book-text:not(.book-comments)"),
          comments: all(".book-comments"),
          images: [...doc.querySelectorAll("img")].map((img) => [img.alt, img.src.slice(0, 5), img.naturalWidth]),
          tags: [...new Set([...doc.querySelectorAll("*")].map((el) => el.tagName))].sort(),
        };
      });
    const afterPrint = () => page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    // 그림의 임시 주소가 아직 살아 있는지. 앱의 보안 정책(connect-src 'self')이 fetch(blob:)을 막으므로 그림으로 열어 본다.
    const blobState = (url) =>
      page.evaluate((u) => {
        const img = new Image();
        img.src = u;
        return img.decode().then(() => "alive", () => "revoked");
      }, url);

    // 1) 뼈대 계산(화면 없이): 설정 다듬기, 섹션별·글쓴이별·묶지 않기, 번호, 없는 정보는 지어내지 않음.
    const unit = await page.evaluate(async (v) => {
      const m = await import(`./assets/js/book.js?v=${v}`);
      const project = {
        sections: [
          { id: "S-001", name: "1모둠" },
          { id: "S-002", name: "" },
          { id: "S-003", name: "2모둠" },
        ],
      };
      const post = (id, sectionId, author, title, extra = {}) => ({
        id,
        sectionId,
        authorOriginal: author,
        titleOriginal: title,
        bodyOrganized: "본문 " + id,
        createdAtOriginal: null,
        commentsPlain: "댓글 " + id,
        ...extra,
      });
      const posts = [
        post("P-0001", "S-003", "다람", "가"),
        post("P-0002", "S-002", "가온", "나"),
        post("P-0003", "S-001", null, null),
        post("P-0004", "S-001", "가온", "라", { createdAtOriginal: "2026-04-01" }),
      ];
      const frozen = JSON.stringify(posts);
      const shape = (model) => model.chapters.map((c) => c.title + ":" + c.pieces.map((p) => `${p.no}.${p.title}/${p.byline}/${p.date}`).join(","));
      const base = m.cleanBook({});
      const pics = new Map([["P-0001", [{ assetId: "F-1", name: "a.png" }]]]);
      const bySection = m.bookModel(project, posts, base, {}, pics);
      const byAuthor = m.bookModel(project, posts, { ...base, group: "author" });
      const flat = m.bookModel(project, posts, { ...base, group: "none", images: false }, { author: false, date: false, comments: true }, pics);
      const masked = m.bookModel(project, posts, { ...base, group: "author" }, { authorOf: (p) => (p.authorOriginal ? "작성자" + (p.authorOriginal === "다람" ? 10 : 2) : null) });
      const noSections = m.bookModel({ sections: [{ id: "S-001", name: "" }] }, [post("P-0001", "S-001", "가온", "가")], base);
      return {
        defaults: base,
        cleaned: m.cleanBook({ title: "  문집\n제목  ", subtitle: "가".repeat(80), preface: "나".repeat(2500), group: "x", breaks: "post", toc: false, images: 0, large: true }),
        bySection: [shape(bySection), bySection.grouped, bySection.pieces, bySection.images, bySection.bylines],
        byAuthor: [shape(byAuthor), byAuthor.bylines],
        flat: [shape(flat), flat.grouped, flat.images, flat.chapters[0].pieces[0].comments],
        noComments: bySection.chapters[0].pieces[0].comments,
        masked: masked.chapters.map((c) => c.title),
        noSections: [shape(noSections), noSections.grouped],
        outline: m.bookOutline(bySection).map((l) => (l.kind === "chapter" ? `[${l.text} ${l.count}]` : `${l.no} ${l.text} ${l.byline}`)),
        untouched: JSON.stringify(posts) === frozen,
      };
    }, version);
    assert.deepEqual(unit.defaults, { title: "", subtitle: "", editor: "", date: "", preface: "", group: "section", breaks: "chapter", toc: true, images: true, large: false });
    assert.equal(unit.cleaned.title, "문집 제목");
    assert.equal([...unit.cleaned.subtitle].length, 60);
    assert.equal([...unit.cleaned.preface].length, 2000);
    assert.deepEqual([unit.cleaned.group, unit.cleaned.breaks, unit.cleaned.toc, unit.cleaned.images, unit.cleaned.large], ["section", "post", false, true, true]);
    // 섹션 순서대로, 이름 없는 섹션은 ‘그 밖의 글’로 맨 뒤. 번호는 책 전체에서 이어진다. 없는 작성자·날짜는 빈칸.
    assert.deepEqual(unit.bySection, [["1모둠:1.(제목 없음)//,2.라/가온/2026-04-01", "2모둠:3.가/다람/", "그 밖의 글:4.나/가온/"], true, 4, 1, 3]);
    // 글쓴이별: 가나다순, 작성자 없는 글은 맨 뒤, 묶음 제목이 글쓴이이므로 글마다 되풀이하지 않는다.
    assert.deepEqual(unit.byAuthor, [["가온:1.나//,2.라//2026-04-01", "다람:3.가//", "작성자를 알 수 없는 글:4.(제목 없음)//"], 0]);
    assert.deepEqual(unit.flat, [[":1.가//,2.나//,3.(제목 없음)//,4.라//"], false, 0, "댓글 P-0001"]);
    assert.equal(unit.noComments, "");
    assert.deepEqual(unit.masked, ["작성자2", "작성자10", "작성자를 알 수 없는 글"]);
    assert.deepEqual(unit.noSections, [[":1.가/가온/"], false]);
    assert.deepEqual(unit.outline, ["[1모둠 2]", "1 (제목 없음) ", "2 라 가온", "[2모둠 1]", "3 가 다람", "[그 밖의 글 1]", "4 나 가온"]);
    assert.equal(unit.untouched, true);
    pass("skeleton: settings are trimmed to limits, grouping by section / author / none, running numbers, missing author or date left blank, posts not modified");

    // 2) 화면: 요약과 차례 미리 보기. 체크한 글만, 목록의 정렬 순서대로.
    await page.setInputFiles("#attachments", ATTACHMENTS);
    await page.setInputFiles("#dataFile", fixture("가상문집.csv"));
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "8");
    assert.equal((await text("bookBrief")).trim(), "· 글 8편");
    assert.equal(await page.locator("#bookOutline li").count(), 0, "outline is built only while the drawer is open");
    await openBook();
    // 제목을 비워 두면 저장 이름(올린 파일 이름)을, 그것도 없으면 ‘글 모음’을 쓴다.
    assert.match(await text("bookSummary"), /^표지 ‘[^’]+’ · 차례 · 묶음 4개 · 글 8편 · 그림 2장$/);
    await page.fill("#exportName", "");
    assert.equal(await text("bookSummary"), "표지 ‘글 모음’ · 차례 · 묶음 4개 · 글 8편 · 그림 2장");
    assert.deepEqual(await outline(), [
      "1모둠|3편",
      "1.|봄 소풍|김하늘",
      "2.|우리 집 강아지|이바다",
      "3.|이름을 적지 않은 글",
      "2모둠|2편",
      "4.|과학 실험 일지|박산",
      "5.|(제목 없음)|최강",
      "3모둠|2편",
      '6.|<img src=x onerror="window.bad=1">|정들',
      "7.|긴 글: 일 년을 돌아보며|김하늘",
      "그 밖의 글|1편",
      "8.|섹션 없는 글|한별",
    ]);
    await page.fill("#exportName", "가상 문집");
    assert.match(await text("bookSummary"), /^표지 ‘가상 문집’/);
    await page.fill("#bookTitle", "가상의 숲에서");
    await page.fill("#bookPreface", PREFACE);
    assert.match(await text("bookSummary"), /^표지 ‘가상의 숲에서’ · 머리말 · 차례 · 묶음 4개/);
    // 글 하나의 체크를 풀면 빠지고 번호가 당겨진다.
    await page.locator("#posts .post", { hasText: "우리 집 강아지" }).locator("input[type=checkbox]").uncheck();
    assert.match(await text("bookSummary"), /글 7편/);
    assert.deepEqual((await outline()).slice(0, 3), ["1모둠|2편", "1.|봄 소풍|김하늘", "2.|이름을 적지 않은 글"]);
    await page.locator("#posts .post", { hasText: "우리 집 강아지" }).locator("input[type=checkbox]").check();
    // 목록을 제목순으로 바꾸면 묶음 안의 순서가 따라 바뀐다.
    await page.selectOption("#sortOrder", "title");
    assert.deepEqual((await outline()).slice(0, 4), ["1모둠|3편", "1.|봄 소풍|김하늘", "2.|우리 집 강아지|이바다", "3.|이름을 적지 않은 글"]);
    assert.deepEqual((await outline()).slice(7, 10), ["3모둠|2편", '6.|<img src=x onerror="window.bad=1">|정들', "7.|긴 글: 일 년을 돌아보며|김하늘"]);
    await page.selectOption("#bookGroup", "none");
    assert.deepEqual((await outline()).map((l) => l.split("|")[1]).slice(0, 3), ['<img src=x onerror="window.bad=1">', "과학 실험 일지", "긴 글: 일 년을 돌아보며"]);
    assert.match(await text("bookSummary"), /묶음 없이 이어서/);
    await page.selectOption("#sortOrder", "");
    await page.selectOption("#bookGroup", "section");
    pass("on screen: summary and contents preview follow the checked posts, the list order and the grouping choice");

    // 3) 인쇄 전용 문서: 표지 → 머리말 → 차례 → 묶음. 글자는 글자로만 들어가고 그림은 안전한 형식만.
    await page.fill("#bookSubtitle", "5학년 2반 글모음");
    await page.fill("#bookEditor", "5학년 2반 모두");
    await page.fill("#bookDate", "2026년 겨울");
    await printBook();
    let doc = await printed();
    assert.equal(doc.cls, "print-doc book-doc book-break-chapter");
    assert.deepEqual(doc.order, ["book-cover", "book-preface", "book-toc", "book-chapter", "book-chapter", "book-chapter", "book-chapter"]);
    assert.deepEqual(doc.cover, ["5학년 2반 글모음", "가상의 숲에서", "5학년 2반 모두2026년 겨울", "5학년 2반 모두", "2026년 겨울"]);
    assert.deepEqual(doc.preface, [PREFACE]);
    assert.equal(doc.toc.length, 12);
    assert.deepEqual(doc.chapters, ["1모둠", "2모둠", "3모둠", "그 밖의 글"]);
    assert.deepEqual(doc.titles.slice(0, 6), ["1. 봄 소풍", "2. 우리 집 강아지", "3. 이름을 적지 않은 글", "4. 과학 실험 일지", "5. (제목 없음)", '6. <img src=x onerror="window.bad=1">']);
    // 작성자·작성일이 없는 글에는 그 줄을 만들지 않는다.
    assert.deepEqual(doc.bylines, ["김하늘 · 2026-04-02", "이바다 · 2026-04-03", "박산 · 2026-04-05", "최강 · 2026-04-06", "정들 · 2026-04-07", "김하늘 · 2026-04-09", "한별 · 2026-04-08"]);
    assert.match(doc.bodies[0], /^4월의 첫 금요일/);
    assert(doc.bodies.some((b) => b.includes('=HYPERLINK("http://example.com")')));
    assert.deepEqual(doc.comments, [], "comments stay out unless the display option is on");
    // 그림: PNG는 실리고, 열 수 없는 JPG는 빠지고 알리며, SVG는 그리지 않는다.
    assert.deepEqual(doc.images, [["소풍.png", "blob:", 600]]);
    assert(!doc.tags.some((t) => ["SCRIPT", "SVG", "IFRAME", "OBJECT", "A"].includes(t)), doc.tags.join(","));
    assert.match(await text("bookStatus"), /글 8편으로 엮은 문집의 인쇄 창을 열었습니다.*실제 인쇄·저장 여부는 앱이 확인하지 못합니다.*그림 1장은 열 수 없어 뺐습니다/);
    assert.doesNotMatch(await text("bookStatus"), /저장했습니다|저장 완료|인쇄했습니다/);
    assert.equal(await page.evaluate(() => window.__printCalls), 1);
    // 화면에서는 보이지 않고 인쇄에서만 보인다.
    assert(await page.locator("#printDoc").isHidden());
    await page.emulateMedia({ media: "print" });
    assert(await page.locator("#printDoc").isVisible());
    assert.equal(await page.locator("body > :not(.print-doc)").evaluateAll((els) => els.filter((el) => el.offsetParent || el.getClientRects().length).length), 0);
    await page.emulateMedia({ media: null });
    const blob = await page.evaluate(() => document.querySelector("#printDoc img").src);
    assert.equal(await blobState(blob), "alive");
    await afterPrint();
    assert.equal(await page.locator("#printDoc *").count(), 0);
    assert.equal(await page.evaluate(() => document.getElementById("printDoc").className), "print-doc");
    assert.equal(await blobState(blob), "revoked");
    pass("print document: cover, preface, contents and chapters in order; hostile text stays text, PNG kept, unreadable picture dropped and reported, SVG not drawn; cleared after printing");

    // 4) ‘표시·저장 옵션’을 따른다: 댓글, 작성일, 작성자, 이름 가리기. 글쓴이별 묶음.
    await openSaveOptions(page);
    await page.locator("#showComments").check();
    await page.locator("#showDate").uncheck();
    await printBook();
    doc = await printed();
    assert.equal(doc.comments.length, 1);
    assert.match(doc.comments[0], /^댓글\n이바다: 나도 보물 쪽지 찾았어!/);
    assert.deepEqual(doc.bylines.slice(0, 2), ["김하늘", "이바다"]);
    await afterPrint();
    await page.locator("#anonymizeAuthors").check();
    await page.selectOption("#bookGroup", "author");
    await printBook();
    doc = await printed();
    assert.deepEqual(doc.chapters, ["작성자1", "작성자2", "작성자3", "작성자4", "작성자5", "작성자6", "작성자를 알 수 없는 글"]);
    assert.deepEqual(doc.bylines, []);
    const whole = await page.locator("#printDoc").textContent();
    for (const name of ["김하늘", "박산", "최강", "정들", "한별"]) assert(!whole.replace(/이바다: 나도[^\n]*\n박산: [^\n]*/, "").includes(name), name + " must be masked outside the comment text");
    await afterPrint();
    await page.locator("#showAuthor").uncheck();
    await page.locator("#anonymizeAuthors").uncheck();
    await page.selectOption("#bookGroup", "section");
    await printBook();
    doc = await printed();
    assert.deepEqual(doc.bylines, []);
    assert(doc.toc.every((line) => !/김하늘$|이바다$/.test(line)));
    await afterPrint();
    await page.locator("#showAuthor").check();
    await page.locator("#showDate").check();
    await page.locator("#showComments").uncheck();
    pass("display options are followed: comments only when chosen, date and author lines can be left out, masked names replace real ones, grouping by writer");

    // 5) 실제 PDF(헤드리스 Chromium)의 쪽 수로 쪽 나눔을 확인한다. 긴 글은 빼고 그림 없이 센다.
    await page.locator("#posts .post", { hasText: "긴 글: 일 년을 돌아보며" }).locator("input[type=checkbox]").uncheck();
    await page.locator("#bookImages").uncheck();
    const pagesFor = async (set) => {
      for (const [id, value] of Object.entries(set)) {
        if (typeof value === "boolean") await page.locator("#" + id).setChecked(value);
        else if (id === "bookPreface") await page.fill("#" + id, value);
        else await page.selectOption("#" + id, value);
      }
      await printBook();
      // PDF를 만들 때 브라우저가 beforeprint·afterprint를 스스로 낸다. 문집 문서가 그대로 쓰여야 한다.
      const pdf = await page.pdf({ format: "A4" });
      assert.equal(pdf.subarray(0, 5).toString("latin1"), "%PDF-");
      await afterPrint();
      return pdfPages(pdf);
    };
    // 표지 1 + 머리말 1 + 차례 1 + 묶음 4개(1모둠·2모둠·3모둠·그 밖의 글)
    assert.equal(await pagesFor({ bookGroup: "section", bookBreak: "chapter" }), 7);
    // 글마다 새 쪽: 표지·머리말·차례 3 + 글 7편
    assert.equal(await pagesFor({ bookBreak: "post" }), 10);
    // 이어서: 쪽을 억지로 나누지 않으므로 묶음마다 나눌 때보다 적다(표지·머리말·차례 3 + 본문).
    const flowing = await pagesFor({ bookBreak: "none" });
    assert(flowing >= 4 && flowing < 7, "continuous pages " + flowing);
    // 차례와 머리말은 각각 한 쪽이다.
    assert.equal(await pagesFor({ bookToc: false }), flowing - 1);
    assert.equal(await pagesFor({ bookPreface: "" }), flowing - 2);
    // 묶지 않으면 묶음이 하나뿐이라 ‘묶음마다 새 쪽’을 골라도 나뉘지 않는다.
    const single = await pagesFor({ bookGroup: "none", bookBreak: "none" });
    assert.equal(await pagesFor({ bookGroup: "none", bookBreak: "chapter" }), single);
    // 큰 글씨는 쪽 수를 줄이지 않는다.
    assert((await pagesFor({ bookLarge: true })) >= single);
    // 글쓴이별: 표지·머리말·차례 3 + 글쓴이 6명과 ‘작성자를 알 수 없는 글’ 7묶음
    assert.equal(await pagesFor({ bookGroup: "author", bookBreak: "chapter", bookLarge: false, bookToc: true, bookPreface: PREFACE }), 3 + 7);
    await page.locator("#posts .post", { hasText: "긴 글: 일 년을 돌아보며" }).locator("input[type=checkbox]").check();
    await page.locator("#bookImages").check();
    await page.selectOption("#bookGroup", "section");
    pass(`real PDF page counts match the page-break choice (per chapter 7, per post 10, continuous ${flowing}); contents and preface each add one page`);

    // 6) 보통 인쇄와 섞이지 않는다: 문집을 인쇄한 뒤 ‘인쇄 · PDF로 저장’과 Ctrl+P는 보통 문서를 만든다.
    await printBook();
    assert.match(await page.evaluate(() => document.getElementById("printDoc").className), /book-doc/);
    await page.click("#printDocBtn");
    doc = await printed();
    assert.equal(doc.cls, "print-doc");
    assert.equal(await page.locator("#printDoc .print-basis").count(), 1);
    assert.equal(await page.locator("#printDoc .book-cover, #printDoc .book-toc").count(), 0);
    await afterPrint();
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    assert.equal(await page.locator("#printDoc article").count(), 8);
    assert.equal(await page.locator("#printDoc .book-piece").count(), 0);
    await afterPrint();
    assert.equal(await page.locator("#printDoc *").count(), 0);
    // 체크한 글이 없으면 문집을 만들지 않고 이유를 알린다.
    await page.click("#selectNone");
    assert.match(await text("bookSummary"), /체크한 글이 없습니다/);
    const calls = await page.evaluate(() => window.__printCalls);
    await page.click("#bookPrint");
    await page.waitForFunction(() => /하나 이상 체크/.test(document.getElementById("bookStatus").textContent));
    assert.equal(await page.evaluate(() => window.__printCalls), calls);
    assert.equal(await page.locator("#printDoc *").count(), 0);
    await page.click("#selectAll");
    pass("the ordinary print document and Ctrl+P are unaffected after a book was printed; with nothing checked no book is made and the reason is shown");

    // 7) 이어하기 파일: 표지·머리말·설정이 함께 저장되고 다시 열면 되살아난다. 앞 버전 파일도 열린다.
    await page.selectOption("#bookGroup", "author");
    await page.selectOption("#bookBreak", "post");
    await page.locator("#bookToc").uncheck();
    await page.locator("#bookLarge").check();
    const work = JSON.parse((await grab("#saveWork")).toString("utf8"));
    assert.deepEqual(work.book, {
      title: "가상의 숲에서",
      subtitle: "5학년 2반 글모음",
      editor: "5학년 2반 모두",
      date: "2026년 겨울",
      preface: PREFACE,
      group: "author",
      breaks: "post",
      toc: false,
      images: true,
      large: true,
    });
    const fields = () =>
      page.evaluate(() => {
        const v = (id) => document.getElementById(id);
        return [v("bookTitle").value, v("bookSubtitle").value, v("bookEditor").value, v("bookDate").value, v("bookPreface").value, v("bookGroup").value, v("bookBreak").value, v("bookToc").checked, v("bookImages").checked, v("bookLarge").checked, v("bookDrawer").open];
      });
    const reopen = async (json, name) => {
      if (await page.locator("#resultScreen").isVisible()) {
        await page.locator(".reset-btn:visible").first().click();
        await page.locator("#startScreen").waitFor({ state: "visible" });
      }
      await page.setInputFiles("#dataFile", { name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(json)) });
    };
    await page.locator(".reset-btn:visible").first().click();
    await page.locator("#startScreen").waitFor({ state: "visible" });
    // 처음으로 돌아가면 적어 둔 표지·머리말과 설정이 지워진다.
    assert.deepEqual(await fields(), ["", "", "", "", "", "section", "chapter", true, true, false, false]);
    await reopen(work, "work.json");
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "8");
    assert.deepEqual(await fields(), ["가상의 숲에서", "5학년 2반 글모음", "5학년 2반 모두", "2026년 겨울", PREFACE, "author", "post", false, true, true, false]);
    // 문집 설정이 없는 앞 버전 파일은 기본값으로 열린다.
    const old = { ...work };
    delete old.book;
    await reopen(old, "old.json");
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "8");
    assert.deepEqual(await fields(), ["", "", "", "", "", "section", "chapter", true, true, false, false]);
    // 손댄 파일: 모르는 값은 기본값으로, 모양이 틀리면 열지 않는다.
    await reopen({ ...work, book: { title: "문집", group: "evil", breaks: 7, toc: "no", large: "yes" } }, "odd.json");
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "8");
    assert.deepEqual(await fields(), ["문집", "", "", "", "", "section", "chapter", true, true, false, false]);
    await page.locator(".reset-btn:visible").first().click();
    await page.locator("#startScreen").waitFor({ state: "visible" });
    for (const bad of [{ title: 12 }, { preface: "가".repeat(8001) }, ["문집"], "문집"]) {
      await page.setInputFiles("#dataFile", { name: "bad.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...work, book: bad })) });
      await page.waitForFunction(() => /작업 이어하기 파일을 읽을 수 없습니다/.test(document.body.textContent));
      assert(await page.locator("#startScreen").isVisible());
      await page.setInputFiles("#dataFile", []);
      await page.evaluate(() => {
        for (const el of document.querySelectorAll("[aria-live], .status-banner")) if (/읽을 수 없습니다/.test(el.textContent)) el.textContent = "";
      });
    }
    pass("work file carries the cover, preface and choices and restores them; older files open with defaults; unknown values fall back and malformed ones are refused");

    // 8) 어디에도 남지 않는다: 브라우저 저장소와 저장 묶음(ZIP), 네트워크. (이어하기 파일에만 들어간다.)
    await page.setInputFiles("#attachments", ATTACHMENTS);
    await page.setInputFiles("#dataFile", fixture("가상문집.csv"));
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "8");
    await openBook();
    await page.fill("#bookTitle", "가상의 숲에서");
    await page.fill("#bookPreface", PREFACE);
    await printBook();
    await afterPrint();
    const stored = await page.evaluate(async () => {
      const out = [JSON.stringify(Object.entries(localStorage)), JSON.stringify(Object.entries(sessionStorage)), location.href, document.cookie];
      out.push(JSON.stringify((await indexedDB.databases?.()) || []));
      for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) out.push(req.url);
      return out.join("\n");
    });
    assert(!stored.includes(SECRET) && !stored.includes("가상의 숲에서"));
    const zip = fflate.unzipSync(new Uint8Array(await grab("#saveZip")));
    for (const [name, bytes] of Object.entries(zip)) assert(!(name + fflate.strFromU8(bytes)).includes(SECRET), "preface leaked into " + name);
    assert(Object.keys(zip).length > 5);
    assert(!sent.join("\n").includes(SECRET) && !sent.join("\n").includes(encodeURIComponent(SECRET)));
    assert.deepEqual(external, []);
    pass("the book is only a print document: nothing in browser storage, the ZIP or any request");

    // 9) 글이 많은 자료(100편)와 섹션이 없는 자료.
    await page.locator(".reset-btn:visible").first().click();
    await page.locator("#startScreen").waitFor({ state: "visible" });
    await page.setInputFiles("#dataFile", fixture("가상100.csv"));
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "100");
    await openBook();
    assert.match(await text("bookSummary"), /글 100편/);
    const lines = await page.locator("#bookOutline li").count();
    assert(lines >= 100 && lines <= 201, "outline lines " + lines);
    await printBook();
    assert.equal(await page.locator("#printDoc .book-piece").count(), 100);
    assert.equal(await page.locator("#printDoc .book-toc .book-toc-piece").count(), 100);
    assert.equal((await page.locator("#printDoc .book-piece h3").last().textContent()).slice(0, 5), "100. ");
    await afterPrint();
    await page.locator(".reset-btn:visible").first().click();
    await page.locator("#startScreen").waitFor({ state: "visible" });
    await page.setInputFiles("#dataFile", {
      name: "plain.csv",
      mimeType: "text/csv",
      buffer: Buffer.from('\ufeff"제목","본문"\r\n"첫 글","가상 본문 하나"\r\n"둘째 글","가상 본문 둘"\r\n'),
    });
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "2");
    await openBook();
    assert.equal(await text("bookSummary"), "표지 ‘plain’ · 차례 · 묶음 없이 이어서 · 글 2편 · 그림 0장");
    assert.deepEqual(await outline(), ["1.|첫 글", "2.|둘째 글"]);
    await printBook();
    doc = await printed();
    assert.deepEqual([doc.chapters, doc.bylines, doc.titles], [[], [], ["1. 첫 글", "2. 둘째 글"]]);
    await afterPrint();
    pass("a 100-post board is bound whole (contents and body); a board without sections or authors is bound without chapter headings or invented names");

    // 10) 휴대폰 사진: 인쇄 문서에는 올린 원본이 아니라 다시 그린 그림(긴 변 1600px)이 들어간다. 워드와 같은 그림을 함께 쓴다.
    await page.locator(".reset-btn:visible").first().click();
    await page.locator("#startScreen").waitFor({ state: "visible" });
    // 가상 사진(3000×2000 JPEG, 점마다 조금씩 다른 색).
    const PHOTO = withCameraData(
      Buffer.from(
        await page.evaluate(async () => {
          const canvas = document.createElement("canvas");
          canvas.width = 3000;
          canvas.height = 2000;
          const ctx = canvas.getContext("2d");
          const dots = ctx.createImageData(3000, 2000);
          let s = 5,
            i = 0;
          for (let y = 0; y < 2000; y++)
            for (let x = 0; x < 3000; x++) {
              s = (s * 1103515245 + 12345) & 0x7fffffff;
              const n = (s >> 8) % 25;
              dots.data[i++] = (x / 15 + n) | 0;
              dots.data[i++] = (y / 10 + n) | 0;
              dots.data[i++] = 60 + n;
              dots.data[i++] = 255;
            }
          ctx.putImageData(dots, 0, 0);
          const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let out = "";
          for (let k = 0; k < bytes.length; k += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray(k, k + 0x8000));
          return btoa(out);
        }),
        "base64",
      ),
    );
    assert(PHOTO.includes(CAMERA));
    // 첨부 칸이 주소로 적힌 내보내기 파일. 올린 파일과는 이름으로 연결된다.
    await page.setInputFiles("#attachments", { name: "학급 사진.jpg", mimeType: "image/jpeg", buffer: PHOTO });
    await page.setInputFiles("#dataFile", {
      name: "photo.csv",
      mimeType: "text/csv",
      buffer: Buffer.from('\ufeff"제목","본문","첨부"\r\n"소풍 사진","가상 본문 하나","https://files.example.com/a/%ED%95%99%EA%B8%89%20%EC%82%AC%EC%A7%84.jpg?token=zz"\r\n"둘째 글","가상 본문 둘",""\r\n'),
    });
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "2");
    await openBook();
    assert.match(await text("bookSummary"), /그림 1장/);
    await page.evaluate(() => {
      window.__opened = 0;
      const open = window.createImageBitmap;
      window.createImageBitmap = function (...args) {
        window.__opened++;
        return open.apply(this, args);
      };
      // 인쇄 문서에 넣은 그림의 바이트를 읽을 수 있게 임시 주소와 그 내용을 짝지어 둔다.
      window.__blobs = new Map();
      const createObjectURL = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        const url = createObjectURL(blob);
        window.__blobs.set(url, blob);
        return url;
      };
      window.__said = [];
      const status = document.getElementById("bookStatus");
      new MutationObserver(() => window.__said.push(status.textContent)).observe(status, { childList: true, characterData: true, subtree: true });
    });
    const shotOf = () =>
      page.evaluate(async () => {
        const img = document.querySelector("#printDoc img");
        const bytes = new Uint8Array(await window.__blobs.get(img.src).arrayBuffer());
        let out = "";
        for (let k = 0; k < bytes.length; k += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray(k, k + 0x8000));
        return { src: img.src, alt: img.alt, size: [img.naturalWidth, img.naturalHeight], count: document.querySelectorAll("#printDoc img").length, bytes: btoa(out) };
      });
    await printBook();
    let shot = await shotOf();
    const drawn = Buffer.from(shot.bytes, "base64");
    assert.deepEqual([shot.count, shot.alt, shot.size], [1, "학급 사진.jpg", [1600, 1067]], "re-drawn to a long side of 1600px, named after the uploaded file");
    assert(drawn.length < PHOTO.length / 2 && !drawn.includes(CAMERA), `the print document carries the re-drawn picture (${drawn.length} bytes), not the uploaded ${PHOTO.length} bytes`);
    let heard = await page.evaluate(() => window.__said.splice(0));
    assert(heard.includes("문집 인쇄 문서를 만드는 중입니다… (그림 0/1)"), "a progress line while the picture is prepared: " + heard.join(" | "));
    assert.equal(await blobState(shot.src), "alive");
    // 실제 PDF(헤드리스 Chromium)에도 촬영 정보가 없고 원본보다 훨씬 작다. PDF를 만들고 나면 인쇄가 끝난 것으로 본다.
    const photoPdf = await page.pdf({ format: "A4" });
    assert(!photoPdf.includes(CAMERA) && photoPdf.length < PHOTO.length / 2, "PDF " + photoPdf.length + " bytes for a photo of " + PHOTO.length);
    await afterPrint();
    assert.equal(await blobState(shot.src), "revoked", "the temporary address is released after printing");
    // 다시 인쇄하거나 워드로 저장해도 그림을 다시 열지 않고, 같은 그림을 쓴다.
    await printBook();
    shot = await shotOf();
    assert(Buffer.from(shot.bytes, "base64").equals(drawn));
    heard = await page.evaluate(() => window.__said.splice(0));
    assert(!heard.some((t) => /그림 \d+\/\d+/.test(t)), "nothing to wait for the second time: " + heard.join(" | "));
    await afterPrint();
    const bookWord = fflate.unzipSync(new Uint8Array(await grab("#bookDocx")));
    assert(Buffer.from(bookWord["word/media/image1.jpeg"]).equals(drawn), "the Word file carries the same re-drawn picture");
    assert.equal(await page.evaluate(() => window.__opened), 1, "the photo is opened once for print and Word together");
    assert.match(await text("bookStatus"), /_문집\.docx' 다운로드가 시작되었습니다/);
    pass("a phone photo (3000×2000) goes into the print book re-drawn at 1600px without camera data, with a progress line, and is opened once for print and Word together; the temporary address is released after printing");

    // 가상의 공격 글(<img onerror>, <script>, SVG onload)이 들어 있었지만 실행되지 않았다.
    assert.equal(await page.evaluate(() => window.bad), undefined);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(external, []);
    await context.close();

    // 11) 휴대폰(390px, 터치 흉내): 가로 넘침 없음, 누를 곳 44px 이상, 입력 글자 16px, 입력 칸 한 줄에 하나.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const mp = await phone.newPage();
    mp.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    mp.on("pageerror", (e) => pageErrors.push(String(e)));
    await mp.addInitScript(() => {
      window.__printCalls = 0;
      window.print = () => {
        window.__printCalls++;
      };
    });
    await mp.goto(site + "index.html");
    await mp.waitForFunction(() => document.documentElement.dataset.appReady === "1");
    await mp.setInputFiles("#dataFile", fixture("가상문집.csv"));
    await mp.waitForFunction(() => document.getElementById("metricTotal").textContent === "8");
    await mp.locator("#bookDrawer > summary").tap();
    await mp.locator("#bookOutline li").first().waitFor();
    const layout = await mp.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const targets = [...document.querySelectorAll("#bookDrawer button, #bookDrawer select, #bookDrawer input[type=text], #bookDrawer .check-pill, #bookDrawer > summary")].filter((el) => el.offsetParent);
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        small: targets.filter((el) => box(el).height < 44).map((el) => el.id || el.className || el.tagName),
        count: targets.length,
        fonts: ["bookTitle", "bookPreface", "bookGroup"].map((id) => getComputedStyle(document.getElementById(id)).fontSize),
        stacked: box(document.getElementById("bookSubtitle")).top > box(document.getElementById("bookTitle")).bottom,
        outlineFits: box(document.getElementById("bookOutline")).right <= innerWidth,
      };
    });
    assert(layout.overflow <= 0, "horizontal overflow " + layout.overflow);
    assert.deepEqual(layout.small, []);
    assert(layout.count >= 10);
    assert.deepEqual(layout.fonts, ["16px", "16px", "16px"]);
    assert.equal(layout.stacked, true);
    assert.equal(layout.outlineFits, true);
    await mp.locator("#bookPrint").tap();
    await mp.waitForFunction(() => window.__printCalls === 1);
    assert.equal(await mp.locator("#printDoc .book-piece").count(), 8);
    assert.deepEqual(pageErrors, []);
    await phone.close();
    pass(`phone width 390px: no sideways scrolling, ${layout.count} touch targets all 44px or taller, 16px input text, fields stacked`);

    console.log(`\n${checks.length} checks passed (fictional names and posts, local origin, emulated touch, print dialog replaced by a counter)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
