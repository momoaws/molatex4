import katex from "katex";
import { isImageDataUrl } from "./assets";
import { findMainFile } from "./migrate";
import { formatBibEntry, parseBib, type BibEntry } from "./bibliography";

export type OutlineItem = { title: string; level: number; file: string; line: number };
export type Diagnostic = {
  line: number;
  file: string;
  severity: "error" | "warning";
  message: string;
};
export type CompiledDocument = {
  title: string;
  author: string;
  date: string;
  abstract: string;
  body: string;
  warnings: string[];
  diagnostics: Diagnostic[];
};
export type CompileOptions = {
  /** Maps an image file name to the URL the preview should load (defaults to its data URL). */
  assetUrl?: (name: string) => string | undefined;
};

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );
}

export function resolveInputs(
  source: string,
  files: Record<string, string>,
  seen = new Set<string>(),
): string {
  return source.replace(/\\(?:input|include)\{([^}]+)\}/g, (_, path: string) => {
    const name = path.endsWith(".tex") ? path : `${path}.tex`;
    if (seen.has(name)) return `% Zirkuläre Einbindung: ${name}`;
    const text = files[name];
    if (text === undefined) return `% Datei fehlt: ${name}`;
    return resolveInputs(text, files, new Set([...seen, name]));
  });
}

export function parseOutline(files: Record<string, string>): OutlineItem[] {
  const main = findMainFile(files);
  const sourceFiles = [main, ...Object.keys(files).filter((f) => f.endsWith(".tex") && f !== main)];
  return sourceFiles.flatMap((file) =>
    (files[file] ?? "")
      .replace(/\r\n/g, "\n")
      .split("\n")
      .flatMap((line, index) => {
        const match = /\\(title|section|subsection)\*?\{([^}]+)\}/.exec(line);
        return match
          ? [
              {
                title: (match[2] ?? "").replace(/\\\s?/g, " "),
                level: match[1] === "title" ? 0 : match[1] === "section" ? 1 : 2,
                file,
                line: index + 1,
              },
            ]
          : [];
      }),
  );
}

/** Every \label{...} defined in the project, for \ref completion. */
export function collectLabels(files: Record<string, string>): string[] {
  return [
    ...new Set(
      Object.entries(files)
        .filter(([name]) => name.endsWith(".tex"))
        .flatMap(([, text]) => [...text.matchAll(/\\label\{([^}]+)\}/g)].map((m) => m[1] ?? "")),
    ),
  ];
}

export function checkLayout(source: string): string[] {
  const problems: string[] = [];
  const stack: string[] = [];
  for (const match of source.matchAll(/\\(begin|end)\{([^}]+)\}/g)) {
    if (match[1] === "begin") stack.push(match[2] ?? "");
    else if (stack.pop() !== match[2])
      problems.push(`Nicht zusammenpassende Umgebung: ${match[2]}`);
  }
  stack.forEach((name) => problems.push(`Nicht geschlossene Umgebung: ${name}`));
  if (source.split("\n").some((l) => /\S{95,}/.test(l)))
    problems.push("Lange untrennbare Zeichenfolge: mögliches Overfull \\hbox.");
  for (const match of source.matchAll(/\\begin\{figure\}([\s\S]*?)\\end\{figure\}/g)) {
    const label = /\\label\{([^}]+)\}/.exec(match[1] ?? "")?.[1];
    if (!label || !source.includes(`\\ref{${label}}`))
      problems.push(`Abbildung ohne Verweis${label ? `: ${label}` : ""}.`);
  }
  return [...new Set(problems)];
}

// ---------------------------------------------------------------------------
// Source flattening: \input files are spliced in and every line keeps its origin
// ---------------------------------------------------------------------------

type Origin = { file: string; line: number };
type Target = { text: string; id: string };
type Context = {
  files: Record<string, string>;
  assetUrl: (name: string) => string | undefined;
  origin: (offset: number) => Origin;
  diagnostics: Diagnostic[];
  labels: Map<string, Target>;
  current: Target | null;
  refs: Array<{ label: string; eq: boolean; origin: Origin }>;
  bib: Map<string, BibEntry>;
  cited: string[];
  citeAll: boolean;
  footnotes: string[];
  toc: Array<{ level: number; number: string; title: string; id: string }>;
  sections: [number, number, number];
  unnumbered: number;
  equation: number;
  figure: number;
  table: number;
  theorems: Record<string, number>;
};

const VERBATIM = /\\(begin|end)\{(verbatim|lstlisting|minted)\*?\}/;

