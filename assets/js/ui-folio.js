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
  FOLIO_GUESS,
  pictureFloor,
  sampleOrder,
} from "./folio.js?v=2026.12.24";
import { LIMITS } from "./config.js?v=2026.12.24";
import { friendly, safeName, sizeLabel, utf8 } from "./security.js?v=2026.12.24";
import { makeZip } from "./export.js?v=2026.12.24";
import { S } from "./ui-state.js?v=2026.12.24";
import { $, text, node, download } from "./ui-dom.js?v=2026.12.24";
import { orderedPosts, options, shownAuthor, checkSave } from "./ui-view.js?v=2026.12.24";
import { setBusy } from "./ui-project.js?v=2026.12.24";
import { showOnlyPosts } from "./ui-list.js?v=2026.12.24";
import { getSafeImageMime } from "./ui-detail.js?v=2026.12.24";
import { rosterResult } from "./ui-roster.js?v=2026.12.24";
import { clearCustomPrint, startCustomPrint, attachmentName, printPictures, pictureFigure, settlePictures } from "./ui-print.js?v=2026.12.24";
import { wordFile, studentWord, saveStudentWord, preparePictures, preparedPicture } from "./ui-word.js?v=2026.12.24";

// 이름은 그림인데 열어 보니 그림이 아니었던 파일(바이트 묶음으로 기억). 그림 대신 첨부 파일로 적는다.
let notPictures = new WeakSet();
// 학생 줄의 버튼(인쇄·파일 받기·워드 받기)으로 한 일의 짧은 결과 { key, text, status }. 누른 자리 가까이에 보이게 그 줄에 적는다.
// 자세한 안내는 목록 아래 상태 줄(#folioStatus)에 그대로 두고, 화면 읽기 프로그램에는 그 줄만 한 번 읽힌다(목록은 알림 영역이 아니다).
// status는 그때 상태 줄에 적힌 글이다. 다른 일을 해서 상태 줄이 바뀌면 줄의 결과도 함께 지운다(지난 일의 결과가 남아 있지 않게).
let rowNote = null;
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
  rowNote = null;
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
  // lost: 올린 파일이 없는 첨부. 문서에 적을 이름 → 그 이름으로 적힌 서로 다른 참조들.
  const of = (id) => {
    if (!links.has(id)) links.set(id, { files: [], missing: [], lost: new Map() });
    return links.get(id);
  };
  for (const a of S.project.attachments) {
    const f = a.assetId ? byId.get(a.assetId) : null;
    // 올린 파일이 있으면 그 파일의 실제 이름을, 없으면 읽을 수 있게 푼 참조를 쓴다(ui-print의 attachmentName).
    const name = attachmentName(a, f);
    for (const id of a.postIds) {
      const link = of(id);
      if (!f || !f.bytes?.length) {
        // 같은 참조를 두 번 적은 것은 하나로 치고, 참조가 다르면 적을 이름이 같아도 따로 센다.
        if (!link.lost.has(name)) link.lost.set(name, new Set());
        link.lost.get(name).add(String(a.reference ?? "").trim() || a.id);
      } else if (!link.files.some((x) => x.assetId === f.id))
        link.files.push({ assetId: f.id, name, image: !!getSafeImageMime(f.path || f.name) && !notPictures.has(f.bytes) });
    }
  }
  // 주소는 달라도 파일 이름이 같은 첨부(휴대폰 사진은 ‘image.jpg’가 흔하다)는 몇 개인지 함께 적는다.
  // 이름만 한 번 적으면 올리지 못한 첨부가 실제보다 적어 보인다.
  for (const link of links.values()) {
    link.missing = [...link.lost].map(([name, refs]) => (refs.size > 1 ? `${name} ${refs.size}개` : name));
    delete link.lost;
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

// 그림을 다시 그릴 수 있는 브라우저인지. 아주 오래된 브라우저에는 이 기능이 없다.
const canDraw = () => typeof createImageBitmap === "function";

// forFiles: 받는 파일(글모음 HTML·학생별 ZIP)에 쓸 뼈대일 때 true. 그림을 다시 그릴 수 없는 브라우저에서는 올린 원본을
//   글모음에 그대로 담지 않고(촬영 정보가 따라간다) 다른 첨부처럼 이름으로 적는다. 화면의 수와 인쇄 문서는 그대로다.
function currentModel(forFiles = false) {
  const settings = folioState();
  if (forFiles && !canDraw()) settings.images = false;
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

const assetOf = (id) => S.assets.find((f) => f.id === id);
// 학생 묶음들에 그려 넣을 그림의 파일 ID(겹치지 않게).
const pictureIds = (students) => [...new Set(students.flatMap((s) => s.pieces.flatMap((p) => p.images.map((pic) => pic.assetId))))];
// 반 전체의 그림을 준비하는 순서. 섞어 두면 앞의 몇 장만 그려 보고도 남은 그림의 크기를 어림할 수 있다(학생별 ZIP의 한도 확인).
const preparing = (ids) => sampleOrder(ids.length).map((i) => ids[i]);

// 문서에 넣을 그림을 준비한다(다시 그리기. 한 번 그린 그림은 ui-word가 기억해 두므로 워드를 만들 때 다시 열지 않는다).
// 열 수 없는 파일은 기억해 두고, 그런 파일이 있었으면 뼈대를 다시 만든다.
//   only       학생 번호. 있으면 그 학생의 그림만 연다(한 명만 인쇄하거나 받을 때 반 전체의 사진을 열지 않게).
//   onPicture  (끝난 수, 전체 수) 새로 그릴 그림이 있을 때의 진행 알림.
//   forFiles   글모음 HTML·학생별 ZIP에 쓸 때 true(currentModel 참고).
// 돌려주는 값: { settings, model, refused, ready }
//   refused  이번에 새로 찾은 ‘그림이 아닌 파일’ 수.   ready  Map(파일 ID → 다시 그린 그림 또는 null). 워드 저장(ui-word)도 같은 것을 쓴다.
export async function folioNow(only = 0, onPicture, forFiles = false) {
  const first = currentModel(forFiles);
  if (!canDraw()) return { ...first, refused: 0, ready: new Map() };
  const ready = await preparePictures(only ? pictureIds(first.model.students.filter((s) => s.no === only)) : preparing(pictureIds(first.model.students)), onPicture);
  let refused = 0;
  for (const [id, pic] of ready) {
    const f = assetOf(id);
    if (pic || !f?.bytes || notPictures.has(f.bytes)) continue;
    notPictures.add(f.bytes);
    refused++;
  }
  return { ...(refused ? currentModel(forFiles) : first), refused, ready };
}
export const refusedNote = (n) => (n ? ` 이름은 그림이지만 열 수 없는 파일 ${n}개는 그리지 않고 첨부 파일로 적었습니다.` : "");
// 그림을 다시 그릴 수 없는 브라우저에서 글모음 파일을 만들었을 때 덧붙이는 말. pictures: 그림 넣기를 켰지만 넣지 못한 그림 수.
const noDrawNote = (pictures) =>
  pictures && !canDraw() ? ` 이 브라우저에서는 그림을 다시 그릴 수 없어, 그림 ${pictures}장은 글모음에 넣지 못하고 첨부 파일로 적었습니다.` : "";
// 그림 넣기를 켠 채로 셌을 때의 그림 수(학생 번호를 주면 그 학생의 것만).
const wantedPictures = (no = 0) => {
  const { model } = currentModel();
  return no ? model.students.find((s) => s.no === no)?.images || 0 : model.images;
};

// 학생 줄의 버튼. run(): 인쇄·받기를 하고 됐으면 true, 안 됐으면 false, 시작하지 않았으면 undefined를 돌려준다.
// done: 됐을 때 그 줄에 적을 짧은 말. 없으면(‘글 보기’) 결과를 적지 않는다.
function actionButton(label, s, run, done) {
  const b = node("button", label);
  b.type = "button";
  b.className = "link-btn folio-action";
  b.setAttribute("aria-label", `${s.label}: ${label}`);
  b.dataset.row = rowKey(s);
  b.dataset.act = label;
  b.onclick = !done
    ? run
    : async () => {
        if (S.busy) return;
        const ok = await run();
        if (ok === undefined) return;
        rowNote = { key: rowKey(s), text: ok ? done : "⚠️ 만들지 못했습니다(목록 아래 안내 확인)", status: $("folioStatus").textContent };
        // 다시 그리면서 같은 학생의 같은 버튼으로 포커스를 돌려준다(refreshFolio).
        refreshFolio();
      };
  return b;
}
// 같은 학생의 같은 글 묶음인지 가리는 표식. 체크나 기준이 바뀌어 묶음이 달라지면 앞서 적은 결과를 붙이지 않는다.
const rowKey = (s) => [s.no, s.label, ...s.pieces.map((p) => p.id)].join("\n");
// 요약 줄(#folioSummary)은 알림 영역이라 글이 바뀔 때만 쓴다. 같은 글을 다시 넣어도 화면 읽기 프로그램이 한 번 더 읽을 수 있어,
// 학생 줄의 버튼을 누를 때마다 결과 문구에 이어 요약까지 읽히지 않게 한다.
const summarize = (s) => {
  if ($("folioSummary").textContent !== s) text("folioSummary", s);
};

// 화면의 요약과 학생 목록. 접이식 메뉴가 열려 있을 때만 그린다.
export function refreshFolio() {
  if (!S.project) return;
  const { model } = currentModel();
  text("folioBrief", model.students.length ? `· 학생 ${model.known}명` : "");
  if (!$("folioDrawer").open) return;
  const list = $("folioList");
  // 목록을 다시 그리면 누른 버튼이 사라져 포커스가 문서 맨 위로 떨어진다. 학생 줄의 버튼에 있던 포커스와
  // 목록을 내려 본 위치를 기억했다가 같은 학생의 같은 버튼으로 돌려준다.
  const active = document.activeElement;
  const held = active && list.contains(active) && active.dataset.act ? { row: active.dataset.row, act: active.dataset.act } : null;
  const scrolled = list.scrollTop;
  if (rowNote && rowNote.status !== $("folioStatus").textContent) rowNote = null;
  list.replaceChildren();
  if (!model.students.length) {
    summarize("체크한 글이 없습니다. 학생별로 모을 글을 목록에서 체크해 주세요.");
    return;
  }
  const unknown = model.students.find((s) => !s.known);
  const parts = [`학생 ${model.known}명`, `글 ${model.posts}편`];
  if (model.images) parts.push(`그림 ${model.images}장`);
  if (model.files) parts.push(`첨부 파일 ${model.files}개`);
  if (unknown) parts.push(`${unknown.label} ${unknown.posts}편(맨 뒤에 따로 모음)`);
  if (model.absent) parts.push(`명단에 있지만 체크한 글이 없는 학생 ${model.absent}명(빈 쪽을 만들지 않음)`);
  summarize(parts.join(" · "));
  for (const s of model.students.slice(0, LIST_LIMIT)) {
    const li = node("li");
    const who = node("span");
    who.className = "roster-review-what";
    // 작성자를 알 수 없는 글 묶음은 이름표가 ‘…글’로 끝난다. ‘글 글 1편’이 되지 않게 세는 말의 앞 ‘글 ’을 뗀다(요약 줄과 같은 말).
    who.append(node("strong", s.label), ` ${s.known ? folioCount(s) : folioCount(s).replace(/^글 /, "")}`);
    if (s.note) who.append(node("small", " " + s.note));
    if (rowNote && rowNote.key === rowKey(s)) {
      const result = node("small", " " + rowNote.text);
      result.className = "folio-row-result";
      who.append(result);
    }
    const ids = s.pieces.map((p) => p.id);
    li.append(
      who,
      actionButton("글 보기", s, () => showOnlyPosts(`‘${s.label}’의 글 ${ids.length}편만 보는 중`, ids)),
      actionButton("인쇄", s, () => printFolio(s.no), "🖨️ 인쇄 창을 열었습니다"),
      actionButton("파일 받기", s, () => saveOne(s.no), "✅ 받기 시작"),
      actionButton("워드 받기", s, () => saveStudentWord(s.no), "✅ 받기 시작"),
    );
    list.append(li);
  }
  list.scrollTop = scrolled;
  if (held) [...list.querySelectorAll("button")].find((b) => b.dataset.row === held.row && b.dataset.act === held.act)?.focus({ preventScroll: true });
  if (model.students.length > LIST_LIMIT) {
    const more = node("li", `… 이 뒤로 ${model.students.length - LIST_LIMIT}명이 더 있습니다. 전체 인쇄와 ZIP에는 모두 들어갑니다.`);
    more.className = "folio-more";
    list.append(more);
  }
}

// 인쇄 전용 문서에 학생별 쪽을 만든다. 글은 모두 글자로만 넣는다.
// ready: printPictures()가 준비한 그림(파일 ID → 그림 또는 null). 올린 원본이 아니라 다시 그린 그림을 넣는다.
// 돌려주는 값: { pictures(넣은 그림), missing(열 수 없어 넣지 못한 그림 수) }
function buildFolio(model, students, ready) {
  const doc = startCustomPrint("folio", "folio-doc");
  const pictures = [];
  let missing = 0;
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
        const made = pictureFigure(ready.get(pic.assetId), pic.name, "folio-figure");
        if (!made) {
          missing++;
          continue;
        }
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
  return { pictures, missing };
}

// 화면이 ‘처리 중’을 먼저 그리게 한 박자 쉰다.
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));
// 새로 그릴 그림이 있을 때 기다리는 까닭을 상태 줄에 보여 준다(“… (그림 5/30)”).
const progress = (what) => (done, all) => text("folioStatus", `${what} (그림 ${done}/${all})`);

