#!/usr/bin/env python3
"""Validate the OM Journey fixture graph and the brief's executable numeric contract.

Standard-library only. Run from any directory. --require-files additionally requires
all bundled files and finalized size/hash metadata. The default validates available
files and reports fixtures still awaiting byte generation as deferred work.
"""
from __future__ import annotations

import argparse
import base64
import copy
import csv
import hashlib
import io
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

COLLECTIONS = {
    'oj_tenants': 1,
    'oj_facilities': 5,
    'oj_assets': 12,
    'oj_vendors': 8,
    'oj_financial_categories': 9,
    'oj_maintenance_tasks': 12,
    'oj_transactions': 31,
    'oj_documents': 12,
}
EXPECTED_MONTHS = {
    '2026-05': ('20500.00', '14200.00'),
    '2026-06': ('24200.00', '15600.00'),
    '2026-07': ('22100.00', '14700.00'),
    '2026-08': ('26300.00', '18100.00'),
    '2026-09': ('28600.00', '16200.00'),
    '2026-10': ('32410.00', '18735.00'),
    '2026-11': ('3200.00', '200.00'),
}
EXPECTED_ASSETS = {
    '201': ('Altar candle stands', 'AST-001', '101', '2.00', 'good'),
    '202': ('Folding chairs', 'FUR-024', '102', '120.00', 'good'),
    '203': ('Portable sound system', 'ELE-009', '101', '1.00', 'fair'),
    '204': ('Grounds mower', 'EQP-018', '104', '1.00', 'good'),
    '205': ('Office printer', 'OFF-041', '103', '1.00', 'needs_repair'),
    '206': ('Parish Hall HVAC unit', 'HVAC-001', '102', '1.00', 'good'),
    '207': ('Rectory furnace', 'HVAC-002', '103', '1.00', 'fair'),
    '208': ('Exterior lighting', 'ELE-010', '101', '6.00', 'poor'),
    '209': ('Cemetery gate', 'GND-003', '105', '1.00', 'needs_repair'),
    '210': ('Kitchen refrigerator', 'KIT-001', '102', '1.00', 'good'),
    '211': ('Communion linen sets', 'LIT-012', '101', '12.00', 'good'),
    '212': ('Grounds hand tools', 'EQP-019', '104', '8.00', 'good'),
}
EXPECTED_TASKS = {
    '501': ('HVAC filter replacement', '102', 'in_progress', '2026-11-04'),
    '502': ('Grounds care', '104', 'open', '2026-11-05'),
    '503': ('Safety inspection', '101', 'open', '2026-11-06'),
    '504': ('Roof gutter cleaning', '103', 'open', '2026-11-12'),
    '505': ('Exterior light repair', '101', 'open', '2026-10-30'),
    '506': ('Cemetery gate latch', '105', 'open', '2026-11-07'),
    '507': ('Rectory furnace inspection', '103', 'open', '2026-11-09'),
    '508': ('Church sound system check', '101', 'open', '2026-11-03'),
    '509': ('Parish Hall HVAC service', '102', 'completed', '2026-10-22'),
    '510': ('Annual safety inspection', '101', 'completed', '2026-10-24'),
    '511': ('Grounds cleanup', '104', 'completed', '2026-11-02'),
    '512': ('Replace office printer', '103', 'cancelled', '2026-10-28'),
}
EXPECTED_OCTOBER = [
    ('2026-10-01','income','Stewardship contributions','Stewardship','5800.00'),
    ('2026-10-02','income','Sunday offerings','Offerings','5200.00'),
    ('2026-10-04','income','Candle donations','Candles','1260.00'),
    ('2026-10-08','income','General donations','General Fund','4100.00'),
    ('2026-10-12','income','Sunday offerings','Offerings','4800.00'),
    ('2026-10-18','income','Hall rental','Rental','900.00'),
    ('2026-10-20','income','Sunday offerings','Offerings','5300.00'),
    ('2026-10-24','income','Parish hall rental','Rental','800.00'),
    ('2026-10-29','income','General Fund donation','General Fund','4250.00'),
    ('2026-10-02','expense','Insurance premium','Other','3200.00'),
    ('2026-10-04','expense','Parish program supplies','Parish programs','1840.00'),
    ('2026-10-08','expense','Other parish utility charges','Utilities','3765.00'),
    ('2026-10-10','expense','Grounds upkeep','Maintenance','2000.00'),
    ('2026-10-15','expense','Roof repair','Maintenance','3600.00'),
    ('2026-10-16','expense','Office supplies','Other','545.00'),
    ('2026-10-18','expense','Food pantry supplies','Parish programs','2000.00'),
    ('2026-10-22','expense','HVAC service - Hall','Maintenance','650.00'),
    ('2026-10-27','expense','Electricity - Church','Utilities','1135.00'),
]
DOCUMENT_CATEGORIES = {'Insurance','Warranty','Inspection','Contract','Finance','Receipt'}
REFERENCE_TARGETS = {
    'facility_id': 'oj_facilities', 'asset_id': 'oj_assets', 'vendor_id': 'oj_vendors',
    'category_id': 'oj_financial_categories', 'task_id': 'oj_maintenance_tasks', 'transaction_id': 'oj_transactions',
}
REQUIRED = {
    'oj_tenants': {'tenant_id','external_church_id','name','currency','timezone','status','created_at','updated_at'},
    'oj_facilities': {'id','tenant_id','name','type','description','address_line1','address_line2','city','state','postal_code','country','status','created_at','updated_at'},
    'oj_assets': {'id','tenant_id','name','inventory_code','category','facility_id','quantity','unit_of_measure','condition','status','purchase_date','acquisition_value','notes','created_at','updated_at'},
    'oj_vendors': {'id','tenant_id','name','service_category','contact_name','phone','email','website','notes','status','created_at','updated_at'},
    'oj_financial_categories': {'id','tenant_id','name','direction','is_active','created_at','updated_at'},
    'oj_maintenance_tasks': {'id','tenant_id','title','description','facility_id','asset_id','vendor_id','assigned_to_principal','created_by_principal','status','priority','due_date','completed_at','created_at','updated_at'},
    'oj_transactions': {'id','tenant_id','direction','transaction_date','description','category_id','amount','currency','facility_id','vendor_id','reference_number','payment_method','notes','status','voided_at','void_reason','recorded_by_principal','created_at','updated_at'},
    'oj_documents': {'id','tenant_id','title','category','original_filename','mime_type','size_bytes','sha256','storage_key','facility_id','asset_id','vendor_id','task_id','transaction_id','uploaded_by_principal','deleted_at','created_at','updated_at'},
}
ID_RE = re.compile(r'^[1-9][0-9]*$')
MONEY_RE = re.compile(r'^(0|[1-9][0-9]*)\.[0-9]{2}$')
DATE_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
UTC_RE = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$')


