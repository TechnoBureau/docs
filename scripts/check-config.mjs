#!/usr/bin/env node
/**
 * Validate the generated platform configuration files.
 *
 * Both `documentation.json` and `docs.json` are published verbatim, so a
 * property the platform does not understand is a silently ignored setting
 * -- the site builds and the setting simply does not apply. This check
 * catches that before it is published.
 *
 * The allowed properties come from the platforms' own schemas:
 *
 *   Documentation.AI  https://dashboard.documentation.ai/documentation.json
 *   Mintlify          https://mintlify.com/docs.json
 *
 * Usage:
 *   node scripts/check-config.mjs
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** Properties Documentation.AI accepts at the top level of documentation.json. */
const DAI_TOP_LEVEL = new Set([
  "name", "logo", "initialRoute", "template", "theme", "icons", "favicon",
  "logo-dark", "logo-light", "logo-small-dark", "logo-small-light", "logo-href",
  "colors", "background", "appearance", "fonts", "navbar", "footer", "navigation",
  "sidebar", "math", "seo", "redirects", "ai", "search", "feedback",
  "integrations", "customCss", "scripts", "auth", "url",
]);

/** Properties a Documentation.AI tab accepts. */
const DAI_TAB = new Set([
  "tab", "icon", "public", "access-roles", "dropdowns", "groups", "pages",
  "path", "href",
]);

/** Properties a Documentation.AI page accepts. */
const DAI_PAGE = new Set([
  "title", "path", "href", "icon", "method", "tags", "badge", "show-sidebar",
  "show-toc", "show-parent-label", "content-width", "public", "access-roles",
  "openapi", "openapi-mode", "show-page-navigation", "ask-feedback",
]);

/** The fonts Documentation.AI offers. */
const DAI_TEXT_FONTS = new Set([
  "Inter", "Roboto", "Open Sans", "Montserrat", "Poppins", "Source Sans 3",
  "DM Sans", "Playfair Display", "Plus Jakarta Sans", "Geist",
]);
const DAI_CODE_FONTS = new Set([
  "JetBrains Mono", "Roboto Mono", "Source Code Pro", "Fira Code", "Geist Mono",
]);

/** The fonts Mintlify offers -- it accepts any Google Font family name. */
const MINT_FONTS = new Set([
  "Inter", "Roboto", "Open Sans", "Montserrat", "Poppins", "Source Sans 3",
  "DM Sans", "Playfair Display", "Plus Jakarta Sans", "Geist", "Manrope",
  "Lora", "Merriweather", "Nunito Sans", "Public Sans", "Raleway", "Rubik",
  "Work Sans", "JetBrains Mono", "Roboto Mono", "Source Code Pro", "Fira Code",
  "IBM Plex Mono", "Space Mono", "Geist Mono",
]);

/** Properties Mintlify accepts on a navigation tab. */
const MINT_TAB = new Set([
  "tab", "icon", "hidden", "href", "anchors", "dropdowns", "groups", "pages",
]);

/** Properties Mintlify accepts at the top level of docs.json. */
const MINT_TOP_LEVEL = new Set([
  "$schema", "theme", "themeVersion", "name", "colors", "logo", "favicon",
  "navigation", "navbar", "footer", "contextual", "interaction", "metadata",
  "seo", "styling", "description", "appearance", "icons", "background",
  "analytics", "integrations", "redirects", "customCss", "scripts", "content",
  "api", "dropdowns", "groups", "tabs", "anchors", "banner", "fonts",
  "menu", "caret", "code", "optimize", "seoEnabled",
]);

const problems = [];

function check(allowed, object, where, extra = {}) {
  if (!object || typeof object !== "object") return;
  if (allowed) {
    for (const key of Object.keys(object)) {
      if (allowed.has(key)) continue;
      problems.push(`${where}: unknown property "${key}"`);
    }
  }
  for (const [key, expected] of Object.entries(extra)) {
    const value = object[key];
    if (value === undefined) continue;
    if (expected.enum && !expected.enum.includes(value)) {
      problems.push(`${where}: "${key}" is "${value}", expected one of ${expected.enum.join(", ")}`);
    }
  }
}

function checkHex(value, where) {
  if (typeof value !== "string") return;
  if (!/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.test(value)) {
    problems.push(`${where}: "${value}" is not a hex colour`);
  }
}

