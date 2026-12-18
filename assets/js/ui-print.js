// 인쇄 전용 문서(#printDoc)를 문집·포트폴리오처럼 따로 만든 문서로 채울 때의 공통 절차.
// 보통 인쇄 문서(ui-save)와 섞이지 않게 S.printMode로 구분하고, 그림의 임시 주소는 인쇄가 끝나면 푼다.
import { S } from "./ui-state.js?v=2026.12.18-8";
import { $, node } from "./ui-dom.js?v=2026.12.18-8";
import { getSafeImageMime } from "./ui-detail.js?v=2026.12.18-8";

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
      if (!images.get(id).some((x) => x.assetId === f.id)) images.get(id).push({ assetId: f.id, name: f.name || a.reference });
    }
  }
  return images;
}

// 올린 그림 파일 하나를 인쇄 문서에 넣을 <figure>로 만든다. 원격 그림은 쓰지 않는다.
export function pictureFigure(assetId, name, className) {
  const f = S.assets.find((x) => x.id === assetId);
  const url = URL.createObjectURL(new Blob([f.bytes], { type: getSafeImageMime(f.path || f.name) }));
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
