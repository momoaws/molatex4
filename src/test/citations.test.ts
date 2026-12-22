import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkSource,
  fetchZotero,
  mergeBib,
  searchPubmed,
  type LiteratureResult,
} from "../services/citations";
import type { BibEntry } from "../services/bibliography";

const arxiv = vi.hoisted(() => ({
  searchArxiv: vi.fn<(...args: never[]) => Promise<LiteratureResult[]>>(),
  lookupArxiv: vi.fn(),
}));

vi.mock("@/lib/arxiv.functions", () => arxiv);

describe("Literaturdienste", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("does not label a source as missing when arXiv cannot be reached", async () => {
    globalThis.fetch = vi.fn(async () => Response.json({ message: { items: [] } })) as typeof fetch;
    arxiv.searchArxiv.mockRejectedValue(new Error("arXiv nicht erreichbar"));
    const entry: BibEntry = {
      key: "quelle2026",
      type: "article",
      fields: { title: "Eine Quelle ohne DOI" },
    };

    await expect(checkSource(entry)).rejects.toThrow("arXiv nicht erreichbar");
  });

  it("checks a DOI against Crossref and detects a mismatched title", async () => {
    globalThis.fetch = vi.fn(async () =>
      Response.json({ message: { title: ["Ein anderer tatsächlicher Titel"] } }),
    ) as typeof fetch;
    const result = await checkSource({
      key: "fake",
      type: "article",
      fields: { title: "Ein erfundener Titel", doi: "10.1234/example" },
    });

    expect(result.status).toBe("abweichend");
  });

  it("searches PubMed and maps records into literature results", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ esearchresult: { idlist: ["123"] } }))
      .mockResolvedValueOnce(
        Response.json({
          result: {
            123: {
              title: "Ein medizinischer Titel.",
              authors: [{ name: "Ada Beispiel" }],
              pubdate: "2024 Jan",
              fulljournalname: "Fachzeitschrift",
              articleids: [{ idtype: "doi", value: "10.1234/pubmed" }],
            },
          },
        }),
      );
    globalThis.fetch = fetchMock as typeof fetch;

    await expect(searchPubmed("Forschung")).resolves.toEqual([
      {
        title: "Ein medizinischer Titel",
        authors: "Ada Beispiel",
        year: "2024",
        journal: "Fachzeitschrift",
        doi: "10.1234/pubmed",
        pmid: "123",
      },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("imports Zotero BibTeX with its read key and skips duplicate bibliography keys", async () => {
    const bibtex = "@article{weber2024,\n  title = {Ein Paper}\n}";
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(bibtex),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    await expect(fetchZotero("12345", "read-key")).resolves.toBe(bibtex);
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("Zotero-API-Key")).toBe(
      "read-key",
    );

    const existing = "@article{weber2024,\n  title = {Schon vorhanden}\n}";
    expect(mergeBib(existing, bibtex)).toEqual({ text: existing, added: 0, skipped: 1 });
  });
});
