// 워드 문서(.docx) 만들기. 화면(DOM)에 의존하지 않는 계산만 둔다.
// .docx는 XML 파일 몇 개를 ZIP으로 묶은 것이다. 여기서는 그 XML과 넣을 파일 목록까지만 만들고, 묶는 일은 화면 모듈이 한다.
// 원문은 믿지 않는 자료다. 모든 글자는 XML 글자로만 넣고(태그·속성으로 읽히지 않게 바꾼다), XML에 둘 수 없는 제어 문자는 뺀다.
// 문서에는 링크·매크로·바깥 자료를 넣지 않는다. 그림은 사용자가 올린 파일의 바이트만 문서 안에 담는다.
import { utf8 } from "./security.js?v=2026.12.18-8";

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
// 그림은 96dpi로 보고 크기를 정한다(1px = 9525 EMU). A4에 여백 2.54cm를 뺀 폭과, 쪽 높이의 절반쯤까지만 키운다.
const EMU = 9525;
const MAX_W = 5731510;
const MAX_H = 5000000;
const NO_TITLE = "제목 없음";

// XML 1.0에 둘 수 없는 글자(제어 문자, 짝 없는 대리 문자 등)를 뺀다. 워드는 이런 글자가 하나라도 있으면 파일을 열지 못한다.
export const xmlSafe = (value) =>
  String(value ?? "").replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "");