// only: 학생 번호(목록의 ‘인쇄’). 없으면 모든 학생. 한 명만 인쇄할 때는 그 학생의 그림만 연다.
// 돌려주는 값: 인쇄 창을 열었으면 true, 만들지 못했으면 false, 다른 일을 하는 중이라 시작하지 않았으면 undefined.
async function printFolio(only) {
  if (S.busy) return undefined;
  setBusy(true);
  let ok = false;
  try {
    checkSave();
    const { model, refused } = await folioNow(only, progress("인쇄 문서를 만드는 중입니다…"));
    const students = only ? model.students.filter((s) => s.no === only) : model.students;
    if (!students.length) throw Error("인쇄할 학생 묶음을 찾지 못했습니다. 목록을 다시 확인해 주세요.");
    // 방금 준비한 그림을 그대로 받는다(다시 그리지 않는다).
    const made = buildFolio(model, students, await printPictures(pictureIds(students)));
    const dropped = made.missing + (await settlePictures(made.pictures));
    text(
      "folioStatus",
      (only
        ? `🖨️ ‘${students[0].label}’의 글 ${students[0].posts}편을 모은 인쇄 창을 열었습니다.`
        : `🖨️ 학생 묶음 ${students.length}개(글 ${model.posts}편)의 인쇄 창을 열었습니다. 학생마다 새 쪽에서 시작합니다.`) +
        " PDF로 남기려면 인쇄 창의 대상(프린터)에서 ‘PDF로 저장’을 고르세요. 실제 인쇄·저장 여부는 앱이 확인하지 못합니다." +
        refusedNote(refused) +
        (dropped ? ` 그림 ${dropped}장은 열 수 없어 뺐습니다.` : ""),
    );
    ok = true;
    setBusy(false);
    window.print();
  } catch (e) {
    ok = false;
    clearCustomPrint();
    text("folioStatus", friendly(e, "포트폴리오를 만들지 못했습니다. 다시 시도해 주세요."));
  } finally {
    setBusy(false);
  }
  return ok;
}

