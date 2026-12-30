'use strict';

// Server-only development repository. The caller supplies a mysql2/promise pool
// and a fresh identity/entitlement lookup, never a browser-supplied principal.
const { randomUUID, createHash } = require('node:crypto');
const capabilities = new Map([
  ['people.createFamily', 'people.manage'],
  ['people.addPerson', 'people.manage'],
  ['vendors.create', 'vendors.create'],
  ['facilities.create', 'facilities.create'],
  ['assets.create', 'assets.create'],
]);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function ensure(ok, message) { if (!ok) throw Error(message); }
function normalize(action, data) {
  ensure(data && Object.getPrototypeOf(data) === Object.prototype, 'Invalid input');
  const read = new Set();
  function value(key, max, required = false) {
    read.add(key);
    const raw = data[key] ?? '';
    ensure(typeof raw === 'string' && raw.length <= max && (!required || raw.trim()), 'Check ' + key);
    return raw.trim() || null;
  }
  function id(key, required = true) {
    const field = value(key, 36, required);
    ensure(!field || uuid.test(field), 'Check ' + key);
    return field?.toLowerCase() || null;
  }
  function date(key) {
    const day = value(key, 10);
    if (!day) return null;
    const parsed = new Date(day + 'T00:00:00Z');
    ensure(/^[1-9]\d{3}-\d\d-\d\d$/.test(day) && Number.isFinite(+parsed) &&
      parsed.toISOString().slice(0, 10) === day, 'Check ' + key);
    return day;
  }
  let fields, household;
  if (action === 'people.createFamily' || action === 'people.addPerson') {
    const adding = action === 'people.addPerson';
    household = adding ? { id: id('householdId') } : { name: value('householdName', 160, true) };
    fields = { first_name: value('firstName', 160, true), last_name: value('lastName', 160, true),
      birth_date: date('birthDate'), ecclesiastical_name: value('ecclesiasticalName', 160),
      baptismal_name: value('baptismalName', 160), address: value('address', 512),
      email: value('email', 254), phone: value('phone', 64), status: value('status', 32, true) };
    ensure(['active', 'visitor', 'catechumen', 'inactive'].includes(fields.status), 'Use reviewed intake for transferred or deceased people');
  } else if (action === 'vendors.create') {
    fields = { name: value('name', 160, true), service_category: value('service_category', 128),
      contact_name: value('contact_name', 160), phone: value('phone', 64),
      email: value('email', 254), notes: value('notes', 2000) };
  } else if (action === 'facilities.create') {
    fields = { name: value('name', 160, true), facility_type: value('facility_type', 100, true),
      description: value('description', 2000), address: value('address', 512) };
  } else if (action === 'assets.create') {
    fields = { name: value('name', 160, true), inventory_code: value('inventory_code', 100),
      category: value('category', 128, true), facility_id: id('facility_id', false),
      quantity: value('quantity', 16, true), unit_of_measure: value('unit', 64, true),
      condition_status: value('condition', 24, true), status: value('status', 24, true),
      purchase_date: date('purchase_date'), notes: value('notes', 2000) };
    ensure(/^\d{1,11}(?:\.\d{1,4})?$/.test(fields.quantity) && Number(fields.quantity) > 0, 'Check quantity');
    ensure(['good','fair','poor','needs_repair'].includes(fields.condition_status) &&
      ['active','retired','disposed'].includes(fields.status), 'Check asset condition or status');
    const money = value('value', 16);
    ensure(!money || /^\d{1,13}(?:\.\d{1,2})?$/.test(money), 'Check asset value');
    if (money) {
      const [whole, fraction = ''] = money.split('.');
      fields.acquisition_cents = whole + fraction.padEnd(2, '0');
    }
  } else throw Error('Unsupported action');
  ensure(!fields.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email), 'Check email');
  ensure(Object.keys(data).every(key => read.has(key)), 'Unexpected field');
  return { fields, household };
}

function verifyActor(subject) {
  ensure(subject?.churchId === 46 && Number.isSafeInteger(subject.userId) && subject.userId > 0 && subject.userId <= 2147483647 &&
    subject.entitled === true && subject.environment === 'development' &&
    subject.verified === true, 'Journey access unavailable');
}

async function verifySession(query) {
  const [target] = await query('SELECT DATABASE() AS target, @@hostname AS host, @@foreign_key_checks AS fk, ' +
    '@@check_constraint_checks AS ck, @@unique_checks AS uq, @@autocommit AS ac, @@in_transaction AS tx, @@sql_mode AS modes');
  ensure(target.fk === 1 && target.ck === 1 && target.uq === 1 && target.ac === 1 && target.tx === 0 &&
    /(^|,)STRICT_(ALL|TRANS)_TABLES(,|$)/.test(target.modes), 'Unsafe database session');
  ensure(target.target === 'om_church_46_dev' && target.host.split('.')[0] === 'om-devdb', 'Wrong development store');
}

function available(subject) {
  verifyActor(subject);
  ensure(Array.isArray(subject.capabilities), 'Journey access unavailable');
  return [...capabilities].filter(([,permission]) => subject.capabilities.includes(permission)).map(([action]) => action);
}

