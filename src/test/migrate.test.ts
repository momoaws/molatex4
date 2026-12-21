import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { compileProject } from "../services/compiler";
import { findMainFile, readExport, readTitle, skippedNotice } from "../services/migrate";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

async function zipOf(entries: Record<string, string>, name = "export.zip"): Promise<File> {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(entries))
    if (path.endsWith(".png")) zip.file(path, content, { base64: true });
    else zip.file(path, content);
  return new File([await zip.generateAsync({ type: "blob" })], name);
}

const paper = String.raw`\documentclass{article}
\title{Tiefe Netze \\ und \emph{ihre} Grenzen\thanks{Gefördert}}
\begin{document}\maketitle \input{sections/intro} \end{document}`;

describe("Umzug: Export aus Prism oder Overleaf", () => {
  it("opens an export as a project: wrapping folder removed, main file and title found", async () => {
    const project = await readExport([
      await zipOf({
        "Mein Paper/paper.tex": paper,
        "Mein Paper/sections/intro.tex": "\\section{Einleitung} Text",
        "Mein Paper/refs.bib": "@article{a, title={T}}",
        "Mein Paper/style/journal.cls": "% class",
        "Mein Paper/figures/plot.png": PNG,
      }),
    ]);
    expect(Object.keys(project.files).sort()).toEqual([
      "figures/plot.png",
      "paper.tex",
      "refs.bib",
      "sections/intro.tex",
      "style/journal.cls",
    ]);
    expect(project.active).toBe("paper.tex");
    expect(project.title).toBe("Tiefe Netze und ihre Grenzen");
    expect(project.files["figures/plot.png"]).toBe(`data:image/png;base64,${PNG}`);
    expect(project.skipped).toEqual([]);
  });

  it("names what it cannot take over and drops build leftovers silently", async () => {
    const project = await readExport([
      await zipOf({
        "main.tex": "\\documentclass{article}\\begin{document}x\\end{document}",
        "main.aux": "x",
        "main.log": "x",
        "figures/chart.pdf": "x",
        "figures/old.eps": "x",
        "__MACOSX/._main.tex": "x",
      }),
    ]);
    expect(Object.keys(project.files)).toEqual(["main.tex"]);
    expect(project.skipped).toEqual(["figures/chart.pdf", "figures/old.eps"]);
    expect(skippedNotice(project.skipped)).toContain("figures/chart.pdf");
    expect(skippedNotice([])).toBe("");
  });

  it("falls back to the archive name when the document has no title", async () => {
    const project = await readExport([
      await zipOf({ "a.tex": "\\documentclass{article}\\begin{document}x\\end{document}" }, "Dissertation.zip"),
    ]);
    expect(project.title).toBe("Dissertation");
  });

  it("accepts loose files instead of a ZIP", async () => {
    const project = await readExport([
      new File([paper], "thesis.tex"),
      new File(["@book{b, title={B}}"], "lit.bib"),
    ]);
    expect(project.active).toBe("thesis.tex");
    expect(Object.keys(project.files).sort()).toEqual(["lit.bib", "thesis.tex"]);
  });

  it("refuses an export without LaTeX files and files of a .git folder", async () => {
    await expect(readExport([await zipOf({ "notes.docx": "x" })])).rejects.toThrow(
      "keine LaTeX-Dateien",
    );
    const project = await readExport([
      await zipOf({ "main.tex": "\\documentclass{a}", ".git/config.tex": "x" }),
    ]);
    expect(Object.keys(project.files)).toEqual(["main.tex"]);
  });

  it("prefers main.tex, then the top-most file with \\documentclass", () => {
    expect(findMainFile({ "main.tex": "x", "a.tex": "\\documentclass{a}" })).toBe("main.tex");
    expect(
      findMainFile({
        "chapters/one.tex": "\\section{A}",
        "deep/x/alt.tex": "\\documentclass{a}",
        "thesis.tex": "\\documentclass{book}",
        "old.tex": "% \\documentclass{a}",
      }),
    ).toBe("thesis.tex");
    expect(readTitle("% \\title{Alt}\n\\title[Kurz]{Neu {und} gut}")).toBe("Neu und gut");
  });

  it("renders a project whose main file is not called main.tex", () => {
    const html = compileProject({
      "paper.tex": paper,
      "sections/intro.tex": "\\section{Einleitung} Hallo Welt",
    }).body;
    expect(html).toContain("Einleitung");
    expect(html).toContain("Hallo Welt");
  });
});