export const xmlText = (value) =>
  xmlSafe(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// 한 문단 안의 글자. 줄바꿈은 줄 나눔으로, 탭은 탭으로 옮긴다.
function runs(text) {
  const out = [];
  xmlSafe(text)
    .split("\n")
    .forEach((line, i) => {
      if (i) out.push("<w:br/>");
      line.split("\t").forEach((part, j) => {
        if (j) out.push("<w:tab/>");
        if (part) out.push(`<w:t xml:space="preserve">${xmlText(part)}</w:t>`);
      });
    });
  return out.length ? `<w:r>${out.join("")}</w:r>` : "";
}
const para = (style, text, breakBefore) =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/>${breakBefore ? "<w:pageBreakBefore/>" : ""}</w:pPr>${runs(text)}</w:p>`;
// 본문: 빈 줄로 나뉜 덩어리마다 문단 하나, 덩어리 안의 줄바꿈은 줄 나눔.
const paragraphsOf = (text) =>
  String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((x) => x.replace(/^\n+|\n+$/g, ""))
    .filter((x) => x.trim());

// ── 문서의 뼈대(블록 목록) ─────────────────────────────────────────
// 블록: { style, text, breakBefore } 또는 { image: 파일 ID, name }.
//   style  Title · Subtitle · CoverSub · CoverTitle · CoverNote · Kicker · Heading1~3 · Meta · Body · Comment · TocChapter · TocPiece
//   Body와 Comment는 빈 줄을 기준으로 여러 문단이 된다.

// 보통 글모음(‘인쇄 · PDF로 저장’과 같은 내용).
//   doc = { title, basis, pieces:[{ title, meta, body, comments, attach }] }
export function plainBlocks(doc) {
  const blocks = [
    { style: "Title", text: doc.title },
    { style: "Subtitle", text: doc.basis },
  ];
  for (const p of doc.pieces) {
    blocks.push({ style: "Heading1", text: p.title }, { style: "Meta", text: p.meta }, { style: "Body", text: p.body });
    if (p.comments) blocks.push({ style: "Comment", text: p.comments });
    if (p.attach) blocks.push({ style: "Meta", text: p.attach });
  }
  return blocks;
}

// 문집: 표지 → 머리말 → 차례 → 본문. settings와 model은 book.js의 것, outline은 bookOutline(model).
export function bookBlocks(settings, model, outline) {
  const blocks = [];
  if (settings.subtitle) blocks.push({ style: "CoverSub", text: settings.subtitle });
  blocks.push({ style: "CoverTitle", text: settings.title });
  for (const line of [settings.editor, settings.date]) if (line) blocks.push({ style: "CoverNote", text: line });
  if (settings.preface) blocks.push({ style: "Heading1", text: "머리말", breakBefore: true }, { style: "Body", text: settings.preface });
  if (settings.toc) {
    blocks.push({ style: "Heading1", text: "차례", breakBefore: true });
    for (const line of outline)
      blocks.push(
        line.kind === "chapter"
          ? { style: "TocChapter", text: `${line.text} (${line.count}편)` }
          : { style: "TocPiece", text: `${line.no}. ${line.text}` + (line.byline ? ` — ${line.byline}` : "") },
      );
  }
  // 본문은 새 쪽에서 시작한다. 그 뒤로는 고른 쪽 나눔을 따른다: 묶음마다(chapter) · 글마다(post) · 이어서(none).
  let first = true;
  for (const c of model.chapters) {
    let opened = false;
    if (c.title) {
      blocks.push({ style: "Heading1", text: c.title, breakBefore: first || settings.breaks !== "none" });
      first = false;
      opened = true;
    }
    c.pieces.forEach((p, i) => {
      // 묶음의 첫 글은 묶음 제목과 같은 쪽에 둔다.
      const breakBefore = first || (settings.breaks === "post" && !(opened && i === 0));
      blocks.push({ style: model.grouped ? "Heading2" : "Heading1", text: `${p.no}. ${p.title}`, breakBefore });
      first = false;
      const by = [p.byline, p.date].filter(Boolean).join(" · ");
      if (by) blocks.push({ style: "Meta", text: by });
      if (p.body) blocks.push({ style: "Body", text: p.body });
      for (const pic of p.images) blocks.push({ image: pic.assetId, name: pic.name });
      if (p.comments) blocks.push({ style: "Comment", text: "댓글\n" + p.comments });
    });
  }
  return blocks;
}

// 학생별 포트폴리오: 학생마다 새 쪽에서 시작한다. model은 folio.js의 것, students는 넣을 학생 묶음.
export function folioBlocks(model, students, countOf) {
  const blocks = [];
  students.forEach((s, i) => {
    if (model.title) blocks.push({ style: "Kicker", text: model.title, breakBefore: i > 0 });
    blocks.push(
      { style: "Heading1", text: s.label, breakBefore: i > 0 && !model.title },
      { style: "Meta", text: countOf(s) + (s.note ? " · " + s.note : "") },
    );
    for (const p of s.pieces) {
      blocks.push({ style: "Heading2", text: p.title || NO_TITLE });
      const meta = [p.section, p.date].filter(Boolean).join(" · ");
      if (meta) blocks.push({ style: "Meta", text: meta });
      if (p.body) blocks.push({ style: "Body", text: p.body });
      for (const pic of p.images) blocks.push({ image: pic.assetId, name: pic.name });
      const names = [...p.files.map((f) => f.name), ...p.missing.map((n) => `${n} (올린 파일 없음)`)];
      if (names.length) blocks.push({ style: "Meta", text: "첨부 파일: " + names.join(", ") });
      if (p.comments) blocks.push({ style: "Comment", text: "댓글\n" + p.comments });
    }
  });
  return blocks;
}

// 문서 안 파일들의 크기 합(묶기 전 어림).
export const docxBytes = (files) => [...files.values()].reduce((sum, bytes) => sum + bytes.length, 0);
// 블록에 쓰인 그림 파일 ID(겹치지 않게).
export const blockImages = (blocks) => [...new Set(blocks.filter((b) => b.image).map((b) => b.image))];

// ── XML ────────────────────────────────────────────────────────────
const NS_W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const NS_R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function drawing(rid, no, name, width, height) {
  const scale = Math.min(1, MAX_W / (width * EMU), MAX_H / (height * EMU));
  const cx = Math.max(1, Math.round(width * EMU * scale)),
    cy = Math.max(1, Math.round(height * EMU * scale));
  const alt = xmlText(name);
  return (
    `<w:p><w:pPr><w:pStyle w:val="Picture"/></w:pPr><w:r><w:drawing>` +
    `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
    `<wp:docPr id="${no}" name="그림 ${no}" descr="${alt}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${no}" name="그림 ${no}" descr="${alt}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
  );
}

// 글자 크기는 반 포인트 단위다. base는 본문 크기(보통 11pt = 22, 큰 글씨 14pt = 28).
function stylesXml(base) {
  const size = (ratio) => {
    const n = Math.round(base * ratio);
    return `<w:sz w:val="${n}"/><w:szCs w:val="${n}"/>`;
  };
  const font = '<w:rFonts w:ascii="맑은 고딕" w:eastAsia="맑은 고딕" w:hAnsi="맑은 고딕" w:cs="맑은 고딕"/>';
  const style = (id, name, pPr, rPr, extra = "") =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>${extra}<w:qFormat/>` +
    `<w:pPr>${pPr}</w:pPr><w:rPr>${rPr}</w:rPr></w:style>`;
  const heading = (n, ratio, before) =>
    style(
      "Heading" + n,
      "heading " + n,
      `<w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="100"/><w:outlineLvl w:val="${n - 1}"/>`,
      `<w:b/><w:bCs/>${size(ratio)}`,
    );
  return (
    HEAD +
    `<w:styles ${NS_W}><w:docDefaults><w:rPrDefault><w:rPr>${font}${size(1)}<w:lang w:val="en-US" w:eastAsia="ko-KR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="324" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
    style("Title", "Title", '<w:spacing w:before="0" w:after="80"/>', `<w:b/><w:bCs/>${size(1.9)}`) +
    style("Subtitle", "Subtitle", '<w:spacing w:before="0" w:after="320"/>', `<w:color w:val="555555"/>${size(0.9)}`) +
    heading(1, 1.45, 360) +
    heading(2, 1.2, 280) +
    heading(3, 1.08, 220) +
    style("Body", "Body Text", '<w:spacing w:after="140"/>', "") +
    style("Meta", "글 정보", '<w:spacing w:after="120"/>', `<w:color w:val="555555"/>${size(0.86)}`) +
    style("Comment", "댓글", '<w:spacing w:before="60" w:after="120"/><w:ind w:left="360"/>', `<w:color w:val="444444"/>${size(0.9)}`) +
    style("Picture", "그림", '<w:spacing w:before="120" w:after="120"/><w:jc w:val="center"/>', "") +
    style("CoverSub", "표지 윗줄", '<w:spacing w:before="1200" w:after="120"/><w:jc w:val="center"/>', `<w:color w:val="555555"/>${size(1.15)}`) +
    style("CoverTitle", "표지 제목", '<w:spacing w:before="1600" w:after="2400"/><w:jc w:val="center"/>', `<w:b/><w:bCs/>${size(2.6)}`) +
    style("CoverNote", "표지 아랫줄", '<w:spacing w:after="80"/><w:jc w:val="center"/>', size(1.1)) +
    style("Kicker", "묶음 제목", '<w:spacing w:before="0" w:after="60"/><w:jc w:val="center"/>', `<w:color w:val="555555"/>${size(0.9)}`) +
    style("TocChapter", "차례 묶음", '<w:spacing w:before="200" w:after="60"/>', "<w:b/><w:bCs/>") +
    style("TocPiece", "차례 글", '<w:spacing w:after="40"/><w:ind w:left="360"/>', "") +
    `</w:styles>`
  );
}

// 블록 목록을 .docx 안의 파일들로 바꾼다.
//   options.title       문서 속성의 제목.
//   options.large       큰 글씨(본문 14pt).
//   options.pageNumbers 쪽 아래 가운데에 쪽 번호. options.cover가 참이면 첫 쪽(표지)에는 찍지 않는다.
//   options.pictureOf   (파일 ID) → { bytes, ext:"png"|"jpeg"|"gif", width, height } 또는 null(넣을 수 없는 그림).
// 돌려주는 값: { files: Map(경로 → 바이트), images: 넣은 그림 수, dropped: [넣지 못한 그림 이름] }
export function docxFiles(blocks, options = {}) {
  const files = new Map();
  const media = new Map(); // 파일 ID → { rid, path }
  const exts = new Set();
  const dropped = [];
  let images = 0;
  const body = [];
  for (const b of blocks) {
    if (b.image) {
      const pic = options.pictureOf?.(b.image);
      if (!pic || !["png", "jpeg", "gif"].includes(pic.ext) || !(pic.width > 0) || !(pic.height > 0) || !pic.bytes?.length) {
        dropped.push(String(b.name ?? ""));
        continue;
      }
      if (!media.has(b.image)) {
        const n = media.size + 1;
        const path = `media/image${n}.${pic.ext}`;
        media.set(b.image, { rid: "rIdImg" + n, path });
        files.set("word/" + path, pic.bytes);
        exts.add(pic.ext);
      }
      images++;
      body.push(drawing(media.get(b.image).rid, images, b.name, pic.width, pic.height));
    } else if (b.style === "Body" || b.style === "Comment") {
      paragraphsOf(b.text).forEach((t, i) => body.push(para(b.style, t, b.breakBefore && i === 0)));
    } else body.push(para(b.style, String(b.text ?? "").replace(/\r\n?/g, "\n"), b.breakBefore));
  }
  const numbered = !!options.pageNumbers;
  const section =
    "<w:sectPr>" +
    (numbered ? '<w:footerReference w:type="default" r:id="rIdFooter"/>' : "") +
    '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>' +
    (numbered && options.cover ? "<w:titlePg/>" : "") +
    "</w:sectPr>";
  files.set(
    "word/document.xml",
    utf8(
      HEAD +
        `<w:document ${NS_W} ${NS_R} xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
        `<w:body>${body.join("")}${section}</w:body></w:document>`,
    ),
  );
  files.set("word/styles.xml", utf8(stylesXml(options.large ? 28 : 22)));
  files.set(
    "word/settings.xml",
    utf8(
      HEAD +
        `<w:settings ${NS_W}><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>` +
        `<w:themeFontLang w:val="en-US" w:eastAsia="ko-KR"/></w:settings>`,
    ),
  );
  if (numbered)
    files.set(
      "word/footer1.xml",
      utf8(
        HEAD +
          `<w:ftr ${NS_W}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r>` +
          `<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>` +
          `<w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`,
      ),
    );
  const rel = (id, type, target) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`;
  files.set(
    "word/_rels/document.xml.rels",
    utf8(
      HEAD +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        rel("rIdStyles", "styles", "styles.xml") +
        rel("rIdSettings", "settings", "settings.xml") +
        (numbered ? rel("rIdFooter", "footer", "footer1.xml") : "") +
        [...media.values()].map((m) => rel(m.rid, "image", m.path)).join("") +
        `</Relationships>`,
    ),
  );
  files.set(
    "_rels/.rels",
    utf8(
      HEAD +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        rel("rId1", "officeDocument", "word/document.xml") +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
        `</Relationships>`,
    ),
  );
  // 문서 속성에는 제목만 적는다. 만든 사람·시각·기기 정보는 넣지 않는다.
  files.set(
    "docProps/core.xml",
    utf8(
      HEAD +
        `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">` +
        `<dc:title>${xmlText(String(options.title ?? "").replace(/\s+/g, " "))}</dc:title></cp:coreProperties>`,
    ),
  );
  const types = { png: "image/png", jpeg: "image/jpeg", gif: "image/gif" };
  const part = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  files.set(
    "[Content_Types].xml",
    utf8(
      HEAD +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        [...exts].map((e) => `<Default Extension="${e}" ContentType="${types[e]}"/>`).join("") +
        `<Override PartName="/word/document.xml" ContentType="${part}.document.main+xml"/>` +
        `<Override PartName="/word/styles.xml" ContentType="${part}.styles+xml"/>` +
        `<Override PartName="/word/settings.xml" ContentType="${part}.settings+xml"/>` +
        (numbered ? `<Override PartName="/word/footer1.xml" ContentType="${part}.footer+xml"/>` : "") +
        `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
        `</Types>`,
    ),
  );
  return { files, images, dropped };
}
