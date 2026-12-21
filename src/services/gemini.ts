export type ProposedDiff = {
  file: string;
  title: string;
  original: string;
  replacement: string;
  reason: string;
};
export type Message = { role: "user" | "assistant"; content: string };
export type ImageInput = { mimeType: string; data: string };

export function parseAssistant(text: string): {
  text: string;
  suggestions: string[];
  diffs: ProposedDiff[];
} {
  const suggestions: string[] = [];
  const diffs: ProposedDiff[] = [];
  const cleaned = text.replace(
    /```(suggestions-json|diff-json)\s*([\s\S]*?)```/g,
    (_, type: string, value: string) => {
      try {
        const data: unknown = JSON.parse(value);
        if (type === "suggestions-json" && Array.isArray(data))
          suggestions.push(...data.filter((v): v is string => typeof v === "string").slice(0, 3));
        if (type === "diff-json" && typeof data === "object" && data !== null) {
          const d = data as Record<string, unknown>;
          if (
            ["file", "title", "original", "replacement", "reason"].every(
              (k) => typeof d[k] === "string",
            )
          )
            diffs.push(d as unknown as ProposedDiff);
        }
      } catch {
        /* Malformed model output is not an actionable edit. */
      }
      return "";
    },
  );
  return {
    text: cleaned.replace(/```(?:diff-json|suggestions-json)[\s\S]*$/, "").trim(),
    suggestions,
    diffs,
  };
}

export function applyDiff(
  files: Record<string, string>,
  diff: ProposedDiff,
): Record<string, string> {
  const source = files[diff.file];
  if (source === undefined || !diff.original || !source.includes(diff.original))
    throw new Error("Die Originalstelle hat sich geändert. Bitte einen neuen Vorschlag anfordern.");
  if (source.indexOf(diff.original) !== source.lastIndexOf(diff.original))
    throw new Error(
      "Die Originalstelle ist nicht eindeutig. Bitte einen präziseren Vorschlag anfordern.",
    );
  return { ...files, [diff.file]: source.replace(diff.original, diff.replacement) };
}

export async function fetchModels(apiKey: string): Promise<string[]> {
  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
    { headers: { "x-goog-api-key": apiKey } },
  );
  if (!response.ok)
    throw new Error("Modelle konnten nicht geladen werden. API-Schlüssel und Berechtigung prüfen.");
  const data = (await response.json()) as {
    models?: Array<{ name: string; supportedGenerationMethods?: string[] }>;
  };
  return (data.models ?? [])
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name.replace("models/", ""))
    .filter((name) => !/(tts|image|embedding|aqa|robotics|computer-use)/i.test(name))
    .sort(
      (a, b) => geminiSpeed(b) - geminiSpeed(a) || b.localeCompare(a, undefined, { numeric: true }),
    );
}

/** Fastest first: Flash-Lite, then Flash, then everything else (Pro and thinking models). */
function geminiSpeed(name: string): number {
  if (/thinking|pro/i.test(name) || !/flash/i.test(name)) return 0;
  return /lite/i.test(name) ? 2 : 1;
}

type Thinking = Record<string, unknown> | null;
const THINKING_STORAGE_KEY = "latex-studio-gemini-thinking";
const key = (config: Thinking) => JSON.stringify(config);

/**
 * Thinking settings to try for a model, fastest first. A setting the model rejects costs a whole
 * round trip (HTTP 400), so the order starts with what the model family accepts and with the
 * setting that worked last time in this browser.
 */
export function thinkingOrder(model: string, remembered?: Thinking | undefined): Thinking[] {
  const name = model.toLowerCase();
  const guess: Thinking[] = /gemini-3[^/]*pro/.test(name)
    ? [{ thinkingLevel: "low" }, null]
    : /gemini-3/.test(name)
      ? [{ thinkingLevel: "minimal" }, { thinkingLevel: "low" }, null]
      : /2\.5[^/]*pro/.test(name)
        ? [{ thinkingBudget: 128 }, null]
        : /2\.5/.test(name)
          ? [{ thinkingBudget: 0 }, null]
          : /gemini-(1|2\.0)|gemma/.test(name)
            ? [null]
            : [{ thinkingLevel: "minimal" }, { thinkingBudget: 0 }, null];
  const order = remembered === undefined ? guess : [remembered, ...guess];
  return order.filter(
    (config, index) => order.findIndex((other) => key(other) === key(config)) === index,
  );
}

function rememberedThinking(model: string): Thinking | undefined {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(THINKING_STORAGE_KEY) ?? "{}");
    if (typeof all === "object" && all !== null && model in all)
      return (all as Record<string, Thinking>)[model];
  } catch {
    /* Without storage the order is simply guessed again. */
  }
  return undefined;
}

function rememberThinking(model: string, config: Thinking): void {
  try {
    const all = JSON.parse(localStorage.getItem(THINKING_STORAGE_KEY) ?? "{}") as Record<
      string,
      Thinking
    >;
    localStorage.setItem(THINKING_STORAGE_KEY, JSON.stringify({ ...all, [model]: config }));
  } catch {
    /* Nothing to remember without storage. */
  }
}

/** Longest context sent per file; more makes every answer start later. */
const CONTEXT_LIMIT = 60_000;

export function systemPrompt(mode: string, files: Record<string, string>): string {
  return `Du bist ein scharfer, konstruktiver wissenschaftlicher Mentor. Antworte auf Deutsch. Modus: ${mode}. Führe natürliche Gespräche; nicht jede Antwort benötigt Codeänderungen. Erfinde keine Quellen. Erhalte \\cite{}, \\ref{} und Mathematikumgebungen. Kontextdateien:\n${Object.entries(
    files,
  )
    .map(
      ([name, text]) =>
        `--- ${name} ---\n${text.length > CONTEXT_LIMIT ? `${text.slice(0, CONTEXT_LIMIT)}\n[… gekürzt]` : text}`,
    )
    .join(
      "\n",
    )}\nWenn eine konkrete Änderung sinnvoll ist, liefere einen eingezäunten diff-json Block mit {"file":"main.tex","title":"...","original":"exakte eindeutige Teilzeichenfolge","replacement":"...","reason":"..."}. Beende die Antwort mit einem eingezäunten suggestions-json Block mit 2–3 konkreten Folgefragen als JSON-Array.`;
}

/** Reads a server-sent event stream and hands over every complete event. */
export async function readEvents(
  body: ReadableStream<Uint8Array>,
  consume: (event: string) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, "\n");
      const events = buffer.split("\n\n");
      buffer = events.pop() ?? "";
      events.forEach(consume);
      if (done) {
        if (buffer.trim()) consume(buffer);
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function streamGemini(options: {
  apiKey: string;
  model: string;
  mode: string;
  messages: Message[];
  files: Record<string, string>;
  image: ImageInput | null;
  signal: AbortSignal;
  onToken: (text: string) => void;
}): Promise<void> {
  const system = systemPrompt(options.mode, options.files);

  const recentMessages = options.messages.slice(-8);
  const contents = recentMessages.map((m, index) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [
      { text: m.content },
      ...(options.image && index === recentMessages.length - 1
        ? [{ inlineData: options.image }]
        : []),
    ],
  }));

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    options.model.replace("models/", ""),
  )}:streamGenerateContent?alt=sse`;

  const model = options.model.replace("models/", "");
  const thinkingConfigs = thinkingOrder(model, rememberedThinking(model));

  const makeRequest = (thinkingConfig: Thinking) =>
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": options.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: {
          maxOutputTokens: 2048,
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
      }),
      signal: options.signal,
    });

  let used = thinkingConfigs[0] ?? null;
  let response = await makeRequest(used);
  for (const thinkingConfig of thinkingConfigs.slice(1)) {
    if (response.status !== 400) break;
    used = thinkingConfig;
    response = await makeRequest(thinkingConfig);
  }
  if (response.ok) rememberThinking(model, used);

  if (!response.ok || !response.body)
    throw new Error(
      `Gemini-Anfrage fehlgeschlagen (${response.status}). Modell, Schlüssel und Kontingent prüfen.`,
    );

  let full = "";

  const consume = (event: string) => {
    for (const line of event.split("\n"))
      if (line.startsWith("data:")) {
        const value = line.slice(5).trim();
        if (!value || value === "[DONE]") continue;
        const data = JSON.parse(value) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string; thought?: boolean }> };
            finishReason?: string;
          }>;
          error?: { message?: string };
        };
        if (data.error) throw new Error("Gemini konnte die Anfrage nicht verarbeiten.");
        const token =
          data.candidates?.[0]?.content?.parts
            ?.filter((p) => !p.thought)
            .map((p) => p.text ?? "")
            .join("") ?? "";
        if (token) {
          full += token;
          options.onToken(full);
        }
      }
  };

  await readEvents(response.body, consume);
  if (!full)
    throw new Error("Gemini hat keinen Text zurückgegeben. Bitte die Anfrage neu formulieren.");
}
