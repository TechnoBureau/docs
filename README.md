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
