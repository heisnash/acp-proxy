#!/usr/bin/env node
/**
 * Compile the Tailwind CSS docs MDX sources into plain Markdown.
 *
 * Source:  docs/tailwind-docs/*.mdx      (checkout of tailwindlabs/tailwindcss.com src/docs)
 * Output:  docs/tailwind-md/*.md
 *
 * The MDX files are not plain Markdown: prose is interleaved with React
 * components. This script reimplements the ones that carry documentation
 * content so nothing is lost in translation:
 *
 *   <ApiTable rows={[...]} />        -> Markdown table (or list, if cells are multi-line)
 *   <UsingACustomValue .../>         -> prose + code, ported from src/components/content.tsx
 *   <ResponsiveDesign .../>          -> idem
 *   <TargetingSpecificStates .../>   -> idem
 *   <CustomizingYourTheme .../>      -> idem
 *   <CustomizingYourSpacingScale/>   -> idem
 *   <CustomizingYourThemeColors/>    -> idem
 *   <TipGood|TipBad|TipInfo|TipCompat> -> blockquote callouts
 *   <Figure hint="...">              -> italic hint line, wrapper dropped
 *   <Example>...</Example>           -> dropped (live preview markup, always paired
 *                                      with an adjacent ```html block showing real usage)
 *
 * Shiki build annotations ([!code highlight], [!code classes:...], ...) are stripped,
 * and /docs/* links are rewritten to relative ./*.md paths for offline browsing.
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "tailwind-docs");
const OUT = path.join(ROOT, "tailwind-md");
const REPO_URL = "https://github.com/tailwindlabs/tailwindcss.com/blob/main/src/docs";

const colors = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "tailwind-colors.json"), "utf-8"));

/* ------------------------------------------------------------------ helpers */

