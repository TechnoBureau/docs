/* Tab switching for the preview site. */
(function () {
  "use strict";

  function showTab(button, index) {
    var group = button.closest(".tabs");
    if (!group) return;

    group.querySelectorAll(".tab-button").forEach(function (other) {
      other.classList.remove("active");
    });
    group.querySelectorAll(".tab-panel").forEach(function (panel) {
      panel.classList.remove("active");
    });

    button.classList.add("active");
    var panels = group.querySelectorAll(".tab-panel");
    if (panels[index]) panels[index].classList.add("active");
  }

  window.showTab = showTab;
})();

/* Mermaid rendering for the preview site. */
(function () {
  "use strict";

  function renderDiagrams() {
    if (typeof window.mermaid === "undefined") return;

    var blocks = document.querySelectorAll("pre.mermaid");
    if (!blocks.length) return;

    // Match the published sites. The Fern site draws with Mermaid 11,
    // whose default is Dagre with a smooth bezier curve; Mermaid 12
    // prefers ELK, which rounds its corners and ignores the curve
    // setting, so the two platforms would disagree.
    //
    // The articles carry the layout and the curve in their init
    // directive, which is what actually pins the geometry. These
    // settings are the same values, so a diagram that loses its
    // directive is still drawn the right way.
    window.mermaid.initialize({
      startOnLoad: false,
      theme: "base",
      securityLevel: "loose",
      fontFamily: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
      fontSize: 16,
      // The classic look draws a flat hairline box, the way the Fern site
      // does. Mermaid 12's default look is "neo", which adds a gradient
      // border and a drop shadow.
      look: "classic",
      layout: "dagre",
      flowchart: { htmlLabels: true, curve: "basis", useMaxWidth: true },
    });

    blocks.forEach(function (block, index) {
      var source = block.textContent;
      if (!source || !source.trim()) return;
      var id = "mermaid-preview-" + index;
      try {
        window.mermaid
          .render(id, source)
          .then(function (result) {
            block.innerHTML = result.svg;
            block.classList.add("mermaid-rendered");
          })
          .catch(function (error) {
            block.classList.add("mermaid-failed");
            block.setAttribute("title", String(error && error.message ? error.message : error));
          });
      } catch (error) {
        block.classList.add("mermaid-failed");
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", renderDiagrams);
  } else {
    renderDiagrams();
  }
})();
