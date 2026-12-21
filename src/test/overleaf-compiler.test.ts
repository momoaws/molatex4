import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { compileProject, collectLabels } from "../services/compiler";
import { parseBib } from "../services/bibliography";
import { figureSnippet, safeImageName } from "../services/assets";
import { exportProject, importProject } from "../services/project";
import { ASSETS_STORAGE_KEY, WORKSPACE_STORAGE_KEY, loadWorkspace, saveAssets, saveWorkspace } from "../services/workspace-storage";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const wrap = (body: string) => `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}`;
const compile = (body: string, extra: Record<string, string> = {}) =>
  compileProject({ "main.tex": wrap(body), ...extra });

describe("Overleaf-grade compiler", () => {
  it("numbers unstarred equations and align rows, and leaves starred ones unnumbered", () => {
    const doc = compile(
      "\\begin{equation}a=b\\label{eq:a}\\end{equation}\n\\begin{align}c&=d\\label{eq:c}\\\\e&=f\\notag\\\\g&=h\\end{align}\n\\begin{align*}x&=y\\end{align*}\n\\[z=1\\]\nSiehe \\eqref{eq:c} und \\ref{eq:a}.",
    );
    expect(doc.body.match(/class="paper-equation"/g)).toHaveLength(4);
    expect(doc.body).toContain('data-target="eq-2">(2)</a>');
    expect(doc.body).toContain('data-target="eq-1">1</a>');
    expect(doc.body).not.toContain("katex-error");
    expect(doc.diagnostics).toEqual([]);
  });

  it("renders gather, cases and \\(inline\\) math through KaTeX", () => {
    const doc = compile(
      "\\begin{gather}a=b\\\\c=d\\end{gather}\n\\begin{cases}1 & x>0\\\\0 & \\text{sonst}\\end{cases}\nInline \\(x^2\\) Ende.",
    );
    expect(doc.body.match(/katex-display/g)?.length).toBe(2);
    expect(doc.body).toMatch(/Inline <span class="katex">/);
    expect(doc.body).not.toContain("katex-error");
  });

  it("turns table and tabular into a booktabs table with alignment, rules and multicolumn", () => {
    const doc = compile(
      "\\begin{table}[h]\\caption{Werte}\\label{tab:w}\n\\begin{tabular}{lcr}\\toprule A & B & C \\\\ \\midrule 1 & 2 & 3 \\\\ \\multicolumn{2}{c}{Summe} & 6 \\\\ \\bottomrule\\end{tabular}\\end{table}\nTabelle \\ref{tab:w}.",
    );
    expect(doc.body).toContain("<strong>Tabelle 1:</strong> Werte");
    expect(doc.body).toContain('<tr class="rule-above-heavy"><td style="text-align:left">A</td><td style="text-align:center">B</td><td style="text-align:right">C</td></tr>');
    expect(doc.body).toContain('<tr class="rule-above-light">');
    expect(doc.body).toContain('<td style="text-align:center" colspan="2">Summe</td>');
    expect(doc.body).toContain('rule-below-heavy');
    expect(doc.body).toContain('data-target="tab-1">1</a>');
  });

  it("shows uploaded images in numbered figures and reports missing files", () => {
    const body =
      "\\begin{figure}\\centering\\includegraphics[width=0.5\\textwidth]{plot}\\caption{Ein Plot}\\label{fig:p}\\end{figure}\nAbbildung \\ref{fig:p}.\n\n\\includegraphics{fehlt.png}";
    const doc = compile(body, { "plot.png": PNG });
    expect(doc.body).toContain(`<img class="paper-image" src="${PNG}" alt="plot" style="width:50%"/>`);
    expect(doc.body).toContain("<strong>Abbildung 1:</strong> Ein Plot");
    expect(doc.body).toContain('data-target="fig-1">1</a>');
    expect(doc.diagnostics).toEqual([
      { file: "main.tex", line: 6, severity: "error", message: "Bilddatei „fehlt.png“ fehlt im Projekt." },
    ]);
  });

  it("numbers citations from references.bib and prints the bibliography where requested", () => {
    const bib = `@article{b2020, author = {Beta, Bea and Gamma, Gus}, title = {Zweite {Arbeit}}, journal = "Journal B", year = 2020, volume = {4}, pages = {1--9}, doi = {10.1/b}}
@book{a2019, author = {Alpha, Anna}, title = {Erstes Buch}, publisher = {Verlag}, year = {2019}}
@misc{unused, title = {Nie zitiert}}`;
    expect(parseBib(bib).map((e) => [e.key, e.type, e.fields["year"]])).toEqual([
      ["b2020", "article", "2020"],
      ["a2019", "book", "2019"],
      ["unused", "misc", undefined],
    ]);
    const doc = compile("Erst \\cite{a2019}, dann \\citep[S.~3]{b2020,a2019} und \\cite{nix}.\n\\bibliography{references}\n\\section{Danach}", {
      "references.bib": bib,
    });
    expect(doc.body).toContain('[<a data-target="ref-a2019">1</a>]');
    expect(doc.body).toContain('<a data-target="ref-b2020">2</a>, <a data-target="ref-a2019">1</a>, S.&nbsp;3]</span>');
    expect(doc.body).toContain("nix?");
    const list = doc.body.slice(doc.body.indexOf("Literaturverzeichnis"));
    expect(list.indexOf("Erstes Buch")).toBeLessThan(list.indexOf("Zweite Arbeit"));
    expect(list).toContain("Beta, B.; Gamma, G. (2020).");
    expect(list).toContain("<em>Journal B</em>, 4, 1–9.");
    expect(list).toContain('href="https://doi.org/10.1/b"');
    expect(list).not.toContain("Nie zitiert");
    expect(list.indexOf("Danach")).toBeGreaterThan(list.indexOf("Zweite Arbeit"));
    expect(doc.diagnostics).toEqual([
      { file: "main.tex", line: 3, severity: "warning", message: "Zitat „nix“ ist in references.bib nicht definiert." },
    ]);
  });

  it("builds the table of contents, section references and footnotes", () => {
    const doc = compile(
      "\\tableofcontents\n\\section{Eins}\\label{sec:eins}\n\\subsection{Unter}\n\\subsubsection{Tief}\\label{sec:tief}\n\\paragraph{Absatz} Text\\footnote{Eine \\textbf{Notiz}}.\n\\section*{Ohne}\nSiehe \\ref{sec:tief} und \\ref{sec:eins}.",
    );
    expect(doc.body).toMatch(/<h4 id="sec-1-1-1"[^>]*>1\.1\.1&nbsp;&nbsp; Tief<\/h4>/);
    expect(doc.body).toMatch(/<h5[^>]*>Absatz<\/h5>/);
    expect(doc.body).toMatch(/<h2 id="sec-u\d+"[^>]*>Ohne<\/h2>/);
    const toc = doc.body.slice(doc.body.indexOf("paper-toc"), doc.body.indexOf("</nav>"));
    expect(toc).toContain('<li class="level-1"><a data-target="sec-1"><span>1</span>Eins</a></li>');
    expect(toc).toContain('<li class="level-3"><a data-target="sec-1-1-1"><span>1.1.1</span>Tief</a></li>');
    expect(doc.body).toContain('data-target="sec-1-1-1">1.1.1</a>');
    expect(doc.body).toContain('data-target="sec-1">1</a>');
    expect(doc.body).toContain('<a data-target="fn-1">1</a></sup>');
    expect(doc.body).toContain('<li id="fn-1"><span>1</span><div>Eine <strong>Notiz</strong></div></li>');
  });

  it("renders links, quotes, verbatim code and theorem blocks, escaping their content", () => {
    const doc = compile(
      "\\href{https://example.org}{Link} \\url{https://a.b/c_d} \\href{javascript:alert(1)}{böse}\n\\begin{quote}Zitat\\end{quote}\n\\begin{verbatim}\n<b>% kein Kommentar \\textbf{x}\n\\end{verbatim}\n\\begin{lstlisting}[language=Python]\nprint(1)\n\\end{lstlisting}\n\\begin{theorem}[Pythagoras]\\label{thm:p} $a^2+b^2=c^2$\\end{theorem}\n\\begin{proof}Klar.\\end{proof}\n\\begin{definition}Def.\\end{definition}\nSatz \\ref{thm:p}.",
    );
    expect(doc.body).toContain('<a class="paper-link" href="https://example.org" target="_blank" rel="noreferrer noopener">Link</a>');
    expect(doc.body).toContain('href="https://a.b/c_d"');
    expect(doc.body).not.toContain("javascript:");
    expect(doc.body).toMatch(/<blockquote class="paper-quote"[^>]*><p[^>]*>Zitat<\/p><\/blockquote>/);
    expect(doc.body).toContain("<code>&lt;b&gt;% kein Kommentar \\textbf{x}</code>");
    expect(doc.body).toContain("<code>print(1)</code>");
    expect(doc.body).toContain('<span class="paper-theorem-head">Theorem 1 (Pythagoras).</span>');
    expect(doc.body).toContain('<span class="paper-theorem-head">Beweis.</span>');
    expect(doc.body).toContain('<span class="paper-theorem-head">Definition 1.</span>');
    expect(doc.body).toContain('data-target="thm-theorem-1">1</a>');
  });

  it("reports unclosed environments and undefined references with file and line", () => {
    const doc = compileProject({
      "main.tex": wrap("\\input{teil}\nSiehe \\ref{nix}.\n\\input{fehlt}"),
      "teil.tex": "Text\n\\begin{center}\n\\begin{itemize}\n\\item A\n\\end{center}",
    });
    expect(doc.diagnostics).toEqual([
      { file: "main.tex", line: 5, severity: "error", message: "Datei fehlt: fehlt.tex" },
      { file: "teil.tex", line: 3, severity: "error", message: "Umgebung „itemize“ wird nicht geschlossen." },
      { file: "main.tex", line: 4, severity: "warning", message: "Verweis auf „nix“ ist nicht definiert." },
    ]);
  });

  it("tags rendered blocks with the file and line they came from", () => {
    const doc = compileProject({
      "main.tex": wrap("Erster Absatz.\n% nur Kommentar\n\n\\input{teil}\n\nLetzter Absatz."),
      "teil.tex": "\\section{Teil}\n\nIm Teil.",
    });
    expect(doc.body).toBe(
      '<p data-file="main.tex" data-line="3">Erster Absatz.</p>' +
        '<h2 id="sec-1" data-file="teil.tex" data-line="1">1&nbsp;&nbsp; Teil</h2>' +
        '<p data-file="teil.tex" data-line="3">Im Teil.</p>' +
        '<p data-file="main.tex" data-line="8">Letzter Absatz.</p>',
    );
  });

  it("offers every label in the project for \\ref completion", () => {
    expect(collectLabels({ "main.tex": "\\label{a} \\label{b}", "x.tex": "\\label{a}\\label{c}", "r.bib": "\\label{no}" })).toEqual(["a", "b", "c"]);
  });
});

