import JSZip from "jszip";
import { imageMime, isImageFile } from "./assets";

/** A project read from an Overleaf or Prism export, ready to open in the workspace. */
export type ImportedProject = {
  title: string;
  files: Record<string, string>;
  active: string;
  /** Files of the export that were left out because the workspace cannot use them yet. */
  skipped: string[];
};

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_PROJECT_CHARS = 10_000_000;
const TEXT_FILE = /\.(tex|bib|cls|sty|bst|bbx|cbx|lbx|def|cfg|clo|ldf|txt)$/i;
/** Build leftovers and system files: dropped without mentioning them. */
const NOISE =
  /(^|\/)(\.DS_Store|Thumbs\.db|README\.md|review_notes\.md|\.gitignore|\.latexmkrc|latexmkrc)$|\.(aux|log|out|toc|lof|lot|bbl|blg|fls|fdb_latexmk|synctex\.gz|synctex|nav|snm|vrb|run\.xml|bcf|idx|ind|ilg|glo|gls|glg)$/i;

type Entry = { name: string; text: () => Promise<string>; base64: () => Promise<string> };

function unsafe(name: string): boolean {
  return (
    name.startsWith("__MACOSX/") ||
    name.split("/").some((part) => part === ".." || part === ".git" || part === "")
  );
}

/** Exports often wrap everything in one folder; the project should start at its content. */
export function stripCommonRoot(names: string[]): (name: string) => string {
  const first = names[0]?.split("/")[0];
  const wrapped =
    first !== undefined &&
    names.length > 0 &&
    names.every((name) => name.includes("/") && name.split("/")[0] === first);
  return wrapped ? (name) => name.slice(first.length + 1) : (name) => name;
}

const hasDocumentClass = (text: string) => /^[^%\n]*\\documentclass\b/m.test(text);

/** The file the document starts in: main.tex, else the top-most file with \documentclass. */
export function findMainFile(files: Record<string, string>): string {
  if (files["main.tex"] !== undefined) return "main.tex";
  const tex = Object.keys(files).filter((name) => /\.tex$/i.test(name));
  const depth = (name: string) => name.split("/").length;
  const roots = tex
    .filter((name) => hasDocumentClass(files[name] ?? ""))
    .sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
  return roots[0] ?? tex.sort((a, b) => depth(a) - depth(b) || a.localeCompare(b))[0] ?? "main.tex";
}

/** The document's own title (\title{...}) in plain words, or "" when it has none. */
export function readTitle(source: string): string {
  const start = /^[^%\n]*\\title\s*(\[[^\]]*\])?\s*\{/m.exec(source);
  if (!start) return "";
  let depth = 1;
  let index = start.index + start[0].length;
  let raw = "";
  while (index < source.length && depth > 0) {
    const char = source[index] ?? "";
    if (char === "{") depth++;
    else if (char === "}") depth--;
    if (depth > 0) raw += char;
    index++;
  }
  return raw
    .replace(/(^|[^\\])%.*$/gm, "$1")
    .replace(/\\\\(\[[^\]]*\])?/g, " ")
    .replace(/\\(thanks|footnote)\s*\{[^{}]*\}/g, "")
    .replace(/\\[a-zA-Z]+\*?\s*/g, "")
    .replace(/\\(.)/g, "$1")
    .replace(/[{}~]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

async function collect(entries: Entry[], fallbackTitle: string): Promise<ImportedProject> {
  const usable = entries.filter((entry) => !unsafe(entry.name) && !NOISE.test(entry.name));
  const rename = stripCommonRoot(usable.map((entry) => entry.name));
  const files: Record<string, string> = {};
  const skipped: string[] = [];
  let total = 0;
  for (const entry of usable) {
    const name = rename(entry.name);
    if (!name) continue;
    const image = isImageFile(name);
    if (!image && !TEXT_FILE.test(name)) {
      skipped.push(name);
      continue;
    }
    const content = image
      ? `data:${imageMime(name)};base64,${await entry.base64()}`
      : await entry.text();
    total += content.length;
    if (total > MAX_PROJECT_CHARS)
      throw new Error("Das entpackte Projekt ist zu groß (max. 10 MB).");
    files[name] = content;
  }
  if (!Object.keys(files).some((name) => /\.tex$/i.test(name)))
    throw new Error("Im Export wurden keine LaTeX-Dateien (.tex) gefunden.");
  const active = findMainFile(files);
  const title = readTitle(files[active] ?? "") || fallbackTitle.trim() || "Importiertes Projekt";
  return { title, files, active, skipped: skipped.sort((a, b) => a.localeCompare(b)) };
}

/** FileReader instead of file.arrayBuffer(): older Safari versions lack the latter. */
function bytesOf(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new Error(`„${file.name}“ konnte nicht gelesen werden.`));
    reader.readAsArrayBuffer(file);
  });
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * Reads what a person downloaded from Overleaf or Prism: one ZIP, or the loose project files.
 * Nothing leaves the browser.
 */
export async function readExport(uploads: File[]): Promise<ImportedProject> {
  if (!uploads.length) throw new Error("Es wurde keine Datei ausgewählt.");
  if (uploads.reduce((sum, file) => sum + file.size, 0) > MAX_UPLOAD_BYTES)
    throw new Error("Der Export ist zu groß (max. 25 MB).");
  const archive = uploads.find((file) => /\.zip$/i.test(file.name));
  if (archive) {
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(archive);
    } catch {
      throw new Error("Die ZIP-Datei konnte nicht gelesen werden. Bitte den Export erneut herunterladen.");
    }
    const entries = Object.values(zip.files)
      .filter((entry) => !entry.dir)
      .map((entry) => ({
        name: entry.name,
        text: () => entry.async("string"),
        base64: () => entry.async("base64"),
      }));
    return collect(entries, archive.name.replace(/\.zip$/i, ""));
  }
  const entries = uploads.map((file) => ({
    name: file.webkitRelativePath || file.name,
    text: async () => new TextDecoder().decode(await bytesOf(file)),
    base64: async () => toBase64(await bytesOf(file)),
  }));
  const first = uploads.find((file) => /\.tex$/i.test(file.name)) ?? uploads[0];
  return collect(entries, (first?.name ?? "").replace(/\.[^.]+$/, ""));
}

/** Plain sentence about what was left out, or "" when everything came along. */
export function skippedNotice(skipped: string[]): string {
  if (!skipped.length) return "";
  const shown = skipped.slice(0, 3).join(", ");
  const rest = skipped.length > 3 ? ` und ${skipped.length - 3} weitere` : "";
  return `Nicht übernommen (Format wird noch nicht unterstützt): ${shown}${rest}.`;
}

// Hand-over from the move page to the workspace within one visit. Kept in memory, not in the
// browser's storage, so figures of any size arrive.
let pending: ImportedProject | null = null;
export const setPendingImport = (project: ImportedProject): void => {
  pending = project;
};
export const peekPendingImport = (): ImportedProject | null => pending;
export const clearPendingImport = (): void => {
  pending = null;
};
