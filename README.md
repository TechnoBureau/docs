# TechnoBureau documentation

One repository, three documentation platforms, a single set of articles.

| Platform | Live at | Configuration | Content |
| --- | --- | --- | --- |
| [Fern](https://buildwithfern.com) | https://technobureau.docs.buildwithfern.com | `fern/docs.yml` | `fern/docs/**` (generated) |
| [Mintlify](https://mintlify.com) | — | `docs.json` | the MDX files at the repository root |
| [Documentation.AI](https://documentation.ai) | — | `documentation.json` | the MDX files at the repository root |

The MDX files at the repository root (`devops/`, `kubernetes/`, `linux/`,
`career/`, plus the section landing pages) are the **single source of truth**.
`scripts/sync.py` reads them and writes the Fern tree together with the three
platform configuration files, so nothing is ever written twice.

## Repository layout

```text
.
├── devops/            # DevOps articles          (source of truth)
├── kubernetes/        # Kubernetes articles      (source of truth)
├── linux/             # Linux articles           (source of truth)
├── career/            # Career articles          (source of truth)
├── *.mdx              # Section landing pages    (source of truth)
├── fern/
│   ├── docs.yml       # Fern navigation and theme (generated)
│   └── docs/
│       ├── pages/     # Hand-written Fern pages
│       └── guides/    # Generated from the root articles
├── docs.json          # Mintlify configuration   (generated)
├── documentation.json # Documentation.AI config  (generated)
└── scripts/
    ├── sync.py        # Generates the Fern tree and platform configs
    ├── preview.py     # Renders a local three-platform comparison site
    ├── check-mdx.mjs  # Compiles every page as MDX
    ├── check-components.mjs  # Validates components per platform
    ├── check-mermaid.mjs     # Parses every Mermaid diagram
    ├── check-config.mjs      # Validates the platform configuration
    ├── check-fern-theme.mjs  # Checks the palette reaches the diagrams
    ├── mermaid/modernize.py   # Rewrites diagrams into the modern syntax
    ├── lib/compat.py  # Translates components between the platforms
    └── lib/__init__.py
```

## Edit an article

1. Edit the MDX file at the repository root.
2. Run the sync script:

   ```bash
   python3 scripts/sync.py
   ```

3. Commit the source file **and** the generated files.

`python3 scripts/sync.py --check` reports whether the generated files are
up to date without writing them, which is what CI runs.

## Preview the three platforms side by side

```bash
python3 scripts/preview.py --serve --port 8000
```

This renders every page from the same source files into three variants —
Fern, Mintlify and Documentation.AI — and serves them at
`http://localhost:8000`. A switcher in the top bar moves between the
variants, and the landing page at `/` summarises what differs.

## Preview a single platform locally

```bash
# Fern
npm install -g fern-api
fern docs dev

# Mintlify
npm install -g mintlify
mint dev
```

## Component compatibility

The articles are written in the Documentation.AI / Mintlify dialect, because
those are the two platforms that read the article files directly.
`scripts/lib/compat.py` translates the components that differ when the Fern
tree is generated:

| Written form | Fern form |
| --- | --- |
| `<Callout kind="info">` | `<Callout intent="info">` |
| `<Callout kind="alert">` | `<Callout intent="warning">` |
| `<Callout kind="danger">` | `<Callout intent="error">` |
| `<Columns cols="2">` | `<CardGroup cols={2}>` |
| `<CodeGroup tabs={[...]}>` | `<CodeBlocks>` |
| `<ParamField name="x">` | `<ParamField path="x">` |
| `<ParamField param-type="string">` | `<ParamField type="string">` |
| `<Expandable title="...">` | `<Accordion title="...">` |
| `<ExpandableGroup>` | `<AccordionGroup>` |

Headings, lists, tables, links, fenced code blocks and Mermaid diagrams are
identical across the platforms and are copied verbatim.

Documentation.AI has a smaller component set than Fern. Three spellings are
rejected there, so the shared dialect avoids them:

| Do not write | Write instead |
| --- | --- |
| `<Note>` | `<Callout kind="info">` |
| `<Callout kind="note">` | `<Callout kind="info">` |
| `<Accordion>` / `<AccordionGroup>` | `<Expandable>` / `<ExpandableGroup>` |

`node scripts/check-components.mjs` enforces this in CI.

## Mermaid diagrams

Every flowchart in the articles starts with the same two lines:

````markdown
```mermaid
%%{init: {'theme':'base','look':'classic','fontFamily':'...','layout':'dagre','flowchart':{'curve':'basis'}} }%%
flowchart TB
    subgraph HOST["Docker Host"]
        A[Docker Daemon<br/>dockerd]
    end
```
````

Five details matter, and all five are enforced by the tooling:

| Detail | Why |
| --- | --- |
| `layout: 'dagre'` and `curve: 'basis'` | The Fern site draws its diagrams with Mermaid 11, whose default layout is Dagre with a smooth bezier curve. Mermaid 12 changed the default to ELK, and ELK draws its own rounded corners and **ignores the `curve` setting entirely** — under ELK, `curve: 'step'` and `curve: 'basis'` produce byte-for-byte the same output. Naming Dagre and `basis` reproduces Fern's edge geometry exactly. |
| `look: 'classic'` | Mermaid 12's default look is `neo`, which draws each box with a gradient border and a drop shadow. The Fern site draws a flat hairline box, and so does the classic look. Without this, a diagram on the other two platforms has shadows the Fern one does not. |
| **Single quotation marks, not double** | This is the part that decides whether any of the above reaches the browser at all. A Mermaid directive holds JSON, and JSON wants double quotation marks — but a hosting platform puts the page into a JSON string on its way through, and then every double quotation mark has to be escaped with a backslash. A directive that arrives with `"` is not JSON any more, so Mermaid throws the whole directive away **without a word**: no layout engine, no look, no font, and the diagram falls back to the platform's defaults. On Mermaid 12 that is the ELK layout with rounded corners — exactly the wrong-looking diagram the Documentation.AI site was showing. A single quotation mark needs no escaping, so it arrives as a single quotation mark however many layers the page went through, and Mermaid turns it into a double one before it parses the directive. `node scripts/check-mermaid.mjs` rejects a directive with a double quotation mark in it. |
| `flowchart`, not `graph` | The legacy `graph` keyword silently ignores per-subgraph `direction` statements, so a diagram cannot describe its own layout. |
| `subgraph ID["Title"]` | The legacy `subgraph "Title"` form derives the subgraph id from its title, which makes the group unusable in edge statements. The explicit form gives every group a stable id. |

**The colours are deliberately not in the directive.** A directive replaces
Mermaid's whole configuration, so a `themeVariables` block inside it wins
over everything else, the page included. That would freeze every diagram in
one colour mode.

### Why the geometry is in the directive and not only in the script

`scripts/fern-theme.js` sets the same layout and curve globally, and it is
worth keeping as a fallback — but it cannot be the mechanism, because a
hosting platform initialises Mermaid in its own bundle and we do not
control when that happens.

Mermaid has three ways to configure itself, in descending precedence:

| Where | Who writes it | Survives a later `initialize()`? |
| --- | --- | --- |
| The diagram's `%%{init: ...}%%` directive | us | **yes** — always wins |
| `mermaid.initialize({...})` | the platform, or our script | no — the last call wins |
| `mermaid.mermaidAPI.updateSiteConfig({...})` | us | no — an `initialize()` replaces it |

So a script that calls `initialize()` late loses to the platform, and a
site config loses the same way. `scripts/check-fern-theme.mjs` proves it:
it renders the Docker diagram a second time with the platform's own
settings applied *after* ours, and fails if the geometry changed. Only
the directive survives that.

The same checker also puts the directive through the platform on its way
to the browser — once with the backslashes still attached and once with
them stripped — and fails if the diagram loses its curve in either case.
That is the check that caught the real fault on the Documentation.AI
site: the directive was written with double quotation marks, the
platform escaped them, and Mermaid threw the directive away.

**A diagram must not inherit the article's typography.** Mermaid measures
the label text and reserves a box for it. If the article's line-height
reaches the label's paragraph, the text is taller than the box and the
overflow is clipped: `Running instances` reads as `Running`.
`styles/custom.css` keeps its line-height off a diagram's labels for
exactly that reason.

Node labels that contain a character Mermaid treats as syntax — parentheses,
colons, commas, or a leading `/` — must be quoted. `A["/etc/passwd"]` is
correct; `A[/etc/passwd]` is not, because the `/` starts a parallelogram
shape and the whole diagram fails to parse.

Run the checks after editing a diagram:

```bash
node scripts/check-mermaid.mjs        # every diagram parses, and asks for the Fern look and geometry
node scripts/check-fern-theme.mjs     # the geometry survives a platform that initialises Mermaid
python3 scripts/mermaid/modernize.py  # rewrite the legacy forms
```

## One theme across the three platforms

The Fern site is the reference design. The other two platforms are
configured to match it.

| Setting | Fern | Mintlify | Documentation.AI |
| --- | --- | --- | --- |
| Accent | `#0D632D` | `colors.primary` | `colors.light.brand` |
| Page background | `#F7FDF9` | `background.color.light` | `background.color.light` |
| Dark accent | `#3DB268` | `colors.light` | `colors.dark.brand` |
| Icons | Font Awesome | `icons.library` | `icons.library` |
| Starts in | light mode | `appearance.default` | `appearance.default` |
| Article width | `layout.content-width` | — | `content-width` per page |

`styles/custom.css` carries the parts the theme colours do not reach: the
navbar, the sidebar, the content card, the cards, the callouts and the code
blocks. It uses the `dai-*` class names that Documentation.AI documents as
its public styling surface, so a template change does not break the
stylesheet.

`scripts/fern-theme.js` sets the Mermaid layout globally, so a diagram is
drawn the same way on every platform even if it loses its directive.

## Site structure

All three platforms group the content the same way: one tab per category,
with the articles listed inside it.

| Tab | Contents |
| --- | --- |
| Overview | Welcome, contributing, support |
| DevOps | The DevOps articles |
| Kubernetes | The Kubernetes articles |
| Linux | The Linux articles |
| Career | The Career articles |

The Fern site renders the tab bar in the header (`theme.tabs.placement:
header`) and gives the article body a `content-width` of `60rem` so that
wide tables and diagrams have room. The Fern project contains only the
TechnoBureau content — there is no sample API specification in it.

## Publishing

| Trigger | What happens |
| --- | --- |
| Push to `main` | Fern site published (`.github/workflows/publish-docs.yml`) |
| Pull request | Fern preview URL posted as a comment (`.github/workflows/preview-docs.yml`) |
| Article change | Article index data refreshed (`.github/workflows/regenerate-article-indexes.yml`) |
| Pull request | `fern check` validates the config and every MDX page (`.github/workflows/check.yml`) |

## Contributing

See [`fern/docs/pages/contributing.mdx`](fern/docs/pages/contributing.mdx)
for the style guide, the component reference, and the contribution workflow.

## License

See [LICENSE](LICENSE).
