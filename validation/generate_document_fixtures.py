#!/usr/bin/env python3
"""Generate the twelve local document fixtures and their exact byte manifest.

Requires reportlab and pypdf. Writes only this kit's public/documents and data
files. storage_key is an opaque tenant-scoped object key; public_url and
bundle_path resolve the same bytes only inside the fictional demo project.
"""
from __future__ import annotations

import base64
import csv
import hashlib
import io
import json
import re
from pathlib import Path
from decimal import Decimal
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether
from pypdf import PdfReader

KIT = Path(__file__).resolve().parent.parent
DATA = KIT / 'data'
OUT = KIT / 'public' / 'documents'
OUT.mkdir(parents=True, exist_ok=True)
seed = json.loads((DATA / 'seed.json').read_text())
manifest = json.loads((DATA / 'document-files.json').read_text())
indexes = {key: {r['id']: r for r in values} for key, values in seed.items()
           if key.startswith('oj_') and key != 'oj_tenants'}
NAVY = colors.HexColor('#0B2D4C')
GOLD = colors.HexColor('#DDAA43')
INK = colors.HexColor('#173654')
MUTED = colors.HexColor('#657B95')
BORDER = colors.HexColor('#D9E3EF')
PALE = colors.HexColor('#F5F7FB')
for name, path in [
    ('OJSans', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'),
    ('OJSansBold', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'),
    ('OJSerif', '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf'),
]:
    if not Path(path).is_file():
        raise RuntimeError(f'Required readable font missing: {path}')
    pdfmetrics.registerFont(TTFont(name, path))

STYLES = {
    'eyebrow': ParagraphStyle('eyebrow', fontName='OJSansBold', fontSize=8.5, leading=12, textColor=MUTED, spaceAfter=9),
    'title': ParagraphStyle('title', fontName='OJSerif', fontSize=23, leading=28, textColor=NAVY, spaceAfter=14),
    'body': ParagraphStyle('body', fontName='OJSans', fontSize=10.5, leading=16, textColor=INK, spaceAfter=9),
    'section': ParagraphStyle('section', fontName='OJSansBold', fontSize=10, leading=14, textColor=NAVY, spaceBefore=4, spaceAfter=8),
    'label': ParagraphStyle('label', fontName='OJSansBold', fontSize=8.6, leading=12.5, textColor=MUTED),
    'value': ParagraphStyle('value', fontName='OJSans', fontSize=9.2, leading=13, textColor=INK),
    'notice': ParagraphStyle('notice', fontName='OJSans', fontSize=9, leading=13, textColor=INK),
}


def plain(text):
    return str(text).replace('\u2014', ' - ').replace('\u2013', '-').replace('\u2011', '-').replace('\u00a0', ' ')


def para(text, style='body'):
    return Paragraph(escape(plain(text)), STYLES[style])


def page_chrome(canvas, doc):
    width, height = letter
    canvas.saveState()
    canvas.setFillColor(NAVY)
    canvas.rect(0, height - 62, width, 62, fill=1, stroke=0)
    canvas.setFillColor(colors.white)
    canvas.setFont('OJSansBold', 13)
    canvas.drawString(48, height - 36, 'OM JOURNEY')
    canvas.setFont('OJSans', 8.5)
    canvas.drawRightString(width - 48, height - 35, 'ST. MARK PARISH | SAMPLE DOCUMENT')
    canvas.setFillColor(GOLD)
    canvas.rect(48, height - 67, 40, 3, fill=1, stroke=0)
    canvas.setStrokeColor(BORDER)
    canvas.line(48, 45, width - 48, 45)
    canvas.setFillColor(MUTED)
    canvas.setFont('OJSans', 8)
    canvas.drawString(48, 30, 'Fictional training copy. No legal certification or movement of funds.')
    canvas.drawRightString(width - 48, 30, f'Document {doc.fixture_id} | 1')
    canvas.restoreState()


def linked_rows(f):
    rows = []
    lookups = [
        ('facility_id', 'Facility', 'oj_facilities'),
        ('asset_id', 'Asset', 'oj_assets'),
        ('vendor_id', 'Vendor', 'oj_vendors'),
        ('task_id', 'Task', 'oj_maintenance_tasks'),
        ('transaction_id', 'Transaction', 'oj_transactions'),
    ]
    for key, label, collection in lookups:
        ident = f['related_ids'].get(key)
        if ident is None:
            continue
        record = indexes[collection][ident]
        value = record.get('name') or record.get('title') or record.get('description')
        if collection == 'oj_transactions':
            value += f" | USD {record['amount']} | {record['status']}"
        elif collection == 'oj_assets':
            value += f" | {record['inventory_code']}"
        elif collection == 'oj_vendors' and record['status'] == 'inactive':
            value += ' | inactive historical vendor'
        rows.append([para(label, 'label'), para(f'{value} (ID {ident})', 'value')])
    return rows


def build_pdf(f, path):
    doc = SimpleDocTemplate(str(path), pagesize=letter, leftMargin=48, rightMargin=48,
                            topMargin=92, bottomMargin=64, pageCompression=1,
                            title=f['title'], author='OM Journey demo',
                            subject=f"Fictional {f['category'].lower()} fixture for St. Mark Parish",
                            invariant=1)
    doc.fixture_id = f['document_id']
    story = [para(f"{f['category'].upper()}  /  {f['document_date']}  /  RECORD {f['document_id']}", 'eyebrow'),
             para(f['title'], 'title')]
    lines = f['sample_content_text'].splitlines()
    # The source's uppercase document heading is represented by the page title.
    body = lines[1:]
    # Only the final training disclaimer is styled as a notice.
    # An invoice identifier beginning 'Fictional invoice:' stays in the body.
    notice_lines = [body.pop()] if body and body[-1].startswith('Fictional ') else []
    story.extend(para(line) for line in body if line.strip())
    rows = linked_rows(f)
    if rows:
        table = Table(rows, colWidths=[83, 433], hAlign='LEFT')
        table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, -1), PALE),
            ('BOX', (0, 0), (-1, -1), 0.7, BORDER),
            ('VALIGN', (0, 0), (-1, -1), 'TOP'),
            ('LEFTPADDING', (0, 0), (-1, -1), 10),
            ('RIGHTPADDING', (0, 0), (-1, -1), 10),
            ('TOPPADDING', (0, 0), (-1, -1), 7),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 7),
        ]))
        story += [Spacer(1, 8), KeepTogether([para('Linked records in OM Journey', 'section'), table])]
    if notice_lines:
        story += [Spacer(1, 13), para(' '.join(notice_lines), 'notice')]
    doc.build(story, onFirstPage=page_chrome, onLaterPages=page_chrome)
    pdf = PdfReader(path)
    if len(pdf.pages) != 1:
        raise RuntimeError(f'{path.name}: must be exactly one page, got {len(pdf.pages)}')
    extracted = pdf.pages[0].extract_text() or ''
    required = [plain(f['title']), 'OM JOURNEY', f"RECORD {f['document_id']}"]
    if not all(term in extracted for term in required):
        raise RuntimeError(f'{path.name}: expected readable text missing')
    # No blank or text-only placeholder file: enforce recognizable PDF structure.
    if not path.read_bytes().startswith(b'%PDF-'):
        raise RuntimeError(f'{path.name}: invalid PDF header')


