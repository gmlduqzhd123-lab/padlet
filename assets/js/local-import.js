import { LIMITS } from "./config.js?v=2026.12.24";
import {
  validPath,
  plainText,
  htmlTags,
  organize,
  safeUrl,
  utf8,
  sizeLabel,
  friendly,
} from "./security.js?v=2026.12.24";
import { readBoards, readDate } from "./boards.js?v=2026.12.24";
// Worker가 화면으로 돌려보낼 오류 문구. 영어 오류는 쉬운 안내로 감싼다.
export const describeError = (error) =>
  friendly(
    error,
    "파일을 읽지 못했습니다. 파일이 손상되지 않았는지 확인하고 다시 올려 주세요.",
  );
// ‘작업 이어하기 파일’: 하던 작업(전체 게시물·선택·고친 글·표시 옵션·첨부 연결 상태)을 담은 JSON.
// 첨부파일 자체는 들어 있지 않고 파일 이름과 크기만 적혀 있다.
export const WORK_KIND = "padlet-organizer-work";
const WORK_BROKEN =
  "작업 이어하기 파일을 읽을 수 없습니다. 파일이 손상되었거나 직접 고쳐진 것 같습니다. 다른 이어하기 파일이나 원래 게시물 파일을 올려 주세요.";
const WORK_NEWER =
  "이 작업 이어하기 파일은 더 새로운 앱에서 저장한 것이라 열 수 없습니다. 페이지를 새로고침한 뒤 다시 올려 주세요.";
const SORTS = ["", "section", "author", "date", "title"];
const LINK_STATES = ["exact", "user_confirmed", "user_unlinked", "ambiguous", "unmatched"];
// 문집 설정(2026.12.18-5부터). 없으면 null. 글자는 길이를, 고르는 값은 목록을 확인하고 새 객체로 옮긴다.
// 학생별 포트폴리오 설정. 없으면(이전 파일) null, 모양이 틀리면 깨진 파일로 본다.
function readFolio(f) {
  if (f === null || f === undefined) return null;
  if (typeof f !== "object" || Array.isArray(f)) throw Error(WORK_BROKEN);
  if (f.title !== null && f.title !== undefined && (typeof f.title !== "string" || f.title.length > 200))
    throw Error(WORK_BROKEN);
  return { title: f.title || "", images: f.images !== false, files: f.files !== false };
}
function readBook(b) {
  if (b === null || b === undefined) return null;
  if (typeof b !== "object" || Array.isArray(b)) throw Error(WORK_BROKEN);
  const line = (v, max) => {
    if (v === null || v === undefined) return "";
    if (typeof v !== "string" || v.length > max) throw Error(WORK_BROKEN);
    return v;
  };
  return {
    title: line(b.title, 200),
    subtitle: line(b.subtitle, 200),
    editor: line(b.editor, 200),
    date: line(b.date, 200),
    preface: line(b.preface, 8000),
    group: ["section", "author", "board", "month", "none"].includes(b.group) ? b.group : "section",
    breaks: ["chapter", "post", "none"].includes(b.breaks) ? b.breaks : "chapter",
    toc: b.toc !== false,
    images: b.images !== false,
    large: b.large === true,
  };
}
// 파일에서 온 값은 믿지 않는다. 모양과 길이를 확인한 값만 새 객체로 옮긴다.
function readWork(j) {
  const text = (v, max) => {
    if (v === null || v === undefined) return "";
    if (typeof v !== "string" || v.length > max) throw Error(WORK_BROKEN);
    return v;
  };
  const id = (v, prefix) => {
    if (typeof v !== "string" || !new RegExp(`^${prefix}-\\d{3,7}$`).test(v))
      throw Error(WORK_BROKEN);
    return v;
  };
  const asset = (v) => {
    if (v === null || v === undefined) return null;
    if (
      typeof v !== "object" ||
      typeof v.path !== "string" ||
      !v.path ||
      v.path.length > 1000 ||
      !Number.isSafeInteger(v.size) ||
      v.size < 0
    )
      throw Error(WORK_BROKEN);
    return { path: v.path, size: v.size };
  };
  const project = j.project;
  if (
    !Array.isArray(project.attachments) ||
    project.posts.length > LIMITS.entries * 4 ||
    (j.links !== undefined && !Array.isArray(j.links)) ||
    (j.assets !== undefined && !Array.isArray(j.assets))
  )
    throw Error(WORK_BROKEN);
  const o = j.options && typeof j.options === "object" ? j.options : {};
  const links = new Map();
  for (const l of j.links || []) {
    if (!l || typeof l !== "object") throw Error(WORK_BROKEN);
    links.set(id(l.id, "A"), {
      match: LINK_STATES.includes(l.match) ? l.match : "unmatched",
      asset: asset(l.asset),
    });
  }
  const savedAt = text(j.savedAt, 40);
  return {
    savedAt: Number.isNaN(Date.parse(savedAt)) ? "" : savedAt,
    exportName: text(j.exportName, 200),
    boardTitle: text(project.board?.title, 300),
    options: {
      author: o.author !== false,
      date: o.date !== false,
      comments: o.comments === true,
      anonymize: o.anonymize === true,
      sort: SORTS.includes(o.sort) ? o.sort : "",
    },
    posts: project.posts.map((p) => {
      const from = p.provenance && typeof p.provenance === "object" ? p.provenance : {};
      return {
        id: id(p.id, "P"),
        selected: p.selected !== false,
        provenance: {
          sourceFile: text(from.sourceFile, 300),
          sheet: text(from.sheet, 300),
          row: Number.isSafeInteger(from.row) && from.row > 0 ? from.row : null,
        },
      };
    }),
    attachments: project.attachments.map((a) => {
      if (!a || typeof a !== "object") throw Error(WORK_BROKEN);
      const aid = id(a.id, "A");
      return { id: aid, ...(links.get(aid) || { match: "unmatched", asset: null }) };
    }),
    assets: (j.assets || []).slice(0, LIMITS.entries).map(asset).filter(Boolean),
    book: readBook(j.book),
    folio: readFolio(j.folio),
  };
}