/** dedent, matching the `dedent` npm package closely enough for these docs. */
function dedent(strings, ...values) {
  let raw = typeof strings === "string" ? [strings] : strings.raw;
  let result = raw
    .map((part, i) => part.replace(/\\\n[ \t]*/g, "").replace(/\\`/g, "`") + (i < values.length ? values[i] : ""))
    .join("");

  let lines = result.split("\n");
  let indent = Infinity;
  for (let line of lines) {
    let m = line.match(/^(\s+)\S+/);
    if (m) indent = Math.min(indent, m[1].length);
  }
  if (indent !== Infinity && indent > 0) {
    lines = lines.map((l) => (l[0] === " " || l[0] === "\t" ? l.slice(indent) : l));
  }
  return lines.join("\n").trim().replace(/\\n/g, "\n");
}

const STRIP_ANNOTATIONS = [
  // whole-line annotations: drop the line entirely
  /^[ \t]*<!--\s*\[!code[^\n]*?\]\s*-->[ \t]*\n/gm,
  /^[ \t]*\/\*\s*\[!code[^\n]*?\]\s*\*\/[ \t]*\n/gm,
  // inline annotations: drop just the annotation
  /<!--\s*\[!code[^\n]*?\]\s*-->[ \t]*/g,
  /\/\*\s*\[!code[^\n]*?\]\s*\*\/[ \t]*/g,
  /[ \t]*\/\/\s*\[!code.*$/gm,
  /[ \t]*#\s*\[!code.*$/gm,
];

function stripAnnotations(text) {
  for (let re of STRIP_ANNOTATIONS) text = text.replace(re, "");
  return text.replace(/[ \t]+$/gm, "");
}

function code(lang, body) {
  if (body && typeof body === "object" && typeof body.code === "string") {
    lang = body.lang || lang;
    body = body.code;
  }
  return "```" + lang + "\n" + stripAnnotations(String(body)).trim() + "\n```";
}

/** The `html`/`css`/`js`/... tagged templates from code-example.tsx. */
function langTag(lang) {
  return (strings, ...values) => ({ lang, code: dedent(strings, ...values) });
}

/** Best-effort rendering of a JSX fragment passed as a prop into inline Markdown. */
function jsxToText(expr) {
  return expr
    .replace(/<\/?>/g, "")
    .replace(/<code>([\s\S]*?)<\/code>/g, (_, inner) => `\`${inner.trim()}\``)
    .replace(/<var>([\s\S]*?)<\/var>/g, (_, inner) => inner.trim())
    .replace(/\{"([\s\S]*?)"\}/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Split into fenced-code and prose segments so prose transforms never touch code. */
function segments(text) {
  let out = [];
  let lines = text.split("\n");
  let buf = [];
  let fence = null;
  for (let line of lines) {
    let m = line.match(/^(\s*)(```+|~~~+)(.*)$/);
    if (fence === null && m) {
      out.push({ type: "prose", text: buf.join("\n") });
      buf = [line];
      fence = m[2];
    } else if (fence !== null && m && m[2].startsWith(fence) && !m[3].trim()) {
      buf.push(line);
      out.push({ type: "code", text: buf.join("\n") });
      buf = [];
      fence = null;
    } else {
      buf.push(line);
    }
  }
  out.push({ type: fence === null ? "prose" : "code", text: buf.join("\n") });
  return out;
}

function mapProse(text, fn) {
  return segments(text)
    .map((s) => (s.type === "prose" ? fn(s.text) : s.text))
    .join("\n");
}

/**
 * Scan forward from the `<` of a JSX tag and return the index just past its `>`,
 * honouring quotes, braces, template literals and comments inside props.
 */
function tagEnd(src, start) {
  let i = start + 1;
  let depth = 0;
  while (i < src.length) {
    let c = src[i];
    if (c === '"' || c === "'") {
      let q = c;
      i++;
      while (i < src.length && src[i] !== q) i += src[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    if (c === "`") {
      i++;
      while (i < src.length && src[i] !== "`") i += src[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return i + 1;
    i++;
  }
  return -1;
}

/** Locate the next `<Name` occurrence that is a real tag (followed by space, `>` or `/`). */
function findTag(src, name, from = 0) {
  let re = new RegExp(`<${name}(?=[\\s/>])`, "g");
  re.lastIndex = from;
  let m = re.exec(src);
  return m ? m.index : -1;
}

/** Parse a JSX prop string into an object, evaluating `{...}` expressions. */
function parseProps(raw, file) {
  let props = {};
  let i = 0;
  while (i < raw.length) {
    let m = /([A-Za-z_][\w:-]*)\s*(=)?/.exec(raw.slice(i));
    if (!m) break;
    let name = m[1];
    let after = i + m.index + m[0].length;
    if (!m[2]) {
      props[name] = true;
      i = after;
      continue;
    }
    while (raw[after] === " " || raw[after] === "\n") after++;
    let c = raw[after];
    if (c === '"' || c === "'") {
      let j = after + 1;
      while (j < raw.length && raw[j] !== c) j += raw[j] === "\\" ? 2 : 1;
      props[name] = raw.slice(after + 1, j);
      i = j + 1;
    } else if (c === "{") {
      let depth = 0;
      let j = after;
      while (j < raw.length) {
        let ch = raw[j];
        if (ch === '"' || ch === "'") {
          let q = ch;
          j++;
          while (j < raw.length && raw[j] !== q) j += raw[j] === "\\" ? 2 : 1;
        } else if (ch === "`") {
          j++;
          while (j < raw.length && raw[j] !== "`") j += raw[j] === "\\" ? 2 : 1;
        } else if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth === 0) break;
        }
        j++;
      }
      let expr = raw.slice(after + 1, j);
      props[name] = evalExpr(expr, file, name);
      i = j + 1;
    } else {
      i = after;
    }
  }
  return props;
}

function evalExpr(expr, file, what) {
  let trimmed = expr.trim();
  if (trimmed.startsWith("<")) return jsxToText(trimmed);
  try {
    return new Function(
      "dedent",
      "colors",
      "css",
      "html",
      "js",
      "ts",
      "jsx",
      "svelte",
      `return (${expr});`,
    )(dedent, colors, langTag("css"), langTag("html"), langTag("js"), langTag("ts"), langTag("jsx"), langTag("svelte"));
  } catch (e) {
    console.warn(`  ! ${file}: could not evaluate ${what}={${expr.slice(0, 60)}...}: ${e.message}`);
    return undefined;
  }
}

/* ----------------------------------------- ports of src/components/content.tsx */

const SCREENS = { sm: "small", md: "medium", lg: "large" };
const startsWithVowel = (s) => ["a", "e", "i", "o", "u"].includes(s?.[0]);
const VARIANTS_LINK = "Learn more about using variants in the [variants documentation](./hover-focus-and-other-states.md).";
const THEME_LINK = "Learn more about customizing your theme in the [theme documentation](./theme.md#customizing-your-theme).";
const SPACING_LINK =
  "Learn more about customizing the spacing scale in the [theme documentation](./theme.md#customizing-your-theme).";

function htmlSnippet({ elementName = "div", attributes, featuredClass }) {
  let attrs = Object.entries(attributes)
    .map(([k, v]) => `${k}="${v}"`)
    .join(" ");
  let out = `<${elementName} ${attrs}`;
  if (elementName === "img" || elementName === "input") out += " />";
  else if (elementName === "textarea") out += "></textarea>";
  else if (elementName === "iframe") out += "></iframe>";
  else {
    out += ">\n";
    out += elementName === "p" ? "  Lorem ipsum dolor sit amet...\n" : "  <!-- ... -->\n";
    out += `</${elementName}>`;
  }
  return out;
}

/** Join `a`, `b` and `c` the way content.tsx renders lists of names. */
function joinNames(names, decorate) {
  return names
    .map((n, i) => {
      let last = i === names.length - 1;
      let prefix = names.length > 1 && last ? " and " : "";
      let suffix = last || names.length < 3 ? "" : ",";
      return prefix + decorate(n) + suffix;
    })
    .join("");
}

function UsingACustomValue(p, children) {
  let variable = `--my-${p.variable || p.utility || p.utilities[0]}`;
  let property = p.dataType ? `${p.dataType}:${variable}` : variable;
  let utility = p.utility || p.utilities[0];
  let el = p.element || "div";
  let extra = p.elementAttributes || {};

  let intro = p.utilities
    ? `Use utilities like ${joinNames(p.utilities, (n) => `\`${n}-[<value>]\``)} to set the ${p.name || utility} based on a completely custom value:`
    : `Use the \`${utility}-[<value>]\` syntax to set the ${p.name || utility} based on a completely custom value:`;

  let parts = [intro];
  parts.push(
    children ||
      code("html", htmlSnippet({ elementName: el, attributes: { class: `${utility}-[${p.value}] ...`, ...extra } })),
  );
  parts.push(
    `For CSS variables, you can also use the \`${utility}-(${p.dataType ? p.dataType + ":" : ""}<custom-property>)\` syntax:`,
  );
  parts.push(code("html", htmlSnippet({ elementName: el, attributes: { class: `${utility}-(${property}) ...`, ...extra } })));
  parts.push(
    `This is just a shorthand for \`${utility}-[${p.dataType ? p.dataType + ":" : ""}var(<custom-property>)]\` that adds the \`var()\` function for you automatically.`,
  );
  return parts.join("\n\n");
}

function ResponsiveDesign(p, children) {
  let breakpoint = p.breakpoint || "md";
  let el = p.element || "div";
  let extra = p.elementAttributes || {};
  let subject = p.properties
    ? `Prefix ${joinNames(p.properties, (n) => `\`${n}\``)} utilities `
    : `Prefix ${startsWithVowel(p.property) ? "an" : "a"} \`${p.property}\` utility `;

  let intro = `${subject}with a breakpoint variant like \`${breakpoint}:\` to only apply the utility at ${SCREENS[breakpoint]} screen sizes and above:`;
  let body =
    children ||
    code(
      "html",
      htmlSnippet({
        elementName: el,
        attributes: { class: `${p.defaultClass} ${breakpoint}:${p.featuredClass} ...`, ...extra },
      }),
    );
  return [intro, body, VARIANTS_LINK].join("\n\n");
}

function TargetingSpecificStates(p, children) {
  let variant = p.variant || "hover";
  let el = p.element || "div";
  let extra = p.elementAttributes || {};
  let intro = `Prefix ${startsWithVowel(p.property) ? "an" : "a"} \`${p.property}\` utility with a variant like \`${variant}:*\` to only apply the utility in that state:`;
  let body =
    children ||
    code(
      "html",
      htmlSnippet({
        elementName: el,
        attributes: { class: `${p.defaultClass} ${variant}:${p.featuredClass} ...`, ...extra },
      }),
    );
  return [intro, body, VARIANTS_LINK].join("\n\n");
}

function CustomizingYourTheme(p, children) {
  let key = p.themeKey || p.utility || p.utilities?.[0];
  let el = p.element || "div";
  let extra = p.elementAttributes || {};
  let parts = [`Use the \`--${key}-*\` theme variables to customize the ${p.name} utilities in your project:`];
  parts.push(
    code("css", p.customCSS || `@theme {\n  --${p.themeKey || p.utility}-${p.customName}: ${p.customValue};\n}`),
  );
  parts.push(
    p.utilities
      ? `Now utilities like ${joinNames(p.utilities, (n) => `\`${n}-${p.customName}\``)} can be used in your markup:`
      : `Now the \`${p.utility}-${p.customName}\` utility can be used in your markup:`,
  );
  let cls = `${p.utility || p.utilities[0]}-${p.customName}`;
  parts.push(code("html", htmlSnippet({ elementName: el, attributes: { class: cls, ...extra } })));
  if (p.includeSpacingNote) {
    parts.push(
      `The \`${p.utility}-<number>\` utilities are driven by the \`--spacing\` theme variable, which you can also customize:`,
    );
    parts.push(code("css", "@theme {\n  --spacing: 1px;\n}"));
  }
  if (children) parts.push(children);
  parts.push(p.includeSpacingNote ? SPACING_LINK : THEME_LINK);
  return parts.join("\n\n");
}

