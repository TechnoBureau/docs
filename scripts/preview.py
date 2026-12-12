#!/usr/bin/env python3
"""Build a local preview site that shows all three platform renderings.

The Fern CLI needs network access to bootstrap a preview, and Mintlify and
Documentation.AI are hosted services. This script renders a static preview
from the same source files each platform consumes, so the navigation,
typography, colours and components can be compared side by side without
publishing anything.

Three variants are produced:

``fern/``
    The Fern rendering: ``fern/docs.yml`` navigation, Fern components
    (``<Callout intent>``, ``<CardGroup>``, ``<Accordion>`` ...).
``mintlify/``
    The Mintlify rendering: ``docs.json`` navigation, Mintlify components
    (``<Callout kind>``, ``<Columns>``, ``<Expandable>`` ...).
``documentation-ai/``
    The Documentation.AI rendering: ``documentation.json`` navigation, the
    Atlas template styling.

Usage
-----
    python3 scripts/preview.py [--out .preview]
    python3 scripts/preview.py --serve --port 8000
"""

from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import sys
from pathlib import Path
from typing import Dict, List, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))

from lib import (  # noqa: E402
    BRAND,
    ROOT,
    SECTION_COPY,
    SECTION_TITLES,
    SECTIONS,
    parse_frontmatter,
    section_articles,
    split_frontmatter,
)
from lib.compat import to_fern  # noqa: E402

DEFAULT_OUT = ROOT / ".preview"

# ---------------------------------------------------------------------------
# A very small Markdown renderer
#
# The goal is a faithful-enough preview, not a full CommonMark implementation.
# It handles the constructs the TechnoBureau articles actually use: headings,
# paragraphs, lists, tables, fenced code blocks, blockquotes, links, images,
# inline code, bold/italic and Mermaid diagrams.
# ---------------------------------------------------------------------------

