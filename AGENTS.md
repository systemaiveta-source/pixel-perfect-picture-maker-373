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
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Focused regression tests

- Keep restaurant editor drafts separate from storefront normalization: empty labels must survive typing, while save validation rejects incomplete options.
- Scope product drafts and pending image files by account and store; clear them only after successful saving or explicit discard so navigation cannot erase edits.
- Build new-store examples through the shared starter catalog, never when loading an existing store; paid entitlements remain pending until authorized approval.
- Run catalog helper regressions with `bun run test:catalog` using Node's native test assertions; these pure-function tests do not require the legacy router's test dependencies.
- Honor the development supervisor's `--port` argument before the environment port so the existing preview server listens on the requested port.

## Search discovery

- Generate `public/sitemap.xml` before development and builds via `scripts/generate-sitemap.ts`, using anonymous public-store reads and the storefront's parent/subscription visibility rules; this keeps private account routes and unpublished stores out of discovery.
- Omit sitemap `lastmod` unless an authoritative page-specific significant-content timestamp exists; generation time is not a page modification date.
- Include public category directories from the shared category list in the existing sitemap generator so directory routes remain discoverable.
- Apply route search metadata through `useSearchMetadata` in the active app; storefronts retain their own metadata effect so product previews and PWA identities are not overwritten.

## Auth redirects

- Build every auth redirect (password recovery, device link) from `APP_ORIGIN` in `src/utils/authAccess.ts`, never from `window.location.origin`; only the official domain is in the Auth redirect allowlist.
- End a session only on a confirmed permission refusal (`classifyAccessError` → `denied`); a failed role RPC keeps the session and shows a retry, so temporary errors never lock promoters out.
- Run auth access regressions with `bun test src/test/auth-access.test.ts`.

## Dish complements

- Dish complements are stored only as product IDs in `category_data.linkedExtraProductIds` and resolved through `src/utils/linkedComplements.ts`; price and availability are always read from the linked product, never copied into the link.
- Editing an existing product merges catalog-owned `category_data` over the stored row with `mergeCatalogCategoryData`; inventory-owned keys (brand) keep the stored value.
- Run complement regressions with `bun test src/test/linked-complements.test.ts`.

## Category deletion

- Delete a store category only through `deleteStoreCategory` in `src/utils/categoryDeletion.ts`: products link to categories by name, so they are moved to the empty category first and restored if the delete fails; products are never deleted with a category.
- Scope every statement by store id and treat zero affected rows as a refusal, because the database access rules ignore a forbidden delete without raising an error.
- Run category deletion regressions with `bun test src/test/category-deletion.test.ts`.
- Resolve a saved product's category with `resolveProductCategory`: a new product needs a store category, an existing one may stay uncategorized and is moved only when a real store category is chosen, so products left without category stay editable.
