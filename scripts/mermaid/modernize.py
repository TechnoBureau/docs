#!/usr/bin/env python3
"""Modernise the Mermaid diagrams in the canonical articles.

Three changes are applied to every flowchart diagram:

1. ``graph`` becomes ``flowchart``. The legacy keyword silently ignores
   per-subgraph ``direction`` statements, so the diagrams cannot describe
   their own layout.
2. ``subgraph "Some Title"`` becomes ``subgraph ID["Some Title"]``. The
   legacy form derives the subgraph id from the title, which makes the id
   unusable in edge statements. The explicit form gives every group a
   stable id.
3. An ELK layout directive is prepended. Dagre -- Mermaid's default
   layout engine -- routes several edges around the outside of a diagram
   and leaves labels far from the edge they describe. ELK keeps the
   routing inside the groups.

The directive is advisory. Mermaid releases that do not bundle the ELK
renderer ignore it and fall back to Dagre, so the diagram still renders
-- it just keeps the previous layout. Nothing breaks on an older runtime.

Only ``flowchart`` diagrams are touched. ``sequenceDiagram`` blocks are
left alone: they have no layout engine to configure.

Usage
-----
    python3 scripts/mermaid/modernize.py           # rewrite in place
    python3 scripts/mermaid/modernize.py --check   # report, do not write
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent

#: The directive that asks Mermaid for the ELK layout engine.
ELK_DIRECTIVE = '%%{init: {"flowchart": {"defaultRenderer": "elk"}} }%%'

#: Diagram types that use a layout engine and can therefore be tuned.
LAYOUT_TYPES = ("graph ", "flowchart ")

_FENCE_RE = re.compile(r"^(```mermaid)\s*$")
_GRAPH_RE = re.compile(r"^(\s*)graph\s+(TB|TD|BT|RL|LR)\s*$")
_FLOWCHART_RE = re.compile(r"^(\s*)flowchart\s+(TB|TD|BT|RL|LR)\s*$")
#: ``subgraph "Title"`` -- legacy form, id derived from the title.
_SUBGRAPH_QUOTED_RE = re.compile(r'^(\s*)subgraph\s+"([^"]+)"\s*$')
#: ``subgraph ID["Title"]`` -- explicit id plus title.
_SUBGRAPH_ID_RE = re.compile(r'^(\s*)subgraph\s+([A-Za-z0-9_]+)\["([^"]+)"\]\s*$')
#: ``subgraph ID`` -- explicit id only, title falls back to the id.
_SUBGRAPH_PLAIN_RE = re.compile(r"^(\s*)subgraph\s+([A-Za-z0-9_]+)\s*$")


def slugify(title: str) -> str:
    """Turn a subgraph title into a stable Mermaid identifier."""
    slug = re.sub(r"[^A-Za-z0-9]+", "_", title).strip("_").lower()
    if not slug:
        slug = "group"
    if slug[0].isdigit():
        slug = "g_" + slug
    return slug


def modernise(block: str) -> str:
    """Return the modernised form of a single Mermaid block."""
    lines = block.split("\n")
    out: list[str] = []

    # Find the diagram type so we only touch layout-bearing diagrams.
    diagram_type = None
    for line in lines:
        stripped = line.strip()
        if stripped.startswith("sequenceDiagram") or stripped.startswith("graph") or stripped.startswith("flowchart"):
            diagram_type = stripped.split()[0]
            break
    if diagram_type not in ("graph", "flowchart"):
        return block

    # Rewrite the diagram keyword and collect the subgraph titles so we can
    # hand out unique identifiers.
    used_ids: set[str] = set()
    for line in lines:
        stripped = line.strip()
        if stripped.startswith("graph "):
            break
        if stripped.startswith("flowchart "):
            break

    subgraph_titles: list[str] = []
    for line in lines:
        match = _SUBGRAPH_QUOTED_RE.match(line)
        if match:
            subgraph_titles.append(match.group(2))

    id_by_title: dict[str, str] = {}
    for title in subgraph_titles:
        base = slugify(title)
        candidate = base
        suffix = 2
        while candidate in used_ids:
            candidate = f"{base}_{suffix}"
            suffix += 1
        used_ids.add(candidate)
        id_by_title[title] = candidate

    for line in lines:
        stripped = line.strip()

        # 1. graph -> flowchart
        match = _GRAPH_RE.match(line)
        if match:
            out.append(f"{match.group(1)}flowchart {match.group(2)}")
            continue

        # 2. subgraph "Title" -> subgraph ID["Title"]
        match = _SUBGRAPH_QUOTED_RE.match(line)
        if match:
            indent, title = match.group(1), match.group(2)
            out.append(f'{indent}subgraph {id_by_title[title]}["{title}"]')
            continue

        # 3. subgraph ID["Title"] -> keep, but normalise the id
        match = _SUBGRAPH_ID_RE.match(line)
        if match:
            indent, node_id, title = match.groups()
            out.append(f'{indent}subgraph {node_id}["{title}"]')
            continue

        # 4. subgraph ID -> give it a readable title
        match = _SUBGRAPH_PLAIN_RE.match(line)
        if match:
            indent, node_id = match.groups()
            out.append(f'{indent}subgraph {node_id}["{node_id}"]')
            continue

        out.append(line)

    # 5. Prepend the ELK directive, unless it is already there.
    body = "\n".join(out)
    if ELK_DIRECTIVE in body:
        return body

    # The directive must be the very first line of the diagram.
    return f"{ELK_DIRECTIVE}\n{body}"


def process_file(path: Path, check: bool) -> bool:
    """Rewrite every Mermaid block in ``path``. Returns True when changed."""
    text = path.read_text(encoding="utf-8")
    lines = text.split("\n")
    out: list[str] = []
    in_block = False
    block: list[str] = []
    changed = False

    for line in lines:
        if not in_block and _FENCE_RE.match(line):
            in_block = True
            block = []
            out.append(line)
            continue
        if in_block and line.strip() == "```":
            new_block = modernise("\n".join(block))
            if new_block != "\n".join(block):
                changed = True
            out.extend(new_block.split("\n"))
            out.append(line)
            in_block = False
            continue
        if in_block:
            block.append(line)
            continue
        out.append(line)

    if changed and not check:
        path.write_text("\n".join(out), encoding="utf-8")
    return changed


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Report instead of writing.")
    args = parser.parse_args()

    targets: list[Path] = []
    for section in ("devops", "kubernetes", "linux", "career"):
        folder = ROOT / section
        if folder.is_dir():
            targets.extend(sorted(p for p in folder.glob("*.mdx") if p.is_file()))

    changed = [path for path in targets if process_file(path, args.check)]

    if args.check:
        if changed:
            for path in changed:
                print(f"[mermaid] would update {path.relative_to(ROOT)}")
            print("[mermaid] diagrams are out of date -- run: python3 scripts/mermaid/modernize.py")
            return 1
        print(f"[mermaid] all diagrams are modern ({len(targets)} files checked)")
        return 0

    for path in changed:
        print(f"[mermaid] updated {path.relative_to(ROOT)}")
    print(f"[mermaid] {len(changed)} of {len(targets)} files updated")
    return 0


if __name__ == "__main__":
    sys.exit(main())
