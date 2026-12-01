"""Package source only; never read live runtime/browser storage or dependency trees.
Run from the project root with Python 3. The archive is created beside source,
under ../deliverables. Dependencies and live-data backups are separate concerns.
"""
from pathlib import Path
import hashlib
import json
import os
import re
import zipfile
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT.parent / 'deliverables'
ARCHIVE = OUT / 'OM_Journey_ChMS_2026-12-01.zip'
PREFIX = 'om-journey-chms/'
SKIP_DIRS = {'node_modules', 'dist', '.data', '.git', '.venv', '__pycache__', '.tmp', '.cache', '.vite', '.manus-webdev'}
MANIFEST_NAME = 'SOURCE_MANIFEST.json'
REQUIRED = ['README.md', 'RUN_LOCAL.md', 'AGENTS.md', 'plan.md', 'index.html', 'package.json', 'pnpm-lock.yaml', 'vite.config.ts', 'tsconfig.json', 'src/App.tsx', 'src/main.tsx', 'src/chms/core.ts', 'src/chms/registry.ts', 'src/chms/people-excel.ts', 'server/chms-api.ts', 'data/seed.json', 'data/document-files.json', 'docs/feature-matrix.md', 'docs/feature-matrix.csv', 'docs/workflow-verification.md', 'docs/domain-verification.md', 'docs/architecture-and-data-model.md', 'docs/preservation-report.md', 'docs/implementation-handoff.md', 'docs/production-readiness.md', 'docs/excel-adapter.md', 'docs/benchmark-synthesis.md', 'docs/requirements/OMJ-CHMS-001.md', 'validation/chms-browser.mjs', 'validation/chms-final-checks.json', 'validation/requirements.txt', 'validation/browser-artifacts/browser-verification.json', 'validation/final-evidence/preservation-byte-check.json']


def sha(data):
    return hashlib.sha256(data).hexdigest()


def collect():
    browser = json.loads((ROOT / 'validation/browser-artifacts/browser-verification.json').read_text(encoding='utf-8'))
    gates = json.loads((ROOT / 'validation/chms-final-checks.json').read_text(encoding='utf-8'))
    assert browser['passed'] == 15 and browser['failed'] == 0 and browser['complete'] and not browser['pageErrors'], 'Browser acceptance is not complete/pass.'
    assert all(row['exitCode'] == 0 for row in gates['results']), 'One or more final gates failed.'
    accepted_artifacts = {'browser-verification.json', 'desktop-parish-light.png', 'desktop-parish-dark.png', 'tablet-parish-light.png', 'tablet-navigation.png', 'mobile-parish-light.png', 'mobile-navigation.png', *browser['downloads']}
    result = []
    for directory, folders, files in os.walk(ROOT, followlinks=False):
        folders[:] = sorted(name for name in folders if name not in SKIP_DIRS and not (Path(directory) / name).is_symlink())
        for name in sorted(files):
            p = Path(directory) / name
            relative = p.relative_to(ROOT).as_posix()
            if p.is_symlink() or name == MANIFEST_NAME or name.startswith('.env') or p.suffix.lower() in {'.pyc', '.pem', '.pfx', '.p12'}:
                continue
            if relative.startswith('validation/browser-artifacts/') and name not in accepted_artifacts:
                continue
            result.append((relative, p))
    names = {name for name, _ in result}
    assert all(name in names for name in REQUIRED), [name for name in REQUIRED if name not in names]
    assert any(name.startswith('.figma/') for name in names), 'Missing original hidden source metadata.'
    assert sum(name.startswith('public/documents/') for name in names) >= 12, 'Missing original real fixture assets.'
    assert sum(name.startswith('public/pass2/') for name in names) >= 2, 'Missing original A/B PDF assets.'
    assert sum(name.startswith('docs/benchmarks/') and name.endswith('.md') for name in names) >= 7, 'Missing benchmark reports.'
    return sorted(result)


def package():
    OUT.mkdir(exist_ok=True)
    files = collect()
    payload = []
    # Files are read once into the archive. The manifest is computed from those exact bytes.
    with zipfile.ZipFile(ARCHIVE, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, p in files:
            data = p.read_bytes()
            payload.append({'path': name, 'bytes': len(data), 'sha256': sha(data)})
            z.writestr(PREFIX + name, data)
        manifest = {'schemaVersion': 1, 'at': datetime.now(timezone.utc).isoformat(), 'artifact': 'OMJ-CHMS-FOUNDATION complete source', 'archiveRoot': PREFIX.rstrip('/'), 'payloadFileCount': len(payload), 'payloadBytes': sum(row['bytes'] for row in payload), 'exclusions': sorted(SKIP_DIRS) + ['live browser IndexedDB/user uploads', 'stale failed browser captures', '.env/credential files', MANIFEST_NAME + ' (manifest does not checksum itself)'], 'files': payload}
        manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
        (ROOT / MANIFEST_NAME).write_bytes(manifest_bytes)
        z.writestr(PREFIX + MANIFEST_NAME, manifest_bytes)
    with zipfile.ZipFile(ARCHIVE) as z:
        assert z.testzip() is None, 'Archive CRC failure.'
        entries = z.namelist()
        assert len(entries) == len(payload) + 1
        for row in payload:
            data = z.read(PREFIX + row['path'])
            assert len(data) == row['bytes'] and sha(data) == row['sha256'], row['path']
            assert sha((ROOT / row['path']).read_bytes()) == row['sha256'], 'Source changed during packaging: ' + row['path']
        assert not any(any(part in SKIP_DIRS for part in name.split('/')) or '/failure-' in name for name in entries)
    verification = {'at': datetime.now(timezone.utc).isoformat(), 'archive': str(ARCHIVE), 'archiveBytes': ARCHIVE.stat().st_size, 'archiveSha256': sha(ARCHIVE.read_bytes()), 'payloadFiles': len(payload), 'zipEntries': len(payload) + 1, 'crc': 'pass', 'allPayloadSha256AndSizes': 'pass', 'sourceByteAgreement': 'pass', 'requiredEntries': 'pass', 'hiddenSourceMetadataAndOriginalPublicAssets': 'pass', 'runtimeDependencyAndStaleFailureExclusions': 'pass', 'cleanDependencyInstall': 'not attempted; use RUN_LOCAL.md', 'productionDeployment': False, 'liveDataBackup': False}
    target = OUT / 'OM_Journey_ChMS_2026-12-01.packaging-verification.json'
    target.write_text(json.dumps(verification, indent=2) + '\n', encoding='utf-8')
    (OUT / 'OM_Journey_ChMS_2026-12-01.SOURCE_MANIFEST.json').write_bytes(manifest_bytes)
    (OUT / 'OM_Journey_ChMS_2026-12-01.sha256').write_text(verification['archiveSha256'] + '  ' + ARCHIVE.name + '\n', encoding='ascii')
    print(json.dumps(verification, indent=2))


if __name__ == '__main__':
    package()
