// 개발용 도구(앱 실행에는 필요 없음). 배포 전에 버전을 한 번에 바꾼다.
//   node tools/set-version.cjs 2026.12.17      ← 새 버전으로 바꾸기(같은 날 두 번째부터 2026.12.17-2)
//   node tools/set-version.cjs --check          ← 모든 주소가 같은 버전을 쓰는지 검사만
// 그 밖의 인자(--chekc 같은 오타, --help, 날짜 꼴이 아닌 값)는 사용법만 보여 주고 파일을 건드리지 않는다.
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

// 버전은 날짜 꼴(연.월.일, 같은 날 두 번째부터 -2, -3 …)만 받는다. 달력에 없는 날짜(12.81 같은 오타)도 거른다.
const VERSION_FORM = /^(\d{4})\.(\d{2})\.(\d{2})(?:-(\d+))?$/;
function parseVersion(text) {
  const m = VERSION_FORM.exec(String(text));
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    return null;
  return [year, month, day, m[4] === undefined ? 0 : Number(m[4])];
}
// 두 버전의 앞뒤: a가 뒤(새것)면 양수, 같으면 0, 앞이면 음수. 날짜를 먼저 보고 그다음 -n을 본다.
function compareVersions(a, b) {
  const x = parseVersion(a),
    y = parseVersion(b);
  if (!x || !y) throw Error("버전 형식이 아닙니다: " + (x ? b : a));
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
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
  if (!parseVersion(version)) throw Error("버전은 연.월.일 꼴이어야 합니다(예: 2026.12.24 또는 2026.12.24-2).");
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
module.exports = { check, shell, parseVersion, compareVersions };
if (require.main === module) {
  const args = process.argv.slice(2);
  const arg = args[0];
  // 검사만 하려다 낸 오타가 버전으로 읽혀 앱 파일 전체를 다시 쓰는 일이 없도록, 아는 꼴만 받는다.
  if (args.length !== 1 || (arg !== "--check" && !parseVersion(arg))) {
    if (args.length === 1)
      console.error(`'${arg}'은(는) 버전으로 쓸 수 없습니다. 파일은 바꾸지 않았습니다.`);
    console.error(
      "사용법: node tools/set-version.cjs <버전> | --check\n" +
        "  버전은 연.월.일 꼴입니다. 예: 2026.12.24, 같은 날 두 번째부터 2026.12.24-2",
    );
    process.exit(1);
  }
  if (arg !== "--check") {
    // 막지는 않고 알려만 준다(되돌리려고 일부러 낮추는 경우도 있다). 올릴 때 이전보다 뒤인지는 CI가 본다.
    const before = current();
    if (parseVersion(before) && compareVersions(arg, before) <= 0)
      console.error(`주의: 새 버전 ${arg}이(가) 지금 버전 ${before}보다 뒤가 아닙니다. 배포하려면 더 뒤의 버전이어야 합니다.`);
    set(arg);
  }
  const result = check();
  for (const x of result.bad)
    console.error(`버전 불일치: ${path.basename(x.file)} · ${x.ref} · '${x.v}'`);
  if (result.bad.length) process.exit(1);
  console.log(`버전 ${result.version} · 주소 ${result.count}곳 일치`);
}
