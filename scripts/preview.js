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

    // Match the platform defaults: the ELK layout engine, the Fern palette
    // and a readable base font. The diagrams carry the same theme in their
    // init directive, so this only covers the parts that are set here.
    window.mermaid.initialize({
      startOnLoad: false,
      theme: "base",
      securityLevel: "loose",
      fontFamily: 'Inter, "Plus Jakarta Sans", system-ui, sans-serif',
      themeVariables: {
        background: "#F7FDF9",
        primaryColor: "#E8F4EC",
        primaryTextColor: "#0F172A",
        primaryBorderColor: "#D3E8DA",
        secondaryColor: "#D3E8DA",
        tertiaryColor: "#F7FDF9",
        clusterBkg: "#E8F4EC",
        clusterBorder: "#D3E8DA",
        lineColor: "#8FA79A",
        titleColor: "#0F172A",
        edgeLabelBackground: "#F7FDF9",
      },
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
