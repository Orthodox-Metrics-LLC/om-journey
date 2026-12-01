# Visual rules

Use the supplied screenshots as the composition reference. Preserve a navy global header, restrained gold accents, pale blue-gray workspace, white rounded panels, serif page/section headings, and readable sans-serif controls. Render text, inputs, links, tables, and charts as real elements. Avoid screenshots as UI, decorative hero graphics, glass effects, and oversized dashboard ornament.

The final source is `design/tokens.json`; CSS variables have the `--omj-` prefix. There are 123 source tokens: 121 native Figma variables and two shadow/effect styles. Native typography has eight shared text styles. Light mode is the scope.

| Role | Value |
| --- | --- |
| Navy header / primary action | `#0B2D4C` |
| Decorative gold | `#DDAA43` |
| Workspace | `#F5F7FB` |
| Panel | `#FFFFFF` |
| Panel border | `#D9E3EF` |
| Selected navigation | `#E5EFF9` |
| Primary text | `#173654` |
| Secondary text | `#526A83` |
| Small accent text / focus | `#8C6218` |

Gold is for decorative marks and rails. Use dark gold for small accent/warning text and visible focus. Never put small white text on gold. Status badges must include text; condition and lifecycle are separate meanings.

Use Georgia Regular for page titles (36px desktop, 28px compact), section titles (22px), and metric values (32px). Use Inter for body (16px), controls/table text (14px), and secondary captions (12px). Avoid compressing operational data to match tiny screenshot text. Do not invent a new church/cross logo; use the OM Journey wordmark until a proper logo asset is supplied.

Use a 4px spacing scale, typically 24px panel gaps, 32px desktop gutters, 16px compact gutters, 12px panel radii, and 8px control radii. The desktop reference width is 1440px and sidebar is 248px. Main controls have a 44px minimum target. Support 390px mobile without page-level horizontal overflow. Tables can use a labeled scroll container or record cards; do not shrink text to fit.

Sidebar order is Overview, Assets & Inventory, Income & Expenses, Facilities, Maintenance, Vendors, Reports, Documents. The header's shorter Assets/Finances labels point to the same routes. Header selection uses a gold bottom rail; sidebar selection uses a gold left rail. The Facilities header shortcut is active for Maintenance too.

Use one primary action per section and keep secondary actions quieter. Every interactive control needs a visible focus state. Use actual labels, semantic table headings, meaningful link text, dialog focus return, keyboard-operable tabs, and reduced-motion support. Charts require a table alternative using the same values. Use color only as an additional signal.

The native Figma file contains reusable component sets and representative desktop/mobile patterns. Treat those patterns as composition guidance; compute displayed product data from the repository. If a published third-party kit is introduced later, map its components and tokens explicitly instead of mixing its defaults with these rules.