function CustomizingYourSpacingScale(p) {
  let utilities = p.utilities || [p.utility];
  return [
    `The ${joinNames(utilities, (n) => `\`${n}-<number>\``)} utilities are driven by the \`--spacing\` theme variable, which can be customized in your own theme:`,
    code("css", "@theme {\n  --spacing: 1px;\n}"),
    "Learn more about customizing the spacing scale in the [theme variable documentation](./theme.md).",
  ].join("\n\n");
}

function CustomizingYourThemeColors(p, children) {
  return CustomizingYourTheme(
    {
      ...p,
      themeKey: "color",
      name: "color",
      customName: "regal-blue",
      customValue: "#243c5a",
    },
    children,
  );
}

/* ------------------------------------------------------------------ ApiTable */

function apiTable(rows) {
  let flat = rows.map(([utility, styles]) => [
    String(utility),
    (Array.isArray(styles) ? styles : [styles]).map(String).join("\n"),
  ]);
  let multiline = flat.some(([, s]) => s.includes("\n"));

  if (!multiline) {
    let head = "| Class | Styles |\n| --- | --- |";
    let body = flat
      .map(([u, s]) => `| \`${u.replace(/\|/g, "\\|")}\` | \`${s.replace(/\|/g, "\\|")}\` |`)
      .join("\n");
    return `${head}\n${body}`;
  }
  return flat.map(([u, s]) => `\`${u}\`\n\n${code("css", s)}`).join("\n\n");
}

