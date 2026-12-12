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
3. An init directive is prepended. It carries the layout engine, the
   curve, the classic look and the Fern typeface.

   The directive replaces Mermaid's whole configuration, and it has the
   highest precedence of the three ways to configure Mermaid: a
   directive beats ``mermaid.initialize()``, which beats the built-in
   default. That matters, because a hosting platform initialises
   Mermaid in its own bundle and we cannot control when that happens --
   a script that calls ``initialize()`` later overwrites whatever a
   custom script set, and the site config does not survive it either.
   A directive always wins, so the diagram is drawn the same way on
   every platform.

   The colours stay out of it. A colour written into a directive is
   fixed for every reader, which would freeze the diagrams in one
   colour mode instead of following the reader's light or dark mode.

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

#: The Fern typeface, so a diagram label matches the body text around it.
FERN_FONT = "Plus Jakarta Sans, Inter, system-ui, sans-serif"

#: The directive that asks Mermaid for the look and the geometry the Fern
#: site uses.
#:
#: Four things live here:
#:
#: * the layout engine and the curve. The Fern site draws its diagrams
#:   with Mermaid 11, whose default layout is Dagre with a smooth bezier
#:   curve; Mermaid 12 changed the default to ELK, which rounds its
#:   corners and ignores the curve setting altogether. Naming Dagre and
#:   "basis" puts the two platforms back in step;
#: * the classic look, because Mermaid 12's default look is "neo", which
#:   draws the boxes with a gradient border and a drop shadow. The Fern
#:   site draws a flat hairline box, and so does the classic look;
#: * the typeface, so a label matches the text around it.
#:
#: The layout and the curve are here rather than in a script because a
#: directive is the only configuration that a hosting platform cannot
#: overwrite: the platform initialises Mermaid in its own bundle, and
#: whatever it sets last is what a diagram is drawn with.
#:
#: The colours stay out of it. A directive replaces Mermaid's whole
#: configuration, so anything put in it wins over the hosting page, and
#: colours here would freeze every diagram in one colour mode.
#:
#: The values are written with single quotation marks, and that is the
#: point of the whole directive.
#:
#: A Mermaid directive holds JSON. JSON wants double quotation marks, and
#: a directive that sits inside a JSON string -- which is what happens
#: when a hosting platform serialises a page -- needs every one of those
#: marks escaped with a backslash. Some platforms then strip the
#: backslashes on the way through. What is left is a directive whose JSON
#: no longer parses, and Mermaid throws the whole directive away without
#: a word: no layout engine, no look, no font, and the diagram falls
#: back to the platform's defaults -- which is the ELK layout with
#: rounded corners that the Documentation.AI site was drawing.
#:
#: Mermaid accepts single quotation marks and turns them into double
#: ones before it parses the directive, and single quotation marks need
#: no escaping inside a JSON string. So the directive written this way
#: survives the round trip, and the geometry holds on every platform.
def _directive() -> str:
    """Build the init directive, with single quotation marks throughout."""
    settings = (
        ("theme", "base"),
        ("look", "classic"),
        ("fontFamily", FERN_FONT),
        ("layout", "dagre"),
    )
    parts = [f"'{key}':'{value}'" for key, value in settings]
    parts.append("'flowchart':{'curve':'basis'}")
    return "%%{init: {" + ",".join(parts) + "} }%%"


FERN_DIRECTIVE = _directive()

#: Diagram types that use a layout engine and can therefore be tuned.
LAYOUT_TYPES = ("graph ", "flowchart ")

#: Any Mermaid init directive, so an outdated one can be replaced.
_INIT_DIRECTIVE_RE = re.compile(r"^%%\{init:.*?\}%%\s*$", re.MULTILINE)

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

    # 5. Replace any init directive with the current one, then make sure it
    #    is the very first line of the diagram.
    body = "\n".join(out)
    body = _INIT_DIRECTIVE_RE.sub("", body).lstrip("\n")

    return f"{FERN_DIRECTIVE}\n{body}"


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
