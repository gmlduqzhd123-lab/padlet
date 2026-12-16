// Developer-only regression checks (2026-12-16): column recognition and notice, re-mapping from the
// result screen, URL attachments, empty files, comments option, editing the organised text,
// sort order in exports, partial list rendering, lazy worker loading, and first-screen layout.
// Fictional data only. Local temporary HTTP origin; not a real Padlet export file and not a real device.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
const { chromium, launchOptions, openDrawer } = require("./helpers.cjs");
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
