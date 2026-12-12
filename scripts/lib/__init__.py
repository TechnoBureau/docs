"""Shared helpers for the TechnoBureau documentation build.

The repository publishes the same articles to three documentation platforms:

* **Fern**          -- ``fern/docs.yml`` + ``fern/docs/**``
* **Mintlify**      -- ``docs.json`` + the MDX files at the repository root
* **Documentation.AI** -- ``documentation.json`` + the same MDX files

The MDX files at the repository root are the single source of truth. The
Fern tree and the platform configuration files are *generated* from them by
``scripts/sync.py`` so that content is never duplicated by hand.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Dict, List, Tuple

ROOT = Path(__file__).resolve().parent.parent.parent

# ---------------------------------------------------------------------------
# Sections
# ---------------------------------------------------------------------------

#: Ordered list of the documentation sections. The order drives the sidebar
#: order on every platform.
SECTIONS: List[str] = ["devops", "kubernetes", "linux", "career"]

#: Human readable section titles.
SECTION_TITLES: Dict[str, str] = {
    "devops": "DevOps Tutorials",
    "kubernetes": "Kubernetes Tutorials",
    "linux": "Linux Tutorials",
    "career": "Career Articles",
}

#: Section landing pages, relative to the repository root.
SECTION_INDEXES: Dict[str, str] = {
    "devops": "devops.mdx",
    "kubernetes": "kubernetes.mdx",
    "linux": "linux.mdx",
    "career": "career.mdx",
}

#: Short tab labels used by the platforms that group content by tab.
#: The full ``SECTION_TITLES`` wording ("... Tutorials") reads awkwardly in
#: a tab bar, so the tabs use these names instead.
SECTION_TABS: Dict[str, str] = {
    "devops": "DevOps",
    "kubernetes": "Kubernetes",
    "linux": "Linux",
    "career": "Career",
}

#: Icon names for the platform tab bars.
SECTION_ICONS: Dict[str, str] = {
    "devops": "fa-layer-group",
    "kubernetes": "fa-cloud",
    "linux": "fa-terminal",
    "career": "fa-briefcase",
}

#: Per-section copy used by the generated landing pages.
SECTION_COPY: Dict[str, Tuple[str, str]] = {
    "devops": (
        "Practical DevOps guides for infrastructure, delivery, and automation.",
        "This section brings together practical DevOps guides for building reliable "
        "software delivery workflows. Articles are sorted by published date, with "
        "updated date used when no publish date is available.",
    ),
    "kubernetes": (
        "Practical Kubernetes guides for learning, deploying, and operating clusters.",
        "This section collects practical Kubernetes guides for learning how clusters "
        "run and how workloads are managed in production. Articles are sorted by "
        "published date, with updated date used when no publish date is available.",
    ),
    "linux": (
        "Practical Linux guides for systems, tools, and everyday administration.",
        "This section brings together practical Linux guides for learning the command "
        "line, systems, networking, and everyday administration. Articles are sorted "
        "by published date, with updated date used when no publish date is available.",
    ),
    "career": (
        "Practical career guidance for engineers growing in tech.",
        "Explore practical career guidance for building skills and moving forward in "
        "technology, including interview preparation and professional development. "
        "Articles are sorted by published date, with updated date used when no publish "
        "date is available.",
    ),
}

#: Brand colours shared by all three platforms.
#:
#: The Fern shades are tuned so that the accent reaches the WCAG contrast
#: ratio against the page background (4.5:1 in light mode, 7:1 in dark
#: mode). Mintlify and Documentation.AI apply their own contrast handling.
BRAND = {
    "primary": "#16A34A",
    "light": "#07C983",
    "dark": "#15803D",
    # Fern accent shades, contrast-checked against the Fern backgrounds.
    "fern_accent_light": "#0D632D",
    "fern_accent_dark": "#3DB268",
    "fern_background_light": "#F7FDF9",
    "fern_background_dark": "#07130C",
    "fern_border_light": "#D3E8DA",
    "fern_border_dark": "#1E3A28",
}

#: The Fern palette, expressed as the theme colours that Mintlify and
#: Documentation.AI understand. The three platforms show the same articles,
#: so they show them in the same colours: an accent, a heading colour and a
#: body colour, each for the light and the dark mode.
#:
#: Fern's own values are the source of truth here. The light background is
#: a very pale green rather than pure white, which is what makes the Fern
#: site read as a green-branded site at a glance.
SHARED_THEME = {
    "light": {
        "brand": "#0D632D",
        "heading": "#0F172A",
        "text": "#334155",
        "background": "#F7FDF9",
    },
    "dark": {
        "brand": "#3DB268",
        "heading": "#F1F5F9",
        "text": "#CBD5E1",
        "background": "#07130C",
    },
}

#: The colours Fern uses inside a diagram, measured from the Fern site.
#:
#: These are the values a reader sees on the Fern reference site, so a
#: diagram has to use the same ones on the other two platforms. The
#: diagram palette is a cool blue-grey, not the green of the site chrome:
#: the page is a very pale mint, the cluster has no fill of its own, the
#: nodes are white, the boxes are outlined in a pale blue-grey, and the
#: arrows are a darker slate.
DIAGRAM_THEME = {
    "light": {
        "page": "#F9FEFA",
        "node": "#FFFFFF",
        "border": "#CDD5E0",
        "text": "#1F2939",
        "edge": "#67738A",
        "label_bg": "#FFFFFF",
    },
    "dark": {
        "page": "#0B1220",
        "node": "#111A2B",
        "border": "#2B3A50",
        "text": "#E2E8F0",
        "edge": "#94A3B8",
        "label_bg": "#111A2B",
    },
}


# ---------------------------------------------------------------------------
# Frontmatter
# ---------------------------------------------------------------------------

_FRONTMATTER_RE = re.compile(r"^---\s*\n(.*?)\n---(?:\s*\n|$)", re.DOTALL)


def split_frontmatter(text: str) -> Tuple[str, str]:
    """Split an MDX document into its YAML frontmatter and its body.

    Returns ``("", text)`` when the document has no frontmatter block.
    """
    match = _FRONTMATTER_RE.match(text)
    if not match:
        return "", text
    return match.group(1), text[match.end():]


_BLOCK_SCALAR_RE = re.compile(r"^([|>][+-]?)([0-9]*)$")


def _parse_block_scalar(lines: List[str], header: str) -> str:
    """Join the lines of a YAML block scalar into a single string.

    ``>`` folds the lines into one paragraph and ``|`` keeps the line
    breaks. A trailing ``-`` strips the final newline, a trailing ``+``
    keeps it. The indentation of the first line sets the block's margin,
    and the blank lines inside the block become newlines.
    """
    folded = header.startswith(">")
    strip = header.endswith("-")
    keep = header.endswith("+")

    # The block's own indentation is the indentation of its first
    # non-empty line.
    margin: int | None = None
    for line in lines:
        if not line.strip():
            continue
        indent = len(line) - len(line.lstrip())
        if margin is None or indent < margin:
            margin = indent
    if margin is None:
        margin = 0

    stripped = [line[margin:] if line.strip() else "" for line in lines]

    if folded:
        # Folded scalars join consecutive non-empty lines with a space,
        # and a blank line becomes a newline.
        paragraphs: List[str] = []
        current: List[str] = []
        for line in stripped:
            if line.strip():
                current.append(line.strip())
            elif current:
                paragraphs.append(" ".join(current))
                current = []
        if current:
            paragraphs.append(" ".join(current))
        value = "\n".join(paragraphs)
    else:
        while stripped and not stripped[-1].strip():
            stripped.pop()
        value = "\n".join(stripped)

    if strip:
        value = value.rstrip("\n")
    elif keep:
        value = value + "\n"
    else:
        value = value.rstrip("\n")
    return value


def parse_frontmatter(text: str) -> Dict[str, object]:
    """Parse the small subset of YAML frontmatter the articles use.

    The articles only ever use scalar values (strings, numbers, booleans),
    simple block sequences and block scalars, so a full YAML dependency is
    not required. List values are returned as ``list[str]``.
    """
    raw, _ = split_frontmatter(text)
    if not raw:
        return {}

    data: Dict[str, object] = {}
    current_key: str | None = None
    lines = raw.splitlines()
    index = 0
    while index < len(lines):
        line = lines[index]
        index += 1
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        list_item = re.match(r"^\s*-\s+(.*)$", line)
        if list_item and current_key is not None:
            value = list_item.group(1).strip().strip("'\"")
            existing = data.get(current_key)
            if isinstance(existing, list):
                existing.append(value)
            elif existing in (None, ""):
                data[current_key] = [value]
            else:
                data[current_key] = [str(existing), value]
            continue
        key_value = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", line)
        if not key_value:
            continue
        key, value = key_value.group(1), key_value.group(2).strip()
        block = _BLOCK_SCALAR_RE.match(value)
        if block:
            # A block scalar owns every line that follows it, until the
            # next key or the end of the frontmatter.
            block_lines: List[str] = []
            while index < len(lines):
                following = lines[index]
                if following.strip() and not following.startswith((" ", "\t")):
                    break
                block_lines.append(following)
                index += 1
            data[key] = _parse_block_scalar(block_lines, block.group(1))
            current_key = None
            continue
        current_key = key
        if value == "":
            data[key] = []
        else:
            data[key] = value.strip("'\"")
    return data


def frontmatter_value(text: str, key: str, default: str = "") -> str:
    """Return a single frontmatter value, or ``default`` when it is absent."""
    value = parse_frontmatter(text).get(key, default)
    if isinstance(value, list):
        return ", ".join(str(item) for item in value)
    return str(value)


def build_frontmatter(fields: List[Tuple[str, object]]) -> str:
    """Render an ordered list of ``(key, value)`` pairs as a YAML block.

    Nested mappings are emitted in *block* style rather than flow style
    (``{ a: b }``). MDX evaluates frontmatter values as JavaScript
    expressions, and a flow mapping is not valid JavaScript -- so a block
    mapping is what keeps the generated pages compiling.
    """
    lines = ["---"]
    for key, value in fields:
        if value is None or value == "":
            continue
        if isinstance(value, bool):
            lines.append(f"{key}: {'true' if value else 'false'}")
        elif isinstance(value, (int, float)):
            lines.append(f"{key}: {value}")
        elif isinstance(value, dict):
            if not value:
                continue
            lines.append(f"{key}:")
            for sub_key, sub_value in value.items():
                lines.append(f"  {sub_key}: {yaml_scalar(sub_value)}")
        else:
            lines.append(f"{key}: {yaml_scalar(value)}")
    lines.append("---")
    return "\n".join(lines)


def yaml_scalar(value: object) -> str:
    """Render a single YAML scalar, quoting it when necessary."""
    text = str(value)
    # Quote anything that YAML would otherwise reinterpret.
    if text == "" or re.search(r'[:#\[\]{}",\'|>&*!%@`]|^\s|\s$', text):
        return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'
    return text


def title_to_slug(title: str) -> str:
    """Convert a page title into a URL-safe slug."""
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", title).strip("-").lower()
    return slug or "page"


def section_articles(section: str) -> List[Path]:
    """Return the article MDX files of a section, sorted by filename."""
    folder = ROOT / section
    if not folder.is_dir():
        return []
    return sorted(p for p in folder.glob("*.mdx") if p.is_file())
