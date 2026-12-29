import { Worker } from "node:worker_threads";
import { createDiagramTools } from "./diagram.mjs";

const { prepare, syntax } = createDiagramTools();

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
