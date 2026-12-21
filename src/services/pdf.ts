import { dataUrlBase64, isImageDataUrl, isImageFile } from "./assets";
import { findMainFile } from "./migrate";

/** The outside service that turns the project into a real PDF. Visitors agree before first use. */
export const PDF_SERVICE = {
  name: "latex.ytotech.com",
  url: "https://latex.ytotech.com/builds/sync",
} as const;
const CONSENT_KEY = "latex-studio-pdf-consent";

export type PdfCompiler = "pdflatex" | "xelatex" | "lualatex";
type Resource =
  | { main: true; content: string }
  | { path: string; content: string }
  | { path: string; file: string };
export type PdfRequest = { compiler: PdfCompiler; resources: Resource[] };

/** Documents that load system fonts need XeLaTeX, Lua code needs LuaLaTeX, everything else pdfLaTeX. */
export function pickCompiler(source: string): PdfCompiler {
  const code = source.replace(/(^|[^\\])%.*$/gm, "$1");
  if (/\\(usepackage|RequirePackage)(\[[^\]]*\])?\{[^}]*\b(luacode|luatextra|luaotfload)\b/.test(code) || /\\directlua\b/.test(code))
    return "lualatex";
  if (/\\(usepackage|RequirePackage)(\[[^\]]*\])?\{[^}]*\b(fontspec|unicode-math|polyglossia|xeCJK)\b/.test(code))
    return "xelatex";
  return "pdflatex";
}

/** Everything the document needs, and nothing else: sources as text, images as their bytes. */
export function buildPdfRequest(files: Record<string, string>): PdfRequest {
  const main = findMainFile(files);
  const source = files[main];
  if (source === undefined || !source.trim()) throw new PdfError("Das Projekt hat keine LaTeX-Hauptdatei.");
  const resources: Resource[] = [{ main: true, content: source }];
  for (const [path, value] of Object.entries(files)) {
    if (path === main) continue;
    if (isImageFile(path)) {
      if (isImageDataUrl(value)) resources.push({ path, file: dataUrlBase64(value) });
    } else resources.push({ path, content: value });
  }
  return { compiler: pickCompiler(source), resources };
}

export class PdfError extends Error {
  constructor(
    message: string,
    readonly log = "",
  ) {
    super(message);
  }
}

/** The lines of a TeX log a person needs: each error ("! ...") with the line it points to. */
export function errorLines(log: string): string[] {
  const lines = log.replace(/\r\n/g, "\n").split("\n");
  const found: string[] = [];
  lines.forEach((line, index) => {
    if (!line.startsWith("!")) return;
    const where = lines.slice(index + 1, index + 8).find((next) => /^l\.\d+/.test(next));
    found.push(where ? `${line.slice(1).trim()} (Zeile ${/^l\.(\d+)/.exec(where)?.[1] ?? "?"})` : line.slice(1).trim());
  });
  return [...new Set(found)].slice(0, 8);
}

export async function compilePdf(files: Record<string, string>, signal?: AbortSignal): Promise<Blob> {
  const request = buildPdfRequest(files);
  let response: Response;
  try {
    response = await fetch(PDF_SERVICE.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if ((error as DOMException).name === "AbortError") throw error;
    throw new PdfError(`Der LaTeX-Dienst ${PDF_SERVICE.name} ist gerade nicht erreichbar. Bitte später erneut versuchen.`);
  }
  if (response.ok && (response.headers.get("content-type") ?? "").includes("application/pdf"))
    return response.blob();
  let log = "";
  try {
    const answer: unknown = await response.json();
    if (typeof answer === "object" && answer !== null) {
      const record = answer as Record<string, unknown>;
      const texLogs = record["log_files"];
      const parts =
        typeof texLogs === "object" && texLogs !== null
          ? Object.values(texLogs).filter((part): part is string => typeof part === "string")
          : [];
      const fallback = record["logs"];
      log = parts.length ? parts.join("\n") : typeof fallback === "string" ? fallback : "";
    }
  } catch {
    /* No readable answer: the generic message below still explains what happened. */
  }
  throw new PdfError(
    errorLines(log).length
      ? "LaTeX hat Fehler gemeldet, deshalb wurde kein PDF erstellt."
      : "Das PDF konnte nicht erstellt werden.",
    log,
  );
}

export function hasPdfConsent(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === "yes";
  } catch {
    return false;
  }
}
export function savePdfConsent(): void {
  try {
    localStorage.setItem(CONSENT_KEY, "yes");
  } catch {
    /* Without storage the question simply comes again next time. */
  }
}