function flatten(
  name: string,
  files: Record<string, string>,
  seen: Set<string>,
  out: { lines: string[]; origins: Origin[]; verbatim: boolean; diagnostics: Diagnostic[] },
): void {
  const push = (text: string, origin: Origin) => {
    out.lines.push(text);
    out.origins.push(origin);
  };
  (files[name] ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .forEach((raw, index) => {
      const origin = { file: name, line: index + 1 };
      const boundary = VERBATIM.exec(raw);
      if (out.verbatim || boundary?.[1] === "begin") {
        if (boundary) out.verbatim = boundary[1] === "begin" && !/\\end\{/.test(raw.slice(boundary.index + 1));
        push(raw, origin);
        return;
      }
      const line = raw.replace(/(^|[^\\])%.*$/, "$1");
      if (line !== raw && !line.trim()) return; // a comment-only line never breaks a paragraph
      const input = /\\(?:input|include)\{([^}]+)\}/.exec(line);
      if (!input) {
        push(line, origin);
        return;
      }
      const path = (input[1] ?? "").trim();
      const target = path.endsWith(".tex") ? path : `${path}.tex`;
      const before = line.slice(0, input.index);
      const after = line.slice(input.index + input[0].length);
      if (before.trim()) push(before, origin);
      if (seen.has(target))
        out.diagnostics.push({
          ...origin,
          severity: "error",
          message: `Zirkuläre Einbindung: ${target}`,
        });
      else if (files[target] === undefined)
        out.diagnostics.push({ ...origin, severity: "error", message: `Datei fehlt: ${target}` });
      else flatten(target, files, new Set([...seen, target]), out);
      if (after.trim()) push(after, origin);
    });
}

function environmentDiagnostics(lines: string[], origins: Origin[]): Diagnostic[] {
  const result: Diagnostic[] = [];
  const stack: Array<{ name: string; origin: Origin }> = [];
  let verbatim = false;
  lines.forEach((line, index) => {
    const origin = origins[index] ?? { file: "main.tex", line: index + 1 };
    for (const match of line.matchAll(/\\(begin|end)\{([^}]+)\}/g)) {
      const name = match[2] ?? "";
      const isVerbatim = /^(verbatim|lstlisting|minted)\*?$/.test(name);
      if (verbatim && !(match[1] === "end" && isVerbatim)) continue;
      if (match[1] === "begin") {
        stack.push({ name, origin });
        if (isVerbatim) verbatim = true;
      } else {
        verbatim = false;
        const matching = stack.map((open) => open.name).lastIndexOf(name);
        if (matching < 0) {
          result.push({
            ...origin,
            severity: "error",
            message: `\\end{${name}} ohne passendes \\begin{${name}}.`,
          });
          continue;
        }
        // Everything opened after the matching \begin was never closed: report it where it starts.
        for (const open of stack.splice(matching).slice(1))
          result.push({
            ...open.origin,
            severity: "error",
            message: `Umgebung „${open.name}“ wird nicht geschlossen.`,
          });
      }
    }
  });
  stack.forEach((open) =>
    result.push({
      ...open.origin,
      severity: "error",
      message: `Umgebung „${open.name}“ wird nicht geschlossen.`,
    }),
  );
  return result;
}

// ---------------------------------------------------------------------------
// Small parsing helpers
// ---------------------------------------------------------------------------

function skipSpace(text: string, i: number): number {
  while (i < text.length && /\s/.test(text[i] ?? "")) i++;
  return i;
}

/** Reads a balanced {group} that starts at text[i]; returns its content and the index after it. */
function readGroup(text: string, i: number): { content: string; end: number; start: number } | null {
  if (text[i] !== "{") return null;
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    const ch = text[j];
    if (ch === "\\") j++;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0)
      return { content: text.slice(i + 1, j), end: j + 1, start: i + 1 };
  }
  return { content: text.slice(i + 1), end: text.length, start: i + 1 };
}

function readOptional(text: string, i: number): { content: string; end: number } | null {
  if (text[i] !== "[") return null;
  let depth = 0;
  for (let j = i + 1; j < text.length; j++) {
    const ch = text[j];
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (ch === "]" && depth <= 0) return { content: text.slice(i + 1, j), end: j + 1 };
  }
  return null;
}

/** Splits at separators that are not inside {groups} or nested environments. */
function splitTopLevel(
  text: string,
  separator: (text: string, i: number) => number,
): Array<{ text: string; offset: number }> {
  const parts: Array<{ text: string; offset: number }> = [];
  let braces = 0;
  let envs = 0;
  let start = 0;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (braces === 0 && envs === 0) {
      const length = separator(text, i);
      if (length > 0) {
        parts.push({ text: text.slice(start, i), offset: start });
        i += length;
        start = i;
        continue;
      }
    }
    if (ch === "\\") {
      if (text.startsWith("\\begin{", i)) {
        envs++;
        i += 7;
      } else if (text.startsWith("\\end{", i)) {
        envs = Math.max(0, envs - 1);
        i += 5;
      } else i += 2;
      continue;
    }
    if (ch === "{") braces++;
    else if (ch === "}") braces = Math.max(0, braces - 1);
    i++;
  }
  parts.push({ text: text.slice(start), offset: start });
  return parts;
}

const rowSeparator = (text: string, i: number): number => {
  if (text[i] !== "\\" || text[i + 1] !== "\\") return 0;
  let j = i + 2;
  if (text[j] === "*") j++;
  const optional = readOptional(text, j);
  return (optional ? optional.end : j) - i;
};
const cellSeparator = (text: string, i: number): number => (text[i] === "&" ? 1 : 0);
const itemSeparator = (text: string, i: number): number =>
  text.startsWith("\\item", i) && !/[a-zA-Z]/.test(text[i + 5] ?? "") ? 5 : 0;

function findEnvEnd(
  text: string,
  env: string,
  from: number,
): { contentEnd: number; end: number } {
  const name = env.replace(/\*/g, "\\*");
  if (/^(verbatim|lstlisting|minted)/.test(env)) {
    const close = text.indexOf(`\\end{${env}}`, from);
    return close < 0
      ? { contentEnd: text.length, end: text.length }
      : { contentEnd: close, end: close + env.length + 6 };
  }
  const pattern = new RegExp(`\\\\(begin|end)\\{${name}\\}`, "g");
  pattern.lastIndex = from;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    depth += match[1] === "begin" ? 1 : -1;
    if (depth === 0) return { contentEnd: match.index, end: match.index + match[0].length };
  }
  return { contentEnd: text.length, end: text.length };
}

/** Replaces a span with blanks of the same length so later offsets still point at the right line. */
function blank(text: string, from: number, to: number): string {
  return text.slice(0, from) + text.slice(from, to).replace(/[^\n]/g, " ") + text.slice(to);
}

function math(expression: string, displayMode: boolean): string {
  return katex.renderToString(expression, { displayMode, throwOnError: false, trust: false });
}

function attrs(ctx: Context, offset: number, id?: string): string {
  const origin = ctx.origin(offset);
  return `${id ? ` id="${escapeHtml(id)}"` : ""} data-file="${escapeHtml(origin.file)}" data-line="${origin.line}"`;
}

