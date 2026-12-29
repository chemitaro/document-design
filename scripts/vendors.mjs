// 組み込み用の描画本体に関数のまま挿入する。原稿やページの meta は設定に使わない。
export function createVendors({ plantuml }, vendor) {
  return {
    fonts: false,
    async highlight() {
      if (typeof window.hljs?.getLanguage !== "function" || typeof window.hljs?.highlight !== "function") {
        throw new Error("色分けの部品が用意されていません。");
      }
      vendor.hljs = "embedded";
    },
    async diagram() {
      if (typeof plantuml?.renderToString !== "function") throw new Error("図の描画部品が用意されていません。");
      vendor.plantuml = "embedded";
      return plantuml;
    }
  };
}
