import { searchArxiv, lookupArxiv } from "@/lib/arxiv.functions";
import { parseBib, type BibEntry } from "./bibliography";
import { plainText as text } from "./arxiv";
export type Citation = { key: string; missing: boolean; doi: string; file: string };
export type LiteratureSource = "crossref" | "arxiv" | "pubmed";
export const LITERATURE_SOURCES: Array<{ id: LiteratureSource; label: string }> = [
  { id: "crossref", label: "Crossref" },
  { id: "arxiv", label: "arXiv" },
  { id: "pubmed", label: "PubMed" },
];
export type LiteratureResult = {
  title: string;
  authors: string;
  year: string;
  journal: string;
  doi: string;
  /** arXiv identifier such as 2401.01234, when the entry comes from arXiv. */
  arxiv?: string;
  /** PubMed identifier, when the entry comes from PubMed. */
  pmid?: string;
};
export function bibKeys(bib: string): Set<string> {
  return new Set([...bib.matchAll(/@\w+\s*\{\s*([^,\s]+)\s*,/g)].map((m) => m[1] ?? ""));
}
export function missingCitations(source: string, bib: string): string[] {
  const keys = bibKeys(bib);
  return [
    ...new Set(
      [...source.matchAll(/\\cite(?:p|t)?(?:\[[^\]]*\])*\{([^}]+)\}/g)]
        .flatMap((m) => (m[1] ?? "").split(",").map((k) => k.trim()))
        .filter((k) => !keys.has(k)),
    ),
  ];
}
export function scanCitations(files: Record<string, string>): Citation[] {
  const bib = files["references.bib"] ?? "";
  const keys = bibKeys(bib);
  return Object.entries(files)
    .filter(([name]) => name.endsWith(".tex"))
    .flatMap(([file, text]) => {
      const cited = new Set(
        [...text.matchAll(/\\cite(?:p|t)?(?:\[[^\]]*\])*\{([^}]+)\}/g)].flatMap((m) =>
          (m[1] ?? "").split(",").map((k) => k.trim()),
        ),
      );
      return [...cited].map((key) => {
        const entry = bib.slice(bib.indexOf(`{${key},`)).split(/\n@/)[0] ?? "";
        return {
          key,
          missing: !keys.has(key),
          doi: /doi\s*=\s*[{\"]([^}\"]+)/i.exec(entry)?.[1] ?? "",
          file,
        };
      });
    });
}
export async function searchLiterature(
  query: string,
  source: LiteratureSource = "crossref",
): Promise<LiteratureResult[]> {
  if (source === "arxiv") return searchArxiv({ data: { query } });
  if (source === "pubmed") return searchPubmed(query);
  const response = await fetch(
    `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=6`,
  );
  if (!response.ok)
    throw new Error("Crossref ist gerade nicht erreichbar. Bitte erneut versuchen.");
  const data = (await response.json()) as {
    message: {
      items: Array<{
        title?: string[];
        author?: Array<{ given?: string; family?: string }>;
        published?: { "date-parts"?: number[][] };
        "container-title"?: string[];
        DOI?: string;
      }>;
    };
  };
  return data.message.items.map((item) => ({
    title: item.title?.[0] ?? "Ohne Titel",
    authors:
      item.author?.map((a) => `${a.given ?? ""} ${a.family ?? ""}`.trim()).join(", ") ??
      "Unbekannt",
    year: String(item.published?.["date-parts"]?.[0]?.[0] ?? ""),
    journal: item["container-title"]?.[0] ?? "",
    doi: item.DOI ?? "",
  }));
}
export async function verifyDoi(doi: string): Promise<boolean> {
  const response = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
  if (response.status === 404) return false;
  if (!response.ok) throw new Error("DOI-Prüfung momentan nicht verfügbar.");
  return true;
}
export function toBibTex(item: LiteratureResult, existing: string): { key: string; entry: string } {
  const safe = (v: string) => v.replace(/[{}\\]/g, "");
  const base =
    `${item.authors.split(",")[0]?.split(" ").pop() ?? "quelle"}${item.year}`
      .normalize("NFD")
      .replace(/[^a-zA-Z0-9]/g, "")
      .toLowerCase() || "quelle";
  const keys = bibKeys(existing);
  let key = base;
  let suffix = 2;
  while (keys.has(key)) key = `${base}_${suffix++}`;
  if (item.arxiv)
    return {
      key,
      entry: `@misc{${key},\n  title = {${safe(item.title)}},\n  author = {${safe(item.authors).replace(/, /g, " and ")}},\n  year = {${safe(item.year)}},\n  eprint = {${safe(item.arxiv)}},\n  archivePrefix = {arXiv}${item.doi ? `,\n  doi = {${safe(item.doi)}}` : ""}\n}`,
    };
  return {
    key,
    entry: `@article{${key},\n  title = {${safe(item.title)}},\n  author = {${safe(item.authors).replace(/, /g, " and ")}},\n  year = {${safe(item.year)}},\n  journal = {${safe(item.journal)}},\n  doi = {${safe(item.doi)}}\n}`,
  };
}

