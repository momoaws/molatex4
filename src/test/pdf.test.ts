import { describe, expect, it } from "vitest";
import { buildPdfRequest, errorLines, pickCompiler } from "../services/pdf";

describe("Echtes PDF", () => {
  it("sends the main file as main, other sources as text and images as bytes", () => {
    const request = buildPdfRequest({
      "paper.tex": "\\documentclass{article}\\begin{document}x\\end{document}",
      "sections/a.tex": "A",
      "refs.bib": "@book{k}",
      "fig/p.png": "data:image/png;base64,QUJD",
      "fig/broken.png": "not an image",
    });
    expect(request.compiler).toBe("pdflatex");
    expect(request.resources).toEqual([
      { main: true, content: "\\documentclass{article}\\begin{document}x\\end{document}" },
      { path: "sections/a.tex", content: "A" },
      { path: "refs.bib", content: "@book{k}" },
      { path: "fig/p.png", file: "QUJD" },
    ]);
  });

  it("never sends anything but project files", () => {
    const keys = buildPdfRequest({ "main.tex": "\\documentclass{a}" });
    expect(Object.keys(keys).sort()).toEqual(["compiler", "resources"]);
  });

  it("picks the engine the document needs", () => {
    expect(pickCompiler("\\usepackage{amsmath}")).toBe("pdflatex");
    expect(pickCompiler("\\usepackage{fontspec}")).toBe("xelatex");
    expect(pickCompiler("\\usepackage[math-style=ISO]{unicode-math}")).toBe("xelatex");
    expect(pickCompiler("\\usepackage{luacode}")).toBe("lualatex");
    expect(pickCompiler("% \\usepackage{fontspec}\n\\usepackage{amsmath}")).toBe("pdflatex");
  });

  it("refuses a project without a main file", () => {
    expect(() => buildPdfRequest({ "refs.bib": "x" })).toThrow("keine LaTeX-Hauptdatei");
  });

  it("pulls the errors and their lines out of a TeX log", () => {
    const log = "This is pdfTeX\n! Undefined control sequence.\nl.12 \\foo\n       bar\n! LaTeX Error: File `x.sty' not found.\n\nType X to quit\n";
    expect(errorLines(log)).toEqual([
      "Undefined control sequence. (Zeile 12)",
      "LaTeX Error: File `x.sty' not found.",
    ]);
  });
});
