import { useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import {
  Check,
  Cloud,
  CloudUpload,
  Copy,
  FolderOpen,
  LoaderCircle,
  LogIn,
  LogOut,
  Mail,
  MailCheck,
  Pencil,
  Plus,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { resizeAvatar } from "@/services/assets";
import {
  addShare,
  authErrorMessage,
  inviteEmail,
  listShares,
  removeShare,
  type CloudProjectMeta,
  type Profile,
  type ProjectShare,
} from "@/services/cloud";

export type AccountDialog = "auth" | "projects" | "profile" | "share" | null;

export function initials(profile: Profile, user: User): string {
  const source = profile.display_name.trim() || user.email || "?";
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return (
    (parts[0]?.[0] ?? "?") + (profile.display_name.trim() ? (parts[1]?.[0] ?? "") : "")
  ).toUpperCase();
}

export function Avatar({ profile, user }: { profile: Profile; user: User }) {
  return profile.avatar_url ? (
    <img className="account-avatar" src={profile.avatar_url} alt="" />
  ) : (
    <span className="account-avatar">{initials(profile, user)}</span>
  );
}

export function AccountMenu(p: {
  user: User | null;
  ready: boolean;
  profile: Profile;
  onOpen: (dialog: Exclude<AccountDialog, null>) => void;
  onSignOut: () => void;
}) {
  if (!p.ready) return <span className="account-placeholder" aria-hidden="true" />;
  if (!p.user)
    return (
      <button className="header-login" onClick={() => p.onOpen("auth")}>
        <LogIn size={12} />
        Anmelden
      </button>
    );
  const user = p.user;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="account-button" aria-label="Konto">
          <Avatar profile={p.profile} user={user} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="account-label">
          {p.profile.display_name.trim() && <strong>{p.profile.display_name}</strong>}
          <span>{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => p.onOpen("projects")}>
          <FolderOpen />
          Meine Projekte
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => p.onOpen("share")}>
          <Users />
          Projekt teilen
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => p.onOpen("profile")}>
          <UserRound />
          Profil bearbeiten
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={p.onSignOut}>
          <LogOut />
          Abmelden
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AuthForm({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"login" | "signup" | "forgot">("login");
  const [resetSent, setResetSent] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const submit = async () => {
    setError("");
    if (mode === "signup" && password.length < 8) {
      setError("Das Passwort muss mindestens 8 Zeichen lang sein.");
      return;
    }
    setLoading(true);
    try {
      if (mode === "forgot") {
        const result = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (result.error) setError(authErrorMessage(result.error));
        else setResetSent(true);
      } else if (mode === "login") {
        const result = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (result.error) setError(authErrorMessage(result.error));
        else onDone();
      } else {
        const result = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (result.error) setError(authErrorMessage(result.error));
        else if (result.data.user?.identities?.length === 0)
          setError("Für diese E-Mail-Adresse gibt es bereits ein Konto. Bitte melde dich an.");
        else if (result.data.session) onDone();
        else setSent(true); // not signed in until the link in the confirmation email is opened
      }
    } catch {
      setError("Keine Verbindung zum Server. Bitte Internetverbindung prüfen.");
    } finally {
      setLoading(false);
    }
  };

  if (resetSent)
    return (
      <div className="auth-sent" role="status">
        <MailCheck size={26} />
        <strong>Schau in dein Postfach.</strong>
        <p>
          Falls es ein Konto für <b>{email.trim()}</b> gibt, haben wir einen Link zum Zurücksetzen
          des Passworts geschickt.
        </p>
        <button
          className="secondary-button full-width"
          onClick={() => {
            setResetSent(false);
            setMode("login");
            setPassword("");
          }}
        >
          Zur Anmeldung
        </button>
      </div>
    );

  if (sent)
    return (
      <div className="auth-sent" role="status">
        <MailCheck size={26} />
        <strong>Fast geschafft – bitte bestätige deine E-Mail.</strong>
        <p>
          Wir haben einen Bestätigungslink an <b>{email.trim()}</b> geschickt. Öffne ihn, danach
          bist du angemeldet.
        </p>
        <button
          className="secondary-button full-width"
          onClick={() => {
            setSent(false);
            setMode("login");
            setPassword("");
          }}
        >
          Zur Anmeldung
        </button>
      </div>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="auth-tabs" role="tablist">
        {(["login", "signup"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={mode === tab || (tab === "login" && mode === "forgot")}
            className={mode === tab || (tab === "login" && mode === "forgot") ? "active" : ""}
            onClick={() => {
              setMode(tab);
              setError("");
            }}
          >
            {tab === "login" ? "Anmelden" : "Registrieren"}
          </button>
        ))}
      </div>
      <label className="form-label">
        E-Mail
        <input
          className="field"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@beispiel.de"
        />
      </label>
      {mode === "forgot" ? (
        <p className="field-hint">
          Gib deine E-Mail-Adresse ein. Wir schicken dir einen Link, mit dem du ein neues Passwort
          festlegst.
        </p>
      ) : (
        <label className="form-label">
          Passwort
          <input
            className="field"
            type="password"
            required
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === "signup" ? "Mindestens 8 Zeichen" : "Dein Passwort"}
          />
        </label>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <button
        className="primary-button full-width"
        disabled={loading || !email || (mode !== "forgot" && !password)}
      >
        {loading ? <LoaderCircle size={14} className="animate-spin" /> : <LogIn size={14} />}
        {mode === "login" ? "Anmelden" : mode === "signup" ? "Konto erstellen" : "Link zum Zurücksetzen senden"}
      </button>
      {mode !== "signup" && (
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setMode(mode === "forgot" ? "login" : "forgot");
            setError("");
          }}
        >
          {mode === "forgot" ? "Zurück zur Anmeldung" : "Passwort vergessen?"}
        </button>
      )}
      <p className="field-hint">
        Ohne Konto bleibt alles wie bisher: Dein Projekt wird lokal in diesem Browser gespeichert.
      </p>
    </form>
  );
}

function ProjectList(p: {
  userId: string;
  projects: CloudProjectMeta[];
  activeId: string | null;
  busy: boolean;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const date = (value: string) =>
    new Date(value).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
  return (
    <>
      <ul className="project-list">
        {p.projects.map((project) => {
          const shared = project.user_id !== p.userId;
          return (
            <li key={project.id} className={project.id === p.activeId ? "active" : ""}>
              {editing === project.id ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    p.onRename(project.id, title);
                    setEditing(null);
                  }}
                >
                  <input
                    className="field"
                    autoFocus
                    aria-label="Neuer Projektname"
                    value={title}
                    maxLength={120}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                  <button className="icon-button" aria-label="Namen speichern">
                    <Check size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Umbenennen abbrechen"
                    onClick={() => setEditing(null)}
                  >
                    <X size={14} />
                  </button>
                </form>
              ) : confirm === project.id ? (
                <div className="project-confirm">
                  <span>
                    {shared
                      ? `„${project.title}“ verlassen? Für die anderen bleibt es erhalten.`
                      : `„${project.title}“ endgültig löschen?`}
                  </span>
                  <button className="secondary-button" onClick={() => setConfirm(null)}>
                    Abbrechen
                  </button>
                  <button
                    className="danger-button"
                    disabled={p.busy}
                    onClick={() => {
                      p.onDelete(project.id);
                      setConfirm(null);
                    }}
                  >
                    {shared ? "Verlassen" : "Löschen"}
                  </button>
                </div>
              ) : (
                <>
                  <button
                    className="project-open"
                    disabled={p.busy || project.id === p.activeId}
                    onClick={() => p.onOpen(project.id)}
                  >
                    <strong>{project.title}</strong>
                    <span>
                      {project.id === p.activeId ? "Geöffnet · " : ""}
                      {shared ? "Mit dir geteilt · " : ""}
                      {date(project.updated_at)}
                    </span>
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`${project.title} umbenennen`}
                    onClick={() => {
                      setTitle(project.title);
                      setEditing(project.id);
                    }}
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={shared ? `${project.title} verlassen` : `${project.title} löschen`}
                    onClick={() => setConfirm(project.id)}
                  >
                    {shared ? <LogOut size={13} /> : <Trash2 size={13} />}
                  </button>
                </>
              )}
            </li>
          );
        })}
        {!p.projects.length && <li className="project-empty">Noch keine Projekte in der Cloud.</li>}
      </ul>
      <button className="primary-button full-width" disabled={p.busy} onClick={p.onCreate}>
        {p.busy ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />}
        Neues Projekt
      </button>
    </>
  );
}