function slug(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "-");
}

function safeUrl(url: string): string | null {
  const value = url.trim();
  return /^(https?:\/\/|mailto:)/i.test(value) ? value : null;
}

// ---------------------------------------------------------------------------
// Inline rendering
// ---------------------------------------------------------------------------

const ACCENTS: Record<string, string> = {
  '"': "\u0308",
  "'": "\u0301",
  "`": "\u0300",
  "^": "\u0302",
  "~": "\u0303",
};
const SYMBOLS: Record<string, string> = {
  LaTeX: "LaTeX",
  TeX: "TeX",
  ldots: "…",
  dots: "…",
  textbackslash: "\\",
  S: "§",
  ss: "ß",
  euro: "€",
  texteuro: "€",
  copyright: "©",
  glqq: "„",
  grqq: "“",
  quad: "\u2003",
  qquad: "\u2003\u2003",
  textbar: "|",
  textasciitilde: "~",
};
const WRAPPERS: Record<string, [string, string]> = {
  textbf: ["<strong>", "</strong>"],
  textit: ["<em>", "</em>"],
  emph: ["<em>", "</em>"],
  underline: ["<u>", "</u>"],
  texttt: ["<code>", "</code>"],
  textsc: ['<span class="paper-smallcaps">', "</span>"],
  textsuperscript: ["<sup>", "</sup>"],
  textsubscript: ["<sub>", "</sub>"],
  enquote: ["„", "“"],
  textrm: ["", ""],
  textsf: ["", ""],
  textnormal: ["", ""],
  textup: ["", ""],
  mbox: ["", ""],
  text: ["", ""],
};
/** Layout switches that have no effect on the browser preview. */
const SILENT =
  /^(noindent|centering|raggedright|raggedleft|small|footnotesize|scriptsize|tiny|normalsize|large|Large|LARGE|huge|Huge|bfseries|itshape|mdseries|upshape|rmfamily|sffamily|ttfamily|newpage|clearpage|pagebreak|medskip|bigskip|smallskip|hfill|vfill|maketitle|appendix|sloppy|par|item|protect|frontmatter|mainmatter|backmatter|nonumber|notag|indent|toprule|midrule|bottomrule|hline)$/;
const SILENT_WITH_ARGS: Record<string, number> = {
  vspace: 1,
  hspace: 1,
  setlength: 2,
  pagestyle: 1,
  thispagestyle: 1,
  color: 1,
  caption: 1,
  usepackage: 1,
  bibliographystyle: 1,
  setcounter: 2,
  addtocounter: 2,
  phantom: 1,
};
const CITE = /^(cite[a-zA-Z]*|parencite|textcite|autocite|footcite|nocite)$/;
const REF = /^(ref|eqref|autoref|cref|Cref|pageref|nameref)$/;

function renderImage(ctx: Context, options: string, name: string, offset: number): string {
  const wanted = name.trim();
  const base = wanted.split("/").pop() ?? wanted;
  const names = Object.keys(ctx.files);
  const match =
    names.find((n) => n === wanted) ??
    names.find((n) => /\.(png|jpe?g|svg|webp)$/i.test(n) && n.replace(/\.[^.]+$/, "") === wanted) ??
    names.find((n) => (n.split("/").pop() ?? n).toLowerCase() === base.toLowerCase()) ??
    names.find(
      (n) =>
        /\.(png|jpe?g|svg|webp)$/i.test(n) &&
        (n.split("/").pop() ?? n).replace(/\.[^.]+$/, "").toLowerCase() === base.toLowerCase(),
    );
  const data = match ? ctx.files[match] : undefined;
  if (!match || !isImageDataUrl(data)) {
    ctx.diagnostics.push({
      ...ctx.origin(offset),
      severity: "error",
      message: `Bilddatei „${wanted}“ fehlt im Projekt.`,
    });
    return `<span class="paper-missing-image">Bild fehlt: ${escapeHtml(wanted)}</span>`;
  }
  let width = "";
  const relative = /width\s*=\s*([\d.]*)\s*\\(?:textwidth|linewidth|columnwidth)/.exec(options);
  const absolute = /width\s*=\s*([\d.]+)\s*(cm|mm|in|pt|px|em)/.exec(options);
  const scale = /scale\s*=\s*([\d.]+)/.exec(options);
  if (relative) width = `${Math.min(100, Math.round(Number(relative[1] || 1) * 100))}%`;
  else if (absolute) width = `${absolute[1]}${absolute[2]}`;
  else if (scale) width = `${Math.min(100, Math.round(Number(scale[1]) * 100))}%`;
  const src = ctx.assetUrl(match) ?? data;
  return `<img class="paper-image" src="${escapeHtml(src)}" alt="${escapeHtml(wanted)}"${width ? ` style="width:${width}"` : ""}/>`;
}

function renderCitation(ctx: Context, name: string, notes: string[], keys: string, offset: number): string {
  const list = keys
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean);
  if (name === "nocite") {
    if (list.includes("*")) ctx.citeAll = true;
    list.forEach((key) => {
      if (ctx.bib.has(key) && !ctx.cited.includes(key)) ctx.cited.push(key);
    });
    return "";
  }
  const items = list.map((key) => {
    if (!ctx.bib.has(key)) {
      ctx.diagnostics.push({
        ...ctx.origin(offset),
        severity: "warning",
        message: `Zitat „${key}“ ist in references.bib nicht definiert.`,
      });
      return `<span class="paper-cite-missing" title="Quelle fehlt in references.bib">${escapeHtml(key)}?</span>`;
    }
    if (!ctx.cited.includes(key)) ctx.cited.push(key);
    return `<a data-target="ref-${escapeHtml(slug(key))}">${ctx.cited.indexOf(key) + 1}</a>`;
  });
  const note = (text: string | undefined) => (text ? inline(text, ctx, offset, false) : "");
  const post = note(notes[notes.length - 1]);
  const pre = notes.length > 1 ? note(notes[0]) : "";
  return `<span class="paper-cite">[${pre ? `${pre} ` : ""}${items.join(", ")}${post ? `, ${post}` : ""}]</span>`;
}

