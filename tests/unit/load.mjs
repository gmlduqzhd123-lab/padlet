// Developer-only. 브라우저 없이 도는 계산 시험(tests/unit/*.test.mjs)이 함께 쓰는 도우미.
// 앱의 계산 모듈(assets/js)을 파일 경로로 바로 불러온다. 빌드도 브라우저도 필요 없다.
// 모듈끼리 주고받는 "./x.js?v=…" 주소는 Node가 그대로 따라간다.
//   실행: node --test tests/unit/*.test.mjs   (가상 자료만 쓴다. Node 22는 폴더 이름만 주면 찾지 못한다)
// 여기서는 오래 지켜야 할 약속만 본다(경로 안전, 수식·태그 막기, 번호 매기기, 묶는 기준 같은 것).
// 화면에 보이는 세부(이름을 몇 자에서 자르는지, 날짜를 어떻게 읽는지 등)는 tests/*.cjs의 화면 시험이 본다.
import { createRequire } from "node:module";

export const load = (name) => import(new URL(`../../assets/js/${name}.js`, import.meta.url).href);
// 저장소의 CommonJS 파일(tools/*.cjs, assets/vendor)을 불러올 때 쓴다.
export const requireFromRepo = createRequire(new URL("../../", import.meta.url));

// 가상의 글 하나. 필요한 칸만 덮어쓴다.
export const post = (n, over = {}) => ({
  id: "P-" + String(n).padStart(4, "0"),
  sectionId: "S-001",
  attachmentIds: [],
  titleOriginal: `가상 글 ${n}`,
  bodyOriginal: `가상 본문 ${n}`,
  bodyOrganized: `가상 본문 ${n}`,
  authorOriginal: `가상학생${n}`,
  createdAtOriginal: "",
  selected: true,
  ...over,
});

const pad = (n, width) => String(n).padStart(width, "0");
// 가상의 첨부 기록 하나(올린 파일과 아직 연결되지 않은 상태).
export const attachment = (n, postIds, over = {}) => ({
  id: "A-" + pad(n, 4),
  postIds,
  reference: `가상파일${n}.png`,
  originalName: `가상파일${n}.png`,
  mediaKind: "image",
  sourceUrl: null,
  assetId: null,
  match: { status: "unmatched", evidence: "파일 없음" },
  status: "manual_required",
  bytesReceived: 0,
  hash: null,
  integrity: "not-checked",
  ...over,
});
// 가상의 작업 자료. 파일 하나를 읽어 만든 것과 같은 모양이다(local-import.js의 normalize 참고).
export const project = (posts, over = {}) => ({
  schemaVersion: "1.0",
  projectId: "00000000-0000-4000-8000-000000000000",
  createdAt: "2026-01-01T00:00:00.000Z",
  sourceMode: "local",
  board: { title: "가상보드.csv", provenance: "export-file" },
  coverage: { basis: "export-file", expectedPosts: null, observedPosts: posts.length, status: "unknown", warnings: [] },
  sections: [
    { id: "S-001", name: "1모둠" },
    { id: "S-002", name: "2모둠" },
  ],
  posts,
  attachments: [],
  ...over,
});
// 만들어진 글(XML·HTML)의 태그 짝이 맞는지 본다(브라우저의 해석기 없이 하는 간단한 확인).
export function wellFormed(xml) {
  const open = [];
  const body = xml.replace(/^<\?xml[^>]*\?>\s*/, "");
  for (const m of body.matchAll(/<(\/?)([\w:.-]+)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>|<|>/g)) {
    if (m[0] === "<" || m[0] === ">") return `짝 없는 ${m[0]} (위치 ${m.index})`;
    if (m[4]) continue;
    if (!m[1]) open.push(m[2]);
    else if (open.pop() !== m[2]) return `닫는 태그가 맞지 않음: ${m[2]} (위치 ${m.index})`;
  }
  return open.length ? `닫히지 않은 태그: ${open.join(", ")}` : "";
}
