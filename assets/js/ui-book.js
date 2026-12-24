// 문집 만들기 화면. 체크한 글을 표지·머리말·차례·묶음으로 엮어 인쇄 창을 연다. 뼈대 계산은 book.js가 한다.
// 파일을 만들거나 어디로 보내지 않는다. 인쇄·PDF 저장 여부는 브라우저 인쇄 창에서 사용자가 정한다.
import { BOOK_DEFAULTS, cleanBook, bookModel, bookOutline } from "./book.js?v=2026.12.18-9";
import { friendly } from "./security.js?v=2026.12.18-9";
import { S } from "./ui-state.js?v=2026.12.18-9";
import { $, text, node } from "./ui-dom.js?v=2026.12.18-9";
import { orderedPosts, options, shownAuthor, checkSave } from "./ui-view.js?v=2026.12.18-9";
import { setBusy } from "./ui-project.js?v=2026.12.18-9";
import { clearCustomPrint, startCustomPrint, linkedImages, printPictures, pictureFigure, settlePictures } from "./ui-print.js?v=2026.12.18-9";

const FIELDS = ["bookTitle", "bookSubtitle", "bookEditor", "bookDate", "bookPreface"];
const CHOICES = ["bookGroup", "bookBreak", "bookToc", "bookImages", "bookLarge"];
// 화면의 차례 미리 보기는 여기까지만 그린다(글이 아주 많은 보드에서 화면이 길어지지 않게). 인쇄에는 모두 들어간다.
const OUTLINE_LIMIT = 200;
// 지금 화면에 적힌 문집 설정. 이어하기 파일에 넣을 때도 쓴다.
export function bookState() {
  return cleanBook({
    title: $("bookTitle").value,
    subtitle: $("bookSubtitle").value,
    editor: $("bookEditor").value,
    date: $("bookDate").value,
    preface: $("bookPreface").value,
    group: $("bookGroup").value,
    breaks: $("bookBreak").value,
    toc: $("bookToc").checked,
    images: $("bookImages").checked,
    large: $("bookLarge").checked,
  });
}

// 이어하기 파일에서 온 설정을 화면에 되살린다. 값이 없으면 기본값이다.
export function applyBook(saved) {
  const b = cleanBook(saved || BOOK_DEFAULTS);
  $("bookTitle").value = b.title;
  $("bookSubtitle").value = b.subtitle;
  $("bookEditor").value = b.editor;
  $("bookDate").value = b.date;
  $("bookPreface").value = b.preface;
  $("bookGroup").value = b.group;
  $("bookBreak").value = b.breaks;
  $("bookToc").checked = b.toc;
  $("bookImages").checked = b.images;
  $("bookLarge").checked = b.large;
  refreshBook();
}

// 처음으로 돌아갈 때: 적어 둔 표지·머리말과 설정을 지운다.
export function resetBook() {
  if (S.printMode === "book") clearCustomPrint();
  applyBook(null);
  $("bookDrawer").open = false;
  text("bookStatus", "");
  text("bookBrief", "");
  text("bookSummary", "");
  $("bookOutline").replaceChildren();
}

// 지금 화면의 설정과 체크한 글로 만든 문집 뼈대. 워드 저장(ui-word)도 같은 것을 쓴다.
export function bookNow() {
  const settings = bookState();
  const view = options();
  const posts = orderedPosts($("sortOrder").value).filter((p) => p.selected);
  // 제목을 비워 두면 저장 이름을, 그것도 없으면 ‘글 모음’을 쓴다.
  settings.title = settings.title || $("exportName").value.trim() || "글 모음";
  return {
    settings,
    model: bookModel(
      S.project,
      posts,
      settings,
      { author: view.author, date: view.date, comments: view.comments, authorOf: shownAuthor },
      settings.images ? linkedImages() : new Map(),
    ),
  };
}

// 화면의 요약과 차례 미리 보기. 접이식 메뉴가 열려 있을 때만 그린다.
export function refreshBook() {
  if (!S.project) return;
  const { settings, model } = bookNow();
  text("bookBrief", model.pieces ? `· 글 ${model.pieces}편` : "");
  if (!$("bookDrawer").open) return;
  const outline = $("bookOutline");
  outline.replaceChildren();
  if (!model.pieces) {
    text("bookSummary", "체크한 글이 없습니다. 문집에 실을 글을 목록에서 체크해 주세요.");
    return;
  }
  const parts = [`표지 ‘${settings.title}’`];
  if (settings.preface) parts.push("머리말");
  if (settings.toc) parts.push("차례");
  parts.push(model.grouped ? `묶음 ${model.chapters.length}개` : "묶음 없이 이어서", `글 ${model.pieces}편`);
  if (settings.images) parts.push(`그림 ${model.images}장`);
  text("bookSummary", parts.join(" · "));
  const lines = bookOutline(model);
  for (const line of lines.slice(0, OUTLINE_LIMIT)) outline.append(outlineItem(line));
  if (lines.length > OUTLINE_LIMIT) {
    const more = node("li", `… 이 뒤로 ${lines.length - OUTLINE_LIMIT}줄이 더 있습니다. 인쇄에는 모두 들어갑니다.`);
    more.className = "book-outline-more";
    outline.append(more);
  }
}

