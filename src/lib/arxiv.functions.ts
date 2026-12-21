import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { parseArxiv } from "@/services/arxiv";
import type { LiteratureResult } from "@/services/citations";

// arXiv does not let browsers read its answers, so these two public look-ups go through the
// server. They only ever ask arXiv and return public catalogue data.

async function ask(parameters: string): Promise<LiteratureResult[]> {
  const response = await fetch(`https://export.arxiv.org/api/query?${parameters}`);
  if (!response.ok) throw new Error("arXiv ist gerade nicht erreichbar. Bitte erneut versuchen.");
  return parseArxiv(await response.text());
}

export const searchArxiv = createServerFn({ method: "GET" })
  .inputValidator((data) => z.object({ query: z.string().trim().min(1).max(300) }).parse(data))
  .handler(({ data }) =>
    ask(`max_results=6&search_query=${encodeURIComponent(`all:${data.query.replace(/[":()]/g, " ")}`)}`),
  );

export const lookupArxiv = createServerFn({ method: "GET" })
  .inputValidator((data) =>
    z.object({ id: z.string().regex(/^(\d{4}\.\d{4,5}|[a-z-]+(\.[A-Z]{2})?\/\d{7})(v\d+)?$/) }).parse(data),
  )
  .handler(async ({ data }) => (await ask(`id_list=${encodeURIComponent(data.id)}`))[0] ?? null);
