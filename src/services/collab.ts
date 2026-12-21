import { isImageFile } from "./assets";
import type { ProjectData } from "./cloud";

/** Marks in a cloud link's dirty list that are not file names. */
export const TITLE_PART = "#title";
export const MESSAGES_PART = "#messages";

const lines = (text: string) => text.split("\n");

/**
 * Three-way merge of one text file by lines. Each side's change is the block between the lines
 * it shares with the base at the start and at the end. Null when both blocks touch the same lines.
 */
export function mergeText(base: string, local: string, remote: string): string | null {
  if (local === remote) return local;
  if (local === base) return remote;
  if (remote === base) return local;
  const b = lines(base);
  const region = (text: string) => {
    const t = lines(text);
    let start = 0;
    while (start < b.length && start < t.length && b[start] === t[start]) start++;
    let end = 0;
    while (
      end < b.length - start &&
      end < t.length - start &&
      b[b.length - 1 - end] === t[t.length - 1 - end]
    )
      end++;
    return { start, end: b.length - end, insert: t.slice(start, t.length - end) };
  };
  const l = region(local);
  const r = region(remote);
  const [first, second] = l.start <= r.start ? [l, r] : [r, l];
  const sameSpot =
    first.start === first.end && second.start === second.end && first.start === second.start;
  if (first.end > second.start || sameSpot) return null;
  return [
    ...b.slice(0, first.start),
    ...first.insert,
    ...b.slice(first.end, second.start),
    ...second.insert,
    ...b.slice(second.end),
  ].join("\n");
}

const sameFiles = (a: Record<string, string>, b: Record<string, string>) => {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
};

/**
 * Combines the local copy with what someone else saved, using the last state both sides shared.
 * Without a base the local copy wins wherever the two differ. `conflicts` names files both sides
 * changed in the same lines; there the local version is kept. `pending` tells whether the merged
 * project still differs from the remote one and has to be saved.
 */
export function mergeProject(
  base: ProjectData | null,
  local: ProjectData,
  remote: ProjectData,
): {
  merged: ProjectData;
  conflicts: string[];
  pending: { files: boolean; messages: boolean; title: boolean };
} {
  const conflicts: string[] = [];
  const files: Record<string, string> = {};
  const names = new Set([...Object.keys(local.files), ...Object.keys(remote.files)]);
  for (const name of names) {
    const l = local.files[name];
    const r = remote.files[name];
    const b = base?.files[name];
    let value: string | undefined;
    if (l === r) value = l;
    else if (!base) value = l ?? r;
    else if (l === b) value = r;
    else if (r === b) value = l;
    else {
      const text =
        l !== undefined && r !== undefined && b !== undefined && !isImageFile(name)
          ? mergeText(b, l, r)
          : null;
      if (text === null) conflicts.push(name);
      value = text ?? l ?? r;
    }
    if (value !== undefined) files[name] = value;
  }
  const mergedFiles = sameFiles(files, local.files)
    ? local.files
    : sameFiles(files, remote.files)
      ? remote.files
      : files;

  const text = (value: unknown) => JSON.stringify(value);
  const localMessages = text(local.messages);
  const remoteMessages = text(remote.messages);
  const keepLocalMessages =
    localMessages === remoteMessages || !base || text(base.messages) !== localMessages;
  const messages = keepLocalMessages ? local.messages : remote.messages;
  const title = !base || local.title !== base.title ? local.title : remote.title;
  const active =
    mergedFiles[local.active] !== undefined
      ? local.active
      : mergedFiles["main.tex"] !== undefined
        ? "main.tex"
        : (Object.keys(mergedFiles)[0] ?? "main.tex");

  return {
    merged: { title, files: mergedFiles, active, messages },
    conflicts,
    pending: {
      files: !sameFiles(mergedFiles, remote.files),
      messages: keepLocalMessages && localMessages !== remoteMessages,
      title: title !== remote.title,
    },
  };
}

/** Which parts of the project differ from the last saved state: file names, title, chat. */
export function changedParts(base: ProjectData, local: ProjectData): string[] {
  const parts: string[] = [];
  if (base.files !== local.files)
    for (const name of new Set([...Object.keys(base.files), ...Object.keys(local.files)]))
      if (base.files[name] !== local.files[name]) parts.push(name);
  if (base.title !== local.title) parts.push(TITLE_PART);
  if (base.messages !== local.messages) parts.push(MESSAGES_PART);
  return parts;
}

/**
 * After a reload the last shared state is gone, only the list of locally changed parts is left.
 * This rebuilds a base that makes the merge keep exactly those parts and take everything else
 * from the remote copy. Without a list every part counts as changed locally.
 */
export function baseFromDirtyParts(
  local: ProjectData,
  remote: ProjectData,
  dirty: string[] | undefined,
): ProjectData {
  if (!dirty) return remote;
  const changed = new Set(dirty);
  const files: Record<string, string> = {};
  for (const name of new Set([...Object.keys(local.files), ...Object.keys(remote.files)])) {
    const value = changed.has(name) ? remote.files[name] : local.files[name];
    if (value !== undefined) files[name] = value;
  }
  return {
    files,
    title: changed.has(TITLE_PART) ? remote.title : local.title,
    messages: changed.has(MESSAGES_PART) ? remote.messages : local.messages,
    active: local.active,
  };
}
