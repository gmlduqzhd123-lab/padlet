// 개발용 도구(앱 실행에는 필요 없음). 배포 전에 버전을 한 번에 바꾼다.
//   node tools/set-version.cjs 2026.12.17      ← 새 버전으로 바꾸기
//   node tools/set-version.cjs --check          ← 모든 주소가 같은 버전을 쓰는지 검사만
// 브라우저가 옛 파일과 새 파일을 섞어 쓰지 않도록, 앱 파일 주소 끝의 ?v= 값과
// 화면 하단 버전 표시, config.js의 APP_VERSION을 같은 값으로 맞춘다.
const fs = require("fs"),
  path = require("path");
const root = path.join(__dirname, "..");
const jsDir = path.join(root, "assets/js");
const read = (f) => fs.readFileSync(f, "utf8");
const modules = fs
  .readdirSync(jsDir)
  .filter((f) => f.endsWith(".js"))
  .map((f) => path.join(jsDir, f));
// 앱이 직접 만든 파일만 버전을 붙인다. vendor 파일은 파일 이름에 버전이 들어 있다.
const LOCAL_REF = /(["'])(\.\/[\w-]+\.js)(\?v=[\w.-]+)?\1/g;
const HTML_REF = /(\.\/assets\/(?:js|css)\/[\w-]+\.(?:js|css))(\?v=[\w.-]+)?/g;
// 오프라인용 서비스 워커(sw.js)는 보관함 이름과 보관할 주소에 같은 버전을 쓴다.
const swFile = path.join(root, "sw.js");
const SW_VERSION = /const VERSION = "([\w.-]*)";/;

function current() {
  const m = read(path.join(jsDir, "config.js")).match(
    /APP_VERSION = "([\w.-]+)"/,
  );
  if (!m) throw Error("config.js에서 APP_VERSION을 찾지 못했습니다.");
  return m[1];
}
function collect() {
  const found = [];
  for (const file of modules)
    for (const m of read(file).matchAll(LOCAL_REF))
      found.push({ file, ref: m[2], v: (m[3] || "").slice(3) });
  const html = read(path.join(root, "index.html"));
  for (const m of html.matchAll(HTML_REF))
    found.push({ file: "index.html", ref: m[1], v: (m[2] || "").slice(3) });
  const meta = html.match(/<meta name="app-version" content="([\w.-]*)"/);
  found.push({ file: "index.html", ref: "meta app-version", v: meta?.[1] || "" });
  const shown = html.match(/<span id="appVersion">버전 ([\w.-]*)<\/span>/);
  found.push({ file: "index.html", ref: "#appVersion", v: shown?.[1] || "" });
  found.push({
    file: "sw.js",
    ref: "VERSION",
    v: read(swFile).match(SW_VERSION)?.[1] || "",
  });
  return found;
}
function check() {
  const version = current();
  const bad = collect().filter((x) => x.v !== version);
  return { version, bad, count: collect().length };
}
function set(version) {
  if (!/^[\w.-]+$/.test(version)) throw Error("버전에는 글자·숫자·점·줄표만 씁니다.");
  for (const file of modules) {
    let s = read(file);
    if (file.endsWith("config.js"))
      s = s.replace(/APP_VERSION = "[\w.-]+"/, `APP_VERSION = "${version}"`);
    s = s.replace(LOCAL_REF, (_, q, ref) => `${q}${ref}?v=${version}${q}`);
    fs.writeFileSync(file, s);
  }
  const index = path.join(root, "index.html");
  let html = read(index);
  html = html
    .replace(HTML_REF, (_, ref) => `${ref}?v=${version}`)
    .replace(
      /<meta name="app-version" content="[\w.-]*"/,
      `<meta name="app-version" content="${version}"`,
    )
    .replace(
      /<span id="appVersion">버전 [\w.-]*<\/span>/,
      `<span id="appVersion">버전 ${version}</span>`,
    );
  fs.writeFileSync(index, html);
  fs.writeFileSync(
    swFile,
    read(swFile).replace(SW_VERSION, `const VERSION = "${version}";`),
  );
}
// sw.js가 보관하는 앱 파일 목록(버전 꼬리표를 뗀 경로). 시험에서 실제 파일과 대조한다.
function shell() {
  const src = read(swFile);
  const list = src.slice(src.indexOf("const SHELL = ["), src.indexOf("];", src.indexOf("const SHELL = [")));
  return [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}
module.exports = { check, shell };
if (require.main === module) {
  const arg = process.argv[2];
  if (!arg) {
    console.error("사용법: node tools/set-version.cjs <버전> | --check");
    process.exit(1);
  }
  if (arg !== "--check") set(arg);
  const result = check();
  for (const x of result.bad)
    console.error(`버전 불일치: ${path.basename(x.file)} · ${x.ref} · '${x.v}'`);
  if (result.bad.length) process.exit(1);
  console.log(`버전 ${result.version} · 주소 ${result.count}곳 일치`);
}
