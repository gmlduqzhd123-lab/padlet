// 인쇄 전용 문서(#printDoc)를 문집·포트폴리오처럼 따로 만든 문서로 채울 때의 공통 절차.
// 보통 인쇄 문서(ui-save)와 섞이지 않게 S.printMode로 구분하고, 그림의 임시 주소는 인쇄가 끝나면 푼다.
// 그림은 올린 원본이 아니라 워드와 같은 ‘다시 그린 그림’을 넣는다(printPictures). 첨부를 문서에 적을 이름도 여기서 정한다.
import { S } from "./ui-state.js?v=2026.12.18-9";
import { $, node } from "./ui-dom.js?v=2026.12.18-9";
import { getSafeImageMime } from "./ui-detail.js?v=2026.12.18-9";
import { preparePictures } from "./ui-word.js?v=2026.12.18-9";

// 그림이 그려질 준비가 될 때까지 기다리는 한도.
const IMAGE_WAIT = 8000;
// 인쇄 문서에 넣은 그림의 임시 주소.
let urls = [];

// 따로 만든 인쇄 문서와 그림의 임시 주소를 치운다.
export function clearCustomPrint() {
  for (const u of urls) {
    try {
      URL.revokeObjectURL(u);
    } catch {}
  }
  urls = [];
  if (S.printMode) {
    S.printMode = null;
    $("printDoc").replaceChildren();
    $("printDoc").className = "print-doc";
  }
}

// 따로 만든 인쇄 문서를 시작한다. mode는 "book"·"folio" 같은 이름이고 className은 그 문서의 모양이다.
export function startCustomPrint(mode, className) {
  clearCustomPrint();
  const doc = $("printDoc");
  doc.replaceChildren();
  doc.className = "print-doc " + className;
  S.printMode = mode;
  return doc;
}

// 문서에 적을 첨부 이름. a는 첨부 기록, f는 그 첨부와 연결된 올린 파일(없으면 null).
//   · 올린 파일이 있으면 그 파일의 실제 이름을 쓴다. 내보내기 파일에 적힌 참조가 주소일 때
//     ‘report%20final.pdf?token=…’처럼 읽기 어렵고 확장자가 깨진 이름이 나오지 않게 한다.
//   · 올린 파일이 없고 참조가 주소이면 사람이 읽을 수 있게 푼다. 파일 이름으로 끝나면 그 이름만(뒤의 ?… 는 뺀다),
//     아니면 ‘사이트/경로’ 모양으로 적는다.
const NAME_LIMIT = 120;
const tidyName = (value) => {
  const s = String(value ?? "").replace(/[\x00-\x1f\x7f]+/g, " ").trim();
  return [...s].length > NAME_LIMIT ? [...s].slice(0, NAME_LIMIT).join("") + "…" : s;
};
const decoded = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};
export function attachmentName(a, f) {
  const own = f ? String(f.path || "").split("/").at(-1) || f.name : "";
  if (own) return own;
  const ref = String(a?.reference ?? "").trim();
  if (/^https?:\/\//i.test(ref)) {
    try {
      const u = new URL(ref);
      const last = tidyName(decoded(u.pathname.split("/").filter(Boolean).at(-1) || ""));
      if (/\.[A-Za-z0-9]{1,8}$/.test(last)) return last;
      const whole = tidyName(u.hostname + decoded(u.pathname).replace(/\/+$/, "") + decoded(u.search));
      if (whole) return whole;
    } catch {}
  }
  return tidyName(a?.originalName || ref) || "이름 없는 첨부";
}

// 글에 연결된 첨부 가운데 그릴 수 있는 그림(PNG·JPG·GIF·WEBP). SVG·HTML 등은 그리지 않는다.
// 돌려주는 값: Map(글 ID → [{ assetId, name }])
export function linkedImages() {
  const byId = new Map(S.assets.map((f) => [f.id, f]));
  const images = new Map();
  for (const a of S.project.attachments) {
    const f = a.assetId ? byId.get(a.assetId) : null;
    if (!f || !f.bytes?.length || !getSafeImageMime(f.path || f.name)) continue;
    for (const id of a.postIds) {
      if (!images.has(id)) images.set(id, []);
      if (!images.get(id).some((x) => x.assetId === f.id)) images.get(id).push({ assetId: f.id, name: attachmentName(a, f) });
    }
  }
  return images;
}

// 인쇄 문서에 넣을 그림을 준비한다. 돌려주는 값: Map(파일 ID → { bytes, type } 또는 null(열 수 없는 그림))
// 올린 원본이 아니라 워드에 넣는 것과 같은 ‘다시 그린 그림’(긴 변 1600픽셀 이하)을 쓴다. 휴대폰 사진을 원본 그대로 넣으면
// 한 반 분량의 PDF가 수백 MB가 되고 메모리도 그만큼 쓴다. 다시 그린 그림에는 사진 파일 속 촬영 정보도 따라오지 않는다.
// 한 번 준비한 그림은 워드 저장과 함께 기억해 쓴다. onPicture(끝난 수, 전체 수)로 진행을 알린다.
export async function printPictures(ids, onPicture) {
  const out = new Map();
  // 그림을 다시 그릴 수 없는 아주 오래된 브라우저에서는 전처럼 원본을 넣는다(인쇄가 아예 안 되는 것보다 낫다).
  if (typeof createImageBitmap !== "function") {
    for (const id of ids) {
      const f = S.assets.find((x) => x.id === id);
      const type = f && getSafeImageMime(f.path || f.name);
      out.set(id, type && f.bytes?.length ? { bytes: f.bytes, type } : null);
    }
    return out;
  }
  for (const [id, pic] of await preparePictures(ids, onPicture)) out.set(id, pic ? { bytes: pic.bytes, type: "image/" + pic.ext } : null);
  return out;
}

// 준비한 그림 하나를 인쇄 문서에 넣을 <figure>로 만든다. 원격 그림은 쓰지 않는다. 그림이 없으면(null) 만들지 않는다.
export function pictureFigure(picture, name, className) {
  if (!picture) return null;
  const url = URL.createObjectURL(new Blob([picture.bytes], { type: picture.type }));
  urls.push(url);
  const figure = node("figure");
  figure.className = className;
  const img = node("img");
  img.alt = name;
  img.src = url;
  figure.append(img);
  return { img, figure };
}

// 그림이 다 그려질 준비가 된 뒤에 인쇄 창을 열기 위해 기다린다. 열 수 없는 그림은 빼고 몇 장인지 돌려준다.
export async function settlePictures(pictures) {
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

// 인쇄 창이 닫히면 따로 만든 문서와 그림의 임시 주소를 치운다.
window.addEventListener("afterprint", clearCustomPrint);
