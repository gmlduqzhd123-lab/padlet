// Developer-only helpers shared by the regression runners. Not shipped with the app.
const fs = require("fs"),
  os = require("os"),
  path = require("path");
// Playwright 위치와 브라우저 채널은 환경마다 다르므로 환경변수로 바꿀 수 있게 한다.
//   PLAYWRIGHT_PATH=/path/to/node_modules/playwright  PLAYWRIGHT_CHANNEL=chrome
const playwright = require(process.env.PLAYWRIGHT_PATH || "playwright");
const { chromium } = playwright;
// 다른 브라우저 엔진 확인(tests/browsers.cjs만 쓴다): PADLET_BROWSER=firefox 또는 webkit. 없으면 chromium.
const engineName = ["firefox", "webkit"].includes(process.env.PADLET_BROWSER) ? process.env.PADLET_BROWSER : "chromium";
const engine = playwright[engineName];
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
// ‘모아보기’(#original, #organized)는 펼쳐져 있을 때만 내용을 만든다. 시험에서 읽기 전에 펼친다.
async function openDrawer(page) {
  await page.evaluate(() => {
    document.getElementById("organizeDrawer").open = true;
  });
  await page.waitForFunction(
    () => document.getElementById("organized").textContent.length > 0,
  );
}
// 작성자·작성일 표시, 이름 가리기, 폴더 저장, 파일 미리 보기는 ‘표시·저장 옵션’ 안에 접혀 있다.
// 사용자가 하듯 제목 줄을 눌러 펼친다(이미 펼쳐져 있으면 그대로 둔다).
async function openSaveOptions(page) {
  const open = await page.evaluate(
    () => document.getElementById("saveOptions").open,
  );
  if (!open) await page.locator("#saveOptions > summary").click();
}
module.exports = {
  openSaveOptions,
  chromium,
  engine,
  engineName,
  launchOptions,
  asciiCopy,
  tmp,
  openDrawer,
};
