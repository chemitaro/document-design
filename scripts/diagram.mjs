// CLI と組み込み用の描画本体で、実行前の検査と行対応を共有する。
export function createDiagramTools() {
  function syntax(line, message, fix) {
    return { code: "plantuml-syntax", line, message, fix };
  }

  // プリプロセッサは命令や参照先を組み立てられる。レイアウト指定を除き実行しない。
  const references = [
    /^\s*!(?!pragma\s+(?:teoz\s+(?:true|false)|layout\s+(?:smetana|elk))\s*$)/i,
    /!\s*(?:include|import\b|theme\b)|%\s*[a-z_]\w*\s*\(/i,
    /<\s*(?:img|image|svg|script|iframe)\b|<\s*style\b[^>]*\bsrc\s*=/i,
    /\b(?:backgroundImage\b|(?:image|shapefile|href|src)\s*=|url\s*\()|@import\b/i,
    /\[\[(?:\.{0,2}[/\\]|[a-z]:|[\w-]+\.)|\b(?:file|https?|ftp|jar|javascript):\S|data:[\w.-]+\/[\w.+-]+[;,]/i,
  ];

  function unsafeLine(lines) {
    for (let i = 0; i < lines.length; i++) {
      const start = i;
      let text = lines[i];
      while (i + 1 < lines.length && /\\\s*$/.test(text)) {
        text = text.replace(/\\\s*$/, "") + lines[++i].trimStart();
      }
      if (references.some(pattern => pattern.test(text))) return start;
    }
    return -1;
  }

  function prepare({ source, line, stripTitle }) {
    const lines = source.split(/\r\n?|\n/);
    const unsafe = unsafeLine(lines);
    if (unsafe !== -1) {
      return { code: "plantuml-unsafe", line: line + unsafe,
        message: "PlantUML に外部参照または動的な命令があります。",
        fix: "include、関数、画像やファイルの参照を外し、図に必要な内容を直接書いてください。" };
    }
    const first = lines.findIndex(text => text.trim());
    const last = lines.findLastIndex(text => text.trim());
    const kind = /^\s*@start(\w+)\b/.exec(lines[first])?.[1];
    if (!kind) {
      return syntax(line + Math.max(first, 0), "PlantUML の開始行がありません。",
        "図の先頭に @startuml など、図の種類に合う開始行を置いてください。");
    }

    let end = -1;
    for (let i = first + 1; i <= last; i++) {
      if ((end !== -1 && lines[i].trim()) || /^\s*@start\w+/i.test(lines[i])) {
        return syntax(line + i, "一つの囲みに複数の図や余分な行があります。",
          "図ごとに囲みを分け、説明は囲みの外に置いてください。");
      }
      if (/^\s*@end\w+/i.test(lines[i])) end = i;
    }
    if (end === -1 || lines[end].trim() !== "@end" + kind) {
      return syntax(line + last, "PlantUML の開始行に対応する終了行がありません。",
        "図の最後に @end" + kind + " を一行で書いてください。");
    }
    const body = [], numbers = [];
    for (let i = first; i <= last; i++) {
      if (stripTitle && /^\s*title\s+/i.test(lines[i])) continue;
      body.push(lines[i]);
      numbers.push(line + i);
    }
    body[0] = body[0].trimStart();
    body[body.length - 1] = body.at(-1).trimEnd();
    return { body, numbers, kind, line: line + first };
  }

  // 1.2026.6 の絵文字とアイコンの表記。コメント、~ で保護した記号、未完のラベルは含めない。
  function assets(lines) {
    const text = lines.join("\n").replace(/^[ \t]*'.*$|\/'[\s\S]*?'\//gm, "")
      .replace(/~~/g, "").replace(/~</g, "");
    const tag = /<(?:#\w+)?(:[0-9a-z][0-9_a-z]*:|&[-\w]+)[{,]?(?:(?:scale=|\*)[0-9.]+)?(?:,?color[= :](?:#[0-9a-f]{1,8}|\w+))?\}?>/gi;
    const names = [];
    for (const [, symbol] of text.matchAll(tag)) {
      const name = symbol[0] === ":" ? "emoji.js" : "openiconic.js";
      if (!names.includes(name)) names.push(name);
      if (names.length === 2) break;
    }
    return names;
  }

  return { prepare, syntax, assets };
}
