import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PDF_SERVICE, errorLines } from "@/services/pdf";

export type PdfState =
  | { step: "idle" }
  | { step: "ask" }
  | { step: "working" }
  | { step: "failed"; message: string; log: string };

export function PdfDialogs(p: {
  state: PdfState;
  onAgree: () => void;
  onPrint: () => void;
  onClose: () => void;
}) {
  const failed = p.state.step === "failed" ? p.state : null;
  const problems = failed ? errorLines(failed.log) : [];
  return (
    <>
      <Dialog open={p.state.step === "ask"} onOpenChange={(open) => !open && p.onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Echtes PDF erstellen</DialogTitle>
            <DialogDescription>
              Für ein originalgetreues PDF wird dein Projekt mit echtem LaTeX übersetzt. Dazu gehen
              alle Projektdateien (Text, Literatur, Bilder) an den externen Dienst{" "}
              <strong>{PDF_SERVICE.name}</strong>, der das PDF zurückschickt. Der Dienst gehört nicht
              zu dieser App; wo er die Daten verarbeitet und wie lange er sie aufbewahrt, ist hier
              nicht geprüft. Chatverlauf, Konto und KI-Schlüssel werden nicht übertragen.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button className="secondary-button" onClick={p.onPrint}>
              Lieber Browser-Vorschau drucken
            </button>
            <button className="primary-button" onClick={p.onAgree}>
              Einverstanden, PDF erstellen
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={failed !== null} onOpenChange={(open) => !open && p.onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Kein PDF erstellt</DialogTitle>
            <DialogDescription>{failed?.message}</DialogDescription>
          </DialogHeader>
          {problems.length > 0 && (
            <ul className="pdf-problems">
              {problems.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {failed?.log && (
            <details className="pdf-log">
              <summary>Vollständiges LaTeX-Protokoll</summary>
              <pre>{failed.log.slice(-6000)}</pre>
            </details>
          )}
          <DialogFooter>
            <button className="primary-button" onClick={p.onClose}>
              Schließen
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