def load_json(path: Path):
    def unique_keys(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError(f'duplicate JSON key: {key}')
            result[key] = value
        return result
    def reject_constant(value):
        raise ValueError(f'non-JSON numeric constant: {value}')
    return json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique_keys, parse_constant=reject_constant)


def numeric_id(value):
    if not isinstance(value, str) or not ID_RE.fullmatch(value):
        raise ValueError(f'ID must be a nonzero numeric string: {value!r}')
    return value


def om_principal(value):
    # OM owns this opaque VARCHAR(128) identity. It is not a Journey BIGINT FK.
    if value is not None and (not isinstance(value, str) or not value.strip() or len(value) > 128):
        raise ValueError('OM principal must be null or a nonempty string of at most 128 characters')
    return value


def business_date(value):
    if not isinstance(value, str) or not DATE_RE.fullmatch(value):
        raise ValueError(f'not a YYYY-MM-DD business date: {value!r}')
    return date.fromisoformat(value)


def utc_timestamp(value):
    if not isinstance(value, str) or not UTC_RE.fullmatch(value):
        raise ValueError(f'not a canonical UTC timestamp: {value!r}')
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def money_cents(value, *, allow_zero=False):
    """Convert canonical USD decimal text to cents; no float conversion."""
    if not isinstance(value, str) or not MONEY_RE.fullmatch(value):
        raise ValueError(f'amount must be a two-decimal-place string: {value!r}')
    whole, fractional = value.split('.')
    cents = int(whole)*100 + int(fractional)
    if cents < 0 or (cents == 0 and not allow_zero):
        raise ValueError(f'amount must be positive: {value!r}')
    return cents


