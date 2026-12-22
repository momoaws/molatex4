import { afterEach, describe, expect, it } from "vitest";
import { chatModels, streamBuiltin, streamChat } from "../services/ai";
import { thinkingOrder } from "../services/gemini";

describe("AI providers", () => {
  const original = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = original;
  });

  it("lists only free OpenRouter models", () => {
    expect(
      chatModels("openrouter", [
        { id: "a/paid", pricing: { prompt: "0.000001", completion: "0.000002" } },
        { id: "b/free:free", pricing: { prompt: "0", completion: "0" } },
      ]),
    ).toEqual(["b/free:free"]);
  });

  it("drops speech and safety models and lists small fast models first", () => {
    expect(
      chatModels("groq", [
        { id: "whisper-large-v3" },
        { id: "llama-guard-4-12b" },
        { id: "llama-3.3-70b-versatile" },
        { id: "llama-3.1-8b-instant" },
      ]),
    ).toEqual(["llama-3.1-8b-instant", "llama-3.3-70b-versatile"]);
  });

  it("lists the DeepSeek chat model before the slower reasoning model", () => {
    expect(chatModels("deepseek", [{ id: "deepseek-reasoner" }, { id: "deepseek-chat" }])).toEqual([
      "deepseek-chat",
      "deepseek-reasoner",
    ]);
  });

  it("sends one streaming request with the last 8 messages and a 2048 token cap", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown>; auth: string | null }> = [];
    globalThis.fetch = async (url, init) => {
      calls.push({
        url: String(url),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        auth: new Headers(init?.headers).get("Authorization"),
      });
      return new Response(
        'data: {"choices":[{"delta":{"content":"Hal"}}]}\n\ndata: {"choices":[{"delta":{"content":"lo"}}]}\n\ndata: [DONE]\n\n',
      );
    };
    const seen: string[] = [];
    await streamChat({
      provider: "groq",
      apiKey: "test-only",
      model: "fast",
      mode: "Co-Autor",
      messages: Array.from({ length: 12 }, (_, i) => ({
        role: i % 2 ? ("assistant" as const) : ("user" as const),
        content: `m${i}`,
      })),
      files: {},
      image: null,
      signal: new AbortController().signal,
      onToken: (text) => seen.push(text),
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(calls[0]?.auth).toBe("Bearer test-only");
    expect(calls[0]?.body["stream"]).toBe(true);
    expect(calls[0]?.body["max_tokens"]).toBe(2048);
    expect(calls[0]?.body["messages"]).toHaveLength(9); // system + last 8
    expect(seen).toEqual(["Hal", "Hallo"]);
  });

  it("reports the server-enforced built-in daily allowance without another request", async () => {
    globalThis.fetch = async () =>
      new Response("Hallo", {
        headers: { "x-ai-requests-left": "17" },
      });
    const seen: string[] = [];

    await streamBuiltin({
      token: "test-token",
      mode: "Co-Autor",
      messages: [{ role: "user", content: "Hi" }],
      files: {},
      image: null,
      signal: new AbortController().signal,
      onToken: () => {},
      onRequestsLeft: (left) => seen.push(String(left)),
    });

    expect(seen).toEqual(["17"]);
  });

  it("does not mistake a missing quota header for an exhausted allowance", async () => {
    globalThis.fetch = async () => new Response("Hallo");
    const seen: number[] = [];

    await streamBuiltin({
      token: "test-token",
      mode: "Co-Autor",
      messages: [{ role: "user", content: "Hi" }],
      files: {},
      image: null,
      signal: new AbortController().signal,
      onToken: () => {},
      onRequestsLeft: (left) => seen.push(left),
    });

    expect(seen).toEqual([]);
  });

  it("starts Gemini with the thinking setting the model accepts, so no request is wasted", () => {
    expect(thinkingOrder("gemini-2.5-flash")[0]).toEqual({ thinkingBudget: 0 });
    expect(thinkingOrder("gemini-3-flash-preview")[0]).toEqual({ thinkingLevel: "minimal" });
    expect(thinkingOrder("gemini-2.0-flash")).toEqual([null]);
    expect(thinkingOrder("gemini-2.5-pro")[0]).toEqual({ thinkingBudget: 128 });
  });

  it("starts with the setting that worked last time", () => {
    expect(thinkingOrder("gemini-flash-latest", { thinkingBudget: 0 })).toEqual([
      { thinkingBudget: 0 },
      { thinkingLevel: "minimal" },
      null,
    ]);
  });
});
