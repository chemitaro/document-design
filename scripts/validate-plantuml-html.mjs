#!/usr/bin/env node

import { spawn } from "node:child_process";
import { decodeSource, renderer } from "./browser-parts.mjs";
import { constants as fsConstants } from "node:fs";
import { access, lstat, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";

const DEFAULT_TIMEOUT_SECONDS = 60;
const CDP_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 200;
const ZOOM_CONTRACT_VERSION = "2";
const V3_CONTRACT_VERSION = "3";
const V3_REQUIRED_BLOCKS = ["ds-source", "ds-style", "ds-vendor-marked", "ds-runtime"];
const REQUIRED_ZOOM_IDS = [
  "diagram-zoom-dialog",
  "diagram-zoom-title",
  "diagram-zoom-viewport",
  "diagram-zoom-canvas",
  "diagram-zoom-out",
  "diagram-zoom-level",
  "diagram-zoom-in",
  "diagram-zoom-reset",
  "diagram-zoom-close"
];

class ValidationError extends Error {}

function parseArguments(argv) {
  const options = {
    file: null,
    chrome: null,
    timeoutSeconds: DEFAULT_TIMEOUT_SECONDS
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--chrome") {
      options.chrome = argv[++index] ?? null;
    } else if (argument === "--timeout-seconds") {
      options.timeoutSeconds = Number(argv[++index]);
    } else if (argument === "--help" || argument === "-h") {
      process.stdout.write(
        "Usage: document-design validate HTML [--chrome PATH] [--timeout-seconds N]\n"
      );
      process.exit(0);
    } else if (argument.startsWith("-")) {
      throw new ValidationError(`unknown option: ${argument}`);
    } else if (options.file === null) {
      options.file = argument;
    } else {
      throw new ValidationError(`unexpected argument: ${argument}`);
    }
  }

  if (options.file === null) {
    throw new ValidationError("an explicit .html or .htm file is required");
  }
  if (!Number.isFinite(options.timeoutSeconds) || options.timeoutSeconds < 5 || options.timeoutSeconds > 300) {
    throw new ValidationError("--timeout-seconds must be between 5 and 300");
  }
  return options;
}

