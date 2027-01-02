'use strict';

// Standalone development API only. Keep the Vite preview completely separate.
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const database = 'om_church_46_dev';
const read = ['parish','households','people','facilities','command_receipts'].map(s => 'journey_' + s);
const write = ['households','people','facilities','command_receipts','membership_history',
  'vendors','assets','audit'].map(s => 'journey_' + s);
const tables = new Set([...read,...write]);
const messages = new Set(['wrong_application_host','credential_unavailable','invalid_configuration',
  'wrong_store','unexpected_account','tls_required','missing_tables','unexpected_schema_version','account_too_broad','account_incomplete']);
function check(ok, reason) {
  if (!ok) throw Error(reason);
}

function options(settings) {
  const { host, user, password, ca } = settings || {};
  check(['om-devdb', 'om-devdb.om.internal'].includes(host) &&
    /^[A-Za-z0-9_-]{1,80}$/.test(user || '') && typeof user === 'string' &&
    !['root','mysql','mariadb.sys'].includes(user.toLowerCase()) &&
    typeof password === 'string' && password.trim().length > 0 &&
    typeof ca === 'string' && ca.includes('-----BEGIN CERTIFICATE-----'), 'invalid_configuration');
  // Never spread arbitrary JSON into connection options. In particular, socket,
  // authentication plug-ins and alternate databases are not configurable here.
  return { host, user, password, database, port:3306, charset:'utf8mb4',
    ssl:{ca, rejectUnauthorized:true, verifyIdentity:true, minVersion:'TLSv1.2'},
    connectTimeout:5000, waitForConnections:true, connectionLimit:5, queueLimit:12,
    multipleStatements:false, flags:'-LOCAL_FILES' };
}

// Native connector supports verified zero-configuration TLS on MariaDB 11.8.
// A configured CA continues to use the explicit mysql2 verification path.
function nativeOptions(settings, expectedUser) {
  const { host, user, password } = settings || {};
  check(['om-devdb', 'om-devdb.om.internal'].includes(host) && user === expectedUser &&
    typeof password === 'string' && /^[0-9a-f]{64}$/.test(password), 'invalid_configuration');
  return { host, port:3306, user, password, database, ssl:true,
    connectTimeout:5000, acquireTimeout:8000, connectionLimit:5, minimumIdle:0,
    metaAsArray:true, bigIntAsNumber:true, checkNumberRange:true, dateStrings:true,
    multipleStatements:false, permitLocalInfile:false, trace:false };
}

function credentials(file) {
  check(file && path.isAbsolute(file), 'credential_unavailable');
  const fd = fs.openSync(file,fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const meta = fs.fstatSync(fd);
    check(meta.isFile() && meta.size <= 65536 && [0,process.getuid()].includes(meta.uid) &&
      (meta.mode & 0o037) === 0, 'credential_unavailable');
    return JSON.parse(fs.readFileSync(fd,'utf8'));
  } finally { fs.closeSync(fd); }
}

