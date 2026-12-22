import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Cloud,
  CloudAlert,
  CloudOff,
  LoaderCircle,
  FileCode2,
  PanelLeft,
  Sparkles,
  ShieldCheck,
  ArrowUpRight,
  MessageSquare,
  History,
} from "lucide-react";
import { EditorView } from "@codemirror/view";
import { Toaster, toast } from "sonner";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { EditorPane } from "./EditorPane";
import { PreviewPane, type SourceLocation } from "./PreviewPane";
import { Sidebar, StudioLogo } from "./Sidebar";
import { ChatPane } from "./ChatPane";
import { StudioDialogs } from "./StudioDialogs";
import { MathFonts } from "./MathFonts";
import { AccountDialogs, AccountMenu, type AccountDialog } from "./AccountDialogs";
import { useCloud } from "./useCloud";
import { useCollab, type CollabSignal } from "./useCollab";
import { CollabPanel, type CollabView, type CommentDraft } from "./CollabPanel";
import type { RemoteMarks } from "./collab-editor";
import { locateComment } from "@/services/comments";
import { people, peerInitials } from "@/services/presence";
import { PdfDialogs, type PdfState } from "./PdfDialogs";
import { PdfError, compilePdf, hasPdfConsent, savePdfConsent } from "@/services/pdf";
import { useAuth } from "@/hooks/use-auth";
import type { ProjectData } from "@/services/cloud";
import { collectLabels, compileProject, parseOutline } from "@/services/compiler";
import { parseBib } from "@/services/bibliography";
import {
  MAX_IMAGE_BYTES,
  dataUrlToBlob,
  figureSnippet,
  imageSignature,
  isImageDataUrl,
  isImageFile,
  readImageFile,
  safeImageName,
} from "@/services/assets";
import { starterFiles, introductionOriginal, introductionImproved } from "@/services/starter";
import {
  applyDiff,
  type Message,
  type ProposedDiff,
  type ImageInput,
} from "@/services/gemini";
import { BUILTIN, PROVIDERS, streamBuiltin, streamChat } from "@/services/ai";
import { supabase } from "@/integrations/supabase/client";
import { mergeBib, toBibTex, type LiteratureResult } from "@/services/citations";
import { exportProject, deliverFile } from "@/services/project";
import {
  clearPendingImport,
  peekPendingImport,
  readExport,
  skippedNotice,
} from "@/services/migrate";
import {
  clearWorkspace,
  loadAiConfig,
  loadLayout,
  loadWorkspace,
  saveAssets,
  saveAiConfig,
  saveLayout,
  saveWorkspace,
} from "@/services/workspace-storage";

const DEFAULT_TITLE = "Neues Projekt";
const DEFAULT_MODE = "Gutachter (Streng)";

const exampleDiff: ProposedDiff = {
  file: "main.tex",
  title: "Einleitung präzisieren",
  original: introductionOriginal,
  replacement: introductionImproved,
  reason:
    "Ein konkreterer Einstieg verbindet den wissenschaftlichen Kontext mit deiner Forschungsfrage. Dies ist ein Beispielvorschlag, keine KI-generierte Antwort.",
};

