#!/usr/bin/env python3
"""Sync the shared article content into every documentation platform.

The MDX files at the repository root are the single source of truth. This
script reads them and writes the generated artefacts that each platform
needs:

* ``fern/docs/guides/<section>/*.mdx``  -- Fern-native pages, with the
  Mintlify / Documentation.AI component dialect translated to Fern's.
* ``fern/docs.yml``                     -- Fern navigation, theme and branding.
* ``docs.json``                         -- Mintlify configuration.
* ``documentation.json``                -- Documentation.AI configuration.

Nothing is duplicated by hand: edit an article at the repository root, run
this script, and every platform picks the change up.

Usage
-----
    python3 scripts/sync.py            # write generated files
    python3 scripts/sync.py --check    # fail if generated files are stale
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Dict, List

sys.path.insert(0, str(Path(__file__).resolve().parent))

from lib import (  # noqa: E402
    BRAND,
    ROOT,
    SECTION_COPY,
    SECTION_ICONS,
    SECTION_INDEXES,
    SECTION_TABS,
    SECTION_TITLES,
    SECTIONS,
    SHARED_THEME,
    build_frontmatter,
    frontmatter_value,
    parse_frontmatter,
    section_articles,
    split_frontmatter,
    title_to_slug,
)
from lib.compat import to_fern  # noqa: E402

FERN_DIR = ROOT / "fern"
FERN_DOCS = FERN_DIR / "docs"
FERN_GUIDES = FERN_DOCS / "guides"

#: Files in the Fern tree that are authored by hand and must never be
#: overwritten by the generator.
FERN_MANAGED_PREFIX = FERN_GUIDES


def log(message: str) -> None:
    print(f"[sync] {message}")


# ---------------------------------------------------------------------------
# Fern pages
# ---------------------------------------------------------------------------


def fern_page_frontmatter(text: str, slug: str) -> str:
    """Build Fern frontmatter from the shared article frontmatter.

    Fern understands ``title``, ``description``, ``subtitle``, ``slug`` and
    ``keywords``. The article metadata that Fern has no dedicated field for
    (``author`` and ``date``) is kept in a ``fern-metadata`` mapping inside
    the frontmatter so no information is lost in translation.
    """
    meta = parse_frontmatter(text)
    fields: List = [("title", meta.get("title", "")), ("description", meta.get("description", ""))]

    keywords = meta.get("keywords", [])
    if isinstance(keywords, list):
        keywords = ", ".join(str(item) for item in keywords)
    if keywords:
        fields.append(("keywords", str(keywords)))

    fields.append(("slug", slug))

    author = meta.get("author", "")
    date = meta.get("date", "")
    if author or date:
        details = {}
        if author:
            details["author"] = author
        if date:
            details["date"] = date
        fields.append(("fern-metadata", details))

    return build_frontmatter(fields)


def fern_section_index(section: str) -> str:
    """Render the Fern landing page for a section.

    The page lists every article in the section so that readers -- and AI
    agents reading the Markdown twin -- can discover the content without
    relying on client-side scripting.
    """
    title = SECTION_TITLES[section]
    description, intro = SECTION_COPY[section]

    lines = [
        build_frontmatter(
            [
                ("title", title),
                ("description", description),
                ("slug", section),
            ]
        ),
        "",
        intro,
        "",
        "## Articles",
        "",
    ]

    for article in section_articles(section):
        text = article.read_text(encoding="utf-8")
        meta = parse_frontmatter(text)
        name = meta.get("title") or article.stem.replace("_", " ").replace("-", " ").title()
        summary = meta.get("description", "")
        # The index page lives in the same folder as the articles, so a
        # file-name link resolves correctly.
        if summary:
            lines.append(f"- [{name}]({article.stem}) — {summary}")
        else:
            lines.append(f"- [{name}]({article.stem})")

    lines.append("")
    return "\n".join(lines)


def build_fern_pages() -> Dict[Path, str]:
    """Return every Fern page that the generator owns, keyed by path."""
    outputs: Dict[Path, str] = {}

    for section in SECTIONS:
        # Landing page
        outputs[FERN_GUIDES / section / "index.mdx"] = fern_section_index(section)

        # Articles
        for article in section_articles(section):
            text = article.read_text(encoding="utf-8")
            meta = parse_frontmatter(text)
            slug = meta.get("slug") or article.stem
            _, body = split_frontmatter(text)
            outputs[FERN_GUIDES / section / f"{article.stem}.mdx"] = (
                fern_page_frontmatter(text, slug) + "\n" + to_fern(body)
            )

    return outputs


def write_fern_pages(outputs: Dict[Path, str], check: bool) -> bool:
    """Write the generated Fern pages. Returns True when everything is current."""
    stale = []
    for path, content in outputs.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.exists() and path.read_text(encoding="utf-8") == content:
            continue
        stale.append(path)
        if not check:
            path.write_text(content, encoding="utf-8")

    if stale:
        verb = "would update" if check else "updated"
        for path in stale:
            log(f"{verb} {path.relative_to(ROOT)}")
    else:
        log(f"fern pages up to date ({len(outputs)} files)")
    return not stale


# ---------------------------------------------------------------------------
# Fern navigation (docs.yml)
# ---------------------------------------------------------------------------


def fern_docs_yml() -> str:
    """Render ``fern/docs.yml``."""
    lines: List[str] = []
    lines.append("# Generated by scripts/sync.py -- do not edit by hand.")
    lines.append("# Edit the articles at the repository root and re-run the script.")
    lines.append("")
    lines.append("instances:")
    lines.append("- url: technobureau.docs.buildwithfern.com")
    lines.append("")
    lines.append("title: TechnoBureau | Documentation")
    lines.append("")
    lines.append("landing-page:")
    lines.append("  page: Welcome")
    lines.append("  path: docs/pages/welcome.mdx")
    lines.append("  slug: /")
    lines.append("")
    lines.append("layout:")
    lines.append("  searchbar-placement: header")
    lines.append("  page-width: full")
    lines.append("  content-width: 60rem")
    lines.append("  tabs-placement: header")
    lines.append("")
    lines.append("theme:")
    lines.append("  page-actions: toolbar")
    lines.append("  footer-nav: minimal")
    lines.append("  tabs:")
    lines.append("    style: bubble")
    lines.append("    alignment: center")
    lines.append("    placement: header")
    lines.append("")
    lines.append("tabs:")
    lines.append("  home:")
    lines.append("    display-name: Overview")
    lines.append("    icon: fa-duotone fa-house")
    for section in SECTIONS:
        lines.append(f"  {section}:")
        lines.append(f"    display-name: {SECTION_TABS[section]}")
        lines.append(f"    icon: fa-duotone {SECTION_ICONS[section]}")
    lines.append("")
    lines.append("navigation:")
    lines.append("- tab: home")
    lines.append("  layout:")
    lines.append("  - section: Get started")
    lines.append("    contents:")
    lines.append("    - page: Welcome")
    lines.append("      path: docs/pages/welcome.mdx")
    lines.append("      icon: fa-duotone fa-house")
    lines.append("    - page: Contributing to these docs")
    lines.append("      path: docs/pages/contributing.mdx")
    lines.append("      icon: fa-duotone fa-file-lines")
    lines.append("    - page: Support")
    lines.append("      path: docs/pages/support.mdx")
    lines.append("      icon: fa-duotone fa-headset")
    lines.append("")

    for section in SECTIONS:
        lines.append(f"- tab: {section}")
        lines.append("  layout:")
        lines.append(f"  - section: {SECTION_TITLES[section]}")
        lines.append(f"    slug: {section}")
        lines.append("    contents:")
        lines.append("    - page: Overview")
        lines.append(f"      path: docs/guides/{section}/index.mdx")
        lines.append("      icon: fa-duotone fa-list")
        for article in section_articles(section):
            text = article.read_text(encoding="utf-8")
            meta = parse_frontmatter(text)
            name = meta.get("title") or article.stem.replace("_", " ").replace("-", " ").title()
            lines.append(f"    - page: {yaml_escape(name)}")
            lines.append(f"      path: docs/guides/{section}/{article.stem}.mdx")
        lines.append("")
    lines.append("navbar-links:")
    lines.append("- type: filled")
    lines.append("  text: Edit")
    lines.append("  url: https://dashboard.buildwithfern.com")
    lines.append("")
    lines.append("metadata:")
    lines.append("  og:site_name: TechnoBureau Documentation")
    lines.append("  og:title: TechnoBureau | Practical DevOps, Kubernetes and Linux Guides")
    lines.append("  og:description: Practical, hands-on guidance across DevOps, Kubernetes, Linux, and technology careers.")
    lines.append("  og:url: https://technobureau.docs.buildwithfern.com")
    lines.append("  twitter:card: summary_large_image")
    lines.append("")
    lines.append("agents:")
    lines.append("  page-description-source: description")
    lines.append("")
    lines.append("colors:")
    lines.append("  accent-primary:")
    lines.append(f"    light: '{BRAND['fern_accent_light']}'")
    lines.append(f"    dark: '{BRAND['fern_accent_dark']}'")
    lines.append("  background:")
    lines.append(f"    light: '{BRAND['fern_background_light']}'")
    lines.append(f"    dark: '{BRAND['fern_background_dark']}'")
    lines.append("  border:")
    lines.append(f"    light: '{BRAND['fern_border_light']}'")
    lines.append(f"    dark: '{BRAND['fern_border_dark']}'")
    lines.append("  card-background:")
    lines.append("    light: '#ffffff'")
    lines.append("    dark: '#0F1F16'")
    lines.append("")
    lines.append("logo:")
    lines.append("  dark: docs/assets/logo-dark.svg")
    lines.append("  light: docs/assets/logo.svg")
    lines.append("  height: 20")
    lines.append("")
    lines.append("favicon: docs/assets/favicon.svg")
    lines.append("")
    lines.append("css:")
    lines.append("- styles.css")
    lines.append("- docs/assets/onboarding-theme.css")
    lines.append("- ./styles/brand.css")
    lines.append("")
    lines.append("typography:")
    lines.append("  headingsFont:")
    lines.append("    name: Space Grotesk")
    lines.append("  bodyFont:")
    lines.append("    name: Outfit")
    lines.append("")
    return "\n".join(lines)


def yaml_escape(value: str) -> str:
    """Quote a YAML scalar when it contains characters that need escaping."""
    if value == "":
        return '""'
    if any(ch in value for ch in ":#[]{}\",'&*!|>%@`") or value.strip() != value:
        return '"' + value.replace('"', '\\"') + '"'
    return value


# ---------------------------------------------------------------------------
# Mintlify (docs.json)
# ---------------------------------------------------------------------------


def mintlify_docs_json() -> str:
    """Render ``docs.json`` for Mintlify."""
    tabs = []
    tabs.append(
        {
            "tab": "Home",
            "icon": "book",
            "pages": ["README"],
        }
    )
    for section in SECTIONS:
        pages = [SECTION_INDEXES[section].removesuffix(".mdx")]
        for article in section_articles(section):
            pages.append(f"{section}/{article.stem}")
        tabs.append(
            {
                "tab": SECTION_TABS[section],
                "icon": section_icon(section),
                "pages": pages,
            }
        )

    config = {
        "$schema": "https://mintlify.com/docs.json",
        "theme": "almond",
        "name": "TechnoBureau",
        # The same palette the Fern site uses, so the three platforms read
        # as one site rather than three.
        #
        # Mintlify names the colours differently from the other two
        # platforms: `primary` is the light-mode emphasis, `light` is the
        # dark-mode emphasis, and `dark` is the accent used in light mode.
        "colors": {
            "primary": SHARED_THEME["light"]["brand"],
            "light": SHARED_THEME["dark"]["brand"],
            "dark": SHARED_THEME["light"]["brand"],
        },
        "background": {
            "color": {
                "light": SHARED_THEME["light"]["background"],
                "dark": SHARED_THEME["dark"]["background"],
            }
        },
        # Fern draws its icons from Font Awesome; matching that keeps the
        # card and navigation icons identical on every platform.
        "icons": {"library": "fontawesome"},
        # The same two typefaces the Fern site uses, so a heading reads the
        # same on every platform.
        "fonts": {
            "heading": {"family": "Plus Jakarta Sans"},
            "body": {"family": "Inter"},
        },
        "navigation": {"tabs": tabs},
        "navbar": {"links": []},
        "contextual": {"options": ["copy", "view", "chatgpt", "claude", "mcp"]},
        "footer": {"socials": {"github": "https://github.com/TechnoBureau"}},
        "interaction": {"drilldown": True},
        "metadata": {"timestamp": True},
        "seo": {"indexing": "all"},
        "styling": {"latex": True},
        "description": "Your Gateway to Tech Excellence",
        # Start in the light theme, the way the Fern site does. The toggle
        # stays available for readers who prefer dark.
        "appearance": {"default": "light"},
    }
    return json.dumps(config, indent=2) + "\n"


def section_icon(section: str) -> str:
    return {
        "devops": "layers",
        "kubernetes": "cloudy",
        "linux": "terminal",
        "career": "rocket",
    }.get(section, "book")


# ---------------------------------------------------------------------------
# Documentation.AI (documentation.json)
# ---------------------------------------------------------------------------


def documentation_ai_json() -> str:
    """Render ``documentation.json`` for Documentation.AI."""
    # The home page is a single page with no sidebar and no table of
    # contents. Those are page settings, so they belong on the page.
    tabs = [
        {
            "tab": "Home",
            "icon": "book",
            "path": "README",
            "pages": [
                {
                    "title": "Home",
                    "path": "README",
                    "show-sidebar": False,
                    "show-toc": False,
                    "show-parent-label": False,
                    "show-page-navigation": False,
                    "ask-feedback": False,
                    "content-width": "wide",
                }
            ],
        }
    ]

    for section in SECTIONS:
        pages = []
        for article in section_articles(section):
            text = article.read_text(encoding="utf-8")
            meta = parse_frontmatter(text)
            title = meta.get("title") or article.stem.replace("_", " ").title()
            pages.append(
                {
                    "title": title,
                    "path": f"{section}/{article.stem}",
                    "show-toc": True,
                    "show-page-navigation": True,
                }
            )
        tabs.append(
            {
                "tab": SECTION_TABS[section],
                "path": section,
                "pages": pages,
            }
        )

    config = {
        "name": "TechnoBureau",
        # The same palette the Fern site uses, so the three platforms read
        # as one site rather than three.
        "colors": {
            "light": {
                "brand": SHARED_THEME["light"]["brand"],
                "heading": SHARED_THEME["light"]["heading"],
                "text": SHARED_THEME["light"]["text"],
            },
            "dark": {
                "brand": SHARED_THEME["dark"]["brand"],
                "heading": SHARED_THEME["dark"]["heading"],
                "text": SHARED_THEME["dark"]["text"],
            },
        },
        "background": {
            "color": {
                "light": SHARED_THEME["light"]["background"],
                "dark": SHARED_THEME["dark"]["background"],
            }
        },
        "theme": {"primaryColor": SHARED_THEME["light"]["brand"]},
        # Fern draws its icons from Font Awesome; matching that keeps the
        # card and navigation icons identical on every platform.
        "icons": {"library": "fontawesome"},
        # Start readers in the light theme, the way the Fern site does.
        # The toggle stays available, so a reader who prefers dark can
        # still switch.
        "appearance": {"default": "light"},
        "navigation": {"tabs": tabs},
        "template": "atlas",
        "ai": {
            "ai-assistant:enabled": False,
            "page-actions": [
                "copy",
                "download-pdf",
                "view",
                "claude",
                "chatgpt",
                "grok",
                "mcp",
            ],
        },
        "favicon": "https://technobureau.com/favicon.ico",
        "seo": {
            "description": (
                "We offer a wealth of information, news, and insights into the ever-evolving "
                "world of technology. Whether you are a tech enthusiast, professional, or "
                "simply curious about the latest trends, TechnoBureau provides you with a "
                "one-stop hub to stay up-to-date and explore the fascinating realm of innovation."
            )
        },
        "customCss": [
            {"src": "styles/custom.css"},
            {"src": "styles/fern-theme.css"},
            {"src": "styles/giscus.css"},
        ],
        "scripts": [
            {"src": "scripts/giscus.js"},
            {"src": "scripts/article-index-data.js"},
            {"src": "scripts/article-pagination.js"},
            {"src": "scripts/fern-theme.js"},
        ],
        "fonts": {
            "heading": {"family": "Plus Jakarta Sans"},
            "body": {"family": "Inter"},
            "code": {"family": "JetBrains Mono"},
        },
    }
    return json.dumps(config, indent=2) + "\n"


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------


def write_file(path: Path, content: str, check: bool) -> bool:
    if path.exists() and path.read_text(encoding="utf-8") == content:
        return True
    if not check:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        log(f"updated {path.relative_to(ROOT)}")
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Exit non-zero when the generated files are out of date.",
    )
    args = parser.parse_args()

    stale = False

    # 1. Fern pages
    fern_pages = build_fern_pages()
    if not write_fern_pages(fern_pages, args.check):
        stale = True

    # 2. Fern navigation
    if not write_file(FERN_DIR / "docs.yml", fern_docs_yml(), args.check):
        stale = True

    # 3. Mintlify configuration
    if not write_file(ROOT / "docs.json", mintlify_docs_json(), args.check):
        stale = True

    # 4. Documentation.AI configuration
    if not write_file(ROOT / "documentation.json", documentation_ai_json(), args.check):
        stale = True

    if args.check and stale:
        log("generated files are out of date -- run: python3 scripts/sync.py")
        return 1

    log("all platforms are in sync")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