// Schema and grant metadata only. No parish rows, password hashes or account
// details are returned by this health check. Require direct table grants.
async function verifyCredentials(db, expectedAccount, readOnly) {
  const query = async sql => (await db.query(sql))[0];
  const [target] = await query('SELECT DATABASE() AS db_name, @@hostname AS host, CURRENT_ROLE() AS active_role, CURRENT_USER() AS login');
  check(target.db_name === database && target.host.toLowerCase().split('.')[0] === 'om-devdb', 'wrong_store');
  const [transport] = await query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
  check(transport?.Value, 'tls_required');
  if (expectedAccount) check(target.login === expectedAccount,'unexpected_account');
  const roles = await query('SELECT 1 FROM information_schema.APPLICABLE_ROLES LIMIT 1');
  check(!target.active_role && !roles.length, 'account_too_broad');
  const grantee = "CONCAT(QUOTE(SUBSTRING_INDEX(CURRENT_USER(),'@',1)), '@', QUOTE(SUBSTRING_INDEX(CURRENT_USER(),'@',-1)))";
  for (const view of ['USER_PRIVILEGES','SCHEMA_PRIVILEGES','COLUMN_PRIVILEGES']) {
    const rows = await query('SELECT PRIVILEGE_TYPE FROM information_schema.' + view +
      ' WHERE GRANTEE=' + grantee + " AND PRIVILEGE_TYPE <> 'USAGE' LIMIT 1");
    check(rows.length === 0, 'account_too_broad');
  }
  const grants = await query('SELECT TABLE_SCHEMA, TABLE_NAME, PRIVILEGE_TYPE, IS_GRANTABLE ' +
    'FROM information_schema.TABLE_PRIVILEGES WHERE GRANTEE=' + grantee);
  const allowed = readOnly ?
    new Set(['om_admin_dev.om_admin_effective_permissions:SELECT','om_admin_dev.om_journey_46_ready:SELECT',
      ...['settings','enabled_modules','module_schema'].map(t => database+'.journey_'+t+':SELECT')]) :
    new Set([...read.map(t => database+'.'+t+':SELECT'),...write.map(t => database+'.'+t+':INSERT')]);
  for (const row of grants) {
    check(row.IS_GRANTABLE === 'NO' &&
      allowed.delete(row.TABLE_SCHEMA+'.'+row.TABLE_NAME + ':' + row.PRIVILEGE_TYPE), 'account_too_broad');
  }
  check(!allowed.size,'account_incomplete');
}
async function verifyStore(db, expectedAccount) {
  await verifyCredentials(db,expectedAccount,false);
  const query = async sql => (await db.query(sql))[0];
  const visible = await query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND ENGINE='InnoDB'");
  check([...tables].every(name => visible.some(row=>row.TABLE_NAME === name)), 'missing_tables');
  const [parish] = await query('SELECT schema_version FROM journey_parish WHERE church_id=46');
  check(parish?.schema_version === 1,'unexpected_schema_version');
}

const openDevelopmentStore = file => openPool(file,false);
const openMembershipReader = file => openPool(file,true);
async function openPool(file,readOnly) {
  check(os.hostname().toLowerCase().split('.')[0] === 'om-devapps','wrong_application_host');
  const settings = credentials(file);
  check(settings && typeof settings.address === 'string' &&
    Object.values(os.networkInterfaces()).flat().some(iface => iface && iface.family === 'IPv4' &&
      !iface.internal && iface.address === settings.address), 'wrong_application_host');
  const user = readOnly ? 'om_journey_reader_46_dev' : 'om_journey_46_dev';
  if (readOnly) check(settings.user === user, 'unexpected_account');
  const config = settings.ca ? options(settings) : nativeOptions(settings,user);
  const source = (settings.ca ? require('mysql2/promise') : require('mariadb')).createPool(config);
  const pool = {
    async getConnection() {
      const db = await source.getConnection();
      try {
        const account = config.user + '@' + settings.address;
        if (readOnly) await verifyCredentials(db,account,true);
        else await verifyStore(db,account);
        return db;
      } catch (err) { db.destroy(); throw err; }
    },
    end: () => source.end(),
  };
  try {
    const db = await pool.getConnection();
    await db.release();
    return pool;
  } catch (err) { await pool.end(); throw err; }
}

module.exports = { openDevelopmentStore, openMembershipReader, verifyStore, options };

if (require.main === module) {
  openDevelopmentStore(process.env.JOURNEY_DB_CREDENTIAL || '/etc/om-journey/parish-db.json')
    .then(async pool => {
      await pool.end();
      console.log('PASS development database, TLS, schema version and direct table privileges. No application writes performed.');
    }).catch(error => {
      const reason = messages.has(error.message) ? error.message :
        ['ENOENT','EACCES','MODULE_NOT_FOUND','ECONNREFUSED','ENOTFOUND','ETIMEDOUT','ER_ACCESS_DENIED_ERROR',
          'ER_DBACCESS_DENIED_ERROR','ERR_TLS_CERT_ALTNAME_INVALID','CERT_HAS_EXPIRED','SELF_SIGNED_CERT_IN_CHAIN']
          .includes(error.code) ? error.code : 'connection_or_metadata_check_failed';
      console.error('Journey database is unavailable (' + reason + ').');
      process.exitCode = 1;
    });
}