function checkDocumentationAi() {
  const config = JSON.parse(readFileSync(join(ROOT, "documentation.json"), "utf8"));

  check(DAI_TOP_LEVEL, config, "documentation.json");
  check(null, config, "documentation.json", {
    template: { enum: ["classic", "atlas"] },
  });

  if (config.appearance) {
    check(new Set(["default", "strict"]), config.appearance, "documentation.json.appearance");
    if (config.appearance.default && !["system", "light", "dark"].includes(config.appearance.default)) {
      problems.push(`documentation.json.appearance.default: "${config.appearance.default}" is not system, light or dark`);
    }
  }

  if (config.icons) {
    check(new Set(["library"]), config.icons, "documentation.json.icons");
    if (config.icons.library && !["lucide", "fontawesome", "tabler"].includes(config.icons.library)) {
      problems.push(`documentation.json.icons.library: "${config.icons.library}" is not a known library`);
    }
  }

  if (config.background) {
    check(new Set(["color", "decoration"]), config.background, "documentation.json.background");
    if (config.background.color) {
      check(new Set(["light", "dark"]), config.background.color, "documentation.json.background.color");
      for (const mode of ["light", "dark"]) {
        if (config.background.color[mode]) {
          checkHex(config.background.color[mode], `documentation.json.background.color.${mode}`);
        }
      }
    }
  }

  if (config.theme) {
    check(new Set(["primaryColor"]), config.theme, "documentation.json.theme");
    if (config.theme.primaryColor) {
      checkHex(config.theme.primaryColor, "documentation.json.theme.primaryColor");
    }
  }

  if (config.colors) {
    for (const mode of ["light", "dark"]) {
      const group = config.colors[mode];
      if (!group) continue;
      check(new Set(["brand", "heading", "text"]), group, `documentation.json.colors.${mode}`);
      for (const key of ["brand", "heading", "text"]) {
        if (group[key]) checkHex(group[key], `documentation.json.colors.${mode}.${key}`);
      }
    }
  }

  if (config.fonts) {
    check(new Set(["heading", "body", "code"]), config.fonts, "documentation.json.fonts");
    for (const slot of ["heading", "body"]) {
      const family = config.fonts[slot]?.family;
      if (family && !DAI_TEXT_FONTS.has(family)) {
        problems.push(`documentation.json.fonts.${slot}.family: "${family}" is not an offered font`);
      }
    }
    const code = config.fonts.code?.family;
    if (code && !DAI_CODE_FONTS.has(code)) {
      problems.push(`documentation.json.fonts.code.family: "${code}" is not an offered font`);
    }
  }

  if (config.navigation?.tabs) {
    for (const tab of config.navigation.tabs) {
      check(DAI_TAB, tab, `documentation.json tab "${tab.tab}"`);
      for (const page of tab.pages ?? []) {
        if (typeof page === "string") continue;
        check(DAI_PAGE, page, `documentation.json tab "${tab.tab}" page "${page.title ?? page.path}"`);
        if (page["content-width"] && !["narrow", "normal", "wide"].includes(page["content-width"])) {
          problems.push(`documentation.json page "${page.path}": content-width is "${page["content-width"]}"`);
        }
      }
    }
  }

  for (const entry of config.customCss ?? []) {
    if (typeof entry !== "object" || !entry.src) {
      problems.push("documentation.json customCss: every entry needs a src");
      continue;
    }
    checkLocalAsset(entry.src, "documentation.json customCss");
  }

  for (const entry of config.scripts ?? []) {
    const src = typeof entry === "string" ? entry : entry?.src;
    if (!src) {
      problems.push("documentation.json scripts: every entry needs a src");
      continue;
    }
    if (typeof entry === "object") {
      check(new Set(["src", "category"]), entry, "documentation.json scripts");
    }
    checkLocalAsset(src, "documentation.json scripts");
  }

  if (config.seo) {
    check(new Set(["title", "description", "image", "noIndex"]), config.seo, "documentation.json.seo");
  }
}

/**
 * A local asset has to exist in the repository, otherwise the platform
 * silently drops it at deploy time and the theme never reaches the page.
 */
function checkLocalAsset(src, where) {
  if (/^https?:\/\//.test(src)) return;
  const path = join(ROOT, src);
  if (!existsSync(path)) {
    problems.push(`${where}: "${src}" is not in the repository`);
  }
}

function checkMintlify() {
  const config = JSON.parse(readFileSync(join(ROOT, "docs.json"), "utf8"));

  check(MINT_TOP_LEVEL, config, "docs.json");

  if (config.appearance) {
    check(new Set(["default", "strict"]), config.appearance, "docs.json.appearance");
    if (config.appearance.default && !["system", "light", "dark"].includes(config.appearance.default)) {
      problems.push(`docs.json.appearance.default: "${config.appearance.default}" is not system, light or dark`);
    }
  }

  if (config.icons) {
    check(new Set(["library"]), config.icons, "docs.json.icons");
    if (config.icons.library && !["fontawesome", "lucide", "tabler"].includes(config.icons.library)) {
      problems.push(`docs.json.icons.library: "${config.icons.library}" is not a known library`);
    }
  }

  if (config.colors) {
    check(new Set(["primary", "light", "dark"]), config.colors, "docs.json.colors");
    for (const key of ["primary", "light", "dark"]) {
      if (config.colors[key]) checkHex(config.colors[key], `docs.json.colors.${key}`);
    }
  }

  if (config.background?.color) {
    check(new Set(["light", "dark"]), config.background.color, "docs.json.background.color");
    for (const mode of ["light", "dark"]) {
      if (config.background.color[mode]) {
        checkHex(config.background.color[mode], `docs.json.background.color.${mode}`);
      }
    }
  }

  const themes = ["mint", "maple", "palm", "willow", "linden", "almond", "aspen", "sequoia", "luma"];
  if (config.theme && !themes.includes(config.theme)) {
    problems.push(`docs.json.theme: "${config.theme}" is not a known theme`);
  }

  if (config.fonts) {
    check(new Set(["family", "heading", "body", "weight", "source", "format"]), config.fonts, "docs.json.fonts");
    for (const slot of ["heading", "body"]) {
      const family = config.fonts[slot]?.family;
      if (family && !MINT_FONTS.has(family)) {
        problems.push(`docs.json.fonts.${slot}.family: "${family}" is not a Google Font`);
      }
    }
    if (config.fonts.family && config.fonts.heading) {
      problems.push("docs.json.fonts: set family or heading/body, not both");
    }
  }

  if (config.styling) {
    check(new Set(["eyebrows", "latex", "codeblocks"]), config.styling, "docs.json.styling");
  }

  if (config.navigation?.tabs) {
    for (const tab of config.navigation.tabs) {
      check(MINT_TAB, tab, `docs.json tab "${tab.tab}"`);
    }
  }
}

checkDocumentationAi();
checkMintlify();

if (problems.length > 0) {
  for (const problem of problems) console.error(`FAIL ${problem}`);
  console.error(`config: ${problems.length} problem(s)`);
  process.exit(1);
}

console.log("config: documentation.json and docs.json use only supported properties");
