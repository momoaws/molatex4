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
- [ ] Presence and live cursors in shared projects.
- [ ] Margin comments with replies and resolve.
- [ ] Version history with compare and restore.
- [ ] Forgot password.
- [ ] Invitation emails sent by the app (waits on the user setting up their own sender domain).

## Import nach molatex2-Projekt (dieses Projekt)

- [x] Code, Datenstruktur und Zugriffsregeln übernehmen und prüfen.

## Prioritäten des Nutzers (in dieser Reihenfolge, nach dem Import)

- [x] 1. Umzug in einem Klick: Prism- oder Overleaf-Export hochladen wird sofort ein Projekt; Seite „Prism schließt – hier weiterschreiben“ unter /umzug (PDF-/EPS-Abbildungen werden noch nicht übernommen; ein echter Prism-Export lag nicht zum Testen vor).
- [x] 2. Echtes PDF: „PDF herunterladen“ übersetzt das Projekt mit echtem LaTeX über den externen Dienst latex.ytotech.com (Einwilligung vor dem ersten Mal). Offen: Die Vorschau im Editor ist weiterhin die Browser-Annäherung; PDF-/EPS-Abbildungen fehlen; Datenschutz/Standort des Dienstes ungeprüft.
- [ ] 3. Eingebaute KI ohne eigenen Schlüssel; eigener Schlüssel bleibt als Option.
- [ ] 4. Zusammenarbeit wie Google Docs: Anwesenheit und Live-Cursor, Kommentare am Rand, Versionsverlauf mit Wiederherstellen, Passwort vergessen, automatische Einladungs-E-Mails (wartet auf Absender-Domain).
- [ ] 5. Literatur: Zotero-Anbindung, arXiv- und PubMed-Suche neben Crossref, Prüfung, ob jede zitierte Quelle existiert.
- [ ] 6. Deutsch als erste Sprache, Vorlagen für deutsche Hochschulen, Daten in der EU als Argument.

## Boundaries

- Every AI provider needs a visitor-provided key. Provider behavior was checked using controlled streaming responses, not live requests; real answer times were not measured.
- Invitations are not emailed by the app: the owner copies the invitation text or opens it in their own mail program. Two people editing the same lines at once keep their own version and get a notice; there are no live cursors.
- "Forgot password" is not built. New accounts confirm their email before they are signed in.
- Existing accounts and cloud projects from the previous app (der früheren App) are not imported; waiting on an export.
- Compilation is a browser approximation; full TeX Live and collaboration are not connected.
- Crossref DOI reachability was checked live. Search and insertion were exercised with controlled results.
- The starter paper, authors, study sample and example proposed change are demonstration content.
