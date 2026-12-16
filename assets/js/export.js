import { utf8, safeName, csv, escapeHtml } from "./security.js";
import { LIMITS } from "./config.js";
// Reused bytes are written once; the first selected referencing post owns the path.
export function attachmentPath(p, asset, refs) {
  const ref = refs.find((a) => a.assetId === asset.id);
  if (!ref)
    return (
      "99_미연결파일/" + asset.id + "_" + safeName(asset.path.split("/").at(-1))
    );
  const post = p.posts.find((x) => x.selected && ref.postIds.includes(x.id));
  const section = p.sections.find((x) => x.id === post.sectionId);
  return `03_첨부자료/${section.id}_${safeName(section.name)}/${post.id}_${safeName(post.titleOriginal)}/${asset.id}_${safeName(asset.path.split("/").at(-1))}`;
}
export function summary(p, assets, records = []) {
  const posts = p.posts.filter((x) => x.selected),
    ids = new Set(posts.map((x) => x.id)),
    refs = p.attachments.filter((a) => a.postIds.some((id) => ids.has(id)));
  return {
    postsObserved: p.posts.length,
    postsSelected: posts.length,
    textProcessed: posts.filter((x) => x.bodyOriginal).length,
    attachmentReferences: refs.length,
    uniqueAssets: new Set(refs.map((a) => a.assetId).filter(Boolean)).size,
    filesSaved: records.filter((x) => x.status === "saved").length,
    filesPacked: records.filter((x) => x.status === "packed").length,
    externalLinks: refs.filter((a) => a.status === "linked_only").length,
    unresolved: refs.filter((a) => !a.assetId && a.status !== "linked_only")
      .length,
    unselected: p.posts.length - posts.length,
  };
}
// 작성자 이름 → ‘작성자N’ 대응. 전체 게시물의 첫 등장 순서로 번호를 매겨 선택이 바뀌어도 번호가 유지된다.
// 이 대응표는 화면 메모리에서만 쓰고 어떤 출력 파일에도 넣지 않는다.
export function authorAliases(p) {
  const aliases = new Map();
  for (const x of p.posts)
    if (x.authorOriginal && !aliases.has(x.authorOriginal))
      aliases.set(x.authorOriginal, "작성자" + (aliases.size + 1));
  return aliases;
}
export function documents(p, assets, options = {}) {
  const basis =
    p.coverage.basis === "api-response"
      ? "가져온 API 응답 기준"
      : "내보내기 파일 기준";
  // 작성자 가리기를 켜면 모든 출력 파일의 작성자 칸을 ‘작성자N’으로 바꾼다.
  // 제목·본문·첨부 안에 적힌 이름은 바꾸지 않는다(읽어주세요.txt에 명시).
  const aliases = options.anonymize ? authorAliases(p) : null;
  const files = new Map(),
    posts = p.posts
      .filter((x) => x.selected)
      .map((x) => {
        const copy = { ...x };
        if (aliases && x.authorOriginal)
          copy.authorOriginal = aliases.get(x.authorOriginal);
        // 댓글은 사용자가 고른 경우에만 어떤 출력물에든 넣는다(기본 제외).
        if (!options.comments)
          copy.commentsOriginal = copy.commentsPlain = null;
        return copy;
      }),
    ids = new Set(posts.map((x) => x.id)),
    refs = p.attachments.filter((a) => a.postIds.some((id) => ids.has(id))),
    used = new Set(refs.map((x) => x.assetId).filter(Boolean));
  const refsByPost = new Map();
  for (const a of refs)
    for (const id of a.postIds) {
      if (!refsByPost.has(id)) refsByPost.set(id, []);
      refsByPost.get(id).push(a);
    }
  // 읽기용 글모음의 순서. 화면에서 고른 정렬이 있으면 따르고, 없으면 원본 순서다.
  // 원문데이터.json과 게시물목록.csv는 항상 원본 순서로 둔다.
  const rank = options.order
    ? new Map(options.order.map((id, i) => [id, i]))
    : null;
  const reading = rank
    ? [...posts].sort((a, b) => rank.get(a.id) - rank.get(b.id))
    : posts;
  const edited = posts.filter((x) => x.organizedEdited).length;
  const add = (path, s) => files.set(path, typeof s === "string" ? utf8(s) : s);
  const section = (x) =>
    p.sections.find((s) => s.id === x.sectionId)?.name || "섹션 없음";
  const meta = (x) =>
    `[${x.id}] ${x.titleOriginal || "[제목 없음]"}\n섹션: ${section(x)}\n${options.author !== false ? "작성자: " + (x.authorOriginal || "원본에 정보 없음") + "\n" : ""}${options.date !== false ? "작성일: " + (x.createdAtOriginal || "원본에 정보 없음") + "\n" : ""}출처: ${x.sourceUrl || "원본에 정보 없음"}\n원문 위치: ${x.provenance.sourceFile} / ${x.provenance.sheet} / 행 ${x.provenance.row}\n${x.organizedEdited ? "정리본: 사용자가 직접 고침 (원문은 01_원문 참조)\n" : ""}`;
  const body = (x) =>
    meta(x) +
    "\n" +
    (x.bodyOrganized || "[본문 없음]") +
    "\n" +
    (x.commentsPlain ? "\n댓글:\n" + x.commentsPlain + "\n" : "");
  const all = reading.map(body).join("\n---\n\n");
  add(
    "01_원문/원문데이터.json",
    JSON.stringify(
      {
        ...p,
        authorsAnonymized: !!aliases,
        posts: posts.map((x) => ({ ...x })),
        attachments: refs,
      },
      null,
      2,
    ),
  );
  for (const x of posts) {
    add(
      `01_원문/게시물별/${x.id}_${safeName(x.titleOriginal)}.txt`,
      x.bodyOriginal,
    );
    add(
      `02_줄글정리/게시물별/${x.id}_${safeName(x.titleOriginal)}.txt`,
      body(x) +
        "\n첨부 대조:\n" +
        (refsByPost.get(x.id) || [])
          .map((a) => a.id + " " + a.reference + " · " + a.match.status)
          .join("\n"),
    );
  }
  add("02_줄글정리/전체_글모음.txt", all);
  add("02_줄글정리/전체_글모음.md", all);
  for (const s of p.sections) {
    const group = reading.filter((x) => x.sectionId === s.id);
    if (group.length)
      add(
        `02_줄글정리/섹션별_글모음/${s.id}_${safeName(s.name)}.md`,
        group.map(body).join("\n---\n"),
      );
  }
  // 작성자별 글모음: 파일명에는 실명을 넣지 않고 W-번호만 쓴다. 작성자 표시를 끄면 만들지 않는다.
  if (options.author !== false) {
    const writers = [...new Set(posts.map((x) => x.authorOriginal || ""))];
    if (writers.some(Boolean)) {
      const index = ["# 작성자별 글모음 목록", ""];
      writers.forEach((name, i) => {
        const id = "W-" + String(i + 1).padStart(3, "0");
        const group = reading.filter(
          (x) => (x.authorOriginal || "") === name,
        );
        const label = name || "원본에 작성자 정보 없음";
        index.push(`- ${id}.md · ${label} · 게시물 ${group.length}개`);
        add(
          `02_줄글정리/작성자별_글모음/${id}.md`,
          `# ${label}\n\n` + group.map(body).join("\n---\n"),
        );
      });
      add("02_줄글정리/작성자별_글모음/작성자_목록.md", index.join("\n") + "\n");
    }
  }
  add(
    "02_줄글정리/글_읽기.html",
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>글 읽기</title><style>body{font:16px/1.7 system-ui;max-width:900px;margin:40px auto;padding:20px}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>글 모음 · ' +
      basis +
      "</h1><pre>" +
      escapeHtml(all) +
      "</pre></html>",
  );
  add(
    "00_안내와목록/게시물목록.csv",
    csv([
      ["ID", "제목", "섹션", "작성자", "작성일", "출처", "입력 위치"],
      ...posts.map((x) => [
        x.id,
        x.titleOriginal,
        section(x),
        x.authorOriginal,
        x.createdAtOriginal,
        x.sourceUrl,
        JSON.stringify(x.provenance),
      ]),
    ]),
  );
  add(
    "00_안내와목록/첨부파일대조표.csv",
    csv([
      [
        "첨부ID",
        "게시물ID",
        "원본 참조",
        "연결",
        "근거",
        "확보상태",
        "실패사유",
        "원본확인",
        "실패분류",
        "HTTP",
        "공급자코드",
        "확보바이트",
        "출력경로",
      ],
      ...refs.map((a) => [
        a.id,
        a.postIds.join(";"),
        a.reference,
        a.match.status,
        a.match.evidence,
        a.status,
        a.failure?.message || "",
        a.originalStatus || "입력 파일 기준",
        a.failure?.category || "",
        a.failure?.httpStatus ?? "",
        a.failure?.providerCode || "",
        a.bytesReceived,
        a.assetId
          ? attachmentPath(
              p,
              assets.find((f) => f.id === a.assetId),
              refs,
            )
          : "",
      ]),
    ]),
  );
  add(
    "00_안내와목록/미확보자료.csv",
    csv([
      [
        "첨부ID",
        "게시물ID",
        "참조",
        "상태",
        "실패사유",
        "실패분류",
        "HTTP",
        "공급자코드",
        "다음 행동",
      ],
      ...refs
        .filter((a) => !a.assetId && a.status !== "linked_only")
        .map((a) => [
          a.id,
          a.postIds.join(";"),
          a.reference,
          a.status + " / " + a.match.status,
          a.failure?.message || a.match.evidence,
          a.failure?.category || "",
          a.failure?.httpStatus ?? "",
          a.failure?.providerCode || "",
          "원본에서 파일 확보 후 수동 연결",
        ]),
    ]),
  );
  add(
    "04_외부링크/외부링크목록.md",
    refs
      .filter((a) => a.sourceUrl)
      .map(
        (a) =>
          `${a.id} · ${a.postIds.join(",")} · ${a.sourceUrl} · ${a.status === "linked_only" ? "링크만 보관" : "원격 파일 요청 안 함"}`,
      )
      .join("\n"),
  );
  const everLinked = new Set(p.attachments.map((a) => a.assetId));
  for (const f of assets) {
    if (used.has(f.id)) add(attachmentPath(p, f, refs), f.bytes);
    else if (!everLinked.has(f.id))
      add(
        "99_미연결파일/" + f.id + "_" + safeName(f.path.split("/").at(-1)),
        f.bytes,
      );
  }
  add(
    "00_안내와목록/읽어주세요.txt",
    basis +
      "이며 전체 보드 수집은 미확인입니다. 원문/정리본/첨부/미확보 목록을 구분합니다. ZIP packed는 ZIP 포함 확인이며 디스크 저장 확인이 아닙니다. HTML·SVG·스크립트·실행파일 첨부는 보관만 하며 앱에서 실행하지 않았습니다." +
      (aliases
        ? "\n작성자 가리기: 모든 문서와 목록의 작성자 칸을 ‘작성자N’으로 바꿔 저장했습니다. 제목·본문·댓글·첨부 파일 안에 적힌 이름은 바꾸지 않았으니 공유 전에 직접 확인하세요. 이름 대응표는 저장하지 않았습니다."
        : "") +
      (options.orderLabel
        ? `\n글모음 순서: 전체·섹션별·작성자별 글모음은 화면에서 고른 ‘${options.orderLabel}’ 순서입니다. 원문데이터.json과 게시물목록.csv는 원본 순서입니다.`
        : "") +
      (edited
        ? `\n직접 고친 정리본: 게시물 ${edited}건의 정리본은 사용자가 직접 고친 글입니다. 원문은 01_원문에 바뀌지 않은 채 있습니다.`
        : "") +
      (options.comments && posts.some((x) => x.commentsPlain)
        ? "\n댓글: 사용자가 선택해 정리본 글모음과 원문데이터.json에 댓글을 포함했습니다."
        : ""),
  );
  return files;
}
export function finalize(p, assets, files, records, mode) {
  files.set(
    "00_안내와목록/수집결과.json",
    utf8(
      JSON.stringify(
        {
          basis: p.coverage.basis,
          coverage: p.coverage,
          mode,
          writeFailures: records.filter((r) => r.status === "failed").length,
          ...summary(p, assets, records),
        },
        null,
        2,
      ),
    ),
  );
  files.set(
    "00_안내와목록/manifest.json",
    utf8(
      JSON.stringify(
        {
          schemaVersion: "1.0",
          projectId: p.projectId,
          mode,
          scope: p.coverage.basis,
          diskConfirmed:
            mode === "folder" && records.every((r) => r.status === "saved"),
          records,
        },
        null,
        2,
      ),
    ),
  );
}
export function makeZip(files) {
  let size = 0;
  for (const b of files.values()) size += b.length;
  if (size > LIMITS.zip)
    throw Error(
      "ZIP 원본 데이터 100MiB 초과: 파일을 나누거나 폴더 저장을 사용하세요.",
    );
  const input = Object.create(null);
  for (const [path, bytes] of files) input[path] = bytes;
  return fflate.zipSync(input, { level: 0 });
}
export async function writeFile(root, path, bytes) {
  let stream;
  try {
    const parts = path.split("/");
    let dir = root;
    for (const s of parts.slice(0, -1))
      dir = await dir.getDirectoryHandle(s, { create: true });
    const handle = await dir.getFileHandle(parts.at(-1), { create: true });
    stream = await handle.createWritable();
    await stream.write(bytes);
    await stream.close();
    return {
      path,
      bytes: bytes.length,
      status: "saved",
      integrity: "write-complete",
      hash: null,
    };
  } catch {
    try {
      await stream?.abort();
    } catch {}
    return {
      path,
      bytes: bytes.length,
      status: "failed",
      integrity: "not-checked",
      hash: null,
    };
  }
}
// 선택한 폴더 안에 아직 없는 이름의 새 작업 폴더만 만든다. 기존 폴더는 건드리지 않는다.
export async function createWorkFolder(parent, name) {
  for (let i = 0; i < 10; i++) {
    const candidate = name + (i ? "_" + i : "");
    try {
      await parent.getDirectoryHandle(candidate);
      continue;
    } catch (e) {
      if (e.name !== "NotFoundError") throw e;
    }
    return {
      root: await parent.getDirectoryHandle(candidate, { create: true }),
      name: candidate,
    };
  }
  throw Error("새 작업 폴더를 만들 수 없습니다.");
}
export async function writeFolder(parent, name, files, p, assets) {
  const created = await createWorkFolder(parent, name);
  const root = created.root;
  name = created.name;
  const records = [];
  for (const [path, b] of files) records.push(await writeFile(root, path, b));
  const failed = records.filter((r) => r.status === "failed");
  if (failed.length) {
    const missing = files.get("00_안내와목록/미확보자료.csv");
    files.set(
      "00_안내와목록/미확보자료.csv",
      utf8(
        new TextDecoder().decode(missing) +
          "\r\n" +
          csv(
            failed.map((r) => [
              "쓰기 실패",
              "",
              "",
              r.path,
              "권한/디스크 여유 확인 후 새 작업으로 재저장",
            ]),
          ).replace(/^\uFEFF/, ""),
      ),
    );
    records.push(
      await writeFile(
        root,
        "00_안내와목록/미확보자료.csv",
        files.get("00_안내와목록/미확보자료.csv"),
      ),
    );
  }
  finalize(p, assets, files, records, "folder");
  for (const path of [
    "00_안내와목록/수집결과.json",
    "00_안내와목록/manifest.json",
  ])
    records.push(await writeFile(root, path, files.get(path)));
  return { name, records };
}
