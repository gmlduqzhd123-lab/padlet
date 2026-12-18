// 학생별 포트폴리오 화면. 체크한 글을 학생별로 모아 학생마다 새 쪽에서 시작하는 인쇄 문서나
// 학생별 파일 묶음(ZIP)·개별 HTML·워드 문서로 만든다. 계산과 파일 내용은 folio.js가, 워드 문서는 ui-word.js·docx.js가 만든다.
// 어디로 보내지 않는다. 인쇄·저장 여부는 브라우저에서 사용자가 정하며 앱은 인쇄 창을 열었다는 것과 다운로드 시작까지만 안다.
import {
  FOLIO_DEFAULTS,
  cleanFolio,
  folioGroups,
  folioModel,
  folioCount,
  folioHtml,
  folioWeight,
  folioPackage,
} from "./folio.js?v=2026.12.18-9";
import { LIMITS } from "./config.js?v=2026.12.18-9";
import { friendly, safeName, sizeLabel, utf8 } from "./security.js?v=2026.12.18-9";
import { makeZip } from "./export.js?v=2026.12.18-9";
import { S } from "./ui-state.js?v=2026.12.18-9";
import { $, text, node, download } from "./ui-dom.js?v=2026.12.18-9";
import { orderedPosts, options, shownAuthor, checkSave } from "./ui-view.js?v=2026.12.18-9";
import { setBusy } from "./ui-project.js?v=2026.12.18-9";
import { showOnlyPosts } from "./ui-list.js?v=2026.12.18-9";
import { getSafeImageMime } from "./ui-detail.js?v=2026.12.18-9";
import { rosterResult } from "./ui-roster.js?v=2026.12.18-9";
import { clearCustomPrint, startCustomPrint, pictureFigure, settlePictures } from "./ui-print.js?v=2026.12.18-9";
import { wordFile, studentWord, saveStudentWord } from "./ui-word.js?v=2026.12.18-9";

// 이름은 그림인데 열어 보니 그림이 아니었던 파일(바이트 묶음으로 기억). 그림 대신 첨부 파일로 적는다.
let notPictures = new WeakSet(),
  looked = new WeakSet();
// 화면의 학생 목록은 여기까지만 그린다(작성자 표기가 아주 많은 보드에서 화면이 길어지지 않게). 인쇄·ZIP에는 모두 들어간다.
const LIST_LIMIT = 100;

// 지금 화면에 적힌 포트폴리오 설정. 이어하기 파일에 넣을 때도 쓴다. 나누는 기준은 명단이 탭에만 있으므로 넣지 않는다.
export function folioState() {
  return cleanFolio({
    title: $("folioTitle").value,
    images: $("folioImages").checked,
    files: $("folioFiles").checked,
  });
}

// 이어하기 파일에서 온 설정을 화면에 되살린다. 값이 없으면 기본값이다.
export function applyFolio(saved) {
  const f = cleanFolio(saved || FOLIO_DEFAULTS);
  $("folioTitle").value = f.title;
  $("folioImages").checked = f.images;
  $("folioFiles").checked = f.files;
  refreshFolio();
}

// 처음으로 돌아갈 때: 적어 둔 제목과 설정을 지운다.
export function resetFolio() {
  notPictures = new WeakSet();
  looked = new WeakSet();
  if (S.printMode === "folio") clearCustomPrint();
  $("folioBasis").value = "author";
  applyFolio(null);
  $("folioDrawer").open = false;
  text("folioStatus", "");
  text("folioBrief", "");
  text("folioSummary", "");
  text("folioBasisNote", "");
  $("folioList").replaceChildren();
}

// 글마다 연결된 파일. 그릴 수 있는 그림(PNG·JPG·GIF·WEBP)과 그 밖의 파일, 올린 파일이 없는 첨부를 나눈다.
function linkedFiles() {
  const byId = new Map(S.assets.map((f) => [f.id, f]));
  const links = new Map();
  const of = (id) => {
    if (!links.has(id)) links.set(id, { files: [], missing: [] });
    return links.get(id);
  };
  for (const a of S.project.attachments) {
    const f = a.assetId ? byId.get(a.assetId) : null;
    const name = (f && f.name) || a.originalName || a.reference || "이름 없는 첨부";
    for (const id of a.postIds) {
      const link = of(id);
      if (!f || !f.bytes?.length) {
        if (!link.missing.includes(name)) link.missing.push(name);
      } else if (!link.files.some((x) => x.assetId === f.id))
        link.files.push({ assetId: f.id, name, image: !!getSafeImageMime(f.path || f.name) && !notPictures.has(f.bytes) });
    }
  }
  return links;
}

