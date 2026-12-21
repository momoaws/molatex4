export type BibEntry = { key: string; type: string; fields: Record<string, string> };

/** Brace-aware BibTeX reader: values may be {braced}, "quoted" or bare numbers. */
export function parseBib(text: string): BibEntry[] {
  const entries: BibEntry[] = [];
  const header = /@([a-zA-Z]+)\s*\{\s*([^,\s{}]+)\s*,/g;
  let match: RegExpExecArray | null;
  while ((match = header.exec(text))) {
    const type = (match[1] ?? "").toLowerCase();
    if (type === "comment" || type === "string" || type === "preamble") continue;
    const fields: Record<string, string> = {};
    let i = header.lastIndex;
    while (i < text.length) {
      while (i < text.length && /[\s,]/.test(text[i] ?? "")) i++;
      if (text[i] === "}" || i >= text.length) {
        i++;
        break;
      }
      const name = /^[a-zA-Z_-]+/.exec(text.slice(i, i + 40))?.[0];
      if (!name) break;
      i += name.length;
      while (i < text.length && /[\s=]/.test(text[i] ?? "")) i++;
      let value = "";
      const open = text[i];
      if (open === "{") {
        let depth = 0;
        const start = i + 1;
        for (; i < text.length; i++) {
          if (text[i] === "{") depth++;
          else if (text[i] === "}" && --depth === 0) break;
        }
        value = text.slice(start, i);
        i++;
      } else if (open === '"') {
        const start = i + 1;
        i = start;
        let depth = 0;
        for (; i < text.length; i++) {
          if (text[i] === "{") depth++;
          else if (text[i] === "}") depth--;
          else if (text[i] === '"' && depth <= 0) break;
        }
        value = text.slice(start, i);
        i++;
      } else {
        const bare = /^[^,}\s]+/.exec(text.slice(i, i + 200))?.[0] ?? "";
        value = bare;
        i += Math.max(bare.length, 1);
      }
      fields[name.toLowerCase()] = value.replace(/\s+/g, " ").trim();
    }
    entries.push({ key: match[2] ?? "", type, fields });
    header.lastIndex = Math.max(i, header.lastIndex);
  }
  return entries;
}

function formatAuthors(raw: string): string {
  const names = raw
    .split(/\s+and\s+/i)
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => {
      if (/^others$/i.test(name)) return "et al.";
      const [last, first] = name.includes(",")
        ? name.split(",").map((part) => part.trim())
        : [name.split(/\s+/).pop() ?? name, name.split(/\s+/).slice(0, -1).join(" ")];
      const initials = (first ?? "")
        .split(/[\s-]+/)
        .filter(Boolean)
        .map((part) => `${part.replace(/[{}]/g, "")[0] ?? ""}.`)
        .join(" ");
      return initials ? `${last}, ${initials}` : (last ?? name);
    });
  if (names.length > 6) return `${names.slice(0, 6).join("; ")} et al.`;
  return names.join("; ");
}

/** One reference as HTML. `render` turns LaTeX field text into safe HTML. */
export function formatBibEntry(entry: BibEntry, render: (latex: string) => string): string {
  const f = entry.fields;
  const parts: string[] = [];
  const authors = f["author"] ?? f["editor"];
  if (authors) parts.push(`${render(formatAuthors(authors))}${f["year"] ? ` (${render(f["year"])})` : ""}.`);
  else if (f["year"]) parts.push(`(${render(f["year"])}).`);
  if (f["title"]) parts.push(`${render(f["title"])}.`);
  const venue = f["journal"] ?? f["booktitle"] ?? f["publisher"] ?? f["howpublished"] ?? f["school"];
  if (venue) {
    let text = `<em>${render(venue)}</em>`;
    if (f["volume"]) text += `, ${render(f["volume"])}${f["number"] ? `(${render(f["number"])})` : ""}`;
    if (f["pages"]) text += `, ${render(f["pages"])}`;
    parts.push(`${text}.`);
  }
  const doi = f["doi"]?.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  const url = doi ? `https://doi.org/${doi}` : f["url"];
  if (url && /^https?:\/\//i.test(url)) {
    const safe = url.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    parts.push(
      `<a href="${safe}" target="_blank" rel="noreferrer noopener">${doi ? `doi:${render(doi)}` : safe}</a>`,
    );
  }
  return parts.join(" ");
}
