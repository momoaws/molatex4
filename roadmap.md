# LaTeX AI Studio

- [x] Build resizable German workspace, editor and academic preview.
- [x] Add streaming BYOK chat, reviewable changes and privacy settings.
- [x] Add citations, literature search, ZIP portability and layout checks.
- [x] Verify scientific rules, desktop/mobile interactions and downloads.
- [x] Faster Gemini streaming, live preview, local saving across reloads and project reset.
- [x] Overleaf-grade compiler, editor toolbar and autocomplete, preview zoom, log and sync, image uploads.
- [x] Sign-in (email + password) with header menu; guest mode stays; offer to move the local project to the cloud after sign-in.
- [x] Profiles with display name and profile picture.
- [x] Cloud projects: auto-save (1500 ms), status badge, project switcher (new, rename, delete).
- [x] Keep the Gemini key saved in this browser only (never in the cloud).
- [x] Tests for sign-in messages, cloud sync decisions and the browser-only Gemini key.
- [ ] Import existing accounts and cloud projects from the previous app (waits on an export from the user).
- [x] Share a cloud project: invite people by email, invited accounts edit the same project, changes merge and arrive live.
- [x] Faster Gemini requests (no wasted retries, lighter streaming).
- [x] More free AI providers with the visitor's own key (Groq, Cerebras, OpenRouter free models, Mistral), fastest first.
- [x] Presence and live cursors in shared projects (code built; two-account live test remains).
- [x] Margin comments with replies and resolve (code built; two-account live test remains).
- [x] Version history with compare and restore (code built; two-account live test remains).
- [x] Forgot password (code built; email delivery depends on Supabase auth configuration).
- [ ] Invitation emails sent by the app (waits on the user setting up their own sender domain).

## Import nach molatex2-Projekt (dieses Projekt)

- [x] Code, Datenstruktur und Zugriffsregeln übernehmen und prüfen.

## Prioritäten des Nutzers (in dieser Reihenfolge, nach dem Import)

- [x] 1. Umzug in einem Klick: Prism- oder Overleaf-Export hochladen wird sofort ein Projekt; Seite „Prism schließt – hier weiterschreiben“ unter /umzug (PDF-/EPS-Abbildungen werden noch nicht übernommen; ein echter Prism-Export lag nicht zum Testen vor).
- [x] 2. Echtes PDF: „PDF herunterladen“ übersetzt das Projekt mit echtem LaTeX über den externen Dienst latex.ytotech.com (Einwilligung vor dem ersten Mal). Offen: Die Vorschau im Editor ist weiterhin die Browser-Annäherung; PDF-/EPS-Abbildungen fehlen; Datenschutz/Standort des Dienstes ungeprüft.
- [x] 3. Eingebaute KI ohne eigenen Schlüssel (Konto nötig, 40 Fragen pro Person und Tag); eigener Schlüssel bleibt als Option. Gateway-Aufrufe wurden nicht live getestet, um keine Anbieter-Credits zu verbrauchen.
- [x] 4. Zusammenarbeit wie Google Docs: Anwesenheit und Live-Cursor, Kommentare, Versionsverlauf mit Wiederherstellen und Passwort vergessen sind implementiert. Ein Test mit zwei echten Konten steht aus; automatische Einladungs-E-Mails benötigen eine eingerichtete Absender-Domain.
- [x] 5. Literatur: Zotero-Import, arXiv- und PubMed-Suche neben Crossref sowie Prüfung jeder Quelle gegen Crossref und arXiv sind implementiert und lokal getestet. Live-Dienste wurden in diesem Durchgang nicht aufgerufen.
- [x] 6. Vorlagen für deutsche Hochschulen (Bachelor, Master, Dissertation, Hausarbeit, Exposé) und eine überwiegend deutsche Oberfläche sind implementiert. Eine EU-Datenverarbeitung wird nicht zugesichert, solange die Dienststandorte ungeprüft sind.

## Boundaries

- The built-in AI requires a signed-in account and allows at most 40 requests per person per day; its live gateway was not called during local validation.
- Invitations are not emailed by the app: the owner copies the invitation text or opens it in their own mail program until a sender domain is configured. Live collaboration still needs validation with two accounts.
- New accounts confirm their email before they are signed in. Password reset is implemented but depends on the deployed Supabase email configuration.
- Existing accounts and cloud projects from the previous app (der früheren App) are not imported; waiting on an export.
- The in-editor preview is a browser approximation; real PDF compilation uses an external TeX service. Collaboration syncs the whole project and presence, not individual keystrokes.
- Crossref DOI reachability was checked in a previous pass. This pass tests literature integrations with mocked responses only.
- The starter paper, authors, study sample and example proposed change are demonstration content.