// ‘명단대로’는 제출 현황에서 대조를 마쳤고 이름 가리기를 끈 때에만 쓸 수 있다(명단의 이름이 그대로 나오기 때문).
function basisNow() {
  const hasRoster = !!rosterResult();
  const masked = $("anonymizeAuthors").checked;
  const option = $("folioBasis").querySelector('option[value="roster"]');
  option.disabled = !hasRoster || masked;
  if (option.disabled && $("folioBasis").value === "roster") $("folioBasis").value = "author";
  text(
    "folioBasisNote",
    !hasRoster
      ? "‘제출 현황’에서 명단과 대조하면 명단 순서대로, 표기가 다른 이름도 한 학생으로 모을 수 있습니다."
      : masked
        ? "이름 가리기를 켠 동안에는 명단의 실제 이름이 나오지 않도록 ‘작성자 칸에 적힌 이름대로’만 모읍니다."
        : $("folioBasis").value === "roster"
          ? "제출 현황의 대조 결과(직접 정한 연결 포함)대로 모읍니다. 이름이 같다는 것 말고 본인 여부를 확인한 것은 아닙니다."
          : "",
  );
  return $("folioBasis").value;
}

function currentModel() {
  const settings = folioState();
  const view = options();
  const basis = basisNow();
  const posts = orderedPosts($("sortOrder").value).filter((p) => p.selected);
  settings.title = settings.title || $("exportName").value.trim();
  const grouping = folioGroups(posts, {
    basis,
    authorOf: shownAuthor,
    students: basis === "roster" ? rosterResult().students : null,
  });
  return {
    settings,
    model: folioModel(S.project, grouping, settings, { date: view.date, comments: view.comments }, linkedFiles()),
  };
}

// 문서에 넣을 그림을 실제로 열어 본다. 열 수 없는 파일은 기억해 두고, 그런 파일이 있었으면 뼈대를 다시 만든다.
// 돌려주는 값: { settings, model, refused } refused는 이번에 새로 찾은 ‘그림이 아닌 파일’ 수. 워드 저장(ui-word)도 같은 것을 쓴다.
export async function folioNow() {
  const first = currentModel();
  if (typeof createImageBitmap !== "function") return { ...first, refused: 0 };
  let refused = 0;
  for (const s of first.model.students)
    for (const p of s.pieces)
      for (const pic of p.images) {
        const f = assetOf(pic.assetId);
        if (looked.has(f.bytes)) continue;
        looked.add(f.bytes);
        try {
          (await createImageBitmap(new Blob([f.bytes], { type: getSafeImageMime(f.path || f.name) }))).close();
        } catch {
          notPictures.add(f.bytes);
          refused++;
        }
      }
  return { ...(refused ? currentModel() : first), refused };
}
export const refusedNote = (n) => (n ? ` 이름은 그림이지만 열 수 없는 파일 ${n}개는 그리지 않고 첨부 파일로 적었습니다.` : "");

function actionButton(label, name, run) {
  const b = node("button", label);
  b.type = "button";
  b.className = "link-btn folio-action";
  b.setAttribute("aria-label", `${name}: ${label}`);
  b.onclick = run;
  return b;
}

// 화면의 요약과 학생 목록. 접이식 메뉴가 열려 있을 때만 그린다.
export function refreshFolio() {
  if (!S.project) return;
  const { model } = currentModel();
  text("folioBrief", model.students.length ? `· 학생 ${model.known}명` : "");
  if (!$("folioDrawer").open) return;
  const list = $("folioList");
  list.replaceChildren();
  if (!model.students.length) {
    text("folioSummary", "체크한 글이 없습니다. 학생별로 모을 글을 목록에서 체크해 주세요.");
    return;
  }
  const unknown = model.students.find((s) => !s.known);
  const parts = [`학생 ${model.known}명`, `글 ${model.posts}편`];
  if (model.images) parts.push(`그림 ${model.images}장`);
  if (model.files) parts.push(`첨부 파일 ${model.files}개`);
  if (unknown) parts.push(`${unknown.label} ${unknown.posts}편(맨 뒤에 따로 모음)`);
  if (model.absent) parts.push(`명단에 있지만 체크한 글이 없는 학생 ${model.absent}명(빈 쪽을 만들지 않음)`);
  text("folioSummary", parts.join(" · "));
  for (const s of model.students.slice(0, LIST_LIMIT)) {
    const li = node("li");
    const who = node("span");
    who.className = "roster-review-what";
    who.append(node("strong", s.label), ` ${folioCount(s)}`);
    if (s.note) who.append(node("small", " " + s.note));
    const ids = s.pieces.map((p) => p.id);
    li.append(
      who,
      actionButton("글 보기", s.label, () => showOnlyPosts(`‘${s.label}’의 글 ${ids.length}편만 보는 중`, ids)),
      actionButton("인쇄", s.label, () => printFolio(s.no)),
      actionButton("파일 받기", s.label, () => saveOne(s.no)),
      actionButton("워드 받기", s.label, () => saveStudentWord(s.no)),
    );
    list.append(li);
  }
  if (model.students.length > LIST_LIMIT) {
    const more = node("li", `… 이 뒤로 ${model.students.length - LIST_LIMIT}명이 더 있습니다. 전체 인쇄와 ZIP에는 모두 들어갑니다.`);
    more.className = "folio-more";
    list.append(more);
  }
}

