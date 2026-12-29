// 配信用にもこの関数をそのまま使う。原稿・拡張を実行せず、同梱の Marked で字句を読む。
export function createManuscript(marked) {
  const label = { label: true };
  const sections = { body: "sections" };
  const pair = { ...sections, count: 2 };
  const list = { body: "list" };
  const table = { body: "table" };
  const namedColumns = { ...table, columnNames: true };
  const tone = ["accent", "info", "note", "success", "ok", "warning", "danger", "solid"];
  const diagram = { attrs: { id: "id", caption: "text" } };
  const rules = {
    frontmatter: ["title", "lead", "lang", "category", "audience", "updated", "status", "version", "docid", "tags", "autoterms"],
    blocks: {
      note: label, tip: label, warning: label, danger: label, success: label, summary: label,
      tabs: sections, details: { ...label, flags: ["open"] }, columns: sections, wide: {},
      cards: { ...sections, flags: ["wide"], attrs: { cols: ["2", "4"] },
        heading: { attrs: { icon: "icon", badge: "text", tone, href: "link", link: "link", more: "text" } } },
      compare: { ...namedColumns, flags: ["wide"], attrs: { 推奨: "text", recommend: "text" } },
      proscons: pair, beforeafter: pair,
      decision: { ...label, ...sections, attrs: { status: "text", 状態: "text", date: "text", 日付: "text" } },
      steps: { ...list, flags: ["horizontal"], ordered: true, item: {} },
      flow: { ...list, flags: ["wide"], item: { attrs: { icon: "icon" } } },
      timeline: { ...list, item: { flags: ["now", "現在"] } },
      layers: { ...list, item: { attrs: { icon: "icon" } } },
      tree: { body: "literal" }, walkthrough: { ...label, ...sections }, guide: { ...label, ...list },
      metrics: { ...list, item: { flags: ["good", "bad"], attrs: { spark: "spark" } } },
      chart: { ...namedColumns, flags: ["line", "bar"],
        attrs: { title: "text", sub: "text", unit: "text", target: "number", targetLabel: "text", id: "id" } },
      datatable: { ...label, ...table }, keyvalue: { ...list, attrs: { cols: ["1"] } }, raci: namedColumns, risks: table,
      roadmap: { ...list, item: { flags: ["done", "doing", "todo", "hold", "完了", "進行中", "予定", "保留"] } },
      progress: { ...label, ...list, item: { flags: ["warn", "遅れ"] } },
      annotate: { ...label, ...list, ordered: true }, terminal: { ...label, body: "literal", attrs: { title: "text" } },
      api: { label: true, attrs: { auth: "text" } },
      frame: { flags: ["browser", "phone"], attrs: { url: "text", caption: "text", title: "text" } },
      example: { ...label, flags: ["stack"], attrs: { tag: "text", desc: "text" } },
      glossary: list, checklist: { ...label, ...list, attrs: { id: "key" } }, quiz: { ...label, ...list },
      faq: { ...label, ...sections }, sources: list
    },
    inlines: {
      badge: { attrs: { tone, icon: "icon" }, flags: tone }, status: {}, fact: { empty: true }, guess: { empty: true },
      mark: {}, term: {}, abbr: { attrs: { title: "text", full: "text" } }, ref: { value: "id" },
      copy: {}, kbd: {}, btn: { flags: ["primary", "danger"] }, progress: { value: "percent" }, icon: { value: "icon" }
    },
    fences: { plantuml: diagram, puml: diagram },
    code: { freeWords: true, attrs: { title: "text", file: "text", ln: ["true", "false"], hl: "range" }, flags: ["ln"] },
    icons: ("dot info bulb alert octagon checkCircle check x minus plus triangle plusCircle minusCircle fit fillScreen " +
      "fullscreen fullscreenExit expand copy code sun moon monitor menu hash arrowRight arrowDown arrowUp chevronRight " +
      "chevronLeft chevronDown external server database cpu user shield clock zap layers file folder box plug queue bell " +
      "search book question trendUp trendDown download target branch terminal globe mail card cart pencil calendar table " +
      "history sparkle move gauge list pause circle type flag sortAsc sortDesc").split(" ")
  };
  // 描画と検査で同じ行を読み、検査時だけ形式の誤りを報告する。
  function parseFrontmatter(src, fragment = false, report) {
    const lines = src.split("\n");
    const fail = (line, message, fix) => report?.("frontmatter", line, message, fix);
    if (!/^---[ \t]*$/.test(lines[0])) {
      if (!fragment) fail(1, "原稿に前置きがありません。", "先頭に ---、title: 題名、--- を1行ずつ書いてください。");
      return { meta: {}, body: src };
    }
    // 従来の描画は前置きが1行以上ある場合だけ外す。検査は空の前置きも診断する。
    const end = lines.findIndex((line, i) => i >= (report ? 1 : 2) && /^---[ \t]*$/.test(line));
    if (end < 0) {
      fail(1, "前置きに終端がありません。", "本文の直前に --- だけの行を入れてください。");
      return { meta: {}, body: report ? lines.slice(1).join("\n") : src };
    }
    const meta = Object.create(null);
    const unquote = s => s.replace(/^["']|["']$/g, "");
    let current;
    const seen = new Set();
    const scalar = value => /^["']/.test(value)
      ? value.length > 1 && value.at(-1) === value[0] && value.slice(1, -1).trim()
      : value && !/^\[.*\]$/.test(value);
    let tags = false;
    for (let i = 1; i < end; i++) {
      const row = lines[i];
      if (!row.trim() || /^\s*#/.test(row)) continue;
      const item = /^\s+-\s+(.*)$/.exec(row);
      if (item && current) {
        if (!Array.isArray(meta[current])) meta[current] = [];
        meta[current].push(unquote(item[1].trim()));
        if (tags && scalar(item[1].trim())) continue;
      }
      const field = /^([\w-]+)\s*:\s*(.*)$/.exec(row);
      if (field) {
        current = field[1];
        const value = field[2].trim();
        meta[current] = value.startsWith("[") && value.endsWith("]")
          ? value.slice(1, -1).split(",").map(s => unquote(s.trim())).filter(Boolean)
          : value === "" ? [] : unquote(value);
      }
      if (!report) continue;
      if (!field || !rules.frontmatter.includes(field[1])) {
        fail(i + 1, "前置きの項目を読み取れません。", "「項目: 値」の形で " + rules.frontmatter.join("、") + " を使ってください。");
        continue;
      }
      const key = field[1], value = field[2].trim();
      if (seen.has(key)) fail(i + 1, key + " が重複しています。", "同じ項目を1つにまとめてください。");
      seen.add(key);
      tags = key === "tags" && !value;
      if (key === "tags") {
        if (tags ? !/^\s+-\s+\S/.test(lines[i + 1]) : !/^\[.*\]$/.test(value) ||
            (value !== "[]" && !value.slice(1, -1).split(",").every(s => scalar(s.trim())))) {
          fail(i + 1, "tags の配列が不正です。", "tags: [観察, 記録] のように書いてください。");
        }
      } else if (!scalar(value)) {
        fail(i + 1, key + " の値が不正です。", "空でない文字列を1行で書き、引用符は対にしてください。");
      } else if (key === "autoterms" && !/^(true|false)$/.test(value.replace(/^["']|["']$/g, ""))) {
        fail(i + 1, "autoterms の値が不正です。", "true または false を指定してください。");
      }
    }
    if (!seen.has("title")) fail(1, "題名がありません。", "前置きに title: 題名 を追加してください。");
    return { meta: { ...meta }, body: lines.slice(end + 1).join("\n") };
  }

  const engine = new marked.Marked({ gfm: true, breaks: false });
  const fenceOpen = line => {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    return m && !(m[1][0] === "`" && m[2].includes("`")) ? m[1] : null;
  };
  const isFenceClose = (line, fence) => {
    const end = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line)?.[1];
    return Boolean(end && end[0] === fence[0] && end.length >= fence.length);
  };
  // 検査では不正な名前や個数の違う終端もトークンに残し、その行を診断する。
  function directiveToken(src, checking) {
    if (!src.startsWith(":::")) return;
    const open = checking ? /^(:{3,})([^:\s]+)(?:[ \t]+([^\n]*))?/ : /^(:{3,})([a-z][\w-]*)[^\S\n]*([^\n]*)/;
    const close = checking ? /^(:{3,})[ \t]*$/ : /^(:{3,})[^\S\n]*$/;
    const head = open.exec(src);
    if (!head) {
      if (!checking) return;
      return { type: "closing", raw: /^:{3,}[^\n]*(?:\n|$)/.exec(src)[0] };
    }
    const stack = [head[1]];
    let fence, end;
    const body = [];
    let length = 0;
    for (const row of src.matchAll(/[^\n]+(?:\n|$)|\n/g)) {
      length += row[0].length;
      if (!row.index) continue;
      const line = row[0].replace(/\n$/, "");
      if (fence) {
        if (isFenceClose(line, fence)) fence = null;
      } else if (!(fence = fenceOpen(line))) {
        const child = open.exec(line);
        if (child) stack.push(child[1]);
        const tail = close.exec(line);
        if (tail && (tail[1] === stack.at(-1) || (checking && stack.length === 1))) {
          stack.pop();
          if (!stack.length) { end = tail[1]; break; }
        }
      }
      body.push(line);
    }
    if (!checking && !end && src.endsWith("\n")) body.push("");
    return { type: "directive", raw: src.slice(0, length), fence: head[1], name: head[2],
      args: head[3]?.trim() || "", body: body.join("\n"), end, count: body.length };
  }
  const readDirective = src => directiveToken(src, false);
  const block = {
    name: "directive", level: "block",
    start(src) {
      const i = src.indexOf("\n:::");
      if (i >= 0) return i + 1;
    },
    tokenizer(src) { return directiveToken(src, true); }
  };
  const inline = {
    name: "inlineDirective", level: "inline",
    start(src) {
      const i = src.search(/:[a-zA-Z][\w-]*\[/);
      if (i >= 0) return i;
    },
    tokenizer(src, tokens) {
      if (src[0] !== ":" || this.lexer.state.inRawBlock || /[\w:/]$/.test(tokens.at(-1)?.raw ?? "")) return;
      const m = /^:([a-zA-Z][\w-]*)\[([^\]\n]*)(\])?(?:\{([^}\n]*)(\})?)?/.exec(src);
      if (!m) return;
      return { type: "inlineDirective", name: m[1], text: m[2], raw: m[0], args: m[4] ?? "",
        missing: !m[3] ? "]" : m[4] !== undefined && !m[5] ? "}" : "" };
    }
  };
  engine.use({ extensions: [block, inline] });

  function parameters(text, rule, problem) {
    const attrs = problem ? Object.create(null) : {}, words = [];
    // 描画時に題名へ入る語だけを対象にする。api の語はメソッドとパス。
    const isLabelWord = word => rule.label && rule !== rules.blocks.api && word?.trim() &&
      !word.includes("=") && !rule.flags?.includes(word);
    let quotedLabel = false;
    const pattern = /([^\s="'{}]+)=(?:"([^"]*)"|'([^']*)'|([^\s"']+))|"([^"]*)"|'([^']*)'|(\S+)/g;
    for (const m of text.matchAll(pattern)) {
      const adjacent = m.index > 0 && !/\s/.test(text[m.index - 1]);
      const continuesLabel = quotedLabel && isLabelWord(m[7]) && !/["'{}]/.test(m[7]);
      if (problem && ((adjacent && !continuesLabel) || (m[7] && (/^['"]/.test(m[7]) || m[7].includes("="))))) {
        problem("arguments", "指定「" + m[0] + "」を読み取れません。", "項目=値 と書き、空白や = を含む題名は引用符で囲んでください。");
      } else if (m[1] !== undefined) {
        if (Object.hasOwn(attrs, m[1])) problem?.("duplicate-attribute", m[1] + " が重複しています。", "同じ項目を1つにまとめてください。");
        attrs[m[1]] = m[2] ?? m[3] ?? m[4];
      } else words.push(m[5] ?? m[6] ?? m[7]);
      quotedLabel = problem && !adjacent && isLabelWord(m[5] ?? m[6]);
    }
    return { attrs, words };
  }

  function parseAttrs(text = "") {
    const { attrs, words } = parameters(String(text));
    return { attrs, words, label: words.join(" "), flags: new Set(words) };
  }

  const number = s => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s) && Number.isFinite(Number(s));
  function invalid(type, value, count) {
    if (Array.isArray(type)) return !type.includes(value) && type.join("、") + " から選んでください。";
    if (type === "icon") return !rules.icons.includes(value) && "一覧のアイコン名を大文字・小文字も合わせて指定してください。";
    if (type === "id") return !/^[a-z0-9-]{1,48}$/.test(value) && "半角の英小文字・数字・ハイフンを48文字以内で使ってください。";
    if (type === "number") return !number(value) && "有限の数を指定してください。";
    if (type === "percent") return !(number(value) && +value >= 0 && +value <= 100) && "0〜100 の数を指定してください。";
    if (type === "spark") return !(value.includes(",") && value.split(",").every(number)) && "例のように数を2つ以上並べてください（spark=1,2,3）。";
    if (type === "range") {
      const valid = value.split(",").every(part => {
        const match = /^(\d+)(?:-(\d+))?$/.exec(part);
        return match && +match[1] >= 1 && +(match[2] ?? match[1]) <= count && (!match[2] || +match[1] <= +match[2]);
      });
      return !valid && "コード内の行番号を 1,3-5 のように指定してください。";
    }
    return !value.trim() && "空でない値を指定してください。";
  }

  // raw は引用や箇条書きの内側でも改行を保持している。同じ内容が繰り返されても検索しない。
  const newlines = text => text.match(/\n/g)?.length ?? 0;
  function locate(tokens, line) {
    for (const t of tokens) {
      t.line = line;
      if (t.items) locate(t.items, line);
      if (t.tokens) locate(t.tokens, line);
      line += newlines(t.raw);
    }
    return tokens;
  }

  // DS.component / DS.inline のリテラル名だけを採用する。計算で決まる名前は登録済みのキーから渡す。
  function registrations({ extensions = "", blocks, inlines }) {
    const names = { component: new Set(blocks), inline: new Set(inlines) };
    const recent = [];
    const token = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|(["'\x60])(?:\\[\s\S]|(?!\1)[^\\])*(?:\1|$)|\/(?:\\.|[^/\n\\])+\/[a-z]*|[\w$]+|\S/g;
    for (const [word] of extensions.matchAll(token)) {
      if (word.startsWith("//") || word.startsWith("/*")) continue;
      if (word === "," && recent.length === 5) {
        const [object, dot, fn, open, literal] = recent;
        if (object === "DS" && dot === "." && Object.hasOwn(names, fn) && open === "(" &&
            /^(["'\x60])[a-z][\w-]*\1$/.test(literal)) names[fn].add(literal.slice(1, -1));
      }
      recent.push(word);
      if (recent.length > 5) recent.shift();
    }
    return names;
  }

  function plain(tokens) {
    return tokens.map(t => {
      if (t.type === "html" || t.type === "image" || t.type === "br") return "";
      if (t.type === "inlineDirective") {
        if (t.name === "icon") return "";
        if (t.name === "ref") return "図";
      }
      return t.tokens ? plain(t.tokens) : t.text ?? "";
    }).join("");
  }
  function entities(text) {
    return text.replace(/&(#(?:\d+|x[\da-f]+)|amp|quot|apos|nbsp|lt|gt);/gi, (raw, code) => {
      if (code[0] !== "#") return { amp: "&", quot: '"', apos: "'", nbsp: " ", lt: "<", gt: ">" }[code.toLowerCase()];
      const n = Number(code.slice(1).replace(/^x/i, "0x"));
      return n <= 0x10ffff ? String.fromCodePoint(n) : raw;
    });
  }

  // 開始タグ直後の改行だけを枠に含める。前置きまでの空行は原稿の行数に残す。
  function readSource(text, sourceFormat = "v1") {
    const written = text.replace(/\r\n?/g, "\n").replace(/^\n/, "");
    const encoded = written.replace(/^\s*\n/, "");
    const start = written.length - encoded.length;
    // 旧形式は閉じタグの直前の1本だけを戻す。コメントや既存の逆斜線は推測で変えない。
    const decoded = sourceFormat === "specdock"
      ? written.replace(/<\\\/script/gi, "<\/script")
      : written.replace(/<\\(\\*)(?=\/script|!--)/gi, "<$1");
    return { written, encoded, markdown: decoded.slice(start), rows: decoded.split("\n"),
      offset: newlines(written.slice(0, start)) };
  }

  function validateManuscript(markdown, options = {}) {
    const custom = registrations(options);
    const errors = [], diagrams = [], components = [], links = [];
    const report = (code, line, message, fix) => errors.push({ code, line, message, fix });
    const source = markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const { body } = parseFrontmatter(source, options.fragment, report);
    options.rawSource?.split(/\r\n?|\n/).forEach((row, i) => {
      if (/<\/script/i.test(row)) report("raw-script", i + 1, "原稿の途中で script 要素が閉じるおそれがあります。", "HTML 内では <\\/script と書いてください。");
      if (/<\!--/.test(row)) report("raw-comment", i + 1, "原稿に保護されていないコメント開始記号があります。", "HTML 内では <\\!-- と書いてください。");
    });
    const targets = new Set(["top", "ds-main", "ds-source", "ds-root"]);
    const generated = new Set(), declared = new Map(), figures = new Set(), terms = new Set();
    const refs = new Set(), mentions = [], headings = [], images = [];
    let uid = 0;
    function register(id, line) {
      if (targets.has(id)) report("duplicate-id", line, "id「" + id + "」が重複しています。", "別の id に変え、対応するリンクを直してください。");
      targets.add(id);
    }
    // 図と用語、直下の見出し、画像の順に、描画側と同じ規則で自動採番する。
    function slug(text, line, prefix = "") {
      const base = prefix + (text.trim().toLowerCase().replace(/[\s　]+/g, "-").replace(/[^\p{L}\p{N}\-_]/gu, "").slice(0, 48) || "section");
      let id = base;
      for (let n = 2; generated.has(id); n++) id = base + "-" + n;
      generated.add(id);
      register(id, line);
      if (prefix === "fig-") figures.add(id);
      return id;
    }
    function declare(id, line) {
      if (declared.has(id)) {
        // 呼び出し側が補正する位置情報と異なり、文中の行番号はここで原稿に合わせる。
        const first = declared.get(id) + (options.lineOffset ?? 0);
        report("duplicate-id", line, "id「" + id + "」は" + first + "行目で使われています。", "別の id を指定し、対応する参照も直してください。");
      } else declared.set(id, line);
    }
    function link(href, line) {
      if (!href?.startsWith("#") || href === "#") return;
      let target = href.slice(1);
      try { target = decodeURIComponent(target); } catch { /* % を含む id はそのまま照合する */ }
      links.push({ target, line });
    }
    // Marked が HTML と分類した範囲だけを読む。属性値やコメント中の文字列はタグと見なさない。
    function html(t, root) {
      const tag = /<\!--[\s\S]*?(?:-->|$)|<([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'><])*)>/gi;
      let match, line = t.line, cursor = 0;
      while ((match = tag.exec(t.raw))) {
        if (!match[1]) continue;
        const name = match[1].toLowerCase();
        line += newlines(t.raw.slice(cursor, match.index));
        cursor = match.index;
        let id;
        for (const m of match[2].matchAll(/([^\s"'=<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g)) {
          const key = m[1].toLowerCase(), value = entities(m[2] ?? m[3] ?? m[4]);
          const at = line + newlines(match[2].slice(0, m.index));
          if (key === "id" || (name === "a" && key === "name")) {
            id = value;
            if (id) register(id, at);
          } else if (name === "a" && key === "href") link(value, at);
        }
        if (!id && root && /^h[234]$/.test(name)) {
          const text = t.raw.slice(tag.lastIndex).split(/<\/h[234]>/i, 1)[0].replace(/<[^>]*>/g, "");
          headings.push({ text: entities(text), line });
        }
        if (/^(script|style|textarea|title)$/.test(name)) {
          const end = t.raw.toLowerCase().indexOf("</" + name, tag.lastIndex);
          if (end < 0) return;
          tag.lastIndex = end;
        }
      }
    }

    function valueAt(line, key, type, value, count) {
      const fix = invalid(type, value, count);
      if (fix) report(type === "icon" ? "unknown-icon" : "value", line, key + " の値「" + value + "」が不正です。", fix);
    }
    function argumentsAt(line, name, rule, text, count) {
      const problem = (code, message, fix) => report(code, line, name + " の" + message, fix);
      const { attrs, words } = parameters(text, rule, problem);
      const allowed = rule.attrs ?? {};
      for (const [key, value] of Object.entries(attrs)) {
        if (!Object.hasOwn(allowed, key)) {
          const keys = Object.keys(allowed);
          problem("unknown-attribute", "項目「" + key + "」は使えません。", keys.length
            ? keys.join("、") + " のいずれかに直すか削除してください。" : key + " の指定を削除してください。");
        } else valueAt(line, key, allowed[key], value, count);
      }
      const flags = rule.flags ?? [];
      const used = [];
      for (const word of words) {
        if (flags.includes(word)) used.push(word);
        else if (rule === rules.code && /^\{.*\}$/.test(word)) valueAt(line, "強調行", "range", word.slice(1, -1), count);
        else if (rule.freeWords && !/[{}]/.test(word)) continue;
        else if (!rule.label) problem("unknown-flag", "指定「" + word + "」は使えません。",
          flags.length ? flags.join("、") + " から選ぶか削除してください。" : "余分な指定を削除してください。");
      }
      if (used.length > 1 || (used.length && (attrs.tone || attrs.ln))) {
        problem("conflict", "指定が重複しています。", "同じ種類の指定を1つだけ残してください。");
      }
      return { attrs, words };
    }

    function checkTable({ name, line }, body, attrs) {
      const table = body.find(t => t.type === "table");
      if (!table) {
        report("required-table", line, name + " に表がありません。", "見出し、--- | --- の区切り、データを順に書いてください。");
        return;
      }
      const headers = table.header.map(c => c.text.trim()), first = table.line;
      if (!table.rows.length) report("empty-table", first, "表にデータがありません。", "区切りの下に1行以上追加してください。");
      if (rules.blocks[name].columnNames && headers.slice(1).some(h => !h)) {
        report("header", first, name + " の見出しが空です。", "2列目以降の各列に名前を付けてください。");
      }
      if (name === "chart" && (headers.length < 2 || headers.length > 5)) {
        report("series", first, "系列の数が不正です。", "先頭の項目列に続けて1〜4列の系列を書いてください。");
      }
      if ((name === "compare" || name === "raci") && headers.length < 2) {
        report("table-width", first, name + " の列が足りません。", "項目の次に比較対象や担当の列を追加してください。");
      }
      const rec = attrs.推奨 || attrs.recommend;
      if (rec && headers.indexOf(rec) < 1) {
        report("recommend", line, "推奨する列「" + rec + "」が見つかりません。", "2列目以降の見出しをそのまま指定してください。");
      }
      const impact = headers.findIndex(h => /影響/.test(h));
      const chance = headers.findIndex(h => /起きやすさ|発生|頻度|可能性/.test(h));
      if (name === "risks" && (impact < 0 || chance < 0 || impact === chance)) {
        report("risk-columns", first, "リスクの判定に必要な列がありません。", "「影響」と「起きやすさ」の列を分けて用意してください。");
      }
      const raw = table.raw.split("\n");
      table.rows.forEach((row, i) => {
        const at = first + 2 + i, values = row.map(c => c.text.trim());
        // Marked が空セルを補い、余ったセルを捨てる前の列数を数える。
        const source = raw[i + 2].trim().replace(/\\./g, "x").replace(/^\||\|$/g, "");
        if (source.split("|").length !== headers.length) {
          report("table-width", at, "表の列数が見出しと一致しません。", "縦棒の位置を見直し、" + headers.length + "列にそろえてください。");
          return;
        }
        if (!values[0] && name !== "datatable") report("row-label", at, "先頭の項目が空です。", "1列目に項目名を書いてください。");
        if (name === "chart") {
          const bad = values.findIndex((v, j) => j && (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?$/.test(v) ||
            !Number.isFinite(Number(v.replace(/[,%]/g, "")))));
          if (bad > 0) report("chart-number", at, "「" + headers[bad] + "」が数値ではありません。", "空欄を埋め、数を指定してください。単位は unit= で付けられます。");
        } else if (name === "risks") {
          for (const j of [impact, chance]) {
            if (j >= 0 && !/^(高|大|中|低|小|high|medium|mid|low)$/i.test(values[j])) {
              report("risk-level", at, "「" + headers[j] + "」の値が不正です。", "高・中・低のいずれかに直してください。");
            }
          }
        } else if (name === "raci") {
          const cells = values.slice(1);
          if (cells.some(v => v && !/^(?:[-—–]|[RACI]+(?:[\s/、,・]+[RACI]+)*)$/i.test(v))) {
            report("role", at, "RACI の役割が不正です。", "R・A・C・I を使い、兼任は A/R のように書いてください。");
          } else if (cells.filter(v => /A/i.test(v)).length !== 1) {
            report("accountable", at, "責任者の数が不正です。", "各行で A を1人だけに付けてください。");
          }
        }
      });
    }

    function trailing(text, line, name, rule) {
      const tail = /(?<![\\\]])\{([^{}]*)\}\s*$/.exec(text);
      if (tail) {
        const params = argumentsAt(line, name, rule, tail[1]);
        return { text: text.slice(0, tail.index).trim(), ...params };
      }
      if (/(?:^|\s)\{[^{}]*=[^{}]*$/.test(text)) {
        report("arguments", line, name + " の設定が閉じていません。", "行末の設定を { } で囲んでください。");
      }
      return { text: text.trim(), attrs: {}, words: [] };
    }

    function checkSections(t, body, rule) {
      const heads = body.filter(h => h.type === "heading" && /^#{1,6}\s+/.test(h.raw));
      const depth = heads.reduce((min, h) => Math.min(min, h.depth), 7);
      const marks = heads.filter(h => h.depth === depth);
      if (!marks.length && rule.body === "sections") {
        report("required-heading", t.line, t.name + " に見出しがありません。", "### 題名 の下に本文を書いてください。");
      } else if (rule.count && marks.length !== rule.count) {
        report("heading-count", marks[rule.count]?.line ?? t.line, t.name + " の見出し数が不正です。", "同じ深さの見出しを2つ用意してください。");
      }
      const rows = t.body.split("\n");
      marks.forEach((head, i) => {
        const { text, attrs } = trailing(head.text, head.line, t.name, rule.heading ?? {});
        if (t.name === "cards") link(attrs.href || attrs.link, head.line);
        const next = marks[i + 1]?.line ?? t.line + rows.length + 1;
        if (!text || !rows.slice(head.line - t.line, next - t.line - 1).join("").trim()) {
          report("empty-section", head.line, t.name + " の項目が空です。", "見出しに題名を付け、その下に本文を書いてください。");
        }
      });
    }

    function checkAnnotations(t, body, list) {
      const code = body.find(x => x.type === "code");
      if (!code || code.line > list.line) {
        report("required-code", t.line, "解説するコードがありません。", "番号付きの解説リストより前にコードブロックを置いてください。");
        return;
      }
      const pins = new Set();
      code.text.split("\n").forEach((row, i) => {
        const m = /(?:\/\/|#|--|;|\/\*|<\!--)\s*\((\d+)\)\s*(?:\*\/|-->)?\s*$/.exec(row);
        if (!m) return;
        const n = Number(m[1]);
        if (n < 1 || n > list.items.length) {
          report("annotation", code.line + i + (code.codeBlockStyle === "indented" ? 0 : 1),
            "番号 " + n + " に対応する解説がありません。", "番号をリストの順に合わせるか、解説を追加してください。");
        }
        pins.add(n);
      });
      list.items.forEach((item, i) => {
        if (!pins.has(i + 1)) report("annotation", item.line, "対応する印がコードにありません。", "該当行の末尾に // (" + (i + 1) + ") を追加してください。");
      });
    }
    function checkGuide(list) {
      const children = item => item.tokens.filter(x => x.type === "list").flatMap(x => x.items);
      const visit = options => {
        for (const option of options) {
          const next = children(option);
          if (next.length !== 1) {
            report("guide", next[1]?.line ?? option.line, "選択肢と答えの対応が不正です。", "選択肢の下に1段下げて次の質問か答えを1つ書いてください。");
          } else visit(children(next[0]));
        }
      };
      const options = list.items.length === 1 ? children(list.items[0]) : list.items;
      if (!options.length) report("guide", list.line, "分岐がありません。", "質問の下に選択肢と答えを字下げして書いてください。");
      visit(options);
    }

    // sources は項目の先頭行だけを行内 Markdown として描画する。画像の代替文はリンクにならない。
    function hasLink(tokens) {
      return tokens.some(token => {
        if (token.type === "link") return Boolean(token.text.trim() && token.href.trim());
        return token.type !== "image" && token.tokens && hasLink(token.tokens);
      });
    }

    function checkList(t, body, rule, words) {
      const { name, line } = t;
      const list = body.find(x => x.type === "list");
      if (!list) {
        report("required-list", line, name + " に項目がありません。", (rule.ordered ? "1. " : "- ") + "で始まるリストを追加してください。");
        return;
      }
      if (rule.ordered && !list.ordered) report("ordered-list", list.line, name + " のリストに番号がありません。", "1. から始まる番号付きリストに直してください。");
      if (name === "annotate") checkAnnotations(t, body, list);
      if (name === "guide") checkGuide(list);
      if (name === "quiz") {
        if (!words.join("").trim() && !body.some(x => x.type === "paragraph")) {
          report("question", line, "問題文がありません。", ":::quiz の後に問題文を添えてください。");
        }
        if (list.items.length < 2 || list.items.length > 8) {
          report("choice-count", list.items[8]?.line ?? list.line, "選択肢の数が不正です。", "選択肢を2〜8個にしてください。");
        }
        if (!list.items.some(item => item.checked)) report("correct", list.line, "正解がありません。", "正解の先頭を - [x] にしてください。");
      }
      for (const item of list.items) {
        const at = item.line;
        const [first, ...rest] = item.text.split("\n");
        const text = rule.item ? trailing(first, at, name, rule.item).text : first;
        if (!text.trim()) {
          report("empty-item", at, name + " の項目が空です。", "記号の後に内容を書いてください。");
        } else if (name === "quiz" && !item.task) {
          report("choice", at, "選択肢の印がありません。", "正解は - [x]、誤りは - [ ] で始めてください。");
        } else if (["metrics", "progress", "keyvalue"].includes(name)) {
          const fields = text.split("|").map(s => s.trim());
          if (!fields[0] || !fields[1] || (fields.length > 3 && name !== "keyvalue")) {
            const format = name === "metrics" ? "値 | 名前 | 補足" : name === "progress" ? "名前 | 割合 | 補足" : "項目 | 値";
            report("item-fields", at, name + " の項目が不正です。", "「" + format + "」の順で書いてください。補足は省略できます。");
          } else if (name === "progress") valueAt(at, "割合", "percent", fields[1]);
        } else if (["timeline", "layers", "roadmap"].includes(name)) {
          const title = /^\*\*(.+?)\*\*\s*(?:[—–:：]\s*|-\s+)?(.*)$/.exec(text);
          if (!title?.[1].trim() || ![title[2], ...rest].join("").trim()) {
            report("item-title", at, name + " の題名または説明がありません。", "「- **題名** — 説明」の形で両方を書いてください。");
          }
        } else if (name === "glossary") {
          const entry = /^\*\*(.+?)\*\*(?:\s*[（(][^）)]+[）)])?\s*[:：—–]?\s*([\s\S]*)$/.exec(item.text);
          if (!entry?.[1].trim() || !entry[2].trim()) {
            report("glossary", at, "用語または説明がありません。", "「- **用語**: 説明」の形で書いてください。");
          } else {
            terms.add(entry[1].trim());
            slug(entry[1], at, "term-");
          }
        } else if (name === "sources" && !hasLink(engine.Lexer.lexInline(first, engine.defaults))) {
          report("source-link", at, "資料のリンクがありません。", "「- [題名](URL)」の形で書いてください。");
        }
      }
    }

    function directive(t, parent) {
      const { name, line, fence, end } = t;
      const endLine = line + t.count + (end ? 1 : 0);
      const component = { kind: "block", name, line, endLine };
      components.push(component);
      if (parent && parent.fence.length <= fence.length) {
        report("nesting", line, "内側の " + name + " のコロンが多すぎます。", "外側の開始と終端のコロンを内側より多くしてください。");
      }
      if (!end) report("unclosed-block", line, name + " が閉じていません。", "末尾に " + fence + " だけの行を追加してください。");
      else if (end !== fence) report("closing-block", endLine, name + " の終端が合いません。", "終端を " + fence + " に直してください。");
      const rule = Object.hasOwn(rules.blocks, name) ? rules.blocks[name] : null;
      if (!rule) {
        if (custom.component.has(name)) return;
        report("unknown-block", line, "不明なブロック「" + name + "」です。", "一覧のブロック名を使うか DS.component で登録してください。");
        return;
      }
      const { attrs, words } = argumentsAt(line, name, rule, t.args);
      if (attrs.id && rule.attrs?.id) declare(attrs.id, line);
      if (name === "chart") component.id = slug(attrs.id || "chart-" + (uid + 1), line, "fig-");
      if (name === "checklist") component.id = attrs.id || "check-" + (++uid);
      if (name === "api" && (words.length !== 2 || !/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|CONNECT|TRACE)$/i.test(words[0]) ||
          !/^(?:\/|https?:\/\/|\*$)/i.test(words[1]))) {
        report("api", line, "API のメソッドかパスが不正です。", ":::api GET /v1/plants のようにメソッドとパスを順に書いてください。");
      }
      if (!t.body.trim() && end && (!rule.body || rule.body === "literal")) {
        report("empty-block", line, name + " の本文がありません。", "開始と終端の間に内容を書いてください。");
      }
      if (rule.body === "literal") return;
      const body = locate(engine.lexer(t.body), line + 1);
      if (rule.body === "table") checkTable(t, body, attrs);
      if (rule.body === "list") checkList(t, body, rule, words);
      if (rule.body === "sections" || name === "api") checkSections(t, body, rule);
      walk(body, t);
      if (name === "tabs" || (name === "api" && body.some(h => h.type === "heading" && /^(例|リクエスト|応答|レスポンス)/.test(h.text)))) uid++;
    }

    function code(t, parent) {
      if (t.codeBlockStyle === "indented") return;
      const rows = t.raw.trimEnd().split("\n"), fence = fenceOpen(rows[0]);
      if (!fence) return;
      const [, lang, args] = /^(\S*)\s*(.*)$/.exec(t.lang?.trim() || "");
      const name = lang.toLowerCase(), line = t.line, endLine = line + rows.length - 1;
      const component = { kind: "code", name, line, endLine };
      components.push(component);
      if (rows.length < 2 || !isFenceClose(rows.at(-1), fence)) {
        report("unclosed-fence", line, "コードの囲みが閉じていません。", "末尾に " + fence + " だけの行を追加してください。");
        return;
      }
      const diagram = Object.hasOwn(rules.fences, name) && parent?.name !== "annotate";
      const { attrs } = argumentsAt(line, name || "コード", diagram ? rules.fences[name] : rules.code, args, newlines(t.text) + 1);
      if (!diagram) return;
      if (!t.text.trim()) {
        report("empty-diagram", line, "図のソースがありません。", "囲みの中に @startuml から @enduml までの図を書いてください。");
        return;
      }
      const title = /^\s*title\s+(.+)$/im.exec(t.text);
      if (attrs.id) declare(attrs.id, line);
      const id = component.id = slug(attrs.id || "diagram-" + (diagrams.length + 1), line, "fig-");
      diagrams.push({ source: t.text, line: line + 1, fenceLine: line, endLine, id,
        caption: attrs.caption || title?.[1].trim() || "", stripTitle: !attrs.caption && Boolean(title) });
    }

    function inlineTag(t) {
      const { name, line } = t;
      components.push({ kind: "inline", name, line, endLine: line });
      if (t.missing) {
        report("unclosed-inline", line, name + " が閉じていません。", "同じ行で " + t.missing + " を補ってください。");
      } else if (!Object.hasOwn(rules.inlines, name) && !custom.inline.has(name)) {
        report("unknown-inline", line, "不明な行内タグ「" + name + "」です。", "一覧の行内タグ名を使うか DS.inline で登録してください。");
      } else if (Object.hasOwn(rules.inlines, name)) {
        const rule = rules.inlines[name];
        const { attrs } = argumentsAt(line, name, rule, t.args);
        if (!t.text.trim() && !rule.empty) report("empty-inline", line, name + " の中身が空です。", "[ ] の中に値を書いてください。");
        else if (rule.value) valueAt(line, name, rule.value, t.text);
        if (name === "ref" && t.text) {
          const ref = { target: "fig-" + t.text, line };
          refs.add(ref);
          links.push(ref);
        }
        if (name === "term" && t.text) mentions.push(t);
        if (name === "abbr" && !attrs.title && !attrs.full) {
          report("required-attribute", line, "略語の説明がありません。", '後ろに {title="説明"} を付けてください。');
        }
      }
    }
    function walk(tokens, parent, root = false) {
      for (const t of tokens) {
        if (root && t.type === "heading" && t.depth >= 2 && t.depth <= 4) {
          headings.push({ text: entities(plain(t.tokens)), line: t.line });
        }
        if (root && t.type === "paragraph" && t.tokens.length === 1 && t.tokens[0].type === "image") {
          const image = t.tokens[0];
          images.push({ text: image.title || image.text || "image", line: t.line });
        }
        if (t.type === "link") link(entities(t.href), t.line);
        if (t.type === "html") html(t, root);
        if (t.type === "directive") directive(t, parent);
        else if (t.type === "code") code(t, parent);
        else if (t.type === "inlineDirective") inlineTag(t);
        else if (t.type === "table") {
          const cells = (row, line) => row.forEach(c => walk(locate(c.tokens, line), parent));
          cells(t.header, t.line);
          t.rows.forEach((row, i) => cells(row, t.line + 2 + i));
        }
        else if (t.type === "closing") report("closing-block", t.line, "対応する開始タグがありません。", "余分な終端を削除するか、:::名前 で始めてください。");
        else if (t.type !== "image" && (t.items || t.tokens)) walk(t.items || t.tokens, parent);
      }
    }
    walk(locate(engine.lexer(body), newlines(source.slice(0, source.length - body.length)) + 1), null, true);
    for (const h of headings) slug(h.text, h.line);
    for (const image of images) slug(image.text, image.line, "fig-");
    if (!options.fragment) {
      for (const ref of links) {
        const { target, line } = ref;
        if (refs.has(ref)) {
          if (!figures.has(target)) report("missing-ref", line, "参照先の図「" + target + "」がありません。", "図か chart の id と :ref の中身を一致させてください。");
        } else if (!targets.has(target)) {
          report("missing-link", line, "リンク先「#" + target + "」がありません。", "見出しや要素の id に合わせてページ内リンクを直してください。");
        }
      }
      for (const { text, line } of mentions) {
        if (!terms.has(text)) report("missing-term", line, "用語「" + text + "」が見つかりません。", "glossary に説明を追加するか用語名をそろえてください。");
      }
    }
    errors.sort((a, b) => a.line - b.line);
    return { errors, diagrams, components, links };
  }
  return { rules, readSource, parseFrontmatter, fenceOpen, isFenceClose, readDirective, parseAttrs, validateManuscript };
}