export const fields = {
  title: "제목",
  body: "본문",
  section: "섹션",
  author: "작성자",
  date: "작성일",
  source: "원문 링크",
  attachment: "첨부 경로/링크",
  id: "원본 ID",
  comments: "댓글",
};
// 열 이름 후보. 띄어쓰기·대소문자·기호 차이는 무시하고 비교한다(headerKey).
// 실제 패들렛 내보내기 파일의 열 이름은 확인하지 못했으므로(UNVERIFIED) 흔한 표기를 넓게 받아 두고,
// 못 알아본 열은 화면에서 알려 사용자가 직접 연결하게 한다. 뜻이 겹치는 ‘링크’ 같은 이름은 넣지 않는다.
const aliases = {
  title: ["제목", "title", "subject", "주제", "게시물 제목", "post title"],
  body: [
    "본문",
    "body",
    "content",
    "text",
    "내용",
    "bodyhtml",
    "게시물 내용",
    "본문 내용",
    "description",
  ],
  section: ["섹션", "section", "column", "group", "모둠", "섹션 이름"],
  author: [
    "작성자",
    "author",
    "name",
    "글쓴이",
    "게시자",
    "작성자 이름",
    "author name",
    "posted by",
  ],
  date: [
    "작성일",
    "date",
    "created at",
    "created",
    "date created",
    "posted at",
    "작성 날짜",
    "작성일시",
    "작성 시간",
    "날짜",
    "게시일",
    "등록일",
    "생성일",
    "생성 날짜",
    "만든 날짜",
  ],
  source: [
    "원문 링크",
    "post url",
    "source",
    "url",
    "permalink",
    "게시물 링크",
    "게시물 주소",
    "게시물 url",
  ],
  attachment: [
    "첨부",
    "첨부파일",
    "첨부 경로/링크",
    "첨부 링크",
    "첨부파일 링크",
    "첨부 자료",
    "attachment",
    "attachments",
    "attachment url",
    "attachment link",
  ],
  id: ["id", "post id", "게시물 id"],
  comments: ["댓글", "댓글 내용", "comments", "comment"],
};
const headerKey = (h) =>
  String(h ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\s_\-·./():]+/g, "");
const aliasKeys = Object.fromEntries(
  Object.entries(aliases).map(([f, list]) => [f, list.map(headerKey)]),
);
export function suggest(headers) {
  return Object.fromEntries(
    Object.keys(fields).map((f) => [
      f,
      headers.findIndex((h) => aliasKeys[f].includes(headerKey(h))),
    ]),
  );
}
// 가져올 때 어디에도 연결되지 않아 버려지는 열 이름. 화면 안내에만 쓴다.
export function unusedColumns(headers, mapping) {
  const used = new Set(Object.values(mapping).filter((i) => i >= 0));
  return headers
    .map((h, i) => (used.has(i) ? "" : String(h ?? "").trim()))
    .filter(Boolean);
}
// 파일 하나에서 쓸 시트와 열 연결을 자동으로 정한다. 본문 열이 있는 첫 시트를 쓰고,
// 없으면 제목이나 첨부 열이 있는 첫 시트를 쓴다. 그것도 없으면 null.
export function pickSheet(table) {
  let fallback = null;
  for (let index = 0; index < table.sheets.length; index++) {
    const headers = table.sheets[index].rows[0] || [];
    const map = suggest(headers);
    if (map.body >= 0) return { index, map };
    if (!fallback && (map.title >= 0 || map.attachment >= 0)) fallback = { index, map };
  }
  return fallback;
}

// 자동으로 정한 열 연결에서 빠진 것을 적어, 자료가 말없이 빠지지 않게 한다.
export function boardNotes(table, pick) {
  const headers = table.sheets[pick.index].rows[0] || [];
  const notes = [];
  const missing = ["title", "body", "section", "author", "date", "attachment"]
    .filter((f) => pick.map[f] < 0)
    .map((f) => fields[f]);
  if (missing.length) notes.push(`${missing.join("·")} 열을 찾지 못해 그 정보 없이 합쳤습니다.`);
  const unused = unusedColumns(headers, pick.map);
  if (unused.length)
    notes.push(`쓰지 않은 열: ${unused.slice(0, 6).join(", ")}${unused.length > 6 ? ` 외 ${unused.length - 6}개` : ""}.`);
  if (table.sheets.length > 1)
    notes.push(`시트 ${table.sheets.length}개 가운데 ‘${table.sheets[pick.index].name}’ 시트를 읽었습니다.`);
  if (table.encodingAuto && table.encoding && table.encoding !== "utf-8")
    notes.push(`글자 인코딩을 ${String(table.encoding).toUpperCase()}(으)로 자동 판별했습니다.`);
  return notes;
}