// 인쇄 전용 문서에 학생별 쪽을 만든다. 글은 모두 글자로만 넣는다.
function buildFolio(model, students) {
  const doc = startCustomPrint("folio", "folio-doc");
  const pictures = [];
  for (const s of students) {
    const page = node("section");
    page.className = "folio-student";
    if (model.title) {
      const kicker = node("p", model.title);
      kicker.className = "folio-kicker";
      page.append(kicker);
    }
    const count = node("p", folioCount(s) + (s.note ? " · " + s.note : ""));
    count.className = "folio-count";
    page.append(node("h1", s.label), count);
    for (const p of s.pieces) {
      const piece = node("article");
      piece.className = "folio-piece";
      piece.append(node("h2", p.title));
      const meta = [p.section, p.date].filter(Boolean).join(" · ");
      if (meta) {
        const line = node("p", meta);
        line.className = "folio-meta";
        piece.append(line);
      }
      const body = node("div", p.body);
      body.className = "folio-text";
      piece.append(body);
      for (const pic of p.images) {
        const made = pictureFigure(pic.assetId, pic.name, "folio-figure");
        piece.append(made.figure);
        pictures.push(made);
      }
      const names = [...p.files.map((f) => f.name), ...p.missing.map((n) => `${n} (올린 파일 없음)`)];
      if (names.length) {
        const files = node("p", "첨부 파일: " + names.join(", "));
        files.className = "folio-meta folio-files";
        piece.append(files);
      }
      if (p.comments) {
        const comments = node("div", p.comments);
        comments.className = "folio-text folio-comments";
        piece.append(comments);
      }
      page.append(piece);
    }
    doc.append(page);
  }
  return pictures;
}

// only: 학생 번호(목록의 ‘인쇄’). 없으면 모든 학생.
async function printFolio(only) {
  if (S.busy) return;
  setBusy(true);
  try {
    checkSave();
    const { model, refused } = await folioNow();
    const students = only ? model.students.filter((s) => s.no === only) : model.students;
    if (!students.length) throw Error("인쇄할 학생 묶음을 찾지 못했습니다. 목록을 다시 확인해 주세요.");
    const dropped = await settlePictures(buildFolio(model, students));
    text(
      "folioStatus",
      (only
        ? `🖨️ ‘${students[0].label}’의 글 ${students[0].posts}편을 모은 인쇄 창을 열었습니다.`
        : `🖨️ 학생 묶음 ${students.length}개(글 ${model.posts}편)의 인쇄 창을 열었습니다. 학생마다 새 쪽에서 시작합니다.`) +
        " PDF로 남기려면 인쇄 창의 대상(프린터)에서 ‘PDF로 저장’을 고르세요. 실제 인쇄·저장 여부는 앱이 확인하지 못합니다." +
        refusedNote(refused) +
        (dropped ? ` 그림 ${dropped}장은 열 수 없어 뺐습니다.` : ""),
    );
    setBusy(false);
    window.print();
  } catch (e) {
    clearCustomPrint();
    text("folioStatus", friendly(e, "포트폴리오를 만들지 못했습니다. 다시 시도해 주세요."));
  } finally {
    setBusy(false);
    refreshFolio();
  }
}

