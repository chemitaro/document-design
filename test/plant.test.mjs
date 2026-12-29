import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { checkPlantUml } from "../scripts/plant.mjs";

function block(source, line, stripTitle = false) {
  return { source, line, fenceLine: line - 1, endLine: line + source.split("\n").length, stripTitle };
}

function locations(errors) {
  for (const { message, fix } of errors) {
    assert.match(message, /\S/);
    assert.match(fix, /\S/);
  }
  return errors.map(({ line, code }) => [line, code]);
}

test("incomplete and mismatched blocks report the source line, not the opening fence", async () => {
  const errors = await checkPlantUml([
    block("A -> B\n@enduml", 3),
    block("@startuml\nA -> B", 10),
    block("@startmindmap\n* A\n@enduml", 20),
    block("@startuml\nA -> B\n@startuml\nC -> D\n@enduml", 30),
    block("@startuml\n@enduml\n@enduml", 40),
    block("", 50),
  ]);
  assert.deepEqual(locations(errors), [3, 11, 22, 32, 42, 50].map(line => [line, "plantuml-syntax"]));
  assert.match(errors[2].fix, /@endmindmap/);
});

test("external loads and file references are blocked before rendering", async () => {
  const references = [
    "!include common.puml", "!INCLUDE_ONCE <library/file>", "!include_many ../fragment",
    "!includeurl https://example.invalid/diagram", "!import archive.zip", "!includesub file!part",
    "!theme custom from ./themes", "!include \\\n  referenced.puml", "!inc\\\nlude relative.puml",
    "A -> B : %load_json(\"data.json\")", "A -> B : %file_exists(\"sample\")",
    "A -> B : %getenv(\"SAMPLE\")", "note right: <img:diagram.png>", "A -> B : <img src='local.png'>",
    "A -> B : [[file:///sample]]", "A -> B : [[https://example.invalid/x]]",
    "sprite $sample <img:icon.png>", "node [image=\"icon.png\"]", "skinparam backgroundImage sample.png",
    "<style src=\"theme.css\">", "A -> B : %call_user_func(\"%load_json\", \"sample\")",
  ];
  const errors = await checkPlantUml(references.map((text, i) => block("@startuml\n" + text + "\n@enduml", i * 10 + 2)));
  assert.deepEqual(locations(errors), references.map((_, i) => [i * 10 + 3, "plantuml-unsafe"]));
  assert.doesNotMatch(JSON.stringify(errors), /example\.invalid|referenced\.puml|sample\.png/);
});

test("engine diagnostics map to original lines across diagrams, CRLF, comments and removed titles", async () => {
  const errors = await checkPlantUml([
    block("@startuml\ntitle PlantUML version 1\nA -> B : <color:red>Syntax Error? An error has occurred</color>\n@enduml", 4),
    block("\r\n@startuml\r\ntitle 見出し\r\nA -> B\r\n\r\ninvalid statement !!!\r\n@enduml\r\n", 15, true),
    block("@startuml\nclass A\nclass B\nA -- B\n@enduml", 30),
    block("@startuml\n' ignored\nclass A\nwrong words !!!\n@enduml", 45),
    block("@startmindmap\n* Root\nbad entry\n@endmindmap", 60),
    block("@startuml\nA -> B\n@enduml", 80),
  ]);
  assert.deepEqual(locations(errors), [[20, "plantuml-syntax"], [48, "plantuml-syntax"], [62, "plantuml-syntax"]]);
  assert.match(errors[2].fix, /\*/);
  assert.doesNotMatch(JSON.stringify(errors), /invalid statement|wrong words|bad entry/);
});

test("non-red error diagrams and more specific engine diagnoses are not successes", async () => {
  const errors = await checkPlantUml([
    block("@startjson\n{\n  \"count\": ,\n}\n@endjson", 5),
    block("@startyaml\nbroken\n@endyaml", 20),
    block("@startmadeup\nanything\n@endmadeup", 30),
    block("@startuml\nclass Book #notacolor\n@enduml", 40),
    block("@startuml\n@enduml", 50),
    block("@startuml\nA -> B\nend\n@enduml", 60),
    block("@startuml\ntitle Diagram not supported by this release of PlantUML\nA -> B : Your data does not sound like JSON data\n@enduml", 70),
    block("@startjson\n{\"label\":\"Your data does not sound like JSON data\"}\n@endjson", 80),
  ]);
  assert.deepEqual(locations(errors), [7, 21, 30, 41, 51, 62].map(line => [line, "plantuml-syntax"]));
  assert.match(errors[0].fix, /JSON/);
  assert.match(errors[1].fix, /YAML/);
  assert.match(errors[2].fix, /@start/);
  assert.match(errors[3].fix, /色/);
  assert.match(errors[4].fix, /図/);
  assert.match(errors[5].fix, /end/);
});

test("supported diagram types and literal diagnostic words need no browser or native fonts", async () => {
  const examples = [
    "@startuml\nleft to right direction\nrectangle \"受付\" as A\nrectangle \"棚\" as B\nA --> B : 予約\n@enduml",
    "@startuml\nstate \"開始\" as Idle\n[*] --> Idle\nIdle --> [*]\n@enduml",
    "@startuml\nactor A\nparticipant B\nA -> B : [From textarea (line 2) ]\nB -> A : Syntax Error?\n@enduml",
    "@startuml\nskinparam defaultFontName \"Synthetic Missing Font\"\nA -> B : <&home>\n@enduml",
    "@startuml\nstart\n:記録;\nstop\n@enduml",
    "@startmindmap\n* 今日\n** 項目\n@endmindmap",
    "@startwbs\n* Work\n** Part\n@endwbs",
    "@startgantt\n[Record] lasts 2 days\n@endgantt",
    "@startjson\n{\"data\":[[1,2],[3,4]]}\n@endjson",
    "@startuml\nA -> B : <:smile:>\n@enduml",
  ];
  assert.deepEqual(await checkPlantUml(examples.map((source, i) => block(source, 10 * (i + 1)))), []);
});

// 子プロセスは stdout・stderr と、Worker の利用を禁止した環境を確認するためだけに使う。
function child(source, options = []) {
  const result = spawnSync(process.execPath, [...options, "--input-type=module", "-e", source], {
    cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8", timeout: 15000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  return result.stdout;
}

test("a caller can write just OK and a newline on success", () => {
  const stdout = child(`
    import { checkPlantUml } from "./scripts/plant.mjs";
    const errors = await checkPlantUml([{ source: "@startuml\\nA -> B : text\\n@enduml", line: 4 }]);
    if (errors.length) process.exitCode = 1;
    else console.log("OK");
  `);
  assert.equal(stdout, "OK\n");
});

test("no diagrams need no worker, and an unavailable worker is not a syntax error", () => {
  const stdout = child(`
    import { checkPlantUml } from "./scripts/plant.mjs";
    const empty = await checkPlantUml([]);
    const errors = await checkPlantUml([
      { source: "@startuml\\nA -> B\\n@enduml", line: 5 },
      { source: "@startuml\\n!include x.puml\\n@enduml", line: 20 },
      { source: "@startuml\\nC -> D\\n@enduml", line: 30 },
    ]);
    console.log(JSON.stringify({ empty, errors }));
  `, ["--permission", "--allow-fs-read=."]);
  const { empty, errors } = JSON.parse(stdout);
  assert.deepEqual(empty, []);
  assert.deepEqual(locations(errors), [[5, "plantuml-runtime"], [21, "plantuml-unsafe"], [30, "plantuml-runtime"]]);
});
