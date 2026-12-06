/*
 * Give the Mermaid diagrams the Fern palette.
 *
 * The diagram source asks for the ELK layout engine in an init directive.
 * A directive replaces Mermaid's whole configuration, so the colours are
 * not in it -- they are set here, where they can follow the reader's
 * light or dark mode.
 *
 * `styles/fern-theme.css` paints the same palette onto the rendered SVG
 * and does the actual work. This script is what makes a diagram correct
 * on a platform that renders Mermaid before the stylesheet is applied, and
 * it is what re-themes the diagram when the reader switches mode.
 */

(function () {
  "use strict";

  if (typeof window === "undefined") return;

  // The Fern palette: a pale green page, a deeper green accent, and the
  // muted greys that Fern uses for secondary text and borders.
  // The Fern palette, measured from the Fern site: a very pale mint page,
  // white nodes, a pale blue-grey outline and slate arrows. The diagram
  // is a cool blue-grey, not the green of the site chrome.
  var FERN_LIGHT = {
    background: "#F9FEFA",
    primaryColor: "#FFFFFF",
    primaryTextColor: "#1F2939",
    primaryBorderColor: "#CDD5E0",
    secondaryColor: "#F8FAFC",
    tertiaryColor: "#F9FEFA",
    clusterBkg: "#F9FEFA",
    clusterBorder: "#CDD5E0",
    lineColor: "#67738A",
    titleColor: "#1F2939",
    edgeLabelBackground: "#FFFFFF",
    textColor: "#1F2939",
  };

  var FERN_DARK = {
    background: "#0B1220",
    primaryColor: "#111A2B",
    primaryTextColor: "#E2E8F0",
    primaryBorderColor: "#2B3A50",
    secondaryColor: "#0F1729",
    tertiaryColor: "#0B1220",
    clusterBkg: "#0B1220",
    clusterBorder: "#2B3A50",
    lineColor: "#94A3B8",
    titleColor: "#E2E8F0",
    edgeLabelBackground: "#111A2B",
    textColor: "#E2E8F0",
  };

  function isDark() {
    // The platforms mark the document root differently: Documentation.AI
    // and Fern use a `dark` class, Mintlify exposes the mode as a data
    // attribute. Check the common signals in turn.
    var root = document.documentElement;
    if (root.classList && root.classList.contains("dark")) return true;
    if (document.body && document.body.classList.contains("dark")) return true;

    var attribute =
      (root.getAttribute && (root.getAttribute("data-theme") || root.getAttribute("data-mode"))) || "";
    if (attribute.toLowerCase() === "dark") return true;

    try {
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch (error) {
      return false;
    }
  }

  function apply() {
    if (typeof window.mermaid === "undefined") return;
    if (typeof window.mermaid.initialize !== "function") return;

    var theme = isDark() ? FERN_DARK : FERN_LIGHT;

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
        themeVariables: theme,
        flowchart: {
          htmlLabels: true,
          curve: "basis",
          useMaxWidth: true,
          // Keep the ELK layout the diagram source asks for.
          defaultRenderer: "elk",
        },
      });
    } catch (error) {
      /* A runtime without the ELK renderer simply keeps the default one. */
    }
  }

  // The platform renders the code block and then hands it to Mermaid, so
  // the theme has to be in place before the first render and again after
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
