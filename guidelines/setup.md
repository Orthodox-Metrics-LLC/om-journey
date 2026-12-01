# Source setup

Paths in the project instructions are relative to the project root unless they name a sibling guideline such as `domain.md`. The full brief is `brief/OM_Journey_Figma_Make_Master_Prompt.txt`. Verify the source has actually reached Make's Files explorer before using build prompts; merely creating the Make file or attaching reference images does not import this project. Use `START_HERE.txt` for the source-first setup and one-native-skill-per-prompt sequence.

The visitor application uses React, TypeScript, Vite, and pnpm. Versions are pinned in `package.json` and `pnpm-lock.yaml`; keep them consistent. The root `.mise.toml` pins the Node runtime used for verification. Use pnpm for installation and checks.

```sh
pnpm install
pnpm run typecheck
pnpm run build
pnpm test
pnpm run validate:data
```

The Figma Make development server is host-supervised; do not start a second server during agent work. Figma lifecycle scripts under `.figma/make/` install, start the foreground server on the supplied port, and build the actual `dist` output. A deploy script's presence is not publication authorization or proof of deployment.

`src/components/omj.tsx` exports the twelve component families. Its CSS imports the exact shared tokens. Bundle Inter through the installed `@fontsource/inter` package; use Georgia for headings. Do not depend on fonts from a remote CDN.

`src/domain/` provides typed frontend records, strict money/date helpers, selectors, and domain rule checks. `validation/repository.test.ts` exercises the real IndexedDB boundary with `fake-indexeddb`; `tsx` runs both domain and repository tests. The TypeScript configuration permits `.ts` import extensions with `noEmit`; preserve strict checking and the separate `typecheck` command.

## Files and fixtures

- `data/seed.json`: eight frontend read-model collections plus demo metadata.
- `data/database-field-map.json`: the explicit projection-to-proposed-SQL mapping, with provenance and unresolved integration decisions.
- `data/document-files.json`: document manifest. Resolve actual bytes with `public_url` when served or `bundle_path` relative to the manifest.
- `public/documents/`: eleven readable PDFs and one CSV snapshot.
- `data/document-bytes.json`: the same file bytes encoded as base64 for attachment-only Make setup. Prefer the real assets when the complete project is imported; do not duplicate the fixtures into two independent stores.
- `public/references/`: seven original screenshots and their contact sheet. These are design references, not application backgrounds.

An opaque `storage_key` identifies a stored object. It is not a filesystem path or a URL. The manifest's legacy `asset_path` is only a compatibility alias for that opaque key. Use the explicit `public_url` or `bundle_path` field, or the storage adapter; never concatenate a storage key into a disk path.

The CSV is a static snapshot of the **nine posted October expenses**, not a dynamic report. Generate live exports from the current selector result. PDF fixtures are fictional training documents and must remain labeled as samples.

Regeneration is optional. `validation/generate_document_fixtures.py` requires ReportLab and pypdf plus the referenced system fonts. Inspect its configuration before regenerating. Normal app builds and seed verification use the already bundled document bytes; they do not require regeneration or Python PDF dependencies.

## Integration state

Native Design file: https://www.figma.com/design/pVSLHvGaPxeAzy39oLdDBn

Make foundation file: https://www.figma.com/make/jeivdPA5YUK7AD3YINPOhX

`design/figma-manifest.json` records native node IDs and component source names. It is a handoff map, not a live Code Connect binding. Publishing a Design library, publishing a Make kit, and installing native Make skills are separate actions; inspect actual Figma state before reporting any of them complete.

The reusable personal ChatGPT skill is installed. The two files in `skills/` are prepared native Figma imports, not proof of installation. Current source-import, publication and validation status is recorded in `implementation-status.json`; never infer runtime verification from a successful build alone.