// 글모음 HTML에 담을 그림. 올린 원본이 아니라 다시 그린 그림을 건넨다(작은 GIF만 원본 그대로. 워드와 같은 규칙).
// 원본을 그대로 담으면 파일이 커지고, 사진 파일 속 촬영 정보(위치·기기)가 받는 사람에게 건너간다.
const dataFrom = (ready) => (id) => {
  const pic = ready.get(id);
  return pic ? { mime: "image/" + pic.ext, bytes: pic.bytes } : null;
};
const baseName = () => {
  const custom = $("exportName").value.trim();
  return custom ? safeName(custom) : "패들렛";
};
const STARTED = " 다운로드 시작만 확인했으며 디스크 저장 여부는 브라우저 다운로드 목록에서 확인하세요. 학생 이름과 글이 들어 있는 파일입니다.";
// 한도를 넘을 때의 안내. 지금 이 묶음에서 실제로 크기를 줄여 주는 방법만 적는다.
//   weight  folioWeight()의 결과.   more  아직 열어 보지 않은 그림이 남아 있어 실제로는 더 클 때.
//   guess   { seen, all } 그림 all장 가운데 seen장만 다시 그려 보고 남은 그림을 어림해 미리 멈출 때. 넘는다고 잘라 말하지 않는다.
function tooBig(weight, settings, more, guess) {
  const parts = [];
  if (weight.pictures) parts.push(`그림 ${sizeLabel(weight.pictures)}`);
  if (weight.originals) parts.push(`원본 첨부 ${sizeLabel(weight.originals)}`);
  const tips = [];
  if (weight.originals) tips.push(`‘첨부 파일도 ZIP에 넣기’를 끄면 원본 첨부 ${sizeLabel(weight.originals)}가 빠집니다.`);
  if (weight.pictures || (more && settings.images))
    tips.push(
      settings.files
        ? "그림을 빼려면 ‘연결된 그림 넣기’와 ‘첨부 파일도 ZIP에 넣기’를 함께 꺼 주세요(그림 넣기만 끄면 그림 원본이 ‘첨부’ 폴더에 들어갑니다)."
        : "‘연결된 그림 넣기’를 끄면 그림이 빠집니다.",
    );
  tips.push("글의 체크를 줄여 나눠 받거나, 학생 목록의 ‘파일 받기’·‘워드 받기’로 한 명씩 받을 수도 있습니다.");
  return (
    (guess
      ? `학생별 묶음이 ${sizeLabel(LIMITS.zip)}를 넘을 것으로 보여 남은 그림을 열지 않고 멈췄습니다` +
        `(그림 ${guess.all}장 가운데 ${guess.seen}장을 다시 그려 보고 낮춰 잡은 어림 ${sizeLabel(weight.total)}`
      : `학생별 묶음이 ${sizeLabel(LIMITS.zip)}를 넘어 ZIP 하나로 만들 수 없습니다(어림 ${sizeLabel(weight.total)}${more ? " 이상" : ""}`) +
    `${parts.length > 1 ? ": " + parts.join(", ") : ""}). ` +
    tips.join(" ")
  );
}