function inline(text: string, ctx: Context, pos: number, exact = true): string {
  const at = (index: number) => (exact ? pos + index : pos);
  const command = /[a-zA-Z]+\*?/y;
  let out = "";
  let i = 0;
  const group = (): { content: string; start: number } | null => {
    const found = readGroup(text, skipSpace(text, i));
    if (!found) return null;
    i = found.end;
    return { content: found.content, start: found.start };
  };
  while (i < text.length) {
    const ch = text[i] ?? "";
    if (ch === "\\") {
      const next = text[i + 1] ?? "";
      if (next === "\\") {
        i += 2;
        if (text[i] === "*") i++;
        const optional = readOptional(text, i);
        if (optional) i = optional.end;
        i = skipSpace(text, i);
        out += "<br/>";
        continue;
      }
      if (next === "(" || next === "[") {
        const close = text.indexOf(next === "(" ? "\\)" : "\\]", i + 2);
        if (close >= 0) {
          out += math(text.slice(i + 2, close), next === "[");
          i = close + 2;
          continue;
        }
      }
      command.lastIndex = i + 1;
      const word = command.exec(text)?.[0];
      if (!word) {
        const accent = ACCENTS[next];
        const letter = text[i + 2] === "{" ? text[i + 3] : text[i + 2];
        if (accent && letter && /[a-zA-Z]/.test(letter)) {
          out += escapeHtml(`${letter}${accent}`.normalize("NFC"));
          i += text[i + 2] === "{" ? 5 : 3;
        } else {
          if ("%&_#${}".includes(next) && next) out += escapeHtml(next);
          else if (next === " " || next === "\n" || next === ",") out += " ";
          i += 2;
        }
        continue;
      }
      const start = i;
      i += 1 + word.length;
      const name = word.replace(/\*$/, "");
      const wrapper = WRAPPERS[name];
      if (wrapper) {
        const arg = group();
        out += arg ? `${wrapper[0]}${inline(arg.content, ctx, at(arg.start), exact)}${wrapper[1]}` : "";
      } else if (CITE.test(name)) {
        const notes: string[] = [];
        for (let optional = readOptional(text, i); optional; optional = readOptional(text, i)) {
          notes.push(optional.content);
          i = optional.end;
        }
        out += renderCitation(ctx, name, notes, group()?.content ?? "", at(start));
      } else if (REF.test(name)) {
        const label = (group()?.content ?? "").trim();
        ctx.refs.push({ label, eq: name === "eqref", origin: ctx.origin(at(start)) });
        out += `\u0001R${ctx.refs.length - 1}\u0001`;
      } else if (name === "label") {
        const label = (group()?.content ?? "").trim();
        if (label && ctx.current) {
          if (ctx.labels.has(label))
            ctx.diagnostics.push({
              ...ctx.origin(at(start)),
              severity: "warning",
              message: `Label „${label}“ ist mehrfach definiert.`,
            });
          ctx.labels.set(label, ctx.current);
        }
      } else if (name === "footnote") {
        const arg = group();
        ctx.footnotes.push(arg ? inline(arg.content, ctx, at(arg.start), exact) : "");
        const n = ctx.footnotes.length;
        out += `<sup class="paper-footnote-mark" id="fnref-${n}"><a data-target="fn-${n}">${n}</a></sup>`;
      } else if (name === "url" || name === "href") {
        const url = group()?.content ?? "";
        const label = name === "href" ? group() : null;
        const safe = safeUrl(url);
        const shown = label
          ? inline(label.content, ctx, at(label.start), exact)
          : escapeHtml(url.trim());
        out += safe
          ? `<a class="paper-link" href="${escapeHtml(safe)}" target="_blank" rel="noreferrer noopener">${shown}</a>`
          : shown;
      } else if (name === "includegraphics") {
        const optional = readOptional(text, i);
        if (optional) i = optional.end;
        out += renderImage(ctx, optional?.content ?? "", group()?.content ?? "", at(start));
      } else if (name === "textcolor") {
        group();
        const arg = group();
        out += arg ? inline(arg.content, ctx, at(arg.start), exact) : "";
      } else if (name === "begin" || name === "end") {
        group();
        const optional = readOptional(text, i);
        if (name === "begin" && optional) i = optional.end;
      } else if (name === "newline" || name === "linebreak") {
        i = skipSpace(text, i);
        out += "<br/>";
      } else if (name === "and") {
        out += " &amp; ";
      } else if (name === "today") {
        out += escapeHtml(
          new Date().toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" }),
        );
      } else if (SYMBOLS[name] !== undefined) {
        out += escapeHtml(SYMBOLS[name] ?? "");
        if (text[i] === "{" && text[i + 1] === "}") i += 2;
        else if (/[a-zA-Z]/.test(text[skipSpace(text, i)] ?? "")) i = skipSpace(text, i);
      } else if (SILENT_WITH_ARGS[name] !== undefined) {
        const optional = readOptional(text, i);
        if (optional) i = optional.end;
        for (let n = 0; n < (SILENT_WITH_ARGS[name] ?? 0); n++) group();
      } else if (SILENT.test(name)) {
        i = skipSpace(text, i);
      } else {
        out += escapeHtml(`\\${word}`);
      }
      continue;
    }
    if (ch === "$") {
      const display = text[i + 1] === "$";
      const from = i + (display ? 2 : 1);
      let close = from;
      while (close < text.length) {
        if (text[close] === "\\") close += 2;
        else if (text[close] === "$" && (!display || text[close + 1] === "$")) break;
        else close++;
      }
      if (close < text.length) {
        out += math(text.slice(from, close), display);
        i = close + (display ? 2 : 1);
      } else {
        out += "$";
        i++;
      }
      continue;
    }
    if (ch === "{" || ch === "}") i++;
    else if (ch === "~") {
      out += "&nbsp;";
      i++;
    } else if (ch === "-" && text.startsWith("---", i)) {
      out += "—";
      i += 3;
    } else if (ch === "-" && text[i + 1] === "-") {
      out += "–";
      i += 2;
    } else if (ch === "`" && text[i + 1] === "`") {
      out += "“";
      i += 2;
    } else if (ch === "'" && text[i + 1] === "'") {
      out += "”";
      i += 2;
    } else if (ch === "\n") {
      out += " ";
      i++;
    } else {
      out += escapeHtml(ch);
      i++;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Block rendering
// ---------------------------------------------------------------------------

const BLOCK =
  /\\begin\{([a-zA-Z]+\*?)\}|\\\[|\$\$|\\(chapter|section|subsection|subsubsection|paragraph|subparagraph)(\*?)\s*(?=[[{])|\\tableofcontents(?![a-zA-Z])|\\printbibliography(?![a-zA-Z])(?:\[[^\]]*\])?|\\bibliography\{[^}]*\}|\\bibliographystyle\{[^}]*\}|\\(?:maketitle|newpage|clearpage|pagebreak)(?![a-zA-Z])|\n[ \t]*\n\s*/g;

const MATH_ENVS = /^(equation|align|gather|multline|flalign|alignat|eqnarray|displaymath|cases)$/;
const THEOREMS: Record<string, { name: string; italic: boolean; numbered: boolean }> = {
  theorem: { name: "Theorem", italic: true, numbered: true },
  lemma: { name: "Lemma", italic: true, numbered: true },
  corollary: { name: "Korollar", italic: true, numbered: true },
  proposition: { name: "Proposition", italic: true, numbered: true },
  definition: { name: "Definition", italic: false, numbered: true },
  remark: { name: "Bemerkung", italic: false, numbered: true },
  example: { name: "Beispiel", italic: false, numbered: true },
  proof: { name: "Beweis", italic: false, numbered: false },
};

/** Pulls every \label{} out of a block, registers it for `target` and blanks it in place. */
function takeLabels(ctx: Context, content: string, target: Target): string {
  let result = content;
  for (const match of content.matchAll(/\\label\{([^}]+)\}/g)) {
    ctx.labels.set((match[1] ?? "").trim(), target);
    result = blank(result, match.index, match.index + match[0].length);
  }
  return result;
}

function renderMathEnv(ctx: Context, env: string, content: string, offset: number): string {
  const starred = env.endsWith("*");
  const base = env.replace(/\*$/, "");
  const clean = (row: string) => row.replace(/\\(?:nonumber|notag)(?![a-zA-Z])/g, "");
  const labelOf = (row: string) => /\\label\{([^}]+)\}/.exec(row)?.[1]?.trim();
  const dropLabel = (row: string) => row.replace(/\\label\{[^}]+\}/g, "");
  let firstId = "";
  const number = (row: string): string => {
    const n = ++ctx.equation;
    const target = { text: String(n), id: `eq-${n}` };
    if (!firstId) firstId = target.id;
    const label = labelOf(row);
    if (label) ctx.labels.set(label, target);
    return `\\tag{${n}}`;
  };
  let expression: string;
  if (base === "equation" || base === "displaymath" || base === "cases") {
    const body = base === "cases" ? `\\begin{cases}${content}\\end{cases}` : content;
    const numbered = base === "equation" && !starred && !/\\(nonumber|notag)(?![a-zA-Z])/.test(content);
    expression = `${clean(dropLabel(body)).trim()}${numbered ? number(content) : ""}`;
  } else {
    let body = content;
    if (base === "alignat") body = body.replace(/^\s*\{[^}]*\}/, "");
    if (base === "eqnarray") body = body.replace(/&\s*([^&\\]+?)\s*&/g, "&$1 ");
    const rows = splitTopLevel(body, rowSeparator).filter((row) => row.text.trim());
    const single = base === "multline";
    const inner = base === "gather" || single ? "gather" : "align";
    const rendered = rows.map((row, index) => {
      const numbered =
        !starred &&
        !/\\(nonumber|notag)(?![a-zA-Z])/.test(row.text) &&
        (!single || index === rows.length - 1);
      const tag = numbered ? number(single ? content : row.text) : starred ? "" : "\\notag";
      return `${clean(dropLabel(row.text)).trim()}${tag}`;
    });
    expression = `\\begin{${inner}${starred ? "*" : ""}}${rendered.join("\\\\")}\\end{${inner}${starred ? "*" : ""}}`;
  }
  return `<div class="paper-equation"${attrs(ctx, offset, firstId || undefined)}>${math(expression, true)}</div>`;
}

