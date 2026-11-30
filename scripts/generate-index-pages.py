#!/usr/bin/env python3
"""Generate minimal section index MDX and the article data manifest.

Article cards are discovered from the Markdown files in each section folder.
Titles and descriptions come from article frontmatter/prose; card dates use the
publish date when present and otherwise the latest Git committer timestamp. No
article-by-article list is maintained here. A full Git history is required for
reliable fallback dates.

Run locally with ``python3 scripts/generate-index-pages.py``. The repository
workflow checks out full history and refreshes the manifest when an article changes.
"""
import hashlib
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = ROOT / "scripts" / "article-index-data.js"
ICON_POOL = [
    "sparkles", "code-xml", "layers-3", "server", "cpu", "database",
    "network", "terminal", "shield-check", "workflow", "boxes", "book-open",
]

# Only section-level copy belongs here; article data is discovered from the folders.
SECTIONS = {
    "devops": {
        "index": "devops.mdx",
        "title": "DevOps Tutorials",
        "description": "Practical DevOps guides for infrastructure, delivery, and automation.",
        "intro": "This section brings together practical DevOps guides for building reliable software delivery workflows. Articles are sorted by published date, with updated date used when no publish date is available.",
    },
    "kubernetes": {
        "index": "kubernetes.mdx",
        "title": "Kubernetes Tutorials",
        "description": "Practical Kubernetes guides for learning, deploying, and operating clusters.",
        "intro": "This section collects practical Kubernetes guides for learning how clusters run and how workloads are managed in production. Articles are sorted by published date, with updated date used when no publish date is available.",
    },
    "linux": {
        "index": "linux.mdx",
        "title": "Linux Tutorials",
        "description": "Practical Linux guides for systems, tools, and everyday administration.",
        "intro": "This section brings together practical Linux guides for learning the command line, systems, networking, and everyday administration. Articles are sorted by published date, with updated date used when no publish date is available.",
    },
    "career": {
        "index": "career.mdx",
        "title": "Career Articles",
        "description": "Practical career guidance for engineers growing in tech.",
        "intro": "Explore practical career guidance for building skills and moving forward in technology, including interview preparation and professional development. Articles are sorted by published date, with updated date used when no publish date is available.",
    },
}


def read_frontmatter(rel_path: str) -> str:
    path = ROOT / f"{rel_path}.mdx"
    text = path.read_text(errors="ignore") if path.exists() else ""
    match = re.match(r"^---\s*\n(.*?)\n---(?:\s*\n|$)", text, re.DOTALL)
    return match.group(1) if match else ""


def frontmatter_value(rel_path: str, key: str) -> str:
    frontmatter = read_frontmatter(rel_path)
    match = re.search(
        rf"^{re.escape(key)}:\s*(?:['\"](.*?)['\"]|(.*?))\s*$",
        frontmatter,
        re.MULTILINE,
    )
    if not match:
        return ""
    return (match.group(1) or match.group(2) or "").strip()


