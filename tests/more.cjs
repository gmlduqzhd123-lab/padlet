// Developer-only regression checks (2026-12-16): column recognition and notice, re-mapping from the
// result screen, URL attachments, empty files, comments option, editing the organised text,
// sort order in exports, partial list rendering, lazy worker loading, and first-screen layout.
// (2026-12-24) Copy buttons with a real clipboard (permission granted to the test browser) and with a
// simulated blocked clipboard, install note vs. offline footer, button wording, attachment output paths.
// Fictional data only. Local temporary HTTP origin; not a real Padlet export file and not a real device.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
const {
  chromium,
  launchOptions,
  openDrawer,
  openSaveOptions,
} = require("./helpers.cjs");
const root = path.resolve(__dirname, "..");
const fflate = require("../assets/vendor/fflate-0.8.2.js");
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(req.url.split("?")[0]).replace(
    /^\/repo\//,
    "",
  );
  const file = path.resolve(root, name || "index.html");
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (error, bytes) => {
    if (error) return res.writeHead(404).end();
    res.writeHead(200, {
      "Content-Type": mime[path.extname(file)] || "application/octet-stream",
    });
    res.end(bytes);
  });
});
const csvFile = (name, rows) => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.from(
    "﻿" +
      rows
        .map((row) =>
          row.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(","),
        )
        .join("\r\n"),
  ),
});
// 실제 패들렛 내보내기 열 이름이 아니라, 앱이 모르는 이름을 섞은 가상 열 이름이다.
const ATTACH_URL = "https://files.example.invalid/a/b/photo%20one.jpg";
const variantRows = [
  ["섹션", "제목", "본문", "첨부 파일", "작성자", "언제 썼나", "업데이트 날짜", "댓글"],
  ["가상 1모둠", "나 가상 글", "가상 본문 하나", ATTACH_URL, "가상 학생A", "2026-03-02", "2026-03-05", "가상 댓글 하나"],
  ["가상 1모둠", "다 가상 글", "가상 본문 둘", "memo.txt", "가상 학생B", "2026-03-01", "", ""],
  ["가상 2모둠", "가 가상 글", "가상 본문 셋", "", "가상 학생A", "2026-03-03", "", ""],
];
const idle = (page) =>
  page.waitForFunction(() => !document.body.classList.contains("is-busy"));
