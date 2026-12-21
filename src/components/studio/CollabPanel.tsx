import { useEffect, useMemo, useState } from "react";
import { Check, CornerDownRight, History, LoaderCircle, MessageSquare, RotateCcw, Save, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { locateComment, threads, type ProjectComment } from "@/services/comments";
import {
  diffLines,
  listVersions,
  loadVersion,
  restoreVersion,
  saveVersion,
  textFiles,
  type VersionMeta,
} from "@/services/versions";

export type CollabView = "comments" | "versions" | null;
export type CommentDraft = { file: string; line: number; quote: string };

const when = (iso: string) =>
  new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function Comments(p: {
  comments: ProjectComment[];
  files: Record<string, string>;
  userId: string;
  owner: boolean;
  draft: CommentDraft | null;
  onDraftDone: () => void;
  onAdd: (input: { body: string; file: string; line: number; quote: string } | { body: string; parentId: string }) => Promise<boolean>;
  onResolve: (id: string, resolved: boolean) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  onJump: (file: string, line: number) => void;
}) {
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [showResolved, setShowResolved] = useState(false);
  const [busy, setBusy] = useState(false);
  const all = useMemo(() => threads(p.comments), [p.comments]);
  const open = all.filter((thread) => !thread.resolved_at);
  const shown = showResolved ? all : open;
  const run = async (action: () => Promise<boolean>, done?: () => void) => {
    setBusy(true);
    if (await action()) done?.();
    setBusy(false);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-4">
      {p.draft ? (
        <form
          className="rounded-md border border-border bg-card p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const draft = p.draft;
            if (!draft) return;
            void run(
              () => p.onAdd({ body: text, ...draft }),
              () => {
                setText("");
                p.onDraftDone();
              },
            );
          }}
        >
          <p className="mb-2 text-[11px] text-muted-foreground">
            {p.draft.file} · Zeile {p.draft.line}
          </p>
          {p.draft.quote && (
            <p className="mb-2 border-l-2 border-warning pl-2 font-mono text-[11px] text-muted-foreground">
              {p.draft.quote}
            </p>
          )}
          <textarea
            className="field min-h-20 w-full"
            aria-label="Kommentar"
            placeholder="Kommentar schreiben …"
            value={text}
            autoFocus
            onChange={(e) => setText(e.target.value)}
          />
          <div className="dialog-actions">
            <button type="button" className="secondary-button" onClick={p.onDraftDone}>
              Abbrechen
            </button>
            <button className="primary-button" disabled={busy || !text.trim()}>
              <MessageSquare size={13} />
              Kommentieren
            </button>
          </div>
        </form>
      ) : (
        <p className="field-hint">
          Text im Editor markieren und „Kommentieren“ wählen. Der Kommentar bleibt an seiner Stelle,
          auch wenn darüber Zeilen dazukommen.
        </p>
      )}
      {all.length > open.length && (
        <button className="text-button self-start" onClick={() => setShowResolved(!showResolved)}>
          {showResolved ? "Erledigte ausblenden" : `Erledigte einblenden (${all.length - open.length})`}
        </button>
      )}
      {!shown.length && !p.draft && <p className="text-muted-foreground">Noch keine offenen Kommentare.</p>}
      {shown.map((thread) => {
        const line = locateComment(p.files[thread.file] ?? "", thread.line, thread.quote);
        return (
          <article
            key={thread.id}
            className={`rounded-md border border-border bg-card p-3 ${thread.resolved_at ? "opacity-60" : ""}`}
          >
            <button
              className="mb-1 block w-full truncate text-left text-[11px] text-muted-foreground hover:text-foreground"
              title="Zur Stelle springen"
              onClick={() => p.onJump(thread.file, line)}
            >
              {thread.file} · Zeile {line}
              {thread.quote ? ` · „${thread.quote}“` : ""}
            </button>
            {[thread, ...thread.replies].map((item, index) => (
              <div key={item.id} className={index ? "mt-2 flex gap-2 border-t border-border pt-2" : "flex gap-2"}>
                {index > 0 && <CornerDownRight size={12} className="mt-1 shrink-0 text-muted-foreground" />}
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] text-muted-foreground">
                    <strong className="text-foreground">{item.author_name}</strong> · {when(item.created_at)}
                  </p>
                  <p className="whitespace-pre-wrap break-words">{item.body}</p>
                </div>
                {(p.owner || item.author_id === p.userId) && (
                  <button
                    className="icon-button shrink-0"
                    aria-label="Kommentar löschen"
                    disabled={busy}
                    onClick={() => void run(() => p.onDelete(item.id))}
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            ))}
            {replyTo === thread.id ? (
              <form
                className="mt-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(
                    () => p.onAdd({ body: reply, parentId: thread.id }),
                    () => {
                      setReply("");
                      setReplyTo(null);
                    },
                  );
                }}
              >
                <textarea
                  className="field min-h-14 w-full"
                  aria-label="Antwort"
                  placeholder="Antworten …"
                  value={reply}
                  autoFocus
                  onChange={(e) => setReply(e.target.value)}
                />
                <div className="dialog-actions">
                  <button type="button" className="secondary-button" onClick={() => setReplyTo(null)}>
                    Abbrechen
                  </button>
                  <button className="primary-button" disabled={busy || !reply.trim()}>
                    Antworten
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-2 flex gap-3">
                <button
                  className="text-button"
                  onClick={() => {
                    setReplyTo(thread.id);
                    setReply("");
                  }}
                >
                  Antworten
                </button>
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => void run(() => p.onResolve(thread.id, !thread.resolved_at))}
                >
                  {thread.resolved_at ? <Undo2 size={12} /> : <Check size={12} />}
                  {thread.resolved_at ? "Wieder öffnen" : "Erledigt"}
                </button>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

function Versions(p: {
  projectId: string;
  title: string;
  files: Record<string, string>;
  onRestore: (files: Record<string, string>) => void;
}) {
  const [list, setList] = useState<VersionMeta[] | null>(null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<{ meta: VersionMeta; files: Record<string, string> } | null>(null);
  const [file, setFile] = useState("");
  const load = () =>
    listVersions(p.projectId)
      .then(setList)
      .catch((error: unknown) => {
        setList([]);
        toast.error(error instanceof Error ? error.message : "Versionen konnten nicht geladen werden.");
      });
  useEffect(() => {
    setSelected(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.projectId]);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Das hat nicht geklappt.");
    } finally {
      setBusy(false);
    }
  };

  if (selected) {
    const current = textFiles(p.files);
    const names = [...new Set([...Object.keys(selected.files), ...Object.keys(current)])].sort();
    const changed = names.filter((name) => (selected.files[name] ?? "") !== (current[name] ?? ""));
    const shownFile = changed.includes(file) ? file : (changed[0] ?? "");
    const lines = shownFile ? diffLines(selected.files[shownFile] ?? "", current[shownFile] ?? "") : [];
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">
        <button className="text-button self-start" onClick={() => setSelected(null)}>
          ← Alle Versionen
        </button>
        <p>
          <strong>{selected.meta.label || "Automatisch gesichert"}</strong>
          <span className="text-muted-foreground">
            {" "}
            · {when(selected.meta.created_at)} · {selected.meta.author_name}
          </span>
        </p>
        {changed.length ? (
          <>
            <div className="flex flex-wrap gap-1">
              {changed.map((name) => (
                <button
                  key={name}
                  className={name === shownFile ? "secondary-button" : "text-button"}
                  onClick={() => setFile(name)}
                >
                  {name}
                </button>
              ))}
            </div>
            <p className="field-hint">
              <span className="removed">Rot</span>: stand damals dort, fehlt heute ·{" "}
              <span className="added">Grün</span>: heute neu
            </p>
            <pre className="min-h-0 flex-1 overflow-auto rounded-md border border-border bg-card p-2 font-mono text-[11px] leading-5">
              {lines.map((line, index) => (
                <div
                  key={index}
                  className={line.type === "add" ? "added" : line.type === "del" ? "removed" : "text-muted-foreground"}
                >
                  {line.type === "add" ? "+ " : line.type === "del" ? "− " : "  "}
                  {line.text || " "}
                </div>
              ))}
            </pre>
          </>
        ) : (
          <p className="text-muted-foreground">Diese Version entspricht dem aktuellen Stand.</p>
        )}
        <button
          className="primary-button full-width"
          disabled={busy || !changed.length}
          onClick={() =>
            void run(async () => {
              const restored = await restoreVersion({
                projectId: p.projectId,
                title: p.title,
                current: p.files,
                versionId: selected.meta.id,
              });
              p.onRestore(restored);
              toast.success("Version wiederhergestellt. Der vorherige Stand wurde gesichert.");
              setSelected(null);
              await load();
            })
          }
        >
          {busy ? <LoaderCircle size={14} className="animate-spin" /> : <RotateCcw size={14} />}
          Diese Version wiederherstellen
        </button>
        <p className="field-hint">Vorher wird der aktuelle Stand automatisch gesichert. Bilder bleiben unverändert.</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await saveVersion(p.projectId, p.title, p.files, label.trim() || "Gesicherte Version");
            setLabel("");
            toast.success("Version gesichert");
            await load();
          });
        }}
      >
        <input
          className="field min-w-0 flex-1"
          aria-label="Name der Version"
          placeholder="Name, z. B. „Vor Einreichung“"
          maxLength={80}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <button className="primary-button shrink-0" disabled={busy}>
          <Save size={13} />
          Version sichern
        </button>
      </form>
      <p className="field-hint">
        Während du schreibst, entsteht automatisch höchstens alle 10 Minuten ein Stand. Die letzten 50
        automatischen Stände bleiben, benannte Versionen immer.
      </p>
      {list === null && <LoaderCircle size={16} className="animate-spin" />}
      {list?.length === 0 && <p className="text-muted-foreground">Noch keine Versionen.</p>}
      {list?.map((meta) => (
        <button
          key={meta.id}
          className="rounded-md border border-border bg-card p-3 text-left hover:bg-accent"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              setSelected({ meta, files: await loadVersion(meta.id) });
            })
          }
        >
          <strong>{meta.label || "Automatisch gesichert"}</strong>
          <span className="block text-[11px] text-muted-foreground">
            {when(meta.created_at)} · {meta.author_name}
          </span>
        </button>
      ))}
    </div>
  );
}

