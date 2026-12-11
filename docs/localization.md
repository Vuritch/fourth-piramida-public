# Localization administration

The interface language is stored in `platform_languages`. New languages require no code change. Each language has a code, display names, text direction, enabled state, and a business-content publication rule. A new language starts disabled, with **Require business content for publishing** selected. Administrators prepare translations using the editor or JSON import; adding a language does not generate translations or require a translation-provider account.

The active language is saved in the browser and, for signed-in users, on their account. Server-rendered pages and metadata use the same language. Labels, tabs, status codes, notices, errors, accessibility text, and date/number formatting use the active locale. Temporary language-service failures retain the current language and display a retryable inline message.

## Add and translate a language

1. Open **Settings → Languages & Content** as a Platform Admin. Add a valid language tag, such as `fr` or `pt-BR`, its English and native names, and LTR or RTL direction.
2. Select the language. The publishing checklist shows registered interface/error coverage and missing published tour/category content. **Complete translation package** exports interface messages and every structured tour/category translation together. UI-only **Download all missing**, **Download next** and **Full catalog** remain available; the batch size applies only to **Download next**.
3. Change only the `translation` values. Keep `format`, `locale`, IDs, `source`, `expectedValue`, `expectedUpdatedAt`, placeholders such as `{count}`, and list order intact. Review the file preview before importing. Blank UI translations and content records with blank names are skipped. Changed rows with stale source or expected values reject the entire import with HTTP 409; none of its UI/content changes are committed. Legacy v1 files without expected values remain accepted for compatibility and cannot provide stale-file detection; use current downloads.
4. Translate tour/category sections of the complete package or use the separate content editors. Tour content keeps its existing editing rule: unpublish a live tour before changing its translations, then review and republish it. Archived content cannot be edited. A package that changes locked tour content is rejected atomically; unchanged content is skipped. Tour/category names belong to content sections and are read-only in the individual message editor.
5. Review translations that match their source text and sample the login, booking, finance, and partner pages, including tabs and mobile views. The matching-source warning is a review aid: names and some words can legitimately remain identical. A filled entry does not prove translation quality.
6. Enable the language after interface coverage reaches 100% and required business content is complete. Both the button and API enforce these checks; incomplete activation or default selection receives HTTP 409. The language switcher then shows the language automatically. Choose it as the platform default if desired.

Example file:

```json
{
  "format": "fourth-piramida-ui-v1",
  "locale": "fr",
  "messages": {
    "ui.0000000000000000": {
      "source": "Imported {count} translations.",
      "translation": "{count} traductions importées.",
      "expectedValue": null
    }
  }
}
```

The ID above is illustrative. Always download the current template and retain its real IDs. For a non-source language, the platform-default translation is used when the selected language lacks a message; source text is the final fallback. Selecting the source language keeps the source copy even when another language is the platform default. A displayed fallback does not count as a completed translation. Blank or invalid-placeholder entries also do not count.

Existing enabled languages are preserved even if their catalogs are incomplete. Adding interface text or business labels creates new missing entries; review coverage after content or code changes. The activation check prevents publishing an incomplete new language, but it does not disable an existing language automatically.

## Business content

The complete package uses `fourth-piramida-localization-v2` with `messages`, `products` and `categories` sections. Products/categories are keyed by stable record IDs. Each includes source content, target translation and the target's last-updated timestamp. The product translation contains exactly the fields stored by this project: name, short description, pickup information, cancellation copy, highlights, included items and excluded items. It contains no booking, passenger or financial history.

The UI catalog discovers tour/category/promotion names, option labels and descriptions, price-component labels, image descriptions, document titles, payment-method names, partner-group labels, booking tags and settlement currency names. Source labels added to these records appear in subsequent exports. Product/category translations override name messages at runtime; use their content sections to change those names. The retired hotel directory is outside the current Booking flow. User-entered hotel names, pickup messages and historical wording retain their original values.

Leave **Require business content for publishing** selected for complete coverage. With this rule enabled, language activation requires translations for every currently published product and its category. Future product publication checks enabled languages that require business content. An administrator can deselect this existing rule, but doing so permits untranslated product descriptions to fall back to source content.

Required product fields are:

- Name and short description.
- Pickup information and cancellation copy when present in source content.
- Highlights, included items and excluded items: every nonempty source item needs a nonempty target item.

Published product content is protected from direct editing. Unpublish the product, fill its language content, then republish after its readiness checks pass. Translate category names in the category editor or complete package. User-entered operational notes retain their original values.

## Editing, history and recovery

Translation drafts survive paging, searching, language selection and saving another row. Save changes applies the selected language's drafts together. Section changes, browser navigation between settings tabs, links and reloads warn before discarding drafts. Each saved UI change records its actual previous/new value inside the transaction; **Translation history** shows the latest 20 revisions and lets an Admin select a prior value as a draft. Restoring still requires an explicit save and passes the same conflict checks.

After a stale-edit conflict, Retry reloads saved values without discarding drafts. Each changed row shows the latest saved translation. An Admin must review it and explicitly choose to keep their draft against that version before saving; a later competing edit is still rejected by the backend.

Saving/importing refreshes the current localization provider and header language list. Failed preference changes retain the selected language and show an error. Native input, textarea and dropdown constraint messages use the selected interface language while preserving custom business validation. Partner preferences include language selection, authenticator setup and signed-in devices; revocation is restricted to the current account's other sessions.

The ordinary recovery screen uses the catalog. The emergency root boundary retains the last successfully loaded recovery messages and configured direction independently of the provider, including arbitrary valid script/region tags. A device with no cached copy and unavailable services uses a safe fallback. No workflow can guarantee target-language emergency text that the device has never obtained.

Personal/company/hotel names, addresses, IDs, email addresses, uploaded documents, and user-entered or historical free-text records retain their original values. Interface labels around these values are translated. Their values are not automatically rewritten as language translations.

## Developer workflow

Wrap interface strings with `T` or `useT()` and run `pnpm i18n:sync`. This generates `packages/localization/src/catalog.ts` with stable message IDs. Dynamic API errors use source templates with named placeholders; the shared translator preserves inserted business values and supports reordered placeholders. Use `LocalizedCode` or `localizedCode()` for persisted enum labels.

`pnpm i18n:check` checks catalog synchronization, untranslated renderings/attributes, and labels for persisted enums. It also registers base and installed two-factor auth errors. It cannot prove linguistic quality or exhaustively exercise every data-dependent branch. `pnpm test:settings-localization` covers editing, failures, language refresh, form constraints, import preview/history and accessibility in real components with isolated API fixtures. The marked route coverage test is `e2e/localization-coverage.spec.mjs`, including Readiness; run it against an isolated `fp_test_*` schema, never the application database.

Read current database coverage without changing translations:

```powershell
pnpm --filter @fourth-piramida/api exec tsx src/scripts/check-localization.ts
```

Add `--export-missing` to refresh the files in `.local/localization`:

```powershell
pnpm --filter @fourth-piramida/api exec tsx src/scripts/check-localization.ts --export-missing
```

The optional translation seed adds only known exact translations to missing keys, preserves existing entries, and reports incomplete coverage. It does not generate word-by-word substitutes, enable languages, or guarantee a complete catalog. Do not add a fixed list of locale codes to a component or API route. The source language seed and original English text are content data; enabled languages and default selection are database settings.

Feature defaults support the current Booking notices and extra-service controls. Saved Admin translations retain precedence. Catalog/static checks verify wiring, not linguistic quality; the unresolved integration fixture failures are recorded in [known issues](known-issues.md).
