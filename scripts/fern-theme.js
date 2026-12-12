/*
 * Set the Mermaid layout for every diagram on the site.
 *
 * The Fern site draws its diagrams with Mermaid 11, whose default layout
 * is Dagre with a smooth bezier curve. Mermaid 12 changed the default
 * layout to ELK, and ELK draws its own rounded corners: the `curve`
 * setting is ignored under ELK, so `curve: "step"` or `curve: "basis"`
 * makes no difference at all.
 *
 * The result is that the same diagram source renders two different ways
 * on the two platforms. Naming the layout and the curve here puts them
 * back in step.
 *
 * This is set once, globally, so no diagram needs its own directive. An
 * init directive in a diagram replaces Mermaid's whole configuration, so
 * a directive that mentions `layout` or `flowchart.curve` would win over
 * this -- but the articles only ask for the theme, the look and the
 * typeface, and all three are the same on every platform.
 */

(function () {
  "use strict";

  if (typeof window === "undefined") return;

  function apply() {
    if (typeof window.mermaid === "undefined") return;
    if (typeof window.mermaid.initialize !== "function") return;

    try {
      window.mermaid.initialize({
        startOnLoad: false,
        theme: "base",
        securityLevel: "loose",
        fontFamily: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
        // Mermaid measures the label text and reserves a box for it. A
        // different size or line height here makes the text taller than
        // that box and the overflow is clipped.
        fontSize: 16,
        // The classic look draws a flat hairline box. Mermaid 12's
        // default look is "neo", which draws a gradient border and a drop
        // shadow, and the Fern site has neither.
        look: "classic",
        // Dagre with a smooth curve is what the Fern site draws. ELK,
        // which Mermaid 12 prefers, rounds its corners and ignores the
        // curve setting, so the two platforms disagree.
        layout: "dagre",
        flowchart: {
          htmlLabels: true,
          curve: "basis",
          useMaxWidth: true,
        },
      });
    } catch (error) {
      /* A runtime without the Dagre renderer simply keeps the default one. */
    }
  }

  // The platform renders the code block and then hands it to Mermaid, so
  // the layout has to be in place before the first render and again after
  // the page has settled.
  function schedule() {
    apply();
    window.setTimeout(apply, 250);
    window.setTimeout(apply, 1000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", schedule);
  } else {
    schedule();
  }

  // A theme switch changes the page but not the rendered SVG, so the
  // diagrams are re-rendered.
  if (typeof window.matchMedia === "function") {
    try {
      var query = window.matchMedia("(prefers-color-scheme: dark)");
      if (query.addEventListener) {
        query.addEventListener("change", function () {
          window.setTimeout(apply, 100);
        });
      }
    } catch (error) {
      /* Not every browser exposes the listener. */
    }
  }

  // The platforms that draw their own toggle do not change the media
  // query, so they announce the change themselves.
  window.addEventListener("tb:fern-theme-change", function () {
    window.setTimeout(apply, 50);
  });

  // A class change on the root is how Documentation.AI and Fern signal a
  // mode switch, so watch for it.
  if (typeof window.MutationObserver === "function") {
    try {
      var observer = new window.MutationObserver(function () {
        window.setTimeout(apply, 50);
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "data-theme", "data-mode"],
      });
    } catch (error) {
      /* Watching for class changes is a bonus, not a requirement. */
    }
  }
})();
