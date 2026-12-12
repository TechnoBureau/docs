#!/usr/bin/env node
/**
 * Parse every Mermaid diagram in the repository.
 *
 * A Mermaid diagram that does not parse does not render -- the platform
 * shows an error in place of the picture, or nothing at all. The failure is
 * silent in review because the Markdown around it still looks fine, so the
 * diagrams are parsed here instead.
 *
 * Usage:
 *   node scripts/check-mermaid.mjs
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SECTIONS = ["devops", "kubernetes", "linux", "career"];

async function loadMermaid() {
  // Mermaid expects a DOM. jsdom provides enough of one for the parser.
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!DOCTYPE html><body></body>", { pretendToBeVisual: true });
  const { window } = dom;

  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.CSSStyleSheet = class {
    constructor() {
      this.cssRules = [];
    }
    insertRule(rule) {
      this.cssRules.push(rule);
      return this.cssRules.length;
    }
    replaceSync() {}
  };
  Object.defineProperty(globalThis, "navigator", { value: window.navigator, configurable: true });
  globalThis.SVGElement = window.SVGElement;
  globalThis.HTMLElement = window.HTMLElement;

  const createDOMPurify = (await import("dompurify")).default;
  globalThis.DOMPurify = createDOMPurify(window);

  const mermaid = (await import("mermaid")).default;
  mermaid.initialize({ startOnLoad: false, securityLevel: "loose" });
  return mermaid;
}

function collectMdxFiles(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "fern" || entry === "node_modules" || entry.startsWith(".")) continue;
      collectMdxFiles(full, acc);
    } else if (entry.endsWith(".mdx")) {
      acc.push(full);
    }
  }
  return acc;
}

function extractBlocks(text) {
  const blocks = [];
  const re = /```mermaid\r?\n([\s\S]*?)```/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    blocks.push(match[1]);
  }
  return blocks;
}

/**
 * A flowchart needs the init directive to carry the classic look and the
 * typeface.
 *
 * The directive must not carry colours. A directive replaces Mermaid's
 * whole configuration, so a `themeVariables` block inside it would win
 * over the page and freeze the diagram in one colour mode.
 *
 * The directive must carry the layout and the curve. The Fern site
 * draws with Mermaid 11, whose default layout is Dagre with a smooth
 * curve; Mermaid 12 defaults to ELK, which rounds its corners and
 * ignores the curve setting. A hosting platform initialises Mermaid
 * in its own bundle, and whatever it configures last is what a diagram
 * is drawn with -- a script that calls initialize() later overwrites a
 * script that did it earlier, and the site config does not survive it
 * either. A directive has the highest precedence, so it is the only
 * place the geometry can be pinned where a platform cannot undo it.
 */
function checkDirective(block, file, index) {
  const trimmed = block.trimStart();
  if (!trimmed.startsWith("%%{init:")) {
    return { file, index, message: "missing the %%{init: ...}%% directive" };
  }
  if (/"themeVariables"/.test(block)) {
    return {
      file,
      index,
      message: "the init directive carries themeVariables, which freezes the diagram in one colour mode",
    };
  }
  if (/"defaultRenderer"/.test(block)) {
    return {
      file,
      index,
      message:
        "the init directive carries defaultRenderer, which Mermaid 12 removed; use the top-level layout key",
    };
  }
  if (!/"layout"\s*:\s*"dagre"/.test(block)) {
    return {
      file,
      index,
      message:
        'the init directive does not ask for the "dagre" layout, so the diagram is drawn with ELK, which rounds its corners and does not match the Fern site',
    };
  }
  if (!/"curve"\s*:\s*"basis"/.test(block)) {
    return {
      file,
      index,
      message:
        'the init directive does not ask for the "basis" curve, so the edges are not drawn the way the Fern site draws them',
    };
  }
  if (!/"look"\s*:\s*"classic"/.test(block)) {
    return {
      file,
      index,
      message:
        'the init directive does not ask for the "classic" look, so the boxes get a gradient border and a shadow',
    };
  }

  /*
   * The directive has to survive a platform that strips backslashes.
   *
   * A Mermaid directive holds JSON. A font family with a space needs
   * quotes inside that JSON, which means backslashes in the source.
   * Some platforms strip those backslashes on the way through, and a
   * directive whose JSON no longer parses is discarded whole: no layout
   * engine, no look, no font -- and the diagram falls back to whatever
   * the platform defaults to.
   *
   * So the directive must not rely on an escape to survive.
   */
  const directive = block.trimStart().split("\n")[0];
  const json = directive
    .replace(/^%%\{init:\s*/, "")
    .replace(/\s*\}%%\s*$/, "")
    .trim();
  let parsed = null;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    return {
      file,
      index,
      message: `the init directive is not valid JSON: ${error.message}`,
    };
  }

  // And it must still be valid once the backslashes are gone.
  const stripped = json.replace(/\\"/g, '"');
  try {
    JSON.parse(stripped);
  } catch (error) {
    return {
      file,
      index,
      message:
        "the init directive stops being valid JSON when a platform strips its backslashes, " +
        "so the platform throws the whole directive away; write the font names without quotes",
    };
  }

  if (parsed && typeof parsed.fontFamily === "string" && parsed.fontFamily.includes('"')) {
    return {
      file,
      index,
      message: "the init directive quotes a font name, which needs an escape to survive",
    };
  }

  return null;
}

async function main() {
  const mermaid = await loadMermaid();

  const files = [];
  for (const section of SECTIONS) {
    const dir = join(ROOT, section);
    try {
      statSync(dir);
    } catch {
      continue;
    }
    files.push(...collectMdxFiles(dir));
  }
  // The generated Fern pages carry the same diagrams.
  const fernGuides = join(ROOT, "fern", "docs", "guides");
  try {
    statSync(fernGuides);
    files.push(...collectMdxFiles(fernGuides));
  } catch {
    /* no Fern tree yet */
  }

  let checked = 0;
  const failures = [];

  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const blocks = extractBlocks(text);
    for (let i = 0; i < blocks.length; i++) {
      checked += 1;
      const name = relative(ROOT, file);

      // Only flowcharts have a layout engine and a theme to configure.
      // The init directive comes before the keyword, so the keyword is
      // not the first thing in the block.
      const isFlowchart = /^\s*(?:%\{init:.*?\}%%\s*)?(graph|flowchart)\s/m.test(blocks[i]);
      if (isFlowchart) {
        const problem = checkDirective(blocks[i], name, i + 1);
        if (problem) failures.push(problem);
      }

      try {
        await mermaid.parse(blocks[i]);
      } catch (error) {
        const message = String(error?.message ?? error).split("\n")[0];
        failures.push({ file: name, index: i + 1, message });
      }
    }
  }

  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`FAIL ${failure.file} (diagram ${failure.index}): ${failure.message}`);
    }
    console.error(`mermaid: ${checked - failures.length}/${checked} diagrams are valid`);
    process.exit(1);
  }

  console.log(`mermaid: ${checked}/${checked} diagrams are valid (${files.length} files)`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
