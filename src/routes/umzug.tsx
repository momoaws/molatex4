import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, FileArchive, LoaderCircle, TriangleAlert, Upload } from "lucide-react";
import { readExport, setPendingImport, type ImportedProject } from "@/services/migrate";
import { starterFiles } from "@/services/starter";
import { loadCloudLink, loadWorkspace, saveCloudLink } from "@/services/workspace-storage";

export const Route = createFileRoute("/umzug")({
  head: () => ({
    meta: [
      { title: "Prism schließt – hier weiterschreiben | LaTeX AI Studio" },
      {
        name: "description",
        content:
          "Lade deinen Export aus Prism oder Overleaf hoch und schreibe sofort weiter: Dateien, Literatur und Bilder kommen mit, ohne Konto.",
      },
      { property: "og:title", content: "Prism schließt – hier weiterschreiben" },
      {
        property: "og:description",
        content: "Export aus Prism oder Overleaf hochladen, Projekt ist sofort geöffnet.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MovePage,
});

/** The title of work in this browser that an import would replace, or null when nothing is lost. */
function unsavedLocalProject(): string | null {
  const saved = loadWorkspace();
  if (!saved?.files) return null;
  const link = loadCloudLink();
  if (link && !link.dirty) return null; // safe in the cloud
  const names = Object.keys(saved.files);
  const untouched =
    names.length === Object.keys(starterFiles).length &&
    names.every((name) => saved.files?.[name] === starterFiles[name]);
  return untouched ? null : (saved.title ?? "Neues Projekt");
}

const steps = [
  {
    title: "Export herunterladen",
    text: "In Prism das Projekt als ZIP herunterladen. In Overleaf: Menü → Download → Source.",
  },
  {
    title: "Hier hochladen",
    text: "Die ZIP-Datei ablegen oder auswählen. Sie wird in deinem Browser gelesen.",
  },
  {
    title: "Weiterschreiben",
    text: "Dein Projekt öffnet sich mit Editor, Vorschau und KI-Review – ohne Konto.",
  },
];

function MovePage() {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [hydrated, setHydrated] = useState(false);
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");
  const [waiting, setWaiting] = useState<{ project: ImportedProject; replaces: string } | null>(
    null,
  );
  useEffect(() => setHydrated(true), []);

  const open = (project: ImportedProject) => {
    setPendingImport(project);
    saveCloudLink(null); // opens as its own project, never over an existing cloud project
    void navigate({ to: "/" });
  };

  const take = async (uploads: File[]) => {
    if (!uploads.length || reading) return;
    setError("");
    setWaiting(null);
    setReading(true);
    try {
      const project = await readExport(uploads);
      const replaces = unsavedLocalProject();
      if (replaces) setWaiting({ project, replaces });
      else open(project);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Der Export konnte nicht gelesen werden.");
    } finally {
      setReading(false);
    }
  };

  return (
    <div className="move-page">
      <header className="move-bar">
        <Link to="/" className="move-brand">
          LaTeX AI Studio
        </Link>
        <Link to="/" className="move-link">
          Zum Arbeitsbereich
          <ArrowRight size={13} />
        </Link>
      </header>

      <main className="move-main">
        <p className="move-kicker">Umzug in einem Klick</p>
        <h1>Prism schließt – hier weiterschreiben</h1>
        <p className="move-lead">
          Lade deinen Export aus Prism oder Overleaf hoch. Dein Projekt ist sofort geöffnet, mit
          allen Dateien, deiner Literatur und deinen Bildern.
        </p>

        <div
          className="move-drop"
          data-over={over}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void take(Array.from(e.dataTransfer.files));
          }}
        >
          <FileArchive size={26} aria-hidden="true" />
          <strong>Export hier ablegen</strong>
          <span>ZIP aus Prism oder Overleaf, oder einzelne .tex- und .bib-Dateien · bis 25 MB</span>
          <button
            className="move-button"
            disabled={!hydrated || reading}
            onClick={() => input.current?.click()}
          >
            {reading ? <LoaderCircle size={15} className="animate-spin" /> : <Upload size={15} />}
            {reading ? "Wird gelesen …" : "Export auswählen"}
          </button>
          <input
            ref={input}
            type="file"
            multiple
            accept=".zip,.tex,.bib,.cls,.sty,.bst,.png,.jpg,.jpeg,.svg,.webp"
            className="hidden"
            aria-label="Export aus Prism oder Overleaf"
            onChange={(e) => {
              void take(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </div>

        {error && (
          <p className="move-error" role="alert">
            <TriangleAlert size={14} />
            {error}
          </p>
        )}

        {waiting && (
          <div className="move-confirm" role="alertdialog" aria-label="Vorhandenes Projekt ersetzen">
            <p>
              In diesem Browser liegt bereits „{waiting.replaces}“, das nicht in der Cloud gesichert
              ist. Es wird durch „{waiting.project.title}“ ersetzt.
            </p>
            <div>
              <button className="move-button" onClick={() => open(waiting.project)}>
                Ersetzen und öffnen
              </button>
              <button className="move-ghost" onClick={() => setWaiting(null)}>
                Abbrechen
              </button>
            </div>
          </div>
        )}

        <ol className="move-steps">
          {steps.map((step, index) => (
            <li key={step.title}>
              <span>{index + 1}</span>
              <div>
                <h2>{step.title}</h2>
                <p>{step.text}</p>
              </div>
            </li>
          ))}
        </ol>

        <section className="move-notes">
          <div>
            <h2>Das kommt mit</h2>
            <ul>
              <li>Alle .tex-Dateien samt Ordnern, die Hauptdatei wird erkannt</li>
              <li>Literatur (.bib) sowie eigene Klassen und Stile (.cls, .sty, .bst)</li>
              <li>Bilder als PNG, JPG, SVG und WebP</li>
              <li>Der Titel deines Dokuments als Projektname</li>
            </ul>
          </div>
          <div>
            <h2>Gut zu wissen</h2>
            <ul>
              <li>Abbildungen als PDF oder EPS werden noch nicht übernommen</li>
              <li>Kommentare und Versionsverlauf aus dem alten Werkzeug stecken nicht im Export</li>
              <li>Mit einem Konto liegt dein Projekt zusätzlich in der Cloud und lässt sich teilen</li>
            </ul>
          </div>
        </section>
      </main>
    </div>
  );
}
