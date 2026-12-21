import type { LiteratureResult } from "./citations";

/** Text of an XML or HTML fragment without tags and entities. */
export const plainText = (value: string) =>
  value
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

/** Reads the entries of an arXiv answer (Atom feed). */
export function parseArxiv(xml: string): LiteratureResult[] {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap((match) => {
    const entry = match[1] ?? "";
    const id = /<id>\s*https?:\/\/arxiv\.org\/abs\/([^<\s]+?)(?:v\d+)?\s*<\/id>/.exec(entry)?.[1];
    if (!id) return [];
    return [
      {
        title: plainText(/<title>([\s\S]*?)<\/title>/.exec(entry)?.[1] ?? "") || "Ohne Titel",
        authors:
          [...entry.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => plainText(m[1] ?? "")).join(", ") ||
          "Unbekannt",
        year: /<published>(\d{4})/.exec(entry)?.[1] ?? "",
        journal: plainText(/<arxiv:journal_ref[^>]*>([\s\S]*?)<\/arxiv:journal_ref>/.exec(entry)?.[1] ?? "") || "arXiv",
        doi: plainText(/<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/.exec(entry)?.[1] ?? ""),
        arxiv: id,
      },
    ];
  });
}
