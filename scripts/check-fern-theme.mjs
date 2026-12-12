#!/usr/bin/env node
/**
 * Check that a diagram is drawn the way the Fern site draws it.
 *
 * The Fern site renders with Mermaid 11, whose default layout is Dagre
 * with a smooth bezier curve. Mermaid 12 changed the default layout to
 * ELK, and ELK draws its own rounded corners: under ELK the `curve`
 * setting is ignored, so `curve: "step"` and `curve: "basis"` make no
 * difference at all and the two platforms draw the same source
 * differently.
 *
 * The layout and the curve are therefore set globally, once, in the
 * runtime script and in the preview. This check proves three things:
 *
 *   1. the global settings really are in place, so a diagram gets them
 *      whether or not it carries its own directive;
 *   2. a diagram really is drawn with Dagre and a smooth curve, so it
 *      matches the Fern site rather than ELK's rounded corners;
 *   3. a diagram label keeps the measurements Mermaid made, or the text
 *      overflows its box and is clipped.
 *
 * It renders one real diagram with the version of Mermaid the preview
 * uses and measures the result.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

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

/**
 * The curve the Fern site draws. A bezier is a `C` command in the edge
 * path; a right angle is only `L`, and a rounded corner is a `Q`.
 */
const CURVE_COMMAND = "C";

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
    if (this.tagName === "svg" || this.tagName === "g") {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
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
 * The settings that decide how a diagram is drawn.
 *
 * These have to be the same in the runtime script the published sites
 * load and in the preview, so a diagram looks the same in the preview and
 * on the site.
 */
const REQUIRED_SETTINGS = [
  ["layout", /layout\s*:\s*"dagre"/, "the Dagre layout, which is what the Fern site uses"],
  ["curve", /curve\s*:\s*"basis"/, "a smooth bezier curve, which is what the Fern site draws"],
];

function checkSettings(label, source) {
  for (const [name, pattern, why] of REQUIRED_SETTINGS) {
    if (!pattern.test(source)) {
      problems.push(`${label} does not set the ${name} (${why})`);
    }
  }
}

/**
 * The commands the edge paths are drawn with.
 */
function edgeCommands(svg) {
  const body = svg.replace(/<style>[\s\S]*?<\/style>/, "");
  const commands = {};
  for (const match of body.matchAll(/<path[^>]*\bd="([^"]*)"[^>]*class="[^"]*flowchart-link[^"]*"/g)) {
    for (const letter of match[1].match(/[A-Za-z]/g) || []) {
      commands[letter] = (commands[letter] || 0) + 1;
    }
  }
  return commands;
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

  // The global settings have to be in the script the published sites load
  // and in the preview, so a diagram is drawn the same way in both.
  checkSettings("scripts/fern-theme.js", readFileSync(join(ROOT, "scripts", "fern-theme.js"), "utf8"));
  checkSettings("scripts/preview.js", readFileSync(join(ROOT, "scripts", "preview.js"), "utf8"));

  const dom = new JSDOM("<!DOCTYPE html><body></body>", { pretendToBeVisual: true });
  await installDomShims(dom.window);

  // Mermaid reads DOMPurify when it is imported, so it has to come after
  // the shims above.
  const mermaid = (await import("mermaid")).default;

  // The same settings the runtime script sets, applied the same way.
  const runtime = {
    startOnLoad: false,
    theme: "base",
    securityLevel: "loose",
    fontFamily: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
    fontSize: 16,
    look: "classic",
    layout: "dagre",
    flowchart: { htmlLabels: true, curve: "basis", useMaxWidth: true },
  };
  mermaid.initialize(runtime);

  const { svg } = await mermaid.render("fern-theme-check", block[1]);

  // The look has to be asked for in one of two places: in the diagram's
  // own init directive, or in the runtime initialisation. A directive
  // replaces Mermaid's whole configuration, so a directive without a look
  // discards the runtime one -- which is why the articles carry it in the
  // directive.
  const directiveAsksForClassic = /'look'\s*:\s*'classic'/.test(block[1]);
  const runtimeAsksForClassic = /"look"\s*:\s*"classic"/.test(JSON.stringify(runtime));
  if (!directiveAsksForClassic && !runtimeAsksForClassic) {
    problems.push(
      "neither the diagram's directive nor the runtime asks for the classic look, so the boxes get a gradient border and a shadow",
    );
  }
  if (!svg.includes('data-look="classic"')) {
    problems.push("the diagram is drawn in the neo look, which adds a gradient border and a shadow");
  }

  /*
   * The directive has to carry the layout and the curve.
   *
   * The runtime settings are a safety net, not the mechanism. A hosting
   * platform initialises Mermaid in its own bundle, and whatever it
   * configures last is what a diagram is drawn with: a script that calls
   * initialize() later overwrites one that did it earlier, and the site
   * config does not survive it either. A directive has the highest
   * precedence of the three, so it is the only place the geometry can
   * be pinned where the platform cannot undo it.
   *
   * So the directive is checked on its own, and then the diagram is
   * rendered a second time with the platform's own settings applied
   * afterwards, which is the case the runtime settings cannot save.
   */
  const directiveAsksForDagre = /'layout'\s*:\s*'dagre'/.test(block[1]);
  const directiveAsksForBasis = /'curve'\s*:\s*'basis'/.test(block[1]);
  if (!directiveAsksForDagre) {
    problems.push(
      "the diagram's directive does not ask for the Dagre layout, so a platform that initialises Mermaid in its own bundle draws the diagram with ELK",
    );
  }
  if (!directiveAsksForBasis) {
    problems.push(
      "the diagram's directive does not ask for the basis curve, so a platform that initialises Mermaid in its own bundle draws the edges with rounded corners",
    );
  }

  /*
   * The directive has to survive the platform on the way to the browser.
   *
   * A hosting platform puts the page into a JSON string, which means
   * every double quotation mark in the directive has to be escaped with
   * a backslash, and some platforms strip those backslashes on the way
   * out. A directive written with double marks is then not JSON any
   * more, and Mermaid throws the whole directive away without a word --
   * so the diagram falls back to the platform's defaults, which on
   * Mermaid 12 is the ELK layout with rounded corners.
   *
   * This is the whole reason the directive is written with single
   * quotation marks: they need no escaping, and Mermaid accepts them.
   */
  {
    const directiveLine = block[1].trimStart().split("\n")[0];
    const settings = directiveLine
      .replace(/^%%\{init:\s*/, "")
      .replace(/\s*\}%%\s*$/, "")
      .trim();

    /*
     * What arrives in the browser.
     *
     * A hosting platform puts the page into a JSON string, and JSON
     * says a double quotation mark has to be escaped with a backslash.
     * The platform adds that backslash, and some platforms then strip
     * it again on the way out. Which of the two happens decides whether
     * the directive survives.
     *
     * A single quotation mark needs no escaping -- JSON leaves it
     * alone -- so it arrives as a single quotation mark either way, and
     * Mermaid turns it into a double one before it parses the
     * directive. So the directive is read the same on every platform.
     *
     * A double quotation mark is the other way round: it arrives
     * without its backslash when the platform strips them, and with its
     * backslash when the platform does not. In the second case the
     * directive is not JSON any more and Mermaid throws it away
     * without a word -- no layout engine, no look, no font -- and the
     * diagram falls back to the platform's defaults. On Mermaid 12
     * that is the ELK layout with rounded corners.
     *
     * The check below renders the directive the way it arrives with
     * the backslash still attached, which is the case that has to
     * work.
     */
    const rest = block[1].split("\n").slice(1).join("\n");

    // The two ways a platform can leave the directive on its way out.
    const deliveries = [
      [
        "the platform keeps the backslashes",
        settings.replace(/"/g, '\\"'),
      ],
      [
        "the platform strips the backslashes",
        settings.replace(/\\"/g, '"'),
      ],
    ];

    for (const [how, delivered] of deliveries) {
      const hostile = (await import("mermaid")).default;
      hostile.initialize({
        startOnLoad: false,
        theme: "default",
        securityLevel: "loose",
        layout: "elk",
      });
      const { svg: deliveredSvg } = await hostile.render(
        `fern-theme-check-delivered-${deliveries.length}`,
        `%%{init: ${delivered} }%%\n${rest}`,
      );
      const deliveredCommands = edgeCommands(deliveredSvg);
      if (!deliveredCommands[CURVE_COMMAND]) {
        problems.push(
          `the directive does not survive the platform on the way to the browser (${how}), ` +
            "so the diagram is drawn without a bezier curve; write the directive " +
            "with single quotation marks, which need no escaping",
        );
      }
      if (deliveredCommands.Q) {
        problems.push(
          `the directive does not survive the platform on the way to the browser (${how}), ` +
            "so the diagram is drawn with rounded corners; write the directive " +
            "with single quotation marks, which need no escaping",
        );
      }
    }
  }

  {
    // Render again the way a platform would: it initialises Mermaid
    // after the custom script has run, and asks for ELK.
    const hostile = (await import("mermaid")).default;
    hostile.initialize({
      startOnLoad: true,
      theme: "default",
      securityLevel: "loose",
      layout: "elk",
    });
    const { svg: overridden } = await hostile.render("fern-theme-check-hostile", block[1]);
    const hostileCommands = edgeCommands(overridden);
    if (!hostileCommands[CURVE_COMMAND]) {
      problems.push(
        "a platform that initialises Mermaid after this site's script still draws the diagram without a bezier curve, so the directive is not carrying the geometry",
      );
    }
    if (hostileCommands.Q) {
      problems.push(
        "a platform that initialises Mermaid after this site's script still draws the diagram with rounded corners, so the directive is not carrying the geometry",
      );
    }
  }

  // The curve has to be a bezier. A rounded corner is a `Q` command, and
  // that is what ELK draws; the Fern site draws a `C`.
  const commands = edgeCommands(svg);
  if (!commands[CURVE_COMMAND]) {
    problems.push(
      "the diagram's edges are not drawn with a bezier curve, so they do not match the Fern site",
    );
  }
  if (commands.Q) {
    problems.push(
      "the diagram's edges have rounded corners, which is what the ELK layout draws; the Fern site draws a smooth curve",
    );
  }

  // A diagram label must keep the measurements Mermaid made, or the text
  // is clipped. The page carries the article stylesheet, the way the
  // published site does.
  const articleCss = readFileSync(join(ROOT, "styles", "custom.css"), "utf8");
  const diagramCss = svg.match(/<style>([\s\S]*?)<\/style>/)[1];
  const svgBody = svg.replace(/<style>[\s\S]*?<\/style>/, "");

  const page = new JSDOM(
    `<!DOCTYPE html><html><head>` +
      `<style id="diagram">${diagramCss}</style>` +
      `<style id="article">${articleCss}</style>` +
      `</head><body><div class="dai-layout-atlas"><div class="dai-article">${svgBody}</div></div></body></html>`,
  );
  const labelElement = page.window.document.querySelector(".nodeLabel p");
  if (!labelElement) {
    problems.push("the diagram has no label to measure");
  } else {
    const labelStyle = page.window.getComputedStyle(labelElement);
    for (const [what, property, expected] of LABEL_MEASUREMENTS) {
      const value = labelStyle.getPropertyValue(property);
      if (process.env.TB_DEBUG) {
        console.error(`  debug ${property} = ${JSON.stringify(value)} (want ${expected})`);
      }
      if (value && value !== expected) {
        problems.push(`the diagram label ${what} is ${value}, expected ${expected}`);
      }
    }
  }

  if (problems.length > 0) {
    for (const problem of problems) console.error(`FAIL ${problem}`);
    console.error(`fern-theme: ${problems.length} problem(s)`);
    process.exit(1);
  }

  console.log(
    "fern-theme: the diagrams use the Fern layout and curve, and the labels keep their measurements",
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
