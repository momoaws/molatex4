import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { isImageFile } from "./assets";

export type VersionMeta = { id: string; label: string; author_name: string; created_at: string };

const META = "id, label, author_name, created_at";
/** Automatic versions are taken at most this often per project. */
export const AUTO_INTERVAL = 10 * 60_000;
export const BEFORE_RESTORE = "Vor Wiederherstellung";

function fail(action: string, error: { message: string }): Error {
  console.error(`${action}: ${error.message}`);
  return new Error(`${action} fehlgeschlagen. Bitte Verbindung prüfen und erneut versuchen.`);
}

/** Versions hold the written sources only; images stay out so they are not copied again and again. */
export function textFiles(files: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(files).filter(([name]) => !isImageFile(name)));
}

/** True when the last automatic version is at least 10 minutes old (or there is none). */
export function autoVersionDue(latest: string | null, now: number): boolean {
  return !latest || now - Date.parse(latest) >= AUTO_INTERVAL;
}

/** The project after going back to a version: its sources, with the images that are there now. */
export function restoredFiles(
  current: Record<string, string>,
  version: Record<string, string>,
): Record<string, string> {
  const images = Object.fromEntries(Object.entries(current).filter(([name]) => isImageFile(name)));
  return { ...textFiles(version), ...images };
}

export async function listVersions(projectId: string): Promise<VersionMeta[]> {
  const { data, error } = await supabase
    .from("project_versions")
    .select(META)
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .order("id")
    .limit(300);
  if (error) throw fail("Versionen laden", error);
  return data;
}

/** When the last automatic version of the project was taken. */
export async function latestAutoVersion(projectId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("project_versions")
    .select("created_at")
    .eq("project_id", projectId)
    .eq("label", "")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw fail("Versionen prüfen", error);
  return data?.created_at ?? null;
}

export async function loadVersion(id: string): Promise<Record<string, string>> {
  const { data, error } = await supabase
    .from("project_versions")
    .select("files")
    .eq("id", id)
    .maybeSingle();
  if (error) throw fail("Version laden", error);
  if (!data) throw new Error("Diese Version gibt es nicht mehr.");
  const files: Record<string, string> = {};
  if (typeof data.files === "object" && data.files !== null && !Array.isArray(data.files))
    for (const [name, text] of Object.entries(data.files)) if (typeof text === "string") files[name] = text;
  return files;
}

/**
 * Saves a version. Without a name it is an automatic one; the database skips it (null) when the
 * project already got one in the last 10 minutes.
 */
export async function saveVersion(
  projectId: string,
  title: string,
  files: Record<string, string>,
  label = "",
): Promise<VersionMeta | null> {
  const { data, error } = await supabase
    .from("project_versions")
    .insert({
      project_id: projectId,
      title: title.slice(0, 300),
      files: textFiles(files) as Json & object,
      label: label.trim().slice(0, 80),
    })
    .select(META)
    .maybeSingle();
  if (error) throw fail("Version sichern", error);
  return data;
}

/**
 * Goes back to a version. The state of right now is saved as a version of its own first, so
 * nothing is lost; if that fails, nothing is restored.
 */
export async function restoreVersion(
  options: {
    projectId: string;
    title: string;
    current: Record<string, string>;
    versionId: string;
  },
  io: { save: typeof saveVersion; load: typeof loadVersion } = { save: saveVersion, load: loadVersion },
): Promise<Record<string, string>> {
  const backup = await io.save(options.projectId, options.title, options.current, BEFORE_RESTORE);
  if (!backup) throw new Error("Der aktuelle Stand konnte nicht gesichert werden. Es wurde nichts geändert.");
  return restoredFiles(options.current, await io.load(options.versionId));
}

export type DiffLine = { type: "same" | "add" | "del"; text: string };

/** Line by line: what the version had ("del") and what is there now ("add"). */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end])
    end++;
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  const same = (text: string): DiffLine => ({ type: "same", text });
  const middle: DiffLine[] = [];
  if (x.length * y.length > 4_000_000) {
    // Too much changed to compare in detail: show the old block, then the new one.
    middle.push(...x.map((text): DiffLine => ({ type: "del", text })), ...y.map((text): DiffLine => ({ type: "add", text })));
  } else {
    const width = y.length + 1;
    const table = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--)
        table[i * width + j] =
          x[i] === y[j]
            ? (table[(i + 1) * width + j + 1] ?? 0) + 1
            : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    let i = 0;
    let j = 0;
    while (i < x.length && j < y.length) {
      if (x[i] === y[j]) {
        middle.push(same(x[i] ?? ""));
        i++;
        j++;
      } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0))
        middle.push({ type: "del", text: x[i++] ?? "" });
      else middle.push({ type: "add", text: y[j++] ?? "" });
    }
    while (i < x.length) middle.push({ type: "del", text: x[i++] ?? "" });
    while (j < y.length) middle.push({ type: "add", text: y[j++] ?? "" });
  }
  return [...a.slice(0, start).map(same), ...middle, ...a.slice(a.length - end).map(same)];
}