/* ---------------------------------------------------------------- components */

const CONTENT_COMPONENTS = {
  UsingACustomValue,
  ResponsiveDesign,
  TargetingSpecificStates,
  CustomizingYourTheme,
  CustomizingYourSpacingScale,
  CustomizingYourThemeColors,
};

const TIPS = { TipGood: "**Good**", TipBad: "**Bad**", TipInfo: "**Note**", TipCompat: "**Compatibility**" };

/** Replace every occurrence of <Name .../> or <Name ...>children</Name>. */
function replaceComponent(text, name, render, file) {
  let out = text;
  let guard = 0;
  for (;;) {
    if (guard++ > 200) break;
    let start = findTag(out, name);
    if (start === -1) return out;
    let openEnd = tagEnd(out, start);
    if (openEnd === -1) return out;
    let openTag = out.slice(start, openEnd);
    let selfClosing = /\/>$/.test(openTag.trim());
    let propsRaw = openTag.replace(new RegExp(`^<${name}`), "").replace(/\/?>$/, "");
    let props = parseProps(propsRaw, file);

    let end = openEnd;
    let children = null;
    if (!selfClosing) {
      let close = out.indexOf(`</${name}>`, openEnd);
      if (close === -1) return out;
      children = out.slice(openEnd, close).trim();
      end = close + `</${name}>`.length;
    }
    let replacement = render(props, children || null);
    out = out.slice(0, start) + replacement + out.slice(end);
  }
  return out;
}