export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [],
    cell = "",
    quote = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quote && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (quote || cell === "") quote = !quote;
      else cell += c;
    } else if (c === "," && !quote) {
      row.push(cell);
      cell = "";
    } else if ((c === "\n" || c === "\r") && !quote) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (quote)
    throw Error(
      "CSV 파일의 따옴표 짝이 맞지 않아 읽을 수 없습니다. 파일이 중간에 잘렸을 수 있습니다. 패들렛에서 다시 내보내거나 엑셀(XLSX)로 내보내 주세요.",
    );
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
// ZIP 안의 파일 이름 풀기. ‘UTF-8 이름’ 표시(일반 목적 비트 11)가 있으면 UTF-8이다.
// 표시가 없는 이름은 바이트를 추측으로 고치지 않고, 오류 없이 풀리는 첫 후보만 쓴다(CSV와 같은 순서):
// UTF-8 → 한국어 EUC-KR/CP949 → 둘 다 아니면 바이트를 한 글자씩 그대로 옮긴 이름(fflate와 같은 방식).
// raw는 fflate가 같은 항목에 붙여 주는 이름이다. 압축을 풀 때 이 값으로 다시 찾아 같은 이름을 쓴다.
export function zipEntryName(nameBytes, utf8Flag) {
  if (utf8Flag) {
    const name = new TextDecoder().decode(nameBytes);
    return { name, raw: name, encoding: "utf-8" };
  }
  let raw = "";
  for (let i = 0; i < nameBytes.length; i += 8192)
    raw += String.fromCharCode.apply(null, nameBytes.subarray(i, i + 8192));
  if (nameBytes.every((b) => b < 0x80)) return { name: raw, raw, encoding: "" };
  for (const encoding of ["utf-8", "euc-kr"]) {
    try {
      return { name: new TextDecoder(encoding, { fatal: true }).decode(nameBytes), raw, encoding };
    } catch {}
  }
  return { name: raw, raw, encoding: "" };
}
// 첨부 ZIP 안의 파일 이름을 EUC-KR로 읽었으면 CSV 인코딩처럼 화면에 알릴 문장(없으면 빈 글자).
// 한 파일 가져오기·여러 보드 합치기·첨부파일 추가·이어하기가 같은 문장을 쓴다.
export function zipNameNote(files) {
  const count = files.filter((f) => f.nameEncoding === "euc-kr").length;
  return count
    ? `첨부 ZIP 안의 파일 이름 ${count}개를 한국어 EUC-KR/CP949로 읽었습니다. 이름이 깨져 보이면 압축을 다시 만들어 올려 주세요.`
    : "";
}
// 이전 버전(2026.12.18-9까지)은 UTF-8 표시가 없는 ZIP의 한글 이름을 바이트마다 한 글자로 옮겨 적었다(예: ‘Ä·ÆäÀÎ.png’).
// 이어하기 파일에 그렇게 적힌 이름을 바이트로 되돌려 지금 방식(zipEntryName)으로 다시 읽는다.
// 그런 이름이 아니거나(U+00FF를 넘는 글자가 있음, 영문뿐임) 다시 읽어도 같으면 null.
function rereadOldZipName(path) {
  const bytes = new Uint8Array(path.length);
  let high = false;
  for (let i = 0; i < path.length; i++) {
    const code = path.charCodeAt(i);
    if (code > 0xff) return null;
    if (code > 0x7f) high = true;
    bytes[i] = code;
  }
  if (!high) return null;
  const name = zipEntryName(bytes, false).name;
  return name === path ? null : name;
}
// Stream decompression: count actual emitted bytes; never use unzipSync on untrusted archives.
export function unzipChecked(bytes, limits = LIMITS, label = "ZIP 파일") {
  const broken = `${label}을 열 수 없습니다. 파일이 손상되었거나 내려받다 끊겼을 수 있습니다. 다시 내려받아 올려 주세요.`;
  const tooMany = `${label} 안의 파일이 너무 많습니다(${limits.entries.toLocaleString("ko-KR")}개까지). 나눠서 올려 주세요.`;
  if (bytes.length > limits.input)
    throw Error(
      `${label}이 너무 큽니다(${sizeLabel(limits.input)}까지). 나눠서 올려 주세요.`,
    );
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 65557); p--)
    if (view.getUint32(p, true) === 0x06054b50) {
      end = p;
      break;
    }
  if (end < 0) throw Error(broken);
  const count = view.getUint16(end + 10, true);
  if (count > limits.entries) throw Error(tooMany);
  let pos = view.getUint32(end + 16, true);
  const seen = new Set(),
    rawSeen = new Set(),
    renamed = new Map();
  const duplicate = `${label} 안에 같은 이름의 파일이 두 번 들어 있어 열 수 없습니다. 압축을 다시 만들어 올려 주세요.`;
  for (let n = 0; n < count; n++) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50)
      throw Error(broken);
    const nameLen = view.getUint16(pos + 28, true),
      extra = view.getUint16(pos + 30, true),
      comment = view.getUint16(pos + 32, true);
    // 중복 검사와 실제 풀기가 같은 방식으로 푼 이름을 쓴다. 깨진 글자로 뭉개 비교하면 서로 다른 한글 이름이 같아 보인다.
    const entry = zipEntryName(
      bytes.subarray(pos + 46, pos + 46 + nameLen),
      !!(view.getUint16(pos + 8, true) & 0x800),
    );
    const name = entry.name;
    validPath(name.replace(/\/$/, ""));
    // rawSeen: 풀 때 fflate가 붙이는 이름이 겹치면 어느 항목인지 가릴 수 없으므로 함께 막는다.
    if (seen.has(name.normalize("NFC")) || rawSeen.has(entry.raw)) throw Error(duplicate);
    seen.add(name.normalize("NFC"));
    rawSeen.add(entry.raw);
    if (entry.name !== entry.raw) renamed.set(entry.raw, entry);
    if (view.getUint16(pos + 8, true) & 1)
      throw Error(
        `암호가 걸린 ${label}은 열 수 없습니다. 암호를 풀고 다시 올려 주세요.`,
      );
    const mode = view.getUint32(pos + 38, true) >>> 16;
    if ((mode & 0xf000) === 0xa000)
      throw Error(
        `${label} 안에 바로가기(링크) 파일이 있어 안전을 위해 열지 않았습니다. 일반 파일만 담아 다시 압축해 주세요.`,
      );
    pos += 46 + nameLen + extra + comment;
  }
  const files = [];
  let total = 0,
    items = 0;
  const unzip = new fflate.Unzip((file) => {
    if (++items > limits.entries) throw Error(tooMany);
    // 목록에서 다시 푼 이름이 있으면 그 이름을 쓰고, 경로 안전 검사는 최종 이름에 한다.
    const entry = renamed.get(file.name);
    const name = entry ? entry.name : file.name;
    const path = validPath(name.replace(/\/$/, ""));
    const chunks = [];
    let size = 0;
    file.ondata = (err, data, final) => {
      if (err) throw err;
      size += data.length;
      total += data.length;
      if (size > limits.file || total > limits.expanded)
        throw Error(
          `${label}의 압축을 풀면 용량이 너무 큽니다(파일 하나 ${sizeLabel(limits.file)}, 전체 ${sizeLabel(limits.expanded)}까지). 나눠서 올려 주세요.`,
        );
      chunks.push(data);
      if (final && !name.endsWith("/")) {
        const content = new Uint8Array(size);
        let offset = 0;
        for (const c of chunks) {
          content.set(c, offset);
          offset += c.length;
        }
        // 이름을 EUC-KR로 읽은 파일은 표시해 두었다가 화면에서 알린다.
        files.push({ path, bytes: content, ...(entry?.encoding === "euc-kr" ? { nameEncoding: "euc-kr" } : {}) });
      }
    };
    file.start();
  });
  unzip.register(fflate.UnzipInflate);
  for (let i = 0; i < bytes.length; i += 4096)
    unzip.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length);
  return files;
}
// CSV 글자 인코딩 판별. 바이트를 추측으로 고치지 않고, 오류 없이 해석되는 첫 후보만 쓴다.
// 순서: BOM → UTF-8 → 한국어 EUC-KR/CP949. 모두 실패하면 오류로 알린다.
export function decodeCsv(bytes, encoding = "auto") {
  const strict = (label) =>
    new TextDecoder(label, { fatal: true }).decode(bytes);
  if (encoding !== "auto") {
    try {
      return { text: strict(encoding), encoding };
    } catch {
      throw Error(
        `이 파일은 고른 인코딩(${encoding === "euc-kr" ? "한국어 EUC-KR/CP949" : String(encoding).toUpperCase()})으로는 읽을 수 없습니다. 다른 인코딩이나 ‘자동 감지’를 골라 주세요.`,
      );
    }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return { text: strict("utf-16le"), encoding: "utf-16le" };
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return { text: strict("utf-16be"), encoding: "utf-16be" };
  for (const label of ["utf-8", "euc-kr"]) {
    try {
      return { text: strict(label), encoding: label };
    } catch {}
  }
  throw Error(
    "CSV 글자 인코딩을 판별하지 못했습니다. 아래 설정에서 인코딩을 직접 선택하거나 엑셀(XLSX)로 내보내 주세요.",
  );
}
// 엑셀의 날짜 칸은 숫자와 표시 형식으로 저장된다. 표시 글자가 네 자리 해로 시작하지 않으면(미국식 10/20/26, 4/3/2026,
// 날·달 순서인 03/04/2026, 해가 빠진 3-Apr 등) 표시만으로는 달과 날을 가릴 수 없으므로,
// 칸에 든 값 그대로 ‘2026-10-20’(시각이 있으면 ‘2026-10-20 15:21’)으로 보여 준다.
// 칸에 없는 날짜·시각을 지어내지 않는다. 글자로 적힌 날짜와 해부터 적힌 표기(2026년 11월 2일, 2026-12-01 09:30)는 건드리지 않는다.
function showDateCell(cell, date1904) {
  if (cell.t !== "n" || typeof cell.z !== "string" || !(cell.v >= 1)) return;
  // 날짜 부분(년·일)이 있는 형식만. ‘h:mm’ 같은 시각·경과 시간 형식은 날짜가 아니다.
  if (!/[yd]/i.test(cell.z.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ""))) return;
  try {
    // ‘03/04/2026’은 브라우저가 3월 4일로 읽어 내지만 칸 값은 4월 3일일 수 있다. 해부터 적힌 표기만 믿는다.
    if (!XLSX.SSF.is_date(cell.z) || (/^\s*\d{4}\s*[-./년]/.test(cell.w ?? "") && readDate(cell.w))) return;
    const seconds = Math.round((cell.v - Math.floor(cell.v)) * 86400);
    const format =
      seconds % 86400 === 0 ? "yyyy-mm-dd" : seconds % 60 === 0 ? "yyyy-mm-dd hh:mm" : "yyyy-mm-dd hh:mm:ss";
    const shown = XLSX.SSF.format(format, cell.v, { date1904 });
    if (readDate(shown)) cell.w = shown;
  } catch {}
}
// 엑셀 시트 하나의 크기(.xlsx 형식의 한도). 이 밖의 칸 주소가 적힌 파일은 열지 않는다.
const SHEET_ROWS = 1048576,
  SHEET_COLS = 16384;
