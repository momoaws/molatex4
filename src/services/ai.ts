import {
  fetchModels as fetchGeminiModels,
  readEvents,
  streamGemini,
  systemPrompt,
  type ImageInput,
  type Message,
} from "./gemini";

export type ProviderId = "gemini" | "groq" | "cerebras" | "openrouter" | "mistral" | "deepseek";

type Provider = {
  label: string;
  /** Who receives the context when this provider is used. */
  company: string;
  /** Where a visitor creates their own key. */
  keyUrl: string;
  note: string;
  /** OpenAI-compatible endpoint; Gemini uses its own API. */
  base?: string;
};

export const PROVIDER_IDS: ProviderId[] = ["groq", "cerebras", "gemini", "openrouter", "mistral", "deepseek"];

export const PROVIDERS: Record<ProviderId, Provider> = {
  groq: {
    label: "Groq",
    company: "Groq",
    keyUrl: "https://console.groq.com/keys",
    note: "Sehr schnelle Antworten mit offenen Modellen.",
    base: "https://api.groq.com/openai/v1",
  },
  cerebras: {
    label: "Cerebras",
    company: "Cerebras",
    keyUrl: "https://cloud.cerebras.ai",
    note: "Sehr schnelle Antworten mit offenen Modellen.",
    base: "https://api.cerebras.ai/v1",
  },
  gemini: {
    label: "Gemini",
    company: "Google Gemini",
    keyUrl: "https://aistudio.google.com/apikey",
    note: "Googles Modelle, auch für angehängte Bilder.",
  },
  openrouter: {
    label: "OpenRouter",
    company: "OpenRouter",
    keyUrl: "https://openrouter.ai/settings/keys",
    note: "Viele Modelle verschiedener Hersteller; hier werden nur die kostenlosen gelistet.",
    base: "https://openrouter.ai/api/v1",
  },
  mistral: {
    label: "Mistral",
    company: "Mistral AI",
    keyUrl: "https://console.mistral.ai/api-keys",
    note: "Europäische Modelle von Mistral.",
    base: "https://api.mistral.ai/v1",
  },
  deepseek: {
    label: "DeepSeek",
    company: "DeepSeek",
    keyUrl: "https://platform.deepseek.com/api_keys",
    note: "DeepSeeks eigene Modelle; das Chat-Modell steht vor dem langsameren Denkmodell.",
    base: "https://api.deepseek.com",
  },
};

/** The AI that works without a key of one's own: answered by the app for signed-in people. */
export const BUILTIN = "builtin";
export type AiChoice = ProviderId | typeof BUILTIN;
export const BUILTIN_DAILY_LIMIT = 40;

export const isProvider = (value: unknown): value is ProviderId =>
  typeof value === "string" && value in PROVIDERS;

/** Small, fast chat models first; within a group the newest name first. */
function speed(name: string): number {
  if (/reason|thinking/i.test(name)) return -1;
  if (/instant|flash-lite|-8b|:8b|nano|small|mini|20b/i.test(name)) return 2;
  if (/flash|-32b|medium|haiku/i.test(name)) return 1;
  return 0;
}

const NOT_CHAT = /whisper|tts|guard|embed|moderation|ocr|speech|transcribe|orpheus|playai|rerank/i;

type ModelEntry = {
  id?: unknown;
  pricing?: { prompt?: unknown; completion?: unknown };
  capabilities?: { completion_chat?: unknown };
};

/** Picks the chat models a provider lists. For OpenRouter only the ones that cost nothing. */
export function chatModels(provider: ProviderId, entries: ModelEntry[]): string[] {
  return entries
    .filter((entry): entry is ModelEntry & { id: string } => typeof entry.id === "string")
    .filter((entry) => !NOT_CHAT.test(entry.id))
    .filter(
      (entry) =>
        provider !== "openrouter" ||
        (Number(entry.pricing?.prompt) === 0 && Number(entry.pricing?.completion) === 0),
    )
    .filter((entry) => provider !== "mistral" || entry.capabilities?.completion_chat !== false)
    .map((entry) => entry.id)
    .filter((id, index, list) => list.indexOf(id) === index)
    .sort((a, b) => speed(b) - speed(a) || b.localeCompare(a, undefined, { numeric: true }));
}

