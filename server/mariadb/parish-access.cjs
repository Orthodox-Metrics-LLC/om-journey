'use strict';

// A parish-only proxy uses its own trusted hostname. Host-only cookies
// are shared across ports, so changing the staff listener port is insufficient.
function isParishOrigin(appOrigin, configuredOrigin) {
  try {
    const site = new URL(configuredOrigin);
    return site.protocol === 'https:' && site.origin === configuredOrigin && appOrigin === configuredOrigin &&
      !site.hostname.endsWith('.') && !['om-devapps.om.internal','192.168.1.204'].includes(site.hostname);
  } catch { return false; }
}

// Both pilot authorities return the same allowlisted subject. Neither derives
// privileges from a browser-supplied user, a role name or the demo role picker.
const rules = {
  'people.manage': ['membership', 'Membership/View', 'Membership/Create'],
  'vendors.create': ['vendors', 'Vendors/Create'],
  'facilities.create': ['facilities', 'Facilities/Create'],
  'facilities.read': ['facilities', 'Facilities/View'],
  'assets.create': ['assets', 'Assets/Create'],
};

function settingsFor(value) {
  if (!value || typeof value.organizationName !== 'string' || !value.organizationName.trim() ||
      value.organizationName.length > 160 || !['USD','CAD','EUR','GBP','AUD'].includes(value.currency) ||
      typeof value.fiscalYearStart !== 'string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(value.fiscalYearStart) ||
      !Number.isFinite(Date.parse(value.fiscalYearStart)) ||
      new Date(value.fiscalYearStart).toISOString().slice(0,10) !== value.fiscalYearStart ||
      !Number.isSafeInteger(value.revision) || value.revision < 1) return null;
  const {organizationName, fiscalYearStart, currency, revision} = value;
  return {organizationName, fiscalYearStart, currency, revision};
}

const actor = v => Number.isSafeInteger(v) && v > 0 && v <= 2147483647;
function membership(userId, capabilities, rawSettings) {
  const settings = settingsFor(rawSettings);
  if (!actor(userId) || !settings || !Array.isArray(capabilities)) return null;
  const known = Object.keys(rules).filter(k => capabilities.includes(k));
  if (!known.some(k => k !== 'facilities.read')) return null;
  return {userId, churchId:46, active:true, environment:'development', capabilities:known, settings};
}

// OM Admin's development view resolves current account, organization, approval,
// entitlement, role and explicit restrictions. Fetch settings and permissions
// in one statement. The caller still checks OM identity + the OMAI product API.
function createMembershipFor(reader) {
  const requirements = Object.values(rules).flatMap(([key,...ids]) =>
    ids.map(permission => [key,'OM Journey/' + permission]));
  return async (userId, churchId) => {
    if (!actor(userId) || churchId !== 46) return null;
    const db = await reader.getConnection();
    try {
      const [rows] = await db.execute(`
        SELECT p.permission_key, m.module_key, s.organization_name AS organizationName,
               DATE_FORMAT(s.fiscal_year_start,'%Y-%m-%d') AS fiscalYearStart,
               s.currency, s.revision
          FROM om_admin_dev.om_admin_effective_permissions p
          JOIN om_admin_dev.om_journey_46_ready r ON r.church_id=p.church_id AND r.user_id=p.user_id
          JOIN journey_enabled_modules m ON m.church_id=p.church_id
          JOIN journey_settings s ON s.church_id=p.church_id
          JOIN journey_module_schema v ON v.church_id=p.church_id AND v.module_version=2
         WHERE p.user_id=? AND p.church_id=46 AND BINARY p.product_key=BINARY 'om-journey'
           AND (BINARY m.module_key,BINARY p.permission_key) IN (${requirements.map(() => '(BINARY ?,BINARY ?)').join(',')})`,
        [userId,...requirements.flat()]);
      const granted = Object.keys(rules).filter(capability => {
        const [key,...ids] = rules[capability];
        return ids.every(id=>rows.some(row=>row.module_key===key && row.permission_key==='OM Journey/'+id));
      });
      return membership(userId, granted, rows[0]);
    } finally { await db.release(); }
  };
}

// Explicit OM Admin staff pilot only. This is never a fallback for the
// parish identity provider. Forward exactly one session cookie to the local
// development console through its trusted HTTPS endpoint.
function createStaffLookup({origin,request=fetch}) {
  if (!['https://om-devapps.om.internal','https://192.168.1.204'].includes(origin))
    throw Error('Expected the HTTPS development application origin');
  return async req => {
    try {
      const cookies = (req.headers.cookie || '').split(';').map(s=>s.trim())
        .filter(s=>s.startsWith('om_admin_session='));
      if (cookies.length !== 1 || !/^om_admin_session=[0-9a-f]{64}$/.test(cookies[0])) return null;
      const response = await request(origin+'/api/admin/journey/session', {
        method:'GET', redirect:'error', cache:'no-store', credentials:'omit',
        signal:AbortSignal.timeout(5000), headers:{Accept:'application/json',Cookie:cookies[0]}
      });
      if (response.status !== 200 || response.redirected) return null;
      const body = await response.json();
      if (body?.ok!==true || body.churchId!==46 || body.environment!=='development' || body.active!==true) return null;
      const member = membership(body.userId, body.capabilities, body.settings);
      return member && {...member, entitled:true, verified:true};
    } catch { return null; }
  };
}

module.exports = {createMembershipFor, createStaffLookup, settingsFor, isParishOrigin};
