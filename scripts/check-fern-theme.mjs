#!/usr/bin/env node
/**
 * Check that the Fern palette actually reaches a rendered Mermaid diagram.
 *
 * A Mermaid diagram renders into its own SVG, with its own stylesheet
 * inside it. Those rules are scoped to the diagram and name the diagram
 * by id, so a page stylesheet cannot override them on specificity alone
 * -- `styles/fern-theme.css` uses `!important` to win.
 *
 * This check proves two things:
 *
 *   1. the page stylesheet wins the cascade, so the diagram is painted in
 *      the Fern palette rather than Mermaid's default yellow;
 *   2. the palette follows the light and dark modes, so a reader who
 *      switches the site to dark mode gets a dark diagram.
 *
 * It renders one real diagram with the version of Mermaid the preview
 * uses and resolves the cascade the way a browser would.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The Fern palette, as `styles/fern-theme.css` defines it. */
const FERN_LIGHT = {
  surface: "#e8f4ec",
  border: "#d3e8da",
  text: "#0f172a",
  line: "#8fa79a",
};

const FERN_DARK = {
  surface: "#0f1f16",
  border: "#1e3a28",
  text: "#f1f5f9",
  line: "#3f6b52",
};

/** The parts of a diagram the palette has to reach. */
const TARGETS = [
  ["node fill", "g.node rect", "fill"],
  ["node stroke", "g.node rect", "stroke"],
  ["cluster fill", "g.cluster rect", "fill"],
  ["cluster stroke", "g.cluster rect", "stroke"],
  ["cluster text", "g.cluster .nodeLabel", "color"],
  ["edge stroke", ".edgePaths path", "stroke"],
];

const problems = [];

/**
 * Mermaid measures text, which jsdom does not implement. The shims below
 * give every label a size so the layout engine can place the boxes.
 */
async function installDomShims(window) {
  global.window = window;
  global.document = window.document;
  global.SVGElement = window.SVGElement;
  global.HTMLElement = window.HTMLElement;
  global.CSSStyleSheet = class {
    constructor() {
      this.cssRules = [];
    }
    insertRule(rule) {
      this.cssRules.push(rule);
      return this.cssRules.length;
    }
    replaceSync() {}
  };
  const createDOMPurify = (await import("dompurify")).default;
  global.DOMPurify = createDOMPurify(window);
  Object.defineProperty(global, "navigator", { value: window.navigator, configurable: true });

  window.SVGElement.prototype.getBBox = function () {
    const lines = (this.textContent || "").trim().split("\n");
    const width = Math.max(20, ...lines.map((line) => line.length * 7.2));
    return { x: 0, y: 0, width, height: Math.max(20, lines.length * 19) };
  };
  window.SVGElement.prototype.getComputedTextLength = function () {
    return this.getBBox().width;
  };
  const matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse() { return this; } };
  window.SVGElement.prototype.getScreenCTM = function () {
    return matrix;
  };
  window.SVGElement.prototype.getCTM = window.SVGElement.prototype.getScreenCTM;
  window.Element.prototype.getBoundingClientRect = function () {
    const box = this.getBBox ? this.getBBox() : { x: 0, y: 0, width: 0, height: 0 };
    return { ...box, top: box.y, left: box.x, right: box.x + box.width, bottom: box.y + box.height };
  };
}

/**
 * The specificity of a selector, as the cascade counts it: ids, then
 * classes and attributes, then element names.
 */
function specificity(selector) {
  const ids = (selector.match(/#[\w-]+/g) || []).length;
  const classes =
    (selector.match(/\.[\w-]+/g) || []).length +
    (selector.match(/\[[^\]]+\]/g) || []).length +
    (selector.match(/:(?!:)[\w-]+/g) || []).length;
  const elements = (selector.match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) || []).length;
  return ids * 10000 + classes * 100 + elements;
}

/**
 * Every rule in the page that applies to an element, in the order a
 * browser would consider them.
 */
function collectRules(document) {
  const rules = [];
  [...document.styleSheets].forEach((sheet, order) => {
    let sheetRules;
    try {
      sheetRules = sheet.cssRules;
    } catch {
      return;
    }
    for (const rule of sheetRules) {
      if (!rule.selectorText) continue;
      for (const selector of rule.selectorText.split(",")) {
        const trimmed = selector.trim();
        if (trimmed) {
          rules.push({
            selector: trimmed,
            style: rule.style,
            order,
            specificity: specificity(trimmed),
          });
        }
      }
    }
  });
  return rules;
}

/**
 * The value that ends up on the element.
 *
 * The cascade runs in three steps: an `!important` declaration beats a
 * normal one; among equals the more specific selector wins; among equals
 * again the later stylesheet wins.
 */
