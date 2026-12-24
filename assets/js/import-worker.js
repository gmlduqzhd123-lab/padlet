// Classic worker: vendor UMD bundles stay local; application adapters are ES modules.
importScripts("../vendor/xlsx-0.20.3.min.js", "../vendor/fflate-0.8.2.js");
let adapters;
import("./local-import.js?v=2026.12.18-9")
  .then((module) => {
    adapters = module;
    self.postMessage({ ready: true });
  })
  .catch(() =>
    self.postMessage({
      fatal:
        "앱 파일 일부를 불러오지 못했습니다. 인터넷 연결을 확인하고 페이지를 새로고침해 주세요.",
    }),
  );
self.onmessage = async ({ data }) => {
  const { id, action, args } = data;
  try {
    if (!adapters || !["readTable", "readAssets"].includes(action))
      throw Error("파일을 읽을 준비가 되지 않았습니다. 다시 올려 주세요.");
    const result = await adapters[action](...args);
    // 첨부파일 바이트는 복사하지 않고 화면 쪽으로 옮긴다(사진이 많을 때 메모리 최고치가 절반 가까이 준다).
    // 파일마다 따로 만든 버퍼이고 Worker는 넘긴 뒤에 다시 쓰지 않는다. 같은 버퍼를 두 번 넣으면 오류가 나므로 한 번씩만 넣는다.
    const moved =
      action === "readAssets" ? [...new Set(result.map((f) => f.bytes.buffer))] : [];
    self.postMessage({ id, result }, moved);
  } catch (error) {
    self.postMessage({
      id,
      error: adapters
        ? adapters.describeError(error)
        : "파일을 읽을 준비가 되지 않았습니다. 다시 올려 주세요.",
    });
  }
};
