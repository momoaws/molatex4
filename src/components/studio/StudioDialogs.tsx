import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  Download,
  KeyRound,
  LoaderCircle,
  Search,
  ShieldAlert,
  ShieldCheck,
  ExternalLink,
  FilePlus2,
  BookOpen,
  Info,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  BUILTIN,
  BUILTIN_DAILY_LIMIT,
  PROVIDERS,
  PROVIDER_IDS,
  fetchModels,
  type AiChoice,
  type ProviderId,
} from "@/services/ai";
import type { AiConfig } from "@/services/workspace-storage";
import { checkSource, scanCitations, verifyDoi, type SourceCheck } from "@/services/citations";
import { parseBib } from "@/services/bibliography";
import { TEMPLATES, type Template } from "@/services/templates";
import type { CompiledDocument } from "@/services/compiler";
import { builtinRequestsLeftToday } from "@/services/ai-usage";
export function StudioDialogs(p: {
  dialog: string | null;
  onClose: () => void;
  files: Record<string, string>;
  document: CompiledDocument;
  ai: AiConfig;
  builtinRequestsLeft: number | null;
  onBuiltinRequestsLeft: (left: number | null) => void;
  onConfig: (config: AiConfig) => void;
  onNewFile: (name: string) => void;
  onExport: () => void;
  onConference: (format: string) => void;
  onLiterature: (q: string) => void;
  onRepair: (issues: string[]) => void;
  onReset: () => void;
  onTemplate: (template: Template) => void;
}) {
  const [template, setTemplate] = useState<Template | null>(null);
  const [checks, setChecks] = useState<Record<string, SourceCheck | "läuft">>({});
  const [checking, setChecking] = useState(false);
  const entries = parseBib(
    Object.entries(p.files)
      .filter(([name]) => name.endsWith(".bib"))
      .map(([, text]) => text)
      .join("\n"),
  );
  /** Looks every bibliography entry up, one after the other (the registers ask for polite use). */
  const checkAll = async () => {
    setChecking(true);
    setChecks({});
    for (const entry of entries) {
      setChecks((prev) => ({ ...prev, [entry.key]: "läuft" }));
      let result: SourceCheck;
      try {
        result = await checkSource(entry);
      } catch (e) {
        result = {
          status: "nicht prüfbar",
          detail: e instanceof Error ? e.message : "Prüfung momentan nicht möglich.",
        };
      }
      setChecks((prev) => ({ ...prev, [entry.key]: result }));
    }
    setChecking(false);
  };
  const chosen = template;
  const done = Object.values(checks).filter((check): check is SourceCheck => check !== "läuft");
  const doubtful = done.filter((check) => check.status === "nicht gefunden" || check.status === "abweichend");
  const own = (id: AiChoice): ProviderId => (id === BUILTIN ? "groq" : id);
  const [choice, setChoice] = useState<AiChoice>(p.ai.provider);
  const provider = own(choice);
  const [key, setKey] = useState(p.ai.keys[provider] ?? "");
  const [model, setModel] = useState(p.ai.models[provider] ?? "");
  const current = PROVIDERS[provider];
  const choose = (id: AiChoice) => {
    setChoice(id);
    setKey(p.ai.keys[own(id)] ?? "");
    setModel(p.ai.models[own(id)] ?? "");
    setModels([]);
    setConsent(Boolean(p.ai.keys[own(id)]));
    setError("");
  };
  const [models, setModels] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [verified, setVerified] = useState<Record<string, string>>({});
  const [format, setFormat] = useState("IEEE");
  const [consent, setConsent] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [quotaStatus, setQuotaStatus] = useState<
    "idle" | "loading" | "signed-out" | "ready" | "error"
  >("idle");
  const [quotaError, setQuotaError] = useState("");
  const onBuiltinRequestsLeft = p.onBuiltinRequestsLeft;
  useEffect(() => {
    if (p.dialog === "settings") {
      setChoice(p.ai.provider);
      setKey(p.ai.keys[own(p.ai.provider)] ?? "");
      setModel(p.ai.models[own(p.ai.provider)] ?? "");
      setModels([]);
      setConsent(Boolean(p.ai.keys[own(p.ai.provider)]));
      setError("");
      setConfirmReset(false);
    }
  }, [p.dialog, p.ai]);
  useEffect(() => {
    if (p.dialog !== "settings" || choice !== BUILTIN) return;
    let current = true;
    setQuotaStatus("loading");
    setQuotaError("");
    void builtinRequestsLeftToday()
      .then((left) => {
        if (!current) return;
        onBuiltinRequestsLeft(left);
        setQuotaStatus(left === null ? "signed-out" : "ready");
      })
      .catch((error: unknown) => {
        if (!current) return;
        setQuotaError(
          error instanceof Error ? error.message : "Das KI-Tageskontingent konnte nicht geladen werden.",
        );
        setQuotaStatus("error");
      });
    return () => {
      current = false;
    };
  }, [p.dialog, choice, onBuiltinRequestsLeft]);
  useEffect(() => {
    if (p.builtinRequestsLeft !== null) setQuotaStatus("ready");
  }, [p.builtinRequestsLeft]);
  const loadModels = async () => {
    setLoading(true);
    setError("");
    try {
      const available = await fetchModels(provider, key.trim());
      setModels(available);
      if (!model && available[0]) setModel(available[0]);
      if (!available.length)
        setError("Keine unterstützten Modelle gefunden. Eigene Modell-ID eingeben.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verbindung fehlgeschlagen.");
    } finally {
      setLoading(false);
    }
  };
  const citations = scanCitations(p.files);
  const missing = citations.filter((c) => c.missing);
  const titles: Record<string, string> = {
    settings: "KI & Datenschutz",
    share: "Dein Paper. Dein Projekt.",
    export: "Projekt exportieren",
    newfile: "Neue Datei",
    firewall: "Zitations-Firewall",
    conference: "Konferenz-Konverter",
    layout: "Layout-Check",
    templates: "Vorlagen für deutsche Hochschulen",
  };
  const descriptions: Record<string, string> = {
    settings:
      "Nutze die eingebaute KI oder verbinde deinen eigenen Schlüssel eines KI-Anbieters. Du behältst die Kontrolle über den Kontext.",
    share: "Nimm alle Quellen und Review-Notizen mit — ohne Lock-in.",
    export: "Alle LaTeX-Dateien, Literatur und Review-Notizen als portables ZIP.",
    newfile: "Füge deinem wissenschaftlichen Projekt eine Quelldatei hinzu.",
    firewall: "Deterministische Quellenprüfung über alle LaTeX-Dateien.",
    conference:
      "Lass eine neue Präambel vorschlagen und prüfe die Änderungen, bevor du sie übernimmst.",
    templates:
      "Eine Vorlage öffnet sich als neues Projekt. Allgemeine Vorlagen nach üblichen deutschen Vorgaben – bitte mit den Richtlinien deines Instituts abgleichen.",
    layout:
      "Statische Prüfung des Quelltexts und der Browser-Vorschau. Keine vollständige TeX-Diagnose.",
  };
  return (
    <Dialog
      open={Boolean(p.dialog)}
      onOpenChange={(open) => {
        if (!open) p.onClose();
      }}
    >
      <DialogContent className="studio-dialog">
        <DialogHeader>
          <div className="dialog-symbol">
            {p.dialog === "settings" ? (
              <KeyRound size={22} />
            ) : p.dialog === "firewall" ? (
              <ShieldCheck size={22} />
            ) : p.dialog === "conference" ? (
              <BookOpen size={22} />
            ) : p.dialog === "newfile" ? (
              <FilePlus2 size={22} />
            ) : (
              <Download size={22} />
            )}
          </div>
          <DialogTitle>{titles[p.dialog ?? ""] ?? "LaTeX AI Studio"}</DialogTitle>
          <DialogDescription>{descriptions[p.dialog ?? ""] ?? ""}</DialogDescription>
        </DialogHeader>
        {p.dialog === "settings" && (
          <>
            <div className="auth-tabs provider-tabs" role="tablist" aria-label="KI-Anbieter">
              {([BUILTIN, ...PROVIDER_IDS] as AiChoice[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={choice === id}
                  className={choice === id ? "active" : ""}
                  onClick={() => choose(id)}
                >
                  {id === BUILTIN ? "Eingebaut" : PROVIDERS[id].label}
                  {(id === BUILTIN ? p.ai.provider === BUILTIN : p.ai.keys[id]) && (
                    <span className="online-dot" />
                  )}
                </button>
              ))}
            </div>
            {choice === BUILTIN ? (
              <>
                <div className="privacy-note">
                  <Sparkles size={17} />
                  <div>
                    <strong>Eingebaute KI · ohne eigenen Schlüssel</strong>
                    <p>
                      Sofort nutzbar mit einem kostenlosen Konto, bis zu {BUILTIN_DAILY_LIMIT} Fragen
                      pro Tag. Wer mehr braucht oder einen bestimmten Anbieter möchte, verbindet in
                      den anderen Reitern einen eigenen Schlüssel.
                    </p>
                    <p aria-live="polite">
                      {quotaStatus === "loading"
                        ? "Tageskontingent wird geladen …"
                        : quotaStatus === "ready" && p.builtinRequestsLeft !== null
                          ? `Heute noch ${p.builtinRequestsLeft} von ${BUILTIN_DAILY_LIMIT} Fragen verfügbar.`
                          : quotaStatus === "signed-out"
                            ? "Melde dich an, um die eingebaute KI und dein Tageskontingent zu nutzen."
                            : quotaStatus === "error"
                              ? quotaError
                              : `Tageslimit: ${BUILTIN_DAILY_LIMIT} Fragen pro Konto.`}
                    </p>
                    <p>
                      Beim Senden gehen die aktivierten Kontextdateien, die Gesprächsnachrichten und
                      ausdrücklich angehängte Bilder über unseren Server an ein Modell von OpenAI.
                      EU-Verarbeitung der KI-Anfragen wird hier nicht zugesichert.
                    </p>
                  </div>
                </div>
                <div className="dialog-actions">
                  <button
                    className="primary-button"
                    onClick={() => {
                      p.onConfig({ ...p.ai, provider: BUILTIN });
                      p.onClose();
                    }}
                  >
                    <Check size={14} />
                    Eingebaute KI nutzen
                  </button>
                </div>
              </>
            ) : (
              <>
            <p className="field-hint">
              {current.note} Die Modelle sind schnellste zuerst sortiert.{" "}
              <a href={current.keyUrl} target="_blank" rel="noreferrer">
                Eigenen Schlüssel bei {current.label} erstellen
                <ExternalLink size={11} />
              </a>
            </p>
            <label className="form-label">
              {current.label} API-Schlüssel
              <input
                className="field"
                type="password"
                autoComplete="off"
                aria-label={`${current.label} API-Schlüssel`}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="Eigenen API-Schlüssel eingeben"
              />
            </label>
            <div className="model-label">
              <span className="form-label">Modell</span>
              <button
                className="text-button"
                disabled={!key || loading}
                onClick={() => void loadModels()}
              >
                {loading ? (
                  <LoaderCircle className="animate-spin" size={12} />
                ) : (
                  <Search size={12} />
                )}
                Modelle laden
              </button>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="model-select">
                  {model || "Verfügbare Modelle abrufen"}
                  <ChevronDown size={14} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="max-h-64 w-80">
                {models.length ? (
                  models.map((m) => (
                    <DropdownMenuItem key={m} onSelect={() => setModel(m)}>
                      {m}
                    </DropdownMenuItem>
                  ))
                ) : (
                  <DropdownMenuItem disabled>Zuerst Modelle laden</DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <label className="form-label">
              Eigene Modell-ID (optional)
              <input
                className="field"
                aria-label="Eigene Modell-ID"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={`Modell-ID aus deinem ${current.label}-Konto`}
              />
            </label>
            <div className="privacy-note">
              <ShieldCheck size={17} />
              <div>
                <strong>BYOK · Schlüssel nur in diesem Browser</strong>
                <p>
                  Der Schlüssel wird nur lokal in diesem Browser gespeichert und nie in die Cloud
                  übertragen – auch nicht, wenn du angemeldet bist. „Verbindung entfernen“ löscht
                  ihn. Nur aktivierte Kontextdateien,
                  Gesprächsnachrichten und ausdrücklich angehängte Bilder werden beim Senden an
                  {" "}{current.company} übertragen.
                </p>
                <p>
                  EU-Verarbeitung und Zero-Data-Retention sind nicht verifiziert und werden hier
                  nicht zugesichert.
                </p>
              </div>
            </div>
            <label className="consent-label">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Ich möchte den ausgewählten Kontext bei KI-Anfragen an {current.company} senden.
            </label>
            {error && <p className="error-text">{error}</p>}
            <div className="dialog-actions">
              <button
                className="secondary-button"
                onClick={() => {
                  const keys = { ...p.ai.keys };
                  const models = { ...p.ai.models };
                  delete keys[provider];
                  delete models[provider];
                  const left = PROVIDER_IDS.find((id) => keys[id]);
                  p.onConfig({ provider: left ?? BUILTIN, keys, models });
                  p.onClose();
                }}
              >
                Verbindung entfernen
              </button>
              <button
                className="primary-button"
                disabled={!key.trim() || !model.trim() || !consent}
                onClick={() => {
                  p.onConfig({
                    provider,
                    keys: { ...p.ai.keys, [provider]: key.trim() },
                    models: { ...p.ai.models, [provider]: model.trim() },
                  });
                  p.onClose();
                }}
              >
                <Check size={14} />
                Verbindung nutzen
              </button>
            </div>
              </>
            )}
            <div className="reset-section">
              <div>
                <strong>Geöffnetes Projekt zurücksetzen</strong>
                <p>
                  Löscht den lokalen Stand in diesem Browser und stellt das Beispielprojekt wieder
                  her. Projekte in deiner Cloud bleiben erhalten.
                </p>
              </div>
              {confirmReset ? (
                <div className="dialog-actions">
                  <button className="secondary-button" onClick={() => setConfirmReset(false)}>
                    Abbrechen
                  </button>
                  <button className="danger-button" onClick={p.onReset}>
                    <RotateCcw size={14} />
                    Ja, alles zurücksetzen
                  </button>
                </div>
              ) : (
                <button
                  className="secondary-button full-width"
                  onClick={() => setConfirmReset(true)}
                >
                  <RotateCcw size={14} />
                  Projekt zurücksetzen
                </button>
              )}
            </div>
          </>
        )}
        {(p.dialog === "share" || p.dialog === "export") && (
          <>
            <div className="export-summary">
              <FilePlus2 size={23} />
              <div>
                <strong>Vollständiges Projekt</strong>
                <p>{Object.keys(p.files).length} Quelldateien + review_notes.md</p>
              </div>
              <span className="zip-badge">.ZIP</span>
            </div>
            <div className="privacy-note">
              <Info size={16} />
              <div>
                <strong>Dein Projekt gehört dir</strong>
                <p>
                  Ohne Anmeldung liegt dein Paper nur lokal in diesem Browser, mit Konto zusätzlich
                  in deiner Cloud. Der ZIP-Export sichert es unabhängig davon. Einladungen für
                  gemeinsame Cloud-Projekte verwaltest du über „Teilen“.
                </p>
              </div>
            </div>
            <button className="primary-button full-width" onClick={p.onExport}>
              <Download size={15} />
              ZIP herunterladen
            </button>
            <button className="secondary-button full-width" onClick={() => window.print()}>
              Vorschau drucken / als PDF speichern
            </button>
          </>
        )}
        {p.dialog === "newfile" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) {
                p.onNewFile(name.trim());
                setName("");
              }
            }}
          >
            <label className="form-label">
              Dateiname
              <input
                className="field"
                autoFocus
                aria-label="Neuer Dateiname"
                placeholder="chapters/diskussion.tex"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <p className="field-hint">Unterstützt .tex und .bib. Ordner mit / anlegen.</p>
            <button className="primary-button full-width" disabled={!name.trim()}>
              <FilePlus2 size={14} />
              Datei erstellen
            </button>
          </form>
        )}
        {p.dialog === "firewall" && (
          <>
            <div className="firewall-summary">
              <span className="verified-tag">
                <Check size={12} />
                {citations.length - missing.length} in .bib
              </span>
              <span className={missing.length ? "warning-tag" : "verified-tag"}>
                <ShieldAlert size={12} />
                {missing.length} fehlend
              </span>
            </div>
            <div className="citation-list">
              {citations.map((c, i) => (
                <div className="citation-row" key={`${c.key}-${i}`}>
                  <div className="citation-key">
                    {c.missing ? (
                      <ShieldAlert size={16} className="removed" />
                    ) : (
                      <ShieldCheck size={16} className="added" />
                    )}
                    <strong>{c.key}</strong>
                  </div>
                  <span className="citation-location">{c.file}</span>
                  {c.missing ? (
                    <>
                      <span className="missing-label">Halluzination / Fehlt in .bib</span>
                      <button className="secondary-button" onClick={() => p.onLiterature(c.key)}>
                        <Search size={12} />
                        Crossref suchen
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="bib-label">
                        In .bib vorhanden · {verified[c.key] ?? "DOI nicht live geprüft"}
                      </span>
                      {c.doi && (
                        <button
                          className="text-button"
                          disabled={verified[c.key] === "Prüfung läuft …"}
                          onClick={() => {
                            setVerified((prev) => ({ ...prev, [c.key]: "Prüfung läuft …" }));
                            void verifyDoi(c.doi)
                              .then((ok) =>
                                setVerified((prev) => ({
                                  ...prev,
                                  [c.key]: ok ? "DOI verifiziert" : "DOI nicht gefunden",
                                })),
                              )
                              .catch(() =>
                                setVerified((prev) => ({
                                  ...prev,
                                  [c.key]: "Crossref nicht erreichbar",
                                })),
                              );
                          }}
                        >
                          <ExternalLink size={12} />
                          DOI live prüfen
                        </button>
                      )}
                    </>
                  )}
                </div>
              ))}
              {!citations.length && <p>Keine Zitationen im Projekt gefunden.</p>}
            </div>
            <div className="reset-section">
              <div>
                <strong>Gibt es jede Quelle wirklich?</strong>
                <p>
                  Schlägt alle {entries.length} Einträge der Literaturdatei bei Crossref und arXiv
                  nach: Kennung (DOI, arXiv-Nummer) und Titel müssen zusammenpassen. Dazu werden
                  Titel, Erstautor und Kennungen an diese Dienste gesendet.
                </p>
              </div>
              <button
                className="primary-button full-width"
                disabled={checking || !entries.length}
                onClick={() => void checkAll()}
              >
                {checking ? <LoaderCircle size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                {checking ? `Prüfe ${Object.keys(checks).length} von ${entries.length} …` : "Alle Quellen prüfen"}
              </button>
              {done.length > 0 && !checking && (
                <div className="firewall-summary">
                  <span className="verified-tag">
                    <Check size={12} />
                    {done.filter((check) => check.status === "bestätigt").length} bestätigt
                  </span>
                  <span className={doubtful.length ? "warning-tag" : "verified-tag"}>
                    <ShieldAlert size={12} />
                    {doubtful.length} fraglich
                  </span>
                </div>
              )}
              <div className="citation-list">
                {entries.map((entry) => {
                  const check = checks[entry.key];
                  if (!check) return null;
                  const bad = check !== "läuft" && (check.status === "nicht gefunden" || check.status === "abweichend");
                  return (
                    <div className="citation-row" key={entry.key}>
                      <div className="citation-key">
                        {check === "läuft" ? (
                          <LoaderCircle size={16} className="animate-spin" />
                        ) : bad ? (
                          <ShieldAlert size={16} className="removed" />
                        ) : check.status === "bestätigt" ? (
                          <ShieldCheck size={16} className="added" />
                        ) : (
                          <Info size={16} />
                        )}
                        <strong>{entry.key}</strong>
                      </div>
                      {check !== "läuft" && (
                        <span className={bad ? "missing-label" : "bib-label"}>
                          {check.status === "bestätigt"
                            ? "Bestätigt"
                            : check.status === "abweichend"
                              ? "Kennung passt nicht zum Titel"
                              : check.status === "nicht gefunden"
                                ? "Nicht gefunden"
                                : "Nicht prüfbar"}{" "}
                          · {check.detail}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <p className="field-hint">
              Eine bestätigte Quelle existiert – ob sie deine Aussage belegt, musst du selbst prüfen.
            </p>
          </>
        )}
        {p.dialog === "templates" && (
          <>
            <div className="citation-list">
              {TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  className={template.id === chosen?.id ? "template-card active" : "template-card"}
                  aria-pressed={template.id === chosen?.id}
                  onClick={() => setTemplate(template)}
                >
                  <strong>{template.name}</strong>
                  <span>{template.description}</span>
                </button>
              ))}
            </div>
            <button
              className="primary-button full-width"
              disabled={!chosen}
              onClick={() => chosen && p.onTemplate(chosen)}
            >
              <FilePlus2 size={14} />
              {chosen ? `${chosen.name} als neues Projekt öffnen` : "Vorlage auswählen"}
            </button>
            <p className="field-hint">
              Die Vorlage ersetzt, was gerade geöffnet ist. Ein Cloud-Projekt bleibt in deiner Cloud
              erhalten; ein nur lokal gespeichertes Projekt bitte vorher als ZIP exportieren.
            </p>
          </>
        )}
        {p.dialog === "conference" && (
          <>
            <div className="conference-grid">
              {["IEEE", "NeurIPS", "Springer LNCS", "APA"].map((f) => (
                <button
                  key={f}
                  className={format === f ? "conference-option active" : "conference-option"}
                  onClick={() => setFormat(f)}
                >
                  <BookOpen size={20} />
                  <strong>{f}</strong>
                  <span>
                    {f === "IEEE"
                      ? "Technik & Informatik"
                      : f === "NeurIPS"
                        ? "Machine Learning"
                        : f === "APA"
                          ? "Psychologie & Sozialforschung"
                          : "Computer Science"}
                  </span>
                </button>
              ))}
            </div>
            <p className="field-hint">
              Die KI erstellt einen überprüfbaren Vorschlag. Benötigte Klassen und Pakete müssen in
              deiner TeX-Umgebung verfügbar sein.
            </p>
            <button className="primary-button full-width" onClick={() => p.onConference(format)}>
              Änderung vorschlagen
            </button>
          </>
        )}
        {p.dialog === "layout" && (
          <>
            <div className="layout-results">
              {p.document.warnings.length ? (
                p.document.warnings.map((warning, i) => (
                  <div key={i}>
                    <ShieldAlert size={16} />
                    {warning}
                  </div>
                ))
              ) : (
                <div className="layout-pass">
                  <Check size={18} />
                  <span>Keine statischen Layout-Probleme gefunden.</span>
                </div>
              )}
            </div>
            <div className="privacy-note">
              <Info size={16} />
              <p>
                Die Browser-Vorschau unterstützt Titel, Abschnitte, einfache Formeln und Zitate.
                Tabellen, TikZ, Bilder, komplexe Pakete und echte Seitenumbrüche benötigen einen
                vollständigen TeX-Compiler.
              </p>
            </div>
            {p.document.warnings.length > 0 && (
              <button className="primary-button" onClick={() => p.onRepair(p.document.warnings)}>
                Mit KI prüfen
              </button>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