const metric = async (page, id) =>
  Number(await page.locator("#" + id).textContent());

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch(launchOptions);
  const checks = [];
  const pass = (name) => {
    checks.push(name);
    console.log("PASS " + name);
  };
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
      acceptDownloads: true,
    });
    page.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    const base = `http://127.0.0.1:${server.address().port}/repo/index.html`;
    const origin = new URL(base).origin;
    const errors = [],
      external = [],
      requested = [],
      dialogs = [];
    let dialogAnswer = "accept";
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        !/inline event handler violates[\s\S]*has been blocked/.test(
          message.text(),
        )
      )
        errors.push(message.text());
    });
    page.on("request", (request) => {
      requested.push(request.url());
      if (new URL(request.url()).origin !== origin)
        external.push(request.url());
    });
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.message());
      dialogAnswer === "accept" ? dialog.accept() : dialog.dismiss();
    });
    const zipOf = async () => {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.locator("#saveZip").click(),
      ]);
      const files = fflate.unzipSync(
        new Uint8Array(fs.readFileSync(await download.path())),
      );
      return {
        names: Object.keys(files),
        text: (name) => fflate.strFromU8(files[name]),
      };
    };
    const importData = async (file, count) => {
      await page.locator("#dataFile").setInputFiles(file);
      await page.waitForFunction(
        (n) =>
          !document.getElementById("resultScreen").hidden &&
          document.getElementById("metricTotal").textContent === String(n),
        count,
      );
      await idle(page);
    };

    // 1: 엑셀 라이브러리는 파일을 읽을 때까지 불러오지 않는다.
    await page.goto(base);
    await page.waitForLoadState("networkidle");
    assert(!requested.some((u) => /xlsx|import-worker/.test(u)));
    assert.equal(
      await page.locator("#skipLink").getAttribute("href"),
      "#import",
    );
    assert.equal(await page.locator("#dataFile").isDisabled(), false);
    await importData(csvFile("more.csv", variantRows), 3);
    assert(requested.some((u) => /assets\/vendor\/xlsx-/.test(u)));
    pass("xlsx library and worker load only when a file is read");

    // 2: 띄어 쓴 열 이름을 알아보고, 못 알아본 열과 빠진 정보를 알려 준다.
    const note = await page.locator("#importNote").textContent();
    assert.match(note, /작성일 열을 찾지 못해/);
    assert.match(note, /쓰지 않은 열: 언제 썼나, 업데이트 날짜/);
    assert(!/첨부/.test(note.split("쓰지 않은 열")[0]));
    assert.equal(await metric(page, "metricUnresolved"), 2);
    assert.match(
      await page.locator("#resultHeadline").textContent(),
      /첨부 2개는 확인이 필요합니다/,
    );
    assert.equal(
      await page.locator("#skipLink").getAttribute("href"),
      "#materials",
    );
    assert.equal(await page.locator(".reset-btn:visible").count(), 1);
    pass("spaced column names are recognised; unused columns and missing fields are announced");

    // 3: 주소로 적힌 첨부는 눌러서 여는 링크와 다음 행동 안내가 나온다. 앱은 그 주소로 요청하지 않는다.
    await page.locator(".post button", { hasText: "나 가상 글" }).click();
    const link = page.locator("#detail .attachment a.detail-source-link");
    assert.equal(await link.getAttribute("href"), ATTACH_URL);
    assert.equal(await link.getAttribute("target"), "_blank");
    assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
    assert.match(
      await page.locator("#detail .attach-help").textContent(),
      /새 탭에서 열어 파일을 내려받은 뒤/,
    );
    assert.equal(await page.locator("#detail .attachment select").count(), 0);
    assert.deepEqual(external, []);
    pass("URL attachment shows a user-clicked link and next step; no request is sent to it");

    // 4: 나중에 올린 파일은 주소의 파일 이름으로 자동 연결되고, 열 연결을 다시 적용해도 남는다.
    await page.locator("#supplementalFiles").setInputFiles({
      name: "photo one.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("fictional image bytes"),
    });
    await idle(page);
    assert.equal(await metric(page, "metricAssets"), 1);
    await page.locator("#exportName").fill("내가 정한 이름");
    await page.locator("#openMapping").click();
    assert(await page.locator("#mappingDialog").evaluate((d) => d.open));
    const dateIndex = variantRows[0].indexOf("언제 썼나");
    await page.locator("#map-date").selectOption(String(dateIndex));
    await page.locator("#importButton").click();
    await page.waitForFunction(
      () => !document.getElementById("mappingDialog").open,
    );
    await idle(page);
    assert.deepEqual(dialogs, []);
    assert.equal(await metric(page, "metricAssets"), 1);
    assert.equal(await page.locator("#exportName").inputValue(), "내가 정한 이름");
    assert(!/작성일 열을 찾지 못해/.test(await page.locator("#importNote").textContent()));
    await page.locator(".post button", { hasText: "나 가상 글" }).click();
    assert.match(await page.locator("#detail pre").first().textContent(), /작성일: 2026-03-02/);
    // 손으로 해 둔 작업이 있으면 먼저 묻고, 취소하면 그대로 둔다.
    await page.locator(".post input").first().uncheck();
    assert.equal(await metric(page, "metricSelected"), 2);
    dialogAnswer = "dismiss";
    await page.locator("#openMapping").click();
    await page.locator("#importButton").click();
    assert.equal(dialogs.length, 1);
    assert.equal(await metric(page, "metricSelected"), 2);
    await page.locator("#mappingDialog .install-close").click();
    dialogAnswer = "accept";
    await page.locator(".post input").first().check();
    pass("re-mapping from the result screen keeps added files and export name; asks before discarding user work");

    // 5: 댓글은 기본 제외이고, 켰을 때만 문서와 원문데이터.json에 들어간다.
    assert(await page.locator("#showCommentsPill").isVisible());
    assert.equal(await page.locator("#showComments").isChecked(), false);
    let out = await zipOf();
    assert(!out.text("02_줄글정리/전체_글모음.txt").includes("가상 댓글 하나"));
    assert(!out.text("01_원문/원문데이터.json").includes("가상 댓글 하나"));
    await page.locator("#showComments").check();
    out = await zipOf();
    assert.match(out.text("02_줄글정리/전체_글모음.txt"), /댓글:\n가상 댓글 하나/);
    assert(out.text("01_원문/원문데이터.json").includes("가상 댓글 하나"));
    assert.match(out.text("00_안내와목록/읽어주세요.txt"), /댓글: 사용자가 선택해/);
    await page.locator("#showComments").uncheck();
    pass("comments are excluded by default and included only when chosen");

    // 6: 고른 순서가 글모음에 반영되고, 원문데이터.json은 원본 순서를 유지한다.
    await page.locator("#sortOrder").selectOption("title");
    out = await zipOf();
    const all = out.text("02_줄글정리/전체_글모음.txt");
    assert(
      all.indexOf("가 가상 글") < all.indexOf("나 가상 글") &&
        all.indexOf("나 가상 글") < all.indexOf("다 가상 글"),
    );
    assert.deepEqual(
      JSON.parse(out.text("01_원문/원문데이터.json")).posts.map(
        (p) => p.titleOriginal,
      ),
      ["나 가상 글", "다 가상 글", "가 가상 글"],
    );
    assert.match(out.text("00_안내와목록/읽어주세요.txt"), /글모음 순서: .*제목순/);
    await page.locator("#sortOrder").selectOption("");
    pass("chosen sort order is used in the combined documents; JSON keeps source order");

    // 7: 정리본을 고치면 정리본 쪽에만 반영되고 원문은 그대로다. 다시 열어도 고친 글이 남는다.
    await page.locator(".post button", { hasText: "다 가상 글" }).click();
    await page.locator("#detail .edit-pill").click();
    await page
      .locator("#detail .organized-editor textarea")
      .fill("고친 가상 본문 둘\n\n\n\n둘째 줄");
    // 고치는 중에 옵션을 바꿔 화면이 다시 그려져도 입력하던 글은 남는다.
    await page.locator("#showDate").uncheck();
    assert.match(
      await page.locator("#detail .organized-editor textarea").inputValue(),
      /^고친 가상 본문 둘/,
    );
    await page.locator("#showDate").check();
    await page.locator("#detail .organized-editor .primary-btn").click();
    assert.match(await page.locator("#detail pre").first().textContent(), /고친 가상 본문 둘\n\n둘째 줄/);
    assert(await page.locator("#detail .edited-note").isVisible());
    out = await zipOf();
    const editedName = out.names.find(
      (n) => n.startsWith("02_줄글정리/게시물별/") && n.includes("다 가상 글"),
    );
    assert.match(out.text(editedName), /정리본: 사용자가 직접 고침/);
    assert.match(out.text(editedName), /고친 가상 본문 둘/);
    assert.equal(
      out.text(
        out.names.find(
          (n) => n.startsWith("01_원문/게시물별/") && n.includes("다 가상 글"),
        ),
      ),
      "가상 본문 둘",
    );
    assert.match(out.text("00_안내와목록/읽어주세요.txt"), /직접 고친 정리본: 게시물 1건/);
    const json = out.text("01_원문/원문데이터.json");
    assert.equal(
      JSON.parse(json).posts.find((p) => p.titleOriginal === "다 가상 글")
        .bodyOriginal,
      "가상 본문 둘",
    );
    await page.locator(".reset-btn:visible").click();
    await importData(
      { name: "reopen.json", mimeType: "application/json", buffer: Buffer.from(json) },
      3,
    );
    await page.locator(".post button", { hasText: "다 가상 글" }).click();
    assert.match(await page.locator("#detail pre").first().textContent(), /고친 가상 본문 둘/);
    assert(await page.locator("#detail .edited-note").isVisible());
    await page.locator("#detail .edit-pill").click();
    await page
      .locator("#detail .organized-editor button", { hasText: "처음 정리본으로 되돌리기" })
      .click();
    assert.match(await page.locator("#detail pre").first().textContent(), /가상 본문 둘$/);
    assert.equal(await page.locator("#detail .edited-note").count(), 0);
    pass("editing changes only the organised text, survives JSON reopen, and can be reverted");

    // 8: 게시물이 없는 파일은 성공으로 표시하지 않는다.
    await page.locator(".reset-btn:visible").click();
    await page
      .locator("#dataFile")
      .setInputFiles(csvFile("empty.csv", [["제목", "본문"]]));
    await page.waitForFunction(() =>
      /한 건도 찾지 못했습니다/.test(
        document.getElementById("importStatus").textContent,
      ),
    );
    await idle(page);
    assert(await page.locator("#resultScreen").isHidden());
    assert(await page.locator("#startScreen").isVisible());
    pass("header-only file is reported as an error, not as a finished result");

    // 9: 글이 많으면 200개씩 그리고, 체크 하나는 목록을 다시 만들지 않는다. 선택·저장은 전체에 적용된다.
    const many = [["제목", "본문", "섹션", "작성자"]];
    for (let i = 0; i < 450; i++)
      many.push([`가상 글 ${i}`, `가상 본문 ${i}`, `모둠 ${i % 5}`, `가상작성자${i % 20}`]);
    await importData(csvFile("many.csv", many), 450);
    assert.equal(await page.locator(".post").count(), 200);
    assert.match(await page.locator("#resultCount").textContent(), /450개 모두 표시 · 화면에는 먼저 200개/);
    await page.evaluate(() => {
      window.__firstCard = document.querySelector("#posts .post");
    });
    await page.locator(".post input").first().uncheck();
    assert.equal(await metric(page, "metricSelected"), 449);
    assert(
      await page.evaluate(
        () => window.__firstCard === document.querySelector("#posts .post"),
      ),
      "체크 하나에 목록을 다시 만들면 안 된다",
    );
    await page.locator(".list-more").click();
    assert.equal(await page.locator(".post").count(), 400);
    await page.locator(".list-more").click();
    assert.equal(await page.locator(".post").count(), 450);
    assert.equal(await page.locator(".list-more").count(), 0);
    await page.locator("#selectNone").click();
    assert.equal(await metric(page, "metricSelected"), 0);
    await page.locator("#selectAll").click();
    await page.locator(".post input").nth(1).uncheck();
    out = await zipOf();
    assert.equal(
      JSON.parse(out.text("00_안내와목록/수집결과.json")).postsSelected,
      449,
    );
    assert(!out.text("02_줄글정리/전체_글모음.txt").includes("[P-0002]"));
    await openDrawer(page);
    assert(!(await page.locator("#organized").textContent()).includes("[P-0002]"));
    pass("long lists render 200 at a time; a single tick updates counts without rebuilding; save covers all posts");

    // 10: 넓은 화면에서는 첫 글이 첫 화면 안에 보인다. 좁은 화면은 이전보다 줄어든 높이를 회귀 기준으로 둔다.
    // 안내 문구가 없는 보통 상태에서 잰다(모든 열이 있는 파일, 저장 전).
    await page.evaluate(() => {
      document.getElementById("organizeDrawer").open = false;
    });
    await page.locator(".reset-btn:visible").click();
    await importData(
      csvFile("plain.csv", [
        ["제목", "본문", "섹션", "작성자", "작성일", "첨부"],
        ["가상 글", "가상 본문", "가상 모둠", "가상 학생", "2026-03-02", ""],
      ]),
      1,
    );
    assert.equal(await page.locator("#importNote").textContent(), "");
    await page.evaluate(() => scrollTo(0, 0));
    const firstTop = () =>
      page.evaluate(() =>
        Math.round(
          document.querySelector("#posts .post").getBoundingClientRect().top +
            scrollY,
        ),
      );
    const wideTop = await firstTop();
    assert(wideTop < 760, `1280x900: first post must start in the first screen (${wideTop})`);
    await page.setViewportSize({ width: 390, height: 844 });
    const narrowTop = await firstTop();
    assert(narrowTop < 1350, `390px: first post must not move further down (${narrowTop})`);
    assert.equal(await page.locator(".reset-btn:visible").count(), 1);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      0,
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    pass(
      `first post starts within the first screen at 1280x900 (${wideTop}px); 390px bound (${narrowTop}px) and no overflow`,
    );

    // ── 복사 버튼(11~13): 클립보드 권한을 준 새 창에서 실제로 누르고 클립보드에 든 글을 읽어 비교한다.
    // 시험 브라우저(헤드리스 크로미움)의 클립보드다. 실제 기기·앱 속 브라우저에서 확인한 것이 아니다.
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin,
    });
    const cp = await context.newPage();
    cp.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    const copyDialogs = [];
    cp.on("pageerror", (error) => errors.push(error.message));
    cp.on("console", (message) => {
      if (
        message.type() === "error" &&
        !/inline event handler violates[\s\S]*has been blocked/.test(
          message.text(),
        )
      )
        errors.push(message.text());
    });
    cp.on("request", (request) => {
      if (new URL(request.url()).origin !== origin)
        external.push(request.url());
    });
    cp.on("dialog", (dialog) => {
      copyDialogs.push(dialog.message());
      dialog.dismiss();
    });
    await cp.goto(base);
    await cp.waitForFunction(
      () => document.documentElement.dataset.appReady === "1",
    );

    // 14(먼저 확인): 앱 설치 안내와 화면 아래 안내가 서로 어긋나지 않는다.
    const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
    const staticNote = html.match(
      /<p class="install-note">\s*([\s\S]*?)<\/p>\s*<form method="dialog">/,
    )[1];
    assert(!/제공하지 않/.test(staticNote), "설치 안내가 오프라인 열기를 부정하지 않는다");
    assert.match(staticNote, /올린 자료는[^<]*기기에 보관하지 않아요/);
    // 보관을 확인하기 전의 기본 문구는 ‘지원하면’이라는 조건을 단다.
    assert.match(staticNote, /지원하면[^<]*인터넷이 끊겨도 앱 화면을 다시 열 수 있어요/);
    await cp.waitForFunction(() =>
      /다시 열 수 있습니다/.test(
        document.getElementById("offlineStatus").textContent,
      ),
    );
    const footerNote = await cp.locator("#offlineStatus").textContent();
    assert.match(footerNote, /앱 파일을 이 기기에 보관해 인터넷이 끊겨도 다시 열 수 있습니다\. 올린 자료는 보관하지 않습니다\./);
    await cp.locator("#installApp").click();
    assert(await cp.locator("#installDialog").isVisible());
    const installText = (await cp.locator("#installDialog").innerText()).replace(/\s+/g, " ");
    assert(!/제공하지 않/.test(installText));
    assert.match(installText, /올린 자료는 지금처럼 이 탭의 메모리에서만 처리하고 기기에 보관하지 않아요/);
    assert.match(installText, /앱 화면 파일은 이 기기에 보관해 두어, 인터넷이 끊겨도 앱 화면을 다시 열 수 있어요/);
    assert(!/지원하면/.test(installText), "보관을 확인한 뒤에는 조건 없이 같은 사실을 말한다");
    await cp.locator("#installDialog .install-close").click();
    pass("install note and offline footer agree: app files kept for reopening without internet, uploaded data never kept");

    await cp.locator("#dataFile").setInputFiles(csvFile("copy.csv", variantRows));
    await cp.waitForFunction(
      () =>
        !document.getElementById("resultScreen").hidden &&
        document.getElementById("metricTotal").textContent === "3" &&
        !document.body.classList.contains("is-busy"),
    );
    const clip = () => cp.evaluate(() => navigator.clipboard.readText());
    // 누르기 전에 클립보드에 표시 글을 넣어 두어, 버튼이 정말 새로 넣었는지 본다.
    const press = async (locator, label, expectLabel = "✅ 복사 완료!") => {
      await cp.evaluate(() => navigator.clipboard.writeText("가상 표시 글"));
      await locator.click();
      await cp.waitForFunction(
        ([el, want]) => el.textContent === want,
        [await locator.elementHandle(), expectLabel],
      );
      const got = await clip();
      // 잠시 뒤 버튼 글자가 원래대로 돌아온다.
      await cp.waitForFunction(
        ([el, want]) => el.textContent === want,
        [await locator.elementHandle(), label],
        { timeout: 8000 },
      );
      return got;
    };
    const shown = (id) => cp.locator("#" + id).textContent();

    // 11: 전체 글 복사 · 전체 원문 복사 · 전체 정리본 복사 · 이 글 복사 · 제출 현황 복사.
    let copied = await press(cp.locator("#quickCopyAll"), "📋 전체 글 한 번에 복사");
    await openDrawer(cp);
    assert.equal(copied, await shown("organized"));
    assert(copied.includes("가상 본문 하나") && copied.includes("작성자: 가상 학생A"));
    assert(!copied.includes("가상 댓글 하나"), "댓글은 고르지 않으면 복사하지 않는다");
    copied = await press(cp.locator("#copyAllOriginal"), "📋 전체 원문 복사");
    assert.equal(copied, await shown("original"));
    assert(copied.includes("가상 본문 둘"));
    copied = await press(cp.locator("#copyAllOrganized"), "📋 전체 정리본 복사");
    assert.equal(copied, await shown("organized"));
    // 표시 옵션과 이름 가리기를 그대로 따른다.
    await openSaveOptions(cp);
    await cp.locator("#anonymizeAuthors").check();
    await cp.locator("#showDate").uncheck();
    copied = await press(cp.locator("#quickCopyAll"), "📋 전체 글 한 번에 복사");
    assert.equal(copied, await shown("organized"));
    assert(copied.includes("작성자: 작성자1") && !copied.includes("가상 학생"));
    assert(!copied.includes("작성일:"));
    await cp.locator("#showAuthor").uncheck();
    copied = await press(cp.locator("#quickCopyAll"), "📋 전체 글 한 번에 복사");
    assert(!copied.includes("작성자:") && copied.includes("가상 본문 셋"));
    await cp.locator("#showAuthor").check();
    await cp.locator("#anonymizeAuthors").uncheck();
    await cp.locator("#showDate").check();
    // 이 글 복사: 화면에 보이는 그 글(정리본 / 원문 그대로)과 같다. 댓글은 옵션을 켰을 때만 따라온다.
    await cp.locator(".post button").first().click();
    const onePost = cp.locator("#detail .copy-pill");
    copied = await press(onePost, "📋 이 글 복사");
    assert.equal(copied, await cp.locator("#detail pre").first().textContent());
    assert(copied.includes("제목: 나 가상 글") && copied.includes("가상 본문 하나"));
    assert(!copied.includes("가상 본문 둘") && !copied.includes("가상 댓글 하나"));
    await cp.locator("#showComments").check();
    copied = await press(cp.locator("#detail .copy-pill"), "📋 이 글 복사");
    assert.match(copied, /가상 본문 하나\n\n댓글:\n가상 댓글 하나$/);
    await cp.locator("#showComments").uncheck();
    await cp.locator('#detail .view-pill[data-view="original"]').click();
    copied = await press(cp.locator("#detail .copy-pill"), "📋 이 글 복사");
    assert.equal(copied, await cp.locator("#detail pre").first().textContent());
    assert.equal(copied, "가상 본문 하나");
    await cp.locator('#detail .view-pill[data-view="organized"]').click();
    // 제출 현황 복사: 명단 순서의 표(탭으로 나눈 글).
    await cp.locator("#rosterDrawer > summary").click();
    await cp.fill("#rosterNames", "가상 학생A\n가상 학생B\n가상 학생C");
    await cp.click("#rosterCheck");
    await cp.locator("#rosterResult").waitFor({ state: "visible" });
    copied = await press(cp.locator("#rosterCopy"), "📋 제출 현황 복사");
    const rosterLines = copied.split("\n").map((line) => line.split("\t"));
    assert.deepEqual(rosterLines[0], ["번호", "이름", "낸 글 수", "상태", "비고"]);
    assert.deepEqual(
      rosterLines.slice(1, 4).map((r) => r.slice(1, 4)),
      [
        ["가상 학생A", "2", "냄"],
        ["가상 학생B", "1", "냄"],
        ["가상 학생C", "0", "안 냄"],
      ],
    );
    pass("copy buttons put exactly the shown text on the clipboard (all posts, originals, organised, one post, roster) and follow the display options");

    // 12: 클립보드 API가 막혀도 예전 방식(execCommand)으로 복사되면 그때만 ‘복사 완료’라고 한다(API 거부는 흉내).
    await cp.evaluate(() => {
      window.__realExec = document.execCommand.bind(document);
      window.__realWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
      window.__blockApi = false;
      navigator.clipboard.writeText = (value) =>
        window.__blockApi
          ? Promise.reject(new DOMException("mock", "NotAllowedError"))
          : window.__realWrite(value);
    });
    const pressBlocked = async (locator, exec) => {
      await cp.evaluate(() => navigator.clipboard.writeText("가상 표시 글"));
      await cp.evaluate((mode) => {
        window.__blockApi = true;
        document.execCommand =
          mode === "real"
            ? window.__realExec
            : mode === "false"
              ? () => false
              : () => {
                  throw new Error("mock execCommand");
                };
      }, exec);
      await locator.click();
      await cp.waitForFunction(
        (el) => /복사 완료|복사하지 못했습니다/.test(el.textContent),
        await locator.elementHandle(),
      );
      const label = await locator.textContent();
      await cp.evaluate(() => (window.__blockApi = false));
      return label;
    };
    assert.equal(await pressBlocked(cp.locator("#copyAllOrganized"), "real"), "✅ 복사 완료!");
    assert.equal(await clip(), await shown("organized"));
    assert.equal(await cp.locator("#copyFailDialog").count(), 0);
    // 대체 복사에 쓴 임시 칸이 포커스를 가져가지 않는다: 누른 버튼에 그대로 있다.
    assert(await cp.locator("#copyAllOrganized").evaluate((el) => document.activeElement === el));
    pass("clipboard API refused (simulated) but the fallback copies: 'copied' only because the fallback reported success");

    // 13: 두 길이 모두 막히면(흉내) ‘복사 완료’라고 하지 않고, 직접 복사할 수 있는 창을 연다.
    for (const [exec, locator, restore, source] of [
      ["false", cp.locator("#quickCopyAll"), "📋 전체 글 한 번에 복사", () => shown("organized")],
      ["throw", cp.locator("#copyAllOriginal"), "📋 전체 원문 복사", () => shown("original")],
      ["false", cp.locator("#detail .copy-pill"), "📋 이 글 복사", () => cp.locator("#detail pre").first().textContent()],
      ["false", cp.locator("#rosterCopy"), "📋 제출 현황 복사", null],
    ]) {
      const label = await pressBlocked(locator, exec);
      assert.equal(label, "⚠️ 복사하지 못했습니다");
      assert.equal(await clip(), "가상 표시 글", "클립보드는 바뀌지 않았다");
      const failDialog = cp.locator("#copyFailDialog");
      assert(await failDialog.isVisible());
      assert.match(await failDialog.locator("h2").textContent(), /^복사하지 못했습니다$/);
      assert.match(await failDialog.locator(".install-sub").textContent(), /자동 복사를 허용하지 않았습니다.*직접 복사해 주세요/);
      const manual = await failDialog.locator("textarea").inputValue();
      if (source) assert.equal(manual, await source());
      else assert.match(manual, /^번호\t이름\t낸 글 수/);
      // 칸의 글이 통째로 선택되어 있어 바로 복사할 수 있다.
      assert.deepEqual(
        await failDialog.locator("textarea").evaluate((el) => [
          el.readOnly,
          el.selectionStart,
          el.selectionEnd === el.value.length,
          document.activeElement === el,
        ]),
        [true, 0, true, true],
      );
      await failDialog.locator(".install-close").click();
      assert(!(await failDialog.isVisible()));
      // 닫으면 칸을 비운다(close 이벤트는 닫힌 바로 뒤에 온다).
      await cp.waitForFunction(
        () => document.querySelector("#copyFailDialog textarea").value === "",
      );
      // 창을 닫으면 포커스가 누른 버튼으로 돌아온다(문서 맨 위로 떨어지지 않는다).
      assert(
        await locator.evaluate((el) => document.activeElement === el),
        "닫은 뒤 포커스: " + (await cp.evaluate(() => document.activeElement?.tagName + "#" + document.activeElement?.id)),
      );
      await cp.waitForFunction(
        ([el, want]) => el.textContent === want,
        [await locator.elementHandle(), restore],
        { timeout: 8000 },
      );
    }
    assert.equal(await cp.locator("#copyFailDialog").count(), 1);
    // 좁은 화면에서 글 상세를 연 채 뜬 창을 Esc로 닫으면 창만 닫히고 상세는 그대로다. 포커스도 누른 버튼으로 돌아온다.
    await cp.setViewportSize({ width: 390, height: 844 });
    if (!(await cp.evaluate(() => document.body.classList.contains("detail-open"))))
      await cp.locator(".post button").first().click();
    const narrowCopy = cp.locator("#detail .copy-pill");
    assert(await narrowCopy.isVisible());
    assert.equal(await pressBlocked(narrowCopy, "false"), "⚠️ 복사하지 못했습니다");
    assert(await cp.locator("#copyFailDialog").isVisible());
    await cp.keyboard.press("Escape");
    await cp.waitForFunction(() => !document.getElementById("copyFailDialog").open);
    assert(
      await cp.evaluate(() => document.body.classList.contains("detail-open")),
      "Esc는 복사 실패 창만 닫고 글 상세는 닫지 않는다",
    );
    assert(await narrowCopy.isVisible());
    assert(await narrowCopy.evaluate((el) => document.activeElement === el));
    await cp.waitForFunction(
      (el) => el.textContent === "📋 이 글 복사",
      await narrowCopy.elementHandle(),
      { timeout: 8000 },
    );
    await cp.setViewportSize({ width: 1280, height: 900 });
    await cp.evaluate(() => {
      document.execCommand = window.__realExec;
      navigator.clipboard.writeText = window.__realWrite;
    });
    assert.equal(await press(cp.locator("#copyAllOrganized"), "📋 전체 정리본 복사"), await shown("organized"));
    pass("both copy paths blocked (simulated): says it could not copy, never 'copied'; opens a box with the same text selected for manual copy; closing returns focus to the pressed button and Esc on a phone keeps the post open");

    // 15: 파일을 받는 버튼은 ‘받기’로, 글을 쓴 사람은 ‘작성자’로 부른다. 안내문이 가리키는 버튼 이름이 실제 버튼과 같다.
    const labelOf = async (id) => (await cp.locator("#" + id).textContent()).trim();
    assert.deepEqual(
      await Promise.all(["saveZip", "saveDocx", "saveWork", "bookDocx", "folioDocx", "folioZip", "rosterCsv", "rewriteDownload"].map(labelOf)),
      [
        "📦 ZIP 파일로 받기",
        "📝 워드(.docx) 파일 받기",
        "💾 이어하기 파일 받기",
        "📝 문집 워드(.docx) 파일 받기",
        "📝 전체 워드(.docx) 파일 받기",
        "📦 학생별 파일 ZIP 받기",
        "⬇️ 제출 현황 CSV 받기",
        "재창작 묶음 ZIP 받기",
      ],
    );
    // 인쇄 버튼은 인쇄 창의 말(‘PDF로 저장’)을, 폴더 버튼은 실제로 폴더에 쓰므로 ‘저장’을 그대로 쓴다.
    assert.deepEqual(
      await Promise.all(["printDocBtn", "bookPrint", "folioPrint", "saveFolder"].map(labelOf)),
      ["🖨️ 인쇄 · PDF로 저장", "📖 문집 인쇄 · PDF로 저장", "🖨️ 전체 인쇄 · PDF로 저장", "📁 ZIP 대신 폴더에 직접 저장"],
    );
    const strayVerbs = await cp.evaluate(() =>
      [...document.querySelectorAll("button")]
        .map((b) => b.textContent.trim())
        .filter((t) => /다운로드/.test(t) || (/저장$/.test(t) && !/PDF로 저장$|폴더에 직접 저장$|묶음 저장$/.test(t))),
    );
    assert.deepEqual(strayVerbs, []);
    assert(!/글쓴이/.test(html), "화면 글자는 ‘작성자’로 통일한다");
    assert(!/글쓴이/.test(await cp.evaluate(() => document.body.textContent)));
    assert.deepEqual(
      await cp.locator("#bookGroup option").allTextContents(),
      ["섹션(모둠)별", "작성자별", "보드별 (여러 보드를 합친 자료)", "달별 (작성일 기준)", "묶지 않고 이어서"],
    );
    assert((await cp.locator("#resultSubline").textContent()).includes(`[${await labelOf("saveZip")}]`));
    await cp.locator("#resetProjectBtn").click();
    assert.equal(copyDialogs.length, 1);
    assert(copyDialogs[0].includes(`‘${await labelOf("saveWork")}’`), copyDialogs[0]);
    assert.equal(await cp.locator("#metricTotal").textContent(), "3", "취소하면 자료는 그대로");
    pass("download buttons say 받기, the writer is 작성자 everywhere, and messages name the real buttons");

    // 16: 첨부의 출력 경로는 색인을 써도 예전 계산(참조마다 목록을 훑는 방식)과 같다.
    const paths = await cp.evaluate(async (v) => {
      const e = await import(`./assets/js/export.js?v=${v}`);
      const s = await import(`./assets/js/security.js?v=${v}`);
      const post = (n, sectionId, selected) => ({
        id: "P-000" + n,
        sectionId,
        selected,
        titleOriginal: "가상 글 " + n,
        bodyOriginal: "가상 본문 " + n,
        bodyOrganized: "가상 본문 " + n,
        authorOriginal: null,
        createdAtOriginal: null,
        sourceUrl: null,
        provenance: { sourceFile: "v.csv", sheet: "CSV", row: n + 1 },
      });
      const ref = (n, postIds, assetId) => ({
        id: "A-000" + n,
        postIds,
        assetId,
        reference: "f" + n,
        status: assetId ? "saved" : "missing",
        bytesReceived: assetId ? 1 : 0,
        match: { status: assetId ? "exact" : "unmatched", evidence: "가상" },
      });
      const p = {
        projectId: "virtual",
        coverage: { basis: "내보내기 파일 기준" },
        sections: [
          { id: "S-001", name: "가상 1모둠" },
          { id: "S-002", name: "가상/2모둠" },
        ],
        posts: [post(1, "S-001", false), post(2, "S-002", true), post(3, "S-001", true), post(4, "S-001", true)],
        attachments: [
          ref(1, ["P-0001", "P-0003", "P-0002"], "F-0001"), // 첫 글은 체크 안 함 → 원본 순서로 가장 앞선 체크한 글(P-0002)
          ref(2, ["P-0003"], "F-0001"), // 같은 파일을 다시 가리킴 → 첫 참조가 경로를 정한다
          ref(3, ["P-0004"], "F-0002"),
          ref(4, ["P-0004"], null),
          ref(5, ["P-0001"], "F-0004"), // 체크 안 한 글에만 달린 파일은 넣지 않는다
        ],
      };
      const assets = ["a/한글 그림.png", "b/CON.txt", "c/unlinked.bin", "d/skipped.txt"].map((path, i) => ({
        id: "F-000" + (i + 1),
        path,
        bytes: new Uint8Array([i]),
      }));
      // 예전 계산을 그대로 옮긴 것(0da3fd6의 attachmentPath).
      const old = (asset, refs) => {
        const r = refs.find((a) => a.assetId === asset.id);
        if (!r) return "99_미연결파일/" + asset.id + "_" + s.safeName(asset.path.split("/").at(-1));
        const x = p.posts.find((q) => q.selected && r.postIds.includes(q.id));
        const sec = p.sections.find((q) => q.id === x.sectionId);
        return `03_첨부자료/${sec.id}_${s.safeName(sec.name)}/${x.id}_${s.safeName(x.titleOriginal)}/${asset.id}_${s.safeName(asset.path.split("/").at(-1))}`;
      };
      const ids = new Set(p.posts.filter((x) => x.selected).map((x) => x.id));
      const refs = p.attachments.filter((a) => a.postIds.some((id) => ids.has(id)));
      const files = e.documents(p, assets, {});
      const table = new TextDecoder().decode(files.get("00_안내와목록/첨부파일대조표.csv")).split("\r\n").slice(1).filter(Boolean);
      return {
        fromFunction: assets.map((a) => e.attachmentPath(p, a, refs)),
        expected: assets.map((a) => old(a, refs)),
        written: [...files.keys()].filter((k) => /^(03_|99_)/.test(k)),
        tablePaths: table.map((line) => line.split(",").at(-1).replace(/^"|"$/g, "")),
      };
    }, await cp.locator('meta[name="app-version"]').getAttribute("content"));
    assert.deepEqual(paths.fromFunction, paths.expected);
    assert.match(paths.expected[0], /^03_첨부자료\/S-002_[^/]+\/P-0002_가상 글 2\/F-0001_한글 그림\.png$/);
    assert.deepEqual(paths.written, [paths.expected[0], paths.expected[1], paths.expected[2]]);
    assert.deepEqual(paths.tablePaths, [paths.expected[0], paths.expected[0], paths.expected[1], ""]);
    pass("attachment output paths are unchanged by the lookup index (shared file, unticked first post, unlinked file)");
    await context.close();

    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    pass("no page errors and no requests outside the local origin");
    console.log(`\n${checks.length} checks passed (fictional data, local origin)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
