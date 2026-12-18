// 문집 만들기 화면. 체크한 글을 표지·머리말·차례·묶음으로 엮어 인쇄 창을 연다. 뼈대 계산은 book.js가 한다.
// 파일을 만들거나 어디로 보내지 않는다. 인쇄·PDF 저장 여부는 브라우저 인쇄 창에서 사용자가 정한다.
import { BOOK_DEFAULTS, cleanBook, bookModel, bookOutline } from "./book.js?v=2026.12.18-5";
import { friendly } from "./security.js?v=2026.12.18-5";
import { S } from "./ui-state.js?v=2026.12.18-5";
import { $, text, node } from "./ui-dom.js?v=2026.12.18-5";
import { orderedPosts, options, shownAuthor, checkSave } from "./ui-view.js?v=2026.12.18-5";
import { setBusy } from "./ui-project.js?v=2026.12.18-5";
import { getSafeImageMime } from "./ui-detail.js?v=2026.12.18-5";

const FIELDS = ["bookTitle", "bookSubtitle", "bookEditor", "bookDate", "bookPreface"];
const CHOICES = ["bookGroup", "bookBreak", "bookToc", "bookImages", "bookLarge"];
// 화면의 차례 미리 보기는 여기까지만 그린다(글이 아주 많은 보드에서 화면이 길어지지 않게). 인쇄에는 모두 들어간다.
const OUTLINE_LIMIT = 200;
// 그림이 그려질 준비가 될 때까지 기다리는 한도.
const IMAGE_WAIT = 8000;
// 인쇄 문서에 넣은 그림의 임시 주소. 인쇄가 끝나면 풀어 준다.
let bookUrls = [];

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
  clearPrinted();
  applyBook(null);
  $("bookDrawer").open = false;
  text("bookStatus", "");
  text("bookBrief", "");
  text("bookSummary", "");
  $("bookOutline").replaceChildren();
}

function clearPrinted() {
  for (const u of bookUrls) {
    try {
      URL.revokeObjectURL(u);
    } catch {}
  }
  bookUrls = [];
  if (S.printMode === "book") {
    S.printMode = null;
    $("printDoc").replaceChildren();
    $("printDoc").className = "print-doc";
  }
}

// 글에 연결된 첨부 가운데 실을 수 있는 그림(PNG·JPG·GIF·WEBP). SVG·HTML 등은 싣지 않는다.
function linkedImages() {
  const byId = new Map(S.assets.map((f) => [f.id, f]));
  const images = new Map();
  for (const a of S.project.attachments) {
    const f = a.assetId ? byId.get(a.assetId) : null;
    if (!f || !f.bytes?.length || !getSafeImageMime(f.path || f.name)) continue;
    for (const id of a.postIds) {
      if (!images.has(id)) images.set(id, []);
      if (!images.get(id).some((x) => x.assetId === f.id)) images.get(id).push({ assetId: f.id, name: f.name || a.reference });
    }
  }
  return images;
}

function currentModel() {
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
  const { settings, model } = currentModel();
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
function buildBook() {
  clearPrinted();
  const { settings, model } = currentModel();
  const doc = $("printDoc");
  doc.replaceChildren();
  doc.className = `print-doc book-doc book-break-${settings.breaks}` + (settings.large ? " book-large" : "");
  S.printMode = "book";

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

  const byId = new Map(S.assets.map((f) => [f.id, f]));
  const pictures = [];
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
        const f = byId.get(pic.assetId);
        const url = URL.createObjectURL(new Blob([f.bytes], { type: getSafeImageMime(f.path || f.name) }));
        bookUrls.push(url);
        const figure = node("figure");
        figure.className = "book-figure";
        const img = node("img");
        img.alt = pic.name;
        img.src = url;
        figure.append(img);
        piece.append(figure);
        pictures.push({ img, figure });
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
  return { model, pictures };
}

// 그림이 다 그려질 준비가 된 뒤에 인쇄 창을 연다. 열 수 없는 그림은 빼고 몇 장인지 알린다.
async function settle(pictures) {
  let dropped = 0;
  const wait = Promise.all(
    pictures.map(({ img, figure }) =>
      img.decode().catch(() => {
        figure.remove();
        dropped++;
      }),
    ),
  );
  await Promise.race([wait, new Promise((resolve) => setTimeout(resolve, IMAGE_WAIT))]);
  return dropped;
}

$("bookPrint").onclick = async () => {
  if (S.busy) return;
  setBusy(true);
  try {
    checkSave();
    const { model, pictures } = buildBook();
    const dropped = await settle(pictures);
    text(
      "bookStatus",
      `🖨️ 글 ${model.pieces}편으로 엮은 문집의 인쇄 창을 열었습니다. PDF로 남기려면 인쇄 창의 대상(프린터)에서 ‘PDF로 저장’을 고르세요. 실제 인쇄·저장 여부는 앱이 확인하지 못합니다.` +
        (dropped ? ` 그림 ${dropped}장은 열 수 없어 뺐습니다.` : ""),
    );
    setBusy(false);
    window.print();
  } catch (e) {
    clearPrinted();
    text("bookStatus", friendly(e, "문집을 만들지 못했습니다. 다시 시도해 주세요."));
  } finally {
    setBusy(false);
    refreshBook();
  }
};
// 인쇄 창이 닫히면 문집 문서와 그림의 임시 주소를 치운다.
window.addEventListener("afterprint", clearPrinted);

$("bookDrawer").addEventListener("toggle", () => {
  if ($("bookDrawer").open) refreshBook();
});
// 문집 제목을 비워 두면 저장 이름을 쓰므로 저장 이름을 고칠 때도 요약을 다시 그린다.
for (const id of [...FIELDS, "exportName"]) $(id).addEventListener("input", refreshBook);
for (const id of CHOICES) $(id).addEventListener("change", refreshBook);