// 학생 한 명의 글모음 HTML 하나만 받는다. 그 학생의 그림만 연다.
// 돌려주는 값: 다운로드를 시작했으면 true, 만들지 못했으면 false, 다른 일을 하는 중이라 시작하지 않았으면 undefined.
async function saveOne(no) {
  if (S.busy) return undefined;
  setBusy(true);
  let ok = false;
  try {
    checkSave();
    const { model, refused, ready } = await folioNow(no, progress("파일을 만드는 중입니다…"), true);
    const s = model.students.find((x) => x.no === no);
    if (!s) throw Error("받을 학생 묶음을 찾지 못했습니다. 목록을 다시 확인해 주세요.");
    const name = `${safeName(s.label)}_글모음.html`;
    download(utf8(folioHtml(model.title, s, dataFrom(ready))), name, "text/html;charset=utf-8");
    text(
      "folioStatus",
      `✅ '${name}' 다운로드가 시작되었습니다. (글 ${s.posts}편, 그림 ${s.images}장 포함)` + STARTED + refusedNote(refused) + noDrawNote(wantedPictures(no)),
    );
    ok = true;
  } catch (e) {
    text("folioStatus", friendly(e, "파일을 만들지 못했습니다. 다시 시도해 주세요."));
  } finally {
    setBusy(false);
  }
  return ok;
}

