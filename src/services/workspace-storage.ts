import { BUILTIN, isProvider, type AiChoice, type ProviderId } from "./ai";
import { isImageDataUrl, isImageFile, splitFiles } from "./assets";
import type { CloudLink } from "./cloud";
import type { Message } from "./gemini";

export const WORKSPACE_STORAGE_KEY = "latex-studio-workspace";
/** Images are kept under their own key so typing never rewrites megabytes of image data. */
export const ASSETS_STORAGE_KEY = "latex-studio-assets";
/** The visitor's own AI keys: kept in this browser only, never sent to the cloud database. */
export const GEMINI_STORAGE_KEY = "latex-studio-gemini";
export const CLOUD_LINK_STORAGE_KEY = "latex-studio-cloud-link";
export const LAYOUT_STORAGE_KEY = "latex-studio-layout";

export type SavedWorkspace = {
  files: Record<string, string>;
  active: string;
  title: string;
  messages: Message[];
  mode: string;
};
export type SavedLayout = { dock: "bottom" | "right"; swapped: boolean; sidebar: boolean };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads the saved project synchronously so the editor mounts with it. Never holds the API key. */
export function loadWorkspace(): Partial<SavedWorkspace> | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const result: Partial<SavedWorkspace> = {};
    const savedFiles = parsed["files"];
    if (isRecord(savedFiles)) {
      const files: Record<string, string> = {};
      for (const [name, text] of Object.entries(savedFiles))
        if (typeof text === "string") files[name] = text;
      if (Object.keys(files).length > 0) {
        result.files = { ...files, ...loadAssets() };
        const active = parsed["active"];
        if (typeof active === "string" && files[active] !== undefined) result.active = active;
      }
    }
    const title = parsed["title"];
    if (typeof title === "string" && title.trim()) result.title = title;
    const mode = parsed["mode"];
    if (typeof mode === "string" && mode) result.mode = mode;
    const messages = parsed["messages"];
    if (Array.isArray(messages))
      result.messages = messages.filter(
        (m): m is Message =>
          isRecord(m) &&
          (m["role"] === "user" || m["role"] === "assistant") &&
          typeof m["content"] === "string",
      );
    return result;
  } catch {
    /* Storage can be unavailable in private Safari, or hold damaged data. */
    return null;
  }
}

function loadAssets(): Record<string, string> {
  const images: Record<string, string> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(ASSETS_STORAGE_KEY) ?? "{}");
    if (isRecord(parsed))
      for (const [name, value] of Object.entries(parsed))
        if (isImageFile(name) && typeof value === "string" && isImageDataUrl(value))
          images[name] = value;
  } catch {
    /* Damaged image data must not block the text project. */
  }
  return images;
}

/** Saves the text project (never the images, see saveAssets). False when the browser refused. */
export function saveWorkspace(workspace: SavedWorkspace): boolean {
  try {
    localStorage.setItem(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({ ...workspace, files: splitFiles(workspace.files).text }),
    );
    return true;
  } catch {
    /* Quota or private mode: the project stays usable in memory. */
    return false;
  }
}

/** Saves the uploaded images. False when they exceed what the browser can store. */
export function saveAssets(files: Record<string, string>): boolean {
  try {
    const { images } = splitFiles(files);
    if (Object.keys(images).length) localStorage.setItem(ASSETS_STORAGE_KEY, JSON.stringify(images));
    else localStorage.removeItem(ASSETS_STORAGE_KEY);
    return true;
  } catch {
    try {
      localStorage.removeItem(ASSETS_STORAGE_KEY); // never leave a stale, partial image set behind
    } catch {
      /* Nothing more to do without storage. */
    }
    return false;
  }
}

export function clearWorkspace(): void {
  try {
    localStorage.removeItem(ASSETS_STORAGE_KEY);
    localStorage.removeItem(WORKSPACE_STORAGE_KEY);
  } catch {
    /* Nothing to clear without storage. */
  }
}

export function loadLayout(): SavedLayout {
  const layout: SavedLayout = { dock: "bottom", swapped: false, sidebar: true };
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return layout;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return layout;
    return {
      dock: parsed["dock"] === "right" ? "right" : "bottom",
      swapped: Boolean(parsed["swapped"]),
      sidebar: parsed["sidebar"] !== false,
    };
  } catch {
    return layout;
  }
}

export function saveLayout(layout: SavedLayout): void {
  try {
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    /* Layout stays usable without storage. */
  }
}

export type AiConfig = {
  /** "builtin" is the AI that needs no key; every other value is a provider with the visitor's key. */
  provider: AiChoice;
  keys: Partial<Record<ProviderId, string>>;
  models: Partial<Record<ProviderId, string>>;
};

const strings = (value: unknown): Partial<Record<ProviderId, string>> => {
  const result: Partial<Record<ProviderId, string>> = {};
  if (isRecord(value))
    for (const [id, text] of Object.entries(value))
      if (isProvider(id) && typeof text === "string" && text) result[id] = text;
  return result;
};

/** The visitor's own keys and chosen models per provider, kept in this browser only. */
export function loadAiConfig(): AiConfig {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(GEMINI_STORAGE_KEY) ?? "{}");
    if (isRecord(parsed)) {
      // Saved before other providers existed: one Gemini key and model.
      if (typeof parsed["apiKey"] === "string" && typeof parsed["model"] === "string")
        return {
          provider: "gemini",
          keys: { gemini: parsed["apiKey"] },
          models: { gemini: parsed["model"] },
        };
      const provider = parsed["provider"];
      if (isProvider(provider) || provider === BUILTIN)
        return { provider, keys: strings(parsed["keys"]), models: strings(parsed["models"]) };
    }
  } catch {
    /* Without storage the key is simply asked for again. */
  }
  return { provider: BUILTIN, keys: {}, models: {} };
}

export function saveAiConfig(config: AiConfig): void {
  try {
    if (Object.keys(config.keys).length || config.provider !== BUILTIN) localStorage.setItem(GEMINI_STORAGE_KEY, JSON.stringify(config));
    else localStorage.removeItem(GEMINI_STORAGE_KEY);
  } catch {
    /* The key still works for this visit. */
  }
}

export function loadCloudLink(): CloudLink | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CLOUD_LINK_STORAGE_KEY) ?? "null");
    if (
      isRecord(parsed) &&
      typeof parsed["userId"] === "string" &&
      typeof parsed["projectId"] === "string" &&
      typeof parsed["syncedAt"] === "string"
    )
      return {
        userId: parsed["userId"],
        projectId: parsed["projectId"],
        syncedAt: parsed["syncedAt"],
        dirty: parsed["dirty"] === true,
        ...(Array.isArray(parsed["dirtyParts"])
          ? { dirtyParts: parsed["dirtyParts"].filter((part): part is string => typeof part === "string") }
          : {}),
      };
  } catch {
    /* No link: the project is treated as local. */
  }
  return null;
}

export function saveCloudLink(link: CloudLink | null): void {
  try {
    if (link) localStorage.setItem(CLOUD_LINK_STORAGE_KEY, JSON.stringify(link));
    else localStorage.removeItem(CLOUD_LINK_STORAGE_KEY);
  } catch {
    /* Sync still works for this visit. */
  }
}