function outlineItem(line) {
  const li = node("li");
  if (line.kind === "chapter") {
    li.className = "book-toc-chapter";
    li.append(node("span", line.text), node("span", `${line.count}편`));
    return li;
  }
  li.className = "book-toc-piece";
  const no = node("span", line.no + ".");
  no.className = "book-toc-no";
  const title = node("span", line.text);
  title.className = "book-toc-title";
  li.append(no, title);
  if (line.byline) {
    const by = node("span", line.byline);
    by.className = "book-toc-by";
    li.append(by);
  }
  return li;
}

// 인쇄 전용 문서를 만든다. 글자는 모두 textContent로 넣는다(원문은 믿지 않는 자료다).
// ready: printPictures()가 준비한 그림(파일 ID → 그림 또는 null). 올린 원본이 아니라 다시 그린 그림을 넣는다.
// 돌려주는 값: { pictures(넣은 그림), missing(열 수 없어 넣지 못한 그림 수) }
function buildBook({ settings, model }, ready) {
  const doc = startCustomPrint("book", `book-doc book-break-${settings.breaks}` + (settings.large ? " book-large" : ""));

  const cover = node("section");
  cover.className = "book-cover";
  const sub = settings.subtitle ? node("p", settings.subtitle) : null;
  if (sub) sub.className = "book-cover-sub";
  const foot = node("div");
  foot.className = "book-cover-foot";
  if (settings.editor) foot.append(node("p", settings.editor));
  if (settings.date) foot.append(node("p", settings.date));
  cover.append(...[sub, node("h1", settings.title), foot].filter(Boolean));
  doc.append(cover);

  if (settings.preface) {
    const preface = node("section");
    preface.className = "book-preface";
    const body = node("div", settings.preface);
    body.className = "book-text";
    preface.append(node("h2", "머리말"), body);
    doc.append(preface);
  }

  if (settings.toc) {
    const toc = node("section");
    toc.className = "book-toc";
    const ol = node("ol");
    for (const line of bookOutline(model)) ol.append(outlineItem(line));
    toc.append(node("h2", "차례"), ol);
    doc.append(toc);
  }

  const pictures = [];
  let missing = 0;
  for (const c of model.chapters) {
    const chapter = node("section");
    chapter.className = "book-chapter";
    if (c.title) {
      const h = node("h2", c.title);
      h.className = "book-chapter-title";
      chapter.append(h);
    }
    for (const p of c.pieces) {
      const piece = node("article");
      piece.className = "book-piece";
      const h = node("h3");
      const no = node("span", p.no + ". ");
      no.className = "book-piece-no";
      h.append(no, p.title);
      piece.append(h);
      const by = [p.byline, p.date].filter(Boolean).join(" · ");
      if (by) {
        const line = node("p", by);
        line.className = "book-byline";
        piece.append(line);
      }
      if (p.body) {
        const body = node("div", p.body);
        body.className = "book-text";
        piece.append(body);
      }
      for (const pic of p.images) {
        const made = pictureFigure(ready.get(pic.assetId), pic.name, "book-figure");
        if (!made) {
          missing++;
          continue;
        }
        piece.append(made.figure);
        pictures.push(made);
      }
      if (p.comments) {
        const comments = node("div", "댓글\n" + p.comments);
        comments.className = "book-text book-comments";
        piece.append(comments);
      }
      chapter.append(piece);
    }
    doc.append(chapter);
  }
  return { pictures, missing };
}

$("bookPrint").onclick = async () => {
  if (S.busy) return;
  setBusy(true);
  try {
    checkSave();
    const now = bookNow();
    const { model } = now;
    const ids = [...new Set(model.chapters.flatMap((c) => c.pieces.flatMap((p) => p.images.map((pic) => pic.assetId))))];
    // 그림을 다시 그리는 동안(사진이 많으면 몇 초) 기다리는 까닭이 보이게 한다. 이미 그려 둔 그림뿐이면 문구 없이 바로 넘어간다.
    const ready = await printPictures(ids, (done, all) => text("bookStatus", `문집 인쇄 문서를 만드는 중입니다… (그림 ${done}/${all})`));
    const { pictures, missing } = buildBook(now, ready);
    const dropped = missing + (await settlePictures(pictures));
    text(
      "bookStatus",
      `🖨️ 글 ${model.pieces}편으로 엮은 문집의 인쇄 창을 열었습니다. PDF로 남기려면 인쇄 창의 대상(프린터)에서 ‘PDF로 저장’을 고르세요. 실제 인쇄·저장 여부는 앱이 확인하지 못합니다.` +
        (dropped ? ` 그림 ${dropped}장은 열 수 없어 뺐습니다.` : ""),
    );
    setBusy(false);
    window.print();
  } catch (e) {
    clearCustomPrint();
    text("bookStatus", friendly(e, "문집을 만들지 못했습니다. 다시 시도해 주세요."));
  } finally {
    setBusy(false);
    refreshBook();
  }
};
$("bookDrawer").addEventListener("toggle", () => {
  if ($("bookDrawer").open) refreshBook();
});
// 문집 제목을 비워 두면 저장 이름을 쓰므로 저장 이름을 고칠 때도 요약을 다시 그린다.
for (const id of [...FIELDS, "exportName"]) $(id).addEventListener("input", refreshBook);
for (const id of CHOICES) $(id).addEventListener("change", refreshBook);