function resolve(rules, element, property) {
  let winner = null;
  for (const rule of rules) {
    const value = rule.style.getPropertyValue(property);
    if (!value) continue;
    let matches = false;
    try {
      matches = element.matches(rule.selector);
    } catch {
      /* An unsupported selector never matches. */
    }
    if (!matches) continue;

    const important = rule.style.getPropertyPriority(property) === "important";
    const key = [important ? 1 : 0, rule.specificity, rule.order];
    if (
      !winner ||
      key[0] > winner.key[0] ||
      (key[0] === winner.key[0] && key[1] > winner.key[1]) ||
      (key[0] === winner.key[0] && key[1] === winner.key[1] && key[2] >= winner.key[2])
    ) {
      winner = { key, order: rule.order, value, selector: rule.selector, important };
    }
  }
  return winner;
}

async function main() {
  const source = readFileSync(
    join(ROOT, "devops", "step_by_step_guide_about_docker_image_build.mdx"),
    "utf8",
  );
  const block = source.match(/```mermaid\n([\s\S]*?)\n```/);
  if (!block) {
    console.error("FAIL could not find the Docker diagram");
    process.exit(1);
  }

  const dom = new JSDOM("<!DOCTYPE html><body></body>", { pretendToBeVisual: true });
  await installDomShims(dom.window);

  // Mermaid reads DOMPurify when it is imported, so it has to come after
  // the shims above.
  const mermaid = (await import("mermaid")).default;

  mermaid.initialize({
    startOnLoad: false,
    theme: "base",
    securityLevel: "loose",
    fontFamily: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
    flowchart: { htmlLabels: true, curve: "basis", useMaxWidth: true, defaultRenderer: "elk" },
  });

  const { svg } = await mermaid.render("fern-theme-check", block[1]);
  const pageCss = readFileSync(join(ROOT, "styles", "fern-theme.css"), "utf8");
  const diagramCss = svg.match(/<style>([\s\S]*?)<\/style>/)[1];
  const svgBody = svg.replace(/<style>[\s\S]*?<\/style>/, "");

  for (const [mode, expected] of [
    ["", FERN_LIGHT],
    ["dark", FERN_DARK],
  ]) {
    const page = new JSDOM(
      `<!DOCTYPE html><html class="${mode}"><head>` +
        `<style id="diagram">${diagramCss}</style>` +
        `<style id="page">${pageCss}</style>` +
        `</head><body><div class="dai-layout-atlas">${svgBody}</div></body></html>`,
    );
    const document = page.window.document;
    const rules = collectRules(document);

    // The palette is held in CSS variables, so resolve those too.
    const computed = page.window.getComputedStyle(document.documentElement);
    const variables = {};
    for (const name of [
      "--tb-diagram-surface",
      "--tb-diagram-border",
      "--tb-diagram-text",
      "--tb-diagram-line",
    ]) {
      variables[name] = computed.getPropertyValue(name).trim();
    }

    const label = mode === "" ? "light" : "dark";
    for (const [name, selector, property] of TARGETS) {
      const element = document.querySelector(selector);
      if (!element) {
        problems.push(`${label}: the diagram has no "${selector}" element`);
        continue;
      }
      const winner = resolve(rules, element, property);
      if (!winner) {
        problems.push(`${label}: no rule sets ${property} on "${selector}"`);
        continue;
      }
      // The winning rule has to be the page stylesheet's, and it has to
      // resolve to one of the Fern colours.
      const resolved = winner.value.includes("var(")
        ? winner.value.replace(/var\(\s*(--[\w-]+)\s*\)/g, (_, name) => variables[name] ?? "")
        : winner.value;

      const wanted = {
        "node fill": expected.surface,
        "node stroke": expected.border,
        "cluster fill": expected.surface,
        "cluster stroke": expected.border,
        "cluster text": expected.text,
        "edge stroke": expected.line,
      }[name];

      if (winner.order !== 1) {
        problems.push(
          `${label}: ${name} is set by the diagram's own stylesheet (${winner.selector}), not by the page`,
        );
        continue;
      }
      if (resolved.toLowerCase() !== wanted) {
        problems.push(`${label}: ${name} is ${resolved}, expected ${wanted}`);
      }
    }
  }

  if (problems.length > 0) {
    for (const problem of problems) console.error(`FAIL ${problem}`);
    console.error(`fern-theme: ${problems.length} problem(s)`);
    process.exit(1);
  }

  console.log(
    "fern-theme: the Fern palette reaches the diagram and follows the light and dark modes",
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