export async function readTable(file, encoding = "auto") {
  if (file.size > LIMITS.input)
    throw Error(
      `게시물 파일이 너무 큽니다(${sizeLabel(LIMITS.input)}까지). 패들렛에서 보드를 나눠 내보낸 뒤 올려 주세요.`,
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.csv$/i.test(file.name)) {
    const decoded = decodeCsv(bytes, encoding);
    return {
      sheets: [{ name: "CSV", rows: parseCsv(decoded.text), links: {} }],
      sourceFile: file.name,
      encoding: decoded.encoding,
      encodingAuto: encoding === "auto",
    };
  }
  if (/\.xlsx$/i.test(file.name)) {
    unzipChecked(bytes, LIMITS, "엑셀 파일");
    let wb;
    try {
      wb = XLSX.read(bytes, {
        type: "array",
        cellDates: false,
        cellFormula: false,
        cellHTML: false,
        // 날짜 칸을 알아보려면 칸의 표시 형식이 필요하다.
        cellNF: true,
      });
    } catch {
      throw Error(
        "엑셀 파일을 읽을 수 없습니다. 파일이 손상되었거나 엑셀(.xlsx) 형식이 아닐 수 있습니다. 패들렛에서 다시 내보내 올려 주세요.",
      );
    }
    return {
      sourceFile: file.name,
      sheets: wb.SheetNames.map((name) => {
        const ws = wb.Sheets[name];
        const date1904 = !!wb.Workbook?.WBProps?.date1904;
        // 시트에 적힌 범위(!ref)는 믿지 않는다. 범위만 XFD3000처럼 크게 적힌 작은 파일이 빈칸 수천만 개를 만들게 하므로,
        // 내용이나 링크가 실제로 있는 칸만 줄별로 모아 표를 만든다. 일의 양은 시트의 넓이가 아니라 내용이 있는 줄에 비례한다.
        let top = Infinity,
          left = Infinity,
          bottom = -1,
          right = -1;
        const linked = [],
          byRow = new Map();
        for (const addr of Object.keys(ws)) {
          if (addr.startsWith("!")) continue;
          const cell = ws[addr];
          const target = cell.l?.Target;
          if (!target && (cell.v === undefined || cell.v === null || cell.v === "")) continue;
          const c = XLSX.utils.decode_cell(addr);
          // 엑셀이 쓸 수 있는 칸(1,048,576줄 × 16,384열) 밖의 주소는 엑셀이 만든 파일에 없다.
          // 그대로 받으면 줄 번호만큼 긴 줄 목록을 만들게 되므로(작은 파일 하나가 수십 초·수백 MB) 여기서 멈춘다.
          if (!(c.r >= 0 && c.r < SHEET_ROWS && c.c >= 0 && c.c < SHEET_COLS))
            throw Error(
              `엑셀 시트 ‘${name}’에 엑셀이 쓸 수 있는 범위(${SHEET_ROWS.toLocaleString("ko-KR")}줄 · ${SHEET_COLS.toLocaleString("ko-KR")}열) 밖의 칸이 있어 열 수 없습니다. 파일이 손상되었거나 엑셀 형식에 맞지 않게 만들어진 파일일 수 있습니다. 엑셀에서 열어 다시 저장하거나 CSV로 내보내 올려 주세요.`,
            );
          if (c.r < top) top = c.r;
          if (c.r > bottom) bottom = c.r;
          if (c.c < left) left = c.c;
          if (c.c > right) right = c.c;
          if (target) linked.push([c, target]);
          showDateCell(cell, date1904);
          if (!byRow.has(c.r)) byRow.set(c.r, []);
          byRow.get(c.r).push([c.c, cell]);
        }
        if (bottom < 0) return { name, rows: [], links: {} };
        // 표가 A1에서 시작하지 않아도 적힌 시작 칸은 그대로 둔다(앞쪽 빈 줄·빈 열은 원래도 건너뛰지 않았다).
        let declared = null;
        try {
          declared = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]) : null;
        } catch {}
        const start = {
          r: Math.max(0, Math.min(top, declared?.s.r ?? top)),
          c: Math.max(0, Math.min(left, declared?.s.c ?? left)),
        };
        const width = right - start.c + 1;
        // 만들 칸 수: 첫 줄(열 이름)은 표 너비만큼, 나머지 줄은 그 줄의 마지막 내용 칸까지.
        // 멀리 떨어진 칸 하나(마지막 줄·마지막 열에 남은 글자)는 그 줄 하나만 길어질 뿐이라 그대로 읽는다.
        let cells = width;
        for (const [r, list] of byRow)
          if (r !== start.r) cells += list.reduce((far, [c]) => Math.max(far, c), 0) - start.c + 1;
        if (cells > LIMITS.sheetCells)
          throw Error(
            `엑셀 시트 ‘${name}’의 내용이 너무 넓게 퍼져 있어 열 수 없습니다(내용이 있는 줄 ${byRow.size.toLocaleString("ko-KR")}개, 가장 먼 칸은 ${width.toLocaleString("ko-KR")}번째 열). 멀리 떨어진 칸에 내용이 남아 있을 수 있습니다. 필요한 표만 새 엑셀 파일에 붙여 넣어 저장하거나 CSV로 내보내 올려 주세요.`,
          );
        // 빈 줄은 줄 번호(원본 위치·링크 자리)를 지키려고 남기되, 같은 빈 줄 하나를 함께 쓴다(줄마다 빈칸을 채우지 않는다).
        // 줄은 읽기만 한다. 이 빈 줄에 값을 넣으면 모든 빈 줄이 함께 바뀌므로 얼려 둔다.
        const blank = Object.freeze([]);
        const rows = new Array(bottom - start.r + 1).fill(blank);
        rows[0] = new Array(width).fill("");
        for (const [r, list] of byRow) {
          const row =
            r === start.r ? rows[0] : new Array(list.reduce((far, [c]) => Math.max(far, c), 0) - start.c + 1).fill("");
          // 칸에 보이는 글자 그대로(표시 형식 적용). 오류 칸(#N/A 등)과 값이 없는 칸은 전처럼 빈칸이다.
          for (const [c, cell] of list)
            if (cell.t !== "e" && cell.t !== "z" && cell.v !== undefined && cell.v !== null)
              row[c - start.c] = XLSX.utils.format_cell(cell);
          rows[r - start.r] = row;
        }
        const links = {};
        for (const [c, target] of linked) links[c.r - start.r + ":" + (c.c - start.c)] = target;
        return { name, rows, links };
      }),
    };
  }
  if (/\.json$/i.test(file.name)) {
    const notOurs =
      "이 JSON 파일은 열 수 없습니다. 이 앱이 저장한 ‘작업 이어하기 파일’이나, 저장한 폴더·ZIP 안의 ‘01_원문/원문데이터.json’만 다시 열 수 있습니다.";
    let j;
    try {
      j = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw Error(notOurs);
    }
    // ‘작업 이어하기 파일’은 전체 게시물과 선택·연결 상태를 함께 담고 있다.
    const isWork = j?.kind === WORK_KIND;
    if (isWork && j.workVersion !== 1) throw Error(WORK_NEWER);
    const src = isWork ? j.project : j;
    if (src?.schemaVersion !== "1.0" || !Array.isArray(src.posts))
      throw Error(isWork ? WORK_BROKEN : notOurs);
    let boards;
    try {
      boards = readBoards(src);
    } catch {
      throw Error(isWork ? WORK_BROKEN : notOurs);
    }
    const rows = [Object.keys(fields)];
    // 사용자가 직접 고친 정리본은 행 번호에 맞춰 따로 전달해 다시 열 때 되살린다.
    const edits = {};
    for (const p of src.posts) {
      if (typeof p?.bodyOriginal !== "string")
        throw Error(isWork ? WORK_BROKEN : notOurs);
      rows.push([
        p.titleOriginal ?? "",
        p.bodyOriginal,
        p.sectionName ??
          src.sections?.find((s) => s.id === p.sectionId)?.name ??
          "",
        p.authorOriginal ?? "",
        p.createdAtOriginal ?? "",
        p.sourceUrl ?? "",
        (
          p.attachmentRefs ??
          src.attachments
            ?.filter((a) => p.attachmentIds?.includes(a.id))
            .map((a) => a.reference || a.originalName || a.sourceUrl) ??
          []
        ).join("\n"),
        p.sourcePostId ?? "",
        p.commentsOriginal ?? "",
      ]);
      if (p.organizedEdited === true && typeof p.bodyOrganized === "string")
        edits[rows.length - 1] = p.bodyOrganized;
    }
    return {
      sourceFile: file.name,
      sheets: [
        // 이 앱이 저장한 글은 칸이 모두 비어 있어도(알아보지 못한 열에만 내용이 있던 글) 한 건으로 되살린다.
        // 건너뛰면 글 수와 번호가 저장 당시와 달라진다.
        { name: isWork ? "작업 이어하기" : "표준 JSON", rows, links: {}, edits, keepEmptyRows: true },
      ],
      ...(isWork ? { work: readWork(j) } : {}),
      // 여러 보드를 합친 자료였다면 보드 기록도 함께 넘긴다.
      boards,
    };
  }
  // 잘못된 종류의 파일을 올렸을 때는 무엇을 올려야 하는지까지 알려 준다.
  const howTo =
    "패들렛 [공유 → 내보내기]에서 ‘엑셀(XLSX)’ 또는 ‘CSV’로 저장한 파일을 올려 주세요.";
  if (/\.(pdf|png|jpe?g|gif|webp|heic)$/i.test(file.name))
    throw Error(
      `PDF·이미지로 내보낸 파일에서는 글을 읽어 올 수 없습니다. ${howTo}`,
    );
  if (/\.xls$/i.test(file.name))
    throw Error(
      "옛 엑셀(.xls) 형식은 열 수 없습니다. 엑셀에서 ‘다른 이름으로 저장’으로 .xlsx로 바꿔 올려 주세요.",
    );
  if (/\.zip$/i.test(file.name))
    throw Error(
      `ZIP 파일은 아래 ‘첨부 ZIP · 파일 추가’ 칸에 올려 주세요. 이 칸에는 게시물 파일을 올립니다. ${howTo}`,
    );
  throw Error(`이 파일 형식은 열 수 없습니다. ${howTo}`);
}
export async function readAssets(inputs) {
  const assets = [];
  let total = 0;
  for (const file of inputs) {
    if (file.size > LIMITS.input)
      throw Error(
        `첨부파일 ‘${file.name}’이 너무 큽니다(${sizeLabel(LIMITS.input)}까지). 나눠서 올려 주세요.`,
      );
    const bytes = new Uint8Array(await file.arrayBuffer());
    const list = /\.zip$/i.test(file.name)
      ? unzipChecked(bytes)
      : [{ path: validPath(file.name), bytes }];
    for (const a of list) {
      if (a.bytes.length > LIMITS.file)
        throw Error(
          `첨부파일 ‘${a.path}’이 ${sizeLabel(LIMITS.file)}를 넘어 올릴 수 없습니다. 이 파일은 빼고 다시 올려 주세요.`,
        );
      total += a.bytes.length;
      if (total > LIMITS.expanded || assets.length >= LIMITS.entries)
        throw Error(
          `첨부파일이 너무 크거나 많습니다(전체 ${sizeLabel(LIMITS.expanded)}, ${LIMITS.entries.toLocaleString("ko-KR")}개까지). 나눠서 올려 주세요.`,
        );
      assets.push({
        ...a,
        id: "F-" + String(assets.length + 1).padStart(4, "0"),
        input: file.name,
      });
    }
  }
  return assets;
}
export function kind(ref) {
  if (/\.(png|jpe?g|gif|webp)(?:$|\?)/i.test(ref)) return "image";
  if (/\.(mp4|webm|mov)(?:$|\?)/i.test(ref)) return "video";
  if (/\.(mp3|wav|m4a)(?:$|\?)/i.test(ref)) return "audio";
  if (/\.(pdf|hwpx?|docx?|xlsx?|pptx?|txt|csv|zip)(?:$|\?)/i.test(ref))
    return "document";
  return safeUrl(ref) ? "link" : "unknown";
}
// 글자로 옮기면 모양이 달라지는 태그(표·수식·삭제 표시)가 실제로 들어 있는지.
const hasLossyTag = (tags) => ["table", "math", "del", "s", "strike"].some((t) => tags.has(t));
export function normalize(table, sheetIndex, mapping, assets) {
  const sheet = table.sheets[sheetIndex],
    posts = [],
    attachments = [],
    sections = [];
  let textBytes = 0;
  // 첨부 대조용 색인은 한 번만 만든다(참조마다 전체 파일을 훑지 않는다).
  const index = assetIndex(assets);
  if (mapping.body < 0 && mapping.title < 0 && mapping.attachment < 0)
    throw Error(
      "제목·본문·첨부 가운데 적어도 하나는 어느 열인지 골라 주세요.",
    );
  for (let r = 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r];
    if (!sheet.keepEmptyRows && !row.some((x) => String(x) !== "")) continue;
    const value = (f) =>
      mapping[f] >= 0 ? String(row[mapping[f]] ?? "") : "";
    const raw = value("body");
    textBytes += utf8(raw).length;
    if (utf8(raw).length > LIMITS.post || textBytes > LIMITS.text)
      throw Error(
        `글이 너무 깁니다(글 하나 ${sizeLabel(LIMITS.post)}, 전체 ${sizeLabel(LIMITS.text)}까지). 보드를 나눠 내보낸 뒤 올려 주세요.`,
      );
    const plain = plainText(raw);
    const sectionName = value("section");
    let section = sections.find((s) => s.name === sectionName);
    if (!section) {
      section = {
        id: "S-" + String(sections.length + 1).padStart(3, "0"),
        name: sectionName,
      };
      sections.push(section);
    }
    const id = "P-" + String(posts.length + 1).padStart(4, "0");
    const p = {
      id,
      sourcePostId: value("id") || null,
      sectionId: section.id,
      titleOriginal: value("title") || null,
      bodyOriginal: raw,
      bodyPlain: plain,
      bodyOrganized: organize(plain),
      createdAtOriginal: value("date") || null,
      authorOriginal: value("author") || null,
      // 댓글 열은 원문과 읽기용 텍스트를 함께 보관한다. 문서에 넣을지는 사용자가 고른다(기본 제외).
      commentsOriginal: value("comments").trim() || null,
      commentsPlain: plainText(value("comments")).trim() || null,
      sourceUrl:
        sheet.links[r + ":" + mapping.source] || value("source") || null,
      provenance: {
        sourceFile: table.sourceFile,
        sheet: sheet.name,
        row: r + 1,
      },
      attachmentIds: [],
      selected: true,
      // 일반 글의 ‘x<s’ 같은 꺾쇠가 아니라 실제 태그일 때만 알린다.
      warnings: /<(table|math|del|s|strike)\b/i.test(raw) && hasLossyTag(htmlTags(raw))
        ? ["서식 변환 주의: 원문에서 표·수식·삭제 표시 확인"]
        : [],
    };
    if (typeof sheet.edits?.[r] === "string") {
      textBytes += utf8(sheet.edits[r]).length;
      if (utf8(sheet.edits[r]).length > LIMITS.post || textBytes > LIMITS.text)
        throw Error(
        `글이 너무 깁니다(글 하나 ${sizeLabel(LIMITS.post)}, 전체 ${sizeLabel(LIMITS.text)}까지). 보드를 나눠 내보낸 뒤 올려 주세요.`,
      );
      p.bodyOrganized = organize(sheet.edits[r]);
      p.organizedEdited = true;
    }
    const refs = (
      sheet.links[r + ":" + mapping.attachment] || value("attachment")
    )
      .split(/\r?\n|\s*;\s*/)
      .filter(Boolean);
    for (const ref of refs) {
      const a = {
        id: "A-" + String(attachments.length + 1).padStart(4, "0"),
        postIds: [id],
        reference: ref,
        originalName: ref.split("/").at(-1),
        mediaKind: kind(ref),
        sourceUrl: safeUrl(ref),
        assetId: null,
        match: { status: "unmatched", evidence: "파일 없음" },
        status: "manual_required",
        bytesReceived: 0,
        hash: null,
        integrity: "not-checked",
      };
      const candidates = findCandidates(ref, assets, index);
      if (candidates.length === 1) {
        a.assetId = candidates[0].id;
        a.match = {
          status: "exact",
          evidence: "유일한 정확 경로 또는 원본 파일명",
        };
        a.status = "discovered";
        a.bytesReceived = candidates[0].bytes.length;
      } else if (candidates.length > 1)
        a.match = {
          status: "ambiguous",
          evidence: "동일 이름 후보 " + candidates.length + "개",
        };
      else if (a.mediaKind === "link") {
        a.status = "linked_only";
        a.match.evidence = "외부 보기 링크만 보관";
      }
      p.attachmentIds.push(a.id);
      attachments.push(a);
    }
    posts.push(p);
  }
  return {
    schemaVersion: "1.0",
    projectId: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    sourceMode: "local",
    board: { title: table.sourceFile, provenance: "export-file" },
    coverage: {
      basis: "export-file",
      expectedPosts: null,
      observedPosts: posts.length,
      status: "unknown",
      warnings: ["원본 보드 전체 여부는 확인하지 않았습니다."],
    },
    sections,
    posts,
    attachments,
  };
}

