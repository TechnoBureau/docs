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