INLINE_CODE = re.compile(r"`([^`]+)`")
BOLD = re.compile(r"\*\*([^*]+)\*\*")
ITALIC = re.compile(r"(?<![*\w])\*([^*\n]+)\*(?!\*)")
LINK = re.compile(r"\[([^\]]+)\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
IMAGE = re.compile(r"!\[([^\]]*)\]\(([^)\s]+)\)")


def render_inline(text: str) -> str:
    """Render the inline Markdown constructs used by the articles."""
    placeholders: List[str] = []

    def stash(markup: str) -> str:
        placeholders.append(markup)
        return f"\x00{len(placeholders) - 1}\x00"

    def on_code(m: re.Match) -> str:
        return stash(f"<code>{html.escape(m.group(1))}</code>")

    def on_link(m: re.Match) -> str:
        label, href = m.group(1), m.group(2)
        # A link without an extension points at a sibling page; the Fern and
        # Mintlify sources omit the extension because the platform resolves
        # it, so the preview adds it back.
        if href and not href.startswith(("http://", "https://", "mailto:", "#")):
            if "." not in href.rsplit("/", 1)[-1]:
                href = href.rstrip("/") + ".html"
        return stash(f'<a href="{html.escape(href, quote=True)}">{render_inline(label)}</a>')

    def on_image(m: re.Match) -> str:
        alt, src = m.group(1), m.group(2)
        return stash(
            f'<img src="{html.escape(src, quote=True)}" alt="{html.escape(alt)}" '
            f'class="preview-image" />'
        )

    # Code spans, links and images are pulled out first so that their content
    # is not touched by the emphasis rules below.
    text = INLINE_CODE.sub(on_code, text)
    text = IMAGE.sub(on_image, text)
    text = LINK.sub(on_link, text)

    # Emphasis is applied to the remaining text, which is escaped afterwards.
    text = BOLD.sub(lambda m: "\x01b\x01" + m.group(1) + "\x01/b\x01", text)
    text = ITALIC.sub(lambda m: "\x01i\x01" + m.group(1) + "\x01/i\x01", text)

    result = html.escape(text)
    result = result.replace("\x01b\x01", "<strong>").replace("\x01/b\x01", "</strong>")
    result = result.replace("\x01i\x01", "<em>").replace("\x01/i\x01", "</em>")

    for index, markup in enumerate(placeholders):
        result = result.replace(f"\x00{index}\x00", markup)
    return result


#: Sentinel used to keep already-rendered HTML out of the Markdown pass.
RAW_OPEN = "\x01raw\x01"
RAW_CLOSE = "\x01/raw\x01"


def raw(markup: str) -> str:
    """Wrap already-rendered HTML so the Markdown pass leaves it alone."""
    return f"{RAW_OPEN}{markup}{RAW_CLOSE}"


def render_markdown(body: str) -> str:
    """Render a Markdown body into HTML."""
    lines = body.split("\n")
    out: List[str] = []
    index = 0
    in_list = False

    def close_list() -> None:
        nonlocal in_list
        if in_list:
            out.append("</ul>")
            in_list = False

    while index < len(lines):
        line = lines[index]
        stripped = line.strip()
        start_index = index

        # --- Mermaid ------------------------------------------------------
        if stripped == "```mermaid":
            close_list()
            index += 1
            diagram: List[str] = []
            while index < len(lines) and not lines[index].strip().startswith("```"):
                diagram.append(lines[index])
                index += 1
            index += 1
            # The diagram source is kept in a <pre class="mermaid"> block so
            # Mermaid.js can pick it up in the browser. The <noscript>
            # fallback keeps the source readable without JavaScript.
            source = html.escape("\n".join(diagram))
            out.append(
                '<div class="mermaid-block">'
                '<pre class="mermaid">' + source + "</pre>"
                "<noscript><pre class=\"mermaid-source\">" + source + "</pre></noscript>"
                "</div>"
            )
            continue

        # --- Fenced code block ------------------------------------------
        fence = re.match(r"^```(\w*)\s*(.*)$", stripped)
        if fence:
            close_list()
            language = fence.group(1) or "text"
            title = fence.group(2)
            index += 1
            code: List[str] = []
            while index < len(lines) and not lines[index].strip().startswith("```"):
                code.append(lines[index])
                index += 1
            index += 1
            title_html = f'<div class="code-title">{html.escape(title)}</div>' if title else ""
            code_html = html.escape("\n".join(code))
            out.append(
                f'<div class="code-block">{title_html}'
                f'<pre class="language-{html.escape(language)}"><code>{code_html}</code></pre></div>'
            )
            continue

        # --- Blank line ---------------------------------------------------
        if not stripped:
            close_list()
            index += 1
            continue

        # --- Heading ------------------------------------------------------
        heading = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        if heading:
            close_list()
            level = len(heading.group(1))
            text = render_inline(heading.group(2))
            anchor = re.sub(r"[^a-z0-9]+", "-", heading.group(2).lower()).strip("-")
            out.append(f'<h{level} id="{anchor}">{text}</h{level}>')
            index += 1
            continue

        # --- Horizontal rule ------------------------------------------------
        if re.match(r"^(-{3,}|\*{3,})$", stripped):
            close_list()
            out.append("<hr />")
            index += 1
            continue

        # --- Table ----------------------------------------------------------
        if stripped.startswith("|") and index + 1 < len(lines) and re.match(
            r"^\|[\s:|-]+\|$", lines[index + 1].strip()
        ):
            close_list()
            header = [c.strip() for c in stripped.strip("|").split("|")]
            index += 2
            rows: List[List[str]] = []
            while index < len(lines) and lines[index].strip().startswith("|"):
                cells = [c.strip() for c in lines[index].strip().strip("|").split("|")]
                rows.append(cells)
                index += 1
            head = "".join(f"<th>{render_inline(c)}</th>" for c in header)
            body_html = "".join(
                "<tr>" + "".join(f"<td>{render_inline(c)}</td>" for c in row) + "</tr>"
                for row in rows
            )
            out.append(f'<div class="table-wrap"><table><thead><tr>{head}</tr></thead><tbody>{body_html}</tbody></table></div>')
            continue

        # --- Blockquote ------------------------------------------------------
        if stripped.startswith(">"):
            close_list()
            quote: List[str] = []
            while index < len(lines) and lines[index].strip().startswith(">"):
                quote.append(lines[index].strip().lstrip(">").strip())
                index += 1
            out.append(f"<blockquote><p>{render_inline(' '.join(quote))}</p></blockquote>")
            continue

        # --- Unordered list ----------------------------------------------------
        bullet = re.match(r"^[-*+]\s+(.*)$", stripped)
        if bullet:
            if not in_list:
                out.append("<ul>")
                in_list = True
            out.append(f"<li>{render_inline(bullet.group(1))}</li>")
            index += 1
            continue

        # --- Ordered list --------------------------------------------------------
        ordered = re.match(r"^\d+[.)]\s+(.*)$", stripped)
        if ordered:
            if not in_list:
                out.append("<ol>")
                in_list = True
            out.append(f"<li>{render_inline(ordered.group(1))}</li>")
            index += 1
            continue

        # --- Raw HTML block (already-rendered component markup) --------------
        if stripped.startswith(RAW_OPEN):
            close_list()
            raw_lines: List[str] = []
            while index < len(lines):
                current = lines[index]
                raw_lines.append(current)
                index += 1
                if RAW_CLOSE in current:
                    break
            # Strip the sentinels, keeping the markup between them.
            joined = "\n".join(raw_lines)
            joined = joined.replace(RAW_OPEN, "", 1)
            joined = joined.replace(RAW_CLOSE, "", 1)
            out.append(joined)
            continue

        # --- Paragraph -----------------------------------------------------------
        close_list()
        paragraph: List[str] = []
        while index < len(lines):
            candidate = lines[index].strip()
            if (
                not candidate
                or candidate.startswith(("#", "```", "|", ">", "- ", "* ", "+ "))
                or re.match(r"^\d+[.)]\s", candidate)
                or candidate.startswith("<")
                or RAW_OPEN in candidate
            ):
                break
            paragraph.append(candidate)
            index += 1
        if paragraph:
            out.append(f"<p>{render_inline(' '.join(paragraph))}</p>")
        elif index == start_index:
            # Nothing matched and nothing was consumed -- skip the line so the
            # renderer can never spin on an unrecognised construct.
            index += 1

    close_list()
    return "\n".join(out)


# ---------------------------------------------------------------------------
# Component rendering
# ---------------------------------------------------------------------------

CALLOUT_LABELS = {
    "info": ("Note", "info"),
    "note": ("Note", "info"),
    "tip": ("Tip", "tip"),
    "success": ("Success", "success"),
    "check": ("Success", "success"),
    "alert": ("Warning", "warning"),
    "warning": ("Warning", "warning"),
    "danger": ("Danger", "danger"),
    "error": ("Danger", "danger"),
}


def _attrs(tag: str) -> Optional[re.Match]:
    return re.match(rf"<{tag}\b([^>]*?)/?>", tag or "")


def _attr_text(attrs: str, name: str) -> str:
    match = re.search(rf'\b{name}\s*=\s*"([^"]*)"', attrs)
    if match:
        return match.group(1)
    match = re.search(rf"\b{name}\s*=\s*\{{\s*'([^']*)'\s*\}}", attrs)
    if match:
        return match.group(1)
    match = re.search(rf"\b{name}\s*=\s*\{{\s*\"([^\"]*)\"\s*\}}", attrs)
    if match:
        return match.group(1)
    # A JSX expression that is not a quoted string -- for example the
    # numeric ``cols={3}`` that Fern uses.
    match = re.search(rf"\b{name}\s*=\s*\{{\s*([^'\"]+?)\s*\}}", attrs)
    if match:
        return "{" + match.group(1) + "}"
    return ""


def _attr_bool(attrs: str, name: str) -> bool:
    """Read a boolean attribute in either string or JSX form."""
    match = re.search(rf'\b{name}\s*=\s*"([^"]*)"', attrs)
    if match:
        return match.group(1).strip().lower() in ("true", "1", "yes")
    match = re.search(rf"\b{name}\s*=\s*\{{\s*(?:'([^']*)'|\"([^\"]*)\"|(true|false))\s*\}}", attrs)
    if match:
        return (match.group(1) or match.group(2) or match.group(3) or "").strip().lower() in (
            "true",
            "1",
            "yes",
        )
    return False


def _attr_int(attrs: str, name: str, default: int) -> int:
    value = _attr_text(attrs, name)
    # Fern spells numeric attributes as JSX expressions (``cols={3}``),
    # while the shared dialect uses a plain string (``cols="3"``).
    if value.startswith("{") and value.endswith("}"):
        value = value[1:-1].strip()
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _split_blocks(text: str, tag: str) -> List[tuple]:
    """Split *text* into ``(tag, attrs, inner)`` triples for a component.

    The tag name is matched exactly, so ``Expandable`` never matches
    ``ExpandableGroup``. Nested blocks of the same tag are handled by
    counting open and close tags.
    """
    pattern = re.compile(rf"<{tag}(\s[^>]*?)?(/?)>", re.DOTALL)
    blocks: List[tuple] = []
    position = 0
    while True:
        match = pattern.search(text, position)
        if not match:
            break
        attrs = match.group(1) or ""
        if match.group(2) == "/":
            blocks.append((tag, attrs, ""))
            position = match.end()
            continue

        # Walk forward counting nested open tags of the same name.
        depth = 1
        cursor = match.end()
        open_tag = re.compile(rf"<{tag}(\s[^>]*?)?(/?)>", re.DOTALL)
        close_tag = f"</{tag}>"
        while depth > 0:
            nxt_open = open_tag.search(text, cursor)
            nxt_close = text.find(close_tag, cursor)
            if nxt_close == -1:
                depth = 0
                inner = text[match.end():]
                cursor = len(text)
                break
            if nxt_open and nxt_open.start() < nxt_close:
                if nxt_open.group(2) != "/":
                    depth += 1
                cursor = nxt_open.end()
                continue
            depth -= 1
            inner_end = nxt_close
            cursor = nxt_close + len(close_tag)

        blocks.append((tag, attrs, text[match.end():inner_end]))
        position = cursor
    return blocks


def _render_code_blocks(inner: str) -> str:
    """Render the fenced code blocks inside a CodeGroup / CodeBlocks block."""
    parts = re.split(r"```", inner)
    blocks = []
    for part in parts:
        text = part.strip("\n")
        if not text.strip():
            continue
        first, _, rest = text.partition("\n")
        language = first.strip().split(" ")[0] if first.strip() and " " not in first.strip() else ""
        info = first.strip() if first.strip() and not re.match(r"^\w+$", first.strip()) else ""
        blocks.append(
            f'<div class="code-block">'
            f'<div class="code-title">{html.escape(info) or html.escape(language or "code")}</div>'
            f'<pre><code>{html.escape(rest)}</code></pre></div>'
        )
    return "".join(blocks)


def _replace_block(text: str, tag: str, renderer) -> str:
    """Replace every ``<tag>`` block in *text* using *renderer*.

    The replacement is done on exact source spans rather than by rebuilding
    the opening tag, so whitespace and attribute ordering never cause a
    mismatch.
    """
    pattern = re.compile(rf"<{tag}(\s[^>]*?)?(/?)>", re.DOTALL)
    close_tag = f"</{tag}>"
    out: List[str] = []
    position = 0

    while True:
        match = pattern.search(text, position)
        if not match:
            break
        attrs = match.group(1) or ""
        if match.group(2) == "/":
            out.append(text[position:match.end()])
            position = match.end()
            continue

        depth = 1
        cursor = match.end()
        inner_end = -1
        while depth > 0:
            nxt_open = pattern.search(text, cursor)
            nxt_close = text.find(close_tag, cursor)
            if nxt_close == -1:
                inner_end = len(text)
                cursor = len(text)
                break
            if nxt_open and nxt_open.start() < nxt_close:
                if nxt_open.group(2) != "/":
                    depth += 1
                cursor = nxt_open.end()
                continue
            depth -= 1
            inner_end = nxt_close
            cursor = nxt_close + len(close_tag)

        inner = text[match.end():inner_end]
        out.append(text[position:match.start()])
        out.append(renderer(attrs, inner))
        position = cursor

    out.append(text[position:])
    return "".join(out)


def _render_card(card_attrs: str, card_inner: str) -> str:
    title = _attr_text(card_attrs, "title")
    icon = _attr_text(card_attrs, "icon")
    href = _attr_text(card_attrs, "href")
    icon_html = (
        f'<span class="card-icon" aria-hidden="true">{html.escape(icon)}</span>' if icon else ""
    )
    title_html = f'<span class="card-title">{html.escape(title)}</span>' if title else ""
    body = render_markdown(card_inner)
    tag_open = (
        f'<a class="card" href="{html.escape(href, quote=True)}">' if href else '<div class="card">'
    )
    tag_close = "</a>" if href else "</div>"
    return (
        f'{tag_open}{icon_html}{title_html}'
        f'<div class="card-body">{body}</div>{tag_close}'
    )


def _render_card_group(attrs: str, inner: str, group_tag: str) -> str:
    cols = _attr_int(attrs, "cols", 2)
    cards = [_render_card(a, i) for _, a, i in _split_blocks(inner, "Card")]
    return raw(f'<div class="card-grid" style="--cols:{cols}">{"".join(cards)}</div>')


def _render_callout(attrs: str, inner: str, variant: str) -> str:
    if variant == "fern":
        intent = _attr_text(attrs, "intent") or "note"
    else:
        intent = _attr_text(attrs, "kind") or "info"
    label, kind = CALLOUT_LABELS.get(intent, ("Note", "info"))
    return raw(
        f'<div class="callout callout-{kind}">'
        f'<div class="callout-title">{label}</div>'
        f'<div class="callout-body">{render_markdown(inner)}</div></div>'
    )


def _render_accordion(attrs: str, inner: str) -> str:
    title = _attr_text(attrs, "title")
    return raw(
        f'<details class="accordion"><summary>{html.escape(title)}</summary>'
        f'<div class="accordion-body">{render_markdown(inner)}</div></details>'
    )


def _render_accordion_group(attrs: str, inner: str) -> str:
    return raw(f'<div class="accordion-group">{render_markdown(inner)}</div>')


def _render_code_group(attrs: str, inner: str) -> str:
    return raw(_render_code_blocks(inner))


def _render_steps(attrs: str, inner: str) -> str:
    items = []
    for _, step_attrs, step_inner in _split_blocks(inner, "Step"):
        title = _attr_text(step_attrs, "title")
        title_html = f'<div class="step-title">{html.escape(title)}</div>' if title else ""
        items.append(f'<li class="step">{title_html}{render_markdown(step_inner)}</li>')
    return raw(f'<ol class="steps">{"".join(items)}</ol>')


def _render_tabs(attrs: str, inner: str) -> str:
    buttons = []
    panels = []
    for index, (_, tab_attrs, tab_inner) in enumerate(_split_blocks(inner, "Tab")):
        title = _attr_text(tab_attrs, "title")
        buttons.append(
            f'<button class="tab-button{" active" if index == 0 else ""}" '
            f'onclick="showTab(this, {index})">{html.escape(title)}</button>'
        )
        panels.append(
            f'<div class="tab-panel{" active" if index == 0 else ""}">'
            f"{render_markdown(tab_inner)}</div>"
        )
    return raw(f'<div class="tabs">{"".join(buttons)}{"".join(panels)}</div>')


def _render_param_field(attrs: str, inner: str) -> str:
    name = _attr_text(attrs, "path") or _attr_text(attrs, "name")
    type_ = _attr_text(attrs, "type")
    badges = ""
    if _attr_bool(attrs, "required"):
        badges += '<span class="badge badge-required">required</span>'
    if _attr_bool(attrs, "deprecated"):
        badges += '<span class="badge badge-deprecated">deprecated</span>'
    return raw(
        f'<div class="param-field"><div class="param-head">'
        f'<code class="param-name">{html.escape(name)}</code>'
        f'<span class="param-type">{html.escape(type_)}</span>{badges}</div>'
        f'<div class="param-body">{render_markdown(inner)}</div></div>'
    )


def render_components(text: str, variant: str) -> str:
    """Replace the MDX components with their rendered HTML form.

    ``variant`` selects the platform, which decides how a callout is styled
    and which component names are recognised.
    """
    # --- Callout ----------------------------------------------------------
    text = _replace_block(
        text, "Callout", lambda attrs, inner: _render_callout(attrs, inner, variant)
    )

    # --- Accordion / AccordionGroup ---------------------------------------
    # The innermost blocks are replaced first so that a group renders its own
    # children before the group wrapper is built.
    text = _replace_block(text, "Accordion", _render_accordion)
    text = _replace_block(text, "Expandable", _render_accordion)
    text = _replace_block(text, "AccordionGroup", _render_accordion_group)
    text = _replace_block(text, "ExpandableGroup", _render_accordion_group)

    # --- Card grids ---------------------------------------------------------
    text = _replace_block(
        text, "CardGroup", lambda attrs, inner: _render_card_group(attrs, inner, "CardGroup")
    )
    text = _replace_block(
        text, "Columns", lambda attrs, inner: _render_card_group(attrs, inner, "Columns")
    )

    # --- Code groups ---------------------------------------------------------
    text = _replace_block(text, "CodeBlocks", _render_code_group)
    text = _replace_block(text, "CodeGroup", _render_code_group)

    # --- Steps / Tabs / ParamField (identical on every platform) -------------
    text = _replace_block(text, "Steps", _render_steps)
    text = _replace_block(text, "Tabs", _render_tabs)
    text = _replace_block(text, "ParamField", _render_param_field)

    return text


# ---------------------------------------------------------------------------
# Page assembly
# ---------------------------------------------------------------------------


def page_body(mdx: str, variant: str) -> str:
    """Render an MDX document (frontmatter included) into HTML."""
    _, body = split_frontmatter(mdx)
    body = render_components(body, variant)
    return render_markdown(body)


def page_meta(mdx: str) -> Dict[str, str]:
    meta = parse_frontmatter(mdx)
    return {
        "title": meta.get("title", "") or "",
        "description": meta.get("description", "") or "",
    }


def readme_mdx() -> str:
    path = ROOT / "README.mdx"
    return path.read_text(encoding="utf-8") if path.exists() else ""


#: The three platform variants and where each one reads its content from.
VARIANTS = {
    "fern": {
        "label": "Fern",
        "tagline": "fern/docs.yml  ·  fern/docs/**",
        "nav_source": "fern",
    },
    "mintlify": {
        "label": "Mintlify",
        "tagline": "docs.json  ·  root MDX",
        "nav_source": "mintlify",
    },
    "documentation-ai": {
        "label": "Documentation.AI",
        "tagline": "documentation.json  ·  root MDX",
        "nav_source": "documentation-ai",
    },
}


def build_navigation(variant: str) -> List[Dict]:
    """Build the sidebar for a variant, mirroring each platform's config."""
    if variant == "fern":
        # fern/docs.yml: tab -> section -> pages
        nav: List[Dict] = [
            {
                "title": "Get started",
                "pages": [
                    {"title": "Welcome", "href": "index.html"},
                    {"title": "Contributing to these docs", "href": "pages/contributing.html"},
                    {"title": "Support", "href": "pages/support.html"},
                ],
            }
        ]
        for section in SECTIONS:
            pages = [{"title": "Overview", "href": f"guides/{section}/index.html"}]
            for article in section_articles(section):
                meta = page_meta(article.read_text(encoding="utf-8"))
                pages.append(
                    {"title": meta["title"], "href": f"guides/{section}/{article.stem}.html"}
                )
            nav.append(
                {
                    "title": SECTION_TITLES[section],
                    "href": f"guides/{section}/index.html",
                    "pages": pages,
                }
            )
        return nav

    # Mintlify and Documentation.AI read the root MDX files.
    nav = [
        {
            "title": "Home",
            "pages": [{"title": "README", "href": "index.html"}],
        }
    ]
    for section in SECTIONS:
        pages = [{"title": "Overview", "href": f"{section}.html"}]
        for article in section_articles(section):
            meta = page_meta(article.read_text(encoding="utf-8"))
            pages.append({"title": meta["title"], "href": f"{section}/{article.stem}.html"})
        nav.append({"title": SECTION_TITLES[section], "href": f"{section}.html", "pages": pages})
    return nav


def page_for(variant: str, source_path: str) -> Optional[str]:
    """Return the MDX source for a preview page path, per variant."""
    if variant == "fern":
        candidate = ROOT / "fern" / "docs" / source_path
        return candidate.read_text(encoding="utf-8") if candidate.exists() else None

    # Mintlify / Documentation.AI read the repository-root MDX files.
    if source_path.endswith(".html"):
        stem = source_path[:-5]
        if stem == "index":
            return readme_mdx()
        if "/" in stem:
            section, _, name = stem.partition("/")
            candidate = ROOT / section / f"{name}.mdx"
            return candidate.read_text(encoding="utf-8") if candidate.exists() else None
        candidate = ROOT / f"{stem}.mdx"
        return candidate.read_text(encoding="utf-8") if candidate.exists() else None
    return None


def site_css(variant: str) -> str:
    """Return the stylesheet for a variant.

    Each variant gets the stylesheet the matching platform will load, so
    the preview shows the colours the published site will show. Mintlify
    and Documentation.AI share the custom CSS; Documentation.AI also loads
    the Fern theme stylesheet.
    """
    if variant == "fern":
        return (ROOT / "fern" / "styles" / "brand.css").read_text(encoding="utf-8")
    styles = [(ROOT / "styles" / "custom.css").read_text(encoding="utf-8")]
    if variant == "documentation-ai":
        styles.append((ROOT / "styles" / "fern-theme.css").read_text(encoding="utf-8"))
    return "\n".join(styles)


def page_html(variant: str, meta: Dict[str, str], content: str, nav_html: str, depth: int) -> str:
    """Wrap rendered content in the shared preview chrome."""
    prefix = "/"
    variant_info = VARIANTS[variant]
    title = meta.get("title") or "TechnoBureau"
    description = meta.get("description", "")
    # The platform stylesheet, so the preview shows the colours and the
    # surfaces the published site will show.
    platform_css = site_css(variant)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{html.escape(title)} — {variant_info['label']} preview</title>
<meta name="description" content="{html.escape(description, quote=True)}" />
<link rel="stylesheet" href="{prefix}assets/preview.css" />
<style>{platform_css}</style>
<script src="https://cdn.jsdelivr.net/npm/mermaid@12/dist/mermaid.min.js"></script>
</head>
<body class="variant-{variant}">
<header class="preview-bar">
  <div class="preview-bar-inner">
    <span class="preview-logo">TechnoBureau</span>
    <span class="preview-variant">{variant_info['label']}</span>
    <span class="preview-tagline">{variant_info['tagline']}</span>
    <nav class="preview-switch">
      {"".join(f'<a href="/{v}/index.html"{" class=current" if v == variant else ""}>{VARIANTS[v]["label"]}</a>' for v in VARIANTS)}
      <a href="/index.html">Compare</a>
    </nav>
  </div>
</header>
<div class="preview-shell">
  <aside class="preview-sidebar">
    <nav>{nav_html}</nav>
  </aside>
  <main class="preview-main">
    <article class="preview-article">
      {content}
    </article>
  </main>
</div>
<script src="{prefix}assets/preview.js"></script>
</body>
</html>
"""


def nav_html(nav: List[Dict], variant: str) -> str:
    """Render the sidebar navigation.

    The same markup is reused on every page, so the links are root-relative
    and include the variant prefix. That keeps them working from any
    directory depth.
    """
    parts = []
    for group in nav:
        if "pages" in group:
            items = "".join(
                f'<li><a href="/{variant}/{html.escape(page["href"], quote=True)}">'
                f'{html.escape(page["title"])}</a></li>'
                for page in group["pages"]
            )
            parts.append(
                f'<div class="nav-group"><div class="nav-group-title">{html.escape(group["title"])}</div>'
                f'<ul>{items}</ul></div>'
            )
        else:
            parts.append(
                f'<div class="nav-group"><div class="nav-group-title">'
                f'<a href="/{variant}/{html.escape(group["href"], quote=True)}">'
                f'{html.escape(group["title"])}</a>'
                f'</div></div>'
            )
    return "".join(parts)


def build_variant(variant: str, out_root: Path) -> int:
    """Render every page of one platform variant. Returns the page count."""
    variant_root = out_root / variant
    if variant_root.exists():
        shutil.rmtree(variant_root)
    variant_root.mkdir(parents=True, exist_ok=True)

    nav = build_navigation(variant)
    nav_markup = nav_html(nav, variant)

    # --- Collect the pages -------------------------------------------------
    pages: List[tuple] = []  # (output relative path, depth, mdx source)

    if variant == "fern":
        for source in sorted((ROOT / "fern" / "docs").rglob("*.mdx")):
            rel = source.relative_to(ROOT / "fern" / "docs")
            parts = list(rel.parts)
            if parts[-1] == "index.mdx":
                parts = parts[:-1]
                output = Path(*parts) / "index.html" if parts else Path("index.html")
            else:
                output = Path(*parts[:-1]) / (parts[-1][: -len(".mdx")] + ".html")
            depth = len(output.parts) - 1
            pages.append((output, depth, source.read_text(encoding="utf-8")))

        # Fern's landing page is configured with slug "/" in fern/docs.yml, so
        # the site root serves the welcome page.
        welcome = ROOT / "fern" / "docs" / "pages" / "welcome.mdx"
        if welcome.exists():
            pages.append(
                (Path("index.html"), 0, welcome.read_text(encoding="utf-8"))
            )
    else:
        # Home
        pages.append((Path("index.html"), 0, readme_mdx()))
        # Section landing pages
        for section in SECTIONS:
            landing = ROOT / f"{section}.mdx"
            if landing.exists():
                pages.append((Path(f"{section}.html"), 0, landing.read_text(encoding="utf-8")))
        # Articles
        for section in SECTIONS:
            for article in section_articles(section):
                pages.append(
                    (Path(section) / f"{article.stem}.html", 1, article.read_text(encoding="utf-8"))
                )

    for output, depth, mdx in pages:
        meta = page_meta(mdx)
        content = page_body(mdx, variant)
        target = variant_root / output
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(
            page_html(variant, meta, content, nav_markup, depth), encoding="utf-8"
        )

    return len(pages)


def copy_assets(out_root: Path) -> None:
    """Copy the static assets the preview needs."""
    assets = out_root / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(Path(__file__).resolve().parent / "preview.css", assets / "preview.css")
    shutil.copyfile(Path(__file__).resolve().parent / "preview.js", assets / "preview.js")


def build_compare_page(out_root: Path, counts: Dict[str, int]) -> None:
    """Render the landing page that compares the three variants."""
    cards = []
    for variant, info in VARIANTS.items():
        cards.append(
            f'<a class="compare-card" href="/{variant}/index.html">'
            f'<h2>{info["label"]}</h2>'
            f'<p class="compare-tagline">{info["tagline"]}</p>'
            f'<p class="compare-count">{counts.get(variant, 0)} pages rendered</p>'
            f'<span class="compare-cta">Open preview →</span></a>'
        )
    page = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>TechnoBureau docs — platform comparison</title>
<link rel="stylesheet" href="/assets/preview.css" />
</head>
<body class="variant-compare">
<main class="compare-main">
  <h1>One source of truth, three platforms</h1>
  <p class="compare-lede">
    Every page below is rendered from the same MDX files in this repository.
    Only the component dialect and the navigation differ, and the switcher in
    the top bar lets you move between them without leaving the preview.
  </p>
  <div class="compare-grid">{"".join(cards)}</div>
  <section class="compare-notes">
    <h2>What differs</h2>
    <ul>
      <li><strong>Content</strong> — identical. The articles at the repository root are the source of truth; <code>fern/docs/guides/**</code> is generated from them.</li>
      <li><strong>Components</strong> — translated at build time. <code>&lt;Callout kind="tip"&gt;</code> becomes <code>&lt;Callout intent="tip"&gt;</code>, <code>&lt;Columns&gt;</code> becomes <code>&lt;CardGroup&gt;</code>, <code>&lt;Expandable&gt;</code> becomes <code>&lt;Accordion&gt;</code>. The shared dialect is the one Documentation.AI and Mintlify both accept, since those two read the articles directly.</li>
      <li><strong>Navigation</strong> — each platform reads its own configuration: <code>fern/docs.yml</code>, <code>docs.json</code> and <code>documentation.json</code>.</li>
      <li><strong>Search &amp; AI</strong> — Fern generates <code>/llms.txt</code> and a Markdown twin per page; Documentation.AI serves its own AI assistant; Mintlify provides contextual copy and MCP actions.</li>
    </ul>
  </section>
</main>
</body>
</html>
"""
    (out_root / "index.html").write_text(page, encoding="utf-8")



def check_links(out_root: Path) -> List[str]:
    """Verify that every internal link in the preview resolves.

    Returns the list of broken links, relative to the output root.
    """
    import urllib.parse

    broken: List[str] = []
    for path in out_root.rglob("*.html"):
        page = path.read_text(encoding="utf-8")
        for match in re.finditer(r'(?:href|src)\s*=\s*"([^"]+)"', page):
            target = match.group(1)
            if target.startswith(("http://", "https://", "mailto:", "#", "data:")):
                continue
            target = urllib.parse.urlsplit(target).path
            if not target:
                continue
            resolved = (path.parent / target).resolve()
            try:
                resolved.relative_to(out_root.resolve())
            except ValueError:
                continue
            if not resolved.exists():
                broken.append(f"{path.relative_to(out_root)} -> {target}")
    return broken

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="Output directory")
    parser.add_argument("--serve", action="store_true", help="Serve the preview over HTTP")
    parser.add_argument("--port", type=int, default=8000, help="Port for --serve")
    args = parser.parse_args()

    out_root = Path(args.out).resolve()
    if out_root.exists():
        shutil.rmtree(out_root)
    out_root.mkdir(parents=True, exist_ok=True)

    counts: Dict[str, int] = {}
    for variant in VARIANTS:
        counts[variant] = build_variant(variant, out_root)
        print(f"[preview] {variant}: {counts[variant]} pages")

    copy_assets(out_root)
    build_compare_page(out_root, counts)

    broken = check_links(out_root)
    if broken:
        print(f"[preview] {len(broken)} broken link(s):")
        for link in broken[:20]:
            print(f"           {link}")
    else:
        print("[preview] all internal links resolve")

    print(f"[preview] output: {out_root}")

    if args.serve:
        import http.server
        import socketserver

        class Handler(http.server.SimpleHTTPRequestHandler):
            def __init__(self, *handler_args, **handler_kwargs):
                super().__init__(*handler_args, directory=str(out_root), **handler_kwargs)

            def log_message(self, *log_args):  # quieter output
                pass

        class Server(socketserver.TCPServer):
            # Let the port be reused straight away after a restart, so a
            # second preview does not have to wait out the old socket.
            allow_reuse_address = True

        with Server(("0.0.0.0", args.port), Handler) as httpd:
            print(f"[preview] serving on http://0.0.0.0:{args.port}")
            httpd.serve_forever()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