const PUBMED = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";

export async function searchPubmed(query: string): Promise<LiteratureResult[]> {
  const unavailable = new Error("PubMed ist gerade nicht erreichbar. Bitte erneut versuchen.");
  const found = await fetch(
    `${PUBMED}/esearch.fcgi?db=pubmed&retmode=json&retmax=6&sort=relevance&term=${encodeURIComponent(query)}`,
  );
  if (!found.ok) throw unavailable;
  const ids = ((await found.json()) as { esearchresult?: { idlist?: string[] } }).esearchresult?.idlist ?? [];
  if (!ids.length) return [];
  const summary = await fetch(`${PUBMED}/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(",")}`);
  if (!summary.ok) throw unavailable;
  const result = ((await summary.json()) as { result?: Record<string, unknown> }).result ?? {};
  return ids.flatMap((id) => {
    const item = result[id] as
      | {
          title?: string;
          authors?: Array<{ name?: string }>;
          pubdate?: string;
          fulljournalname?: string;
          articleids?: Array<{ idtype?: string; value?: string }>;
        }
      | undefined;
    if (!item) return [];
    return [
      {
        title: text(item.title ?? "").replace(/\.$/, "") || "Ohne Titel",
        authors: item.authors?.map((author) => author.name ?? "").filter(Boolean).join(", ") || "Unbekannt",
        year: /\d{4}/.exec(item.pubdate ?? "")?.[0] ?? "",
        journal: item.fulljournalname ?? "",
        doi: item.articleids?.find((entry) => entry.idtype === "doi")?.value ?? "",
        pmid: id,
      },
    ];
  });
}

// Does every source really exist? ---------------------------------------------------------------

export type SourceCheck = {
  status: "bestätigt" | "abweichend" | "nicht gefunden" | "nicht prüfbar";
  detail: string;
};

const words = (value: string) =>
  new Set(
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\\[a-zA-Z]+|[{}$\\]/g, " ")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2),
  );

/** How alike two titles are, from 0 (nothing in common) to 1 (the same words). */
export function titleSimilarity(a: string, b: string): number {
  const first = words(a);
  const second = words(b);
  if (!first.size || !second.size) return 0;
  let shared = 0;
  for (const word of first) if (second.has(word)) shared++;
  return shared / Math.max(first.size, second.size);
}

/**
 * Judges a source whose identifier (DOI, arXiv number) was looked up. `found` is the title the
 * register holds for it, null when the identifier does not exist. An identifier that exists but
 * belongs to a different work is the typical trace of an invented source.
 */
export function judgeIdentifier(claimed: string, found: string | null, register: string): SourceCheck {
  if (found === null)
    return { status: "nicht gefunden", detail: `${register} kennt diese Kennung nicht.` };
  if (!claimed.trim() || titleSimilarity(claimed, found) >= 0.6)
    return { status: "bestätigt", detail: `Bei ${register} gefunden: „${found}“` };
  return {
    status: "abweichend",
    detail: `Die Kennung gehört bei ${register} zu einem anderen Titel: „${found}“`,
  };
}

/** Judges a source without identifier by the best title a search returned. */
export function judgeTitle(claimed: string, candidates: Array<{ title: string; register: string }>): SourceCheck {
  let best: { title: string; register: string } | null = null;
  let score = 0;
  for (const candidate of candidates) {
    const similarity = titleSimilarity(claimed, candidate.title);
    if (similarity > score) {
      score = similarity;
      best = candidate;
    }
  }
  if (best && score >= 0.85)
    return { status: "bestätigt", detail: `Bei ${best.register} gefunden: „${best.title}“` };
  return {
    status: "nicht gefunden",
    detail:
      "In Crossref und arXiv gibt es keinen passenden Titel. Bücher und graue Literatur fehlen dort oft – bitte von Hand prüfen.",
  };
}