embedded = []
for f in manifest['files']:
    # Object keys are not file paths or user-provided filenames. Bundle paths
    # are explicit demo-only mappings and remain stable when keys change.
    logical_name = Path(f['bundle_path']).name
    path = OUT / logical_name
    f['bundle_path'] = f'../public/documents/{logical_name}'
    f['public_url'] = f'/documents/{logical_name}'
    if f['mime_type'] == 'application/pdf':
        build_pdf(f, path)
    elif f['mime_type'] == 'text/csv':
        rows = list(csv.DictReader(io.StringIO(f['sample_content_text'])))
        if len(rows) != 9 or sum(Decimal(r['Amount USD']) for r in rows) != Decimal('18735.00'):
            raise RuntimeError('Expense summary must contain exactly nine October expense rows totaling 18735.00')
        path.write_bytes(f['sample_content_text'].encode('utf-8'))
    else:
        raise RuntimeError(f'Unsupported fixture MIME: {f["mime_type"]}')
    payload = path.read_bytes()
    if not payload or len(payload) > 5 * 1024 * 1024:
        raise RuntimeError('Document fixture is empty or over the demo limit')
    digest = hashlib.sha256(payload).hexdigest()
    f['size_bytes'] = len(payload)
    f['sha256'] = digest
    doc_record = indexes['oj_documents'][f['document_id']]
    f['storage_key'] = doc_record['storage_key']
    f['asset_path'] = doc_record['storage_key']
    doc_record['size_bytes'] = len(payload)
    doc_record['sha256'] = digest
    embedded.append({
        'document_id': f['document_id'], 'tenant_id': f['tenant_id'],
        'storage_key': doc_record['storage_key'], 'public_url': f['public_url'],
        'original_filename': f['original_filename'], 'mime_type': f['mime_type'],
        'size_bytes': len(payload), 'sha256': digest,
        'base64': base64.b64encode(payload).decode('ascii'),
    })
    print(f"{f['document_id']}: {logical_name} | {len(payload)} bytes | {digest}")

# Historical warranty predates the cancelled replacement task; its metadata was
# later linked to that task. Preserve created_at while reflecting that association.
indexes['oj_documents']['708']['updated_at'] = '2026-10-27T15:00:00Z'
seed['meta']['file_fixture_state'] = 'Twelve real bundled files are finalized with exact size_bytes and sha256. Resolve storage keys through document-files.json or hydrate document-bytes.json into the file adapter.'
manifest['base_path_note'] = 'storage_key is an opaque tenant-scoped object key, never a filesystem path. asset_path is retained only as a compatibility alias of storage_key; do not resolve it as a path. bundle_path resolves actual fictional sample bytes relative to this data directory; public_url serves those same demo-only bytes in Vite. Production must replace these public fixture mappings with authorized private-object reads. document-bytes.json supplies an identical embedded import fallback. This manifest is not a ninth domain collection.'
embed_data = {'schema_version': 1, 'tenant_id': '1', 'encoding': 'base64',
              'purpose': 'Hydrate the file adapter once when native Figma Make cannot load public files. Decode each payload and verify size/hash; retain its storage_key. This is not a domain entity collection.',
              'files': embedded}
embed_text = json.dumps(embed_data, ensure_ascii=False, separators=(',', ':')) + '\n'
if len(embed_text.encode('utf-8')) >= 1_000_000:
    raise RuntimeError('Embedded document JSON exceeds the requested 1MB import ceiling')
for name, content in [('seed.json', seed), ('document-files.json', manifest)]:
    (DATA / name).write_text(json.dumps(content, ensure_ascii=False, indent=2) + '\n')
(DATA / 'document-bytes.json').write_text(embed_text)
print(f'Completed: 11 one-page PDFs + 1 CSV. Embedded fallback: {len(embed_text.encode("utf-8"))} bytes.')
