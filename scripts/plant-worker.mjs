import { parentPort, workerData } from "node:worker_threads";

// 固定版の renderToString が必要とする寸法と診断用の文字だけを持つ。
// 文字幅は概算。書体や実際の配置は検査しない。
function measureText(text) {
  return { width: [...text].length * 12, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 3,
    fontBoundingBoxAscent: 11, fontBoundingBoxDescent: 3 };
}

class Element {
  style = {};
  children = [];
  constructor(tagName) { this.tagName = tagName; }
  appendChild(child) { this.children.push(child); return child; }
  insertBefore(child, before) {
    const index = this.children.indexOf(before);
    if (index < 0) return this.appendChild(child);
    this.children.splice(index, 0, child);
    return child;
  }
  setAttribute(key, value) {
    if (key === "fill") this.fill = value;
    if (key === "data-diagram-type") this.type = value;
  }
  setAttributeNS(_, key, value) { this.setAttribute(key, value); }
  getBBox() { return { x: 0, y: -11, width: measureText(this.textContent ?? "").width, height: 15 }; }
}

function inspect(root) {
  if (root.tagName !== "svg") return { runtime: true };
  const text = [];
  let textOnly = true;
  function visit(node) {
    if (node.tagName === "text") text.push(node);
    else if (!["svg", "g", "defs"].includes(node.tagName)) textOnly = false;
    node.children.forEach(visit);
  }
  visit(root);

  // エラー図も成功コールバックに届く。一般のラベルにある "Syntax Error?" は無視する。
  const first = text[0];
  const last = text.at(-1);
  if (textOnly && text.length === 1 && /^Your data does not sound like (JSON|YAML|HCL) data$/.test(first.textContent)) {
    return { data: true };
  }
  if (textOnly && first?.textContent === "Diagram not supported by this release of PlantUML" &&
      text[2]?.textContent.startsWith("Sorry, but the following directive")) {
    return { row: 1, type: "unsupported" };
  }
  if (/^An error has occurred[!: ]/.test(first?.textContent) &&
      text.some(node => /PlantUML .*has crashed/.test(node.textContent))) return { runtime: true };
  const header = first?.fill === "#33FF02" && /^PlantUML version\b/.test(first.textContent);
  if (header || root.type === "error") {
    const marker = text.find(node => /^\[From .+\(line \d+\)\s*\]$/.test(node.textContent));
    const row = Number(/\(line (\d+)\)/.exec(marker?.textContent)?.[1]);
    if (row && last.fill === "#FF0000") {
      if (/^\s*No such color/.test(last.textContent)) return { row, type: "color" };
      if (/^\s*Empty description/.test(last.textContent)) return { row, type: "empty" };
      if (/^\s*Cannot create group/.test(last.textContent)) return { row, type: "group" };
      const type = /Assumed diagram type: (\w+)/.exec(last.textContent)?.[1];
      return { row, type };
    }
    if (root.type === "error") return { runtime: true };
  }
  return null;
}

// ブラウザの文書や外部リソースは作らない。渡すものは図の行の配列だけ。
globalThis.fetch = undefined;
globalThis.document = {
  baseURI: import.meta.url,
  body: { appendChild() {}, removeChild() {} },
  getElementById: () => null,
  createElementNS: (_, name) => new Element(name),
  createElement(name) {
    if (name !== "canvas") throw new Error("Unsupported element");
    return { getContext: () => ({ measureText }) };
  },
};
globalThis.window = { document, __pl_script_state: Object.create(null) };
globalThis.XMLSerializer = class {
  serializeToString(root) { return JSON.stringify(inspect(root)); }
};

// 同梱アイコンの形は検査しない。原稿からファイル名やスクリプトを取得しない。
globalThis.DOMParser = class {
  parseFromString() { return {}; }
};

await import("@plantuml/core/viz-global.js");
const { renderToString } = await import("@plantuml/core");

for (const lines of workerData) {
  try {
    if (lines.some(s => /<(?:#\w+)?:/.test(s))) {
      await import("@plantuml/core/emoji.js");
      window.__pl_script_state["emoji.js"] = { state: "loaded" };
    }
    if (lines.some(s => /<(?:#\w+)?&/.test(s))) {
      await import("@plantuml/core/openiconic.js");
      window.__pl_script_state["openiconic.js"] = { state: "loaded" };
    }
    const data = await new Promise((resolve, reject) => renderToString(lines, resolve, reject));
    parentPort.postMessage(JSON.parse(data));
  } catch {
    parentPort.postMessage({ runtime: true });
  }
}