describe("Images in the project", () => {
  it("gives uploads a safe, unique name and a ready figure block", () => {
    expect(safeImageName("Mein Bild (1).PNG", {})).toBe("Mein-Bild-1.png");
    expect(safeImageName("plot.png", { "plot.png": PNG })).toBe("plot-2.png");
    expect(figureSnippet("plot.png")).toContain("\\includegraphics[width=0.8\\textwidth]{plot.png}");
    expect(compile(figureSnippet("plot.png"), { "plot.png": PNG }).body).toContain("Abbildung 1:");
  });

  it("round-trips images through ZIP export and import as real image files", async () => {
    const files = { "main.tex": wrap("x"), "plot.png": PNG };
    const blob = await exportProject(files, []);
    const zip = await JSZip.loadAsync(blob);
    expect((await zip.file("plot.png")?.async("uint8array"))?.slice(0, 4)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    const again = await importProject(new File([blob], "p.zip"));
    expect(again["plot.png"]).toBe(PNG);
    expect(again["main.tex"]).toBe(files["main.tex"]);
  });

  it("saves images apart from the text and still restores them together", () => {
    localStorage.clear();
    const files = { "main.tex": "Text", "plot.png": PNG };
    expect(saveWorkspace({ files, active: "main.tex", title: "T", messages: [], mode: "M" })).toBe(true);
    expect(saveAssets(files)).toBe(true);
    expect(localStorage.getItem(WORKSPACE_STORAGE_KEY)).not.toContain("base64");
    expect(localStorage.getItem(ASSETS_STORAGE_KEY)).toContain("plot.png");
    expect(loadWorkspace()?.files).toEqual(files);
  });

  it("keeps the text project when the browser has no room for the images", () => {
    localStorage.clear();
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === ASSETS_STORAGE_KEY) throw new DOMException("full", "QuotaExceededError");
      original.call(this, key, value);
    };
    try {
      const files = { "main.tex": "Text", "plot.png": PNG };
      expect(saveWorkspace({ files, active: "main.tex", title: "T", messages: [], mode: "M" })).toBe(true);
      expect(saveAssets(files)).toBe(false);
      expect(loadWorkspace()?.files).toEqual({ "main.tex": "Text" });
    } finally {
      Storage.prototype.setItem = original;
    }
  });
});