function renderList(ctx: Context, env: string, content: string, base: number): string {
  const items = splitTopLevel(content, itemSeparator).slice(1);
  const description = env === "description";
  const tag = env === "enumerate" ? "ol" : description ? "dl" : "ul";
  const html = items
    .map((item) => {
      let text = item.text;
      let offset = item.offset;
      const optional = readOptional(text, skipSpace(text, 0));
      let label = "";
      if (optional) {
        label = inline(optional.content, ctx, base + offset, false);
        offset += optional.end;
        text = text.slice(optional.end);
      }
      const inner = renderBlocks(text, base + offset, ctx);
      const single = /^<p[^>]*>([\s\S]*)<\/p>$/.exec(inner);
      const body = single && !(single[1] ?? "").includes("<p") ? (single[1] ?? "") : inner;
      if (description) return `<dt>${label}</dt><dd>${body}</dd>`;
      return `<li>${label ? `<strong>${label}</strong> ` : ""}${body}</li>`;
    })
    .join("");
  return `<${tag} class="paper-list"${attrs(ctx, base)}>${html}</${tag}>`;
}

function renderTabular(ctx: Context, env: string, content: string, base: number): string {
  let i = 0;
  if (env !== "tabular") {
    const width = readGroup(content, skipSpace(content, i));
    if (width) i = width.end;
  }
  const position = readOptional(content, skipSpace(content, i));
  if (position) i = position.end;
  const spec = readGroup(content, skipSpace(content, i));
  const aligns: string[] = [];
  if (spec) {
    i = spec.end;
    const s = spec.content;
    for (let k = 0; k < s.length; k++) {
      const ch = s[k] ?? "";
      if (ch === "l" || ch === "c" || ch === "r") aligns.push(ch);
      else if ("pmbXLCR".includes(ch) && ch) {
        aligns.push(ch === "C" ? "c" : ch === "R" ? "r" : "l");
        const arg = readGroup(s, k + 1);
        if (arg) k = arg.end - 1;
      } else if (ch === "@" || ch === "!" || ch === ">" || ch === "<") {
        const arg = readGroup(s, k + 1);
        if (arg) k = arg.end - 1;
      }
    }
  }
  const css = (align: string | undefined) =>
    align === "c" ? "center" : align === "r" ? "right" : "left";
  const rule =
    /^\s*\\(toprule|midrule|bottomrule|hline|cline|cmidrule|addlinespace|noalign)(?![a-zA-Z])(\([^)]*\))?(\[[^\]]*\])?(\{[^}]*\})?/;
  const rows: Array<{ cells: string; above: string; below: string }> = [];
  for (const row of splitTopLevel(content.slice(i), rowSeparator)) {
    let text = row.text;
    let above = "";
    for (let match = rule.exec(text); match; match = rule.exec(text)) {
      const kind = match[1] ?? "";
      if (kind === "toprule" || kind === "bottomrule") above = "heavy";
      else if (kind !== "addlinespace" && kind !== "noalign" && !above) above = "light";
      text = text.slice(match[0].length);
    }
    if (!text.trim()) {
      const last = rows[rows.length - 1];
      if (last && above) last.below = above;
      continue;
    }
    let column = 0;
    const cells = splitTopLevel(text, cellSeparator)
      .map((cell) => {
        let value = cell.text.trim();
        let span = 1;
        let align = aligns[column];
        const multi = /^\\multicolumn\s*/.exec(value);
        if (multi) {
          const count = readGroup(value, multi[0].length);
          const format = count ? readGroup(value, skipSpace(value, count.end)) : null;
          const body = format ? readGroup(value, skipSpace(value, format.end)) : null;
          span = Math.max(1, Number(count?.content) || 1);
          align = /[lcr]/.exec(format?.content ?? "")?.[0] ?? align;
          value = body?.content ?? "";
        }
        column += span;
        return `<td style="text-align:${css(align)}"${span > 1 ? ` colspan="${span}"` : ""}>${inline(value, ctx, base + i + row.offset, false)}</td>`;
      })
      .join("");
    rows.push({ cells, above, below: "" });
  }
  const body = rows
    .map((row) => {
      const classes = [row.above && `rule-above-${row.above}`, row.below && `rule-below-${row.below}`]
        .filter(Boolean)
        .join(" ");
      return `<tr${classes ? ` class="${classes}"` : ""}>${row.cells}</tr>`;
    })
    .join("");
  return `<table class="paper-table"${attrs(ctx, base)}><tbody>${body}</tbody></table>`;
}

