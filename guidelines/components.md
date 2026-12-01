# Component usage

Reuse the actual exports from `src/components/omj.tsx`. Read their TypeScript interfaces before composing a form. `design/component-contracts.json` specifies the visual variants, behavior, accessibility, and responsive expectations; CSS implements interactive pseudo-states. There are twelve families and 157 native Figma variants. Figma state examples are visual specimens, not permission or persistence logic.

```tsx
import { Button, Field, PageHeader, MetricCard, StatusBadge,
  FacilityCard, NavigationItem, TableRow, Tabs, EmptyState,
  ConfirmDialog, Notice } from './components/omj';
```

| Component | Use and constraint |
| --- | --- |
| Button | Use `tone`, `size`, `busy`, native button props, or its link form for navigation. Busy/disabled prevents duplicate UI submissions; commands still enforce idempotency. |
| Field | Use explicit `label`, `kind`, help/error text, and controlled values. `kind` is text/select/textarea/file. Validate on blur or submit; keep entered values when saving fails. |
| NavigationItem | Provide a real route `href`, label, scope and selected state. Disabled navigation is not an authorization check. |
| StatusBadge | Prefer a canonical `value` for standard statuses or an explicit label/tone. A task's Overdue badge supplements its persisted lifecycle. |
| MetricCard | Require a meaningful label, value and context. Use `href` when it drills into records; loading/error never displays fabricated totals. |
| FacilityCard | Compute asset, open-task and document counts from shared records. `needsAttention` is derived separately from active/inactive. |
| PageHeader | Supply the title, subtitle, optional breadcrumb/context, and one `primaryAction`. Actions stack at compact widths. |
| TableRow | Render inside a semantic table with real column headers. Use anchors/buttons inside cells; do not rely on clicking the row alone. |
| Tabs | Pass stable item IDs, labels, content, selected value and onChange. The implementation uses keyboard focus movement and explicit activation. |
| EmptyState | Explain the actual reason: no data, no matches, missing record, read-only access or unavailable storage. Provide a relevant recovery action. |
| ConfirmDialog | Caller owns open/busy/error state, validation and the awaited command. Errors must keep the dialog and entered values. Use specific confirmation labels. |
| Notice | Report actual outcomes. Use danger for errors, warning for limitations and success only after successful commit. |

## Composition

Keep lists, detail views, forms and record-link labels separate from the domain repository. Use `src/domain/selectors.ts` for totals and task indicators. Shared form patterns should bind IDs rather than copied names, preventing stale labels after a rename.

Provide a focused file-upload adapter, period selector, record-picker and record-detail layout where needed. Reuse these twelve primitives inside those application components. New application patterns do not require proliferating another generic UI library.

A Figma `Tabs` state specimen represents a tab item, while the React `Tabs` export renders its controlled group and panels. A Figma TableRow specimen has example cells; React TableRow receives actual children. `ConfirmDialog`'s native intent examples are content recipes; its React `intent` selects primary/danger styling while callers provide exact content. Preserve these distinctions when preparing future Code Connect mappings.

Native file URLs/node IDs in `design/figma-manifest.json` support handoff. They do not claim the library is published or Code Connect is live. Align any later binding to the actual props above and inspect rendered results before publication.