/** The text an owner sends to an invited person, by link or from their own mail program. */
export function invitationText(
  inviter: string,
  title: string,
  email: string,
  link: string,
): string {
  return `${inviter} lädt dich ein, am LaTeX-Projekt „${title}“ mitzuarbeiten.\n\nÖffne ${link} und melde dich mit der Adresse ${email} an oder registriere dich damit. Das Projekt findest du danach unter „Meine Projekte“.`;
}

function ShareForm(p: {
  user: User | null;
  profile: Profile;
  projectId: string | null;
  owner: boolean;
  title: string;
  busy: boolean;
  onSignIn: () => void;
  onSaveToCloud: () => void;
}) {
  const [shares, setShares] = useState<ProjectShare[] | null>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const { user, projectId } = p;
  useEffect(() => {
    setShares(null);
    setError("");
    if (!user || !projectId) return;
    let cancelled = false;
    listShares(projectId)
      .then((list) => !cancelled && setShares(list))
      .catch((e: unknown) => {
        if (cancelled) return;
        setShares([]);
        setError(e instanceof Error ? e.message : "Einladungen konnten nicht geladen werden.");
      });
    return () => {
      cancelled = true;
    };
  }, [user, projectId]);

  if (!user)
    return (
      <>
        <p className="field-hint">
          Zum Teilen brauchst du ein Konto. Danach lädst du andere per E-Mail-Adresse ein und ihr
          arbeitet am selben Projekt.
        </p>
        <button className="primary-button full-width" onClick={p.onSignIn}>
          <LogIn size={14} />
          Anmelden oder registrieren
        </button>
      </>
    );
  if (!projectId)
    return (
      <>
        <p className="field-hint">
          Dieses Projekt liegt bisher nur in diesem Browser. Speichere es zuerst in der Cloud, dann
          kannst du andere dazu einladen.
        </p>
        <button className="primary-button full-width" disabled={p.busy} onClick={p.onSaveToCloud}>
          {p.busy ? <LoaderCircle size={14} className="animate-spin" /> : <CloudUpload size={14} />}
          „{p.title}“ in der Cloud speichern
        </button>
      </>
    );

  const text = (address: string) =>
    invitationText(
      p.profile.display_name.trim() || user.email || "Jemand",
      p.title,
      address,
      `${window.location.origin}/?einladung=1`,
    );
  const invite = async () => {
    const checked = inviteEmail(
      email,
      user.email,
      (shares ?? []).map((share) => share.email),
    );
    if ("error" in checked) {
      setError(checked.error);
      return;
    }
    setError("");
    setWorking(true);
    try {
      const share = await addShare(projectId, checked.email);
      setShares((list) => [...(list ?? []), share]);
      setEmail("");
      toast.success("Eingeladen. Schicke der Person jetzt die Einladung.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Einladen fehlgeschlagen.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <>
      {p.owner ? (
        <form
          className="share-invite"
          onSubmit={(e) => {
            e.preventDefault();
            void invite();
          }}
        >
          <input
            className="field"
            type="email"
            required
            aria-label="E-Mail-Adresse der Person"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@beispiel.de"
          />
          <button className="primary-button" disabled={working || !email.trim()}>
            {working ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />}
            Einladen
          </button>
        </form>
      ) : (
        <p className="field-hint">
          Du bist zu diesem Projekt eingeladen. Nur die Person, der es gehört, kann weitere
          einladen.
        </p>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="sidebar-section-label offer-label">MIT ZUGRIFF</div>
      <ul className="project-list share-list">
        {shares === null && <li className="project-empty">Wird geladen …</li>}
        {shares?.length === 0 && <li className="project-empty">Noch niemand eingeladen.</li>}
        {shares?.map((share) => (
          <li key={share.id}>
            <span className="share-email">{share.email}</span>
            {p.owner && (
              <>
                <button
                  className="icon-button"
                  aria-label={`Einladung für ${share.email} kopieren`}
                  title="Einladungstext kopieren"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(text(share.email))
                      .then(() => toast.success("Einladung kopiert"))
                      .catch(() => toast.error("Kopieren nicht möglich. Bitte per E-Mail senden."))
                  }
                >
                  <Copy size={13} />
                </button>
                <a
                  className="icon-button"
                  aria-label={`Einladung an ${share.email} per E-Mail senden`}
                  title="Im Mailprogramm öffnen"
                  href={`mailto:${share.email}?subject=${encodeURIComponent(
                    `Einladung zum Projekt „${p.title}“`,
                  )}&body=${encodeURIComponent(text(share.email))}`}
                >
                  <Mail size={13} />
                </a>
                <button
                  className="icon-button"
                  aria-label={`${share.email} entfernen`}
                  title="Zugriff entfernen"
                  onClick={() =>
                    void removeShare(share.id)
                      .then(() =>
                        setShares((list) => (list ?? []).filter((s) => s.id !== share.id)),
                      )
                      .catch((e: unknown) =>
                        setError(e instanceof Error ? e.message : "Entfernen fehlgeschlagen."),
                      )
                  }
                >
                  <Trash2 size={13} />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <p className="field-hint">
        Eingeladene melden sich mit genau dieser E-Mail-Adresse an oder registrieren sich damit.
        Danach finden sie das Projekt unter „Meine Projekte“ und eure Änderungen werden
        zusammengeführt.
      </p>
    </>
  );
}

function ProfileForm(p: {
  user: User;
  profile: Profile;
  busy: boolean;
  onSave: (profile: Profile) => void;
}) {
  const [name, setName] = useState(p.profile.display_name);
  const [avatar, setAvatar] = useState(p.profile.avatar_url);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setName(p.profile.display_name);
    setAvatar(p.profile.avatar_url);
  }, [p.profile]);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        p.onSave({ display_name: name, avatar_url: avatar });
      }}
    >
      <div className="profile-avatar-row">
        <Avatar profile={{ display_name: name, avatar_url: avatar }} user={p.user} />
        <div>
          <button type="button" className="secondary-button" onClick={() => input.current?.click()}>
            Profilbild wählen
          </button>
          {avatar && (
            <button type="button" className="text-button" onClick={() => setAvatar(null)}>
              Entfernen
            </button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          aria-label="Profilbild auswählen"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setError("");
            resizeAvatar(file)
              .then(setAvatar)
              .catch(() => setError("Dieses Bild konnte nicht gelesen werden."));
          }}
        />
      </div>
      <label className="form-label">
        Anzeigename
        <input
          className="field"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          placeholder="Wie sollen wir dich nennen?"
        />
      </label>
      <label className="form-label">
        E-Mail
        <input className="field" value={p.user.email ?? ""} readOnly disabled />
      </label>
      {error && <p className="error-text">{error}</p>}
      <button className="primary-button full-width" disabled={p.busy}>
        {p.busy ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />}
        Profil speichern
      </button>
    </form>
  );
}

export function AccountDialogs(p: {
  dialog: AccountDialog;
  onClose: () => void;
  user: User | null;
  profile: Profile;
  projects: CloudProjectMeta[];
  activeId: string | null;
  owner: boolean;
  onOpen: (dialog: Exclude<AccountDialog, null>) => void;
  busy: boolean;
  offer: boolean;
  localTitle: string;
  onSaveLocal: () => void;
  onDismissOffer: () => void;
  onOpenProject: (id: string) => void;
  onCreateProject: () => void;
  onRenameProject: (id: string, title: string) => void;
  onDeleteProject: (id: string) => void;
  onSaveProfile: (profile: Profile) => void;
}) {
  // The offer appears by itself after sign-in and gives way to any dialog the user opens.
  const kind = p.dialog ?? (p.offer && p.user ? "offer" : null);
  const titles = {
    auth: [
      "Anmelden",
      "Mit einem Konto liegen deine Projekte in der Cloud und auf jedem Gerät bereit.",
    ],
    offer: [
      "Lokales Projekt in die Cloud?",
      "Du bist angemeldet. Was soll mit dem Projekt passieren, das gerade in diesem Browser geöffnet ist?",
    ],
    projects: [
      "Meine Projekte",
      "Wechsle zwischen deinen Cloud-Projekten, lege neue an oder räume auf.",
    ],
    profile: ["Profil", "Dein Name und Bild erscheinen oben rechts in der Kopfzeile."],
    share: ["Projekt teilen", "Lade andere ein und arbeitet gemeinsam an diesem Projekt."],
  } as const;
  return (
    <Dialog
      open={kind !== null}
      onOpenChange={(open) => {
        if (open) return;
        if (p.dialog) p.onClose();
        else p.onDismissOffer();
      }}
    >
      <DialogContent className="studio-dialog">
        <DialogHeader>
          <div className="dialog-symbol">
            {kind === "auth" ? (
              <LogIn size={22} />
            ) : kind === "profile" ? (
              <UserRound size={22} />
            ) : kind === "share" ? (
              <Users size={22} />
            ) : kind === "offer" ? (
              <CloudUpload size={22} />
            ) : (
              <Cloud size={22} />
            )}
          </div>
          <DialogTitle>{kind ? titles[kind][0] : ""}</DialogTitle>
          <DialogDescription>{kind ? titles[kind][1] : ""}</DialogDescription>
        </DialogHeader>
        {kind === "auth" && <AuthForm onDone={p.onClose} />}
        {kind === "offer" && (
          <>
            <button className="primary-button full-width" disabled={p.busy} onClick={p.onSaveLocal}>
              {p.busy ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <CloudUpload size={14} />
              )}
              „{p.localTitle}“ in der Cloud speichern
            </button>
            {p.projects.length > 0 && (
              <>
                <div className="sidebar-section-label offer-label">
                  ODER EIN CLOUD-PROJEKT ÖFFNEN
                </div>
                <ul className="project-list">
                  {p.projects.slice(0, 5).map((project) => (
                    <li key={project.id}>
                      <button
                        className="project-open"
                        disabled={p.busy}
                        onClick={() => p.onOpenProject(project.id)}
                      >
                        <strong>{project.title}</strong>
                        <span>
                          {project.user_id !== p.user?.id ? "Mit dir geteilt · " : ""}
                          {new Date(project.updated_at).toLocaleString("de-DE", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="field-hint">
                  Beim Öffnen wird das lokale Projekt in diesem Browser ersetzt.
                </p>
              </>
            )}
            <button className="secondary-button full-width" onClick={p.onDismissOffer}>
              Später – vorerst nur lokal weiterarbeiten
            </button>
          </>
        )}
        {kind === "projects" && p.user && (
          <ProjectList
            userId={p.user.id}
            projects={p.projects}
            activeId={p.activeId}
            busy={p.busy}
            onOpen={p.onOpenProject}
            onCreate={p.onCreateProject}
            onRename={p.onRenameProject}
            onDelete={p.onDeleteProject}
          />
        )}
        {kind === "share" && (
          <ShareForm
            user={p.user}
            profile={p.profile}
            projectId={p.activeId}
            owner={p.owner}
            title={p.localTitle}
            busy={p.busy}
            onSignIn={() => p.onOpen("auth")}
            onSaveToCloud={p.onSaveLocal}
          />
        )}
        {kind === "profile" && p.user && (
          <ProfileForm user={p.user} profile={p.profile} busy={p.busy} onSave={p.onSaveProfile} />
        )}
      </DialogContent>
    </Dialog>
  );
}