def plain_text(markdown: str) -> str:
    """Convert the common Markdown inline constructs to readable card text."""
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", markdown)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"[`*_~]+", "", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def article_excerpt(rel_path: str) -> str:
    """Use the first prose paragraph when frontmatter has no useful summary."""
    path = ROOT / f"{rel_path}.mdx"
    text = path.read_text(errors="ignore") if path.exists() else ""
    text = re.sub(r"^---\s*\n.*?\n---\s*\n", "", text, count=1, flags=re.DOTALL)

    paragraphs = []
    current = []
    in_fence = False
    for raw_line in text.splitlines() + [""]:
        line = raw_line.strip()
        if line.startswith("```") or line.startswith("~~~"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        if not line:
            if current:
                paragraphs.append(plain_text(" ".join(current)))
                current = []
            continue
        # Ignore headings, components, tables, and list items as prose excerpts.
        if line.startswith(("#", "<", "|", "- ", "* ", "+ ")) or re.match(r"^\d+[.)]\s", line):
            continue
        current.append(line)
    for paragraph in paragraphs:
        if len(paragraph) >= 40:
            return paragraph[:420].rsplit(" ", 1)[0] if len(paragraph) > 420 else paragraph
    return ""


def article_title(rel_path: str) -> str:
    title = frontmatter_value(rel_path, "title")
    return title or Path(rel_path).stem.replace("_", " ").replace("-", " ").title()


def article_icon(rel_path: str) -> str:
    """Choose a varied, stable icon per path so generation stays deterministic."""
    digest = hashlib.sha256(rel_path.encode("utf-8")).digest()
    return ICON_POOL[int.from_bytes(digest[:4], "big") % len(ICON_POOL)]


def git_modified_date(rel_path: str) -> str:
    """Return the last committed date, falling back to the file's local mtime."""
    try:
        result = subprocess.check_output(
            ["git", "log", "-1", "--format=%cI", "--", f"{rel_path}.mdx"],
            cwd=ROOT,
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
        if result:
            # Normalize the committer timestamp to UTC so the generated date
            # does not vary between a developer's machine and the CI runner.
            modified = datetime.fromisoformat(result.replace("Z", "+00:00"))
            return modified.astimezone(timezone.utc).strftime("%Y-%m-%d")
    except (subprocess.CalledProcessError, FileNotFoundError):
        pass
    path = ROOT / f"{rel_path}.mdx"
    return datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).strftime("%Y-%m-%d") if path.exists() else "1970-01-01"


def render_index(config: dict[str, str]) -> str:
    return "\n".join([
        "---",
        f'title: "{config["title"]}"',
        f'description: "{config["description"]}"',
        "hidden: true",
        "landingPage: true",
        "---",
        "",
        config["intro"],
        "",
    ])


def collect_articles(section_key: str) -> list[dict[str, str]]:
    """Scan every MDX article under a section and derive all card data."""
    folder = ROOT / section_key
    article_paths = sorted(
        path.relative_to(ROOT).with_suffix("").as_posix()
        for path in folder.glob("*.mdx")
        if path.is_file()
    )
    articles = []
    for rel_path in article_paths:
        title = article_title(rel_path)
        description = frontmatter_value(rel_path, "description")
        excerpt = article_excerpt(rel_path)

        # Use the article's own prose to enrich missing or very short descriptions.
        if len(description) < 140 and excerpt:
            if not description or excerpt.casefold() not in description.casefold():
                description = (description + " " + excerpt).strip()
        if not description:
            description = f"Read the {section_key.title()} guide: {title}."

        published = frontmatter_value(rel_path, "date")
        modified = git_modified_date(rel_path)
        articles.append({
            "path": "/" + rel_path,
            "title": title,
            "description": description,
            "icon": article_icon(rel_path),
            "modifiedDate": modified,
            "displayDate": published or modified,
            "dateKind": "Published" if published else "Updated",
        })

    # Newest published/display date first, then path for deterministic ties.
    articles.sort(key=lambda item: item["path"])
    articles.sort(key=lambda item: item["displayDate"], reverse=True)
    return articles


def main() -> int:
    try:
        shallow = subprocess.check_output(
            ["git", "rev-parse", "--is-shallow-repository"],
            cwd=ROOT,
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip() == "true"
    except (subprocess.CalledProcessError, FileNotFoundError):
        shallow = False
    if shallow:
        print(
            "Cannot derive reliable article modified dates from a shallow Git clone. "
            "Fetch full history with `git fetch --unshallow` and retry.",
            file=sys.stderr,
        )
        return 1

    manifest = {}
    for section_key, config in SECTIONS.items():
        (ROOT / config["index"]).write_text(render_index(config))
        manifest[section_key] = collect_articles(section_key)
        print(f"generated {config['index']} ({len(manifest[section_key])} articles discovered)")

    MANIFEST_PATH.write_text(
        "/* Generated by scripts/generate-index-pages.py; do not edit by hand. */\n"
        "window.TB_ARTICLE_INDEX_DATA = "
        + json.dumps(manifest, ensure_ascii=False, separators=(",", ":"))
        + ";\nwindow.dispatchEvent(new Event(\"tb:article-index-data-ready\"));\n"
    )
    print(f"generated {MANIFEST_PATH.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
