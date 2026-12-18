// Developer-only regression checks (2026-12-18): 학생별 포트폴리오.
// What is checked: grouping posts per student (by the author column or by the checked roster), the print
// document (one student per page, real PDF page counts from headless Chromium), the per-student files and ZIP
// (paths, escaping, formula safety, pictures embedded as data only, originals copied byte for byte),
// that display options and name masking are followed, the work file round trip, the size limit,
// and that nothing is stored or sent. Fictional names and posts only.
// Local temporary HTTP origin and headless Chromium; touch is emulated.
// window.print is replaced by a counter: the real print dialog and a real printer are not exercised.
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
const PICTURE = png(600, 360, [120, 180, 110]);
const HWP = Buffer.from("fictional hwp bytes");
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="window.bad=3"><rect width="9" height="9"/></svg>');
const FAKE_JPG = Buffer.from("fictional bytes, not a picture");
const ATTACHMENTS = [
  { name: "그림일기.png", mimeType: "image/png", buffer: PICTURE },
  { name: "지도.png", mimeType: "image/png", buffer: png(400, 400, [110, 150, 200]) },
  { name: "설명.hwp", mimeType: "application/octet-stream", buffer: HWP },
  // 이름은 그림이지만 열 수 없는 파일.
  { name: "관찰.jpg", mimeType: "image/jpeg", buffer: FAKE_JPG },
  { name: "위험.svg", mimeType: "image/svg+xml", buffer: SVG },
];
const TITLE = "묶음제목전용문장";
const EVIL = "..\\..\\evil/../x:con";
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
    const grab = async (target) => {
      const locator = typeof target === "string" ? page.locator(target) : target;
      const [download] = await Promise.all([page.waitForEvent("download"), locator.click()]);
      return fs.readFileSync(await download.path());
    };
    const unzip = async () => {
      const zip = fflate.unzipSync(new Uint8Array(await grab("#folioZip")));
      return Object.fromEntries(Object.entries(zip).map(([name, bytes]) => [name, Buffer.from(bytes)]));
    };
    const rows = () =>
      page.evaluate(() => [...document.querySelectorAll("#folioList li")].map((li) => li.querySelector(".roster-review-what")?.textContent ?? li.textContent));
    const row = (label) => page.locator("#folioList li").filter({ has: page.locator("strong", { hasText: new RegExp("^" + label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$") }) });
    const load = async (count = "9") => {
      await page.setInputFiles("#attachments", ATTACHMENTS);
      await page.setInputFiles("#dataFile", fixture("가상포트폴리오.csv"));
      await page.waitForFunction((n) => document.getElementById("metricTotal").textContent === n, count);
    };
    const home = async () => {
      await page.locator(".reset-btn:visible").first().click();
      await page.locator("#startScreen").waitFor({ state: "visible" });
    };
    // 접이식 메뉴를 펼치고 학생 목록이 그려질 때까지 기다린다(펼침 이벤트는 누른 뒤에 온다).
    const openFolio = async () => {
      await page.locator("#folioDrawer > summary").click();
      await page.locator("#folioList li").first().waitFor();
    };
    // 인쇄 버튼을 누르고 인쇄 전용 문서가 만들어질 때까지 기다린다.
    const print = async (target = "#folioPrint") => {
      const before = await page.evaluate(() => window.__printCalls);
      await (typeof target === "string" ? page.locator(target) : target).click();
      await page.waitForFunction((n) => window.__printCalls > n, before);
    };
    const printed = () =>
      page.evaluate(() => {
        const doc = document.getElementById("printDoc");
        const all = (root, sel) => [...root.querySelectorAll(sel)].map((el) => el.textContent);
        return {
          cls: doc.className,
          order: [...doc.children].map((el) => el.className),
          students: [...doc.querySelectorAll(".folio-student")].map((s) => ({
            kicker: all(s, ".folio-kicker").join(""),
            name: all(s, "h1").join(""),
            count: all(s, ".folio-count").join(""),
            titles: all(s, ".folio-piece h2"),
            meta: all(s, ".folio-meta:not(.folio-files)"),
            files: all(s, ".folio-files"),
            bodies: all(s, ".folio-piece > .folio-text:not(.folio-comments)"),
            comments: all(s, ".folio-comments"),
            images: [...s.querySelectorAll("img")].map((img) => [img.alt, img.src.slice(0, 5), img.naturalWidth]),
          })),
          tags: [...new Set([...doc.querySelectorAll("*")].map((el) => el.tagName))].sort(),
        };
      });
    const rosterOff = () => page.evaluate(() => document.querySelector('#folioBasis option[value="roster"]').disabled);
    const afterPrint = () => page.evaluate(() => window.dispatchEvent(new Event("afterprint")));

    // 1) 계산(화면 없이): 학생별로 나누기, 뼈대, 파일 내용과 경로.
    const unit = await page.evaluate(async (v) => {
      const m = await import(`./assets/js/folio.js?v=${v}`);
      const project = { sections: [{ id: "S-001", name: "국어" }, { id: "S-002", name: "" }] };
      const post = (id, author, title, extra = {}) => ({
        id,
        sectionId: "S-001",
        authorOriginal: author,
        titleOriginal: title,
        bodyOrganized: "본문 " + id,
        createdAtOriginal: "2026-09-01",
        commentsPlain: "댓글 " + id,
        ...extra,
      });
      const posts = [
        post("P-0001", "나래", "가"),
        post("P-0002", "가온", "나", { sectionId: "S-002", createdAtOriginal: null }),
        post("P-0003", null, null),
        post("P-0004", "가 온 ", "라"),
        post("P-0005", "KIM", '<b>"마"</b>', { bodyOrganized: '<script>alert(1)</script>\n=1+1 & "x"' }),
        post("P-0006", "kim", "바"),
      ];
      const frozen = JSON.stringify(posts);
      const shape = (g) => g.groups.map((x) => `${x.label}[${x.known ? "" : "?"}${x.posts.map((p) => p.id.slice(-1)).join("")}]${x.note ? "!" : ""}`);
      const byAuthor = m.folioGroups(posts);
      const masked = m.folioGroups(posts, { authorOf: (p) => (p.authorOriginal ? "작성자" + (p.authorOriginal === "나래" ? 10 : 2) : null) });
      // 명단: 같은 이름 두 명(가온), 글이 없는 학생(다솜), 한 글이 두 학생에게 걸린 경우(함께 쓴 글).
      const students = [
        { no: "1", name: "가온", key: "가온", postIds: ["P-0002", "P-0004"] },
        { no: "2", name: "다솜", key: "다솜", postIds: [] },
        { no: "", name: "나래", key: "나래", postIds: ["P-0001", "P-0004"] },
        { no: "4", name: "가온", key: "가온", postIds: ["P-0002", "P-0004"] },
      ];
      const byRoster = m.folioGroups(posts, { basis: "roster", students });
      const fallback = m.folioGroups(posts, { basis: "roster", students: null });
      const links = new Map([
        ["P-0001", { files: [{ assetId: "F-1", name: "a.png", image: true }, { assetId: "F-2", name: "b.hwp", image: false }], missing: ["c.pdf"] }],
        ["P-0004", { files: [{ assetId: "F-2", name: "b.hwp", image: false }, { assetId: "F-3", name: "b.hwp", image: false }], missing: [] }],
      ]);
      const base = m.cleanFolio({ title: "묶음" });
      const model = m.folioModel(project, byRoster, base, { date: true, comments: true }, links);
      const plain = m.folioModel(project, byRoster, { ...base, images: false }, { date: false, comments: false }, links);
      const bytes = { "F-1": new Uint8Array([1, 2, 3]), "F-2": new Uint8Array([4, 5]), "F-3": new Uint8Array([6]) };
      const pack = (mod, withFiles) =>
        m.folioPackage(mod, { dataOf: (id) => (id === "F-1" ? { mime: "image/png", bytes: bytes[id] } : null), bytesOf: (id) => bytes[id] || null, withFiles });
      const full = pack(model, true);
      const bare = pack(model, false);
      // 화면 쪽이 만든 워드 문서를 건네면 그 학생 폴더에 함께 넣고 안내문에 적는다.
      const withWord = m.folioPackage(model, { wordOf: (s) => (s.no === 2 ? new Uint8Array([9, 9]) : null), withFiles: false });
      const noPics = pack(plain, true);
      const hostile = m.folioModel(project, m.folioGroups([posts[4]]), base, { comments: true });
      const html = m.folioHtml("<i>제목</i>", hostile.students[0]);
      const read = (bundle, name) => new TextDecoder().decode(bundle.files.get(name));
      const many = m.folioModel(project, m.folioGroups(Array.from({ length: 120 }, (_, i) => post("P-" + i, "학생" + i, "글"))), base);
      return {
        defaults: m.cleanFolio({}),
        cleaned: m.cleanFolio({ title: "  묶음\n제목  " + "가".repeat(80), images: 0, files: "no", basis: "roster" }),
        byAuthor: shape(byAuthor),
        masked: shape(masked),
        byRoster: [shape(byRoster), byRoster.absent, byRoster.groups[0].note],
        fallback: fallback.basis,
        model: model.students.map((s) => [s.no, s.label, s.folder, s.posts, s.images, s.files, m.folioCount(s)]),
        totals: [model.posts, model.images, model.files, model.known, model.absent],
        piece: model.students[1].pieces[0],
        plainPiece: plain.students[1].pieces[0],
        noDate: model.students[0].pieces[0].date,
        noSection: model.students[0].pieces[0].section,
        table: m.folioTable(model),
        paths: [...full.files.keys()],
        copied: [full.copied, bare.copied, noPics.copied],
        barePaths: [...bare.files.keys()].filter((p) => p.includes("첨부")),
        noPicPaths: [...noPics.files.keys()].filter((p) => p.includes("첨부")),
        narae: read(full, "02_나래/나래_글모음.html"),
        naraeText: read(full, "02_나래/나래_글모음.txt"),
        naraePlain: read(noPics, "02_나래/나래_글모음.html"),
        readme: [read(full, "읽어주세요.txt"), read(bare, "읽어주세요.txt")],
        wordPaths: [...withWord.files.keys()],
        wordBytes: [...withWord.files.get("02_나래/나래_글모음.docx")],
        wordReadme: read(withWord, "읽어주세요.txt"),
        html,
        weight: [m.folioWeight(model, () => 300, true), m.folioWeight(model, () => 300, false), m.folioWeight(plain, () => 300, true)],
        manyFolders: [many.students[0].folder, many.students[119].folder],
        untouched: JSON.stringify(posts) === frozen,
      };
    }, version);
    assert.deepEqual(unit.defaults, { title: "", images: true, files: true });
    // 꺼짐은 false라고 적힌 때뿐이다(이어하기 파일의 다른 설정과 같은 규칙).
    assert.deepEqual(unit.cleaned, { title: ("묶음 제목 " + "가".repeat(80)).slice(0, 60), images: true, files: true });
    // 빈칸·대소문자만 다른 표기는 한 학생으로, 작성자가 없는 글은 맨 뒤의 따로 묶음으로.
    assert.deepEqual(unit.byAuthor, ["가온[24]", "나래[1]", "KIM[56]", "작성자를 알 수 없는 글[?3]"]);
    assert.deepEqual(unit.masked, ["작성자2[24]", "작성자2[56]", "작성자10[1]", "작성자를 알 수 없는 글[?3]"]);
    // 명단 순서, 같은 이름은 한 묶음, 글이 없는 학생은 묶음을 만들지 않고 수만 센다, 연결 못 한 글은 맨 뒤.
    assert.deepEqual(unit.byRoster, [["1 가온[24]!", "나래[14]", "명단과 연결하지 못한 글[?356]"], 1, "명단에 같은 이름이 2명 있어 한 묶음으로 모았습니다."]);
    assert.equal(unit.fallback, "author");
    assert.deepEqual(unit.model, [
      [1, "1 가온", "01_1 가온", 2, 0, 2, "글 2편 · 첨부 파일 2개"],
      [2, "나래", "02_나래", 2, 1, 3, "글 2편 · 그림 1장 · 첨부 파일 3개"],
      [3, "명단과 연결하지 못한 글", "03_명단과 연결하지 못한 글", 3, 0, 0, "글 3편"],
    ]);
    assert.deepEqual(unit.totals, [7, 1, 5, 2, 1]);
    assert.deepEqual(unit.piece, {
      id: "P-0001",
      title: "가",
      section: "국어",
      date: "2026-09-01",
      body: "본문 P-0001",
      comments: "댓글 P-0001",
      images: [{ assetId: "F-1", name: "a.png", image: true }],
      files: [{ assetId: "F-2", name: "b.hwp", image: false }],
      missing: ["c.pdf"],
    });
    // 그림을 넣지 않기로 하면 그림도 다른 첨부처럼 이름으로만 적는다. 작성일·댓글은 표시 옵션을 따른다.
    assert.deepEqual([unit.plainPiece.images, unit.plainPiece.files.map((f) => f.name), unit.plainPiece.date, unit.plainPiece.comments], [[], ["a.png", "b.hwp"], "", ""]);
    assert.deepEqual([unit.noDate, unit.noSection], ["", ""], "a missing date or section name is left out, not invented");
    assert.deepEqual(unit.table[0], ["번호", "학생", "글 수", "그림 수", "첨부 파일 수", "폴더"]);
    assert.deepEqual(unit.table[2], ["2", "나래", "2", "1", "3", "02_나래"]);
    // 같은 파일은 학생 폴더에 한 번만, 이름이 같은 다른 파일은 번호를 붙여 둘 다 넣는다.
    assert.deepEqual(unit.paths, [
      "01_1 가온/1 가온_글모음.html",
      "01_1 가온/1 가온_글모음.txt",
      "01_1 가온/첨부/P-0004_b.hwp",
      "01_1 가온/첨부/(2) P-0004_b.hwp",
      "02_나래/나래_글모음.html",
      "02_나래/나래_글모음.txt",
      "02_나래/첨부/P-0001_b.hwp",
      "02_나래/첨부/P-0004_b.hwp",
      "03_명단과 연결하지 못한 글/명단과 연결하지 못한 글_글모음.html",
      "03_명단과 연결하지 못한 글/명단과 연결하지 못한 글_글모음.txt",
      "학생별_목록.csv",
      "읽어주세요.txt",
    ]);
    assert.deepEqual(unit.copied, [4, 0, 5]);
    assert.deepEqual(unit.barePaths, []);
    assert.deepEqual(unit.noPicPaths.filter((p) => p.startsWith("02_")), ["02_나래/첨부/P-0001_a.png", "02_나래/첨부/P-0001_b.hwp", "02_나래/첨부/P-0004_b.hwp"]);
    assert(unit.narae.includes('<img alt="a.png" src="data:image/png;base64,AQID">'));
    assert(unit.narae.includes("첨부 파일: b.hwp, c.pdf (올린 파일 없음)"));
    assert(unit.narae.includes("default-src 'none'; img-src data:; style-src 'unsafe-inline'"));
    assert(!unit.naraePlain.includes("<img"));
    assert.match(unit.naraeText, /^묶음\n나래\n글 2편 · 그림 1장 · 첨부 파일 3개\n/);
    assert(unit.naraeText.includes("1. 가\n국어 · 2026-09-01\n\n본문 P-0001\n\n그림: a.png\n첨부 파일: b.hwp, c.pdf (올린 파일 없음)\n\n[댓글]\n댓글 P-0001"));
    assert.match(unit.readme[0], /‘첨부’ 폴더에는/);
    assert.deepEqual(unit.wordPaths, [
      "01_1 가온/1 가온_글모음.html",
      "01_1 가온/1 가온_글모음.txt",
      "02_나래/나래_글모음.docx",
      "02_나래/나래_글모음.html",
      "02_나래/나래_글모음.txt",
      "03_명단과 연결하지 못한 글/명단과 연결하지 못한 글_글모음.html",
      "03_명단과 연결하지 못한 글/명단과 연결하지 못한 글_글모음.txt",
      "학생별_목록.csv",
      "읽어주세요.txt",
    ]);
    assert.deepEqual(unit.wordBytes, [9, 9]);
    assert.match(unit.wordReadme, /‘…_글모음\.docx’는 MS 워드에서 바로 고쳐 쓸 수 있는 문서입니다.*앱이 확인하지 못했습니다/);
    assert.doesNotMatch(unit.readme[0], /docx/, "no Word line when no Word file was put in");
    assert.match(unit.readme[1], /원본 첨부 파일은 넣지 않았습니다/);
    assert.match(unit.readme[0], /제출 현황의 명단과 이름이 같은 글끼리/);
    // 글 속의 태그·따옴표는 글자로만 들어간다.
    assert(!/<script|<b>|<i>/.test(unit.html));
    assert(unit.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;\n=1+1 &amp; &quot;x&quot;"));
    assert(unit.html.includes("<h2>&lt;b&gt;&quot;마&quot;&lt;/b&gt;</h2>") && unit.html.includes("&lt;i&gt;제목&lt;/i&gt;"));
    // 어림 크기: 그림(300바이트 1장)은 3분의 1쯤 불려 세고, 원본 5개는 넣을 때만 센다.
    assert.equal(unit.weight[0] - unit.weight[1], 1500, "originals are counted only when they are copied");
    assert(unit.weight[1] >= 400 && unit.weight[1] < 1500, String(unit.weight[1]));
    assert.equal(unit.weight[2] - unit.weight[1], 1800 - 400, "a picture left out of the pages is copied as an original instead");
    assert.deepEqual(unit.manyFolders, ["001_학생0", "120_학생119"]);
    assert.equal(unit.untouched, true);
    pass("unit: grouping by author (spacing and case merged) and by roster (order, same names, absent, unmatched), counts, safe file contents and paths, posts not modified");

    // 2) 화면: 요약과 학생 목록. 체크한 글만, 목록의 정렬 순서대로. ‘글 보기’는 목록을 그 학생의 글로 좁힌다.
    await load();
    assert.equal((await text("folioBrief")).trim(), "· 학생 6명");
    assert.equal(await page.locator("#folioList li").count(), 0, "the list is built only while the drawer is open");
    await openFolio();
    assert.equal(await text("folioSummary"), "학생 6명 · 글 9편 · 그림 3장 · 첨부 파일 2개 · 작성자를 알 수 없는 글 1편(맨 뒤에 따로 모음)");
    assert.deepEqual(await rows(), [
      EVIL + " 글 1편",
      "=SUM(1,1) 글 1편 · 첨부 파일 1개",
      "3번 이바다 글 1편 · 그림 1장",
      "김하늘 글 3편 · 그림 1장",
      "박산 글 1편",
      "이바다 글 1편 · 그림 1장 · 첨부 파일 1개",
      "작성자를 알 수 없는 글 글 1편",
    ]);
    // 명단과 대조하기 전에는 ‘명단대로’를 고를 수 없고 그 까닭을 알려 준다.
    assert.equal(await rosterOff(), true);
    assert.match(await text("folioBasisNote"), /‘제출 현황’에서 명단과 대조하면/);
    await page.locator("#posts .post", { hasText: "수학 일기" }).locator("input[type=checkbox]").uncheck();
    assert.match(await text("folioSummary"), /^학생 6명 · 글 8편/);
    assert.equal(await row("김하늘").locator(".roster-review-what").textContent(), "김하늘 글 2편 · 그림 1장");
    await page.locator("#posts .post", { hasText: "박산의 실험" }).locator("input[type=checkbox]").uncheck();
    assert.match(await text("folioSummary"), /^학생 5명 · 글 7편/);
    assert.equal((await text("folioBrief")).trim(), "· 학생 5명");
    await page.locator("#selectAll").click();
    assert.match(await text("folioSummary"), /^학생 6명 · 글 9편/);
    await row("김하늘").getByRole("button", { name: "김하늘: 글 보기" }).click();
    assert.equal(await page.locator("#onlyPostsBar").isVisible(), true);
    assert.equal(await text("onlyPostsLabel"), "‘김하늘’의 글 3편만 보는 중");
    assert.equal(await page.locator("#posts .post").count(), 3);
    await page.locator("#onlyPostsClear").click();
    assert.equal(await page.locator("#onlyPostsBar").isHidden(), true);
    assert.equal(await page.locator("#posts .post").count(), 9);
    pass("on screen: summary and per-student list follow the checked posts; the roster choice is off until a roster is checked; ‘글 보기’ narrows the post list");

    // 3) 전체 인쇄: 학생마다 한 묶음. 글자는 글자로만, 그림은 실제로 열리는 안전한 형식만.
    await page.fill("#folioTitle", TITLE);
    await print();
    let doc = await printed();
    assert.equal(doc.cls, "print-doc folio-doc");
    assert.deepEqual(doc.order, Array(7).fill("folio-student"));
    assert.deepEqual(doc.students.map((s) => s.name), [EVIL, "=SUM(1,1)", "3번 이바다", "김하늘", "박산", "이바다", "작성자를 알 수 없는 글"]);
    assert(doc.students.every((s) => s.kicker === TITLE));
    const kim = doc.students[3];
    assert.equal(kim.count, "글 3편 · 그림 1장");
    assert.deepEqual(kim.titles, ["독서 감상문", "수학 일기", "가을 운동회"]);
    assert.deepEqual(kim.meta, ["국어 · 2026-09-02", "수학 · 2026-09-10", "사회 · 2026-09-20"]);
    assert.deepEqual(kim.images, [["그림일기.png", "blob:", 600]]);
    assert.deepEqual(kim.comments, [], "comments stay out unless the display option is on");
    // 열 수 없는 ‘그림’은 그리지 않고 첨부 파일로 적는다. SVG는 그리지 않는다. 올린 적 없는 파일은 그렇다고 적는다.
    assert.deepEqual([doc.students[2].count, doc.students[2].images, doc.students[2].files], ["글 1편 · 첨부 파일 1개", [], ["첨부 파일: 관찰.jpg"]]);
    assert.deepEqual([doc.students[1].images, doc.students[1].files], [[], ["첨부 파일: 위험.svg"]]);
    assert.deepEqual(doc.students[4].files, ["첨부 파일: 없는파일.pdf (올린 파일 없음)"]);
    assert.deepEqual([doc.students[5].images.map((i) => i[0]), doc.students[5].files], [["지도.png"], ["첨부 파일: 설명.hwp"]]);
    // 작성일·섹션이 없는 글에는 그 줄을 만들지 않는다.
    assert.deepEqual([doc.students[6].titles, doc.students[6].meta], [["이름 없는 글"], []]);
    assert.deepEqual(doc.students[1].titles, ['<img src=x onerror="window.bad=1">']);
    assert(doc.students[1].bodies[0].includes('=HYPERLINK("http://example.com")') && doc.students[1].bodies[0].includes("꾸민 태그가 글자로만"));
    assert(!doc.tags.some((t) => ["SCRIPT", "SVG", "IFRAME", "OBJECT", "A"].includes(t)), doc.tags.join(","));
    let status = await text("folioStatus");
    assert.match(status, /학생 묶음 7개\(글 9편\)의 인쇄 창을 열었습니다. 학생마다 새 쪽에서 시작합니다.*실제 인쇄·저장 여부는 앱이 확인하지 못합니다.*열 수 없는 파일 1개는 그리지 않고 첨부 파일로 적었습니다/);
    assert.doesNotMatch(status, /저장했습니다|저장 완료|인쇄했습니다/);
    assert.equal(await page.evaluate(() => window.__printCalls), 1);
    // 한번 가려낸 뒤에는 화면의 수도 맞춘다.
    assert.equal(await row("3번 이바다").locator(".roster-review-what").textContent(), "3번 이바다 글 1편 · 첨부 파일 1개");
    assert.match(await text("folioSummary"), /그림 2장 · 첨부 파일 3개/);
    // 화면에서는 보이지 않고 인쇄에서만 보인다.
    assert(await page.locator("#printDoc").isHidden());
    await page.emulateMedia({ media: "print" });
    assert(await page.locator("#printDoc").isVisible());
    assert.equal(await page.locator("body > :not(.print-doc)").evaluateAll((els) => els.filter((el) => el.offsetParent || el.getClientRects().length).length), 0);
    await page.emulateMedia({ media: null });
    const blob = await page.evaluate(() => document.querySelector("#printDoc img").src);
    // 실제 PDF: 학생 묶음 하나가 한 쪽씩(가상 자료는 모두 한 쪽에 들어가는 길이다).
    const allPdf = pdfPages(await page.pdf({ format: "A4" }));
    assert.equal(allPdf, 7);
    await afterPrint();
    assert.equal(await page.locator("#printDoc *").count(), 0);
    assert.equal(await page.evaluate(() => document.getElementById("printDoc").className), "print-doc");
    assert.equal(await page.evaluate((u) => fetch(u).then(() => "alive", () => "revoked"), blob), "revoked");
    pass(`print document: one block per student (real PDF ${allPdf} pages for 7 blocks); hostile text stays text, PNG kept, unreadable picture and SVG listed by name only; cleared after printing`);

    // 4) 학생 한 명만 인쇄. 그 뒤에도 보통 인쇄(Ctrl+P)는 그대로다.
    await print(row("김하늘").getByRole("button", { name: "김하늘: 인쇄" }));
    doc = await printed();
    assert.deepEqual(doc.students.map((s) => [s.name, s.titles.length]), [["김하늘", 3]]);
    assert.match(await text("folioStatus"), /‘김하늘’의 글 3편을 모은 인쇄 창을 열었습니다/);
    const onePdf = pdfPages(await page.pdf({ format: "A4" }));
    assert.equal(onePdf, 1);
    await afterPrint();
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    assert.deepEqual(await page.evaluate(() => [document.getElementById("printDoc").className, document.querySelectorAll("#printDoc article").length, document.querySelectorAll("#printDoc .folio-student").length]), ["print-doc", 9, 0]);
    await afterPrint();
    assert.equal(await page.locator("#printDoc *").count(), 0);
    // 체크한 글이 없으면 만들지 않고 까닭을 알려 준다.
    await page.locator("#selectNone").click();
    assert.equal(await text("folioSummary"), "체크한 글이 없습니다. 학생별로 모을 글을 목록에서 체크해 주세요.");
    assert.equal((await text("folioBrief")).trim(), "");
    const calls = await page.evaluate(() => window.__printCalls);
    await page.click("#folioPrint");
    await page.waitForFunction(() => /먼저 저장할 게시물을 하나 이상 체크/.test(document.getElementById("folioStatus").textContent));
    await page.click("#folioZip");
    await page.waitForFunction(() => /먼저 저장할 게시물을 하나 이상 체크/.test(document.getElementById("folioStatus").textContent));
    assert.equal(await page.evaluate(() => window.__printCalls), calls);
    await page.locator("#selectAll").click();
    pass(`one student alone prints as ${onePdf} page; the ordinary print document is unaffected afterwards; with nothing checked nothing is made and the reason is shown`);

    // 5) ‘표시·저장 옵션’을 따른다: 댓글, 작성일, 목록 순서, 이름 가리기. ‘작성자 표시’를 꺼도 학생 이름은 남는다.
    await openSaveOptions(page);
    await page.locator("#showComments").check();
    await page.locator("#showDate").uncheck();
    await page.selectOption("#sortOrder", "title");
    await print();
    doc = await printed();
    assert.deepEqual(doc.students[3].titles, ["가을 운동회", "독서 감상문", "수학 일기"]);
    assert.deepEqual(doc.students[3].meta, ["사회", "국어", "수학"]);
    assert.deepEqual(doc.students[3].comments, ["이바다: 나도 그 책 읽었어!"]);
    await afterPrint();
    await page.selectOption("#sortOrder", "");
    await page.locator("#showComments").uncheck();
    await page.locator("#showDate").check();
    await page.locator("#showAuthor").uncheck();
    assert.equal((await rows())[3], "김하늘 글 3편 · 그림 1장");
    await page.locator("#showAuthor").check();
    await page.locator("#anonymizeAuthors").check();
    assert.deepEqual((await rows()).map((r) => r.split(" 글 ")[0]), ["작성자1", "작성자3", "작성자4", "작성자5", "작성자6", "작성자7", "작성자를 알 수 없는"]);
    await print();
    doc = await printed();
    assert.deepEqual(doc.students.map((s) => s.name), ["작성자1", "작성자3", "작성자4", "작성자5", "작성자6", "작성자7", "작성자를 알 수 없는 글"]);
    assert.equal(doc.students[0].titles.length, 3, "spacing variants of one name stay one student when masked");
    const names = doc.students.map((s) => s.name + s.count).join("\n");
    for (const name of ["김하늘", "이바다", "박산", "SUM", "evil"]) assert(!names.includes(name), name + " must be masked");
    await afterPrint();
    let masked = await unzip();
    assert(Object.keys(masked).every((name) => !/김하늘|이바다|박산|SUM|evil/.test(name)), Object.keys(masked).join("\n"));
    assert(!masked["학생별_목록.csv"].toString("utf8").match(/김하늘|이바다|SUM|evil/));
    assert(masked["01_작성자1/작성자1_글모음.html"].toString("utf8").includes("<h1>작성자1</h1>"));
    for (const [name, bytes] of Object.entries(masked))
      if (name.endsWith(".docx")) {
        // 글 제목·본문에 적힌 이름은 가리지 않는다(HTML과 같음). 학생 이름 자리(큰 제목)만 본다.
        const heads = fflate.strFromU8(fflate.unzipSync(new Uint8Array(bytes))["word/document.xml"]).match(/<w:pStyle w:val="Heading1"\/>.*?<\/w:p>/g);
        assert(heads.length === 1 && /작성자\d+|작성자를 알 수 없는 글/.test(heads[0]) && !/김하늘|이바다|박산|SUM|evil/.test(heads[0]), name + " must be masked");
      }
    assert(masked["01_작성자1/작성자1_글모음.docx"], "a Word file per masked student");
    await page.locator("#anonymizeAuthors").uncheck();
    pass("display options are followed: comments only when chosen, date can be left out, list order, masked names in print, file names and the table; student names stay when the author line is hidden");

    // 6) 학생별 파일 묶음(ZIP)과 학생 한 명의 파일.
    let zip = await unzip();
    assert.deepEqual(Object.keys(zip), [
      "01_.._.._evil_.._x_con/.._.._evil_.._x_con_글모음.docx",
      "01_.._.._evil_.._x_con/.._.._evil_.._x_con_글모음.html",
      "01_.._.._evil_.._x_con/.._.._evil_.._x_con_글모음.txt",
      "02_=SUM(1,1)/=SUM(1,1)_글모음.docx",
      "02_=SUM(1,1)/=SUM(1,1)_글모음.html",
      "02_=SUM(1,1)/=SUM(1,1)_글모음.txt",
      "02_=SUM(1,1)/첨부/P-0005_위험.svg",
      "03_3번 이바다/3번 이바다_글모음.docx",
      "03_3번 이바다/3번 이바다_글모음.html",
      "03_3번 이바다/3번 이바다_글모음.txt",
      "03_3번 이바다/첨부/P-0004_관찰.jpg",
      "04_김하늘/김하늘_글모음.docx",
      "04_김하늘/김하늘_글모음.html",
      "04_김하늘/김하늘_글모음.txt",
      "05_박산/박산_글모음.docx",
      "05_박산/박산_글모음.html",
      "05_박산/박산_글모음.txt",
      "06_이바다/이바다_글모음.docx",
      "06_이바다/이바다_글모음.html",
      "06_이바다/이바다_글모음.txt",
      "06_이바다/첨부/P-0003_설명.hwp",
      "07_작성자를 알 수 없는 글/작성자를 알 수 없는 글_글모음.docx",
      "07_작성자를 알 수 없는 글/작성자를 알 수 없는 글_글모음.html",
      "07_작성자를 알 수 없는 글/작성자를 알 수 없는 글_글모음.txt",
      "학생별_목록.csv",
      "읽어주세요.txt",
    ]);
    // 경로 탈출·예약 문자 없음. 원본 파일은 바이트 그대로.
    for (const name of Object.keys(zip)) assert(!/\\|:|(^|\/)\.\.?(\/|$)|^\//.test(name), name);
    assert(zip["06_이바다/첨부/P-0003_설명.hwp"].equals(HWP));
    assert(zip["02_=SUM(1,1)/첨부/P-0005_위험.svg"].equals(SVG));
    assert(zip["03_3번 이바다/첨부/P-0004_관찰.jpg"].equals(FAKE_JPG));
    const kimHtml = zip["04_김하늘/김하늘_글모음.html"].toString("utf8");
    assert(kimHtml.includes(`src="data:image/png;base64,${PICTURE.toString("base64")}"`), "the picture is carried inside the file, byte for byte");
    assert(kimHtml.includes(`<p class="kicker">${TITLE}</p>`) && kimHtml.includes("<h1>김하늘</h1>"));
    const hostile = zip["02_=SUM(1,1)/=SUM(1,1)_글모음.html"].toString("utf8");
    assert(!/<script|<img|<svg|<a |<iframe|javascript:/i.test(hostile), "hostile text must stay text and an SVG is never embedded");
    assert(hostile.includes("<h2>&lt;img src=x onerror=&quot;window.bad=1&quot;&gt;</h2>") && hostile.includes("=HYPERLINK(&quot;http://example.com&quot;)") && hostile.includes("첨부 파일: 위험.svg"));
    for (const [name, bytes] of Object.entries(zip)) if (name.endsWith(".html")) assert(!/<script|<a |<link|<iframe|src="(?!data:image\/(png|jpeg|gif|webp);base64,)/i.test(bytes.toString("utf8")), name);
    // 표는 수식으로 읽히지 않게 막는다.
    const table = zip["학생별_목록.csv"].toString("utf8");
    assert(table.startsWith("\uFEFF") && table.includes(`"2","'=SUM(1,1)","1","0","1","02_=SUM(1,1)"`), table);
    assert(table.includes('"4","김하늘","3","1","0","04_김하늘"'));
    assert.match(zip["읽어주세요.txt"].toString("utf8"), /학생 묶음 7개 · 글 9편 · 그림 2장 · 원본 첨부 파일 3개/);
    assert.match(zip["05_박산/박산_글모음.txt"].toString("utf8"), /첨부 파일: 없는파일\.pdf \(올린 파일 없음\)/);
    // 메모장·한글에서 글자가 깨지지 않게 BOM을 붙인다.
    assert.deepEqual([...zip["05_박산/박산_글모음.txt"].subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    status = await text("folioStatus");
    assert.match(status, /_학생별포트폴리오\.zip' 다운로드가 시작되었습니다. \(학생 묶음 7개, 글 9편, 그림 2장, 원본 첨부 파일 3개\. 학생마다 글모음 HTML·TXT·워드 파일\) 다운로드 시작만 확인했으며/);
    assert.doesNotMatch(status, /저장했습니다|저장 완료|저장되었습니다/);
    // 혼자서 열리는 파일: 따로 연 브라우저에서 스크립트가 돌지 않고, 어디에도 요청하지 않고, 그림이 보인다.
    const alone = await browser.newContext();
    const reader = await alone.newPage();
    const asked = [];
    alone.on("request", (r) => asked.push(r.url()));
    for (const name of ["04_김하늘/김하늘_글모음.html", "02_=SUM(1,1)/=SUM(1,1)_글모음.html"]) {
      const file = path.join(tmp, name.startsWith("04") ? "kim.html" : "hostile.html");
      fs.writeFileSync(file, zip[name]);
      await reader.goto("file://" + file);
      assert.deepEqual(
        await reader.evaluate(() => [window.bad, document.scripts.length, document.links.length, [...document.images].map((i) => i.naturalWidth)]),
        [undefined, 0, 0, name.startsWith("04") ? [600] : []],
      );
    }
    assert.deepEqual(asked.filter((u) => !u.startsWith("file://")), []);
    await alone.close();
    // 학생 한 명의 파일만 받기: 묶음 안의 것과 같은 내용.
    const single = await grab(row("김하늘").getByRole("button", { name: "김하늘: 파일 받기" }));
    assert(single.equals(zip["04_김하늘/김하늘_글모음.html"]));
    assert.match(await text("folioStatus"), /'김하늘_글모음\.html' 다운로드가 시작되었습니다. \(글 3편, 그림 1장 포함\) 다운로드 시작만 확인했으며/);
    // 학생 한 명의 워드 문서: 묶음 안의 것과 같은 파일이고, 그 학생의 글만 들어 있다.
    const word = await grab(row("김하늘").getByRole("button", { name: "김하늘: 워드 받기" }));
    assert(word.equals(zip["04_김하늘/김하늘_글모음.docx"]), "the single Word file equals the one in the bundle");
    assert.match(await text("folioStatus"), /^✅ '김하늘_글모음\.docx' 다운로드가 시작되었습니다. \(글 3편, 그림 1장\) 다운로드 시작만 확인했으며.*MS 워드 형식.*앱이 확인하지 못했습니다\. 학생 이름과 글이 들어 있는 파일입니다\./);
    const wordParts = fflate.unzipSync(new Uint8Array(word));
    const wordXml = fflate.strFromU8(wordParts["word/document.xml"]);
    assert(wordXml.includes(">김하늘<") && wordXml.includes(TITLE) && !/이바다|박산|SUM|evil/.test(wordXml), "only this student's writing");
    assert.equal(Object.keys(wordParts).filter((n) => n.startsWith("word/media/")).length, 1);
    assert.equal((wordXml.match(/<w:pageBreakBefore\/>/g) || []).length, 0, "one student, no forced page break");
    for (const [name, bytes] of Object.entries(zip))
      if (name.endsWith(".docx")) {
        const xml = fflate.strFromU8(fflate.unzipSync(new Uint8Array(bytes))["word/document.xml"]);
        assert(!/<w:hyperlink|w:instrText|w:fldSimple|<script/i.test(xml), name);
        assert.equal((xml.match(/<w:pStyle w:val="Heading1"\/>/g) || []).length, 1, name + ": one student per file");
      }
    // 첨부를 넣지 않으면 ‘첨부’ 폴더가 없다. 그림을 넣지 않으면 글모음에 그림이 없고 원본이 ‘첨부’로 간다.
    await page.locator("#folioFiles").uncheck();
    zip = await unzip();
    assert.deepEqual(Object.keys(zip).filter((n) => n.includes("/첨부/")), []);
    assert.match(zip["읽어주세요.txt"].toString("utf8"), /원본 첨부 파일은 넣지 않았습니다/);
    await page.locator("#folioFiles").check();
    await page.locator("#folioImages").uncheck();
    assert.equal(await row("김하늘").locator(".roster-review-what").textContent(), "김하늘 글 3편 · 첨부 파일 1개");
    zip = await unzip();
    assert(zip["04_김하늘/첨부/P-0001_그림일기.png"].equals(PICTURE));
    assert(!zip["04_김하늘/김하늘_글모음.html"].toString("utf8").includes("<img"));
    await print();
    assert.equal(await page.locator("#printDoc img").count(), 0);
    await afterPrint();
    await page.locator("#folioImages").check();
    pass("ZIP: one folder per student with HTML, TXT and Word, safe paths, originals byte for byte, pictures carried as data only, hostile text inert in a separate browser, formula-safe table, download reported as started only");

    // 7) 제출 현황의 명단대로: 명단 순서, 표기가 다른 이름도 한 학생으로, 직접 정한 연결도 따른다.
    await page.locator("#rosterDrawer > summary").click();
    await page.fill("#rosterNames", "1 김하늘\n2 이바다\n3 박산\n4 최강");
    await page.click("#rosterCheck");
    await page.waitForFunction(() => !document.querySelector('#folioBasis option[value="roster"]').disabled);
    assert.equal(await page.locator("#folioBasis").inputValue(), "author", "the basis changes only when the teacher chooses it");
    await page.selectOption("#folioBasis", "roster");
    assert.equal(await text("folioSummary"), "학생 3명 · 글 9편 · 그림 2장 · 첨부 파일 3개 · 명단과 연결하지 못한 글 3편(맨 뒤에 따로 모음) · 명단에 있지만 체크한 글이 없는 학생 1명(빈 쪽을 만들지 않음)");
    assert.deepEqual(await rows(), ["1 김하늘 글 3편 · 그림 1장", "2 이바다 글 2편 · 그림 1장 · 첨부 파일 2개", "3 박산 글 1편", "명단과 연결하지 못한 글 글 3편 · 첨부 파일 1개"]);
    assert.match(await text("folioBasisNote"), /대조 결과\(직접 정한 연결 포함\)대로 모읍니다. 이름이 같다는 것 말고 본인 여부를 확인한 것은 아닙니다/);
    // 제출 현황에서 작성자를 직접 연결하면 포트폴리오도 바로 따라간다.
    await page.locator("#rosterReview li", { hasText: "=SUM(1,1)" }).locator("select").selectOption({ label: "3 박산" });
    assert.deepEqual((await rows()).slice(2), ["3 박산 글 2편 · 첨부 파일 1개", "명단과 연결하지 못한 글 글 2편"]);
    await print();
    doc = await printed();
    assert.deepEqual(doc.students.map((s) => [s.name, s.titles.length]), [["1 김하늘", 3], ["2 이바다", 2], ["3 박산", 2], ["명단과 연결하지 못한 글", 2]]);
    assert.equal(pdfPages(await page.pdf({ format: "A4" })), 4);
    await afterPrint();
    zip = await unzip();
    assert.deepEqual(Object.keys(zip).filter((n) => n.endsWith(".html")), ["01_1 김하늘/1 김하늘_글모음.html", "02_2 이바다/2 이바다_글모음.html", "03_3 박산/3 박산_글모음.html", "04_명단과 연결하지 못한 글/명단과 연결하지 못한 글_글모음.html"]);
    assert.match(zip["읽어주세요.txt"].toString("utf8"), /제출 현황의 명단과 이름이 같은 글끼리/);
    // 이름 가리기를 켜면 명단의 실제 이름이 나오지 않게 ‘작성자 칸대로’로 돌아간다.
    await page.locator("#anonymizeAuthors").check();
    assert.equal(await page.locator("#folioBasis").inputValue(), "author");
    assert.equal(await rosterOff(), true);
    assert.match(await text("folioBasisNote"), /이름 가리기를 켠 동안에는/);
    assert.equal((await rows())[0], "작성자1 글 3편 · 그림 1장");
    await page.locator("#anonymizeAuthors").uncheck();
    await page.selectOption("#folioBasis", "roster");
    // 명단을 지우면 고를 수 없게 되고 작성자 칸 기준으로 돌아간다.
    await page.click("#rosterClear");
    assert.equal(await page.locator("#folioBasis").inputValue(), "author");
    assert.equal((await rows()).length, 7);
    await page.locator("#rosterDrawer > summary").click();
    pass("roster basis: roster order, name variants joined, manual links followed at once, absent students counted without empty pages; falls back to the author column when names are masked or the roster is cleared");

    // 8) 이어하기 파일: 묶음 제목과 설정이 함께 저장되고 다시 열면 되살아난다. 앞 버전 파일도 열린다.
    await page.locator("#folioImages").uncheck();
    await page.locator("#folioFiles").uncheck();
    const work = JSON.parse((await grab("#saveWork")).toString("utf8"));
    assert.deepEqual(work.folio, { title: TITLE, images: false, files: false });
    assert(!JSON.stringify(work).includes("최강"), "the roster is not written to the work file");
    const fields = () =>
      page.evaluate(() => {
        const v = (id) => document.getElementById(id);
        return [v("folioTitle").value, v("folioBasis").value, v("folioImages").checked, v("folioFiles").checked, v("folioDrawer").open, v("folioList").children.length, v("folioSummary").textContent, v("folioStatus").textContent];
      });
    const reopen = async (json, name) => {
      if (await page.locator("#resultScreen").isVisible()) await home();
      await page.setInputFiles("#dataFile", { name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(json)) });
    };
    await home();
    // 처음으로 돌아가면 적어 둔 제목과 설정, 목록이 지워진다.
    assert.deepEqual(await fields(), ["", "author", true, true, false, 0, "", ""]);
    await reopen(work, "work.json");
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "9");
    assert.deepEqual((await fields()).slice(0, 5), [TITLE, "author", false, false, false]);
    const old = { ...work };
    delete old.folio;
    await reopen(old, "old.json");
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "9");
    assert.deepEqual((await fields()).slice(0, 4), ["", "author", true, true]);
    await reopen({ ...work, folio: { title: "묶음", images: "no", files: 0, basis: "roster" } }, "odd.json");
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "9");
    assert.deepEqual((await fields()).slice(0, 4), ["묶음", "author", true, true]);
    await home();
    for (const bad of [{ title: 12 }, { title: "가".repeat(201) }, ["묶음"], "묶음"]) {
      await page.setInputFiles("#dataFile", { name: "bad.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...work, folio: bad })) });
      await page.waitForFunction(() => /작업 이어하기 파일을 읽을 수 없습니다/.test(document.body.textContent));
      assert(await page.locator("#startScreen").isVisible());
      await page.setInputFiles("#dataFile", []);
      await page.evaluate(() => {
        for (const el of document.querySelectorAll("[aria-live], .status-banner")) if (/읽을 수 없습니다/.test(el.textContent)) el.textContent = "";
      });
    }
    pass("work file carries the title and choices (not the roster) and restores them; older files open with defaults; odd values fall back and malformed ones are refused");

    // 9) 어디에도 남지 않는다: 브라우저 저장소와 보통 저장 묶음(ZIP), 네트워크. 큰 묶음은 만들지 않고 까닭을 알려 준다.
    await load();
    await openFolio();
    await page.fill("#folioTitle", TITLE);
    await print();
    await afterPrint();
    await unzip();
    const stored = await page.evaluate(async () => {
      const out = [JSON.stringify(Object.entries(localStorage)), JSON.stringify(Object.entries(sessionStorage)), location.href, document.cookie];
      out.push(JSON.stringify((await indexedDB.databases?.()) || []));
      for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) out.push(req.url);
      return out.join("\n");
    });
    assert(!stored.includes(TITLE) && !stored.includes("김하늘"));
    const ordinary = fflate.unzipSync(new Uint8Array(await grab("#saveZip")));
    for (const [name, bytes] of Object.entries(ordinary)) assert(!(name + fflate.strFromU8(bytes)).includes(TITLE) && !/학생별|_글모음\.html$/.test(name), "portfolio leaked into " + name);
    assert(Object.keys(ordinary).length > 5);
    assert(!sent.join("\n").includes(TITLE) && !sent.join("\n").includes(encodeURIComponent(TITLE)));
    assert.deepEqual(external, []);
    await home();
    // 큰 원본 하나(가상 40MB)가 세 학생의 글에 연결되면 묶음이 100MB를 넘는다.
    const bigRows = ["제목,본문,작성자,첨부", ...["가온", "나래", "다솜"].map((n, i) => `글${i + 1},가상 본문,${n},큰자료.hwp`)];
    await page.setInputFiles("#attachments", { name: "큰자료.hwp", mimeType: "application/octet-stream", buffer: Buffer.alloc(40 * 1024 * 1024, 7) });
    await page.setInputFiles("#dataFile", { name: "big.csv", mimeType: "text/csv", buffer: Buffer.from("\uFEFF" + bigRows.join("\n")) });
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "3");
    await openFolio();
    assert.deepEqual(await rows(), ["가온 글 1편 · 첨부 파일 1개", "나래 글 1편 · 첨부 파일 1개", "다솜 글 1편 · 첨부 파일 1개"]);
    await page.click("#folioZip");
    await page.waitForFunction(() => /넘어 ZIP 하나로 만들 수 없습니다/.test(document.getElementById("folioStatus").textContent));
    assert.match(await text("folioStatus"), /100\s?MB를 넘어 ZIP 하나로 만들 수 없습니다\(어림 120.*‘첨부 파일도 ZIP에 넣기’나 ‘연결된 그림 넣기’를 끄거나, 글의 체크를 줄여/);
    assert.equal(await page.locator("#folioZip").isDisabled(), false, "the buttons are released after a refusal");
    await page.locator("#folioFiles").uncheck();
    const small = await unzip();
    assert.equal(Object.keys(small).length, 11);
    await home();
    pass("the portfolio leaves nothing in browser storage, the ordinary ZIP or any request; a bundle over 100MB is refused with the way out, and works once originals are left out");

    // 100편 보드: 인쇄 묶음 수와 화면의 수가 같다.
    await page.setInputFiles("#dataFile", fixture("가상100.csv"));
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "100");
    await openFolio();
    const hundred = await text("folioSummary");
    const blocks = (await rows()).length;
    await print();
    doc = await printed();
    assert.equal(doc.students.length, blocks);
    assert.equal(doc.students.reduce((n, s) => n + s.titles.length, 0), 100);
    assert.match(hundred, /글 100편/);
    await afterPrint();

    // 가상의 공격 글(<img onerror>, <script>, SVG onload)이 들어 있었지만 실행되지 않았다.
    assert.equal(await page.evaluate(() => window.bad), undefined);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(external, []);
    await context.close();

    // 10) 휴대폰(390px, 터치 흉내): 가로 넘침 없음, 누를 곳 44px 이상, 입력 글자 16px.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const mp = await phone.newPage();
    mp.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    mp.on("pageerror", (e) => pageErrors.push(String(e)));
    await mp.addInitScript(fakePrint);
    await mp.goto(site + "index.html");
    await mp.waitForFunction(() => document.documentElement.dataset.appReady === "1");
    await mp.setInputFiles("#dataFile", fixture("가상포트폴리오.csv"));
    await mp.waitForFunction(() => document.getElementById("metricTotal").textContent === "9");
    await mp.locator("#folioDrawer > summary").tap();
    await mp.locator("#folioList li").first().waitFor();
    const layout = await mp.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const targets = [...document.querySelectorAll("#folioDrawer button, #folioDrawer select, #folioDrawer input[type=text], #folioDrawer .check-pill, #folioDrawer > summary")].filter((el) => el.offsetParent);
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        small: targets.filter((el) => box(el).height < 44).map((el) => el.id || el.className || el.tagName),
        count: targets.length,
        fonts: ["folioTitle", "folioBasis"].map((id) => getComputedStyle(document.getElementById(id)).fontSize),
        listFits: [...document.querySelectorAll("#folioList li, #folioList button")].every((el) => box(el).right <= innerWidth && box(el).left >= 0),
      };
    });
    assert(layout.overflow <= 0, "horizontal overflow " + layout.overflow);
    assert.deepEqual(layout.small, []);
    assert(layout.count >= 25);
    assert.deepEqual(layout.fonts, ["16px", "16px"]);
    assert.equal(layout.listFits, true);
    await mp.locator("#folioPrint").tap();
    await mp.waitForFunction(() => window.__printCalls === 1);
    assert.equal(await mp.locator("#printDoc .folio-student").count(), 7);
    assert.deepEqual(pageErrors, []);
    await phone.close();
    pass(`phone width 390px: no sideways scrolling, ${layout.count} touch targets all 44px or taller, 16px input text, the student list fits`);

    console.log(`\n${checks.length} checks passed (fictional names and posts, local origin, emulated touch, print dialog replaced by a counter)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