function renderFloat(ctx: Context, env: string, content: string, base: number): string {
  const figure = env.startsWith("figure");
  const n = figure ? ++ctx.figure : ++ctx.table;
  const target = { text: String(n), id: `${figure ? "fig" : "tab"}-${n}` };
  let body = content;
  const placement = readOptional(body, 0);
  if (placement) body = blank(body, 0, placement.end);
  body = takeLabels(ctx, body, target);
  let caption = "";
  let captionIndex = -1;
  const found = /\\caption\*?\s*(?=[[{])/.exec(body);
  if (found) {
    let i = found.index + found[0].length;
    const short = readOptional(body, i);
    if (short) i = short.end;
    const group = readGroup(body, i);
    if (group) {
      caption = inline(group.content, ctx, base + group.start);
      captionIndex = found.index;
      body = blank(body, found.index, group.end);
    }
  }
  const contentIndex = body.search(/\\begin\{tabular|\\includegraphics/);
  const previous = ctx.current;
  ctx.current = target;
  const inner = renderBlocks(body, base, ctx);
  ctx.current = previous ?? target;
  const label = `<figcaption><strong>${figure ? "Abbildung" : "Tabelle"} ${n}:</strong> ${caption}</figcaption>`;
  const above = captionIndex >= 0 && contentIndex >= 0 && captionIndex < contentIndex;
  return `<figure class="paper-float ${figure ? "paper-figure" : "paper-table-float"}"${attrs(ctx, base, target.id)}>${above ? label : ""}${inner}${above ? "" : label}</figure>`;
}

function renderTheorem(ctx: Context, env: string, content: string, base: number): string {
  const kind = THEOREMS[env.replace(/\*$/, "")] ?? { name: env, italic: false, numbered: true };
  const numbered = kind.numbered && !env.endsWith("*");
  const key = env.replace(/\*$/, "");
  const n = numbered ? (ctx.theorems[key] = (ctx.theorems[key] ?? 0) + 1) : 0;
  const target = { text: String(n), id: `thm-${key}-${n}` };
  let body = content;
  let offset = base;
  const optional = readOptional(body, skipSpace(body, 0));
  let title = "";
  if (optional) {
    title = inline(optional.content, ctx, base, false);
    body = body.slice(optional.end);
    offset += optional.end;
  }
  if (numbered) ctx.current = target;
  const inner = renderBlocks(body, offset, ctx);
  const head = `${kind.name}${numbered ? ` ${n}` : ""}${title ? ` (${title})` : ""}.`;
  return `<div class="paper-theorem${kind.italic ? " italic" : ""}"${attrs(ctx, base, numbered ? target.id : undefined)}><span class="paper-theorem-head">${head}</span> ${inner}${key === "proof" ? '<span class="paper-qed">∎</span>' : ""}</div>`;
}

function renderHeading(
  ctx: Context,
  kind: string,
  starred: boolean,
  title: { content: string; start: number },
  base: number,
  offset: number,
): string {
  const level =
    kind === "chapter" || kind === "section"
      ? 1
      : kind === "subsection"
        ? 2
        : kind === "subsubsection"
          ? 3
          : 4;
  const tag = ["h2", "h3", "h4", "h5"][level - 1] ?? "h5";
  let number = "";
  let id = `sec-u${++ctx.unnumbered}`;
  if (!starred && level <= 3) {
    ctx.sections[level - 1] = (ctx.sections[level - 1] ?? 0) + 1;
    for (let deeper = level; deeper < 3; deeper++) ctx.sections[deeper] = 0;
    number = ctx.sections.slice(0, level).join(".");
    id = `sec-${ctx.sections.slice(0, level).join("-")}`;
    ctx.current = { text: number, id };
  }
  const html = inline(title.content, ctx, base + title.start);
  if (level <= 3) ctx.toc.push({ level, number, title: html, id });
  return `<${tag}${attrs(ctx, base + offset, id)}>${number ? `${number}&nbsp;&nbsp; ` : ""}${html}</${tag}>`;
}

function renderBlocks(text: string, base: number, ctx: Context): string {
  const pattern = new RegExp(BLOCK.source, "g");
  let out = "";
  let paragraph = 0;
  const flush = (to: number) => {
    const raw = text.slice(paragraph, to);
    const lead = raw.length - raw.trimStart().length;
    if (!raw.trim()) return;
    const html = inline(raw.trim(), ctx, base + paragraph + lead);
    if (html.trim()) out += `<p${attrs(ctx, base + paragraph + lead)}>${html}</p>`;
  };
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const token = match[0];
    const index = match.index;
    if ((token === "\\[" || token === "$$") && text[index - 1] === "\\" && text[index - 2] !== "\\") {
      pattern.lastIndex = index + 1;
      continue;
    }
    if (token === "\\[" && text[index - 1] === "\\") {
      pattern.lastIndex = index + 2;
      continue; // "\\[2pt]" is a line break with spacing, not display math
    }
    let end = index + token.length;
    let block = "";
    if (match[1]) {
      const env = match[1];
      const name = env.replace(/\*$/, "");
      const close = findEnvEnd(text, env, end);
      const content = text.slice(end, close.contentEnd);
      const offset = base + end;
      if (name === "document") continue;
      flush(index);
      if (name === "abstract" || name === "thebibliography") block = "";
      else if (MATH_ENVS.test(name)) block = renderMathEnv(ctx, env, content, offset);
      else if (name === "itemize" || name === "enumerate" || name === "description")
        block = renderList(ctx, name, content, offset);
      else if (name === "figure" || name === "table") block = renderFloat(ctx, name, content, offset);
      else if (/^(tabular|tabularx|tabulary|longtable)$/.test(name))
        block = renderTabular(ctx, name === "longtable" ? "tabular" : name, content, offset);
      else if (name === "quote" || name === "quotation")
        block = `<blockquote class="paper-quote"${attrs(ctx, offset)}>${renderBlocks(content, offset, ctx)}</blockquote>`;
      else if (/^(verbatim|lstlisting|minted)$/.test(name)) {
        const code = content.replace(/^\s*\[[^\]]*\]/, "").replace(/^(\{[^}]*\})?[ \t]*\n/, "");
        block = `<pre class="paper-code"${attrs(ctx, offset)}><code>${escapeHtml(code.replace(/\s+$/, ""))}</code></pre>`;
      } else if (THEOREMS[name]) block = renderTheorem(ctx, env, content, offset);
      else if (name === "center")
        block = `<div class="paper-center">${renderBlocks(content, offset, ctx)}</div>`;
      else block = renderBlocks(content.replace(/^(\[[^\]]*\])/, (m) => " ".repeat(m.length)), offset, ctx);
      end = close.end;
    } else if (token === "\\[" || token === "$$") {
      const close = text.indexOf(token === "$$" ? "$$" : "\\]", end);
      const stop = close < 0 ? text.length : close;
      flush(index);
      block = `<div class="paper-equation"${attrs(ctx, base + index)}>${math(text.slice(end, stop).trim(), true)}</div>`;
      end = close < 0 ? text.length : close + 2;
    } else if (match[2]) {
      let i = end;
      const short = readOptional(text, i);
      if (short) i = short.end;
      const title = readGroup(text, i);
      if (!title) continue;
      flush(index);
      block = renderHeading(ctx, match[2], match[3] === "*", title, base, index);
      end = title.end;
    } else {
      flush(index);
      if (token.startsWith("\\tableofcontents")) block = "\u0001TOC\u0001";
      else if (token.startsWith("\\bibliography{") || token.startsWith("\\printbibliography"))
        block = "\u0001BIB\u0001";
    }
    out += block;
    paragraph = end;
    pattern.lastIndex = end;
  }
  flush(text.length);
  return out;
}

