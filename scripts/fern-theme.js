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
 * This is a safety net, not the main mechanism. A hosting platform
 * initialises Mermaid in its own bundle, and we cannot control when that
 * happens: a script that calls initialize() later overwrites whatever
 * this one set, and the site config does not survive it either. The
 * articles therefore carry the layout and the curve in their init
 * directive, which has the highest precedence of the three and always
 * wins.
 *
 * What this script still does is worth keeping: a platform that drops
 * the directive, or that renders a diagram before the directive is read,
 * falls back to these settings rather than to ELK. It also sets the
 * theme and the look, so a diagram that loses its directive still
 * matches the site.
 */

(function () {
  "use strict";

  if (typeof window === "undefined") return;

  function apply() {
    if (typeof window.mermaid === "undefined") return;
    if (typeof window.mermaid.initialize !== "function") return;

    try {
      window.mermaid.initialize({
        /*
         * The platform renders the diagrams itself, so startOnLoad stays
         * off here: turning it on would render every diagram a second
         * time and leave the platform's own copy in the page.
         */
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