export default function Workspace() {
  // Read synchronously (this component only renders in the browser) so the editor
  // mounts with the saved project instead of the starter files.
  // A project handed over by the move page ("/umzug") opens instead of the saved one.
  const [handedOver] = useState(peekPendingImport);
  const [saved] = useState(() =>
    handedOver
      ? { ...loadWorkspace(), files: handedOver.files, active: handedOver.active, title: handedOver.title, messages: [] }
      : loadWorkspace(),
  );
  useEffect(() => {
    if (!handedOver) return;
    clearPendingImport();
    const notice = skippedNotice(handedOver.skipped);
    if (notice) toast.warning(notice, { duration: 12_000 });
    else toast.success("Projekt importiert");
  }, [handedOver]);
  const [savedLayout] = useState(loadLayout);
  const [files, setFiles] = useState<Record<string, string>>(
    () => saved?.files ?? { ...starterFiles },
  );
  const [active, setActive] = useState(saved?.active ?? "main.tex");
  const [title, setTitle] = useState(saved?.title ?? DEFAULT_TITLE);
  const [sidebarTab, setSidebarTab] = useState("Dateien");
  const [mobileTab, setMobileTab] = useState("Editor & KI");
  const [sidebar, setSidebar] = useState(savedLayout.sidebar);
  const [dock, setDock] = useState<"bottom" | "right">(savedLayout.dock);
  const [swapped, setSwapped] = useState(savedLayout.swapped);
  const [chatOpen, setChatOpen] = useState(true);
  const [dialog, setDialog] = useState<string | null>(null);
  // Images reach the preview as short blob URLs, so recompiling never copies megabytes of image data.
  const assetUrls = useRef(new Map<string, { data: string; url: string }>());
  const build = useCallback(
    (source: Record<string, string>) =>
      compileProject(source, {
        assetUrl: (name) => {
          const data = source[name];
          if (!isImageDataUrl(data)) return undefined;
          const cached = assetUrls.current.get(name);
          if (cached?.data === data) return cached.url;
          if (cached) URL.revokeObjectURL(cached.url);
          try {
            const url = URL.createObjectURL(dataUrlToBlob(data));
            assetUrls.current.set(name, { data, url });
            return url;
          } catch {
            return undefined;
          }
        },
      }),
    [],
  );
  const [compiled, setCompiled] = useState(() => build(files));
  const [previewFocus, setPreviewFocus] = useState<(SourceLocation & { nonce: number }) | null>(
    null,
  );
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState("");
  const [chatSelection, setChatSelection] = useState("");
  const [context, setContext] = useState(["main.tex", "references.bib"]);
  const [mode, setMode] = useState(saved?.mode ?? DEFAULT_MODE);
  const [messages, setMessages] = useState<Message[]>(saved?.messages ?? []);
  const [busy, setBusy] = useState(false);
  const [builtinRequestsLeft, setBuiltinRequestsLeft] = useState<number | null>(null);
  const [ai, setAi] = useState(loadAiConfig);
  const builtin = ai.provider === BUILTIN;
  const provider = ai.provider === BUILTIN ? null : ai.provider;
  const apiKey = provider ? (ai.keys[provider] ?? "") : "";
  const model = provider ? (ai.models[provider] ?? "") : "";
  const [accountDialog, setAccountDialog] = useState<AccountDialog>(null);
  const [literatureQuery, setLiteratureQuery] = useState("");
  const [compact, setCompact] = useState(false);
  const editor = useRef<EditorView | null>(null);
  const abort = useRef<AbortController | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const pendingJump = useRef<SourceLocation | null>(null);
  const storageOk = useRef({ text: true, images: true });
  const filesRef = useRef(files);
  filesRef.current = files;

  // Image URLs are not revoked here: the rendered preview still points at them until the page closes.
  useEffect(() => () => abort.current?.abort(), []);

  // Persist layout settings
  useEffect(() => {
    saveLayout({ dock, swapped, sidebar });
  }, [dock, swapped, sidebar]);

  // Opens the connection to the AI provider ahead of the first question, which saves its setup time.
  useEffect(() => {
    if (!apiKey || !provider) return;
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = new URL(PROVIDERS[provider].base ?? "https://generativelanguage.googleapis.com").origin;
    document.head.appendChild(link);
    return () => link.remove();
  }, [provider, apiKey]);

  // An invitation link opens the sign-in for guests and the project list for signed-in people.
  const invited = useRef(new URLSearchParams(window.location.search).has("einladung"));

  // Persist files, active file, title, mode & chat history on every change (not for every word
  // of a streaming answer: that would rewrite the whole project many times per second)
  useEffect(() => {
    if (busy) return;
    const ok = saveWorkspace({ files, active, title, messages, mode });
    if (!ok && storageOk.current.text)
      toast.warning("Der Browser konnte das Projekt nicht lokal speichern. Bitte als ZIP exportieren.");
    storageOk.current.text = ok;
  }, [files, active, title, messages, mode, busy]);

  // Persist uploaded images separately, only when one is added, replaced or removed
  const images = imageSignature(files);
  useEffect(() => {
    const ok = saveAssets(filesRef.current);
    if (!ok && storageOk.current.images)
      toast.warning(
        "Die Bilder sind zu groß für den lokalen Speicher und gehen beim Neuladen verloren. Bitte als ZIP exportieren.",
      );
    storageOk.current.images = ok;
  }, [images]);

  // Auto-compile live preview on edit (debounced 400ms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setCompiled(build(files));
      setDirty(false);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [files, build]);

  // Replaces the open project (cloud project opened, new project, ZIP import, reset). `soft`
  // only merges in what other people saved: the answer in progress, the open file and the
  // selection stay as they are.
  const applyProject = useCallback(
    (project: ProjectData, soft = false) => {
      if (soft) {
        filesRef.current = project.files;
        setFiles(project.files);
        setActive(project.active);
        setContext((names) => names.filter((name) => project.files[name] !== undefined));
        setTitle(project.title);
        setMessages(project.messages);
        return;
      }
      abort.current?.abort();
      filesRef.current = project.files;
      setFiles(project.files);
      setActive(project.active);
      setContext(
        [project.active, "references.bib"].filter(
          (name, index, list) => project.files[name] !== undefined && list.indexOf(name) === index,
        ),
      );
      setTitle(project.title);
      setMessages(project.messages);
      setCompiled(build(project.files));
      setDirty(false);
      setSelected("");
      setChatSelection("");
    },
    [build],
  );
  const { user, ready: authReady } = useAuth();
  const projectData = useMemo(
    () => ({ title, files, active, messages }),
    [title, files, active, messages],
  );
  // Presence, comments and versions of the open cloud project. The live channel belongs to
  // useCloud, which hands over what it hears.
  const collabSignal = useRef<CollabSignal>(() => undefined);
  const [othersHere, setOthersHere] = useState(false);
  const cloud = useCloud({
    user,
    data: projectData,
    apply: applyProject,
    onSignal: (event, payload) => collabSignal.current(event, payload),
    fast: othersHere,
  });
  const collab = useCollab({ projectId: cloud.projectId, title, files });
  collabSignal.current = collab.signal;
  const here = useMemo(() => people(collab.peers), [collab.peers]);
  useEffect(() => setOthersHere(here.length > 0), [here.length]);
  const [collabView, setCollabView] = useState<CollabView>(null);
  const [commentDraft, setCommentDraft] = useState<CommentDraft | null>(null);
  const openComments = collab.comments.filter((item) => !item.parent_id && !item.resolved_at);
  const activeText = files[active] ?? "";
  const marks = useMemo<RemoteMarks>(
    () => ({
      cursors: collab.peers
        .filter((peer) => peer.file === active)
        .map((peer) => ({
          id: peer.client,
          name: peer.name,
          color: peer.color,
          line: peer.line,
          col: peer.col,
          toLine: peer.toLine,
          toCol: peer.toCol,
        })),
      commentLines: collab.comments
        .filter((item) => !item.parent_id && !item.resolved_at && item.file === active)
        .map((item) => locateComment(activeText, item.line, item.quote)),
    }),
    [collab.peers, collab.comments, active, activeText],
  );

  useEffect(() => {
    if (!authReady || !invited.current) return;
    invited.current = false;
    window.history.replaceState(null, "", window.location.pathname);
    setAccountDialog(user ? "projects" : "auth");
  }, [authReady, user]);

  const compile = useCallback(() => {
    setCompiled(build(filesRef.current));
    setDirty(false);
  }, [build]);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 899px)");
    const sync = () => setCompact(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        compile();
        toast.success("Browser-Vorschau aktualisiert");
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [compile]);

  // Real PDF: the project is typeset by an outside LaTeX service, after the visitor agreed once.
  const [pdf, setPdf] = useState<PdfState>({ step: "idle" });
  const makePdf = async () => {
    setPdf({ step: "working" });
    try {
      const blob = await compilePdf(filesRef.current);
      const name = title.trim().replace(/[\\/:*?"<>|]+/g, " ").slice(0, 80) || "dokument";
      await deliverFile(blob, `${name}.pdf`);
      setPdf({ step: "idle" });
      toast.success("PDF erstellt");
    } catch (error) {
      setPdf({
        step: "failed",
        message: error instanceof Error ? error.message : "Das PDF konnte nicht erstellt werden.",
        log: error instanceof PdfError ? error.log : "",
      });
    }
  };

  const outline = useMemo(() => parseOutline(files), [files]);
  const labels = useMemo(() => collectLabels(files), [files]);
  const bibText = Object.entries(files)
    .filter(([name]) => name.endsWith(".bib"))
    .map(([, text]) => text)
    .join("\n");
  const citeOptions = useMemo(
    () =>
      parseBib(bibText).map((entry) => ({
        key: entry.key,
        detail: [entry.fields["author"]?.split(/\s+and\s+/i)[0]?.split(",")[0], entry.fields["year"]]
          .filter(Boolean)
          .join(" "),
      })),
    [bibText],
  );
  const editorVisible = !compact || mobileTab === "Editor & KI";

  const updateFiles = (next: Record<string, string>) => {
    setFiles(next);
    setDirty(true);
  };

  const onFile = (name: string) => {
    setActive(name);
    setContext([
      name,
      ...(name !== "references.bib" && files["references.bib"] !== undefined
        ? ["references.bib"]
        : []),
    ]);
    setSelected("");
    setMobileTab("Editor & KI");
  };

  const reveal = (view: EditorView, line: number) => {
    const target = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)));
    view.dispatch({
      selection: { anchor: target.from, head: target.to },
      effects: EditorView.scrollIntoView(target.from, { y: "center" }),
    });
    view.focus();
  };

  const jumpTo = (location: SourceLocation) => {
    if (files[location.file] === undefined || isImageFile(location.file)) return;
    if (active === location.file && editorVisible && editor.current)
      reveal(editor.current, location.line);
    else {
      pendingJump.current = location;
      onFile(location.file);
    }
  };

  const onView = (view: EditorView) => {
    editor.current = view;
    if (pendingJump.current) {
      const location = pendingJump.current;
      pendingJump.current = null;
      reveal(view, location.line);
    }
  };

  const uploadImages = async (list: File[]) => {
    const added: Record<string, string> = {};
    for (const file of list) {
      if (!isImageFile(file.name)) {
        toast.error(`${file.name}: Nur PNG, JPG, SVG oder WebP werden unterstützt.`);
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        toast.error(`${file.name} ist größer als 2 MB. Bitte verkleinern.`);
        continue;
      }
      try {
        const name = safeImageName(file.name, { ...filesRef.current, ...added });
        added[name] = await readImageFile(file);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Bild konnte nicht gelesen werden.");
      }
    }
    const names = Object.keys(added);
    if (!names.length) return;
    updateFiles({ ...filesRef.current, ...added });
    toast.success(names.length === 1 ? `${names[0]} hochgeladen` : `${names.length} Bilder hochgeladen`);
  };

  const insertImage = (name: string) => {
    const snippet = figureSnippet(name);
    const target = active.endsWith(".tex") ? active : "main.tex";
    const view = editor.current;
    if (target === active && editorVisible && view) {
      const line = view.state.doc.lineAt(view.state.selection.main.head);
      view.dispatch({
        changes: { from: line.to, insert: `\n${snippet.trimEnd()}` },
        selection: { anchor: line.to + 1 },
        scrollIntoView: true,
        userEvent: "input",
      });
      view.focus();
    } else {
      const content = filesRef.current[target] ?? "";
      const end = content.indexOf("\\end{document}");
      const position = end >= 0 ? end : content.length;
      updateFiles({
        ...filesRef.current,
        [target]: `${content.slice(0, position)}${snippet}\n${content.slice(position)}`,
      });
      pendingJump.current = { file: target, line: content.slice(0, position).split("\n").length };
      onFile(target);
    }
    toast.success(`Abbildung mit ${name} eingefügt`);
  };

  const deleteImage = (name: string) => {
    updateFiles(Object.fromEntries(Object.entries(filesRef.current).filter(([n]) => n !== name)));
    toast.success(`${name} gelöscht`);
  };

  const apply = (diff: ProposedDiff): boolean => {
    try {
      const next = applyDiff(filesRef.current, diff);
      updateFiles(next);
      setCompiled(build(next));
      setDirty(false);
      toast.success("Änderung übernommen");
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Änderung konnte nicht übernommen werden.",
      );
      return false;
    }
  };

  const openLiterature = (query: string) => {
    setLiteratureQuery(query);
    setSidebarTab("Literatur");
    setSidebar(true);
    setMobileTab("Dateien");
    setDialog(null);
  };

  const send = async (text: string, image: ImageInput | null) => {
    if (busy) return;
    let token = "";
    if (builtin) {
      token = (await supabase.auth.getSession()).data.session?.access_token ?? "";
      if (!token) {
        setAccountDialog("auth");
        toast.info(
          "Die eingebaute KI ist mit einem kostenlosen Konto sofort nutzbar. Alternativ verbindest du in den Einstellungen einen eigenen Schlüssel.",
          { duration: 9000 },
        );
        return;
      }
    } else if (!provider || !apiKey || !model) {
      setDialog("settings");
      return;
    }
    const history: Message[] = [...messages, { role: "user", content: text }];
    const next: Message[] = [...history, { role: "assistant", content: "" }];
    setMessages(next);
    setBusy(true);
    setChatOpen(true);
    setMobileTab("Editor & KI");
    const controller = new AbortController();
    abort.current = controller;
    // Show at most one update per screen refresh, however fast the words arrive.
    let latest = "";
    let frame = 0;
    const show = () => {
      frame = 0;
      setMessages([...history, { role: "assistant", content: latest }]);
    };
    try {
      const request = {
        mode,
        messages: history,
        files: Object.fromEntries(
          context
            .filter((name) => files[name] !== undefined)
            .map((name) => [name, files[name] ?? ""]),
        ),
        image,
        signal: controller.signal,
        onToken: (content: string) => {
          latest = content;
          if (!frame) frame = window.requestAnimationFrame(show);
        },
      };
      if (provider) await streamChat({ ...request, provider, apiKey, model });
      else
        await streamBuiltin({
          ...request,
          token,
          onRequestsLeft: setBuiltinRequestsLeft,
        });
      if (frame) window.cancelAnimationFrame(frame);
      show();
    } catch (error) {
      if (frame) window.cancelAnimationFrame(frame);
      if (latest) show();
      if (error instanceof Error && error.name === "AbortError") toast.info("Antwort gestoppt");
      else {
        const message = error instanceof Error ? error.message : "KI-Anfrage fehlgeschlagen.";
        toast.error(message);
        setMessages((prev) =>
          prev.map((m, index) =>
            index === prev.length - 1
              ? { ...m, content: m.content ? `${m.content}\n\n[Verbindung unterbrochen]` : message }
              : m,
          ),
        );
      }
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };

  const exportZip = async () => {
    try {
      const blob = await exportProject(files, messages);
      await deliverFile(blob, `${title.replace(/[^\p{L}\p{N}_-]+/gu, "-") || "projekt"}.zip`);
    } catch {
      toast.error("Export fehlgeschlagen. Bitte erneut versuchen.");
    }
  };

  const addCitation = (item: LiteratureResult) => {
    const { key, entry } = toBibTex(item, files["references.bib"] ?? "");
    const next: Record<string, string> = {
      ...files,
      "references.bib": `${files["references.bib"] ?? ""}\n\n${entry}`,
    };
    const target = active.endsWith(".tex") ? active : "main.tex";
    const content = next[target] ?? "";
    const position =
      target === active && editor.current
        ? editor.current.state.selection.main.head
        : content.indexOf("\\end{document}") >= 0
          ? content.indexOf("\\end{document}")
          : content.length;
    next[target] = `${content.slice(0, position)}\\cite{${key}}${content.slice(position)}`;
    updateFiles(next);
    toast.success(`Quelle ${key} eingefügt`);
  };

  const tool = (value: string) => {
    if (value === "import") importInput.current?.click();
    else if (value === "comments" || value === "versions") setCollabView(value);
    else setDialog(value);
  };

  const importBib = (bibtex: string) => {
    const name = files["references.bib"] !== undefined ? "references.bib" : (Object.keys(files).find((file) => file.endsWith(".bib")) ?? "references.bib");
    const merged = mergeBib(filesRef.current[name] ?? "", bibtex);
    if (merged.added) updateFiles({ ...filesRef.current, [name]: merged.text });
    return { added: merged.added, skipped: merged.skipped };
  };

  const editorPane = (
    <EditorPane
      key={active}
      file={active}
      content={files[active] ?? ""}
      onChange={(value) => updateFiles({ ...filesRef.current, [active]: value })}
      onView={onView}
      selected={selected}
      onSelection={setSelected}
      dock={dock}
      onDock={() => {
        setDock(dock === "bottom" ? "right" : "bottom");
        setChatOpen(true);
      }}
      onSwap={() => setSwapped(!swapped)}
      onTool={tool}
      onSendSelection={() => {
        setChatSelection(selected);
        setChatOpen(true);
      }}
      onSidebar={() => setSidebar(true)}
      sidebarHidden={!sidebar}
      dirty={dirty}
      citeOptions={citeOptions}
      labels={labels}
      onShowInPreview={(line) => {
        setPreviewFocus({ file: active, line, nonce: Date.now() });
        if (compact) setMobileTab("Vorschau");
      }}
      marks={marks}
      onCursor={(cursor) => collab.announce({ file: active, ...cursor })}
      onComment={
        cloud.projectId
          ? (line, quote) => {
              setCommentDraft({ file: active, line, quote });
              setCollabView("comments");
            }
          : undefined
      }
    />
  );

  const chatPane = (
    <ChatPane
      files={files}
      context={context}
      onContext={(name) =>
        setContext((prev) =>
          prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name],
        )
      }
      messages={messages}
      example={files["main.tex"]?.includes(introductionOriginal) ? exampleDiff : null}
      mode={mode}
      onMode={setMode}
      busy={busy}
      onSend={(text, image) => void send(text, image)}
      onStop={() => abort.current?.abort()}
      onApply={apply}
      onCrossref={openLiterature}
      onCollapse={() => setChatOpen(false)}
      apiReady={builtin || Boolean(apiKey && model)}
      onSettings={() => setDialog("settings")}
      selection={chatSelection}
    />
  );

  const previewPane = (
    <PreviewPane
      document={compiled}
      dirty={dirty}
      onJump={jumpTo}
      focus={previewFocus}
      onCompile={() => {
        compile();
        toast.success("Browser-Vorschau aktualisiert");
      }}
      onCheck={() => {
        setCompiled(build(filesRef.current));
        setDialog("layout");
      }}
      pdfBusy={pdf.step === "working"}
      onPdf={() => (hasPdfConsent() ? void makePdf() : setPdf({ step: "ask" }))}
    />
  );

  const centerPane = (
    <div className="center-column">
      {chatOpen && dock === "bottom" ? (
        <ResizablePanelGroup
          orientation="vertical"
          resizeTargetMinimumSize={{ coarse: 24, fine: 8 }}
        >
          <ResizablePanel defaultSize="61%" minSize="25%">
            {editorPane}
          </ResizablePanel>
          <ResizableHandle withHandle className="studio-resizer vertical" />
          <ResizablePanel defaultSize="39%" minSize="24%">
            {chatPane}
          </ResizablePanel>
        </ResizablePanelGroup>
      ) : (
        editorPane
      )}
      {!chatOpen && (
        <button className="reopen-chat" onClick={() => setChatOpen(true)}>
          <Sparkles size={13} />
          KI-Assistent öffnen
          <ChevronDown size={12} />
        </button>
      )}
    </div>
  );

  const sidebarPane = (
    <Sidebar
      key={literatureQuery}
      title={title}
      onTitle={setTitle}
      tab={sidebarTab}
      onTab={setSidebarTab}
      files={files}
      active={active}
      onFile={onFile}
      outline={outline}
      onJump={jumpTo}
      onSettings={() => setDialog("settings")}
      onCollapse={() => {
        setSidebar(false);
        setMobileTab("Editor & KI");
      }}
      onShare={() => setAccountDialog("share")}
      onNewFile={() => setDialog("newfile")}
      onAddCitation={addCitation}
      onImportBib={importBib}
      onUploadImages={(list) => void uploadImages(list)}
      onInsertImage={insertImage}
      onDeleteImage={deleteImage}
      messages={messages}
      literatureQuery={literatureQuery}
    />
  );

  const workspacePanels = (
    <ResizablePanelGroup orientation="horizontal" resizeTargetMinimumSize={{ coarse: 24, fine: 8 }}>
      {swapped ? (
        <>
          <ResizablePanel id="preview" defaultSize="48%" minSize="25%">
            {previewPane}
          </ResizablePanel>
          <ResizableHandle withHandle className="studio-resizer" />
          <ResizablePanel id="editor" defaultSize="52%" minSize="25%">
            {centerPane}
          </ResizablePanel>
        </>
      ) : (
        <>
          <ResizablePanel id="editor" defaultSize="52%" minSize="25%">
            {centerPane}
          </ResizablePanel>
          <ResizableHandle withHandle className="studio-resizer" />
          <ResizablePanel id="preview" defaultSize="48%" minSize="25%">
            {previewPane}
          </ResizablePanel>
        </>
      )}
      {dock === "right" && chatOpen && (
        <>
          <ResizableHandle withHandle className="studio-resizer" />
          <ResizablePanel id="chat" defaultSize="30%" minSize="22%">
            {chatPane}
          </ResizablePanel>
        </>
      )}
    </ResizablePanelGroup>
  );

  return (
    <div className="studio-app" data-testid="studio-ready">
      <MathFonts />
      <header className="app-header">
        <div className="header-wordmark">
          <StudioLogo small />
          <strong>LaTeX AI Studio</strong>
          <span className="version-label">BETA</span>
        </div>
        <div className="header-project">
          <span className="header-slash">/</span>
          {user ? (
            <button
              className="header-project-switch"
              title="Projekt wechseln"
              onClick={() => setAccountDialog("projects")}
            >
              <FileCode2 size={13} />
              <span>{title}</span>
              <ChevronDown size={11} />
            </button>
          ) : (
            <>
              <FileCode2 size={13} />
              <span>{title}</span>
              <ChevronDown size={11} />
            </>
          )}
        </div>
        <div className="header-actions">
          <span className="session-note" role="status">
            {cloud.status === "saving" ? (
              <>
                <LoaderCircle size={13} className="animate-spin" />
                Speichert…
              </>
            ) : cloud.status === "saved" ? (
              <>
                <Cloud size={13} />
                In Cloud gespeichert
              </>
            ) : cloud.status === "error" ? (
              <>
                <CloudAlert size={13} />
                Cloud nicht erreichbar · lokal gespeichert
              </>
            ) : (
              <>
                <CloudOff size={13} />
                Lokal gespeichert
              </>
            )}
          </span>
          {cloud.projectId && (
            <>
              {here.length > 0 && (
                <span className="peer-stack" aria-label={`Gerade im Projekt: ${here.map((peer) => peer.name).join(", ")}`}>
                  {here.slice(0, 4).map((peer) => (
                    <span key={peer.userId} className="peer-dot" style={{ backgroundColor: peer.color }} title={`${peer.name} ist gerade hier${peer.file ? ` · ${peer.file}` : ""}`}>
                      {peerInitials(peer.name)}
                    </span>
                  ))}
                  {here.length > 4 && <span className="peer-dot more">+{here.length - 4}</span>}
                </span>
              )}
              <button className="privacy-button collab-button" title="Kommentare" aria-label="Kommentare" onClick={() => setCollabView("comments")}>
                <MessageSquare size={13} />
                {openComments.length > 0 && <span>{openComments.length}</span>}
              </button>
              <button className="privacy-button collab-button" title="Versionsverlauf" aria-label="Versionsverlauf" onClick={() => setCollabView("versions")}>
                <History size={13} />
              </button>
            </>
          )}
          <button className="privacy-button" onClick={() => setDialog("settings")}>
            <ShieldCheck size={13} />
            <span>{builtin ? "KI eingebaut" : "Eigene KI"}</span>
            <span className={(builtin ? user : apiKey) ? "online-dot" : "offline-dot"} />
          </button>
          <button className="header-share" onClick={() => setDialog("share")}>
            Exportieren
            <ArrowUpRight size={12} />
          </button>
          <AccountMenu
            user={user}
            ready={authReady}
            profile={cloud.profile}
            onOpen={setAccountDialog}
            onSignOut={() => void cloud.signOut()}
          />
        </div>
      </header>
      <nav className="mobile-tabs" aria-label="Arbeitsbereich">
        {["Dateien", "Editor & KI", "Vorschau"].map((tab) => (
          <button
            key={tab}
            className={mobileTab === tab ? "active" : ""}
            onClick={() => setMobileTab(tab)}
          >
            {tab === "Dateien" ? (
              <PanelLeft size={14} />
            ) : tab === "Vorschau" ? (
              <FileCode2 size={14} />
            ) : (
              <Sparkles size={14} />
            )}
            <span>{tab}</span>
          </button>
        ))}
      </nav>
      <main className="workspace-layout">
        {!compact ? (
          <div className="desktop-workspace">
            <ResizablePanelGroup
              orientation="horizontal"
              resizeTargetMinimumSize={{ coarse: 24, fine: 8 }}
            >
              {sidebar && (
                <>
                  <ResizablePanel defaultSize="19%" minSize="15%" maxSize="28%">
                    {sidebarPane}
                  </ResizablePanel>
                  <ResizableHandle className="studio-resizer sidebar-resizer" />
                </>
              )}
              <ResizablePanel defaultSize={sidebar ? "81%" : "100%"} minSize="65%">
                {workspacePanels}
              </ResizablePanel>
            </ResizablePanelGroup>
          </div>
        ) : (
          <div className="mobile-workspace">
            <div
              className="mobile-files"
              style={{ display: mobileTab === "Dateien" ? "block" : "none" }}
            >
              {mobileTab === "Dateien" && sidebarPane}
            </div>
            <div
              className="mobile-editor"
              style={{ display: mobileTab === "Editor & KI" ? "flex" : "none" }}
            >
              {mobileTab === "Editor & KI" && (
                <>
                  <div className="mobile-code">{editorPane}</div>
                  {chatOpen ? (
                    <div className="mobile-chat">{chatPane}</div>
                  ) : (
                    <button className="reopen-chat" onClick={() => setChatOpen(true)}>
                      <MessageSquare size={14} />
                      KI-Assistent öffnen
                    </button>
                  )}
                </>
              )}
            </div>
            <div
              className="mobile-preview"
              style={{ display: mobileTab === "Vorschau" ? "block" : "none" }}
            >
              {mobileTab === "Vorschau" && previewPane}
            </div>
          </div>
        )}
      </main>
      <StudioDialogs
        dialog={dialog}
        onClose={() => setDialog(null)}
        files={files}
        document={compiled}
        ai={ai}
        builtinRequestsLeft={builtinRequestsLeft}
        onBuiltinRequestsLeft={setBuiltinRequestsLeft}
        onConfig={(next) => {
          setAi(next);
          saveAiConfig(next);
        }}
        onNewFile={(name) => {
          if (
            !/^[\p{L}\p{N}_./-]+\.(tex|bib)$/u.test(name) ||
            name.split("/").some((part) => part === "..") ||
            name.startsWith("/")
          ) {
            toast.error("Bitte einen gültigen .tex- oder .bib-Dateinamen verwenden.");
            return;
          }
          if (files[name] !== undefined) {
            toast.error("Diese Datei existiert bereits.");
            return;
          }
          updateFiles({ ...files, [name]: "" });
          onFile(name);
          setDialog(null);
        }}
        onExport={() => void exportZip()}
        onConference={(format) => {
          setDialog(null);
          if (!builtin && !apiKey) {
            setDialog("settings");
            toast.info("Verbinde eine KI, um einen Formatvorschlag zu erstellen.");
          } else
            void send(
              `Konvertiere die Präambel von main.tex für ${format}. Gib eine reviewbare diff-json Änderung zurück. Erhalte den Inhalt und alle Zitationen.`,
              null,
            );
        }}
        onLiterature={openLiterature}
        onTemplate={(template) => {
          // A template opens as its own project instead of overwriting the open cloud project.
          void cloud.detach().then(() => {
            applyProject({
              title: template.title,
              files: { ...template.files },
              active: "main.tex",
              messages: [],
            });
            setDialog(null);
            toast.success(`Vorlage „${template.name}“ geöffnet`);
            if (user) void cloud.saveCurrentSoon();
          });
        }}
        onReset={() => {
          // A reset never overwrites a cloud project: it is detached first and stays in the cloud.
          void cloud.detach().then(() => {
            clearWorkspace();
            applyProject({
              title: DEFAULT_TITLE,
              files: { ...starterFiles },
              active: "main.tex",
              messages: [],
            });
            setMode(DEFAULT_MODE);
            setDialog(null);
            toast.success("Projekt zurückgesetzt");
          });
        }}
        onRepair={(issues) => {
          setDialog(null);
          void send(
            `Prüfe diese möglichen Layout-Probleme und schlage konkrete Reparaturen vor:\n${issues.join("\n")}`,
            null,
          );
        }}
      />
      <PdfDialogs
        state={pdf}
        onClose={() => setPdf({ step: "idle" })}
        onPrint={() => {
          setPdf({ step: "idle" });
          window.print();
        }}
        onAgree={() => {
          savePdfConsent();
          void makePdf();
        }}
      />
      <input
        type="file"
        accept=".zip,.tex,.bib,.cls,.sty,.bst"
        multiple
        className="hidden"
        ref={importInput}
        aria-label="Projekt importieren"
        onChange={(e) => {
          const uploads = Array.from(e.target.files ?? []);
          if (!uploads.length) return;
          void readExport(uploads)
            .then(async (next) => {
              // An import opens as its own project instead of overwriting the open cloud project.
              await cloud.detach();
              applyProject({
                title: next.title,
                files: next.files,
                active: next.active,
                messages: [],
              });
              const notice = skippedNotice(next.skipped);
              if (notice) toast.warning(notice, { duration: 12_000 });
              else toast.success("Projekt importiert");
              if (user) void cloud.saveCurrentSoon();
            })
            .catch((error) =>
              toast.error(error instanceof Error ? error.message : "Import fehlgeschlagen."),
            );
          e.target.value = "";
        }}
      />
      <div className="print-document">
        <article className="print-paper">
          <h1 dangerouslySetInnerHTML={{ __html: compiled.title }} />
          <div className="print-author" dangerouslySetInnerHTML={{ __html: compiled.author }} />
          <div className="print-date" dangerouslySetInnerHTML={{ __html: compiled.date }} />
          {compiled.abstract && (
            <section className="print-abstract">
              <h4>Zusammenfassung</h4>
              <p dangerouslySetInnerHTML={{ __html: compiled.abstract }} />
            </section>
          )}
          <div className="print-body" dangerouslySetInnerHTML={{ __html: compiled.body }} />
        </article>
      </div>
      <AccountDialogs
        dialog={accountDialog}
        onClose={() => setAccountDialog(null)}
        user={user}
        profile={cloud.profile}
        projects={cloud.projects}
        activeId={cloud.projectId}
        owner={cloud.owner}
        onOpen={setAccountDialog}
        busy={cloud.busy}
        offer={cloud.offer}
        localTitle={title}
        onSaveLocal={() => void cloud.saveCurrent()}
        onDismissOffer={cloud.dismissOffer}
        onOpenProject={(id) => void cloud.open(id).then(() => setAccountDialog(null))}
        onCreateProject={() => void cloud.create().then(() => setAccountDialog(null))}
        onRenameProject={(id, next) => {
          if (id === cloud.projectId) setTitle(next.trim() || DEFAULT_TITLE);
          void cloud.rename(id, next);
        }}
        onDeleteProject={(id) => void cloud.remove(id)}
        onSaveProfile={(next) => void cloud.updateProfile(next).then(() => setAccountDialog(null))}
      />
      <CollabPanel
        view={collabView}
        onClose={() => {
          setCollabView(null);
          setCommentDraft(null);
        }}
        projectId={cloud.projectId}
        title={title}
        files={files}
        userId={user?.id ?? ""}
        owner={cloud.owner}
        comments={collab.comments}
        draft={commentDraft}
        onDraftDone={() => setCommentDraft(null)}
        onAdd={collab.comment}
        onResolve={collab.resolve}
        onDelete={collab.remove}
        onJump={(file, line) => {
          setCollabView(null);
          setCommentDraft(null);
          jumpTo({ file, line });
        }}
        onRestore={(restored) => {
          const nextActive = restored[active] !== undefined ? active : "main.tex";
          filesRef.current = restored;
          updateFiles(restored);
          if (nextActive !== active) onFile(nextActive);
          setCompiled(build(restored));
          setCollabView(null);
        }}
      />
      <Toaster theme="dark" position="bottom-center" richColors />
    </div>
  );
}