// ---------------------------------------------------------------------------
// Document assembly
// ---------------------------------------------------------------------------

function renderToc(ctx: Context): string {
  if (!ctx.toc.length) return "";
  const rows = ctx.toc
    .map(
      (item) =>
        `<li class="level-${item.level}"><a data-target="${escapeHtml(item.id)}"><span>${item.number}</span>${item.title}</a></li>`,
    )
    .join("");
  return `<nav class="paper-toc"><h2>Inhaltsverzeichnis</h2><ol>${rows}</ol></nav>`;
}

function renderBibliography(ctx: Context): string {
  const keys = ctx.citeAll
    ? [...ctx.cited, ...[...ctx.bib.keys()].filter((key) => !ctx.cited.includes(key))]
    : ctx.cited;
  if (!keys.length) return "";
  const render = (latex: string) => inline(latex, ctx, 0, false);
  const rows = keys
    .map((key, index) => {
      const entry = ctx.bib.get(key);
      return entry
        ? `<li id="ref-${escapeHtml(slug(key))}"><span>[${index + 1}]</span><div>${formatBibEntry(entry, render)}</div></li>`
        : "";
    })
    .join("");
  return `<section class="paper-bibliography"><h2>Literaturverzeichnis</h2><ol>${rows}</ol></section>`;
}

