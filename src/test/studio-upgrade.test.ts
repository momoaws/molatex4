import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compileProject } from "../services/compiler";
import { fetchModels, streamGemini } from "../services/gemini";
import {
  WORKSPACE_STORAGE_KEY,
  clearWorkspace,
  loadWorkspace,
  saveWorkspace,
} from "../services/workspace-storage";

const sse = () =>
  new Response('data: {"candidates":[{"content":{"parts":[{"text":"Ok"}]}}]}\n\n');

const ask = (seen: string[] = []) =>
  streamGemini({
    apiKey: "test-only",
    model: "test-model",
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

describe("Gemini speed rules", () => {
  const original = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = original;
  });

  it("asks for minimal thinking, a 2048 token cap and only the last 8 messages", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return sse();
    };
    await ask();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.["generationConfig"]).toEqual({
      maxOutputTokens: 2048,
      thinkingConfig: { thinkingLevel: "minimal" },
    });
    expect(bodies[0]?.["contents"]).toHaveLength(8);
  });

  it("retries on HTTP 400 with a zero thinking budget, then without thinking settings", async () => {
    const configs: unknown[] = [];
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { generationConfig: Record<string, unknown> };
      configs.push(body.generationConfig["thinkingConfig"]);
      return configs.length < 3 ? new Response("{}", { status: 400 }) : sse();
    };
    const seen: string[] = [];
    await ask(seen);
    expect(configs).toEqual([{ thinkingLevel: "minimal" }, { thinkingBudget: 0 }, undefined]);
    expect(seen).toEqual(["Ok"]);
  });

  it("hides thought parts from the visible answer", async () => {
    globalThis.fetch = async () =>
      new Response(
        'data: {"candidates":[{"content":{"parts":[{"text":"geheim","thought":true},{"text":"Sichtbar"}]}}]}\n\n',
      );
    const seen: string[] = [];
    await ask(seen);
    expect(seen).toEqual(["Sichtbar"]);
  });

  it("drops non-chat models and lists fast Flash models first", async () => {
    const gen = { supportedGenerationMethods: ["generateContent"] };
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          models: [
            { name: "models/gemini-3-pro", ...gen },
            { name: "models/gemini-2.5-flash-preview-tts", ...gen },
            { name: "models/gemini-2.5-flash-image", ...gen },
            { name: "models/gemini-2.5-flash", ...gen },
            { name: "models/text-embedding-004", supportedGenerationMethods: ["embedContent"] },
          ],
        }),
      );
    expect(await fetchModels("test-only")).toEqual(["gemini-2.5-flash", "gemini-3-pro"]);
  });
});

describe("LaTeX preview rules", () => {
  // Source positions (data-file/data-line) and list classes are covered by the Overleaf tests.
  const doc = (body: string) =>
    compileProject({ "main.tex": `\\begin{document}\n${body}\n\\end{document}` }).body.replace(
      / (?:data-[a-z]+|class|id)="[^"]*"/g,
      "",
    );

  it("renders bold, italic, underline and code with the right tags", () => {
    const html = doc("\\textbf{a} \\textit{b} \\emph{c} \\underline{d} \\texttt{e}");
    expect(html).toContain("<strong>a</strong>");
    expect(html).toContain("<em>b</em>");
    expect(html).toContain("<em>c</em>");
    expect(html).toContain("<u>d</u>");
    expect(html).toContain("<code>e</code>");
  });

  it("splits paragraphs on blank lines, also with Windows line endings, and breaks on \\\\", () => {
    expect(doc("Eins\r\n\r\nZwei")).toBe("<p>Eins</p><p>Zwei</p>");
    expect(doc("Eins \\\\ Zwei \\newline Drei")).toBe("<p>Eins <br/>Zwei <br/>Drei</p>");
  });

  it("renders display math, lists and starred sections", () => {
    expect(doc("$$a^2$$")).toContain('display="block"');
    expect(doc("\\begin{equation*}\nb\n\\end{equation*}")).toContain('display="block"');
    expect(doc("\\begin{itemize}\n\\item A\n\\item B\n\\end{itemize}")).toBe(
      "<ul><li>A</li><li>B</li></ul>",
    );
    expect(doc("\\begin{enumerate}\n\\item A\n\\end{enumerate}")).toBe("<ol><li>A</li></ol>");
    expect(doc("\\section*{Dank}")).toBe("<h2>Dank</h2>");
  });

  it("resolves \\include from the in-memory files", () => {
    const body = compileProject({
      "main.tex": "\\begin{document}\n\\include{teil}\n\\end{document}",
      "teil.tex": "Eingebunden",
    }).body;
    expect(body).toContain("Eingebunden");
  });
});

describe("Workspace persistence", () => {
  beforeEach(() => localStorage.clear());

  it("restores files, active file, title, chat history and mode after a reload", () => {
    const workspace = {
      files: { "main.tex": "Mein Text", "b.tex": "B" },
      active: "b.tex",
      title: "Meine Arbeit",
      messages: [{ role: "user" as const, content: "Hallo" }],
      mode: "Co-Autor",
    };
    saveWorkspace(workspace);
    expect(loadWorkspace()).toEqual(workspace);
  });

  it("never stores an API key and returns nothing after a reset or with damaged data", () => {
    saveWorkspace({ files: { "main.tex": "x" }, active: "main.tex", title: "T", messages: [], mode: "M" });
    expect(Object.keys(JSON.parse(localStorage.getItem(WORKSPACE_STORAGE_KEY) ?? "{}")).sort()).toEqual(
      ["active", "files", "messages", "mode", "title"],
    );
    clearWorkspace();
    expect(loadWorkspace()).toBeNull();
    localStorage.setItem(WORKSPACE_STORAGE_KEY, "{kaputt");
    expect(loadWorkspace()).toBeNull();
  });
});