$("folioPrint").onclick = async () => {
  if ((await printFolio(0)) !== undefined) refreshFolio();
};
const MAKING_ZIP = "학생별 파일을 만드는 중입니다…";
$("folioZip").onclick = async () => {
  if (S.busy) return;
  setBusy(true);
  try {
    checkSave();
    text("folioStatus", MAKING_ZIP);
    await breathe();
    // 한도를 넘는 묶음은 일을 다 한 뒤가 아니라 알 수 있는 가장 이른 때에 알린다.
    // ① 그림을 열기 전: 원본 첨부와 이미 다시 그려 둔 그림만으로 넘는지 본다.
    const first = currentModel(true);
    const byId = new Map(S.assets.map((f) => [f.id, f]));
    const ids = pictureIds(first.model.students);
    const drawn = (id) => preparedPicture(byId.get(id)?.bytes);
    // guess: 아직 다시 그리지 않은 그림 한 장을 얼마로 칠지. 주지 않으면 0으로 센다(지금까지 확실한 크기만).
    const weigh = (model, guess = 0) =>
      folioWeight(model, {
        pictureSize: (id) => {
          const pic = drawn(id);
          return pic ? pic.bytes.length : pic === undefined ? guess : 0;
        },
        fileSize: (id) => byId.get(id)?.bytes?.length || 0,
        withFiles: first.settings.files,
      });
    const unknown = () => canDraw() && ids.some((id) => drawn(id) === undefined);
    const check = (model) => {
      const weight = weigh(model);
      if (weight.total > LIMITS.zip) throw Error(tooBig(weight, first.settings, unknown()));
      return weight;
    };
    // 그림을 다 그려 봐야 크기를 알 수 있으면 사진이 많은 묶음은 거절까지 한참 걸린다. 그래서 섞은 순서로 몇 장을 그려 본 뒤부터는
    // 남은 그림의 크기를 낮춰 잡아(pictureFloor) 더해 보고, 그래도 한도를 넉넉히 넘으면 남은 그림을 열지 않고 멈춘다.
    // 어림에는 준비 순서의 앞에서부터 이어서 그려 둔 그림만 쓴다(한 명씩 받느라 먼저 그려 둔 그림은 한쪽에 몰려 있을 수 있다).
    const order = preparing(ids);
    const foresee = () => {
      check(first.model);
      if (!unknown()) return;
      const until = order.findIndex((id) => drawn(id) === undefined);
      const floor = pictureFloor(order.slice(0, until).map((id) => drawn(id)?.bytes.length || 0));
      if (!floor) return;
      const weight = weigh(first.model, floor);
      if (weight.total > LIMITS.zip * FOLIO_GUESS.margin) throw Error(tooBig(weight, first.settings, false, { seen: until, all: ids.length }));
    };
    foresee();
    // ② 그림을 다시 그리는 동안: 5장마다 다시 어림해, 넘거나 넘을 것이 뚜렷해지는 순간 남은 그림을 열지 않고 멈춘다.
    const { settings, model, refused, ready } = await folioNow(
      0,
      (done, all) => {
        foresee();
        text("folioStatus", `${MAKING_ZIP} (그림 ${done}/${all})`);
      },
      true,
    );
    // ③ 그림을 모두 준비한 뒤: 워드 문서와 HTML을 만들기 전에 실제로 쓰일 크기로 본다.
    const weight = check(model);
    // 학생마다 워드 문서도 하나씩 만든다(글모음 HTML과 같은 내용. 워드에서 바로 고쳐 쓸 수 있게).
    const words = new Map();
    let lost = 0;
    for (const [i, s] of model.students.entries()) {
      const job = studentWord(model, s);
      const made = await wordFile(job.blocks, job.options);
      words.set(s.no, made.bytes);
      lost += made.dropped.length;
      if ((i + 1) % 5 === 0) {
        text("folioStatus", `${MAKING_ZIP} (워드 문서 ${i + 1}/${model.students.length})`);
        await breathe();
      }
    }
    const { files, copied } = folioPackage(model, {
      dataOf: dataFrom(ready),
      bytesOf: (id) => byId.get(id)?.bytes || null,
      wordOf: (s) => words.get(s.no) || null,
      withFiles: settings.files,
    });
    // ④ 다 만든 뒤 실제 크기로 한 번 더 본다.
    const total = [...files.values()].reduce((sum, bytes) => sum + bytes.length, 0);
    if (total > LIMITS.zip) throw Error(tooBig({ ...weight, total }, settings, false));
    const name = `${baseName()}_학생별포트폴리오.zip`;
    download(makeZip(files), name, "application/zip");
    text(
      "folioStatus",
      `✅ '${name}' 다운로드가 시작되었습니다. (학생 묶음 ${model.students.length}개, 글 ${model.posts}편, 그림 ${model.images}장, 원본 첨부 파일 ${copied}개. 학생마다 글모음 HTML·TXT·워드 파일)` +
        STARTED +
        refusedNote(refused) +
        noDrawNote(wantedPictures()) +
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
