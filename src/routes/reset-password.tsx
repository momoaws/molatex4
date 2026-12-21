import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Neues Passwort festlegen — LaTeX AI Studio" },
      { name: "description", content: "Lege ein neues Passwort für dein Konto im LaTeX AI Studio fest." },
      { property: "og:title", content: "Neues Passwort festlegen — LaTeX AI Studio" },
      { property: "og:description", content: "Lege ein neues Passwort für dein Konto im LaTeX AI Studio fest." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  // The link in the email signs the person in; only then a new password can be set.
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "done">("checking");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let settled = false;
    const ready = () => {
      settled = true;
      setState((current) => (current === "done" ? current : "ready"));
    };
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (session && (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || event === "INITIAL_SESSION")) ready();
    });
    void supabase.auth.getSession().then(({ data: current }) => {
      if (current.session) ready();
    });
    const timer = window.setTimeout(() => {
      if (!settled) setState("invalid");
    }, 6000);
    return () => {
      window.clearTimeout(timer);
      data.subscription.unsubscribe();
    };
  }, []);

  const submit = async () => {
    setError("");
    if (password.length < 8) return setError("Das Passwort muss mindestens 8 Zeichen lang sein.");
    if (password !== repeat) return setError("Die beiden Passwörter stimmen nicht überein.");
    setBusy(true);
    const result = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (result.error)
      setError(
        /different from the old/i.test(result.error.message)
          ? "Bitte wähle ein Passwort, das sich vom bisherigen unterscheidet."
          : /weak|pwned|leaked/i.test(result.error.message)
            ? "Dieses Passwort ist zu unsicher. Bitte wähle ein anderes."
            : "Das Passwort konnte nicht geändert werden. Bitte fordere einen neuen Link an.",
      );
    else setState("done");
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 text-sm text-foreground">
      <div className="w-full max-w-sm rounded-lg border border-border bg-card p-6">
        <h1 className="text-lg font-semibold">Neues Passwort festlegen</h1>
        {state === "checking" && <p className="mt-3 text-muted-foreground">Link wird geprüft …</p>}
        {state === "invalid" && (
          <>
            <p className="mt-3 text-muted-foreground">
              Dieser Link ist ungültig oder abgelaufen. Fordere in der Anmeldung unter „Passwort
              vergessen?“ einen neuen an.
            </p>
            <Link to="/" className="primary-button full-width mt-4">
              Zum Studio
            </Link>
          </>
        )}
        {state === "done" && (
          <>
            <p className="mt-3 text-muted-foreground" role="status">
              Dein Passwort ist geändert und du bist angemeldet.
            </p>
            <Link to="/" className="primary-button full-width mt-4">
              Weiter zum Studio
            </Link>
          </>
        )}
        {state === "ready" && (
          <form
            className="mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <label className="form-label">
              Neues Passwort
              <input
                className="field"
                type="password"
                required
                autoComplete="new-password"
                placeholder="Mindestens 8 Zeichen"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label className="form-label">
              Passwort wiederholen
              <input
                className="field"
                type="password"
                required
                autoComplete="new-password"
                value={repeat}
                onChange={(e) => setRepeat(e.target.value)}
              />
            </label>
            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
            <button className="primary-button full-width" disabled={busy || !password || !repeat}>
              Passwort speichern
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