/** Remove <Name ...>...</Name> (and self-closing form) entirely. */
function dropComponent(text, name, keepChildren = false) {
  let out = text;
  for (;;) {
    let start = findTag(out, name);
    if (start === -1) return out;
    let openEnd = tagEnd(out, start);
    if (openEnd === -1) return out;
    let selfClosing = /\/>\s*$/.test(out.slice(start, openEnd));
    let end = openEnd;
    let inner = "";
    if (!selfClosing) {
      let close = out.indexOf(`</${name}>`, openEnd);
      if (close === -1) {
        out = out.slice(0, start) + out.slice(openEnd);
        continue;
      }
      inner = out.slice(openEnd, close);
      end = close + `</${name}>`.length;
    }
    out = out.slice(0, start) + (keepChildren ? inner : "") + out.slice(end);
  }
}

/* --------------------------------------------------- raw HTML in the MDX body */

const ENTITIES = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—" };

function decodeEntities(text) {
  return text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&(\w+);/g, (m, name) => ENTITIES[name] ?? m);
}

/** Inline HTML -> inline Markdown, for table cells and short fragments. */
function inlineHtmlToMd(html) {
  return decodeEntities(
    html
      .replace(/\{\s*['"]([\s\S]*?)['"]\s*\}/g, "$1")
      .replace(/<code[^>]*>([\s\S]*?)<\/code>/g, (_, i) => `\`${i.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()}\``)
      .replace(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/g, (_, i) => `*${i.trim()}*`)
      .replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/g, (_, i) => `**${i.trim()}**`)
      .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (_, href, t) => `[${t.trim()}](${href})`)
      .replace(/<br\s*\/?>/g, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

/** Table cells additionally need pipes escaped. */
function tableCell(html) {
  return inlineHtmlToMd(html).replace(/\|/g, "\\|");
}

/** Convert a raw <table> in the docs body into a Markdown table. */
function htmlTableToMarkdown(table) {
  let rows = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => ({
    header: /<th[\s>]/.test(m[1]),
    cells: [...m[1].matchAll(/<(th|td)[^>]*>([\s\S]*?)<\/\1>/g)].map((c) => tableCell(c[2])),
  }));
  rows = rows.filter((r) => r.cells.length);
  if (!rows.length) return "";

  let header = rows[0].header ? rows.shift().cells : [];
  let width = Math.max(header.length, ...rows.map((r) => r.cells.length));
  let pad = (cells) => Array.from({ length: width }, (_, i) => cells[i] ?? "");
  let lines = [];
  lines.push(`| ${pad(header).join(" | ")} |`);
  lines.push(`| ${Array.from({ length: width }, () => "---").join(" | ")} |`);
  for (let r of rows) lines.push(`| ${pad(r.cells).join(" | ")} |`);
  return lines.join("\n");
}

function convertHtmlTables(prose) {
  return prose.replace(/<table[^>]*>[\s\S]*?<\/table>/g, (t) => htmlTableToMarkdown(t));
}

/** Drop hidden SVG sprite definitions that only exist for the live previews. */
function dropDecorativeSvg(prose) {
  return prose.replace(/<svg[^>]*(?:className|class)="(?:hidden|sr-only)"[^>]*>[\s\S]*?<\/svg>\s*/g, "");
}

/** <img .../> and <Image .../> written as JSX -> Markdown images. */
/** <h2 id="x"><a href="#x">Title</a></h2> -> ## Title */
function convertHtmlHeadings(prose) {
  return prose.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/g, (_, level, inner) => {
    let text = inlineHtmlToMd(inner.replace(/<a[^>]*href="#[^"]*"[^>]*>([\s\S]*?)<\/a>/g, "$1"));
    return `${"#".repeat(Number(level))} ${text}`;
  });
}

/** Inline <code>/<var>/<em> written as HTML inside prose. */
function convertInlineHtml(prose) {
  return prose
    .replace(/<code[^>]*>[\s\S]*?<\/code>/g, (m) => inlineHtmlToMd(m))
    .replace(/<var[^>]*>([\s\S]*?)<\/var>/g, (_, i) => decodeEntities(i.trim()));
}

function convertJsxImages(prose, imageImports) {
  return prose.replace(/<(img|Image)\s[\s\S]*?\/>/g, (tag) => {
    let alt = (tag.match(/alt="([^"]*)"/) || [, ""])[1];
    let src = null;
    let quoted = tag.match(/src="([^"]*)"/);
    let required = tag.match(/require\("([^"]*)"\)/);
    let ident = tag.match(/src=\{(\w+)(?:\.src)?\}/);
    if (quoted) src = quoted[1];
    else if (required) src = required[1];
    else if (ident) src = imageImports[ident[1]] || null;
    if (!src) return "";
    src = src.replace(/^@\/docs\//, "./").replace(/^(?!\.|https?:|\/)/, "./");
    return `![${alt}](${src})`;
  });
}

/**
 * Consume the leading import/export block of an MDX file.
 * Scoped to the header so a stray `import` line inside a code fence is never touched.
 */
function stripHeader(text, file) {
  let meta = {};
  let i = 0;
  for (;;) {
    let rest = text.slice(i);
    let blank = rest.match(/^[ \t]*\n/);
    if (blank) {
      i += blank[0].length;
      continue;
    }
    let stmt = rest.match(/^(import|export)\s[\s\S]*?;[ \t]*\n/);
    if (!stmt) break;
    let exp = stmt[0].match(/^export\s+const\s+(\w+)\s*=\s*([\s\S]*?);[ \t]*\n$/);
    if (exp) {
      let val = evalExpr(exp[2], file, `export ${exp[1]}`);
      if (typeof val === "string") meta[exp[1]] = val;
    }
    i += stmt[0].length;
  }
  return { body: text.slice(i), meta };
}

/* -------------------------------------------------------------------- driver */

const LINK_REDIRECTS = { "text-color": "color" };

function convert(file) {
  let slug = path.basename(file, ".mdx");
  let text = fs.readFileSync(path.join(SRC, file), "utf-8");
  let warnings = [];

  // remember image imports before dropping the import block
  let imageImports = {};
  for (let m of text.matchAll(/^import\s+(\w+)\s+from\s+"([^"]+\.(?:png|jpg|jpeg|svg|webp|gif))"/gm)) {
    imageImports[m[1]] = m[2];
  }

  // leading import / export block
  let { body, meta } = stripHeader(text, file);
  text = body;
  if (/^import\s/m.test(text)) {
    let stray = text.match(/^import\s.*$/m)[0];
    if (!segments(text).some((s) => s.type === "code" && s.text.includes(stray))) {
      warnings.push(`import statement outside the header: ${stray.slice(0, 50)}`);
    }
  }

  // JSX comments, prose only (a `{ /* ... */ }` pattern also occurs in CSS examples)
  text = mapProse(text, (prose) => prose.replace(/\{\s*\/\*(?:[^*]|\*(?!\/))*\*\/\s*\}/g, ""));

  // live previews: drop wholesale
  text = dropComponent(text, "Example");

  // Figure wrappers: keep the hint as a note
  text = replaceComponent(
    text,
    "Figure",
    (p, children) => {
      let hint = p.hint || p.desktopHint;
      let body = (children || "").trim();
      return hint ? `_${hint}_\n\n${body}` : body;
    },
    file,
  );

  // content.tsx components
  for (let [name, fn] of Object.entries(CONTENT_COMPONENTS)) {
    text = replaceComponent(text, name, (p, children) => fn(p, children), file);
  }

  // ApiTable
  text = replaceComponent(
    text,
    "ApiTable",
    (p) => {
      if (!Array.isArray(p.rows)) {
        warnings.push("ApiTable rows could not be evaluated");
        return "";
      }
      return `### Quick reference\n\n${apiTable(p.rows)}`;
    },
    file,
  );

  // tips -> callouts
  for (let [name, label] of Object.entries(TIPS)) {
    text = replaceComponent(
      text,
      name,
      (p, children) => {
        let body = (children ?? p.children ?? "")
          .replace(/^\{<>|<\/>\}$/g, "")
          .replace(/^\{|\}$/g, "")
          .replace(/\s+/g, " ")
          .trim();
        return `> ${label}: ${body}`;
      },
      file,
    );
  }

  // code examples
  text = replaceComponent(
    text,
    "CodeExampleGroup",
    (p, children) => {
      let names = Array.isArray(p.filenames) ? p.filenames : [];
      let blocks = [];
      let src = children || "";
      let i = 0;
      for (;;) {
        let start = findTag(src, "CodeBlock", i);
        if (start === -1) break;
        let end = tagEnd(src, start);
        let props = parseProps(src.slice(start, end).replace(/^<CodeBlock/, "").replace(/\/?>$/, ""), file);
        blocks.push(props.example);
        i = end;
      }
      if (!blocks.length) return src;
      return blocks
        .map((ex, idx) => (names[idx] ? `**${names[idx]}**\n\n` : "") + code("html", ex))
        .join("\n\n");
    },
    file,
  );
  for (let name of ["CodeBlock", "CodeExample"]) {
    text = replaceComponent(
      text,
      name,
      (p) => (p.filename ? `**${p.filename}**\n\n` : "") + code("html", p.example),
      file,
    );
  }

  // decorative / interactive-only components
  for (let name of ["Stripes", "ColorPalette", "MultiCursorPreview", "MultiCursorCode", "MultiCursorAnimation", "DynamicViewportExample"]) {
    text = dropComponent(text, name);
  }
  text = replaceComponent(text, "Iframe", (p) => (p.src ? `_Interactive demo: ${p.src}_` : ""), file);

  // pure layout wrappers: keep children
  for (let name of ["CodeExampleStack", "CodeExampleWrapper", "Resizable"]) {
    text = dropComponent(text, name, true);
  }

  // remaining raw HTML / JSX in prose (never inside code fences)
  text = mapProse(text, (prose) => {
    prose = dropDecorativeSvg(prose);
    prose = convertHtmlTables(prose);
    prose = convertHtmlHeadings(prose);
    prose = convertInlineHtml(prose);
    prose = convertJsxImages(prose, imageImports);
    return prose
      .replace(/<(details|summary)\s+[^>]*?(\/?)>/g, (_, tag, close) => `<${tag}${close}>`)
      .replace(/^\s*<\/?(div|span|figure|p)(\s[^>]*)?>\s*$/gm, "")
      .replace(/^\s*\{?\s*<\/?(div|span)(\s[^>]*)?>\s*\}?\s*$/gm, "")
      .replace(/^[ \t]*[{}][ \t]*$/gm, "");
  });

  // strip shiki annotations everywhere (code fences included) and surface fence filenames
  text = segments(text)
    .map((s) => {
      let out = stripAnnotations(s.text).replace(/^[ \t]*\[!code[^\]\n]*\][ \t]*\n?/gm, "");
      if (s.type !== "code") return out;
      let lines = out.split("\n");
      let m = lines[0].match(/^(\s*```+\s*[\w-]*)\s*\{\{\s*filename:\s*['"]([^'"]+)['"]\s*\}\}\s*$/);
      if (m) {
        lines[0] = m[1];
        return `**${m[2]}**\n\n` + lines.join("\n");
      }
      return out;
    })
    .join("\n");

  // /docs/* links -> relative .md
  text = mapProse(text, (prose) =>
    prose.replace(/\]\(\/docs\/([\w-]+)(#[\w-]+)?\)/g, (m, page, anchor) => {
      let target = fs.existsSync(path.join(SRC, `${page}.mdx`)) ? page : LINK_REDIRECTS[page];
      return target ? `](./${target}.md${anchor || ""})` : m;
    }),
  );

  // image paths stay relative to the output dir (img/ is copied alongside)
  text = text.replace(/@\/docs\/img\//g, "./img/");

  // whitespace normalisation
  text = text
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  let title = meta.title || slug;
  let front = [
    "---",
    `title: ${JSON.stringify(title)}`,
    meta.description ? `description: ${JSON.stringify(meta.description)}` : null,
    `source: ${REPO_URL}/${file}`,
    `url: https://tailwindcss.com/docs/${slug}`,
    "---",
  ]
    .filter(Boolean)
    .join("\n");

  let header = `# ${title}\n` + (meta.description ? `\n${meta.description}\n` : "");
  let md = `${front}\n\n${header}\n${text}\n`;

  // leftover JSX detection
  let leftover = new Set();
  for (let s of segments(md)) {
    if (s.type !== "prose") continue;
    for (let m of s.text.matchAll(/<\/?([A-Z][A-Za-z]*)/g)) leftover.add(m[1]);
  }
  if (leftover.size) warnings.push(`leftover JSX: ${[...leftover].join(", ")}`);

  fs.writeFileSync(path.join(OUT, `${slug}.md`), md);
  return { slug, warnings, bytes: md.length };
}

/* ---------------------------------------------------------------------- main */

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

let files = fs.readdirSync(SRC).filter((f) => f.endsWith(".mdx")).sort();
let results = files.map(convert);

// copy image assets so relative links resolve
for (let dir of ["img", "img/guides"]) {
  let from = path.join(SRC, dir);
  if (!fs.existsSync(from)) continue;
  fs.mkdirSync(path.join(OUT, dir), { recursive: true });
  for (let f of fs.readdirSync(from)) {
    let src = path.join(from, f);
    if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(OUT, dir, f));
  }
}

let withWarnings = results.filter((r) => r.warnings.length);
console.log(`converted ${results.length} files -> ${path.relative(process.cwd(), OUT)}`);
console.log(`total ${(results.reduce((a, r) => a + r.bytes, 0) / 1024).toFixed(0)} KB`);
if (withWarnings.length) {
  console.log(`\n${withWarnings.length} file(s) with warnings:`);
  for (let r of withWarnings) console.log(`  ${r.slug}: ${r.warnings.join("; ")}`);
}
