// 組み込み用の描画本体に関数のまま挿入する。原稿やページの meta は設定に使わない。
export function createVendors({ plantuml, network, vendorBase }, vendor, { loadScript, loadModule, cdn }) {
  const integrity = {
    "highlight.min.js": "sha256-xKOZ3W9Ii8l6NUbjR2dHs+cUyZxXuUcxVMb7jSWbk4E=",
    "viz-global.js": "sha256-/Gyi3oPdTj/Kln1SFBInd4kKXNGrEBEVofcW/ITm3F4=",
    "plantuml.js": "sha256-h7jHTBuVIO5ln00sjeFq4ZyfITZYVqU9B2ao+mArJNg=",
    "emoji.js": "sha256-47l6EDtIuwCm13zwZn86D9oKN5nPvF4iSU/N4CShjkk=",
    "openiconic.js": "sha256-s0ptfAMVrUwdeAvP6S57+omrvU+iCuQZ40CfHMT1bFI="
  };

  function localDirectory(path) {
    if (typeof path !== "string" || !path.endsWith("/") || /[\s\\?#\x00-\x1f\x7f]|%(?![\da-f]{2})/i.test(path) ||
        path.startsWith("//") || (/^[a-z][\w+.-]*:/i.test(path) && !/^https?:\/\/[^/]/i.test(path))) return;
    try {
      const page = new URL(location.href);
      const url = new URL(path, page);
      if (/^https?:$/.test(page.protocol) && url.origin === page.origin && !url.username && !url.password) return url.href;
    } catch { /* 利用できないパスからは読み込まない */ }
  }
  const allowCDN = network === "cdn";
  const local = network === "local" || allowCDN ? localDirectory(vendorBase) : null;
  const directories = { hljs: "highlightjs/11.11.1/", plantuml: "plantuml/1.2026.6/" };

  // HTTP で Web Crypto がない時も、取得したバイトを Fetch の integrity で照合する。
  // 同じ URL を script でもう一度取りに行くと内容が変わり得るため、そのバイトだけを実行する。
  async function checked({ base, mode }, file) {
    const url = new URL(file, base).href;
    const request = new Request(url, {
      mode, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      integrity: integrity[file], signal: AbortSignal.timeout(10000)
    });
    if (!request.integrity || request.integrity !== integrity[file] || request.redirect !== "error") {
      throw new Error("読み込みの条件を確認できません。");
    }
    const response = await fetch(request);
    if (!response.ok || response.redirected || response.url !== url) throw new Error("部品を取得できませんでした。");
    return new Blob([await response.arrayBuffer()], { type: "text/javascript" });
  }
  async function execute(blob, run) {
    const url = URL.createObjectURL(blob);
    try { return await run(url); }
    finally { URL.revokeObjectURL(url); }
  }
  async function load(kind, run, record = kind) {
    if (local) {
      try {
        // sandbox の不透明な実行元では、ページと同じ配信元の URL にも CORS が必要。
        const mode = window.origin === "null" ? "cors" : "same-origin";
        const result = await run({ base: local + directories[kind], mode });
        if (record) vendor[record] = "local";
        return result;
      } catch (error) {
        if (!allowCDN) throw error;
      }
    }
    if (!allowCDN) throw new Error("部品の取得先がありません。");
    const result = await run({ base: cdn[kind], mode: "cors" });
    if (record) vendor[record] = "cdn";
    return result;
  }
  const canHighlight = () => typeof window.hljs?.getLanguage === "function" && typeof window.hljs?.highlight === "function";
  const optional = new Map();
  async function install(file) {
    const ready = () => file === "emoji.js"
      ? window.PLANTUML_EMOJI && window.PLANTUML_EMOJI_SHORTCUT
      : window.PLANTUML_OPENICONIC;
    if (!ready()) {
      await load("plantuml", async base => {
        await execute(await checked(base, file), loadScript);
        if (!ready()) throw new Error("図の追加部品がありません。");
      }, null);
    }
    // 描画部品が文書の base URL を基準に未検証の script を追加しないようにする。
    const state = window.__pl_script_state ??= Object.create(null);
    state[file] = { state: "loaded" };
  }
  return {
    fonts: allowCDN,
    async icons(files) {
      for (const file of files) {
        if (!optional.has(file)) optional.set(file, install(file));
        await optional.get(file);
      }
    },
    async highlight() {
      if (canHighlight()) { vendor.hljs = "embedded"; return; }
      await load("hljs", async base => {
        await execute(await checked(base, "highlight.min.js"), loadScript);
        if (!canHighlight()) throw new Error("色分けの部品がありません。");
      });
    },
    async diagram() {
      if (typeof plantuml?.renderToString === "function") { vendor.plantuml = "embedded"; return plantuml; }
      return load("plantuml", async base => {
        const viz = await checked(base, "viz-global.js");
        const engine = await checked(base, "plantuml.js");
        await execute(viz, loadScript);
        if (typeof window.Viz?.instance !== "function") throw new Error("図の配置用の部品がありません。");
        const mod = await execute(engine, loadModule);
        if (typeof mod?.renderToString !== "function") throw new Error("図の描画部品がありません。");
        return mod;
      });
    }
  };
}