// These lists are for the signed-in user's selection controls only.
async function parishContext(pool, subject) {
  const actions = available(subject);
  ensure(actions.length, 'Journey access unavailable');
  const db = await pool.getConnection();
  const query = async sql => (await db.execute(sql))[0];
  let usable = false;
  try {
    await verifySession(query);
    usable = true;
    const [parish] = await query('SELECT schema_version FROM journey_parish WHERE church_id=46');
    ensure(parish?.schema_version === 1, 'Unsupported Journey schema');
    const households = actions.includes('people.addPerson') ?
      await query("SELECT id, name FROM journey_households WHERE church_id=46 AND status='active' ORDER BY name,id") : [];
    const facilities = actions.includes('assets.create') && subject.capabilities.includes('facilities.read') ?
      await query("SELECT id, name FROM journey_facilities WHERE church_id=46 AND status='active' ORDER BY name,id") : [];
    return { userId: subject.userId, churchId: 46, actions, households, facilities };
  } finally {
    if (usable) db.release();
    else db.destroy();
  }
}

function createParishCommands({ pool, authorize }) {
  ensure(typeof authorize === 'function' && pool?.getConnection, 'A trusted authorization adapter and parish store are required');
  return async function execute(session, { action, values, operationId }, origin) {
    const capability = capabilities.get(action);
    ensure(capability && typeof operationId === 'string' && uuid.test(operationId) &&
      ['ombrain','application'].includes(origin), 'Invalid command');
    const { fields, household } = normalize(action, values);
    const hash = createHash('sha256').update(JSON.stringify([action, fields, household, origin])).digest();
    const operation = operationId.toLowerCase();
    const db = await pool.getConnection();
    let inTransaction = false;
    let usable = true;
    const query = async (sql, args = []) => (await db.execute(sql, args))[0];
    const check = async () => {
      const subject = await authorize(session, capability);
      verifyActor(subject);
      ensure(subject.allowed === true, 'Journey access unavailable');
      return subject.userId;
    };
    try {
      const actor = await check();
      usable = false;
      await verifySession(query);
      usable = true;
      await db.beginTransaction();
      inTransaction = true;
      // Serialize pilot commands for this parish, including concurrent duplicate checks.
      const [parish] = await query('SELECT schema_version FROM journey_parish WHERE church_id = 46 FOR UPDATE');
      ensure(parish?.schema_version === 1, 'Unsupported Journey schema');
      const [prior] = await query('SELECT actor_user_id,action_name,request_hash,result_id FROM journey_command_receipts WHERE church_id=46 AND operation_id=?', [operation]);
      if (prior) {
        ensure(prior.actor_user_id === actor && prior.action_name === action && hash.equals(prior.request_hash),
          'Operation already used with different inputs');
        ensure(await check() === actor, 'Account changed');
        await db.rollback();
        inTransaction = false;
        return { id: prior.result_id, replayed: true };
      }
      const id = randomUUID(), entities = [];
      async function insert(table, type, row) {
        // Only server-declared identifiers enter SQL. Every value is a bound parameter.
        const columns = Object.keys(row);
        const placeholders = columns.map(() => '?').join(',');
        await query('INSERT INTO ' + table + ' (church_id,' + columns.map(col => '`' + col + '`').join(',') +
          ') VALUES (46,' + placeholders + ')', Object.values(row));
        entities.push([type, row.id]);
      }
      if (household) {
        const matches = await query('SELECT id FROM journey_people WHERE church_id=46 AND first_name=? AND last_name=? AND (birth_date IS NULL OR ? IS NULL OR birth_date=?) LIMIT 1',
          [fields.first_name, fields.last_name, fields.birth_date, fields.birth_date]);
        ensure(!matches.length, 'Possible existing person. Review the parish directory first');
        const home = household.id || randomUUID();
        if (household.id) {
          const [available] = await query("SELECT id FROM journey_households WHERE church_id=46 AND id=? AND status='active' FOR UPDATE", [home]);
          ensure(available, 'Household is unavailable');
        } else {
          await query('INSERT INTO journey_households (church_id,id,name,address,registered_on) VALUES (46,?,?,?,CURRENT_DATE())',
            [home, household.name, fields.address]);
          entities.push(['household', home]);
        }
        await insert('journey_people','person',{ id, ...fields, household_id: home, is_anchor: household.id ? 0 : 1 });
        await query('INSERT INTO journey_membership_history (church_id,person_id,revision,status,changed_by) VALUES (46,?,1,?,?)', [id, fields.status, actor]);
      } else if (action === 'vendors.create') {
        await insert('journey_vendors','vendor',{ id, ...fields });
      } else if (action === 'facilities.create') {
        await insert('journey_facilities','facility',{ id, ...fields });
      } else {
        if (fields.facility_id) {
          const [found] = await query("SELECT id FROM journey_facilities WHERE church_id=46 AND id=? AND status='active' FOR UPDATE", [fields.facility_id]);
          ensure(found, 'Facility is unavailable');
        }
        await insert('journey_assets','asset',{ id, ...fields });
      }
      await query('INSERT INTO journey_command_receipts (church_id,operation_id,actor_user_id,action_name,request_hash,result_id) VALUES (46,?,?,?,?,?)',
        [operation, actor, action, hash, id]);
      for (const [type, entity] of entities)
        await query('INSERT INTO journey_audit (church_id,operation_id,entity_type,entity_id,revision,origin) VALUES (46,?,?,?,1,?)',
          [operation, type, entity, origin]);
      ensure(await check() === actor, 'Account changed');
      await db.commit();
      inTransaction = false;
      return { id, replayed: false };
    } catch (error) {
      if (inTransaction) {
        try { await db.rollback(); } catch { usable = false; }
      }
      if (error.code) throw Error('Save unconfirmed. Check the original command receipt before continuing.');
      throw error;
    } finally {
      if (usable) db.release();
      else db.destroy();
    }
  };
}
module.exports = { createParishCommands, parishContext, available };
