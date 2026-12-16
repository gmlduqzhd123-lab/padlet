// Developer-only helpers shared by the regression runners. Not shipped with the app.
const fs = require("fs"),
  os = require("os"),
  path = require("path");
// Playwright 위치와 브라우저 채널은 환경마다 다르므로 환경변수로 바꿀 수 있게 한다.
//   PLAYWRIGHT_PATH=/path/to/node_modules/playwright  PLAYWRIGHT_CHANNEL=chrome
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const launchOptions = {
  headless: true,
  ...(process.env.PLAYWRIGHT_CHANNEL
    ? { channel: process.env.PLAYWRIGHT_CHANNEL }
    : {}),
};
// 일부 헤드리스 환경은 한글 경로의 파일 선택을 조용히 무시한다. 내용이 같은 ASCII 이름 사본을 쓴다.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "padlet-tests-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
let serial = 0;
const copies = new Map();
function asciiCopy(file) {
  if (/^[\x20-\x7e]+$/.test(file)) return file;
  if (!copies.has(file)) {
    const copy = path.join(tmp, `fixture-${++serial}${path.extname(file)}`);
    fs.copyFileSync(file, copy);
    copies.set(file, copy);
  }
  return copies.get(file);
}
// 링크/API 화면은 현재 앱에서 숨겨져 있다. 남아 있는 API 수집 코드를 가상 응답으로 시험할 때만
// 숨김 속성을 계속 걷어 내어 시작·결과 화면의 조작 요소를 함께 보이게 한다. 실제 사용자 화면과 다르다.
async function revealHiddenApiUi(page) {
  await page.addInitScript(() => {
    const ids = ["startScreen", "resultScreen", "collect", "downloadRemote"];
    const reveal = () => {
      for (const id of ids) document.getElementById(id)?.removeAttribute("hidden");
      for (const d of document.querySelectorAll(
        "#collect details, .folder-save-details",
      ))
        d.open = true;
    };
    document.addEventListener("DOMContentLoaded", () => {
      reveal();
      new MutationObserver(reveal).observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden"],
      });
    });
  });
}
// ‘모아보기’(#original, #organized)는 펼쳐져 있을 때만 내용을 만든다. 시험에서 읽기 전에 펼친다.
async function openDrawer(page) {
  await page.evaluate(() => {
    document.getElementById("organizeDrawer").open = true;
  });
  await page.waitForFunction(
    () => document.getElementById("organized").textContent.length > 0,
  );
}
module.exports = {
  chromium,
  launchOptions,
  asciiCopy,
  tmp,
  revealHiddenApiUi,
  openDrawer,
};
