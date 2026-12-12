"""Component-compatibility helpers.

The TechnoBureau articles are authored once, in the Documentation.AI /
Mintlify flavoured MDX dialect that both of those platforms understand.
Fern uses a different (but overlapping) component library. This module
rewrites the handful of components that differ so the same source can be
published on all three platforms.

Component map
-------------

Documentation.AI / Mintlify          Fern
------------------------------------  ----------------------------------
<Callout kind="info">                <Callout intent="info">
<Callout kind="note">                <Callout intent="note">
<Callout kind="tip">                 <Callout intent="tip">
<Callout kind="alert">               <Callout intent="warning">
<Callout kind="danger">              <Callout intent="error">
<Callout kind="success">             <Callout intent="success">
<Columns cols="2">                   <CardGroup cols={2}>
<CodeGroup tabs={["a","b"]}>         <CodeBlocks>
<ParamField name="x">               <ParamField path="x">
<ParamField param-type="string">    <ParamField type="string">
<Expandable title="...">            <Accordion title="...">
<ExpandableGroup>                   <AccordionGroup>
<Card title icon href>               <Card title icon href>   (same)
<Steps> / <Step> / <Tabs> / <Tab>   (same)

Both platforms accept plain Markdown for headings, lists, tables, links,
fenced code blocks and Mermaid diagrams, so those need no translation.

Why the Documentation.AI dialect?
---------------------------------

Documentation.AI and Mintlify are the two platforms that read the article
files directly, so the shared dialect has to satisfy both. Their component
sets overlap almost completely. Fern is the odd one out and gets the
generated tree in ``fern/docs/guides/``.
"""

from __future__ import annotations

import re
from typing import Dict

# Mintlify/Documentation.AI callout kind -> Fern callout intent.
CALLOUT_INTENTS: Dict[str, str] = {
    "info": "info",
    "note": "note",
    "tip": "tip",
    "success": "success",
    "check": "check",
    "alert": "warning",
    "warning": "warning",
    "danger": "error",
    "error": "error",
}

# Lucide icon names used by the articles -> Font Awesome equivalents that
# Fern accepts in its `icon` prop. Unmapped names fall back to a neutral icon.
LUCIDE_TO_FONT_AWESOME: Dict[str, str] = {
    "layers": "layer-group",
    "layers-3": "layer-group",
    "cloudy": "cloud",
    "cloud": "cloud",
    "terminal": "terminal",
    "rocket": "rocket",
    "sparkles": "wand-magic-sparkles",
    "code-xml": "code",
    "code": "code",
    "server": "server",
    "cpu": "microchip",
    "database": "database",
    "network": "network-wired",
    "shield-check": "shield-halved",
    "workflow": "diagram-project",
    "boxes": "boxes-stacked",
    "book-open": "book-open",
    "monitor": "display",
    "refresh-cw": "rotate",
    "move": "arrows-left-right",
    "zap": "bolt",
    "settings": "gear",
    "pen-to-square": "pen",
    "file-lines": "file-lines",
    "sitemap": "sitemap",
    "palette": "palette",
    "headset": "headset",
    "house": "house",
    "home": "house",
    "puzzle": "puzzle-piece",
    "book": "book",
    "grip": "grip",
    "square-terminal": "square-terminal",
    "play": "play",
    "download": "download",
    "key": "key",
    "clock": "clock",
    "circle-check": "circle-check",
    "activity": "activity",
    "box": "box",
    "check": "check",
    "circle": "circle",
    "edit": "pen-to-square",
    "eye": "eye",
    "file": "file",
    "file-text": "file-lines",
    "folder": "folder",
    "git-branch": "code-branch",
    "git-commit": "code-commit",
    "globe": "globe",
    "grid": "grip",
    "link": "link",
    "mail": "envelope",
    "message-circle": "comment",
    "message-square": "comment-dots",
    "minus": "minus",
    "package": "box",
    "send": "paper-plane",
    "share-2": "share-nodes",
    "shield": "shield",
    "star": "star",
    "trash": "trash",
    "trending-up": "arrow-trend-up",
    "user-plus": "user-plus",
    "users": "users",
}

DEFAULT_CARD_ICON = "circle-info"

# Attributes that exist on the Mintlify component but not on the Fern one.
# They are stripped rather than translated because the visual result is
# equivalent (Fern derives the layout from its own component defaults).
CALLOUT_DROP_ATTRS = ("collapsed", "show-lines", "default-open")

# Mintlify's ParamField names the data type `param-type`; Fern calls it `type`.
# `title-type` only affects Mintlify's heading rendering and has no Fern
# equivalent, so it is dropped.
PARAMFIELD_ATTR_MAP = {"param-type": "type"}
PARAMFIELD_DROP_ATTRS = ("title-type",)