const nfc = (s) => String(s).normalize("NFC");
const pushTo = (map, key, value) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};
// 올린 파일을 경로와 파일 이름으로 한 번 색인해 둔다. 첨부가 수천 개일 때 참조마다 전체를 훑지 않기 위해서다.
export function assetIndex(assets) {
  const byPath = new Map(),
    byName = new Map();
  for (const f of assets) {
    pushTo(byPath, nfc(f.path), f);
    pushTo(byName, nfc(f.path.split("/").at(-1)), f);
  }
  return { byPath, byName };
}
// 참조 문자열과 정확 경로 또는 유일한 파일명이 같은 확보 파일 후보를 찾는다.
export function findCandidates(ref, assets, index = assetIndex(assets)) {
  const exact = index.byPath.get(nfc(ref));
  if (exact) return exact;
  let name = String(ref).split("/").at(-1);
  try {
    name = decodeURIComponent(new URL(ref).pathname.split("/").at(-1));
  } catch {}
  return index.byName.get(nfc(name)) || [];
}

// 나중에 추가된 파일로 아직 연결되지 않은 첨부만 다시 대조한다.
// 이미 연결된 항목·사용자가 직접 해제한 항목·외부 링크는 건드리지 않는다.
export function relinkUnresolved(project, assets) {
  let linked = 0,
    ambiguous = 0;
  const index = assetIndex(assets);
  for (const a of project.attachments) {
    if (a.assetId || a.status === "linked_only") continue;
    if (a.match?.status === "user_unlinked") continue;
    const candidates = findCandidates(a.reference, assets, index);
    if (candidates.length === 1) {
      a.assetId = candidates[0].id;
      a.match = {
        status: "exact",
        evidence: "유일한 정확 경로 또는 원본 파일명 (추가 파일 대조)",
      };
      a.status = "discovered";
      a.bytesReceived = candidates[0].bytes.length;
      linked++;
    } else if (candidates.length > 1) {
      a.match = {
        status: "ambiguous",
        evidence: "동일 이름 후보 " + candidates.length + "개",
      };
      ambiguous++;
    }
  }
  return { linked, ambiguous };
}