export async function fetchModels(provider: ProviderId, apiKey: string): Promise<string[]> {
  const base = PROVIDERS[provider].base;
  if (!base) return fetchGeminiModels(apiKey);
  const response = await fetch(`${base}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok)
    throw new Error("Modelle konnten nicht geladen werden. API-Schlüssel und Berechtigung prüfen.");
  const data = (await response.json()) as { data?: ModelEntry[] };
  return chatModels(provider, Array.isArray(data.data) ? data.data : []);
}

export type ChatOptions = {
  provider: ProviderId;
  apiKey: string;
  model: string;
  mode: string;
  messages: Message[];
  files: Record<string, string>;
  image: ImageInput | null;
  signal: AbortSignal;
  onToken: (text: string) => void;
};

/** Streams an answer from the chosen provider; `onToken` always receives the whole text so far. */
export async function streamChat(options: ChatOptions): Promise<void> {
  const provider = PROVIDERS[options.provider];
  if (!provider.base) return streamGemini(options);

  const recent = options.messages.slice(-8);
  const response = await fetch(`${provider.base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${options.apiKey}` },
    body: JSON.stringify({
      model: options.model,
      stream: true,
      max_tokens: 2048,
      messages: [
        { role: "system", content: systemPrompt(options.mode, options.files) },
        ...recent.map((message, index) => ({
          role: message.role,
          content:
            options.image && index === recent.length - 1
              ? [
                  { type: "text", text: message.content },
                  {
                    type: "image_url",
                    image_url: {
                      url: `data:${options.image.mimeType};base64,${options.image.data}`,
                    },
                  },
                ]
              : message.content,
        })),
      ],
    }),
    signal: options.signal,
  });
  if (!response.ok || !response.body)
    throw new Error(
      `${provider.label}-Anfrage fehlgeschlagen (${response.status}). Modell, Schlüssel und Kontingent prüfen.`,
    );

  let full = "";
  await readEvents(response.body, (event) => {
    for (const line of event.split("\n"))
      if (line.startsWith("data:")) {
        const value = line.slice(5).trim();
        if (!value || value === "[DONE]") continue;
        const data = JSON.parse(value) as {
          choices?: Array<{ delta?: { content?: string | null } }>;
          error?: unknown;
        };
        if (data.error) throw new Error(`${provider.label} konnte die Anfrage nicht verarbeiten.`);
        const token = data.choices?.[0]?.delta?.content ?? "";
        if (token) {
          full += token;
          options.onToken(full);
        }
      }
  });
  if (!full)
    throw new Error(
      `${provider.label} hat keinen Text zurückgegeben. Bitte die Anfrage neu formulieren.`,
    );
}

/**
 * Streams an answer from the built-in AI. `token` is the signed-in person's session; the server
 * counts the question against their daily allowance.
 */
export async function streamBuiltin(
  options: Omit<ChatOptions, "provider" | "apiKey" | "model"> & {
    token: string;
    onRequestsLeft?: (left: number) => void;
  },
): Promise<void> {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${options.token}` },
    body: JSON.stringify({
      mode: options.mode,
      messages: options.messages.slice(-8),
      files: options.files,
      image: options.image,
    }),
    signal: options.signal,
  });
  if (!response.ok || !response.body) {
    const problem = (await response.json().catch(() => null)) as { message?: unknown } | null;
    throw new Error(
      typeof problem?.message === "string"
        ? problem.message
        : `Die eingebaute KI ist gerade nicht erreichbar (${response.status}).`,
    );
  }
  const quota = response.headers.get("x-ai-requests-left");
  if (quota !== null) {
    const left = Number(quota);
    if (Number.isInteger(left) && left >= 0 && left <= BUILTIN_DAILY_LIMIT)
      options.onRequestsLeft?.(left);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let full = "";
  while (true) {
    const { value, done } = await reader.read();
    full += decoder.decode(value, { stream: !done });
    if (full) options.onToken(full);
    if (done) break;
  }
  if (!full) throw new Error("Die eingebaute KI hat keinen Text zurückgegeben. Bitte die Anfrage neu formulieren.");
}