const assetOf = (id) => S.assets.find((f) => f.id === id);
const dataOf = (id) => {
  const f = assetOf(id);
  const mime = f && getSafeImageMime(f.path || f.name);
  return mime && f.bytes?.length ? { mime, bytes: f.bytes } : null;
};
const baseName = () => {
  const custom = $("exportName").value.trim();
  return custom ? safeName(custom) : "패들렛";
};
const STARTED = " 다운로드 시작만 확인했으며 디스크 저장 여부는 브라우저 다운로드 목록에서 확인하세요. 학생 이름과 글이 들어 있는 파일입니다.";
const tooBig = (size) =>
  `학생별 묶음이 ${sizeLabel(LIMITS.zip)}를 넘어 ZIP 하나로 만들 수 없습니다(어림 ${sizeLabel(size)}). ‘첨부 파일도 ZIP에 넣기’나 ‘연결된 그림 넣기’를 끄거나, 글의 체크를 줄여 나눠 받아 주세요.`;
// 화면이 ‘처리 중’을 먼저 그리게 한 박자 쉰다.
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

// 학생 한 명의 글모음 HTML 하나만 받는다.
async function saveOne(no) {
  if (S.busy) return;
  setBusy(true);
  try {
    checkSave();
    await breathe();
    const { model, refused } = await folioNow();
    const s = model.students.find((x) => x.no === no);
    if (!s) throw Error("받을 학생 묶음을 찾지 못했습니다. 목록을 다시 확인해 주세요.");
    const name = `${safeName(s.label)}_글모음.html`;
    download(utf8(folioHtml(model.title, s, dataOf)), name, "text/html;charset=utf-8");
    text("folioStatus", `✅ '${name}' 다운로드가 시작되었습니다. (글 ${s.posts}편, 그림 ${s.images}장 포함)` + STARTED + refusedNote(refused));
  } catch (e) {
    text("folioStatus", friendly(e, "파일을 만들지 못했습니다. 다시 시도해 주세요."));
  } finally {
    setBusy(false);
    refreshFolio();
  }
}

$("folioPrint").onclick = () => printFolio(0);
$("folioZip").onclick = async () => {
  if (S.busy) return;
  setBusy(true);
  try {
    checkSave();
    text("folioStatus", "학생별 파일을 만드는 중입니다…");
    await breathe();
    const { settings, model, refused } = await folioNow();
    const weight = folioWeight(model, (id) => assetOf(id)?.bytes?.length || 0, settings.files);
    if (weight > LIMITS.zip) throw Error(tooBig(weight));
    // 학생마다 워드 문서도 하나씩 만든다(글모음 HTML과 같은 내용. 워드에서 바로 고쳐 쓸 수 있게).
    const words = new Map();
    let lost = 0;
    for (const [i, s] of model.students.entries()) {
      const job = studentWord(model, s);
      const made = await wordFile(job.blocks, job.options);
      words.set(s.no, made.bytes);
      lost += made.dropped.length;
      if ((i + 1) % 5 === 0) {
        text("folioStatus", `학생별 파일을 만드는 중입니다… (워드 문서 ${i + 1}/${model.students.length})`);
        await breathe();
      }
    }
    const { files, copied } = folioPackage(model, {
      dataOf,
      bytesOf: (id) => assetOf(id)?.bytes || null,
      wordOf: (s) => words.get(s.no) || null,
      withFiles: settings.files,
    });
    const total = [...files.values()].reduce((sum, bytes) => sum + bytes.length, 0);
    if (total > LIMITS.zip) throw Error(tooBig(total));
    const name = `${baseName()}_학생별포트폴리오.zip`;
    download(makeZip(files), name, "application/zip");
    text(
      "folioStatus",
      `✅ '${name}' 다운로드가 시작되었습니다. (학생 묶음 ${model.students.length}개, 글 ${model.posts}편, 그림 ${model.images}장, 원본 첨부 파일 ${copied}개. 학생마다 글모음 HTML·TXT·워드 파일)` +
        STARTED +
        refusedNote(refused) +
        (lost ? ` 워드 문서에서는 그림 ${lost}장을 열 수 없어 뺐습니다.` : ""),
    );
  } catch (e) {
    text("folioStatus", friendly(e, "학생별 파일을 만들지 못했습니다. 다시 시도해 주세요."));
  } finally {
    setBusy(false);
    refreshFolio();
  }
};
$("folioDrawer").addEventListener("toggle", () => {
  if ($("folioDrawer").open) refreshFolio();
});
// 묶음 제목을 비워 두면 저장 이름을 쓰므로 저장 이름을 고칠 때도 다시 그린다.
for (const id of ["folioTitle", "exportName"]) $(id).addEventListener("input", refreshFolio);
for (const id of ["folioBasis", "folioImages", "folioFiles"]) $(id).addEventListener("change", refreshFolio);