export function CollabPanel(p: {
  view: CollabView;
  onClose: () => void;
  projectId: string | null;
  title: string;
  files: Record<string, string>;
  userId: string;
  owner: boolean;
  comments: ProjectComment[];
  draft: CommentDraft | null;
  onDraftDone: () => void;
  onAdd: React.ComponentProps<typeof Comments>["onAdd"];
  onResolve: (id: string, resolved: boolean) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  onJump: (file: string, line: number) => void;
  onRestore: (files: Record<string, string>) => void;
}) {
  return (
    <Sheet open={Boolean(p.view && p.projectId)} onOpenChange={(open) => !open && p.onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 bg-background p-0 text-xs sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2 text-sm">
            {p.view === "versions" ? <History size={15} /> : <MessageSquare size={15} />}
            {p.view === "versions" ? "Versionsverlauf" : "Kommentare"}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {p.view === "versions"
              ? "Frühere Stände ansehen, vergleichen und zurückholen."
              : "Am Text diskutieren – sichtbar für alle im Projekt."}
          </SheetDescription>
        </SheetHeader>
        {p.projectId && p.view === "versions" && (
          <Versions projectId={p.projectId} title={p.title} files={p.files} onRestore={p.onRestore} />
        )}
        {p.projectId && p.view === "comments" && <Comments {...p} />}
      </SheetContent>
    </Sheet>
  );
}
