// Classic worker: vendor UMD bundles stay local; application adapters are ES modules.
importScripts("../vendor/xlsx-0.20.3.min.js", "../vendor/fflate-0.8.2.js");
let adapters;
import("./local-import.js?v=2026.12.18-7")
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
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({
      id,
      error: adapters
        ? adapters.describeError(error)
        : "파일을 읽을 준비가 되지 않았습니다. 다시 올려 주세요.",
    });
  }
};
