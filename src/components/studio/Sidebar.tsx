import { useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileImage,
  Folder,
  MessageSquare,
  PanelLeftClose,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  ArrowUpRight,
  LoaderCircle,
  CornerDownRight,
  ImagePlus,
  CornerDownLeft,
  Trash2,
} from "lucide-react";
import { IMAGE_ACCEPT, isImageFile } from "@/services/assets";
import type { OutlineItem } from "@/services/compiler";
import {
  LITERATURE_SOURCES,
  ZOTERO_STORAGE_KEY,
  fetchZotero,
  searchLiterature,
  type LiteratureResult,
  type LiteratureSource,
} from "@/services/citations";
import type { Message } from "@/services/gemini";
export function StudioLogo({ small = false }: { small?: boolean }) {
  return (
    <span className={small ? "studio-logo small" : "studio-logo"}>
      <svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <path
          d="M14 2 25 8.3v11.4L14 26 3 19.7V8.3L14 2Z"
          stroke="currentColor"
          strokeWidth="1.4"
        />
        <path d="m14 7 6 3.5v7L14 21l-6-3.5v-7L14 7Z" stroke="currentColor" strokeWidth="1.4" />
        <path
          d="m8 10.5 6 3.5 6-3.5M14 14v7M14 2v5M3 19.7l5-2.2m12 0 5 2.2"
          stroke="currentColor"
          strokeWidth="1.2"
        />
      </svg>
    </span>
  );
}
export function Sidebar(p: {
  title: string;
  onTitle: (value: string) => void;
  tab: string;
  onTab: (tab: string) => void;
  files: Record<string, string>;
  active: string;
  onFile: (name: string) => void;
  outline: OutlineItem[];
  onJump: (item: OutlineItem) => void;
  onSettings: () => void;
  onCollapse: () => void;
  onShare: () => void;
  onNewFile: () => void;
  onAddCitation: (item: LiteratureResult) => void;
  /** Adds entries (BibTeX) to the project's bibliography and reports how many were new. */
  onImportBib: (bibtex: string) => { added: number; skipped: number };
  onUploadImages: (files: File[]) => void;
  onInsertImage: (name: string) => void;
  onDeleteImage: (name: string) => void;
  messages: Message[];
  literatureQuery: string;
}) {
  const [filter, setFilter] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState(p.literatureQuery);
  const [results, setResults] = useState<LiteratureResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [source, setSource] = useState<LiteratureSource>("crossref");
  const sourceLabel = LITERATURE_SOURCES.find((item) => item.id === source)?.label ?? "Crossref";
  const [zotero, setZotero] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(ZOTERO_STORAGE_KEY) ?? "{}") as Record<string, unknown>;
      return {
        userId: typeof saved["userId"] === "string" ? saved["userId"] : "",
        apiKey: typeof saved["apiKey"] === "string" ? saved["apiKey"] : "",
      };
    } catch {
      return { userId: "", apiKey: "" };
    }
  });
  const [zoteroOpen, setZoteroOpen] = useState(false);
  const [zoteroBusy, setZoteroBusy] = useState(false);
  const [zoteroNote, setZoteroNote] = useState("");
  const importZotero = async () => {
    setZoteroBusy(true);
    setZoteroNote("");
    try {
      const bibtex = await fetchZotero(zotero.userId, zotero.apiKey);
      try {
        localStorage.setItem(ZOTERO_STORAGE_KEY, JSON.stringify(zotero));
      } catch {
        /* The connection still works for this visit. */
      }
      const { added, skipped } = p.onImportBib(bibtex);
      setZoteroNote(
        added
          ? `${added} Einträge aus Zotero übernommen${skipped ? `, ${skipped} waren schon da` : ""}.`
          : skipped
            ? "Alle Einträge aus Zotero sind schon in der Literaturdatei."
            : "Die Zotero-Bibliothek enthält keine Einträge.",
      );
    } catch (e) {
      setZoteroNote(e instanceof Error ? e.message : "Zotero-Import fehlgeschlagen.");
    } finally {
      setZoteroBusy(false);
    }
  };
  const [folderOpen, setFolderOpen] = useState(true);
  const imageInput = useRef<HTMLInputElement>(null);
  const matches = (name: string) => name.toLowerCase().includes(filter.toLowerCase());
  const sources = Object.keys(p.files).filter((name) => !isImageFile(name));
  const images = Object.keys(p.files).filter(isImageFile);
  const search = async () => {
    if (!query.trim()) return;
    setBusy(true);
    setError("");
    try {
      setResults(await searchLiterature(query, source));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Suche fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside className="studio-sidebar" aria-label="Projektdateien">
      <div className="sidebar-brand">
        <StudioLogo />
        <span>
          LaTeX <strong>AI Studio</strong>
        </span>
        <div className="status-spacer" />
        <button className="icon-button" aria-label="Einstellungen" onClick={p.onSettings}>
          <Settings2 size={15} />
        </button>
        <button className="icon-button" aria-label="Seitenleiste schließen" onClick={p.onCollapse}>
          <PanelLeftClose size={15} />
        </button>
      </div>
      <div className="project-heading">
        <div className="project-name">
          <input
            aria-label="Projektname"
            value={p.title}
            onChange={(e) => p.onTitle(e.target.value)}
          />
          <ChevronDown size={12} />
        </div>
        <button className="share-button" onClick={p.onShare}>
          Teilen
          <ArrowUpRight size={11} />
        </button>
      </div>
      <div className="project-meta">PERSÖNLICHER ARBEITSBEREICH</div>
      <div className="sidebar-tabs">
        {["Dateien", "Chats", "Literatur"].map((tab) => (
          <button key={tab} className={p.tab === tab ? "active" : ""} onClick={() => p.onTab(tab)}>
            {tab}
          </button>
        ))}
        <span className="status-spacer" />
        {p.tab === "Dateien" && (
          <>
            <button
              className="icon-button"
              aria-label="Dateien durchsuchen"
              onClick={() => setSearchOpen(!searchOpen)}
            >
              <Search size={13} />
            </button>
            <button
              className="icon-button"
              aria-label="Bild hochladen"
              title="Bild hochladen (PNG, JPG, SVG, WebP)"
              onClick={() => imageInput.current?.click()}
            >
              <ImagePlus size={14} />
            </button>
            <input
              ref={imageInput}
              type="file"
              accept={IMAGE_ACCEPT}
              multiple
              className="hidden"
              aria-label="Bilddateien auswählen"
              onChange={(e) => {
                p.onUploadImages([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
            <button className="icon-button" aria-label="Neue Datei" onClick={p.onNewFile}>
              <Plus size={15} />
            </button>
          </>
        )}
      </div>
      <div className="sidebar-content">
        {p.tab === "Dateien" && (
          <>
            {searchOpen && (
              <input
                className="field file-search"
                aria-label="Dateien filtern"
                placeholder="Datei suchen …"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            )}
            <div className="file-tree">
              {sources
                .filter((f) => !f.includes("/") && matches(f))
                .map((name) => (
                  <button
                    key={name}
                    onClick={() => p.onFile(name)}
                    className={`tree-file ${p.active === name ? "active" : ""}`}
                  >
                    <FileCode2 size={14} />
                    <span>{name}</span>
                    {p.active === name && <span className="active-file-dot" />}
                  </button>
                ))}
              {sources.some((f) => f.includes("/")) && (
                <>
                  <button className="tree-folder" onClick={() => setFolderOpen(!folderOpen)}>
                    {folderOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                    <Folder size={14} />
                    chapters
                  </button>
                  {folderOpen &&
                    sources
                      .filter((f) => f.includes("/") && matches(f))
                      .map((name) => (
                        <button
                          key={name}
                          className={`tree-file nested ${p.active === name ? "active" : ""}`}
                          onClick={() => p.onFile(name)}
                        >
                          <FileCode2 size={14} />
                          <span>{name.split("/").pop()}</span>
                        </button>
                      ))}
                </>
              )}
              {images.filter(matches).map((name) => (
                <div className="tree-image" key={name}>
                  <img src={p.files[name]} alt="" />
                  <span title={name}>{name.split("/").pop()}</span>
                  <button
                    className="icon-button"
                    aria-label={`${name} in Editor einfügen`}
                    title="In Editor einfügen"
                    onClick={() => p.onInsertImage(name)}
                  >
                    <CornerDownLeft size={13} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`${name} löschen`}
                    title="Bild löschen"
                    onClick={() => p.onDeleteImage(name)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              {images.length === 0 && (
                <button
                  className="tree-placeholder"
                  title="Bild hochladen (PNG, JPG, SVG, WebP)"
                  onClick={() => imageInput.current?.click()}
                >
                  <FileImage size={14} />
                  Bild hochladen<span>PNG · JPG · SVG · WebP</span>
                </button>
              )}
            </div>
          </>
        )}
        {p.tab === "Chats" && (
          <div className="sidebar-chat-list">
            <div className="sidebar-section-label">AKTUELLES GESPRÄCH</div>
            {p.messages.length ? (
              p.messages
                .filter((m) => m.role === "user")
                .map((m, i) => (
                  <div className="saved-chat" key={i}>
                    <MessageSquare size={14} />
                    <span>{m.content.slice(0, 80)}</span>
                  </div>
                ))
            ) : (
              <div className="sidebar-empty">
                <MessageSquare size={23} />
                <p>Platz für gute Gedanken.</p>
                <span>Deine Fragen erscheinen hier.</span>
              </div>
            )}
          </div>
        )}
        {p.tab === "Literatur" && (
          <div className="literature-panel">
            <div className="sidebar-section-label">LITERATURSUCHE</div>
            <div className="auth-tabs" role="tablist" aria-label="Quelle der Literatursuche">
              {LITERATURE_SOURCES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={source === item.id}
                  className={source === item.id ? "active" : ""}
                  onClick={() => {
                    setSource(item.id);
                    setResults([]);
                    setError("");
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void search();
              }}
            >
              <div className="literature-search">
                <input
                  aria-label="Literatur suchen"
                  placeholder="Titel, Autor oder DOI …"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <button aria-label={`${sourceLabel} durchsuchen`} disabled={busy}>
                  {busy ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <Search size={15} />
                  )}
                </button>
              </div>
            </form>
            <p className="literature-hint">Suchbegriffe werden an {sourceLabel} gesendet.</p>
            {error && <p className="error-text">{error}</p>}
            {results.map((item, i) => (
              <div className="literature-result" key={`${item.doi}-${item.arxiv ?? item.pmid ?? ""}-${i}`}>
                <h4>{item.title}</h4>
                <p>{item.authors}</p>
                <span>
                  {item.year} · {item.journal}
                </span>
                {item.doi && (
                  <a href={`https://doi.org/${item.doi}`} target="_blank" rel="noreferrer">
                    DOI
                    <ArrowUpRight size={11} />
                  </a>
                )}
                {item.arxiv && (
                  <a href={`https://arxiv.org/abs/${item.arxiv}`} target="_blank" rel="noreferrer">
                    arXiv
                    <ArrowUpRight size={11} />
                  </a>
                )}
                {item.pmid && (
                  <a href={`https://pubmed.ncbi.nlm.nih.gov/${item.pmid}/`} target="_blank" rel="noreferrer">
                    PubMed
                    <ArrowUpRight size={11} />
                  </a>
                )}
                <button onClick={() => p.onAddCitation(item)}>
                  <Plus size={12} />
                  In .bib & zitieren
                </button>
              </div>
            ))}
            {!results.length && !busy && (
              <div className="sidebar-empty">
                <BookOpen size={24} />
                <p>Fundierte Forschung.</p>
                <span>Finde Literatur und übernimm echte Quellen in dein Paper.</span>
              </div>
            )}
            <div className="sidebar-section-label">ZOTERO</div>
            {zoteroOpen ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void importZotero();
                }}
              >
                <input
                  className="field"
                  aria-label="Zotero-Benutzer-ID"
                  placeholder="Benutzer-ID (Ziffern)"
                  inputMode="numeric"
                  value={zotero.userId}
                  onChange={(e) => setZotero({ ...zotero, userId: e.target.value })}
                />
                <input
                  className="field"
                  type="password"
                  autoComplete="off"
                  aria-label="Zotero-Schlüssel"
                  placeholder="Zotero-Schlüssel (Lesezugriff)"
                  value={zotero.apiKey}
                  onChange={(e) => setZotero({ ...zotero, apiKey: e.target.value })}
                />
                <button
                  className="primary-button full-width"
                  disabled={zoteroBusy || !zotero.userId.trim() || !zotero.apiKey.trim()}
                >
                  {zoteroBusy ? <LoaderCircle size={13} className="animate-spin" /> : <Plus size={13} />}
                  Bibliothek in .bib übernehmen
                </button>
                <p className="literature-hint">
                  ID und Schlüssel findest du in Zotero unter{" "}
                  <a href="https://www.zotero.org/settings/keys" target="_blank" rel="noreferrer">
                    Einstellungen → Sicherheit
                  </a>
                  . Beides bleibt nur in diesem Browser; die Bibliothek wird direkt von Zotero geladen.
                </p>
              </form>
            ) : (
              <button className="secondary-button full-width" onClick={() => setZoteroOpen(true)}>
                <BookOpen size={13} />
                Zotero-Bibliothek verbinden
              </button>
            )}
            {zoteroNote && <p className="literature-hint" role="status">{zoteroNote}</p>}
          </div>
        )}
      </div>
      <div className="document-outline">
        <div className="outline-heading">
          <span>DOKUMENTSTRUKTUR</span>
          <ChevronDown size={12} />
        </div>
        {p.outline.map((item, index) => (
          <button
            key={`${item.file}-${index}`}
            className={`outline-item level-${item.level}`}
            onClick={() => p.onJump(item)}
            title={`${item.file}:${item.line}`}
          >
            {item.level === 0 ? (
              <FileCode2 size={12} />
            ) : item.level === 2 ? (
              <CornerDownRight size={11} />
            ) : (
              <span className="outline-dot" />
            )}
            <span>{item.title}</span>
          </button>
        ))}
      </div>
      <div className="sidebar-bottom">
        <span className="local-badge">
          <span className="online-dot" />
          Lokales Projekt
        </span>
        <ShieldCheck size={13} />
        <span className="user-avatar">AW</span>
      </div>
    </aside>
  );
}