def decimal_quantity(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d+(?:\.\d+)?', value):
        raise ValueError(f'quantity must be nonnegative decimal text: {value!r}')
    number = Decimal(value)
    if not number.is_finite() or number < 0:
        raise ValueError(f'invalid quantity: {value!r}')
    return number


def decimal_amount(cents):
    sign = '-' if cents < 0 else ''
    return f'{sign}{abs(cents)//100}.{abs(cents)%100:02d}'


def week_bounds(as_of):
    parsed = business_date(as_of) if isinstance(as_of, str) else as_of
    monday = parsed - timedelta(days=parsed.weekday())
    return monday, monday + timedelta(days=6)


def unresolved(task):
    return task['status'] in {'open','in_progress'}


def operational_metrics(tasks, as_of, tz_name):
    today = business_date(as_of)
    monday, sunday = week_bounds(today)
    opened = [r for r in tasks if unresolved(r)]
    overdue = [r for r in opened if r['due_date'] and business_date(r['due_date']) < today]
    this_week = [r for r in opened if r['due_date'] and monday <= business_date(r['due_date']) <= sunday]
    period = as_of[:7]
    completed = [r for r in tasks if r['status']=='completed' and r['completed_at'] and utc_timestamp(r['completed_at']).astimezone(ZoneInfo(tz_name)).strftime('%Y-%m')==period]
    return {'open': len(opened), 'overdue':len(overdue), 'due_this_week':len(this_week), 'completed_this_month':len(completed),
            'overdue_ids':sorted(r['id'] for r in overdue), 'due_this_week_ids':sorted(r['id'] for r in this_week),
            'completed_this_month_ids':sorted(r['id'] for r in completed), 'week_start':monday.isoformat(), 'week_end':sunday.isoformat()}


def period_totals(transactions, month, *, filters=None):
    if not re.fullmatch(r'\d{4}-(0[1-9]|1[0-2])', month):
        raise ValueError(f'invalid month: {month}')
    values = {'income':0,'expense':0}
    rows=[]
    for row in transactions:
        day = business_date(row['transaction_date'])
        if day.strftime('%Y-%m') != month or row['status'] != 'posted':
            continue
        if filters and any(row[key] != value for key,value in filters.items()):
            continue
        rows.append(row)
        values[row['direction']] += money_cents(row['amount'])
    return {**values, 'net':values['income']-values['expense'], 'row_count':len(rows)}


def task_transaction_ids(documents, task_id):
    """Retain soft-deleted evidence; de-duplicate transactions across supporting files."""
    return {row['transaction_id'] for row in documents if row['task_id']==task_id and row['transaction_id'] is not None}


def task_expense_cents(documents, transactions, task_id):
    ids = task_transaction_ids(documents, task_id)
    return sum(money_cents(row['amount']) for row in transactions if row['id'] in ids and row['direction']=='expense' and row['status']=='posted')


def reference(record, key, indexes):
    value=record[key]
    if value is None:
        return None
    numeric_id(value)
    target=indexes[REFERENCE_TARGETS[key]].get(value)
    if target is None:
        raise ValueError(f'{key}={value} does not resolve')
    if target['tenant_id'] != record['tenant_id']:
        raise ValueError(f'{key}={value} crosses tenant scope')
    return target


class Checks:
    def __init__(self):
        self.count=0
        self.errors=[]
        self.deferred=[]
        self.sections=Counter()
    def check(self, condition, label, section='domain'):
        self.count+=1
        self.sections[section]+=1
        if not condition:
            self.errors.append(label)
    def attempt(self, fn, label, section='domain'):
        self.count+=1
        self.sections[section]+=1
        try:
            return fn()
        except (ValueError, TypeError, KeyError, InvalidOperation, OverflowError) as exc:
            self.errors.append(f'{label}: {exc}')
            return None
    def rejects(self, fn, label):
        self.count+=1
        self.sections['regression_scenarios']+=1
        try:
            fn()
        except (ValueError, TypeError, KeyError, InvalidOperation):
            return
        self.errors.append(label)


def validate(seed_path, manifest_path, require_files=False):
    c=Checks()
    seed=load_json(seed_path)
    manifest=load_json(manifest_path)
    c.check(seed.get('schema_version')==1, 'Unsupported seed schema version', 'structure')
    c.check({key for key in seed if key.startswith('oj_')}==set(COLLECTIONS), 'Exactly the eight baseline domain collections are required', 'structure')
    c.check(not any(key in seed for key in ('users','oj_users','reports','oj_reports')), 'No Journey-owned identity or report domain collection is permitted', 'structure')
    meta=seed['meta']
    clock=meta['demo_clock']
    c.check(clock['business_date']=='2026-11-04', 'Demo business date must be November 4, 2026', 'clock')
    c.check(meta['timezone']==clock['timezone']=='America/New_York', 'Demo timezone mismatch', 'clock')
    c.check(meta['currency']=='USD', 'Demo currency must be USD', 'clock')
    c.check(meta['initial_financial_period']=='2026-10', 'Initial financial month must be October 2026', 'clock')
    now=utc_timestamp(clock['now_utc'])
    local=now.astimezone(ZoneInfo(clock['timezone']))
    c.check(local.date()==business_date(clock['business_date']), 'UTC clock does not fall on the fixed local date', 'clock')
    c.check(datetime.fromisoformat(clock['now_local'])==now, 'Local and UTC clock values disagree', 'clock')
    c.check(local.isoformat()==clock['now_local'], 'Local clock offset must match America/New_York', 'clock')

    indexes={}
    all_ids=[]
    for collection,expected in COLLECTIONS.items():
        rows=seed[collection]
        c.check(isinstance(rows,list),f'{collection} must be an array','structure')
        c.check(len(rows)==expected,f'{collection}: expected {expected} records, found {len(rows)}','structure')
        key='tenant_id' if collection=='oj_tenants' else 'id'
        indexes[collection]={r[key]:r for r in rows}
        c.check(len(indexes[collection])==len(rows),f'{collection}: duplicate primary keys','uniqueness')
        for r in rows:
            label=f'{collection}/{r[key]}'
            c.attempt(lambda r=r,key=key:numeric_id(r[key]),f'{label} primary key','structure')
            c.check(REQUIRED[collection].issubset(r),f'{label}: missing required fields {sorted(REQUIRED[collection]-r.keys())}','structure')
            c.check(r['tenant_id']==meta['tenant_id'],f'{label}: wrong tenant scope','references')
            c.attempt(lambda r=r:numeric_id(r['tenant_id']),f'{label} tenant key','references')
            created=c.attempt(lambda r=r:utc_timestamp(r['created_at']),f'{label} created_at','dates')
            updated=c.attempt(lambda r=r:utc_timestamp(r['updated_at']),f'{label} updated_at','dates')
            if created and updated:
                c.check(created<=updated<=now,f'{label}: created/updated dates must be ordered and no later than the demo clock','dates')
            if collection!='oj_tenants':
                all_ids.append(r['id'])
            c.check(not any(key.endswith('_cents') for key in r),f'{label}: derived cents must not be stored as domain fields','money')
            for key in (key for key in r if key.endswith('_principal')):
                c.attempt(lambda r=r,key=key:om_principal(r[key]),f'{label}: {key} is an opaque OM principal','references')
                c.check(r[key] is None or r[key] in meta['assignee_adapter_fixture']['labels_by_om_user_id'],f'{label}: unknown fictional OM principal in {key}','seed_contract')
    c.check(len(all_ids)==len(set(all_ids)), 'Fixture IDs must remain globally unambiguous', 'uniqueness')
    tenant=indexes['oj_tenants'][meta['tenant_id']]
    c.check('id' not in tenant, 'Tenant mapping uses tenant_id as its primary key', 'structure')
    c.check(tenant['name']=='St. Mark Parish' and tenant['external_church_id']=='demo-st-mark','Tenant identity differs from brief','structure')
    c.check(tenant['timezone']==meta['timezone'] and tenant['currency']==meta['currency'],'Tenant settings must agree with demo context','clock')
    c.check(tenant['status']=='active','Seed tenant must be active under the declared active/suspended enum','lifecycle')

    # Resolve every foreign key against its own entity and compare tenant scope.
    for collection,rows in seed.items():
        if collection not in COLLECTIONS or collection=='oj_tenants':
            continue
        for r in rows:
            c.check(r['tenant_id'] in indexes['oj_tenants'],f'{collection}/{r["id"]}: missing tenant mapping','references')
            for key in REFERENCE_TARGETS.keys() & r.keys():
                c.attempt(lambda r=r,key=key:reference(r,key,indexes),f'{collection}/{r["id"]}: {key}','references')

    facilities=seed['oj_facilities']
    c.check({(r['name'],r['type']) for r in facilities}=={('Church','church'),('Parish Hall','hall'),('Rectory','rectory'),('Grounds','grounds'),('Cemetery','cemetery')},'The five facilities must match the brief; the office is within Rectory','seed_contract')
    for r in facilities:
        c.check(r['status'] in {'active','inactive'},f'Facility {r["id"]}: invalid lifecycle','lifecycle')
        c.check(r['type'] in {'church','hall','rectory','grounds','cemetery','other'},f'Facility {r["id"]}: invalid type','domain')
        c.check(all(isinstance(r[key],str) and r[key].strip() for key in ('name','description','address_line1','city','state','postal_code','country')),f'Facility {r["id"]}: incomplete descriptive/address fields','domain')
    c.check(all(r['status']=='active' for r in facilities),'All five seed facilities must be active','seed_contract')

    assets=seed['oj_assets']
    codes=[(r['tenant_id'],r['inventory_code'].strip().casefold()) for r in assets if r['inventory_code']]
    c.check(len(codes)==len(set(codes)),'Inventory codes must be unique within a tenant','uniqueness')
    c.check('ele-020' not in {code for _,code in codes},'Workflow A inventory code ELE-020 must remain available','seed_contract')
    for r in assets:
        c.check(r['condition'] in {'good','fair','poor','needs_repair'},f'Asset {r["id"]}: invalid condition','lifecycle')
        c.check(r['status'] in {'active','retired','disposed'},f'Asset {r["id"]}: invalid lifecycle','lifecycle')
        c.attempt(lambda r=r:decimal_quantity(r['quantity']),f'Asset {r["id"]}: quantity','money')
        c.check(bool(r['unit_of_measure'].strip()),f'Asset {r["id"]}: unit of measure is missing','domain')
        c.attempt(lambda r=r:money_cents(r['acquisition_value'],allow_zero=True),f'Asset {r["id"]}: acquisition value','money')
        purchase=c.attempt(lambda r=r:business_date(r['purchase_date']),f'Asset {r["id"]}: purchase date','dates')
        if purchase:
            c.check(purchase<=business_date(clock['business_date']),f'Asset {r["id"]}: future purchase date','dates')
        c.check((r['name'],r['inventory_code'],r['facility_id'],r['quantity'],r['condition'])==EXPECTED_ASSETS.get(r['id']),f'Asset {r["id"]} differs from exact seed asset contract','seed_contract')
    active_assets=[r for r in assets if r['status']=='active']
    attention=[r for r in active_assets if r['condition'] in {'poor','needs_repair'}]
    c.check(len(active_assets)==12,'Expected 12 active asset records','metrics')
    c.check(len(attention)==3,'Expected 3 active assets needing attention','metrics')
    c.check(sum(decimal_quantity(r['quantity']) for r in active_assets)==Decimal('155'),'Expected 155 units of each, separate from the 12-record count','metrics')
    c.check({r['unit_of_measure'] for r in active_assets}=={'each'},'Seed assets must all use each','metrics')
    c.check(Counter(r['facility_id'] for r in active_assets)=={'101':4,'102':3,'103':2,'104':2,'105':1},'Asset facility record counts disagree','metrics')

    vendors=seed['oj_vendors']
    c.check(len({(r['tenant_id'],r['name'].casefold()) for r in vendors})==len(vendors),'Vendor fixture names must be unique','uniqueness')
    for r in vendors:
        c.check(r['status'] in {'active','inactive'},f'Vendor {r["id"]}: invalid lifecycle','lifecycle')
        c.check('primary_facility_id' not in r,f'Vendor {r["id"]}: facility association must be derived','structure')
        c.check(bool(r['service_category'].strip()) and bool(r['contact_name'].strip()),f'Vendor {r["id"]}: incomplete service/contact details','domain')
        c.check(bool(re.fullmatch(r'[^\s@]+@example\.com',r['email'])),f'Vendor {r["id"]}: expected a valid fictional example.com address','domain')
        c.check(bool(re.fullmatch(r'\+1-201-555-01\d{2}',r['phone'])),f'Vendor {r["id"]}: expected reserved fictional phone number','domain')
        c.check(r['website'] is None or (urlparse(r['website']).scheme=='https' and urlparse(r['website']).hostname=='example.com'),f'Vendor {r["id"]}: invalid fictional website','domain')
    active_vendors={r['id'] for r in vendors if r['status']=='active'}
    c.check(len(active_vendors)==7 and len(vendors)-len(active_vendors)==1,'Expected seven active and one inactive vendors','metrics')
    c.check(indexes['oj_vendors']['308']['name']=='Legacy Heating' and indexes['oj_vendors']['308']['status']=='inactive','Legacy Heating must remain inactive','seed_contract')
    c.check(len({r['service_category'] for r in vendors if r['status']=='active' and r['service_category'].strip()})==7,'Expected seven distinct service categories among active vendors','metrics')

    categories=seed['oj_financial_categories']
    expected_categories={('Stewardship','income'),('Offerings','income'),('Candles','income'),('General Fund','income'),('Rental','income'),('Utilities','expense'),('Maintenance','expense'),('Parish programs','expense'),('Other','expense')}
    c.check({(r['name'],r['direction']) for r in categories}==expected_categories,'Financial category names/directions differ from brief','seed_contract')
    c.check(len({(r['tenant_id'],r['name'].casefold(),r['direction']) for r in categories})==len(categories),'Duplicate financial category','uniqueness')
    for r in categories:
        c.check(r['direction'] in {'income','expense'},f'Category {r["id"]}: invalid direction','domain')
        c.check(type(r['is_active']) is bool and r['is_active'],f'Category {r["id"]}: seed category must be explicitly active as a boolean','lifecycle')

    tasks=seed['oj_maintenance_tasks']
    assignees=meta['assignee_adapter_fixture']['labels_by_om_user_id']
    for r in tasks:
        c.check(r['status'] in {'open','in_progress','completed','cancelled'},f'Task {r["id"]}: invalid persisted lifecycle','lifecycle')
        c.check(r['priority'] in {'low','normal','high'},f'Task {r["id"]}: invalid priority','domain')
        c.check(not any(key in r for key in ('actual_cost','completion_notes','overdue','is_overdue','due_this_week')),f'Task {r["id"]}: computed or unmodeled column','structure')
        c.attempt(lambda r=r:business_date(r['due_date']),f'Task {r["id"]}: due date','dates')
        c.check((r['status']=='completed')==(r['completed_at'] is not None),f'Task {r["id"]}: completed_at must agree with lifecycle','lifecycle')
        if r['completed_at']:
            completed=c.attempt(lambda r=r:utc_timestamp(r['completed_at']),f'Task {r["id"]}: completed_at','dates')
            if completed:
                c.check(utc_timestamp(r['created_at'])<=completed<=utc_timestamp(r['updated_at'])<=now,f'Task {r["id"]}: invalid completion chronology','dates')
        c.check(r['assigned_to_principal'] in assignees,f'Task {r["id"]}: unresolved fictional upstream OM assignee','references')
        asset=indexes['oj_assets'].get(r['asset_id'])
        if unresolved(r) and asset and r['facility_id'] and asset['facility_id']:
            c.check(asset['facility_id']==r['facility_id'],f'Task {r["id"]}: unresolved asset/facility mismatch','references')
            c.check(asset['status']=='active',f'Task {r["id"]}: unresolved task requires an active assigned asset','lifecycle')
        if unresolved(r) and r['facility_id']:
            c.check(indexes['oj_facilities'][r['facility_id']]['status']=='active',f'Task {r["id"]}: unresolved work cannot remain assigned to an inactive facility','lifecycle')
        c.check((r['title'],r['facility_id'],r['status'],r['due_date'])==EXPECTED_TASKS.get(r['id']),f'Task {r["id"]} differs from exact seed task contract','seed_contract')
    operational=operational_metrics(tasks,clock['business_date'],meta['timezone'])
    c.check((operational['week_start'],operational['week_end'])==('2026-11-02','2026-11-08'),'Parsed Monday–Sunday week must be Nov 2–8','metrics')
    c.check({k:operational[k] for k in ('open','overdue','due_this_week','completed_this_month')}=={'open':8,'overdue':2,'due_this_week':5,'completed_this_month':1},'Operational metrics differ from acceptance contract','metrics')
    c.check(operational['overdue_ids']==['505','508'],'Only unresolved exterior-light and sound-system tasks should be overdue','metrics')
    c.check(operational['due_this_week_ids']==['501','502','503','506','508'],'This-week count must exclude the completed November 2 cleanup','metrics')
    c.check(operational['completed_this_month_ids']==['511'],'November completions must use completed_at','metrics')
    c.check(Counter(r['facility_id'] for r in tasks if unresolved(r))=={'101':3,'102':1,'103':2,'104':1,'105':1},'Facility unresolved-task counts must reconcile to eight','metrics')

    transactions=seed['oj_transactions']
    for r in transactions:
        c.check(r['status'] in {'posted','void'},f'Transaction {r["id"]}: invalid lifecycle','lifecycle')
        c.check(r['direction'] in {'income','expense'},f'Transaction {r["id"]}: invalid direction','domain')
        c.check(r['currency']=='USD',f'Transaction {r["id"]}: currency must be USD','money')
        c.attempt(lambda r=r:money_cents(r['amount']),f'Transaction {r["id"]}: canonical positive amount','money')
        c.check(not any(key in r for key in ('task_id','asset_id','amount_cents','is_aggregate')),f'Transaction {r["id"]}: unsupported direct link or derived domain field','structure')
        day=c.attempt(lambda r=r:business_date(r['transaction_date']),f'Transaction {r["id"]}: transaction date','dates')
        if day:
            c.check(day<=utc_timestamp(r['created_at']).astimezone(ZoneInfo(meta['timezone'])).date()<=business_date(clock['business_date']),f'Transaction {r["id"]}: date must record money received/paid, not a future obligation','dates')
        category=indexes['oj_financial_categories'].get(r['category_id'])
        c.check(category is not None and category['direction']==r['direction'],f'Transaction {r["id"]}: category direction mismatch','references')
        c.check(r['payment_method'] in {'cash','check','bank_transfer','card','other'},f'Transaction {r["id"]}: invalid payment method','domain')
        c.check((r['status']=='void')==(r['voided_at'] is not None),f'Transaction {r["id"]}: voided_at must agree with lifecycle','lifecycle')
        c.check((r['status']=='void')==bool(r['void_reason']),f'Transaction {r["id"]}: void reason required exactly for void state','lifecycle')
        if r['voided_at']:
            voided=c.attempt(lambda r=r:utc_timestamp(r['voided_at']),f'Transaction {r["id"]}: void timestamp','dates')
            if voided:
                c.check(utc_timestamp(r['created_at'])<=voided<=utc_timestamp(r['updated_at'])<=now,f'Transaction {r["id"]}: invalid void chronology','dates')
    c.check(Counter(r['status'] for r in transactions)=={'posted':30,'void':1},'Expected 30 posted and one void transaction','metrics')
    c.check(set(indexes['oj_transactions'])=={str(i) for i in range(601,632)},'Stable transaction IDs have changed','seed_contract')
    october=[r for r in transactions if r['status']=='posted' and business_date(r['transaction_date']).strftime('%Y-%m')=='2026-10']
    observed_october=[(r['transaction_date'],r['direction'],r['description'],indexes['oj_financial_categories'][r['category_id']]['name'],r['amount']) for r in october]
    c.check(Counter(observed_october)==Counter(EXPECTED_OCTOBER),'October must contain all 18 specified entries without substitutes','seed_contract')
    c.check(Counter(r['direction'] for r in october)=={'income':9,'expense':9},'October must contain nine income and nine expense rows','metrics')
    monthly={}
    for month,(expected_income,expected_expense) in EXPECTED_MONTHS.items():
        values=period_totals(transactions,month)
        c.check(values['income']==money_cents(expected_income),f'{month}: income mismatch','metrics')
        c.check(values['expense']==money_cents(expected_expense),f'{month}: expenses mismatch','metrics')
        c.check(values['net']==money_cents(expected_income)-money_cents(expected_expense),f'{month}: net activity mismatch','metrics')
        c.check(values['row_count']==(18 if month=='2026-10' else 2),f'{month}: posted row count mismatch','metrics')
        monthly[month]={k:decimal_amount(values[k]) for k in ('income','expense','net')}
        monthly[month]['posted_rows']=values['row_count']
        if month<'2026-10':
            rows=[r for r in transactions if r['transaction_date'].startswith(month)]
            c.check(all('Illustrative aggregate' in r['description'] and 'not a value read' in r['notes'] for r in rows),f'{month}: prior-month illustrative aggregate rows must be clearly labeled','seed_contract')
    c.check({r['transaction_date'][:7] for r in transactions}==set(EXPECTED_MONTHS),'Unexpected financial period in fixtures','seed_contract')
    breakdown=defaultdict(int)
    for r in october:
        if r['direction']=='expense':
            breakdown[indexes['oj_financial_categories'][r['category_id']]['name']]+=money_cents(r['amount'])
    expected_breakdown={'Utilities':'4900.00','Maintenance':'6250.00','Parish programs':'3840.00','Other':'3745.00'}
    c.check(dict(breakdown)=={key:money_cents(value) for key,value in expected_breakdown.items()},'October expense categories do not reconcile','metrics')
    c.check(sum(breakdown.values())==period_totals(transactions,'2026-10')['expense'],'Category totals must reconcile to posted expense total','metrics')
    maintenance_rows=[r for r in october if r['direction']=='expense' and indexes['oj_financial_categories'][r['category_id']]['name']=='Maintenance']
    c.check(len(maintenance_rows)==3 and sum(money_cents(r['amount']) for r in maintenance_rows)==625000,'Maintenance drill-down must have three rows totaling $6,250','metrics')
    active_vendor_facilities={r['facility_id'] for collection in ('oj_maintenance_tasks','oj_transactions') for r in seed[collection] if r['vendor_id'] in active_vendors and r['facility_id'] is not None}
    c.check(active_vendor_facilities=={'101','102','103','104','105'},'Active-vendor associated facilities must be derived through tasks/transactions','metrics')

    documents=seed['oj_documents']
    c.check(all(r['deleted_at'] is None for r in documents),'All twelve seed documents must be visible initially','seed_contract')
    c.check({r['category'] for r in documents}==DOCUMENT_CATEGORIES,'Document library must contain all six categories','metrics')
    c.check(len({r['storage_key'] for r in documents})==len(documents),'Document storage keys must be unique','uniqueness')
    c.check(sum(r['facility_id'] is not None and r['deleted_at'] is None for r in documents)==11,'Facility library count should be eleven; parish-wide CSV remains unassigned','metrics')
    c.check(Counter(r['created_at'][:7] for r in documents)=={'2026-09':2,'2026-10':8,'2026-11':2},'Document added-date counts disagree with manifest fixtures','metrics')
    for r in documents:
        c.check(r['category'] in DOCUMENT_CATEGORIES,f'Document {r["id"]}: unsupported category','domain')
        c.check(bool(r['title'].strip()) and bool(r['original_filename'].strip()),f'Document {r["id"]}: title/filename required','domain')
        object_key_pattern=rf'omj/demo/v1/{re.escape(r["tenant_id"])}/{re.escape(r["id"])}/[0-9a-f]{{32}}\.(pdf|csv)'
        c.check(bool(re.fullmatch(object_key_pattern,r['storage_key'])),f'Document {r["id"]}: invalid opaque tenant-scoped object key','files')
        c.check((r['mime_type'],Path(r['original_filename']).suffix.lower()) in {('application/pdf','.pdf'),('text/csv','.csv')},f'Document {r["id"]}: MIME/filename mismatch','files')
        c.check(r['size_bytes'] is None or (type(r['size_bytes']) is int and 0<r['size_bytes']<=5*1024*1024),f'Document {r["id"]}: invalid byte size','files')
        c.check(r['sha256'] is None or bool(re.fullmatch(r'[0-9a-f]{64}',r['sha256'])),f'Document {r["id"]}: invalid SHA-256','files')
        if r['deleted_at']:
            deleted=c.attempt(lambda r=r:utc_timestamp(r['deleted_at']),f'Document {r["id"]}: deletion timestamp','dates')
            if deleted:
                c.check(utc_timestamp(r['created_at'])<=deleted<=now,f'Document {r["id"]}: invalid deletion chronology','dates')
        task=indexes['oj_maintenance_tasks'].get(r['task_id'])
        tx=indexes['oj_transactions'].get(r['transaction_id'])
        if task:
            for key in ('facility_id','asset_id','vendor_id'):
                if r[key] is not None and task[key] is not None:
                    c.check(r[key]==task[key],f'Document {r["id"]}: {key} conflicts with its task','references')
        if tx:
            for key in ('facility_id','vendor_id'):
                if r[key] is not None and tx[key] is not None:
                    c.check(r[key]==tx[key],f'Document {r["id"]}: {key} conflicts with its transaction','references')
        # A historical document can legitimately retain the asset's former facility;
        # compatibility of a task link is checked against that task's recorded context.
    invoice=indexes['oj_documents']['706']
    c.check(tuple(invoice[key] for key in ('facility_id','asset_id','vendor_id','task_id','transaction_id'))==('102','206','301','509','617'),'October HVAC invoice must bridge exact facility/asset/vendor/task/transaction IDs','seed_contract')
    c.check(task_transaction_ids(documents,'509')=={'617'},'October service must resolve exactly one expense via document bridge','bridge')
    c.check(task_expense_cents(documents,transactions,'509')==65000,'October task expense must equal $650 via the document bridge','bridge')
    c.check(task_transaction_ids(documents,'501')==set(),'November workflow must begin without an already posted HVAC invoice','bridge')
    c.check(task_expense_cents(documents,transactions,'511')==0,'Completing the grounds task must not automatically create an expense','bridge')

    # The separate manifest gives the parent generator readable, safe sample text.
    files=manifest['files']
    c.check(manifest['schema_version']==1 and manifest['tenant_id']==meta['tenant_id'],'Document manifest schema/tenant mismatch','files')
    c.check(len(files)==12 and {f['document_id'] for f in files}==set(indexes['oj_documents']),'Manifest must describe all twelve documents exactly once','files')
    c.check(len({f['storage_key'] for f in files})==12,'Manifest object keys must be distinct','uniqueness')
    file_status={'verified':0,'awaiting_generation':0}
    embed_path=manifest_path.parent/'document-bytes.json'
    embedded=load_json(embed_path) if embed_path.is_file() else None
    embed_index={}
    if embedded is not None:
        c.check(embed_path.stat().st_size<1_000_000,'Embedded fixture fallback must remain under 1 MB','files')
        c.check(embedded['schema_version']==1 and embedded['tenant_id']==meta['tenant_id'] and embedded['encoding']=='base64','Embedded file schema/tenant/encoding mismatch','files')
        embed_index={f['document_id']:f for f in embedded['files']}
        c.check(len(embedded['files'])==12 and len(embed_index)==12 and set(embed_index)==set(indexes['oj_documents']),'Embedded fallback must contain each document once','files')
    elif require_files:
        c.check(False,'Embedded document-bytes.json fallback is missing','files')
    for f in files:
        doc=indexes['oj_documents'][f['document_id']]
        for key in ('tenant_id','title','category','original_filename','mime_type','created_at','size_bytes','sha256'):
            c.check(f[key]==doc[key],f'Manifest/document {doc["id"]}: {key} mismatch','files')
        c.check(f['storage_key']==doc['storage_key'],f'Manifest/document {doc["id"]}: object key mismatch','files')
        c.check(f['asset_path']==f['storage_key'],f'Manifest/document {doc["id"]}: compatibility key alias mismatch','files')
        c.check(f['related_ids']=={key:doc[key] for key in ('facility_id','asset_id','vendor_id','task_id','transaction_id')},f'Manifest/document {doc["id"]}: relationship mismatch','files')
        c.check(isinstance(f['sample_content_text'],str) and len(f['sample_content_text'])>=150,f'Manifest {doc["id"]}: readable sample content is required','files')
        c.check(f['document_date']==doc['created_at'][:10],f'Manifest {doc["id"]}: fixture document date mismatch','dates')
        logical_name=Path(f['bundle_path']).name
        c.check(f.get('bundle_path')==f'../public/documents/{logical_name}',f'Manifest {doc["id"]}: invalid runtime bundle path','files')
        c.check(f.get('public_url')==f'/documents/{logical_name}',f'Manifest {doc["id"]}: invalid runtime public URL','files')
        path=(manifest_path.parent/f['bundle_path']).resolve()
        expected_dir=(manifest_path.parent/'../public/documents').resolve()
        c.check(path.parent==expected_dir,f'Manifest {doc["id"]}: bundle path escapes the document directory','files')
        if path.is_file():
            payload=path.read_bytes()
            file_status['verified']+=1
            c.check(len(payload)>0 and len(payload)<=5*1024*1024,f'Document {doc["id"]}: actual file empty or over limit','files')
            c.check(doc['size_bytes']==len(payload),f'Document {doc["id"]}: populate size_bytes with actual fixture size','files')
            c.check(doc['sha256']==hashlib.sha256(payload).hexdigest(),f'Document {doc["id"]}: populate SHA-256 with actual fixture digest','files')
            if doc['id'] in embed_index:
                e=embed_index[doc['id']]
                for key in ('tenant_id','storage_key','original_filename','mime_type','size_bytes','sha256'):
                    c.check(e[key]==doc[key],f'Embedded document {doc["id"]}: {key} mismatch','files')
                c.check(e['public_url']==f['public_url'],f'Embedded document {doc["id"]}: public URL mismatch','files')
                decoded=c.attempt(lambda e=e:base64.b64decode(e['base64'],validate=True),f'Embedded document {doc["id"]}: strict base64 decode','files')
                c.check(decoded==payload,f'Embedded document {doc["id"]}: embedded and public bytes differ','files')
            if doc['mime_type']=='application/pdf':
                c.check(payload.startswith(b'%PDF-') and b'%%EOF' in payload[-2048:],f'Document {doc["id"]}: actual PDF signature/trailer missing','files')
            else:
                actual_text=payload.decode('utf-8-sig')
                validate_csv(actual_text, seed, c, label=f'Actual document {doc["id"]}')
        else:
            file_status['awaiting_generation']+=1
            if require_files:
                c.check(False,f'Document {doc["id"]}: bundled file is missing: {path.name}','files')
            else:
                c.deferred.append(f'{doc["id"]}: {path.name} awaits byte generation and size/hash finalization')
        if doc['mime_type']=='text/csv':
            validate_csv(f['sample_content_text'],seed,c,label='Manifest CSV source')
            c.check(f['csv_row_count']==9 and f['csv_amount_total']=='18735.00','CSV manifest totals must match the seed expense snapshot','files')

    regression_checks(seed,indexes,c)
    return {'status':'FAIL' if c.errors else 'PASS','checks':c.count,'checks_by_section':dict(sorted(c.sections.items())),
            'errors':c.errors,'deferred_file_generation':c.deferred,'entity_counts':{key:len(seed[key]) for key in COLLECTIONS},
            'asset_metrics':{'active_records':len(active_assets),'quantity_each':'155.00','needs_attention':len(attention),'facility_count':5},
            'maintenance_metrics':operational,'vendor_metrics':{'active':7,'inactive':1,'service_categories':7,'associated_facilities':len(active_vendor_facilities)},
            'document_metrics':{'visible':len(documents),'categories':6,'facility_linked':11,'added_in_october':8,'added_in_november':2,**file_status},
            'financial_metrics':{'posted_transactions':30,'void_transactions':1,'months':monthly,'october_expense_categories':{key:decimal_amount(value) for key,value in sorted(breakdown.items())}},
            'scope_note':'Fixture graph, date/lifecycle rules, numeric selectors, file consistency, and in-memory regression scenarios were executed. UI, persistence commands, and browser permissions are outside this validator.'}


def validate_csv(text,seed,c,label):
    reader=csv.DictReader(io.StringIO(text))
    rows=list(reader)
    expected_fields=['Snapshot period','Transaction ID','Date','Description','Category','Facility','Vendor','Amount USD','Status']
    c.check(reader.fieldnames==expected_fields,f'{label}: unexpected CSV columns','files')
    c.check(len(rows)==9,f'{label}: expected nine posted expense rows','files')
    txs={r['id']:r for r in seed['oj_transactions'] if r['direction']=='expense' and r['status']=='posted' and r['transaction_date'].startswith('2026-10')}
    cats={r['id']:r['name'] for r in seed['oj_financial_categories']}
    facilities={r['id']:r['name'] for r in seed['oj_facilities']}
    vendors={r['id']:r['name'] for r in seed['oj_vendors']}
    c.check({r['Transaction ID'] for r in rows}==set(txs),f'{label}: transaction IDs must match the posted October expense rows','files')
    total=0
    for row in rows:
        tx=txs.get(row['Transaction ID'])
        c.check(tx is not None,f'{label}: invalid transaction ID {row["Transaction ID"]}','files')
        if not tx:
            continue
        expected={'Snapshot period':'2026-10','Transaction ID':tx['id'],'Date':tx['transaction_date'],'Description':tx['description'],'Category':cats[tx['category_id']],'Facility':facilities.get(tx['facility_id'],''),'Vendor':vendors.get(tx['vendor_id'],''),'Amount USD':tx['amount'],'Status':'posted'}
        c.check(row==expected,f'{label}: CSV values differ for transaction {tx["id"]}','files')
        total+=money_cents(row['Amount USD'])
        c.check(not any(value.lstrip().startswith(('=','+','-','@')) for key,value in row.items() if key not in {'Amount USD','Date','Snapshot period'}),f'{label}: spreadsheet-formula prefix in unescaped text','files')
    c.check(total==1873500,f'{label}: expense sum must equal $18,735','files')


def regression_checks(seed,indexes,c):
    # These are mutations of temporary copies, never persisted demo entities.
    for invalid in ('0.00','-1.00','1.234','NaN','1e3',' 10.00','10','01.00',10.0,None):
        c.rejects(lambda invalid=invalid:money_cents(invalid),f'Invalid canonical transaction amount accepted: {invalid!r}')
    c.check(money_cents('0.01')==1 and money_cents('5800.00')==580000,'Decimal-to-cents conversion must be exact','regression_scenarios')
    c.check(money_cents('0.00',allow_zero=True)==0,'Zero acquisition value must remain valid','regression_scenarios')
    c.check(decimal_quantity('1.25')==Decimal('1.25'),'Decimal asset quantities must survive without rounding','regression_scenarios')
    c.rejects(lambda:decimal_quantity('-1.00'),'Negative quantity was accepted')
    c.rejects(lambda:business_date('2026-02-30'),'Invalid calendar date was accepted')
    c.rejects(lambda:business_date('2026-11-04T00:00:00Z'),'Timestamp was accepted in date-only field')
    c.rejects(lambda:utc_timestamp('2026-11-04T10:00:00-05:00'),'Non-UTC domain timestamp was accepted')
    bad=copy.deepcopy(indexes['oj_maintenance_tasks']['501'])
    bad['facility_id']='999999'
    c.rejects(lambda:reference(bad,'facility_id',indexes),'Dangling facility reference was accepted')
    scoped=copy.deepcopy(indexes)
    scoped['oj_facilities']['102']['tenant_id']='2'
    c.rejects(lambda:reference(indexes['oj_maintenance_tasks']['501'],'facility_id',scoped),'Cross-tenant facility reference was accepted')
    for invalid_id in (1,'001','abc','-5'):
        c.rejects(lambda invalid_id=invalid_id:numeric_id(invalid_id),f'Invalid boundary ID was accepted: {invalid_id!r}')

    transactions=seed['oj_transactions']
    documents=seed['oj_documents']
    invoice=copy.deepcopy(indexes['oj_documents']['706'])
    duplicate=copy.deepcopy(invoice)
    duplicate['id']='799'
    duplicate['storage_key']='memory-only/another-supporting-file.pdf'
    c.check(task_expense_cents(documents+[duplicate],transactions,'509')==65000,'Several evidence documents must not double-count one transaction','regression_scenarios')
    hidden=copy.deepcopy(documents)
    for doc in hidden:
        if doc['id']=='706':
            doc['deleted_at']='2026-11-04T15:00:00Z'
    c.check(task_transaction_ids(hidden,'509')=={'617'} and task_expense_cents(hidden,transactions,'509')==65000,'Soft-deleted financial evidence must preserve links and expense totals','regression_scenarios')
    voided=copy.deepcopy(transactions)
    for tx in voided:
        if tx['id']=='617':
            tx.update(status='void',voided_at='2026-11-04T15:00:00Z',void_reason='Regression scenario')
    c.check(task_transaction_ids(hidden,'509')=={'617'} and task_expense_cents(hidden,voided,'509')==0,'Void evidence remains history but contributes no posted expense','regression_scenarios')

    extra=copy.deepcopy(indexes['oj_transactions']['630'])
    extra.update(id='699',transaction_date='2026-10-28',amount='100.00')
    totals=period_totals(transactions+[extra],'2026-10')
    c.check((totals['expense'],totals['net'])==(1883500,1357500),'Adding a $100 October expense must yield $18,835 expenses and $13,575 net','regression_scenarios')
    utilities=period_totals(transactions+[extra],'2026-10',filters={'category_id':'406','direction':'expense'})
    c.check(utilities['expense']==500000,'October Utilities must become $5,000 after the $100 addition','regression_scenarios')
    extra.update(status='void',voided_at='2026-11-04T15:00:00Z',void_reason='Regression scenario')
    c.check(period_totals(transactions+[extra],'2026-10')==period_totals(transactions,'2026-10'),'Voiding the extra expense must restore original posted totals','regression_scenarios')
    hvac=copy.deepcopy(indexes['oj_transactions']['617'])
    hvac.update(id='698',transaction_date='2026-11-04')
    november=period_totals(transactions+[hvac],'2026-11')
    c.check((november['income'],november['expense'],november['net'])==(320000,85000,235000),'Workflow B projected November totals must be $3,200 / $850 / $2,350','regression_scenarios')
    c.check(period_totals(transactions+[hvac],'2026-10')==period_totals(transactions,'2026-10'),'November entry must leave October unchanged','regression_scenarios')
    void_only=[row for row in transactions if row['status']=='void']
    c.check(period_totals(void_only,'2026-10')=={'income':0,'expense':0,'net':0,'row_count':0},'A void-only view must report zero posted totals','regression_scenarios')

    tasks=copy.deepcopy(seed['oj_maintenance_tasks'])
    baseline=operational_metrics(tasks,'2026-11-04','America/New_York')
    overdue=next(r for r in tasks if r['id']=='505')
    overdue.update(status='completed',completed_at='2026-11-04T15:00:00Z')
    completed=operational_metrics(tasks,'2026-11-04','America/New_York')
    c.check((completed['open'],completed['overdue'],completed['completed_this_month'])==(7,1,2),'Completing overdue work must update open, overdue, and completion metrics','regression_scenarios')
    overdue.update(status='open',completed_at=None)
    c.check(operational_metrics(tasks,'2026-11-04','America/New_York')==baseline,'Reopening must restore counts and clear completed_at','regression_scenarios')
    overdue.update(status='cancelled',completed_at=None)
    cancelled=operational_metrics(tasks,'2026-11-04','America/New_York')
    c.check(cancelled['overdue']==1 and cancelled['completed_this_month']==1,'Cancellation must remove overdue work without counting as completed','regression_scenarios')
    boundary=copy.deepcopy(indexes['oj_maintenance_tasks']['511'])
    boundary['completed_at']='2026-11-01T03:30:00Z'
    c.check(operational_metrics([boundary],'2026-11-04','America/New_York')['completed_this_month']==0,'Completion month must use local timezone at the UTC month boundary','regression_scenarios')
    c.check(week_bounds('2026-11-08')==(date(2026,11,2),date(2026,11,8)),'Sunday must remain in the same Monday–Sunday calendar week','regression_scenarios')
    c.check(week_bounds('2026-11-09')==(date(2026,11,9),date(2026,11,15)),'The next Monday must start a new parsed calendar week','regression_scenarios')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    kit=Path(__file__).resolve().parents[1]
    parser.add_argument('--seed',type=Path,default=kit/'data'/'seed.json')
    parser.add_argument('--manifest',type=Path,default=kit/'data'/'document-files.json')
    parser.add_argument('--require-files',action='store_true',help='Fail if any bundled fixture bytes or finalized metadata are missing.')
    parser.add_argument('--json',action='store_true',help='Print the machine-readable validation report.')
    args=parser.parse_args()
    try:
        result=validate(args.seed.resolve(),args.manifest.resolve(),args.require_files)
    except (OSError,ValueError,TypeError,KeyError,InvalidOperation) as exc:
        result={'status':'FAIL','checks':0,'errors':[f'Unable to validate malformed or inaccessible fixture: {exc}']}
    if args.json:
        print(json.dumps(result,ensure_ascii=False,indent=2))
    else:
        print(f'{result["status"]}: {result["checks"]} checks executed; {len(result["errors"])} failures.')
        if 'entity_counts' in result:
            print('Entity counts: '+', '.join(f'{name}={count}' for name,count in result['entity_counts'].items()))
            m=result['maintenance_metrics']
            print(f'Operational as of 2026-11-04: {m["open"]} open; {m["overdue"]} overdue; {m["due_this_week"]} due {m["week_start"]}–{m["week_end"]}; {m["completed_this_month"]} completed in November.')
            for period,totals in result['financial_metrics']['months'].items():
                print(f'{period}: income USD {totals["income"]}; expenses USD {totals["expense"]}; net USD {totals["net"]}; {totals["posted_rows"]} posted rows.')
            d=result['document_metrics']
            print(f'Documents: {d["verified"]} actual files verified; {d["awaiting_generation"]} awaiting generation/metadata finalization.')
            print(result['scope_note'])
        for failure in result['errors']:
            print('FAIL: '+failure)
        if result.get('deferred_file_generation'):
            print('Deferred: bundled document bytes were not yet generated. Run again with --require-files after finalizing size_bytes and sha256 in both JSON files.')
    return 1 if result['status']=='FAIL' else 0


if __name__=='__main__':
    sys.exit(main())
