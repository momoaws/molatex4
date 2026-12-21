import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FileDown,
  RotateCw,
  ScanLine,
  Check,
  RefreshCw,
  Minus,
  Plus,
  TriangleAlert,
  CircleAlert,
  CircleCheck,
  LoaderCircle,
  X,
} from "lucide-react";
import type { CompiledDocument } from "@/services/compiler";

const PAGE_WIDTH = 794;
const PAGE_HEIGHT = 1123;
export type SourceLocation = { file: string; line: number };

export function PreviewPane({
  document,
  onCompile,
  onCheck,
  dirty,
  onJump,
  focus,
  onPdf,
  pdfBusy,
}: {
  onPdf: () => void;
  pdfBusy: boolean;
  document: CompiledDocument;
  onCompile: () => void;
  onCheck: () => void;
  dirty: boolean;
  onJump: (location: SourceLocation) => void;
  focus: (SourceLocation & { nonce: number }) | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  const article = useRef<HTMLElement>(null);
  const [fit, setFit] = useState(0.65);
  const [zoom, setZoom] = useState<"fit" | number>("fit");
  const [height, setHeight] = useState(PAGE_HEIGHT);
  const [page, setPage] = useState(1);
  const [logOpen, setLogOpen] = useState(false);
  const scale = zoom === "fit" ? fit : zoom / 100;
  const pages = Math.max(1, Math.ceil((height - 2) / PAGE_HEIGHT));
  const errors = document.diagnostics.filter((d) => d.severity === "error").length;
  const warnings = document.diagnostics.length - errors;

  useEffect(() => {
    const el = container.current;
    const paper = article.current;
    if (!el || !paper) return;
    const resize = () => setFit(Math.min(1, Math.max(0.1, (el.clientWidth - 32) / PAGE_WIDTH)));
    const measure = () => setHeight(Math.max(PAGE_HEIGHT, paper.offsetHeight));
    const observer = new ResizeObserver(() => {
      resize();
      measure();
    });
    observer.observe(el);
    observer.observe(paper);
    resize();
    measure();
    return () => observer.disconnect();
  }, []);

  // Editor → preview: scroll to the block that was written on (or just before) that source line.
  useEffect(() => {
    const paper = article.current;
    if (!focus || !paper) return;
    let best: HTMLElement | null = null;
    let bestLine = -1;
    paper.querySelectorAll<HTMLElement>("[data-line]").forEach((el) => {
      const line = Number(el.dataset["line"]);
      if (el.dataset["file"] === focus.file && line <= focus.line && line > bestLine) {
        best = el;
        bestLine = line;
      }
    });
    const target = best as HTMLElement | null;
    if (!target) return;
    target.scrollIntoView({ block: "center", behavior: "smooth" });
    target.classList.add("sync-flash");
    const timer = window.setTimeout(() => target.classList.remove("sync-flash"), 1600);
    return () => {
      window.clearTimeout(timer);
      target.classList.remove("sync-flash");
    };
  }, [focus]);

  const step = (delta: number) =>
    setZoom(Math.min(200, Math.max(30, Math.round((scale * 100 + delta) / 10) * 10)));
  const goToPage = (next: number) =>
    container.current?.scrollTo({ top: (next - 1) * PAGE_HEIGHT * scale, behavior: "smooth" });

  return (
    <section className="preview-pane" aria-label="Dokumentvorschau">
      <div className="preview-toolbar">
        <button className="compile-button" onClick={onCompile}>
          <RefreshCw size={13} />
          Kompilieren<span>⌘ S</span>
        </button>
        <button
          className={`log-badge ${errors ? "error" : warnings ? "warning" : "ok"}`}
          aria-label={`Protokoll: ${errors} Fehler, ${warnings} Warnungen`}
          aria-expanded={logOpen}
          onClick={() => setLogOpen(!logOpen)}
        >
          {errors ? (
            <CircleAlert size={12} />
          ) : warnings ? (
            <TriangleAlert size={12} />
          ) : (
            <CircleCheck size={12} />
          )}
          {errors > 0 && <span>{errors}</span>}
          {warnings > 0 && <span className="warning-count">{warnings}</span>}
        </button>
        <div className="preview-tools">
          <span className="page-count">
            Seite {String(page).padStart(2, "0")} <span>von {String(pages).padStart(2, "0")}</span>
          </span>
          <div className="zoom-controls" role="group" aria-label="Zoom">
            <button aria-label="Verkleinern" onClick={() => step(-10)}>
              <Minus size={12} />
            </button>
            <button aria-label="Zoom auf 100 %" title="100 %" onClick={() => setZoom(100)}>
              {Math.round(scale * 100)} %
            </button>
            <button aria-label="Vergrößern" onClick={() => step(10)}>
              <Plus size={12} />
            </button>
            <button className={zoom === "fit" ? "active" : ""} onClick={() => setZoom("fit")}>
              Anpassen
            </button>
          </div>
          <button
            className="download-button"
            title="Echtes PDF mit LaTeX erstellen und herunterladen"
            disabled={pdfBusy}
            onClick={onPdf}
          >
            {pdfBusy ? <LoaderCircle size={13} className="animate-spin" /> : <FileDown size={13} />}
            <span>{pdfBusy ? "PDF wird erstellt …" : "PDF herunterladen"}</span>
          </button>
        </div>
      </div>
      {logOpen && (
        <div className="log-drawer" role="region" aria-label="Protokoll">
          <div className="log-heading">
            <strong>Protokoll</strong>
            <span>
              {errors} Fehler · {warnings} Warnungen
            </span>
            <button aria-label="Protokoll schließen" onClick={() => setLogOpen(false)}>
              <X size={13} />
            </button>
          </div>
          {document.diagnostics.length ? (
            <ul>
              {document.diagnostics.map((item, index) => (
                <li key={index}>
                  <button
                    className={item.severity}
                    onClick={() => onJump({ file: item.file, line: item.line })}
                  >
                    {item.severity === "error" ? (
                      <CircleAlert size={12} />
                    ) : (
                      <TriangleAlert size={12} />
                    )}
                    <span>{item.message}</span>
                    <code>
                      {item.file}:{item.line}
                    </code>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="log-empty">
              <CircleCheck size={13} />
              Keine Fehler oder Warnungen gefunden.
            </p>
          )}
        </div>
      )}
      <div
        className="preview-scroll"
        ref={container}
        onScroll={(e) =>
          setPage(
            Math.min(
              pages,
              Math.floor((e.currentTarget.scrollTop + 40) / (PAGE_HEIGHT * scale)) + 1,
            ),
          )
        }
      >
        <div className="paper-wrapper" style={{ height: height * scale, width: PAGE_WIDTH * scale }}>
          <article
            ref={article}
            className="academic-paper"
            style={{ transform: `scale(${scale})` }}
            onClick={(e) => {
              const target = e.target as HTMLElement;
              const link = target.closest<HTMLElement>("a[data-target]");
              if (link) {
                article.current
                  ?.querySelector(`#${CSS.escape(link.dataset["target"] ?? "")}`)
                  ?.scrollIntoView({ block: "center", behavior: "smooth" });
                return;
              }
              if (target.closest("a[href]") || window.getSelection()?.toString()) return;
              const block = target.closest<HTMLElement>("[data-line]");
              if (block?.dataset["file"])
                onJump({ file: block.dataset["file"], line: Number(block.dataset["line"]) });
            }}
          >
            <h1 dangerouslySetInnerHTML={{ __html: document.title || "Unbenanntes Dokument" }} />
            <div className="paper-authors" dangerouslySetInnerHTML={{ __html: document.author }} />
            <div className="paper-date" dangerouslySetInnerHTML={{ __html: document.date }} />
            {document.abstract && (
              <div className="paper-abstract">
                <h4>Zusammenfassung</h4>
                <p dangerouslySetInnerHTML={{ __html: document.abstract }} />
                <div className="paper-keywords">
                  <strong>Schlüsselwörter:</strong> Künstliche Intelligenz · Wissenschaftliches
                  Schreiben · Produktivität
                </div>
              </div>
            )}
            <div className="paper-body" dangerouslySetInnerHTML={{ __html: document.body }} />
            {Array.from({ length: pages - 1 }, (_, index) => (
              <div
                key={index}
                className="page-break"
                style={{ top: (index + 1) * PAGE_HEIGHT }}
                aria-hidden="true"
              >
                <span>Seite {index + 2}</span>
              </div>
            ))}
          </article>
        </div>
      </div>
      <div className="preview-floating">
        <button aria-label="Vorschau neu laden" onClick={onCompile}>
          <RotateCw size={15} />
        </button>
        <span />
        <button onClick={onCheck}>
          <ScanLine size={14} />
          Layout-Check
        </button>
        <span />
        <button aria-label="Vorherige Seite" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
          <ChevronLeft size={15} />
        </button>
        <button
          aria-label="Nächste Seite"
          disabled={page >= pages}
          onClick={() => goToPage(page + 1)}
        >
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="preview-footer">
        <span>
          <Check size={11} />
          {dirty ? "Änderungen noch nicht kompiliert" : "Vorschau aktuell"}
        </span>
        <span>Browser-Vorschau · A4 · Klick springt zur Quellzeile</span>
      </div>
    </section>
  );
}
