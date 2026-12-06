/*
 * Force the Mermaid diagrams to use the Fern palette.
 *
 * Mermaid picks its colours from the site theme, so a diagram follows the
 * page into light or dark mode. That is the right default, but it means
 * the diagrams only match the Fern site when the site is in light mode.
 *
 * This script pins the Mermaid theme to the same colours the Fern site
 * uses, and re-pins it whenever the reader switches theme, so a diagram
 * looks the same whichever mode the site is in.
 *
 * The diagram source itself is left alone -- only the rendering changes.
 */

(function () {
  "use strict";

  if (typeof window === "undefined") return;

  // The Fern palette: a pale green page, a deeper green accent, and the
  // muted greys that Fern uses for secondary text and borders.
  var FERN_LIGHT = {
    background: "#F7FDF9",
    primaryColor: "#E8F4EC",
    primaryTextColor: "#0F172A",
    primaryBorderColor: "#D3E8DA",
    lineColor: "#8FA79A",
    secondaryColor: "#D3E8DA",
    tertiaryColor: "#F7FDF9",
    clusterBkg: "#E8F4EC",
    clusterBorder: "#D3E8DA",
    titleColor: "#0F172A",
    edgeLabelBackground: "#F7FDF9",
  };

  var FERN_DARK = {
    background: "#07130C",
    primaryColor: "#0F1F16",
    primaryTextColor: "#F1F5F9",
    primaryBorderColor: "#1E3A28",
    lineColor: "#3F6B52",
    secondaryColor: "#14301F",
    tertiaryColor: "#07130C",
    clusterBkg: "#0F1F16",
    clusterBorder: "#1E3A28",
    titleColor: "#F1F5F9",
    edgeLabelBackground: "#07130C",
  };

  function isDark() {
    // Documentation.AI marks the document root with a `dark` class; the
    // preview and Mintlify expose the mode differently, so check the
    // common signals in turn.
    var root = document.documentElement;
    if (root.classList && root.classList.contains("dark")) return true;
    if (document.body && document.body.classList.contains("dark")) return true;
    if (root.getAttribute && root.getAttribute("data-theme") === "dark") return true;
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
        fontFamily: 'Inter, "Plus Jakarta Sans", system-ui, sans-serif',
        themeVariables: theme,
        flowchart: {
          htmlLabels: true,
          curve: "basis",
          useMaxWidth: true,
          // Keep the ELK layout that the diagram source asks for.
          defaultRenderer: "elk",
        },
      });
    } catch (error) {
      /* A runtime without the ELK renderer simply keeps the default one. */
    }
  }

  // Re-apply after the page has settled: the platform renders the code
  // block and then hands it to Mermaid, and the theme toggle may fire
  // afterwards.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      apply();
      window.setTimeout(apply, 250);
    });
  } else {
    apply();
    window.setTimeout(apply, 250);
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

  window.addEventListener("tb:fern-theme-change", apply);
})();
