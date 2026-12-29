import { Worker } from "node:worker_threads";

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

function runtime(line) {
  return { code: "plantuml-runtime", line,
    message: "PlantUML の実行環境で図を検査できませんでした。",
    fix: "Node.js の対応版と @plantuml/core のインストールを確認し、再実行してください。" };
}

// データ図の診断には行番号がない。特定できない場合はデータの先頭を示す。
function dataIssue({ body, numbers, kind }) {
  const start = body.findIndex((text, i) => i > 0 && text.trim());
  let index = start;
  if (kind === "json") {
    try {
      JSON.parse(body.slice(1, -1).join("\n"));
    } catch (error) {
      const row = Number(/\(line (\d+) column \d+\)$/.exec(error.message)?.[1]);
      const missing = body.findIndex(s => /^\s*"[^"]*"\s*:\s*[,}]/.test(s));
      if (row || missing >= 0) index = row || missing;
    }
  }
  const label = kind.toUpperCase();
  return syntax(numbers[index], label + " のデータを図にできません。" + (index === start ? " データの先頭行を示しています。" : ""),
    kind === "json" ? 'JSON のキーを二重引用符で囲み、コロンの後に値を置き、末尾のカンマを外してください。'
      : label + " のキーと値の区切り、字下げ、入れ子を直してください。");
}

function diagnostic(job, result) {
  if (result === null) return null;
  if (result.runtime) return runtime(job.line);
  if (result.data) return dataIssue(job);
  const line = job.numbers[result.row - 1] ?? job.line;
  const fixes = {
    unsupported: "対応する図の種類を選び、@startuml と @enduml など、対応する組で囲んでください。",
    empty: "図の開始行と終了行の間に、図の要素や関係を書いてください。",
    color: "色の指定を #336699 などの正しい16進数か色名に直してください。",
    group: "alt や loop と end を対応させ、余分な end を取り除いてください。",
    mindmap: "項目は * から始め、子の階層ごとに * を増やしてください。",
    sequence: "参加者名と矢印を A -> B : 内容 の形にし、グループは end で閉じてください。",
    class: "クラスは class A の形で宣言し、メンバーを囲む { と } を対応させてください。",
  };
  return syntax(line, "PlantUML の記述に誤りがあります。",
    fixes[result.type] ?? "この行と直前の行の命令、記号、閉じ忘れを図の種類に合わせて直してください。");
}

// 一つの文書で一度だけ起動し、図の順に検査する。依存のログを CLI に流さない。
async function render(jobs) {
  const results = [];
  let worker, timeout;
  try {
    worker = new Worker(new URL("./plant-worker.mjs", import.meta.url), {
      workerData: jobs.map(job => job.body), env: {}, execArgv: [],
      stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: 256 },
    });
    worker.stdout.resume();
    worker.stderr.resume();
    await new Promise(resolve => {
      timeout = setTimeout(resolve, 8000);
      worker.once("error", resolve);
      worker.once("exit", resolve);
      worker.on("message", result => {
        results.push(result);
        timeout.refresh();
        if (results.length === jobs.length) resolve();
      });
    });
  } catch {
    // Worker を起動できない場合も、未検査の図を合格にしない。
  } finally {
    clearTimeout(timeout);
    if (worker) await worker.terminate();
  }
  return results;
}

// line は図の本文先頭。原稿の行番号は 1 から数える。
export async function checkPlantUml(diagrams) {
  const items = diagrams.map(prepare);
  const jobs = items.filter(item => !item.code);
  const results = jobs.length ? await render(jobs) : [];
  let next = 0;
  return items.map(item => item.code ? item : diagnostic(item, next < results.length ? results[next++] : { runtime: true })).filter(Boolean);
}
