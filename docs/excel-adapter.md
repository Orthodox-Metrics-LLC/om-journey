# Local Excel directory adapter

OM Journey now reads and writes real `.xlsx` workbooks with pinned ExcelJS 4.4.0. The document-workbook API supports browser buffer loading and writing; its streaming reader/writer is not a browser API [1]. The package is MIT licensed [2]. The implementation uses lazy loading so ordinary parish navigation does not load the worksheet bundle.

`src/chms/people-excel.ts` validates the ZIP container before parsing, supports visible worksheet selection, Unicode strings, ISO dates, text phone numbers, rich text and hyperlink display text. Formula/error cells are rejected rather than evaluated or silently accepting cached values. The exporter writes projected fields as string cells, never formula objects; it preserves phone prefixes and cannot recover fields omitted by API authorization. CSV exports retain the original formula-prefix protection.

The directory workflow remains server-reviewed: local file parsing does not create people. Column mapping is followed by duplicate/validation review and an explicit approval checkbox. Commit revalidates the complete batch. Accepted limits are 2 MB compressed, 15 MB declared expanded content, 20 worksheets, 80 columns and 500 people per worksheet. ZIP64, encrypted, macro-enabled, legacy binary `.xls`, malformed header and formula workbooks are not accepted. Save legacy `.xls` as values-only `.xlsx` first. This is a bounded directory import, not arbitrary workbook conversion or a full private-data backup.

The package's deprecated transitive dependencies are recorded by pnpm; it is not claimed to be a production-security certification. Production acceptance still requires dependency auditing, adversarial archive/XML testing and appropriate worker/resource isolation. The local ZIP preflight and size limits reduce obvious oversized input risks, but are not a complete hostile-document sandbox.

Eight focused tests in `validation/chms-excel.test.ts` exercise real 300-person export/import, multiple worksheets, Unicode/dates/phones, formula handling, role-limited exports, ZIP expansion bounds, headers/batch limits and CSV protections. Browser verification uses an actual `.xlsx` file upload and download in an isolated origin.

## References

[1]: https://raw.githubusercontent.com/exceljs/exceljs/v4.4.0/README.md "ExcelJS 4.4.0 official workbook and browser documentation"
[2]: https://github.com/exceljs/exceljs "ExcelJS official repository and MIT license"