const sameName = (a, b) =>
  a.split("/").at(-1).normalize("NFC") === b.split("/").at(-1).normalize("NFC");
// 이어하기 파일에 적힌 ‘이 첨부는 이 파일과 연결돼 있었다’는 기록(hints)을, 다시 올린 파일과 대조해 되살린다.
// 경로와 크기가 같은 파일, 없으면 이름과 크기가 같은 파일이 정확히 하나일 때만 연결한다.
// (크기만 같은 파일로는 잇지 않는다. 이름이 맞아야 한다.)
// 이번 화면에서 사용자가 직접 바꾼 연결(수동 연결·연결 해제)은 건드리지 않는다.
export function restoreLinks(project, assets, hints) {
  let linked = 0;
  if (!hints.size) return linked;
  // 크기로 한 번 묶어 두고, 기록마다 같은 크기의 파일만 본다.
  const bySize = new Map();
  for (const f of assets) pushTo(bySize, f.bytes.length, f);
  for (const a of project.attachments) {
    const h = hints.get(a.id);
    if (!h) continue;
    if (
      a.status === "linked_only" ||
      ["user_confirmed", "user_unlinked"].includes(a.match?.status)
    )
      continue;
    const sized = bySize.get(h.size) || [];
    let found = sized.filter(
      (f) => f.path.normalize("NFC") === h.path.normalize("NFC"),
    );
    if (!found.length) found = sized.filter((f) => sameName(f.path, h.path));
    // 이전 버전이 깨진 글자로 적어 둔 ZIP 안 이름은 지금 읽는 방식으로 다시 풀어 한 번 더 대조한다.
    const reread = found.length ? null : rereadOldZipName(h.path);
    if (reread) {
      found = sized.filter((f) => f.path.normalize("NFC") === reread.normalize("NFC"));
      if (!found.length) found = sized.filter((f) => sameName(f.path, reread));
    }
    if (found.length !== 1) continue;
    a.assetId = found[0].id;
    a.match =
      h.match === "user_confirmed"
        ? { status: "user_confirmed", evidence: "사용자 수동 연결 (이어하기 파일에서 되살림)" }
        : {
            status: "exact",
            evidence: reread
              ? "이어하기 파일에 적힌 파일과 이름(이전 버전이 적은 글자를 다시 읽음)·크기 일치"
              : "이어하기 파일에 적힌 파일과 이름·크기 일치",
          };
    a.status = "discovered";
    a.bytesReceived = found[0].bytes.length;
    hints.delete(a.id);
    linked++;
  }
  return linked;
}

