/*
 * Draw the diagrams the way the Fern site draws them.
 *
 * The Fern site draws its diagrams with Mermaid 11, whose default layout
 * is Dagre with a smooth bezier curve. Mermaid 12 changed the default
 * layout to ELK, and ELK draws its own rounded corners: the `curve`
 * setting is ignored under ELK, so `curve: "step"` and `curve: "basis"`
 * makes no difference at all. The result is that the same diagram
 * source comes out two different ways.
 *
 * The articles carry the layout and the curve in their init directive,
 * which has the highest precedence and always wins. That is the main
 * mechanism, and the directive is written with single quotation marks
 * so that it survives the trip through a hosting platform.
 *
 * This script is the second line of defence, and it is needed because a
 * hosting platform may not pass the directive on at all. Documentation.AI
 * renders Mermaid in the browser, and a platform that puts the page
 * into a JSON string has to escape the quotation marks in the
 * directive. A directive that arrives broken is thrown away by Mermaid
 * without a word, and the diagram falls back to Mermaid 12's default,
 * ELK, and comes out with rounded corners and a narrow, sprawling
 * layout.
 *
 * So this script does two things:
 *
 *   1. it configures Mermaid with the layout and the curve, which is
 *      the site-level setting the platform's own initialisation does not
 *      undo once we re-render;
 *   2. it re-renders the diagrams, which is what actually puts the
 *      configuration to work. Configuring Mermaid after the platform
 *      has already drawn the SVG changes nothing on its own -- the
 *      drawn diagram has to be replaced.
 *
 * Both together mean the diagram is drawn the same way whether the
 * platform honours the directive or drops it, and whether it initialises
 * Mermaid before or after this script runs.
 */