export function compileProject(
  files: Record<string, string>,
  options: CompileOptions = {},
): CompiledDocument {
  const main = findMainFile(files);
  const flat = { lines: [] as string[], origins: [] as Origin[], verbatim: false, diagnostics: [] as Diagnostic[] };
  flatten(main, files, new Set([main]), flat);
  const source = flat.lines.join("\n");
  const starts: number[] = [];
  let cursor = 0;
  for (const line of flat.lines) {
    starts.push(cursor);
    cursor += line.length + 1;
  }
  const origin = (offset: number): Origin => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((starts[middle] ?? 0) <= offset) low = middle;
      else high = middle - 1;
    }
    return flat.origins[low] ?? { file: main, line: 1 };
  };

  const ctx: Context = {
    files,
    assetUrl: options.assetUrl ?? (() => undefined),
    origin,
    diagnostics: [...flat.diagnostics, ...environmentDiagnostics(flat.lines, flat.origins)],
    labels: new Map(),
    current: null,
    refs: [],
    bib: new Map(
      Object.entries(files)
        .filter(([name]) => name.endsWith(".bib"))
        .flatMap(([, text]) => parseBib(text))
        .map((entry) => [entry.key, entry]),
    ),
    cited: [],
    citeAll: false,
    footnotes: [],
    toc: [],
    sections: [0, 0, 0],
    unnumbered: 0,
    equation: 0,
    figure: 0,
    table: 0,
    theorems: {},
  };

  const field = (name: string): string => {
    const found = new RegExp(`\\\\${name}\\s*(?=[\\[{])`).exec(source);
    if (!found) return "";
    let i = found.index + found[0].length;
    const short = readOptional(source, i);
    if (short) i = short.end;
    const group = readGroup(source, i);
    return group ? inline(group.content, ctx, group.start) : "";
  };
  const title = field("title");
  const author = field("author");
  const date = field("date");

  const abstractStart = source.indexOf("\\begin{abstract}");
  const abstractEnd = source.indexOf("\\end{abstract}");
  const abstract =
    abstractStart >= 0 && abstractEnd > abstractStart
      ? inline(source.slice(abstractStart + 16, abstractEnd).trim(), ctx, abstractStart + 16, false)
      : "";

  const begin = source.indexOf("\\begin{document}");
  const bodyStart = begin >= 0 ? begin + 16 : 0;
  const finish = source.indexOf("\\end{document}", bodyStart);
  let body = renderBlocks(source.slice(bodyStart, finish < 0 ? source.length : finish), bodyStart, ctx);

  const bibliography = renderBibliography(ctx);
  body = body.includes("\u0001BIB\u0001")
    ? body.replace("\u0001BIB\u0001", bibliography).replace(/\u0001BIB\u0001/g, "")
    : body + bibliography;
  body = body.replace("\u0001TOC\u0001", renderToc(ctx)).replace(/\u0001TOC\u0001/g, "");
  if (ctx.footnotes.length)
    body += `<section class="paper-footnotes"><ol>${ctx.footnotes
      .map((note, index) => `<li id="fn-${index + 1}"><span>${index + 1}</span><div>${note}</div></li>`)
      .join("")}</ol></section>`;

  const reported = new Set<number>();
  const resolve = (html: string): string =>
    html.replace(/\u0001R(\d+)\u0001/g, (_, raw: string) => {
      const index = Number(raw);
      const ref = ctx.refs[index];
      if (!ref) return "";
      const target = ctx.labels.get(ref.label);
      if (!target) {
        if (!reported.has(index)) {
          reported.add(index);
          ctx.diagnostics.push({
            ...ref.origin,
            severity: "warning",
            message: `Verweis auf „${ref.label}“ ist nicht definiert.`,
          });
        }
        return '<span class="paper-ref-missing" title="Label nicht definiert">??</span>';
      }
      const text = ref.eq ? `(${target.text})` : target.text;
      return `<a class="paper-ref" data-target="${escapeHtml(target.id)}">${escapeHtml(text)}</a>`;
    });

  const seen = new Set<string>();
  const diagnostics = () =>
    ctx.diagnostics
      .filter((d) => {
        const key = `${d.file}:${d.line}:${d.message}`;
        return seen.has(key) ? false : (seen.add(key), true);
      })
      .sort(
        (a, b) =>
          Number(b.severity === "error") - Number(a.severity === "error") ||
          a.file.localeCompare(b.file) ||
          a.line - b.line,
      );

  const result = {
    title: resolve(title),
    author: resolve(author),
    date: resolve(date),
    abstract: resolve(abstract),
    body: resolve(body),
    warnings: checkLayout(source),
  };
  return { ...result, diagnostics: diagnostics() };
}