// normalize()로 다시 만든 프로젝트 위에 이어하기 파일의 상태(선택, 원문 위치, 연결 해제, 연결 기록)를 얹는다.
// 게시물·첨부 번호가 저장 당시와 다르면 파일이 손상된 것으로 보고 멈춘다.
export function applyWork(project, work, assets) {
  if (
    work.posts.length !== project.posts.length ||
    work.attachments.length !== project.attachments.length
  )
    throw Error(WORK_BROKEN);
  project.posts.forEach((p, i) => {
    const w = work.posts[i];
    if (w.id !== p.id) throw Error(WORK_BROKEN);
    p.selected = w.selected;
    // 원문 추적: ‘어느 파일의 몇째 줄’은 이어하기 파일이 아니라 처음 올린 파일 기준으로 남긴다.
    if (w.provenance.sourceFile && w.provenance.row)
      p.provenance = { ...w.provenance };
  });
  if (work.boardTitle) project.board.title = work.boardTitle;
  const hints = new Map();
  project.attachments.forEach((a, i) => {
    const w = work.attachments[i];
    if (w.id !== a.id) throw Error(WORK_BROKEN);
    if (a.status === "linked_only") return;
    if (w.match === "user_unlinked") {
      a.assetId = null;
      a.match = { status: "user_unlinked", evidence: "사용자 연결 해제" };
      a.status = "manual_required";
      a.bytesReceived = 0;
    } else if (w.asset) {
      // 저장 당시 손으로 고른 연결은 이름이 같은 다른 파일로 대신하지 않는다. 같은 파일을 찾을 때까지 비워 둔다.
      if (w.match === "user_confirmed" && a.assetId) {
        a.assetId = null;
        a.match = { status: "unmatched", evidence: "이어하기 파일: 연결했던 파일을 다시 올리면 되살아남" };
        a.status = "manual_required";
        a.bytesReceived = 0;
      }
      hints.set(a.id, { path: w.asset.path, size: w.asset.size, match: w.match });
    }
  });
  const restored = restoreLinks(project, assets, hints);
  return { hints, restored };
}