const arxivId = (entry: BibEntry): string => {
  const eprint = entry.fields["eprint"] ?? "";
  if (/^(\d{4}\.\d{4,5}|[a-z-]+(\.[A-Z]{2})?\/\d{7})(v\d+)?$/.test(eprint.trim())) return eprint.trim();
  const haystack = `${entry.fields["url"] ?? ""} ${entry.fields["journal"] ?? ""} ${entry.fields["note"] ?? ""}`;
  return /arxiv(?:\.org\/abs\/|:\s*)(\d{4}\.\d{4,5})/i.exec(haystack)?.[1] ?? "";
};

/** Looks one bibliography entry up in the public registers (Crossref, arXiv). */
export async function checkSource(entry: BibEntry): Promise<SourceCheck> {
  const title = entry.fields["title"] ?? "";
  const doi = (entry.fields["doi"] ?? "").replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").trim();
  if (doi) {
    const response = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
    if (response.status === 404) return judgeIdentifier(title, null, "Crossref");
    if (!response.ok) throw new Error("Crossref ist gerade nicht erreichbar.");
    const data = (await response.json()) as { message?: { title?: string[] } };
    return judgeIdentifier(title, data.message?.title?.[0] ?? "", "Crossref");
  }
  const id = arxivId(entry);
  if (id) {
    const found = await lookupArxiv({ data: { id } });
    return judgeIdentifier(title, found ? found.title : null, "arXiv");
  }
  if (!title.trim())
    return { status: "nicht prüfbar", detail: "Der Eintrag hat weder Titel noch DOI." };
  const response = await fetch(
    `https://api.crossref.org/works?rows=3&query.bibliographic=${encodeURIComponent(
      `${title} ${entry.fields["author"]?.split(/\s+and\s+/i)[0] ?? ""}`.trim(),
    )}`,
  );
  if (!response.ok) throw new Error("Crossref ist gerade nicht erreichbar.");
  const data = (await response.json()) as { message?: { items?: Array<{ title?: string[] }> } };
  const candidates = (data.message?.items ?? []).map((item) => ({
    title: item.title?.[0] ?? "",
    register: "Crossref",
  }));
  const first = judgeTitle(title, candidates);
  if (first.status === "bestätigt") return first;
  const preprints = await searchArxiv({ data: { query: title } }).catch(() => []);
  return judgeTitle(title, [
    ...candidates,
    ...preprints.map((item) => ({ title: item.title, register: "arXiv" })),
  ]);
}

// Zotero ---------------------------------------------------------------------------------------

export const ZOTERO_STORAGE_KEY = "latex-studio-zotero";

/** Adds the entries of `incoming` whose key the bibliography does not have yet. */
export function mergeBib(existing: string, incoming: string): { text: string; added: number; skipped: number } {
  const keys = bibKeys(existing);
  const fresh: string[] = [];
  let skipped = 0;
  for (const raw of incoming.split(/\n(?=@)/)) {
    const key = /^@\w+\s*\{\s*([^,\s]+)\s*,/.exec(raw.trim())?.[1];
    if (!key) continue;
    if (keys.has(key)) {
      skipped++;
      continue;
    }
    keys.add(key);
    fresh.push(raw.trim());
  }
  return {
    text: fresh.length ? `${existing.trimEnd()}${existing.trim() ? "\n\n" : ""}${fresh.join("\n\n")}\n` : existing,
    added: fresh.length,
    skipped,
  };
}

/** Reads a personal Zotero library as BibTeX (at most 1000 entries), straight from this browser. */
export async function fetchZotero(userId: string, apiKey: string): Promise<string> {
  if (!/^\d+$/.test(userId.trim())) throw new Error("Die Zotero-Benutzer-ID besteht nur aus Ziffern.");
  let all = "";
  for (let start = 0; start < 1000; start += 100) {
    const response = await fetch(
      `https://api.zotero.org/users/${userId.trim()}/items?format=bibtex&limit=100&start=${start}&itemType=-attachment%20%7C%7C%20note`,
      { headers: { "Zotero-API-Key": apiKey.trim(), "Zotero-API-Version": "3" } },
    );
    if (response.status === 403 || response.status === 401)
      throw new Error("Zotero lehnt den Schlüssel ab. Bitte Benutzer-ID und Schlüssel (Lesezugriff auf die Bibliothek) prüfen.");
    if (!response.ok) throw new Error("Zotero ist gerade nicht erreichbar. Bitte erneut versuchen.");
    const page = (await response.text()).trim();
    if (!page) break;
    all += `${all ? "\n\n" : ""}${page}`;
    if (parseBib(page).length < 100) break;
  }
  return all;
}
