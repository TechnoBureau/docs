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

/**
 * The Fern palette, measured from the Fern site: a very pale mint page,
 * white nodes, a pale blue-grey outline and slate arrows. A diagram is a
 * cool blue-grey, not the green of the site chrome.
 */
const FERN_LIGHT = {
  surface: "#ffffff",
  page: "#f9fefa",
  border: "#cdd5e0",
  text: "#1f2939",
  line: "#67738a",
};

const FERN_DARK = {
  surface: "#111a2b",
  page: "#0b1220",
  border: "#2b3a50",
  text: "#e2e8f0",
  line: "#94a3b8",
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

/**
 * The measurements Mermaid draws a label with.
 *
 * Mermaid measures the label text and reserves a box for it. If the page
 * changes the font size or the line height, the text becomes taller than
 * the box and the overflow is clipped -- a label reads "Running
 * instances" as "Running". These are the values the label has to keep.
 */
const LABEL_MEASUREMENTS = [
  // The line height is compared in pixels, because that is what the
  // browser computes and what decides whether the text overflows.
  ["font size", "font-size", "16px"],
  ["line height", "line-height", "24px"],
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

  const runtime = {
    startOnLoad: false,
    theme: "base",
    securityLevel: "loose",
    fontFamily: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
    fontSize: 16,
    // The classic look draws a flat hairline box. Mermaid 12's default
    // look is "neo", which adds a gradient border and a drop shadow, and
    // the Fern site has neither.
    look: "classic",
    flowchart: { htmlLabels: true, curve: "basis", useMaxWidth: true, defaultRenderer: "elk" },
  };
  mermaid.initialize(runtime);

  const { svg } = await mermaid.render("fern-theme-check", block[1]);

  // The look has to be asked for in one of two places: in the diagram's
  // own init directive, or in the runtime initialisation. A directive
  // replaces Mermaid's whole configuration, so a directive without a look
  // discards the runtime one -- which is why the articles carry it in the
  // directive.
  const directiveAsksForClassic = /"look"\s*:\s*"classic"/.test(block[1]);
  const runtimeAsksForClassic = /"look"\s*:\s*"classic"/.test(JSON.stringify(runtime));
  if (!directiveAsksForClassic && !runtimeAsksForClassic) {
    problems.push(
      "neither the diagram's directive nor the runtime asks for the classic look, so the boxes get a gradient border and a shadow",
    );
  }
  if (!svg.includes('data-look="classic"')) {
    problems.push("the diagram is drawn in the neo look, which adds a gradient border and a shadow");
  }

  const themeCss = readFileSync(join(ROOT, "styles", "fern-theme.css"), "utf8");
  const articleCss = readFileSync(join(ROOT, "styles", "custom.css"), "utf8");

  // The stylesheet and the runtime script have to agree on the palette.
  // The stylesheet paints the diagram; the runtime covers a platform that
  // renders a diagram before the stylesheet is applied. If they drift, a
  // diagram looks different depending on which one arrived first.
  const runtimeScript = readFileSync(join(ROOT, "scripts", "fern-theme.js"), "utf8");
  for (const [name, value] of [
    ["surface", FERN_LIGHT.surface],
    ["border", FERN_LIGHT.border],
    ["text", FERN_LIGHT.text],
    ["line", FERN_LIGHT.line],
  ]) {
    if (!themeCss.includes(`--tb-diagram-${name}: ${value}`)) {
      problems.push(`the stylesheet does not set --tb-diagram-${name} to ${value}`);
    }
    if (!runtimeScript.toLowerCase().includes(value)) {
      problems.push(`the runtime script does not use ${value} for ${name}`);
    }
  }
  const diagramCss = svg.match(/<style>([\s\S]*?)<\/style>/)[1];
  const svgBody = svg.replace(/<style>[\s\S]*?<\/style>/, "");

  for (const [mode, expected] of [
    ["", FERN_LIGHT],
    ["dark", FERN_DARK],
  ]) {
    // The page carries the same stylesheets, and the same structure, as
    // the published site: the article stylesheet first, then the Fern
    // theme, then the diagram's own stylesheet.
    const page = new JSDOM(
      `<!DOCTYPE html><html class="${mode}"><head>` +
        `<style id="diagram">${diagramCss}</style>` +
        `<style id="article">${articleCss}</style>` +
        `<style id="theme">${themeCss}</style>` +
        `</head><body><div class="dai-layout-atlas"><div class="dai-article">${svgBody}</div></div></body></html>`,
    );
    const document = page.window.document;
    const rules = collectRules(document);

    // The palette is held in CSS variables, so resolve those too.
    const computed = page.window.getComputedStyle(document.documentElement);
    const variables = {};
    for (const name of [
      "--tb-diagram-surface",
      "--tb-diagram-page",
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
        "cluster fill": expected.page,
        "cluster stroke": expected.border,
        "cluster text": expected.text,
        "edge stroke": expected.line,
      }[name];

      // The theme stylesheet is the last one, and it is the one that
      // carries the Fern palette. The diagram's own stylesheet and the
      // article stylesheet must not win.
      if (winner.order !== 2) {
        const source = winner.order === 0 ? "the diagram's own stylesheet" : "the article stylesheet";
        problems.push(`${label}: ${name} is set by ${source} (${winner.selector}), not by the theme`);
        continue;
      }
      if (resolved.toLowerCase() !== wanted) {
        problems.push(`${label}: ${name} is ${resolved}, expected ${wanted}`);
      }
    }

    // A diagram label must keep the measurements Mermaid made, or the
    // text is clipped.
    const labelElement = document.querySelector(".nodeLabel p");
    if (!labelElement) {
      problems.push(`${label}: the diagram has no label to measure`);
    } else {
      const labelStyle = page.window.getComputedStyle(labelElement);
      for (const [what, property, expected] of LABEL_MEASUREMENTS) {
        const value = labelStyle.getPropertyValue(property);
        if (process.env.TB_DEBUG) console.error(`  debug ${label} ${property} = ${JSON.stringify(value)} (want ${expected})`);
        if (value && value !== expected) {
          problems.push(`${label}: the diagram label ${what} is ${value}, expected ${expected}`);
        }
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
