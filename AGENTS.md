<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Studio architecture
- Keep the TanStack Start route at `/` and compose the IDE from `src/components/studio`; the supported stack retains Vite and React without replacing the router.
- Keep browser-MVP compilation, citation validation, Gemini BYOK streaming and project portability in independent `src/services` modules so a future compiler can replace the rendering implementation.
- Project state (files, active file, title, chat history, mode) and layout preferences persist in localStorage through `src/services/workspace-storage.ts`, read synchronously in state initializers so the editor mounts with saved content. Guests stay local-only; ZIP export stays available to everyone.
- Signed-in users (Lovable Cloud email + password, `src/hooks/use-auth.ts`) sync the open project to the `projects` table through `src/services/cloud.ts` and `src/components/studio/useCloud.ts`: localStorage stays the working copy, the cloud link in localStorage decides offer/pull/push at session start, and saves are debounced and queued so they never overlap.
- AI runs in the browser with visitor-provided keys (`src/services/ai.ts`): Gemini through its own API, every other provider through one OpenAI-compatible streaming path, so a new provider is one entry in `PROVIDERS`. Keys and chosen models live only in this browser's localStorage and never enter project data or the database, so key handling needs no server.
- Collaboration is whole-project sync, not a live document protocol: a save only succeeds against the version the browser last saw (`updated_at`), otherwise the newer copy is merged in by `src/services/collab.ts` (per file, then per line block) and the save retried. A database trigger rings a private per-project realtime channel without content; browsers then fetch the copy themselves, because rows hold images and are too large to broadcast.
- Sharing is by invited email address (`project_shares`), matched in the database against the signed-in user's confirmed address; invited people may read and update a project, only the owner inserts, deletes or invites.
- Uploaded images are entries in the same `files` record as the sources, stored as data URLs (`src/services/assets.ts`); they are saved under their own localStorage key and reach the preview as blob URLs through `compileProject`'s `assetUrl` option, so typing never copies image data.
- `compileProject` flattens `\input` files into one source with a per-line origin; every rendered block carries `data-file`/`data-line` for preview-to-editor sync, and problems are returned as structured `diagnostics`.
- Moving in from Overleaf or Prism goes through `src/services/migrate.ts` (`readExport`), used by both the `/umzug` page and the studio's import button, so there is one set of import rules. `findMainFile` there decides the document's main file for the importer and the compiler; never assume it is `main.tex`. The `/umzug` page hands the project to the studio in memory (`setPendingImport`), not through browser storage, so large figures survive.
- The real PDF is typeset by an outside LaTeX service called from the browser (`src/services/pdf.ts`, one `PDF_SERVICE` constant), because the user approved sending project files there with a notice; every visitor agrees once before the first upload (consent kept in localStorage) and only project files are sent. The in-editor preview stays the browser approximation in `compiler.ts`.
