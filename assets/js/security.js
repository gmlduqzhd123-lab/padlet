export const utf8 = (s) => new TextEncoder().encode(s);
// 파일·폴더 이름으로 쓸 수 있게 다듬는다. 순서가 중요하다:
// 보이지 않는 글자 제거 → 금지 글자 바꾸기 → 길이 자르기 → 끝의 빈칸·점 지우기(자른 뒤에 해야 다시 생기지 않는다).
const NAME_MAX = 100;
// 글자 방향을 뒤집는 제어 문자(U+202A–202E, U+2066–2069, U+200E·200F, U+061C)는 탐색기에서 확장자를 다른 것처럼 보이게 한다.
// 폭이 없는 글자(U+200B–200D, U+2060, U+FEFF)는 눈에 같은 이름을 다른 파일로 만든다. 둘 다 이름에서 뺀다.
const HIDDEN_CHARS = /[\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
// 글자 하나(대리 쌍)를 반으로 가르지 않고 자른다.
const cut = (s, n) => {
  const code = s.charCodeAt(n - 1);
  return s.slice(0, s.length > n && code >= 0xd800 && code <= 0xdbff ? n - 1 : n);
};
export function safeName(value) {
  let s = String(value || "이름없음")
    .normalize("NFC")
    .replace(HIDDEN_CHARS, "")
    .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, "_");
  if (s.length > NAME_MAX) {
    // 긴 파일 이름은 마지막 확장자(영문·숫자 10자 이내)를 남겨야 받은 뒤에도 열린다.
    const ext = /\.[A-Za-z0-9]{1,10}$/.exec(s)?.[0] || "";
    s = cut(s.slice(0, s.length - ext.length), NAME_MAX - ext.length).replace(/[. ]+$/, "") + ext;
  }
  s = s.replace(/[. ]+$/, "");
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(s)) s = "_" + s;
  return s || "이름없음";
}
export function validPath(path) {
  const s = String(path).normalize("NFC");
  if (
    !s ||
    s.includes("\\") ||
    s.startsWith("/") ||
    /[\x00-\x1f:]/.test(s) ||
    s.split("/").some((x) => x === ".." || x === "." || !x)
  )
    throw Error(
      "파일 이름이나 폴더 경로에 쓸 수 없는 글자가 있어 안전을 위해 열지 않았습니다. 파일 이름을 바꿔 다시 올려 주세요.",
    );
  return s;
}
export function safeUrl(value) {
  try {
    const u = new URL(value);
    return ["https:", "http:"].includes(u.protocol) &&
      !u.username &&
      !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
}
export const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export function csv(rows) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((v) => {
            let s = String(v ?? "");
            if (/^[\s\x00-\x1f]*[=+@-]/.test(s) || /^[\x00-\x1f]/.test(s))
              s = "'" + s;
            return '"' + s.replace(/"/g, '""') + '"';
          })
          .join(","),
      )
      .join("\r\n")
  );
}
// 본문이 HTML인지 일반 글인지는 ‘아는 태그 이름이 태그 모양으로 적혀 있는가’로만 판단한다.
// “<My Dream>”, “a<b 이고 b>c”, “#include <stdio.h>”, “List<String>” 같은 일반 글의 꺾쇠는 글자로 남긴다.
// 글 본문에 쓰는 태그만 넣는다. 문서 뼈대(html·head·body·title·meta·link)와 template·frameset처럼
// 안의 글을 화면 밖으로 빼 버리는 태그는 넣지 않는다(“<title> 태그는 …” 같은 설명이 말없이 사라지지 않게 글자로 둔다).
const HTML_TAGS = new Set(
  (
    "a abbr acronym address area article aside audio b bdi bdo big blockquote br button canvas caption center cite code col colgroup " +
    "data datalist dd del details dfn dialog dir div dl dt em embed fieldset figcaption figure font footer form h1 h2 h3 h4 h5 h6 " +
    "header hgroup hr i iframe img input ins kbd label legend li main map mark marquee math menu meter nav nobr noscript object " +
    "ol optgroup option output p picture pre progress q rp rt ruby s samp script section select small source span strike strong style " +
    "sub summary sup svg table tbody td textarea tfoot th thead time tr track tt u ul var video wbr"
  ).split(" "),
);
// 값 없이 쓰는 속성. 이 밖의 낱말이 값 없이 붙어 있으면(“<b and c>”) 태그가 아니라 글로 본다.
const BARE_ATTRS = new Set(
  (
    "allowfullscreen async autofocus autoplay checked controls default defer disabled download hidden ismap itemscope loop multiple muted " +
    "nomodule novalidate nowrap open playsinline readonly required reversed selected"
  ).split(" "),
);
// 속성 없이 여는 태그만 적혀 있으면(“<Summary>”, “<Dialog>”, “#include <map>”, “<table> 태그는 …”, “a<p>b”) 영어 소제목이나
// 코드·설명 글일 수 있다. 진짜 HTML이라면 닫는 태그가 뒤에 있으므로, 닫는 태그가 뒤에 있을 때만 태그로 본다.
// 예외 1: 닫는 태그 없이 혼자 쓰는 줄바꿈·가로줄.
const ALONE_TAGS = new Set(["br", "hr", "wbr"]);
// 예외 2: 닫는 태그를 생략해도 되는 태그. 자기를 담는 태그(목록·표 등)의 닫는 태그가 뒤에 있으면 태그로 본다.
// (img·input·embed는 속성이 없으면 내용도 없으므로 예외에 넣지 않는다. “<Input> 3 5”는 글로 남는다.)
const PARENT_TAGS = {
  li: ["ul", "ol", "menu", "dir"],
  dd: ["dl"],
  dt: ["dl"],
  option: ["select", "datalist", "optgroup"],
  optgroup: ["select"],
  rt: ["ruby"],
  rp: ["ruby"],
  source: ["audio", "video", "picture"],
  track: ["audio", "video"],
  area: ["map"],
};
for (const name of ["td", "th", "tr", "thead", "tbody", "tfoot", "caption", "colgroup", "col"]) PARENT_TAGS[name] = ["table"];
// 안의 글을 지우거나 통째로 삼키는 태그. 닫는 태그가 뒤에 없으면(“<script> 태그는 …”) 뒤의 글이 모두 사라지므로 글로 본다.
const SWALLOWING_TAGS = new Set(["script", "style", "iframe", "object", "svg", "math", "textarea"]);
// 태그가 아주 깊게 겹친 본문(조작된 파일의 ‘<div>’ 수만 겹)은 브라우저가 글자를 뽑는 데 겹친 수의 제곱만큼 걸린다
// (1MB 본문 하나에 2분). 그래서 뼈대를 만들 때 겹친 깊이를 세어 이 한도보다 깊은 태그는 뼈대에 넣지 않는다(안의 글은 그대로 둔다).
// 브라우저도 이 깊이를 넘는 태그는 겹쳐 두지 않으므로 보통 문서의 결과는 달라지지 않는다.
const DEPTH_LIMIT = 512;
// 깊이를 만들지 않는 태그: 닫는 태그가 없는 것, 같은 태그가 다시 오면 스스로 닫히는 것, 안쪽을 글자 그대로 읽는 것(그 안에서는 겹치지 않는다).
const FLAT_TAGS = new Set(
  (
    "br hr wbr img input area col embed source track " +
    "p li dt dd option optgroup tr td th thead tbody tfoot caption colgroup rt rp " +
    "script style iframe textarea"
  ).split(" "),
);
const TAG_AT =
  /<(?:!doctype[^>]*>|\/([a-z][a-z0-9]*)(?:\s[^>]*)?>|([a-z][a-z0-9]*)((?:\s+[a-z_:][-\w:.]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>)/iy;
// <style> 안은 닫는 태그가 나올 때까지 모두 스타일 글이다(브라우저가 읽는 방식과 같다).
const STYLE_END = /<\/style(?=[\s/>])/gi;
const ATTR = /\s+([a-z_:][-\w:.]*)(\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/gi;
// 원문을 훑어 진짜 태그와 태그가 아닌 ‘<’를 가른다. 돌려주는 html은 글자만 뽑는 데 쓸 뼈대다:
// 진짜 태그는 이름만 남기고(속성은 모두 버린다 — 주소·이벤트 속성이 없으니 아무것도 불러오거나 실행할 수 없다),
// 태그가 아닌 ‘<’는 글자(&lt;)로 바꾼다. tags는 찾은 태그 이름들이다.
function scanHtml(raw) {
  const text = String(raw ?? "");
  const tags = new Set();
  if (!text.includes("<")) return { tags, html: text };
  const lower = text.toLowerCase();
  // 닫는 태그가 그 자리 뒤에 있는지. 이름마다 마지막 닫는 태그 위치를 한 번만 찾는다.
  const lastClose = new Map();
  const closesAfter = (name, at) => {
    if (!lastClose.has(name))
      lastClose.set(name, Math.max(lower.lastIndexOf(`</${name}>`), lower.lastIndexOf(`</${name} `)));
    return lastClose.get(name) > at;
  };
  // ‘>’나 ‘-->’가 더 없는 뒷부분에서는 태그·주석을 찾지 않는다(끝까지 훑는 일을 되풀이하지 않게).
  const lastGt = text.lastIndexOf(">"),
    lastCommentEnd = text.lastIndexOf("-->");
  let html = "",
    from = 0,
    depth = 0;
  for (;;) {
    const at = text.indexOf("<", from);
    if (at < 0) break;
    html += text.slice(from, at);
    if (text.startsWith("<!--", at) && at + 4 <= lastCommentEnd) {
      // 주석은 글이 아니므로 뺀다.
      from = text.indexOf("-->", at + 4) + 3;
      continue;
    }
    TAG_AT.lastIndex = at;
    const m = at < lastGt ? TAG_AT.exec(text) : null;
    let ok = false,
      kept = "";
    if (m) {
      const closing = (m[1] || "").toLowerCase(),
        name = (m[2] || "").toLowerCase();
      if (closing) {
        ok = HTML_TAGS.has(closing);
        kept = `</${closing}>`;
        if (ok && !FLAT_TAGS.has(closing) && depth) {
          // 한도보다 깊어 뼈대에 넣지 않은 여는 태그의 짝이다. 함께 뺀다.
          if (depth > DEPTH_LIMIT) kept = "";
          depth--;
        }
      } else if (name) {
        ok = HTML_TAGS.has(name);
        let attrs = 0;
        if (ok)
          for (const a of m[3].matchAll(ATTR)) {
            attrs++;
            const attr = a[1].toLowerCase();
            if (!a[2] && !BARE_ATTRS.has(attr) && !/^(data|aria)-/.test(attr)) ok = false;
          }
        if (
          ok &&
          !attrs &&
          !ALONE_TAGS.has(name) &&
          !closesAfter(name, at) &&
          !PARENT_TAGS[name]?.some((parent) => closesAfter(parent, at))
        )
          ok = false;
        if (ok && SWALLOWING_TAGS.has(name) && !closesAfter(name, at)) ok = false;
        if (ok) tags.add(name);
        if (ok && name === "style") {
          // 스타일 내용은 글이 아니라 어차피 지운다. 뼈대에 넣지 않고 닫는 태그 뒤로 건너뛴다.
          // (넣으면 일부 브라우저가 ‘인라인 스타일을 CSP가 막았다’는 콘솔 오류를 글마다 남긴다. 적용되는 것은 없지만 소음이다.)
          STYLE_END.lastIndex = at + m[0].length;
          const end = STYLE_END.exec(text);
          const gt = end ? text.indexOf(">", end.index) : -1;
          if (gt >= 0) {
            from = gt + 1;
            continue;
          }
        }
        kept = `<${name}>`;
        // ‘<div/>’처럼 스스로 닫는 꼴은 세지 않는다(덜 세는 쪽은 해가 없다).
        if (ok && !FLAT_TAGS.has(name) && !m[0].endsWith("/>") && ++depth > DEPTH_LIMIT) kept = "";
      } else ok = true; // 문서 형식 선언(<!doctype …>)은 글이 아니므로 뺀다
    }
    if (ok) {
      html += kept;
      from = at + m[0].length;
    } else {
      html += "&lt;";
      from = at + 1;
    }
  }
  return { tags, html: html + text.slice(from) };
}
// 원문에 실제로 들어 있는 HTML 태그 이름들(소문자). 서식 변환 주의 표시에 쓴다.
export const htmlTags = (raw) => scanHtml(raw).tags;
// 읽기용 글. 태그가 하나도 없으면 원문 그대로다. HTML이면 글자만 남기되, 태그가 아닌 꺾쇠 글은 지우지 않는다.
// DOMParser로 만든 문서는 스크립트를 실행하지 않고 그림·글꼴도 불러오지 않는다. 결과는 언제나 글자(textContent)로만 쓴다.
export function plainText(raw) {
  const { tags, html } = scanHtml(raw);
  if (!tags.size) return raw;
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc
    .querySelectorAll("script,style,iframe,object,embed,svg,math")
    .forEach((n) => n.remove());
  doc.querySelectorAll("br").forEach((n) => n.replaceWith("\n"));
  doc
    .querySelectorAll("p,div,li,tr,h1,h2,h3,blockquote")
    .forEach((n) => n.append("\n"));
  doc.querySelectorAll("s,strike,del").forEach((n) => {
    n.prepend("[삭제 표시: ");
    n.append("]");
  });
  return doc.body.textContent;
}
export const organize = (text) =>
  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((x) => x.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
// 화면에 보여 줄 오류 문구. 이 앱이 만든 안내(한글)는 그대로 쓰고,
// 브라우저·라이브러리가 낸 영어 오류는 쉬운 안내 뒤에 기술 정보로만 덧붙인다.
export function friendly(error, fallback) {
  const message = String(error?.message ?? error ?? "");
  if (/[가-힣]/.test(message)) return message;
  return message ? `${fallback} (기술 정보: ${message.slice(0, 200)})` : fallback;
}
// 용량 한도를 사람이 읽는 단위로 적는다.
export function sizeLabel(bytes) {
  return bytes >= 1024 ** 2
    ? `${Math.round(bytes / 1024 ** 2)}MB`
    : `${Math.round(bytes / 1024)}KB`;
}