(function () {
  "use strict";

  if (typeof window === "undefined") return;

  /* The settings the Fern site draws with. */
  var CONFIG = {
    theme: "base",
    securityLevel: "loose",
    fontFamily: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
    /*
     * Mermaid measures the label text and reserves a box for it. A
     * different size or line height here makes the text taller than
     * that box and the overflow is clipped.
     */
    fontSize: 16,
    /*
     * The classic look draws a flat hairline box. Mermaid 12's default
     * look is "neo", which draws a gradient border and a drop shadow,
     * and the Fern site has neither.
     */
    look: "classic",
    /*
     * Dagre with a smooth curve is what the Fern site draws. ELK,
     * which Mermaid 12 prefers, rounds its corners and ignores the
     * curve setting, so the two platforms disagree.
     */
    layout: "dagre",
    flowchart: {
      htmlLabels: true,
      curve: "basis",
      useMaxWidth: true,
    },
  };

  var rendered = false;

  /*
   * Where the source of a diagram is kept, so that it survives a
   * platform that replaces the code block with its own drawing.
   */
  var SOURCE_ATTRIBUTE = "data-tb-mermaid-source";

  /*
   * The source of every diagram in the page, kept here so that it
   * survives a platform that replaces the code block with its own
   * drawing.
   *
   * The list is in the order the diagrams appear in the page, so a
   * drawing can be matched to the SVG that replaced it.
   */
  var sources = [];

  /*
   * Copy the source of every diagram in the page, before the platform
   * has a chance to draw them and take the source out of the DOM.
   *
   * This script is loaded after the page has loaded, so the platform may
   * already have drawn the diagrams. Where it has, the source is still
   * in the element, so it is read back from there. Where it has not,
   * the source is taken straight from the code block.
   */
  function captureSources() {
    try {
      var blocks = document.querySelectorAll(".mermaid");
      for (var i = 0; i < blocks.length; i++) {
        var block = blocks[i];
        if (block.getAttribute(SOURCE_ATTRIBUTE)) continue;
        var source = sourceOf(block);
        if (source) {
          block.setAttribute(SOURCE_ATTRIBUTE, source);
          if (sources.indexOf(source) === -1) {
            sources.push(source);
          }
        }
      }
    } catch (error) {
      /* No diagrams in the page, or the page is not ready. */
    }
  }

  /*
   * Watch Mermaid draw.
   *
   * A hosting platform may swap the code block for the drawing, which
   * takes the source out of the page. The source is still handed to
   * Mermaid, though, so it is caught here and kept. That way the
   * diagram can be drawn again with the settings above even after the
   * platform has taken the source away.
   */
  function watchRenders() {
    var mermaid = window.mermaid;
    if (!mermaid || typeof mermaid.render !== "function") return;
    if (mermaid.__tbWatched) return;

    var original = mermaid.render;
    mermaid.render = function (id, text, container) {
      try {
        if (typeof text === "string" && text && sources.indexOf(text) === -1) {
          sources.push(text);
        }
      } catch (error) {
        /* Keep the platform's own drawing. */
      }
      return original.apply(this, arguments);
    };
    mermaid.__tbWatched = true;
  }

  function apply() {
    if (typeof window.mermaid === "undefined") return;
    if (typeof window.mermaid.initialize !== "function") return;

    watchRenders();

    try {
      /*
       * startOnLoad stays off: the platform renders the diagrams
       * itself, and turning it on would draw every diagram a second
       * time.
       */
      var settings = {};
      for (var key in CONFIG) {
        if (Object.prototype.hasOwnProperty.call(CONFIG, key)) {
          settings[key] = CONFIG[key];
        }
      }
      settings.startOnLoad = false;
      window.mermaid.initialize(settings);
    } catch (error) {
      /* A runtime without the Dagre renderer keeps the default one. */
    }

    captureSources();
    redraw();
  }

  /*
   * Draw the diagrams again with the configuration above.
   *
   * The platform has usually drawn them already, by the time this runs.
   * A drawn diagram is an SVG in the page; changing the configuration
   * does not change that SVG. So the diagrams are drawn again, and the
   * new SVG replaces the old one.
   *
   * Three details matter here, and they come from the different shapes a
   * platform can leave a diagram in:
   *
   *   - Mermaid marks a diagram it has drawn with a "data-processed"
   *     attribute, and run() skips any element that carries it. The
   *     marker is removed first, so the diagram is drawn again.
   *
   *   - Mermaid replaces the element's content with the SVG, but keeps
   *     the source in the element's text. A diagram that has been drawn
   *     in place is therefore redrawn from that source.
   *
   *   - A platform may instead swap the whole element for the SVG, in
   *     which case the source is gone from the page. The source is
   *     therefore copied aside before the platform can draw, and the
   *     copy is what the diagram is drawn from.
   *
   * If neither is available the diagram is left exactly as the platform
   * drew it. A diagram that cannot be redrawn must not be left empty.
   */
  function redraw() {
    if (typeof window.mermaid.render !== "function") return;

    var blocks = document.querySelectorAll(".mermaid");

    for (var i = 0; i < blocks.length; i++) {
      var block = blocks[i];

      // The source, from the element itself or from the copy taken
      // before the platform drew the diagram.
      var source = block.getAttribute(SOURCE_ATTRIBUTE);
      if (!source) {
        source = sourceOf(block);
      }
      if (!source) continue;

      draw(source, block.querySelector("svg"), block);
    }

    /*
     * A platform may replace the code block with its own drawing, which
     * leaves no ".mermaid" element behind. The diagrams it drew are
     * still in the page, so they are matched to the sources kept here
     * and drawn again.
     *
     * A Mermaid drawing is told apart from the page's other drawings by
     * the class it carries and by the nodes and edges inside it.
     */
    var drawings = document.querySelectorAll("svg.flowchart, svg.mermaid, svg[data-mermaid]");
    for (var j = 0; j < drawings.length; j++) {
      var drawing = drawings[j];
      if (drawing.getAttribute("data-tb-redrawn")) continue;
      if (drawing.parentNode && drawing.parentNode.getAttribute &&
          drawing.parentNode.getAttribute("data-tb-redrawn")) {
        continue;
      }
      var candidate = matchSource(drawing);
      if (!candidate) continue;
      var redrawn = draw(candidate, drawing, drawing.parentNode);
      if (redrawn) {
        drawing.setAttribute("data-tb-redrawn", "true");
      }
    }
  }

  /*
   * Draw a diagram from its source, and put it in the page.
   *
   * The drawing that is being replaced is kept until the new one is
   * ready, so a diagram that cannot be drawn is never left empty.
   */
  function draw(source, previous, parent) {
    var drawing = window.mermaid.render(
      "tb-diagram-" + Math.floor(Math.random() * 100000),
      source
    );

    if (!drawing || typeof drawing.then !== "function") return false;

    drawing
      .then(function (result) {
        if (!result || !result.svg || !parent) return;
        var element = makeSvg(result.svg);
        if (!element) return;
        element.setAttribute("data-tb-redrawn", "true");
        if (previous && previous.parentNode) {
          previous.parentNode.replaceChild(element, previous);
        } else if (parent.appendChild) {
          parent.appendChild(element);
        }
      })
      .catch(function () {
        /* The platform's own diagram stays. */
      });

    return true;
  }

  /*
   * Find the source of a diagram the platform drew.
   *
   * The drawn diagram holds its own text, so the source is the text in
   * the drawing without the labels, which is not reliable. The sources
   * kept while the page was loading are matched on their node names
   * instead, which a drawing does hold.
   */
  function matchSource(drawing) {
    var ids = nodeIds(drawing);
    if (!ids.length) return null;

    /*
     * A drawing names its nodes after the diagram, and the source
     * declares the same names. So the drawing is matched to the source
     * it was drawn from, by looking for those names in the source.
     */
    for (var i = 0; i < sources.length; i++) {
      var source = sources[i];
      if (!source) continue;
      var found = true;
      for (var j = 0; j < ids.length; j++) {
        if (!hasNode(source, ids[j])) {
          found = false;
          break;
        }
      }
      if (found) return source;
    }
    return null;
  }

  /*
   * The names the nodes in a drawing were given in the diagram.
   *
   * Mermaid names a node's element after the node: "flowchart-A-0"
   * holds the node "A". A group is named after its identifier:
   * "g-user_layer" holds the group "user_layer". The names are read
   * from the drawing rather than from its labels, because a label may
   * run over several lines and the drawing joins the lines together.
   */
  function nodeIds(drawing) {
    try {
      var ids = [];
      var nodes = drawing.querySelectorAll("g.node[id], g.cluster[id]");
      for (var i = 0; i < nodes.length; i++) {
        var id = nodes[i].id || "";
        var match = id.match(/flowchart-([A-Za-z0-9_]+)-\d+$/);
        if (match) {
          ids.push(match[1]);
          continue;
        }
        match = id.match(/^g-(.+)$/);
        if (match) ids.push(match[1]);
      }
      return ids;
    } catch (error) {
      return [];
    }
  }

  /*
   * Whether the diagram declares a node under a given name.
   *
   * A node is written as the name followed by a bracket of some kind,
   * which is what tells it apart from the words in a label.
   */
  function hasNode(source, name) {
    var escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp("(^|[\\s>])" + escaped + "\\s*[\\(\\[\\{]").test(source);
  }

  /*
   * The source of a diagram, as it stands in the element.
   *
   * Mermaid puts the SVG inside the element and leaves the source
   * around it, so the source is what is in the element that is not the
   * SVG.
   */
  function sourceOf(block) {
    try {
      var clone = block.cloneNode(true);
      var drawings = clone.querySelectorAll("svg");
      for (var i = 0; i < drawings.length; i++) {
        drawings[i].parentNode.removeChild(drawings[i]);
      }
      var text = clone.textContent || "";
      text = text.trim();
      return text || null;
    } catch (error) {
      return null;
    }
  }

  /*
   * Turn a rendered SVG string into an element the page can hold.
   */
  function makeSvg(svg) {
    var holder = document.createElement("div");
    holder.innerHTML = svg;
    return holder.firstChild;
  }

  /*
   * The platform renders the code block and then hands it to Mermaid,
   * so the layout has to be in place before the first render and again
   * after the page has settled.
   */
  function schedule() {
    captureSources();
    apply();
    window.setTimeout(apply, 250);
    window.setTimeout(apply, 1000);
    window.setTimeout(apply, 2500);
    window.setTimeout(apply, 5000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", schedule);
  } else {
    schedule();
  }

  /*
   * The platform may load Mermaid after this script, and it may draw
   * the diagrams at any point, so the page is watched: the source of
   * every diagram is copied as soon as it appears, and the diagrams are
   * drawn again once Mermaid is there.
   */
  if (typeof window.MutationObserver === "function") {
    try {
      var watcher = new window.MutationObserver(function () {
        captureSources();
        if (typeof window.mermaid !== "undefined" && !rendered) {
          rendered = true;
          window.setTimeout(apply, 100);
        }
      });
      watcher.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
    } catch (error) {
      /* Watching for the library is a bonus, not a requirement. */
    }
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