function parseAttributes(text) {
  const attributes = new Map();
  const pattern = /([:\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of text.matchAll(pattern)) {
    attributes.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attributes;
}

function countMatches(text, pattern) {
  return [...text.matchAll(pattern)].length;
}

function inspectStaticHtml(html) {
  const errors = [];
  if (!/^\s*<!doctype html>/i.test(html)) errors.push("missing <!doctype html>");
  if (!/<html\b[^>]*\blang=["']ja["']/i.test(html)) errors.push('missing lang="ja"');
  if (!/<meta\b[^>]*\bname=["']viewport["']/i.test(html)) errors.push("missing viewport meta tag");

  const htmlElementMatch = html.match(/<html\b([^>]*)>/i);
  const htmlAttributes = htmlElementMatch ? parseAttributes(htmlElementMatch[1]) : new Map();
  const contractVersion = htmlAttributes.get("data-plantuml-contract") || null;
  if (contractVersion === V3_CONTRACT_VERSION) return inspectStaticV3(html, errors);
  if (contractVersion !== null && contractVersion !== ZOOM_CONTRACT_VERSION) {
    errors.push(`unsupported data-plantuml-contract version: ${contractVersion}`);
  }
  if (!html.includes("window.__plantumlDocumentState")) errors.push("missing window.__plantumlDocumentState runtime contract");
  if (!html.includes("renderToString")) errors.push("missing renderToString() callback-based renderer");
  if (/\bawait\s+render\s*\(/.test(html)) errors.push("await render() cannot wait for PlantUML completion; use renderToString()");
  if (/<(?:img|object|embed)\b[^>]*(?:plantuml\/|kroki|data:image\/svg\+xml)/i.test(html)) {
    errors.push("pre-rendered or external PlantUML image detected");
  }
  if (/(?:plantuml\.com|plantuml-server|kroki\.io)\/(?:plantuml\/)?(?:svg|png|pdf)/i.test(html)) {
    errors.push("external diagram rendering endpoint detected");
  }

  if (contractVersion === ZOOM_CONTRACT_VERSION) {
    for (const id of REQUIRED_ZOOM_IDS) {
      const matches = [...html.matchAll(new RegExp(`\\bid=["']${id}["']`, "g"))];
      if (matches.length !== 1) errors.push(`contract v2 requires exactly one #${id}; found ${matches.length}`);
    }
  }

  const vizVersions = [...html.matchAll(/https:\/\/unpkg\.com\/@plantuml\/core@([^/"']+)\/viz-global\.js/g)].map(match => match[1]);
  const coreVersions = [...html.matchAll(/https:\/\/unpkg\.com\/@plantuml\/core@([^/"']+)\/plantuml\.js/g)].map(match => match[1]);
  const exactVersion = /^\d+\.\d+\.\d+$/;
  if (vizVersions.length !== 1 || coreVersions.length !== 1) {
    errors.push("expected exactly one pinned viz-global.js URL and one pinned plantuml.js URL");
  } else if (vizVersions[0] !== coreVersions[0] || !exactVersion.test(vizVersions[0])) {
    errors.push("CDN versions must match and use an exact numeric version");
  }

  const sources = [];
  const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  for (const match of html.matchAll(scriptPattern)) {
    const attributes = parseAttributes(match[1]);
    const classes = (attributes.get("class") ?? "").split(/\s+/);
    if (!classes.includes("plantuml-source")) continue;

    const id = attributes.get("id") ?? "";
    const target = attributes.get("data-target") ?? "";
    const source = match[2].trim();
    if (attributes.get("type") !== "text/plain") errors.push(`${id || "PlantUML source"}: type must be text/plain`);
    if (!id) errors.push("every PlantUML source requires an id");
    if (!target) errors.push(`${id || "PlantUML source"}: data-target is required`);
    if (countMatches(source, /@startuml\b/g) !== 1 || countMatches(source, /@enduml\b/g) !== 1) {
      errors.push(`${id || "PlantUML source"}: expected exactly one @startuml and one @enduml`);
    }
    if (/^\s*!(?:includeurl|include|import)\b[^\n]*(?:https?:\/\/)/mi.test(source)) {
      errors.push(`${id || "PlantUML source"}: remote include/import is not allowed`);
    }
    sources.push({ id, target, source });
  }

  if (sources.length === 0) errors.push("at least one .plantuml-source block is required");
  const sourceIds = sources.map(source => source.id).filter(Boolean);
  const targetIds = sources.map(source => source.target).filter(Boolean);
  if (new Set(sourceIds).size !== sourceIds.length) errors.push("PlantUML source ids must be unique");
  if (new Set(targetIds).size !== targetIds.length) errors.push("PlantUML target ids must be unique");

  for (const target of targetIds) {
    const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (!new RegExp(`\\bid=["']${escaped}["']`).test(html)) {
      errors.push(`missing diagram target element: ${target}`);
    }
  }

  if (errors.length > 0) {
    throw new ValidationError(`static validation failed:\n- ${errors.join("\n- ")}`);
  }
  return { sources, version: vizVersions[0], contractVersion };
}

async function isExecutable(path) {
  try {
    await access(path, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function findChrome(explicitPath) {
  const candidates = explicitPath
    ? [resolve(explicitPath)]
    : [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser"
      ];
  for (const candidate of candidates) {
    if (await isExecutable(candidate)) return candidate;
  }
  throw new ValidationError("Chrome, Chromium, or Edge was not found; pass --chrome PATH");
}

async function inspectInputFile(fileText) {
  const file = resolve(fileText);
  const info = await lstat(file).catch(error => {
    throw new ValidationError(`cannot inspect ${file}: ${error.message}`);
  });
  if (info.isSymbolicLink()) throw new ValidationError(`symlinks are not allowed: ${file}`);
  if (!info.isFile()) throw new ValidationError(`not a regular file: ${file}`);
  if (![".html", ".htm"].includes(extname(file).toLowerCase())) {
    throw new ValidationError(`not an .html or .htm file: ${file}`);
  }
  return file;
}

async function startLocalServer(file) {
  const content = await readFile(file);
  const expectedPath = `/${encodeURIComponent(basename(file))}`;
  const server = createServer((request, response) => {
    const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
    if (requestUrl.pathname !== expectedPath) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("not found\n");
      return;
    }
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": content.length,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(content);
  });

  await new Promise((resolvePromise, rejectPromise) => {
    server.once("error", rejectPromise);
    server.listen(0, "127.0.0.1", resolvePromise);
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    server.close();
    throw new ValidationError("local validation server did not expose a TCP port");
  }
  return {
    server,
    url: `http://127.0.0.1:${address.port}${expectedPath}`
  };
}

// Use Chrome's private pipe for the browser session and one isolated page.
function connectCdp(child) {
  const [, , , input, output] = child.stdio;
  const pending = new Map();
  const runtimeErrors = [];
  let nextId = 1;
  let buffer = "";
  let closed = false;

  function disconnect() {
    closed = true;
    for (const reply of pending.values()) reply.reject(new ValidationError("Chrome DevTools disconnected"));
    pending.clear();
  }
  child.once("error", disconnect);
  input.once("error", disconnect);
  output.once("error", disconnect);
  output.once("end", disconnect);
  output.setEncoding("utf8");
  output.on("data", chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\0")) !== -1) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      const reply = pending.get(message.id);
      if (reply) {
        pending.delete(message.id);
        if (message.error) reply.reject(new ValidationError(message.error.message));
        else reply.resolve(message.result);
      } else if (message.method === "Runtime.exceptionThrown") {
        runtimeErrors.push(message.params?.exceptionDetails?.text ?? "uncaught JavaScript exception");
      }
    }
  });

  async function call(method, params, sessionId) {
    if (closed) throw new ValidationError("Chrome DevTools is not connected");
    const id = nextId++;
    const reply = Promise.withResolvers();
    pending.set(id, reply);
    const timer = setTimeout(() => reply.reject(new ValidationError(`DevTools timeout: ${method}`)), CDP_TIMEOUT_MS);
    try {
      input.write(JSON.stringify({ id, method, params, sessionId }) + "\0");
      return await reply.promise;
    } finally {
      clearTimeout(timer);
      pending.delete(id);
    }
  }

  async function page() {
    const { targetInfos } = await call("Target.getTargets", {});
    const page = targetInfos.find(target => target.type === "page" && target.url === "about:blank");
    const { targetId } = page ?? await call("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
    return { send: (method, params = {}) => call(method, params, sessionId), runtimeErrors };
  }
  return { page, close: () => call("Browser.close", {}) };
}

const INSPECT_SVG_SOURCE = `
    const normalizeText = value => String(value ?? '').replace(/\\s+/g, ' ').trim();
    const inspectSvg = svg => {
      if (!svg) return { diagramType: null, diagnosticReason: null, svgTextPreview: '' };

      const fullText = normalizeText(svg.textContent);
      const lowerText = fullText.toLowerCase();
      const diagramType = svg.getAttribute('data-diagram-type');
      const normalizedDiagramType = diagramType?.toLowerCase() ?? '';
      const hasKnownErrorText = lowerText.includes('syntax error?')
        || lowerText.includes('an error has occurred');
      const fromIndex = fullText.indexOf('[From ');
      const lineIndex = fromIndex >= 0 ? fullText.indexOf('(line ', fromIndex) : -1;
      const lineEndIndex = lineIndex >= 0 ? fullText.indexOf(')', lineIndex) : -1;
      const locationEndIndex = lineEndIndex >= 0 ? fullText.indexOf(']', lineEndIndex) : -1;
      const lineNumber = lineIndex >= 0 && lineEndIndex > lineIndex
        ? fullText.slice(lineIndex + 6, lineEndIndex).trim()
        : '';
      const hasSourceLocation = fromIndex >= 0
        && lineIndex > fromIndex
        && lineEndIndex > lineIndex
        && locationEndIndex > lineEndIndex
        && /^[0-9]+$/.test(lineNumber);
      const hasDiagnosticStructure = lowerText.includes('plantuml version')
        && hasSourceLocation
        && lowerText.includes('@startuml');

      let diagnosticReason = null;
      if (normalizedDiagramType === 'error' || hasKnownErrorText || hasDiagnosticStructure) {
        const diagnosticLines = [...svg.querySelectorAll('text')]
          .filter(element => {
            const presentation = [
              element.getAttribute('fill'),
              element.getAttribute('style'),
              element.getAttribute('text-decoration')
            ].filter(Boolean).join(' ').toLowerCase()
              .replaceAll(' ', '')
              .replaceAll('\\n', '')
              .replaceAll('\\r', '')
              .replaceAll('\\t', '');
            return presentation.includes('#ff0000')
              || presentation.includes('#f00')
              || presentation.includes('fill:red')
              || presentation.includes('rgb(255,0,0)')
              || presentation.includes('wavy');
          })
          .map(element => normalizeText(element.textContent))
          .filter(Boolean);
        diagnosticReason = [...new Set(diagnosticLines)].join(' / ').slice(0, 500)
          || (lowerText.includes('syntax error?')
            ? 'Syntax Error?'
            : lowerText.includes('an error has occurred')
              ? 'An error has occurred'
              : 'PlantUML diagnostic screen returned');
      }

      return {
        diagramType,
        diagnosticReason,
        svgTextPreview: fullText.slice(0, 1000)
      };
    };
`;

async function evaluateState(send) {
  const expression = `(() => {
    const state = window.__plantumlDocumentState ?? null;
    const sources = [...document.querySelectorAll('.plantuml-source')];
    ${INSPECT_SVG_SOURCE}
    const targets = sources.map(source => {
      const targetId = source.dataset.target ?? '';
      const target = targetId ? document.getElementById(targetId) : null;
      const svgs = target ? [...target.querySelectorAll('svg')] : [];
      const inspections = svgs.map(inspectSvg);
      const diagnosticReasons = inspections
        .map(inspection => inspection.diagnosticReason)
        .filter(Boolean);
      return {
        targetId,
        targetStatus: target?.dataset.plantumlStatus ?? null,
        svgCount: svgs.length,
        diagramType: inspections[0]?.diagramType ?? null,
        diagnosticReason: [...new Set(diagnosticReasons)].join(' / ') || null,
        svgTextPreview: inspections.map(inspection => inspection.svgTextPreview).join(' / ').slice(0, 1000),
        targetTextPreview: normalizeText(target?.textContent).slice(0, 1000)
      };
    });
    return {
      readyState: document.readyState,
      documentStatus: document.documentElement.dataset.plantumlStatus ?? null,
      statusText: normalizeText(document.getElementById('plantuml-status')?.textContent),
      state,
      sourceCount: sources.length,
      targets
    };
  })()`;
  const result = await send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true
  });
  return result.result?.value ?? null;
}

async function evaluateRuntimeValue(send, expression) {
  const result = await send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true
  });
  if (result.exceptionDetails) {
    throw new ValidationError(`browser evaluation failed: ${result.exceptionDetails.text ?? "unknown exception"}`);
  }
  return result.result?.value ?? null;
}

async function validateZoomInBrowser({ send, targetIds }) {
  const targetIdsJson = JSON.stringify(targetIds);
  const result = await evaluateRuntimeValue(send, `(() => {
    const targetIds = ${targetIdsJson};
    const targets = targetIds.map(id => document.getElementById(id));
    const target = targets[0];
    const dialog = document.getElementById('diagram-zoom-dialog');
    const panel = dialog?.querySelector('[role="dialog"]') ?? null;
    const viewport = document.getElementById('diagram-zoom-viewport');
    const canvas = document.getElementById('diagram-zoom-canvas');
    const zoomOut = document.getElementById('diagram-zoom-out');
    const zoomIn = document.getElementById('diagram-zoom-in');
    const zoomReset = document.getElementById('diagram-zoom-reset');
    const zoomClose = document.getElementById('diagram-zoom-close');
    const zoomLevel = document.getElementById('diagram-zoom-level');
    const originalSvg = target?.querySelector('svg') ?? null;
    const initial = {
      targetsPresent: targets.every(Boolean),
      readyCount: targets.filter(item => item?.dataset.zoomReady === 'true').length,
      accessibleCount: targets.filter(item =>
        item?.tabIndex === 0
        && item.getAttribute('role') === 'button'
        && Boolean(item.getAttribute('aria-label'))
      ).length,
      dialogHidden: dialog?.hidden === true,
      modalSemantics: panel?.getAttribute('aria-modal') === 'true'
        && panel.getAttribute('aria-labelledby') === 'diagram-zoom-title'
        && (!panel.getAttribute('aria-describedby')
          || Boolean(document.getElementById(panel.getAttribute('aria-describedby')))),
      originalSvgCount: target?.querySelectorAll('svg').length ?? 0
    };

    target?.focus();
    target?.click();
    const modalSvg = canvas?.querySelector('svg') ?? null;
    const width100 = Number.parseFloat(modalSvg?.style.width ?? '');
    const opened = {
      dialogOpen: dialog?.hidden === false,
      bodyLocked: document.body.classList.contains('diagram-zoom-open'),
      closeFocused: document.activeElement === zoomClose,
      modalSvgCount: canvas?.querySelectorAll('svg').length ?? 0,
      cloneDistinct: Boolean(modalSvg && originalSvg && modalSvg !== originalSvg),
      level: zoomLevel?.textContent,
      width: width100,
      title: document.getElementById('diagram-zoom-title')?.textContent ?? ''
    };

    zoomIn?.click();
    const width125 = Number.parseFloat(modalSvg?.style.width ?? '');
    const zoomed = {
      level: zoomLevel?.textContent,
      width: width125,
      widthIncreased: Number.isFinite(width100) && Number.isFinite(width125) && width125 > width100
    };

    for (let index = 0; index < 20; index += 1) zoomIn?.click();
    const maximum = { level: zoomLevel?.textContent, disabled: zoomIn?.disabled === true };
    for (let index = 0; index < 20; index += 1) zoomOut?.click();
    const minimum = { level: zoomLevel?.textContent, disabled: zoomOut?.disabled === true };
    zoomReset?.click();
    const reset = { level: zoomLevel?.textContent };

    viewport?.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    const tabWrappedForward = document.activeElement === zoomOut;
    zoomOut?.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    const tabWrappedBackward = document.activeElement === viewport;

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const escaped = {
      dialogHidden: dialog?.hidden === true,
      bodyUnlocked: !document.body.classList.contains('diagram-zoom-open'),
      focusReturned: document.activeElement === target
    };

    target?.focus();
    target?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const enterOpened = dialog?.hidden === false;
    zoomClose?.click();
    const enterFocusReturned = document.activeElement === target;

    target?.focus();
    target?.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    const spaceOpened = dialog?.hidden === false;
    dialog?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const backdropClosed = dialog?.hidden === true && document.activeElement === target;

    return {
      initial,
      opened,
      zoomed,
      maximum,
      minimum,
      reset,
      focusTrap: { tabWrappedForward, tabWrappedBackward },
      escaped,
      keyboard: { enterOpened, enterFocusReturned, spaceOpened, backdropClosed },
      originalSvgPreserved: (target?.querySelectorAll('svg').length ?? 0) === 1
    };
  })()`);

  const failures = [];
  if (!result?.initial?.targetsPresent) failures.push("one or more zoom targets are missing");
  if (result?.initial?.readyCount !== targetIds.length) failures.push(`zoom-ready targets: ${result?.initial?.readyCount}; expected ${targetIds.length}`);
  if (result?.initial?.accessibleCount !== targetIds.length) failures.push(`accessible zoom targets: ${result?.initial?.accessibleCount}; expected ${targetIds.length}`);
  if (!result?.initial?.dialogHidden) failures.push("zoom dialog is not initially hidden");
  if (!result?.initial?.modalSemantics) failures.push("zoom dialog accessibility semantics are incomplete");
  if (result?.initial?.originalSvgCount !== 1) failures.push(`selected target initially contains ${result?.initial?.originalSvgCount} SVGs; expected 1`);
  if (!result?.opened?.dialogOpen) failures.push("click did not open the zoom dialog");
  if (!result?.opened?.bodyLocked) failures.push("opening the zoom dialog did not lock body scrolling");
  if (!result?.opened?.closeFocused) failures.push("opening the zoom dialog did not focus the close button");
  if (result?.opened?.modalSvgCount !== 1 || !result?.opened?.cloneDistinct) failures.push("zoom dialog does not contain exactly one cloned SVG");
  if (result?.opened?.level !== "100%" || !Number.isFinite(result?.opened?.width) || result.opened.width <= 0) failures.push("zoom dialog did not open at a measurable 100% width");
  if (!result?.opened?.title) failures.push("zoom dialog title is empty");
  if (result?.zoomed?.level !== "125%" || !result?.zoomed?.widthIncreased) failures.push("zoom-in did not increase the SVG from 100% to 125%");
  if (result?.maximum?.level !== "300%" || !result?.maximum?.disabled) failures.push("zoom maximum is not clamped at 300%");
  if (result?.minimum?.level !== "50%" || !result?.minimum?.disabled) failures.push("zoom minimum is not clamped at 50%");
  if (result?.reset?.level !== "100%") failures.push("zoom reset did not restore 100%");
  if (!result?.focusTrap?.tabWrappedForward || !result?.focusTrap?.tabWrappedBackward) failures.push("Tab or Shift+Tab escaped the zoom dialog");
  if (!result?.escaped?.dialogHidden || !result?.escaped?.bodyUnlocked || !result?.escaped?.focusReturned) failures.push("Escape did not close the dialog and restore focus");
  if (!result?.keyboard?.enterOpened || !result?.keyboard?.enterFocusReturned) failures.push("Enter did not open the dialog or restore focus after close");
  if (!result?.keyboard?.spaceOpened || !result?.keyboard?.backdropClosed) failures.push("Space did not open the dialog or backdrop did not close it with focus restoration");
  if (!result?.originalSvgPreserved) failures.push("zoom interactions modified the original inline SVG");
  if (failures.length > 0) throw new ValidationError(`zoom validation failed:\n- ${failures.join("\n- ")}`);

  return result;
}

async function waitForChildExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return new Promise(resolvePromise => {
    const timer = setTimeout(() => {
      child.off("exit", onExit);
      resolvePromise(false);
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolvePromise(true);
    };
    child.once("exit", onExit);
  });
}

async function stopChrome(child, browser) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  // DevTools can close its pipe before acknowledging Browser.close.
  await browser.close().catch(() => {});
  if (!await waitForChildExit(child, 30_000)) {
    throw new ValidationError(`Chrome did not exit after Browser.close (PID ${child.pid})`);
  }
}

async function validateInBrowser({ file, chrome, timeoutSeconds, expectedSources, targetIds, contractVersion, imported }) {
  const temporary = await mkdtemp(join(tmpdir(), "plantuml-html-validation-"));
  const profile = join(temporary, "chrome-profile");
  const { server, url } = await startLocalServer(file);
  let child;
  let browser;
  let validationError;

  try {
    child = spawn(chrome, [
      "--headless=new",
      "--disable-gpu",
      "--disable-extensions",
      "--disable-sync",
      "--use-mock-keychain",
      "--password-store=basic",
      // macOS Chrome otherwise clones its whole app bundle per launch and leaves it behind when stopped by a signal.
      "--disable-features=MacAppCodeSignClone",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-component-update",
      "--remote-debugging-pipe",
      `--user-data-dir=${profile}`,
      "about:blank"
    ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });

    browser = connectCdp(child);
    const cdp = await browser.page();
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    if (contractVersion === V3_CONTRACT_VERSION) {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
      await cdp.send("Page.navigate", { url });
      return await validateV3Page({ cdp, child, timeoutSeconds, expectedSources, imported });
    }
    await cdp.send("Page.navigate", { url });

    const deadline = Date.now() + timeoutSeconds * 1000;
    let snapshot = null;
    while (Date.now() < deadline) {
      snapshot = await evaluateState(cdp.send);
      if (snapshot?.state?.completed === true) break;
      if (child.exitCode !== null) throw new ValidationError(`Chrome exited during validation (exit ${child.exitCode})`);
      await new Promise(resolvePromise => setTimeout(resolvePromise, POLL_INTERVAL_MS));
    }

    if (snapshot?.state?.completed !== true) {
      const details = cdp.runtimeErrors.length ? ` Runtime errors: ${cdp.runtimeErrors.join("; ")}` : "";
      throw new ValidationError(`PlantUML rendering did not complete within ${timeoutSeconds} seconds.${details}`);
    }

    const state = snapshot.state;
    const targetFailures = snapshot.targets.filter(targetResult => targetResult.svgCount !== 1);
    const errorDiagrams = snapshot.targets.filter(targetResult => targetResult.diagnosticReason !== null);
    const failures = [];
    if (snapshot.documentStatus !== "success") failures.push(`document status is ${snapshot.documentStatus}`);
    if (snapshot.sourceCount !== expectedSources) failures.push(`browser found ${snapshot.sourceCount} sources; expected ${expectedSources}`);
    if (state.expected !== expectedSources) failures.push(`state.expected is ${state.expected}; expected ${expectedSources}`);
    if (state.rendered !== expectedSources) failures.push(`state.rendered is ${state.rendered}; expected ${expectedSources}`);
    if (!Array.isArray(state.errors) || state.errors.length > 0) failures.push(`runtime errors: ${JSON.stringify(state.errors)}`);
    if (targetFailures.length > 0) failures.push(`targets without exactly one SVG: ${JSON.stringify(targetFailures)}`);
    if (errorDiagrams.length > 0) failures.push(`PlantUML diagnostic SVG detected: ${JSON.stringify(errorDiagrams)}`);
    if (cdp.runtimeErrors.length > 0) failures.push(`uncaught JavaScript errors: ${cdp.runtimeErrors.join("; ")}`);
    if (failures.length > 0) {
      failures.push(`status text: ${snapshot.statusText || "(empty)"}`);
      throw new ValidationError(`browser validation failed:\n- ${failures.join("\n- ")}`);
    }

    let zoomValidated = false;
    if (contractVersion === ZOOM_CONTRACT_VERSION) {
      await validateZoomInBrowser({ send: cdp.send, targetIds });
      zoomValidated = true;
      if (cdp.runtimeErrors.length > 0) {
        throw new ValidationError(`uncaught JavaScript errors after zoom validation: ${cdp.runtimeErrors.join("; ")}`);
      }
    }

    return { rendered: state.rendered, zoomValidated };
  } catch (error) {
    validationError = error;
    throw error;
  } finally {
    try {
      await stopChrome(child, browser);
    } catch (closeError) {
      if (!validationError) throw closeError;
      throw new ValidationError(`${validationError.message}\n${closeError.message}`);
    } finally {
      await new Promise(resolvePromise => server.close(resolvePromise));
    }
    await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

/* ------------------------------------------------------------
   契約v3：Markdownを埋め込んだ説明資料（デザインシステム同梱）
   ------------------------------------------------------------ */
// 資料のMarkdownから、実際に図として描かれる ```plantuml のコードブロックを数える。
// 別のコードブロックの中にある例（````markdown の中など）は、CommonMark と同じく数えない。
function scanPlantumlFences(markdown) {
  const sources = [];
  let fence = null;
  let current = null;
  markdown.split("\n").forEach((line, index) => {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) {
        if (current) sources.push(current);
        fence = null;
        current = null;
      } else if (current) {
        current.lines.push(line);
      }
      return;
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!open || (open[1][0] === "`" && open[2].includes("`"))) return;
    fence = open[1];
    const info = open[2].trim();
    const language = info.split(/\s+/)[0].toLowerCase();
    if (language === "plantuml" || language === "puml") {
      current = { id: /\bid=("?)([^\s"]+)\1/.exec(info)?.[2] ?? null, line: index + 1, lines: [] };
    }
  });
  if (current) sources.push(current);
  return sources.map(s => ({ id: s.id, line: s.line, source: s.lines.join("\n") }));
}

function inspectStaticV3(html, errors) {
  // 要素の中身（本文のMarkdownやデザインシステムのコード）に書かれたタグの文字列は数えない
  const { skeleton, loader, error } = renderer(html);
  if (error) throw new ValidationError(error);
  const needed = loader ? ["ds-source", "ds-fallback-style", "ds-fallback"] : V3_REQUIRED_BLOCKS;
  for (const id of needed) {
    const count = countMatches(skeleton, new RegExp(`<(?:script|style|p)\\b[^>]*\\bid=["']${id}["']`, "gi"));
    if (count !== 1) errors.push(`contract v3 requires exactly one #${id}; found ${count}`);
  }
  const sourceMatch = /<script type="text\/markdown" id="ds-source">\n([\s\S]*?)\n<\/script>/.exec(html);
  const markdown = sourceMatch ? decodeSource(sourceMatch[1]) : "";
  if (!sourceMatch) errors.push('contract v3 requires <script type="text/markdown" id="ds-source"> holding the Markdown source');
  else if (!/^---\n[\s\S]*?^title:\s*\S/m.test(markdown)) errors.push("the Markdown source requires a frontmatter title");

  const versions = [...new Set([...html.matchAll(/https:\/\/unpkg\.com\/@plantuml\/core@([^/"'`]+)/g)].map(match => match[1]))];
  if (!loader && (versions.length !== 1 || !/^\d+\.\d+\.\d+$/.test(versions[0]))) {
    errors.push(`the design system must pin exactly one numeric @plantuml/core version; found ${versions.join(", ") || "none"}`);
  }
  if (/(?:plantuml\.com|plantuml-server|kroki\.io)\/(?:plantuml\/)?(?:svg|png|pdf)/i.test(html)) {
    errors.push("external diagram rendering endpoint detected");
  }

  const sources = scanPlantumlFences(markdown);
  for (const { id, line, source } of sources) {
    const label = `PlantUML block at Markdown line ${line}${id ? ` (id=${id})` : ""}`;
    if (countMatches(source, /^\s*@start\w+/gm) !== 1 || countMatches(source, /^\s*@end\w+/gm) !== 1) {
      errors.push(`${label}: expected exactly one @start… and one @end… line`);
    }
    if (/^\s*!(?:includeurl|include|import)\b[^\n]*(?:https?:\/\/)/mi.test(source)) {
      errors.push(`${label}: remote include/import is not allowed`);
    }
  }
  const ids = sources.map(s => s.id).filter(Boolean);
  if (new Set(ids).size !== ids.length) errors.push("PlantUML block ids must be unique");

  if (errors.length > 0) throw new ValidationError(`static validation failed:\n- ${errors.join("\n- ")}`);
  if (loader && !(html.indexOf(sourceMatch[0]) < html.indexOf(loader))) {
    throw new ValidationError("place the document-design script after #ds-source");
  }
  const designVersion = /data-ds-version=["']([^"']+)["']/.exec(html)?.[1] ?? "unknown";
  return { sources, version: versions[0], designVersion, imported: Boolean(loader), contractVersion: V3_CONTRACT_VERSION };
}

const sleep = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms));

const V3_STATE_EXPRESSION = `(() => {
  ${INSPECT_SVG_SOURCE}
  const figures = [...document.querySelectorAll('.ds-diagram')].map(fig => {
    const svgs = [...fig.querySelectorAll('.ds-diagram__canvas svg')];
    const reasons = svgs.map(inspectSvg).map(inspection => inspection.diagnosticReason).filter(Boolean);
    return {
      id: fig.id,
      status: fig.dataset.status ?? null,
      svgCount: svgs.length,
      diagnosticReason: [...new Set(reasons)].join(' / ') || null,
      errorText: normalizeText(fig.querySelector('.ds-diagram__error')?.textContent).slice(0, 500)
    };
  });
  return {
    ready: window.__dsState?.ready === true,
    designVersion: window.__dsState?.version ?? null,
    plantumlUrl: window.__dsState?.plantumlUrl ?? null,
    fallback: Boolean(document.getElementById("ds-fallback")),
    state: window.__plantumlDocumentState ?? null,
    figures,
    unknown: [...document.querySelectorAll('.ds-unknown')].map(el => normalizeText(el.textContent).slice(0, 200)),
    missingRefs: [...document.querySelectorAll('.ds-ref--missing')].map(el => el.getAttribute('data-ref')),
    statusText: normalizeText(document.querySelector('.ds-status')?.textContent)
  };
})()`;

async function validateV3Page({ cdp, child, timeoutSeconds, expectedSources, imported }) {
  const deadline = Date.now() + timeoutSeconds * 1000;
  let snapshot = null;
  while (Date.now() < deadline) {
    snapshot = await evaluateRuntimeValue(cdp.send, V3_STATE_EXPRESSION).catch(() => null);
    if (snapshot?.ready && snapshot.state?.completed === true) break;
    if (child.exitCode !== null) throw new ValidationError(`Chrome exited during validation (exit ${child.exitCode})`);
    await sleep(POLL_INTERVAL_MS);
  }
  if (!snapshot?.ready || snapshot.state?.completed !== true) {
    const details = cdp.runtimeErrors.length ? ` Runtime errors: ${cdp.runtimeErrors.join("; ")}` : "";
    throw new ValidationError(`the document did not finish rendering within ${timeoutSeconds} seconds.${details}`);
  }

  const { state, figures } = snapshot;
  const failures = [];
  if (imported) {
    if (snapshot.fallback) failures.push("the imported script left the fallback active");
    if (!/^https:\/\/unpkg\.com\/@plantuml\/core@\d+\.\d+\.\d+$/.test(snapshot.plantumlUrl)) failures.push("the imported runtime must pin a numeric PlantUML version");
    if (!/^1\.\d+\.\d+$/.test(snapshot.designVersion)) failures.push("unexpected document-design major version");
  }
  if (figures.length !== expectedSources) failures.push(`expected ${expectedSources} figure(s), found ${figures.length}`);
  for (const text of snapshot.unknown) failures.push(`unknown component or rendering error: ${text}`);
  for (const ref of snapshot.missingRefs) failures.push(`missing figure reference: ${ref} (no figure has this id)`);
  if (state.expected !== expectedSources) failures.push(`the page rendered ${state.expected} PlantUML block(s); the Markdown contains ${expectedSources}`);
  if (state.rendered !== state.expected) failures.push(`state.rendered is ${state.rendered}; expected ${state.expected}`);
  if (!Array.isArray(state.errors) || state.errors.length > 0) failures.push(`PlantUML errors: ${JSON.stringify(state.errors)}`);
  const broken = figures.filter(f => f.status !== "success" || f.svgCount !== 1 || f.diagnosticReason);
  if (broken.length > 0) failures.push(`PlantUML diagrams that did not render: ${JSON.stringify(broken)}`);
  if (cdp.runtimeErrors.length > 0) failures.push(`uncaught JavaScript errors: ${cdp.runtimeErrors.join("; ")}`);
  if (failures.length > 0) throw new ValidationError(`browser validation failed:\n- ${failures.join("\n- ")}`);

  let viewerValidated = false;
  if (state.rendered > 0) {
    await validateViewerV3(cdp.send);
    viewerValidated = true;
    if (cdp.runtimeErrors.length > 0) throw new ValidationError(`uncaught JavaScript errors after viewer validation: ${cdp.runtimeErrors.join("; ")}`);
  }
  await validateLayoutV3(cdp.send, 1280);
  await validateLayoutV3(cdp.send, 390);
  return { rendered: state.rendered, viewerValidated, layoutValidated: true };
}

// 拡大表示：クリック・Enter・Space で開き、全体／画面いっぱい・倍率の上下限・ドラッグ・Esc・フォーカスの戻りを確かめる
async function validateViewerV3(send) {
  const phaseA = await evaluateRuntimeValue(send, `(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const figures = [...document.querySelectorAll('.ds-diagram[data-status="success"]')];
    const accessible = figures.filter(f => {
      const c = f.querySelector('.ds-diagram__canvas');
      return c?.tabIndex === 0 && c.getAttribute('role') === 'button' && Boolean(c.getAttribute('aria-label'));
    }).length;
    const canvas = figures[0].querySelector('.ds-diagram__canvas');
    const original = canvas.querySelector('svg');
    figures[0].scrollIntoView({ block: 'center', behavior: 'instant' });
    await wait(50);
    canvas.focus();
    canvas.click();
    await wait(200);
    const dialog = document.querySelector('dialog.ds-viewer');
    if (!dialog) return { accessible, total: figures.length, opened: { open: false } };
    const stage = dialog.querySelector('.ds-viewer__stage');
    const level = () => dialog.querySelector('.ds-viewer__level')?.textContent ?? '';
    const percent = () => Number.parseInt(level(), 10);
    const rect = dialog.getBoundingClientRect();
    const opened = {
      open: dialog.open,
      modal: dialog.matches(':modal'),
      fullViewport: Math.abs(rect.width - innerWidth) <= 1 && Math.abs(rect.height - innerHeight) <= 1,
      scrollLocked: getComputedStyle(document.documentElement).overflow === 'hidden',
      focusInStage: document.activeElement === stage,
      svgCount: dialog.querySelectorAll('.ds-viewer__canvas svg').length,
      clone: dialog.querySelector('.ds-viewer__canvas svg') !== original,
      title: (dialog.querySelector('.ds-viewer__title')?.textContent ?? '').trim(),
      level: level()
    };
    const press = async act => { dialog.querySelector('[data-act="' + act + '"]').click(); await wait(350); };
    const pressed = act => dialog.querySelector('[data-act="' + act + '"]').getAttribute('aria-pressed');
    await press('fit');
    const fit = { level: percent(), pressed: pressed('fit') };
    await press('fill');
    const fill = { level: percent(), pressed: pressed('fill') };
    await press('fit');
    const beforeZoom = percent();
    await press('in');
    const zoomedIn = percent() > beforeZoom;
    const r = stage.getBoundingClientRect();
    const wheel = deltaY => stage.dispatchEvent(new WheelEvent('wheel', { deltaY, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
    for (let i = 0; i < 40; i += 1) wheel(-400);
    const maximum = { level: level(), disabled: dialog.querySelector('[data-act="in"]').disabled };
    for (let i = 0; i < 80; i += 1) wheel(400);
    const minimum = { level: percent(), disabled: dialog.querySelector('[data-act="out"]').disabled };
    await press('actual');
    const actual = level();
    for (let i = 0; i < 8; i += 1) wheel(-400);
    const transform = () => dialog.querySelector('.ds-viewer__canvas').style.transform;
    const t0 = transform();
    const pointer = (type, x, y) => stage.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: y, bubbles: true }));
    pointer('pointerdown', r.left + r.width / 2, r.top + r.height / 2);
    pointer('pointermove', r.left + r.width / 2 - 120, r.top + r.height / 2 - 80);
    pointer('pointerup', r.left + r.width / 2 - 120, r.top + r.height / 2 - 80);
    const dragged = transform() !== t0;
    stage.focus();
    return { accessible, total: figures.length, opened, fit, fill, zoomedIn, maximum, minimum, actual, dragged, originalPreserved: canvas.querySelectorAll('svg').length === 1 };
  })()`);

  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await sleep(150);

  const phaseB = await evaluateRuntimeValue(send, `(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const dialog = document.querySelector('dialog.ds-viewer');
    const canvas = document.querySelector('.ds-diagram[data-status="success"] .ds-diagram__canvas');
    const escaped = { closed: dialog?.open === false, focusReturned: document.activeElement === canvas, unlocked: getComputedStyle(document.documentElement).overflow !== 'hidden' };
    const close = async () => { dialog.querySelector('.ds-viewer__tools [data-act="close"]').click(); await wait(80); };
    canvas.focus();
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await wait(150);
    const enterOpened = dialog.open;
    await close();
    const closeButton = !dialog.open && document.activeElement === canvas;
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    await wait(150);
    const spaceOpened = dialog.open;
    await close();
    return { escaped, enterOpened, closeButton, spaceOpened, closedAtEnd: !dialog.open };
  })()`);

  const failures = [];
  if (phaseA.accessible !== phaseA.total) failures.push(`zoomable diagrams with button semantics: ${phaseA.accessible}; expected ${phaseA.total}`);
  const o = phaseA.opened ?? {};
  if (!o.open || !o.modal) failures.push("clicking a diagram did not open the modal viewer");
  if (o.open && !o.fullViewport) failures.push("the viewer does not cover the full viewport");
  if (o.open && !o.scrollLocked) failures.push("opening the viewer did not lock page scrolling");
  if (o.open && !o.focusInStage) failures.push("opening the viewer did not focus the diagram stage");
  if (o.open && (o.svgCount !== 1 || !o.clone)) failures.push("the viewer does not show exactly one cloned SVG");
  if (o.open && !o.title) failures.push("the viewer title is empty");
  if (o.open) {
    if (phaseA.fit?.pressed !== "true" || phaseA.fill?.pressed !== "true") failures.push("the fit and fill buttons do not report their pressed state");
    if (!(phaseA.fill?.level >= phaseA.fit?.level)) failures.push("fill mode did not enlarge the diagram at least as much as fit mode");
    if (!phaseA.zoomedIn) failures.push("the zoom-in button did not enlarge the diagram");
    if (phaseA.maximum?.level !== "800%" || !phaseA.maximum?.disabled) failures.push(`zoom maximum is not clamped at 800% (got ${phaseA.maximum?.level})`);
    if (!phaseA.minimum?.disabled) failures.push("zoom minimum is not clamped");
    if (phaseA.actual !== "100%") failures.push(`the 100% button did not restore the natural size (got ${phaseA.actual})`);
    if (!phaseA.dragged) failures.push("dragging did not move an enlarged diagram");
    if (!phaseA.originalPreserved) failures.push("viewer interactions modified the original inline SVG");
  }
  const e = phaseB?.escaped ?? {};
  if (!e.closed || !e.focusReturned || !e.unlocked) failures.push("Escape did not close the viewer, unlock scrolling, and restore focus to the diagram");
  if (!phaseB?.enterOpened || !phaseB?.closeButton) failures.push("Enter did not open the viewer, or the close button did not restore focus");
  if (!phaseB?.spaceOpened || !phaseB?.closedAtEnd) failures.push("Space did not open the viewer");
  if (failures.length > 0) throw new ValidationError(`viewer validation failed:\n- ${failures.join("\n- ")}`);
}

// スマホ幅（390px）で、ページ全体が横にはみ出さないことを確かめる
async function validateLayoutV3(send, viewport) {
  const mobile = viewport === 390;
  await send("Emulation.setDeviceMetricsOverride", {
    width: viewport, height: mobile ? 844 : 800, deviceScaleFactor: mobile ? 2 : 1, mobile,
  });
  await sleep(500);
  const layout = await evaluateRuntimeValue(send, `(() => {
    const width = document.documentElement.clientWidth;
    const scrollWidth = document.documentElement.scrollWidth;
    const scrollers = '.ds-table__scroll, pre, .ds-terminal__body, .ds-example__source, .ds-walk__dots, .ds-tabs__list, .ds-viewer, .ds-tree';
    const offenders = scrollWidth > width + 1
      ? [...document.querySelectorAll('.ds-content *')]
        .filter(el => el.getBoundingClientRect().right > width + 1 && !el.closest(scrollers))
        .slice(0, 5)
        .map(el => el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : '') + ' ' + Math.round(el.getBoundingClientRect().width) + 'px')
      : [];
    return { viewportWidth: window.innerWidth, width, scrollWidth, offenders };
  })()`);
  await send("Emulation.clearDeviceMetricsOverride");
  // A vertical scrollbar can narrow clientWidth on desktop.
  if (layout.viewportWidth !== viewport || layout.width <= 0) {
    throw new ValidationError(`expected a ${viewport}px viewport, got ${layout.viewportWidth}px`);
  }
  if (layout.scrollWidth > layout.width + 1) {
    throw new ValidationError(`layout validation failed:\n- the page overflows horizontally at ${viewport}px (scrollWidth ${layout.scrollWidth}px)\n- widest elements: ${layout.offenders.join(", ") || "unknown"}`);
  }
  process.stdout.write(`PASS width: viewport ${viewport}px, client ${layout.width}px, content ${layout.scrollWidth}px\n`);
}

export async function validate(argv) {
  const options = parseArguments(argv);
  const file = await inspectInputFile(options.file);
  const html = await readFile(file, "utf8");
  const staticResult = inspectStaticHtml(html);
  const v3 = staticResult.contractVersion === V3_CONTRACT_VERSION;
  const runtime = staticResult.imported ? "imported design, checking versions in browser"
    : `@plantuml/core@${staticResult.version}, design system ${staticResult.designVersion}`;
  process.stdout.write(v3
    ? `PASS static: contract v3, ${staticResult.sources.length} PlantUML source(s), ${runtime}\n`
    : `PASS static: ${staticResult.sources.length} PlantUML source(s), @plantuml/core@${staticResult.version}\n`);

  const chrome = await findChrome(options.chrome);
  const browserResult = await validateInBrowser({
    file,
    chrome,
    timeoutSeconds: options.timeoutSeconds,
    expectedSources: staticResult.sources.length,
    targetIds: v3 ? [] : staticResult.sources.map(source => source.target),
    imported: staticResult.imported,
    contractVersion: staticResult.contractVersion
  });
  process.stdout.write(`PASS browser: ${browserResult.rendered}/${staticResult.sources.length} diagram(s) rendered to inline SVG\n`);
  if (v3) {
    process.stdout.write("PASS components: no unknown components or missing figure references\n");
    if (browserResult.viewerValidated) process.stdout.write("PASS viewer: click, Enter, Space, fit/fill, zoom bounds, drag, Escape, and focus restoration\n");
    process.stdout.write("PASS layout: no horizontal page overflow at 1280px and 390px\n");
  }
  if (browserResult.zoomValidated) {
    process.stdout.write("PASS zoom: click, keyboard, bounds, focus trap, dismissal, and focus restoration\n");
  }
  process.stdout.write(`VALIDATED ${file}\n`);
}

if (import.meta.main) validate(process.argv.slice(2)).catch(error => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`FAIL ${message}\n`);
  process.exitCode = 1;
});
