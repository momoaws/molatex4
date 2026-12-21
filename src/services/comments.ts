import { supabase } from "@/integrations/supabase/client";

export type ProjectComment = {
  id: string;
  parent_id: string | null;
  author_id: string;
  author_name: string;
  file: string;
  line: number;
  quote: string;
  body: string;
  resolved_at: string | null;
  created_at: string;
};
export type Thread = ProjectComment & { replies: ProjectComment[] };

const COLUMNS = "id, parent_id, author_id, author_name, file, line, quote, body, resolved_at, created_at";
export const QUOTE_LIMIT = 200;

function fail(action: string, error: { message: string }): Error {
  console.error(`${action}: ${error.message}`);
  return new Error(`${action} fehlgeschlagen. Bitte Verbindung prüfen und erneut versuchen.`);
}

/** The piece of text a comment hangs on: the first line of the selection, or the whole line. */
export function commentQuote(selection: string, lineText: string): string {
  const first = selection.split("\n").find((part) => part.trim()) ?? "";
  return (first.trim() || lineText.trim()).slice(0, QUOTE_LIMIT);
}

/**
 * The line a comment belongs to now. Lines move while people write, so the quoted text decides:
 * the line that still holds it and lies closest to where the comment was written. Without the
 * quote (the text was rewritten) the comment stays at its old line number.
 */
export function locateComment(text: string, line: number, quote: string): number {
  const lines = text.split("\n");
  const fallback = Math.max(1, Math.min(line, lines.length));
  if (!quote) return fallback;
  let best = 0;
  lines.forEach((content, index) => {
    if (!content.includes(quote)) return;
    const number = index + 1;
    if (!best || Math.abs(number - line) < Math.abs(best - line)) best = number;
  });
  return best || fallback;
}

/** Comments with their answers, oldest first. */
export function threads(comments: ProjectComment[]): Thread[] {
  return comments
    .filter((comment) => !comment.parent_id)
    .map((comment) => ({
      ...comment,
      replies: comments.filter((reply) => reply.parent_id === comment.id),
    }));
}

export async function listComments(projectId: string): Promise<ProjectComment[]> {
  const { data, error } = await supabase
    .from("project_comments")
    .select(COLUMNS)
    .eq("project_id", projectId)
    .order("created_at")
    .order("id")
    .limit(1000);
  if (error) throw fail("Kommentare laden", error);
  return data;
}

export async function addComment(
  projectId: string,
  comment: { body: string; file: string; line: number; quote: string } | { body: string; parentId: string },
): Promise<void> {
  const body = comment.body.trim().slice(0, 4000);
  if (!body) throw new Error("Bitte schreibe zuerst einen Kommentar.");
  const { error } = await supabase.from("project_comments").insert(
    "parentId" in comment
      ? { project_id: projectId, parent_id: comment.parentId, body }
      : {
          project_id: projectId,
          body,
          file: comment.file,
          line: Math.max(1, comment.line),
          quote: comment.quote.slice(0, QUOTE_LIMIT),
        },
  );
  if (error) throw fail("Kommentieren", error);
}

export async function resolveComment(id: string, resolved: boolean): Promise<void> {
  const { error } = await supabase
    .from("project_comments")
    .update({ resolved_at: resolved ? new Date().toISOString() : null })
    .eq("id", id);
  if (error) throw fail("Kommentar ändern", error);
}

export async function deleteComment(id: string): Promise<void> {
  const { error } = await supabase.from("project_comments").delete().eq("id", id);
  if (error) throw fail("Kommentar löschen", error);
}
