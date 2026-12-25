// Developer-only regression checks (2026-12-18): 학생별 포트폴리오.
// What is checked: grouping posts per student (by the author column or by the checked roster), the print
// document (one student per page, real PDF page counts from headless Chromium), the per-student files and ZIP
// (paths, escaping, formula safety, pictures embedded as data only, originals copied byte for byte),
// that display options and name masking are followed, the work file round trip, the size limit,
// and that nothing is stored or sent. Added 2026-12-24: pictures go into the print document and the
// per-student files re-drawn (long side 1600px, no camera data), one student's action opens only that
// student's pictures and only once, attachment names come from the uploaded file, the row keeps the
// keyboard focus and shows a short result, and the size limit is judged before the files are built.
// Fictional names and posts only.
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
// 가상의 촬영 정보(EXIF: 기기 이름과 위치 칸)를 JPEG 맨 앞에 끼운다. 표식 글자가 결과물에 남는지로 따라갔는지를 가린다.
const CAMERA = "FICTIONAL-CAMERA-7731";
function withCameraData(jpeg) {
  const model = Buffer.from(CAMERA + "\0");
  const t = Buffer.alloc(200);
  t.write("II", 0);
  t.writeUInt16LE(42, 2);
  t.writeUInt32LE(8, 4);
  let o = 8;
  t.writeUInt16LE(2, o);
  o += 2;
  // 기기 이름(Model)
  t.writeUInt16LE(0x0110, o);
  t.writeUInt16LE(2, o + 2);
  t.writeUInt32LE(model.length, o + 4);
  t.writeUInt32LE(60, o + 8);
  o += 12;
  // 위치 정보 묶음(GPS IFD)의 자리
  t.writeUInt16LE(0x8825, o);
  t.writeUInt16LE(4, o + 2);
  t.writeUInt32LE(1, o + 4);
  t.writeUInt32LE(100, o + 8);
  model.copy(t, 60);
  o = 100;
  t.writeUInt16LE(2, o);
  o += 2;
  t.writeUInt16LE(1, o);
  t.writeUInt16LE(2, o + 2);
  t.writeUInt32LE(2, o + 4);
  t.write("N\0", o + 8);
  o += 12;
  t.writeUInt16LE(2, o);
  t.writeUInt16LE(5, o + 2);
  t.writeUInt32LE(3, o + 4);
  t.writeUInt32LE(140, o + 8);
  [37, 1, 33, 1, 5959, 100].forEach((v, i) => t.writeUInt32LE(v, 140 + i * 4));
  const body = Buffer.concat([Buffer.from("Exif\0\0"), t]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)]);
}
// 글모음 HTML 안에 담긴 그림들(바이트).
const embedded = (html) => [...html.toString("utf8").matchAll(/src="data:image\/[a-z]+;base64,([^"]+)"/g)].map((m) => Buffer.from(m[1], "base64"));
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
    // 그림의 임시 주소가 아직 살아 있는지. 앱의 보안 정책(connect-src 'self')이 fetch(blob:)을 막으므로 그림으로 열어 본다.
    const blobState = (url) =>
      page.evaluate((u) => {
        const img = new Image();
        img.src = u;
        return img.decode().then(() => "alive", () => "revoked");
      }, url);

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
        weight: [
          [true, true],
          [false, true],
          [false, false],
        ].map(([withFiles, withWord]) => m.folioWeight(model, { pictureSize: () => 300, fileSize: () => 500, withFiles, withWord })),
        weightPlain: m.folioWeight(plain, { pictureSize: () => 300, fileSize: () => 500 }),
        weightUnknown: m.folioWeight(model, { fileSize: () => 500 }),
        // 그림을 준비하는 섞은 순서와, 남은 그림 한 장의 크기를 낮춰 잡는 어림.
        orders: [0, 1, 2, 7, 40, 150].map((n) => m.sampleOrder(n)),
        orderAgain: m.sampleOrder(150),
        floors: [
          Array(9).fill(400000),
          Array(10).fill(400000),
          [...Array(9).fill(100000), 5000000],
          [300000, 500000, 400000, 350000, 450000, 300000, 500000, 400000, 350000, 450000],
          Array.from({ length: 40 }, (_, i) => [300000, 500000, 400000, 350000, 450000][i % 5]),
          [...Array(9).fill(400000), 0],
        ].map((sizes) => m.pictureFloor(sizes)),
        guess: m.FOLIO_GUESS,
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
    // 어림 크기는 실제로 쓰일 것만 센다. 다시 그린 그림(300바이트 1장)은 HTML에 3분의 4배(400)로, 워드 문서에 한 번(300) 들어간다.
    // 원본(500바이트)은 넣을 때만, 실제로 복사되는 수(학생 폴더마다 한 번씩 4개)만큼 센다.
    assert.deepEqual(unit.weight.map((w) => [w.pictures, w.originals]), [[700, 2000], [700, 0], [400, 0]]);
    assert.equal(unit.copied[0] * 500, unit.weight[0].originals, "the estimate counts the originals that are really copied");
    assert.equal(unit.weight[0].total - unit.weight[1].total, 2000, "originals are counted only when they are copied");
    const words = unit.weight[1].total - 700;
    assert(words > 0 && words < 2000, "the text share is small: " + words);
    // 그림을 넣지 않으면 그림 몫은 없고, 그 그림도 원본 첨부로 복사된다(5개).
    assert.deepEqual([unit.weightPlain.pictures, unit.weightPlain.originals, unit.copied[2]], [0, 2500, 5]);
    // 아직 다시 그리지 않아 크기를 모르는 그림은 0으로 센다(부른 쪽이 ‘이상’이라고 적는다).
    assert.deepEqual([unit.weightUnknown.pictures, unit.weightUnknown.originals], [0, 2000]);
    // 그림을 준비하는 순서: 빠짐없이 한 번씩이고, 같은 수에는 늘 같은 순서다. 차례대로가 아니라 섞여 있어,
    // 150장의 앞 10장이 앞쪽 학생에 몰리지 않고 다섯 구간 모두에서 나온다.
    for (const order of unit.orders) assert.deepEqual([...order].sort((a, b) => a - b), order.map((_, i) => i), "every picture once: " + order.length);
    assert.deepEqual(unit.orders[5], unit.orderAgain);
    assert.deepEqual([...new Set(unit.orders[5].slice(0, 10).map((i) => Math.floor(i / 30)))].sort(), [0, 1, 2, 3, 4]);
    // 남은 그림의 어림: 10장을 보기 전에는 모른다(0). 크기가 고르면 그 크기, 들쭉날쭉하면 평균보다 낮게,
    // 유난히 큰 그림이 하나 섞였으면 그 그림에 끌려 올라가지 않는다. 많이 볼수록 평균(400000)에 가까워진다.
    assert.deepEqual(unit.guess, { from: 10, margin: 1.1 });
    assert.deepEqual(unit.floors.slice(0, 3), [0, 400000, 0]);
    assert(unit.floors[3] > 300000 && unit.floors[3] < 340000, "ten uneven pictures: " + unit.floors[3]);
    assert(unit.floors[4] > unit.floors[3] && unit.floors[4] < 400000, "forty uneven pictures: " + unit.floors[4]);
    assert(unit.floors[5] < 250000, "a picture that could not be opened lowers the guess: " + unit.floors[5]);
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
      // 이름표가 ‘…글’로 끝나므로 ‘글 글 1편’이라고 적지 않는다(위 요약 줄과 같은 말).
      "작성자를 알 수 없는 글 1편",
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
    assert.equal(await blobState(blob), "alive");
    // 실제 PDF: 학생 묶음 하나가 한 쪽씩(가상 자료는 모두 한 쪽에 들어가는 길이다).
    const allPdf = pdfPages(await page.pdf({ format: "A4" }));
    assert.equal(allPdf, 7);
    await afterPrint();
    assert.equal(await page.locator("#printDoc *").count(), 0);
    assert.equal(await page.evaluate(() => document.getElementById("printDoc").className), "print-doc");
    assert.equal(await blobState(blob), "revoked");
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
    // 그림은 파일 안에 담기되 올린 원본이 아니라 다시 그린 그림이다. 같은 학생의 워드 문서에 든 그림과 같은 것이다.
    const kimPictures = embedded(kimHtml);
    assert.equal(kimPictures.length, 1, "the picture is carried inside the file");
    assert(kimHtml.includes('<img alt="그림일기.png" src="data:image/png;base64,') && !kimPictures[0].equals(PICTURE), "re-drawn, not the uploaded bytes");
    assert(kimPictures[0].equals(Buffer.from(fflate.unzipSync(new Uint8Array(zip["04_김하늘/김하늘_글모음.docx"]))["word/media/image1.png"])), "HTML and Word carry the same re-drawn picture");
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
    assert.deepEqual(await rows(), ["1 김하늘 글 3편 · 그림 1장", "2 이바다 글 2편 · 그림 1장 · 첨부 파일 2개", "3 박산 글 1편", "명단과 연결하지 못한 글 3편 · 첨부 파일 1개"]);
    assert.match(await text("folioBasisNote"), /대조 결과\(직접 정한 연결 포함\)대로 모읍니다. 이름이 같다는 것 말고 본인 여부를 확인한 것은 아닙니다/);
    // 제출 현황에서 작성자를 직접 연결하면 포트폴리오도 바로 따라간다.
    await page.locator("#rosterReview li", { hasText: "=SUM(1,1)" }).locator("select").selectOption({ label: "3 박산" });
    assert.deepEqual((await rows()).slice(2), ["3 박산 글 2편 · 첨부 파일 1개", "명단과 연결하지 못한 글 2편"]);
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
    // 안내는 이 묶음에서 실제로 크기를 줄여 주는 방법만 적는다(그림이 없는 묶음에 그림을 끄라고 하지 않는다).
    status = await text("folioStatus");
    assert.match(status, /100\s?MB를 넘어 ZIP 하나로 만들 수 없습니다\(어림 120\s?MB\)\. ‘첨부 파일도 ZIP에 넣기’를 끄면 원본 첨부 120\s?MB가 빠집니다\. 글의 체크를 줄여 나눠 받거나, 학생 목록의 ‘파일 받기’·‘워드 받기’로 한 명씩 받을 수도 있습니다\.$/);
    assert.doesNotMatch(status, /연결된 그림 넣기/);
    assert.equal(await page.locator("#folioZip").isDisabled(), false, "the buttons are released after a refusal");
    await page.locator("#folioFiles").uncheck();
    const small = await unzip();
    assert.equal(Object.keys(small).length, 11);
    await home();
    pass("the portfolio leaves nothing in browser storage, the ordinary ZIP or any request; a bundle over 100MB is refused with the way out, and works once originals are left out");

    // 10) 휴대폰 사진: 인쇄 문서와 학생별 파일에는 다시 그린 그림(긴 변 1600px)이 들어가고 촬영 정보는 따라가지 않는다.
    //     학생 한 명의 버튼은 그 학생의 그림만, 한 번만 연다. 첨부 이름은 올린 파일의 이름이다. 누른 줄에 포커스와 짧은 결과가 남는다.
    // 가상 사진(JPEG). rough: 점마다 달라지는 정도(0~255). 클수록 실제 사진처럼 잘 줄지 않는다.
    const photo = async (w, h, rough, seed) =>
      Buffer.from(
        await page.evaluate(
          async ([w, h, rough, seed]) => {
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            const dots = ctx.createImageData(w, h);
            let s = seed,
              i = 0;
            for (let y = 0; y < h; y++)
              for (let x = 0; x < w; x++) {
                s = (s * 1103515245 + 12345) & 0x7fffffff;
                const n = (s >> 8) % (rough + 1);
                dots.data[i++] = Math.min(255, ((x * 200) / w + n) | 0);
                dots.data[i++] = Math.min(255, ((y * 200) / h + n) | 0);
                dots.data[i++] = Math.min(255, 60 + n);
                dots.data[i++] = 255;
              }
            ctx.putImageData(dots, 0, 0);
            const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let out = "";
            for (let k = 0; k < bytes.length; k += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray(k, k + 0x8000));
            return btoa(out);
          },
          [w, h, rough, seed],
        ),
        "base64",
      );
    const PHOTO_A = withCameraData(await photo(3000, 2000, 24, 7));
    const PHOTO_B = withCameraData(await photo(2000, 3000, 24, 11));
    const REPORT = Buffer.from("%PDF-1.4 fictional report");
    assert(PHOTO_A.includes(CAMERA) && PHOTO_B.includes(CAMERA));
    // 첨부 칸이 주소로 적힌 내보내기 파일(빈칸은 %20, 한글은 퍼센트 글자, 뒤에 ?token=…). 올린 파일과는 이름으로 연결된다.
    const photoRows = [
      "제목,본문,작성자,첨부",
      "체험학습,가상 본문 하나,가온,photo-a.jpg",
      "관찰 보고서,가상 본문 둘,나래,https://files.example.com/u/1/report%20final.pdf?token=abc123",
      "나래의 사진,가상 본문 셋,나래,https://files.example.com/u/2/%EB%82%98%EB%9E%98%20%EC%82%AC%EC%A7%84.jpg?sig=zz",
      // 올린 파일이 없는 첨부 넷: 이름이 다른 것 하나, 주소는 다르지만 파일 이름이 같은 것 둘(휴대폰 사진은 image.jpg가 흔하다), 같은 주소를 한 번 더.
      '다솜의 글,가상 본문 넷,다솜,"https://files.example.com/u/3/%EB%AA%BB%20%EC%98%AC%EB%A6%B0%20%EA%B7%B8%EB%A6%BC.png?sig=1; https://files.example.com/u/1/image.jpg?sig=1; https://files.example.com/u/2/image.jpg?sig=2; https://files.example.com/u/2/image.jpg?sig=2"',
    ];
    await page.setInputFiles("#attachments", [
      { name: "photo-a.jpg", mimeType: "image/jpeg", buffer: PHOTO_A },
      { name: "나래 사진.jpg", mimeType: "image/jpeg", buffer: PHOTO_B },
      { name: "report final.pdf", mimeType: "application/pdf", buffer: REPORT },
    ]);
    await page.setInputFiles("#dataFile", { name: "photos.csv", mimeType: "text/csv", buffer: Buffer.from("\uFEFF" + photoRows.join("\n")) });
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "4");
    await openFolio();
    assert.deepEqual(await rows(), ["가온 글 1편 · 그림 1장", "나래 글 2편 · 그림 1장 · 첨부 파일 1개", "다솜 글 1편"]);
    // 그림을 여는 횟수, 워드 문서를 묶는 횟수, 상태 줄에 적힌 글을 센다.
    await page.evaluate(() => {
      window.__opened = 0;
      const open = window.createImageBitmap;
      window.createImageBitmap = function (...args) {
        window.__opened++;
        return open.apply(this, args);
      };
      window.__zipped = 0;
      const zipSync = window.fflate.zipSync;
      window.fflate.zipSync = (...args) => {
        window.__zipped++;
        return zipSync(...args);
      };
      // 인쇄 문서에 넣은 그림의 바이트를 읽을 수 있게 임시 주소와 그 내용을 짝지어 둔다(앱의 보안 정책이 fetch(blob:)을 막는다).
      window.__blobs = new Map();
      const createObjectURL = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        const url = createObjectURL(blob);
        window.__blobs.set(url, blob);
        return url;
      };
      window.__said = [];
      const status = document.getElementById("folioStatus");
      new MutationObserver(() => window.__said.push(status.textContent)).observe(status, { childList: true, characterData: true, subtree: true });
      // 요약 줄도 알림 영역이다. 글이 바뀌지 않았는데 다시 쓰이면 결과 문구에 이어 한 번 더 읽힐 수 있다.
      window.__summary = [];
      const summary = document.getElementById("folioSummary");
      new MutationObserver(() => window.__summary.push(summary.textContent)).observe(summary, { childList: true, characterData: true, subtree: true });
    });
    const opened = () => page.evaluate(() => window.__opened);
    const said = () => page.evaluate(() => window.__said.splice(0));
    const act = (label, what) => row(label).getByRole("button", { name: `${label}: ${what}` });
    // 지금 포커스가 있는 곳과, 그 줄에 적힌 짧은 결과.
    const focused = () => page.evaluate(() => document.activeElement.getAttribute("aria-label") || document.activeElement.tagName);
    const noteOf = (label) => row(label).locator(".folio-row-result").allTextContents();
    // 키보드로 누른다(포커스를 두고 Enter).
    const pressPrint = async (label) => {
      const before = await page.evaluate(() => window.__printCalls);
      await act(label, "인쇄").focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction((n) => window.__printCalls > n, before);
      await row(label).locator(".folio-row-result").waitFor();
    };
    const pressGrab = async (label, what) => {
      await act(label, what).focus();
      const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
      await page.waitForFunction(() => /다운로드가 시작되었습니다/.test(document.getElementById("folioStatus").textContent) && !document.body.classList.contains("is-busy"));
      await row(label).locator(".folio-row-result").waitFor();
      return fs.readFileSync(await download.path());
    };
    const printedPictures = () =>
      page.evaluate(async () => {
        const out = [];
        for (const img of document.querySelectorAll("#printDoc img")) {
          const bytes = new Uint8Array(await window.__blobs.get(img.src).arrayBuffer());
          let text = "";
          for (let k = 0; k < bytes.length; k += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(k, k + 0x8000));
          out.push({ alt: img.alt, width: img.naturalWidth, height: img.naturalHeight, size: bytes.length, text });
        }
        return out;
      });

    // 가온 한 명만 인쇄: 가온의 그림 1장만 열고(나래의 사진은 열지 않는다), 인쇄 문서에는 다시 그린 그림이 들어간다.
    await pressPrint("가온");
    assert.equal(await opened(), 1, "only this student's picture is opened");
    let shots = await printedPictures();
    assert.deepEqual(shots.map((p) => [p.alt, p.width, p.height]), [["photo-a.jpg", 1600, 1067]]);
    assert(shots[0].size < PHOTO_A.length / 2 && !shots[0].text.includes(CAMERA), "the print document carries the re-drawn picture, not the uploaded bytes");
    let heard = await said();
    assert(heard.includes("인쇄 문서를 만드는 중입니다… (그림 0/1)"), "a progress line while the picture is prepared: " + heard.join(" | "));
    assert.equal(heard.filter((t) => t.startsWith("🖨️")).length, 1, "the result is written to the live status line once");
    assert.equal(await focused(), "가온: 인쇄", "focus stays on the pressed button");
    assert.deepEqual(await noteOf("가온"), [" 🖨️ 인쇄 창을 열었습니다"]);
    assert.equal(await page.evaluate(() => !!document.querySelector(".folio-row-result").closest("[aria-live]")), false, "the short result is not announced a second time");
    const shot = await page.evaluate(() => document.querySelector("#printDoc img").src);
    assert.equal(await blobState(shot), "alive");
    // 실제 PDF(헤드리스 Chromium)에도 촬영 정보가 없고, 원본을 그대로 넣었을 때보다 훨씬 작다. PDF를 만들고 나면 인쇄가 끝난 것으로 본다.
    const photoPdf = await page.pdf({ format: "A4" });
    assert(!photoPdf.includes(CAMERA) && photoPdf.length < PHOTO_A.length / 2, "PDF " + photoPdf.length + " bytes for a photo of " + PHOTO_A.length);
    await afterPrint();
    assert.equal(await blobState(shot), "revoked", "the temporary address is released after printing");

    // 같은 학생의 파일·워드: 이미 그려 둔 그림을 쓰므로 다시 열지 않는다.
    const oneHtml = await pressGrab("가온", "파일 받기");
    assert.equal(await opened(), 1, "the picture is not opened a second time");
    assert.deepEqual(embedded(oneHtml).map((b) => [b.includes(CAMERA), b.subarray(0, 3).toString("hex")]), [[false, "ffd8ff"]]);
    assert.equal(await focused(), "가온: 파일 받기");
    assert.deepEqual(await noteOf("가온"), [" ✅ 받기 시작"]);
    heard = await said();
    assert.equal(heard.filter((t) => t.startsWith("✅")).length, 1);
    assert.doesNotMatch(heard.join("\n"), /저장했습니다|저장 완료|저장되었습니다/);
    const oneWord = fflate.unzipSync(new Uint8Array(await pressGrab("가온", "워드 받기")));
    assert.equal(await opened(), 1);
    assert.equal(await focused(), "가온: 워드 받기");
    assert(embedded(oneHtml)[0].equals(Buffer.from(oneWord["word/media/image1.jpeg"])), "HTML and Word carry the same re-drawn picture");
    // 다른 학생: 처음 여는 그림이 있으면 기다리는 까닭을 보여 준다. 앞 학생 줄의 결과는 지운다.
    await said();
    const naraeWord = fflate.unzipSync(new Uint8Array(await pressGrab("나래", "워드 받기")));
    assert.equal(await opened(), 2);
    heard = await said();
    assert(heard.includes("워드 문서를 만드는 중입니다… (그림 0/1)"), heard.join(" | "));
    assert.deepEqual([await noteOf("가온"), await noteOf("나래"), await focused()], [[], [" ✅ 받기 시작"], "나래: 워드 받기"]);
    // 학생 줄의 버튼을 네 번 누르는 동안 목록은 다시 그려졌지만, 글이 그대로인 요약 줄(알림 영역)은 다시 쓰이지 않았다.
    assert.deepEqual(await page.evaluate(() => window.__summary), [], "the unchanged summary is not announced again after a row action");
    assert(!Object.values(naraeWord).some((bytes) => Buffer.from(bytes).includes(CAMERA)));
    // ‘글 보기’는 전처럼 포커스를 ‘전체 보기로 돌아가기’ 쪽으로 옮긴다(목록을 다시 그리면서 포커스를 도로 가져오지 않는다).
    await act("나래", "글 보기").focus();
    await page.keyboard.press("Enter");
    await page.locator("#onlyPostsBar").waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), "onlyPostsClear");
    await page.locator("#onlyPostsClear").click();
    assert.deepEqual(await noteOf("나래"), [" ✅ 받기 시작"], "the result stays while nothing else was done");
    // 세로로 긴 사진도 긴 변을 1600에 맞춘다.
    await pressPrint("나래");
    shots = await printedPictures();
    assert.deepEqual(shots.map((p) => [p.alt, p.width, p.height]), [["나래 사진.jpg", 1067, 1600]]);
    // 인쇄 문서의 첨부 이름: 올린 파일이 있으면 그 파일의 이름.
    doc = await printed();
    assert.deepEqual(doc.students[0].files, ["첨부 파일: report final.pdf"]);
    await afterPrint();

    // 학생별 ZIP: 모든 글모음(HTML·워드)에 촬영 정보가 없고, 그림을 다시 열지 않는다.
    zip = await unzip();
    assert.equal(await opened(), 2, "the bundle reuses the pictures prepared before");
    assert.deepEqual(await noteOf("나래"), [], "a result on a row goes away when something else was done");
    assert.deepEqual(Object.keys(zip).filter((n) => !n.includes("글모음")), ["02_나래/첨부/P-0002_report final.pdf", "학생별_목록.csv", "읽어주세요.txt"]);
    assert(zip["02_나래/첨부/P-0002_report final.pdf"].equals(REPORT));
    assert(!Object.keys(zip).some((n) => /%|token|\?/.test(n)), Object.keys(zip).join("\n"));
    let pages = 0;
    for (const [name, bytes] of Object.entries(zip)) {
      if (name.endsWith(".html")) {
        pages++;
        for (const picture of embedded(bytes)) assert(!picture.includes(CAMERA) && !picture.equals(PHOTO_A) && !picture.equals(PHOTO_B), name + " carries camera data");
      } else if (name.endsWith(".docx")) {
        for (const [part, inner] of Object.entries(fflate.unzipSync(new Uint8Array(bytes)))) assert(!Buffer.from(inner).includes(CAMERA), `${name} ${part} carries camera data`);
      } else if (!name.includes("/첨부/")) assert(!bytes.includes(CAMERA), name);
    }
    assert.equal(pages, 3);
    assert(zip["01_가온/가온_글모음.html"].equals(oneHtml), "the single file equals the one in the bundle");
    const naraeHtml = zip["02_나래/나래_글모음.html"];
    assert.equal(embedded(naraeHtml).length, 1);
    // 원본을 그대로 담았다면 HTML이 원본의 3분의 4배였다. 다시 그린 그림이라 원본보다 훨씬 작다.
    assert(zip["01_가온/가온_글모음.html"].length < PHOTO_A.length / 2 && naraeHtml.length < PHOTO_B.length / 2, "the pages are much smaller than the uploaded photos");
    assert(naraeHtml.toString("utf8").includes('<img alt="나래 사진.jpg"') && naraeHtml.toString("utf8").includes("첨부 파일: report final.pdf"));
    const naraeTxt = zip["02_나래/나래_글모음.txt"].toString("utf8");
    assert(naraeTxt.includes("첨부 파일: report final.pdf") && naraeTxt.includes("그림: 나래 사진.jpg") && !/%20|token|sig=/.test(naraeTxt), naraeTxt);
    // 올린 파일이 없는 주소는 읽을 수 있는 이름으로 적는다. 주소가 다른 두 첨부는 적을 이름이 같아도 하나로 줄이지 않고 몇 개인지 적는다
    // (올리지 못한 첨부가 실제보다 적어 보이지 않게). 같은 주소를 두 번 적은 것은 하나로 센다.
    const LOST = "첨부 파일: 못 올린 그림.png (올린 파일 없음), image.jpg 2개 (올린 파일 없음)";
    assert(zip["03_다솜/다솜_글모음.txt"].toString("utf8").includes(LOST + "\n"), zip["03_다솜/다솜_글모음.txt"].toString("utf8"));
    assert(zip["03_다솜/다솜_글모음.html"].toString("utf8").includes(`<p class="files">${LOST}</p>`));
    assert(fflate.strFromU8(fflate.unzipSync(new Uint8Array(zip["03_다솜/다솜_글모음.docx"]))["word/document.xml"]).includes(LOST));
    let readme = zip["읽어주세요.txt"].toString("utf8");
    assert.match(readme, /글모음\(HTML·워드\)에 넣은 그림은 앱이 긴 변 1600픽셀 이하로 다시 그린 것입니다\. 사진 파일 속 촬영 정보\(찍은 위치·기기 등\)는 따라오지 않습니다/);
    assert.match(readme, /‘첨부’ 폴더의 원본 파일에는 파일 속 정보가 그대로 남아 있습니다\. 사진이라면 찍은 위치·기기 같은 촬영 정보가 들어 있을 수 있으니, 보내기 전에 확인하세요/);
    // 따로 연 브라우저에서: 다시 그린 크기로 보인다.
    const viewer = await browser.newContext();
    const view = await viewer.newPage();
    fs.writeFileSync(path.join(tmp, "narae.html"), naraeHtml);
    await view.goto("file://" + path.join(tmp, "narae.html"));
    assert.deepEqual(await view.evaluate(() => [...document.images].map((i) => [i.naturalWidth, i.naturalHeight])), [[1067, 1600]]);
    await viewer.close();
    // 그림을 넣지 않고 첨부만 넣으면 올린 사진이 ‘첨부’ 폴더에 그대로 들어간다. 그 파일에는 촬영 정보가 남아 있고 안내문이 그렇게 적는다.
    await page.locator("#folioImages").uncheck();
    // 수가 달라지면 요약 줄은 전처럼 바뀐다(한 번).
    assert.deepEqual(await page.evaluate(() => window.__summary.splice(0)), ["학생 3명 · 글 4편 · 첨부 파일 3개"]);
    zip = await unzip();
    assert(zip["01_가온/첨부/P-0001_photo-a.jpg"].equals(PHOTO_A) && zip["02_나래/첨부/P-0003_나래 사진.jpg"].equals(PHOTO_B), "originals are copied as uploaded");
    assert(zip["01_가온/첨부/P-0001_photo-a.jpg"].includes(CAMERA));
    readme = zip["읽어주세요.txt"].toString("utf8");
    assert.match(readme, /‘첨부’ 폴더의 원본 파일에는 파일 속 정보가 그대로 남아 있습니다/);
    assert.doesNotMatch(readme, /다시 그린 것입니다/, "nothing is said about re-drawn pictures when none was put in");
    // 원본도 넣지 않으면 그 말도 하지 않는다.
    await page.locator("#folioFiles").uncheck();
    zip = await unzip();
    assert.doesNotMatch(zip["읽어주세요.txt"].toString("utf8"), /촬영 정보/);
    assert(!Object.values(zip).some((bytes) => bytes.includes(CAMERA)));
    await page.locator("#folioImages").check();
    await page.locator("#folioFiles").check();
    // 전체 인쇄에도 다시 그린 그림만 들어간다.
    await print();
    shots = await printedPictures();
    assert.deepEqual(shots.map((p) => [p.alt, Math.max(p.width, p.height), p.text.includes(CAMERA)]), [["photo-a.jpg", 1600, false], ["나래 사진.jpg", 1600, false]]);
    assert.equal(await opened(), 2);
    assert.deepEqual((await printed()).students[2].files, [LOST]);
    await afterPrint();
    // 같은 자료를 보통 인쇄(글모음)로 내도 첨부 이름이 같은 규칙으로 적힌다:
    // 올린 파일이 있으면 그 파일 이름, 없으면 주소를 읽을 수 있게 푼 이름. 주소의 퍼센트 글자와 ‘?token=…’ 꼬리는 적지 않는다.
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    const plainAttach = await page.evaluate(() =>
      [...document.querySelectorAll("#printDoc article")].map((a) => [a.querySelector("h2").textContent, [...a.querySelectorAll("p.print-meta")].map((p) => p.textContent).filter((t) => t.startsWith("첨부: "))]),
    );
    await afterPrint();
    assert.deepEqual(plainAttach, [
      ["체험학습", ["첨부: photo-a.jpg"]],
      ["관찰 보고서", ["첨부: report final.pdf"]],
      ["나래의 사진", ["첨부: 나래 사진.jpg"]],
      // 보통 인쇄는 전처럼 첨부 기록마다 하나씩 적는다(같은 주소를 두 번 적은 것도 두 번).
      ["다솜의 글", ["첨부: 못 올린 그림.png, image.jpg, image.jpg, image.jpg"]],
    ]);
    // 글모음 워드도 같은 뼈대(printModel)를 쓴다.
    const plainModel = await page.evaluate(async (v) => (await import(`./assets/js/ui-save.js?v=${v}`)).printModel().pieces.map((p) => p.attach), version);
    assert.deepEqual(plainModel, plainAttach.map(([, lines]) => lines[0]));
    assert(!/%|token|sig=|\?/.test(plainModel.join("\n")), plainModel.join("\n"));
    // 첨부 이름을 정하는 규칙(화면 없이).
    const named = await page.evaluate(async (v) => {
      const { attachmentName } = await import(`./assets/js/ui-print.js?v=${v}`);
      const ref = (reference) => ({ reference, originalName: reference.split("/").at(-1) });
      return [
        attachmentName(ref("https://files.example.com/u/1/report%20final.pdf?token=abc123"), { path: "받은 파일/report final.pdf" }),
        attachmentName(ref("https://files.example.com/u/1/report%20final.pdf?token=abc123"), null),
        attachmentName(ref("사진/내그림.png"), null),
        attachmentName(ref("https://example.com/view/abc?id=7"), null),
        attachmentName(ref("https://example.com/%E0%A4%A.png"), null),
        attachmentName(ref("https://example.com/a%0Ab.png?x=" + "y".repeat(300)), null),
        attachmentName({ reference: "", originalName: "" }, null),
        attachmentName(ref("x"), { name: "예시.png" }),
      ];
    }, version);
    assert.deepEqual(named, ["report final.pdf", "report final.pdf", "내그림.png", "example.com/view/abc?id=7", "%E0%A4%A.png", "a b.png", "이름 없는 첨부", "예시.png"]);
    // 그림을 다시 그릴 수 없는 아주 오래된 브라우저(흉내): 올린 원본을 글모음에 그대로 담지 않고 첨부 파일로 적으며, 그렇게 했다고 알린다.
    const oldPage = await context.newPage();
    oldPage.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    oldPage.on("pageerror", (e) => pageErrors.push(String(e)));
    await oldPage.addInitScript(fakePrint);
    await oldPage.addInitScript(() => {
      window.createImageBitmap = undefined;
    });
    await oldPage.goto(site + "index.html");
    await oldPage.waitForFunction(() => document.documentElement.dataset.appReady === "1");
    await oldPage.setInputFiles("#attachments", { name: "photo-a.jpg", mimeType: "image/jpeg", buffer: PHOTO_A });
    await oldPage.setInputFiles("#dataFile", { name: "photos.csv", mimeType: "text/csv", buffer: Buffer.from("\uFEFF" + photoRows.slice(0, 2).join("\n")) });
    await oldPage.waitForFunction(() => document.getElementById("metricTotal").textContent === "1");
    await oldPage.locator("#folioDrawer > summary").click();
    await oldPage.locator("#folioList li").first().waitFor();
    const oldGrab = async (locator) => {
      const [download] = await Promise.all([oldPage.waitForEvent("download"), locator.click()]);
      return fs.readFileSync(await download.path());
    };
    const oldHtml = await oldGrab(oldPage.getByRole("button", { name: "가온: 파일 받기" }));
    assert(!oldHtml.includes("<img") && !oldHtml.includes(CAMERA) && oldHtml.includes("첨부 파일: photo-a.jpg"), "the uploaded bytes are never embedded as they are");
    assert.match(await oldPage.locator("#folioStatus").textContent(), /\(글 1편, 그림 0장 포함\).*이 브라우저에서는 그림을 다시 그릴 수 없어, 그림 1장은 글모음에 넣지 못하고 첨부 파일로 적었습니다\./);
    const oldZip = fflate.unzipSync(new Uint8Array(await oldGrab(oldPage.locator("#folioZip"))));
    assert(Buffer.from(oldZip["01_가온/첨부/P-0001_photo-a.jpg"]).equals(PHOTO_A), "the original goes to the 첨부 folder instead");
    assert(!Buffer.from(oldZip["01_가온/가온_글모음.html"]).includes(CAMERA));
    const oldReadme = fflate.strFromU8(oldZip["읽어주세요.txt"]);
    assert(/그림 0장 · 원본 첨부 파일 1개/.test(oldReadme) && !/다시 그린 것입니다/.test(oldReadme) && /‘첨부’ 폴더의 원본 파일에는 파일 속 정보가 그대로 남아 있습니다/.test(oldReadme), oldReadme);
    // 인쇄는 전처럼 된다(인쇄 문서는 파일로 건네지지 않는다).
    await oldPage.getByRole("button", { name: "가온: 인쇄" }).click();
    await oldPage.waitForFunction(() => window.__printCalls === 1);
    assert.equal(await oldPage.locator("#printDoc img").count(), 1);
    await oldPage.close();
    await home();
    pass("phone photos: print and per-student files carry re-drawn pictures (long side 1600px, no camera data, originals only in 첨부 and said so); one student's buttons open only that student's picture, once, with a progress line; names come from the uploaded file; focus and a short result stay on the pressed row; a browser that cannot re-draw lists the picture as an attachment instead of embedding the original");

    // 11) 100MB 한도는 무거운 일을 하기 전에, 실제로 쓰일 크기(HTML 3분의 4배 + 워드 문서 몫)로 가린다.
    //     이미 1600px 이하인 거친 그림 한 장을 여러 학생의 글에 연결한다. HTML 몫만으로는 한도 안이지만 워드 몫을 더하면 넘는 크기다.
    const ROUGH = await photo(1600, 1200, 255, 3);
    const classSize = Math.floor((70 * 1024 * 1024) / ROUGH.length);
    assert(classSize >= 10 && classSize <= 90, "class size " + classSize);
    assert(Math.ceil((ROUGH.length * 4) / 3) * classSize < 100 * 1024 * 1024, "the pages alone would fit");
    const roughRows = ["제목,본문,작성자,첨부", ...Array.from({ length: classSize }, (_, i) => `글${i + 1},가상 본문,학생${String(i + 1).padStart(2, "0")},rough.jpg`)];
    await page.setInputFiles("#attachments", { name: "rough.jpg", mimeType: "image/jpeg", buffer: ROUGH });
    await page.setInputFiles("#dataFile", { name: "rough.csv", mimeType: "text/csv", buffer: Buffer.from("\uFEFF" + roughRows.join("\n")) });
    await page.waitForFunction((n) => document.getElementById("metricTotal").textContent === n, String(classSize));
    await openFolio();
    await page.evaluate(() => {
      window.__zipped = 0;
      window.__opened = 0;
    });
    await page.click("#folioZip");
    await page.waitForFunction(() => /넘어 ZIP 하나로 만들 수 없습니다/.test(document.getElementById("folioStatus").textContent));
    assert.deepEqual(await page.evaluate(() => [window.__zipped, window.__opened]), [0, 1], "refused before any Word file is built, after opening the one picture");
    status = await text("folioStatus");
    // 원본 첨부가 없는 묶음이므로 ‘첨부 파일도 ZIP에 넣기’만 끄라는 말은 하지 않는다. 그림을 빼는 방법과 한 명씩 받는 방법을 적는다.
    assert.match(status, /100\s?MB를 넘어 ZIP 하나로 만들 수 없습니다\(어림 1\d\d\s?MB\)\. 그림을 빼려면 ‘연결된 그림 넣기’와 ‘첨부 파일도 ZIP에 넣기’를 함께 꺼 주세요\(그림 넣기만 끄면 그림 원본이 ‘첨부’ 폴더에 들어갑니다\)\. 글의 체크를 줄여 나눠 받거나, 학생 목록의 ‘파일 받기’·‘워드 받기’로 한 명씩 받을 수도 있습니다\.$/);
    assert.doesNotMatch(status, /원본 첨부 \d/);
    assert.equal(await page.locator("#folioZip").isDisabled(), false);
    // 원본 첨부를 이미 끈 상태라면 그림 넣기만 끄면 된다고 적는다.
    await page.locator("#folioFiles").uncheck();
    await page.click("#folioZip");
    await page.waitForFunction(() => /‘연결된 그림 넣기’를 끄면 그림이 빠집니다\./.test(document.getElementById("folioStatus").textContent));
    assert.equal(await page.evaluate(() => window.__zipped), 0);
    // 안내대로 하면 된다: 한 명씩 받기, 그림을 빼고 받기.
    const oneOfMany = await grab(act("학생01", "파일 받기"));
    assert.equal(embedded(oneOfMany).length, 1);
    await page.locator("#folioImages").uncheck();
    zip = await unzip();
    assert.equal(Object.keys(zip).filter((n) => n.endsWith(".html")).length, classSize);
    assert(!Object.keys(zip).some((n) => n.includes("/첨부/")) && !zip["01_학생01/학생01_글모음.html"].includes("<img"));
    await home();

    // 사진이 아주 많은 묶음: 다 그려 봐야 크기를 아는 그림을 끝까지 열지 않는다. 섞은 순서로 10장을 그려 보고,
    // 남은 그림을 낮춰 잡아도 한도를 넉넉히 넘으면 거기서 멈추고 ‘넘는다’가 아니라 ‘넘을 것으로 보인다’고 알린다.
    // 가상 사진 40장을 학생 여럿이 나눠 쓴다(전체 어림 150MB쯤). 10장까지 실제로 그린 몫만으로는 한도의 절반도 안 된다.
    const SMALL = await photo(800, 600, 255, 5);
    const perUse = (SMALL.length * 7) / 3;
    const sharing = Math.ceil((150 * 1024 * 1024) / (40 * perUse));
    assert(sharing >= 2 && sharing <= 12 && 10 * sharing * perUse < 60 * 1024 * 1024, `sharing ${sharing}, picture ${SMALL.length} bytes`);
    const two = (n) => String(n).padStart(2, "0");
    const manyRows = ["제목,본문,작성자,첨부"];
    for (let i = 0; i < 40; i++) for (let k = 0; k < sharing; k++) manyRows.push(`글,가상 본문,학생${two(i + 1)}-${k + 1},many-${two(i + 1)}.jpg`);
    // 같은 그림이지만 파일마다 끝에 한 바이트를 달리 붙여 서로 다른 파일로 둔다(그림 뒤의 바이트는 그릴 때 무시된다).
    const manyFiles = Array.from({ length: 40 }, (_, i) => ({ name: `many-${two(i + 1)}.jpg`, mimeType: "image/jpeg", buffer: Buffer.concat([SMALL, Buffer.from([i])]) }));
    await page.setInputFiles("#attachments", manyFiles);
    await page.setInputFiles("#dataFile", { name: "many.csv", mimeType: "text/csv", buffer: Buffer.from("\uFEFF" + manyRows.join("\n")) });
    await page.waitForFunction((n) => document.getElementById("metricTotal").textContent === n, String(40 * sharing));
    await openFolio();
    assert.match(await text("folioSummary"), new RegExp(`^학생 ${40 * sharing}명 · 글 ${40 * sharing}편 · 그림 ${40 * sharing}장$`));
    await page.evaluate(() => {
      window.__zipped = 0;
      window.__opened = 0;
    });
    await page.click("#folioZip");
    await page.waitForFunction(() => /넘을 것으로 보여|넘어 ZIP 하나로/.test(document.getElementById("folioStatus").textContent));
    status = await text("folioStatus");
    assert.match(status, /^학생별 묶음이 100\s?MB를 넘을 것으로 보여 남은 그림을 열지 않고 멈췄습니다\(그림 40장 가운데 10장을 다시 그려 보고 낮춰 잡은 어림 1\d\d\s?MB\)\. 그림을 빼려면 ‘연결된 그림 넣기’와 ‘첨부 파일도 ZIP에 넣기’를 함께 꺼 주세요/);
    assert.match(status, /한 명씩 받을 수도 있습니다\.$/);
    assert.deepEqual(await page.evaluate(() => [window.__opened, window.__zipped]), [10, 0], "stopped after ten of forty pictures, before any Word file");
    assert.equal(await page.locator("#folioZip").isDisabled(), false);
    // 다시 눌러도 이미 그려 본 그림으로 바로 알린다(그림을 더 열지 않는다).
    await page.evaluate(() => document.getElementById("folioStatus").replaceChildren());
    await page.click("#folioZip");
    await page.waitForFunction(() => /넘을 것으로 보여/.test(document.getElementById("folioStatus").textContent));
    assert.equal(await page.evaluate(() => window.__opened), 10);
    // 안내대로 한 명씩 받는 것은 된다.
    assert.equal(embedded(await grab(act("학생01-1", "파일 받기"))).length, 1);
    await home();

    // 미리 멈추는 어림이 될 묶음을 잘못 거절하지 않는다. 앞 번호 학생 10명만 큰 사진을 올리고, 나머지 30장은 아주 작은 그림을
    // 학생 다섯 명씩이 함께 쓴 반: 차례대로 앞의 10장만 보고 어림하면 한도를 넘는다고 잘못 볼 묶음이지만 실제로는 넉넉히 들어간다.
    const tinyShare = Math.ceil((140 * 1024 * 1024) / (30 * perUse));
    const mixedRows = ["제목,본문,작성자,첨부"];
    for (let i = 0; i < 10; i++) mixedRows.push(`글,가상 본문,가온${two(i + 1)},many-${two(i + 1)}.jpg`);
    for (let i = 0; i < 30; i++) for (let k = 0; k < tinyShare; k++) mixedRows.push(`글,가상 본문,나래${two(i + 1)}-${two(k + 1)},tiny-${two(i + 1)}.png`);
    await page.setInputFiles("#attachments", [
      ...manyFiles.slice(0, 10),
      ...Array.from({ length: 30 }, (_, i) => ({ name: `tiny-${two(i + 1)}.png`, mimeType: "image/png", buffer: png(40, 30, [100 + i, 150, 200]) })),
    ]);
    await page.setInputFiles("#dataFile", { name: "mixed.csv", mimeType: "text/csv", buffer: Buffer.from("\uFEFF" + mixedRows.join("\n")) });
    await page.waitForFunction((n) => document.getElementById("metricTotal").textContent === n, String(10 + 30 * tinyShare));
    await openFolio();
    // 큰 사진을 올린 학생들이 목록의 맨 앞이다(그림을 차례대로 열었다면 앞의 10장이 모두 큰 사진).
    assert.deepEqual((await rows()).slice(0, 11), [...Array.from({ length: 10 }, (_, i) => `가온${two(i + 1)} 글 1편 · 그림 1장`), "나래01-01 글 1편 · 그림 1장"]);
    await page.evaluate(() => {
      window.__opened = 0;
    });
    zip = await unzip();
    assert.equal(await page.evaluate(() => window.__opened), 40, "every picture was prepared");
    assert.equal(Object.keys(zip).filter((n) => n.endsWith(".html")).length, 10 + 30 * tinyShare);
    assert.equal(embedded(zip["001_가온01/가온01_글모음.html"]).length, 1);
    await home();
    pass(`size limit: a bundle whose pages alone would fit (${classSize} students sharing one rough picture) is refused before any Word file is built because the Word share is counted; the advice names only what helps, and following it works; with many pictures the refusal comes after a sample of ten (said as a guess), and a class whose first ten pictures are the only big ones is not refused`);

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

    // 12) 휴대폰(390px, 터치 흉내): 가로 넘침 없음, 누를 곳 44px 이상, 입력 글자 16px.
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