def _replace_callout(match: re.Match) -> str:
    """<Callout kind="tip"> -> <Callout intent="tip">."""
    attrs = match.group(1)
    kind_match = re.search(r'\bkind\s*=\s*["\']([a-zA-Z]+)["\']', attrs)
    intent = CALLOUT_INTENTS.get((kind_match.group(1) if kind_match else "info").lower(), "info")
    for attr in CALLOUT_DROP_ATTRS:
        attrs = re.sub(rf"\s+{attr}\s*=\s*(?:\"[^\"]*\"|'[^']*'|\{{[^}}]*\}})", "", attrs)
    attrs = re.sub(r"\s+kind\s*=\s*(?:\"[^\"]*\"|'[^']*')", "", attrs)
    return f"<Callout intent=\"{intent}\"{attrs}>"


def _replace_codegroup(match: re.Match) -> str:
    """<CodeGroup tabs={["a","b"]}> -> <CodeBlocks>.

    The `tabs` attribute only carries the tab labels, and every code fence
    inside the group already repeats its own label, so the labels can be
    dropped without losing information.
    """
    return "<CodeBlocks>"


def _replace_paramfield(match: re.Match) -> str:
    """<ParamField name="x" ...> -> <ParamField path="x" ...>.

    Fern names the parameter ``path`` and expects the boolean flags as JSX
    expressions (``required={true}``) rather than strings
    (``required="true"``), so the flags are converted as well.
    """
    attrs = match.group(1)
    attrs = re.sub(r"\bname\s*=", "path=", attrs)
    for source_attr, target_attr in PARAMFIELD_ATTR_MAP.items():
        attrs = re.sub(rf"\b{source_attr}\s*=", f"{target_attr}=", attrs)
    for attr in PARAMFIELD_DROP_ATTRS:
        attrs = re.sub(rf"\s+{attr}\s*=\s*(?:\"[^\"]*\"|'[^']*'|\{{[^}}]*\}})", "", attrs)

    # String booleans -> JSX booleans, for the flags Fern understands.
    for flag in ("required", "deprecated"):
        attrs = re.sub(
            rf"\s+{flag}\s*=\s*(?:\"([^\"]*)\"|'([^']*)'|(true|false))",
            lambda m: f" {flag}={{{m.group(1) or m.group(2) or m.group(3)}}}",
            attrs,
        )
    return f"<ParamField{attrs}>"


def _replace_expandable(match: re.Match) -> str:
    """<Expandable title="..."> -> <Accordion title="...">.

    Documentation.AI and Mintlify spell the collapsible component
    ``Expandable``; Fern spells it ``Accordion``. Fern also expects the
    open-by-default flag as a JSX boolean rather than a string.
    """
    attrs = match.group(1)
    attrs = re.sub(
        r"\bdefault-open\s*=\s*(?:\"([^\"]*)\"|'([^']*)')",
        lambda m: f" defaultOpen={{{m.group(1) or m.group(2)}}}",
        attrs,
    )
    return f"<Accordion{attrs}>"


def _replace_card_icon(match: re.Match) -> str:
    """Rewrite a Lucide icon name in a Card's `icon` prop to Font Awesome."""
    icon = match.group(1)
    mapped = LUCIDE_TO_FONT_AWESOME.get(icon.lower())
    if mapped is None:
        mapped = DEFAULT_CARD_ICON
    return f'icon="{mapped}"'


def to_fern(mdx: str) -> str:
    """Translate a Documentation.AI / Mintlify MDX document into Fern MDX.

    The transformation is intentionally conservative: only the components that
    genuinely differ between the platforms are touched. Everything else --
    prose, headings, tables, links, code fences and Mermaid diagrams -- is
    left byte-for-byte identical so the platforms stay in sync.
    """
    text = mdx

    # --- Self-closing / opening tags -----------------------------------
    text = re.sub(r"<Callout\b([^>]*)>", _replace_callout, text)
    text = re.sub(r"<CodeGroup\b[^>]*>", _replace_codegroup, text)
    text = re.sub(r"<ParamField\b([^>]*)>", _replace_paramfield, text)
    text = re.sub(r"<Expandable\b([^>]*)>", _replace_expandable, text)

    # --- Closing tags ---------------------------------------------------
    text = text.replace("</CodeGroup>", "</CodeBlocks>")
    text = text.replace("</ExpandableGroup>", "</AccordionGroup>")
    text = text.replace("</Expandable>", "</Accordion>")
    text = text.replace("<ExpandableGroup>", "<AccordionGroup>")

    # --- Columns (card grid) --------------------------------------------
    text = re.sub(r'<Columns\s+cols\s*=\s*"(\d+)"\s*>', r"<CardGroup cols={\1}>", text)
    text = text.replace("</Columns>", "</CardGroup>")

    # --- Card icons -----------------------------------------------------
    text = re.sub(r'icon\s*=\s*"([a-z0-9\-]+)"', _replace_card_icon, text)

    return text

