-- OM Journey development schema inventory for MariaDB 11.8.6
-- Run locally on om-devdb (192.168.1.243) with a metadata-visible account.
-- sudo mariadb --protocol=socket --batch --raw < OM-Journey-DB-Inventory.sql
-- Reads only server identity and information_schema. No application or migration rows.
-- Missing means absent OR invisible to the current account. Other candidate schemas get anonymous labels.
-- The historical OM Platform schema is a comparison baseline, not an installation plan.
-- The standalone Journey demo has no relational contract for its parish management data.
-- Sources: om-platform/server/migrations/om-journey/V001 through V006, migrations.js,
-- and server/database/migrations/20261106_om_journey_membership_authority.sql.

SELECT @@hostname AS connected_host, VERSION() AS server_version,
       CASE WHEN LOWER(SUBSTRING_INDEX(@@hostname, '.', 1)) = 'om-devdb'
            THEN 'expected hostname' ELSE 'wrong host - schema inventory suppressed' END AS host_check;

-- Explicit checks distinguish a missing schema from a visible, empty schema.
WITH targets AS (
  SELECT 'church_template_dev' AS db_name
  UNION ALL SELECT 'om_church_46_dev'
  UNION ALL SELECT 'om_church_296_dev'
  UNION ALL SELECT 'om_church_dev'
  UNION ALL SELECT 'orthodoxmetrics_db_dev'
)
SELECT targets.db_name AS expected_schema,
       CASE WHEN s.SCHEMA_NAME IS NULL THEN 'not visible' ELSE 'visible' END AS visibility,
       COUNT(t.TABLE_NAME) AS objects_visible,
       COUNT(CASE WHEN t.TABLE_TYPE = 'BASE TABLE' THEN 1 END) AS base_tables
FROM targets
LEFT JOIN information_schema.SCHEMATA AS s ON s.SCHEMA_NAME = targets.db_name
LEFT JOIN information_schema.TABLES AS t ON t.TABLE_SCHEMA = s.SCHEMA_NAME
WHERE LOWER(SUBSTRING_INDEX(@@hostname, '.', 1)) = 'om-devdb'
GROUP BY targets.db_name, s.SCHEMA_NAME
ORDER BY targets.db_name;

-- Check EVERY visible application schema on om-devdb for the legacy oj_ prefix.
-- Related names are hints. They do not establish a database contract.
WITH scoped_dbs AS (
  SELECT s.SCHEMA_NAME AS db_name,
         CASE
           WHEN s.SCHEMA_NAME REGEXP '^om_church_([0-9]+_)?dev$'
             OR s.SCHEMA_NAME IN ('orthodoxmetrics_db_dev','church_template_dev')
             OR s.SCHEMA_NAME REGEXP '^(om_?journey|omj|oj)(_db)?_dev$'
           THEN s.SCHEMA_NAME
           ELSE CONCAT('other-', ROW_NUMBER() OVER (ORDER BY s.SCHEMA_NAME))
         END AS label,
         CASE
           WHEN s.SCHEMA_NAME = 'orthodoxmetrics_db_dev' THEN 'registry'
           WHEN s.SCHEMA_NAME = 'church_template_dev' THEN 'template'
           WHEN s.SCHEMA_NAME = 'om_church_dev' THEN 'base parish'
           WHEN s.SCHEMA_NAME REGEXP '^om_church_[0-9]+_dev$' THEN 'parish'
           WHEN s.SCHEMA_NAME REGEXP '_dev$' THEN 'other development'
           ELSE 'other Journey candidate'
         END AS db_role
  FROM information_schema.SCHEMATA AS s
  WHERE LOWER(SUBSTRING_INDEX(@@hostname, '.', 1)) = 'om-devdb'
    AND s.SCHEMA_NAME NOT IN ('information_schema', 'performance_schema', 'mysql', 'sys')
    AND (s.SCHEMA_NAME REGEXP '_dev$|^(om_?journey|omj|oj)(_.*)?$'
      OR EXISTS (
        SELECT 1 FROM information_schema.TABLES AS z
        WHERE z.TABLE_SCHEMA = s.SCHEMA_NAME
          AND LOWER(z.TABLE_NAME) REGEXP '^(oj|omj|om_?journey|journey|chms|om_chms)_'
      ))
)
SELECT s.label AS db_label, s.db_role,
       COUNT(CASE WHEN t.TABLE_TYPE = 'BASE TABLE' THEN 1 END) AS base_tables,
       COUNT(CASE WHEN LOWER(t.TABLE_NAME) REGEXP '^oj_' THEN 1 END) AS legacy_oj_objects,
       COUNT(CASE WHEN t.TABLE_TYPE = 'BASE TABLE' AND LOWER(t.TABLE_NAME) REGEXP '^oj_' THEN 1 END) AS legacy_oj_tables,
       COUNT(CASE WHEN t.TABLE_TYPE = 'BASE TABLE' AND t.TABLE_NAME IN
         ('baptism_records','marriage_records','funeral_records') THEN 1 END) AS register_tables,
       COUNT(CASE WHEN t.TABLE_TYPE = 'BASE TABLE' AND t.TABLE_NAME IN
         ('baptism_history','marriage_history','funeral_history') THEN 1 END) AS history_tables,
       COUNT(CASE WHEN t.TABLE_TYPE = 'BASE TABLE' AND LOWER(t.TABLE_NAME) REGEXP '^cemetery_' THEN 1 END) AS cemetery_tables,
       GROUP_CONCAT(CASE WHEN LOWER(t.TABLE_NAME) REGEXP
          '(^|_)(oj|omj|om_?journey|journey|chms|sacrament|baptism|marriage|funeral|people|persons|families|households|memberships?|ministries|events?|contributions?|donations?|pledges?|stewardship|vendor[s]?|expenses?|income|transactions?|inventory|assets?|facilities|maintenance|workflows?|communications?|forms?|funds?|financial|ledger|volunteers?)(_|$)'
          THEN t.TABLE_NAME END) AS related_names
FROM scoped_dbs AS s
LEFT JOIN information_schema.TABLES AS t ON t.TABLE_SCHEMA = s.db_name
GROUP BY s.label, s.db_role
ORDER BY s.db_role, s.label;

-- Records operator field coverage. The audit writer inserts 11 fields in each
-- history table. Its replay check uses church_id, request_id and source.
-- Column names, data types, widths and index presence only. Never read a UUID.
WITH parish_dbs AS (
  SELECT SCHEMA_NAME AS db_name
  FROM information_schema.SCHEMATA
  WHERE LOWER(SUBSTRING_INDEX(@@hostname, '.', 1)) = 'om-devdb'
    AND (SCHEMA_NAME REGEXP '^om_church_([0-9]+_)?dev$' OR SCHEMA_NAME = 'church_template_dev')
), registers AS (
  SELECT 'baptism' AS register_kind, 'id,church_id,birth_date,reception_date,first_name,last_name,birthplace,entry_type,sponsors,parents,clergy,notes' AS register_fields, 12 AS register_count
  UNION ALL SELECT 'marriage', 'id,church_id,mdate,fname_groom,lname_groom,parentsg,fname_bride,lname_bride,parentsb,witness,mlicense,clergy,notes', 13
  UNION ALL SELECT 'funeral', 'id,church_id,deceased_date,burial_date,name,lastname,age,clergy,burial_location,notes', 10
)
SELECT d.db_name, r.register_kind,
       COALESCE(b.ENGINE, 'not visible') AS register_engine,
       (SELECT COUNT(*) FROM information_schema.COLUMNS AS f
        WHERE f.TABLE_SCHEMA = d.db_name AND f.TABLE_NAME = b.TABLE_NAME
          AND FIND_IN_SET(f.COLUMN_NAME, r.register_fields) > 0) AS register_columns_found,
       r.register_count AS register_columns_expected,
       COALESCE(h.ENGINE, 'not visible') AS history_engine,
       (SELECT COUNT(*) FROM information_schema.COLUMNS AS f
        WHERE f.TABLE_SCHEMA = d.db_name AND f.TABLE_NAME = h.TABLE_NAME
          AND FIND_IN_SET(f.COLUMN_NAME, 'type,description,timestamp,record_id,record_data,church_id,actor_user_id,source,request_id,ip_address,diff_data') > 0) AS history_columns_of_11,
       CASE WHEN req.COLUMN_NAME IS NULL THEN 'missing'
            WHEN req.DATA_TYPE = 'uuid' THEN 'uuid'
            WHEN req.DATA_TYPE IN ('char','varchar','text','mediumtext','longtext')
              AND req.CHARACTER_MAXIMUM_LENGTH >= 36 THEN 'text fits UUID'
            ELSE 'check type/width' END AS request_id,
       CASE WHEN EXISTS (
         SELECT 1 FROM information_schema.STATISTICS AS ix
         WHERE ix.TABLE_SCHEMA = d.db_name AND ix.TABLE_NAME = h.TABLE_NAME
           AND ix.COLUMN_NAME = 'request_id'
       ) THEN 'yes' ELSE 'no' END AS request_id_in_index,
       CASE WHEN src.COLUMN_NAME IS NULL THEN 'missing'
            WHEN src.DATA_TYPE IN ('enum','set') AND LOWER(src.COLUMN_TYPE) LIKE '%''ombrain''%' THEN 'listed'
            WHEN src.DATA_TYPE IN ('char','varchar','text','mediumtext','longtext')
              AND src.CHARACTER_MAXIMUM_LENGTH >= 7 THEN 'text fits'
            ELSE 'check allowed values' END AS source_ombrain
FROM parish_dbs AS d
CROSS JOIN registers AS r
LEFT JOIN information_schema.TABLES AS b ON b.TABLE_SCHEMA = d.db_name AND b.TABLE_NAME = CONCAT(r.register_kind, '_records')
LEFT JOIN information_schema.TABLES AS h ON h.TABLE_SCHEMA = d.db_name AND h.TABLE_NAME = CONCAT(r.register_kind, '_history')
LEFT JOIN information_schema.COLUMNS AS req ON req.TABLE_SCHEMA = d.db_name AND req.TABLE_NAME = h.TABLE_NAME AND req.COLUMN_NAME = 'request_id'
LEFT JOIN information_schema.COLUMNS AS src ON src.TABLE_SCHEMA = d.db_name AND src.TABLE_NAME = h.TABLE_NAME AND src.COLUMN_NAME = 'source'
ORDER BY d.db_name, r.register_kind;

-- Operations are the 16 tables introduced by V001 through V005.
-- V006 adds five optional sample-only tables. The historical runner adds one ledger.
-- Registry columns cover user, role, parish and product lookups in the existing services.
-- Check column names, engine, primary key presence, local FK counts and canonical church key type.
-- Counts cannot prove exact constraints, complete migration history or correct application routing.
WITH scoped_dbs AS (
  SELECT s.SCHEMA_NAME AS db_name,
         CASE
           WHEN s.SCHEMA_NAME REGEXP '^om_church_([0-9]+_)?dev$'
             OR s.SCHEMA_NAME IN ('orthodoxmetrics_db_dev','church_template_dev')
             OR s.SCHEMA_NAME REGEXP '^(om_?journey|omj|oj)(_db)?_dev$'
           THEN s.SCHEMA_NAME
           ELSE CONCAT('other-', ROW_NUMBER() OVER (ORDER BY s.SCHEMA_NAME))
         END AS label,
         CASE
           WHEN s.SCHEMA_NAME = 'orthodoxmetrics_db_dev' THEN 'registry'
           WHEN s.SCHEMA_NAME = 'church_template_dev' THEN 'template'
           WHEN s.SCHEMA_NAME = 'om_church_dev' THEN 'base parish'
           WHEN s.SCHEMA_NAME REGEXP '^om_church_[0-9]+_dev$' THEN 'parish'
           WHEN s.SCHEMA_NAME REGEXP '_dev$' THEN 'other development'
           ELSE 'other Journey candidate'
         END AS db_role
  FROM information_schema.SCHEMATA AS s
  WHERE LOWER(SUBSTRING_INDEX(@@hostname, '.', 1)) = 'om-devdb'
    AND s.SCHEMA_NAME NOT IN ('information_schema', 'performance_schema', 'mysql', 'sys')
    AND (s.SCHEMA_NAME REGEXP '_dev$|^(om_?journey|omj|oj)(_.*)?$'
      OR EXISTS (
        SELECT 1 FROM information_schema.TABLES AS z
        WHERE z.TABLE_SCHEMA = s.SCHEMA_NAME
          AND LOWER(z.TABLE_NAME) REGEXP '^(oj|omj|om_?journey|journey|chms|om_chms)_'
      ))
),
expected AS (
  SELECT 'operations' AS family, 'oj_tenants' AS tbl, 'tenant_id,external_church_key,parish_name,base_currency_code,status,created_at,updated_at,row_revision' AS fields_csv, 8 AS field_count, 0 AS min_local_fks
  UNION ALL SELECT 'operations', 'oj_facilities', 'facility_id,tenant_id,facility_name,facility_type,description,address_line1,city,region,postal_code,country_code,status,created_at,updated_at,address_line2,row_revision', 15, 1
  UNION ALL SELECT 'operations', 'oj_assets', 'asset_id,tenant_id,facility_id,asset_name,inventory_code,asset_category,quantity,unit_of_measure,condition_status,lifecycle_status,purchase_date,acquisition_value,notes,created_at,updated_at,row_revision,primary_image_document_id', 17, 3
  UNION ALL SELECT 'operations', 'oj_vendors', 'vendor_id,tenant_id,vendor_name,service_category,contact_name,phone,email,website_url,status,notes,created_at,updated_at,row_revision', 13, 1
  UNION ALL SELECT 'operations', 'oj_financial_categories', 'category_id,tenant_id,category_name,direction,is_active,created_at,updated_at,row_revision', 8, 1
  UNION ALL SELECT 'operations', 'oj_maintenance_tasks', 'task_id,tenant_id,facility_id,asset_id,vendor_id,title,description,priority,status,due_date,completed_at,assigned_to_principal,created_by_principal,created_at,updated_at,row_revision,description_source_version', 17, 4
  UNION ALL SELECT 'operations', 'oj_transactions', 'transaction_id,tenant_id,category_id,facility_id,vendor_id,transaction_date,direction,amount,description,reference_number,payment_method,status,voided_at,void_reason,recorded_by_principal,created_at,updated_at,notes,row_revision', 19, 4
  UNION ALL SELECT 'operations', 'oj_documents', 'document_id,tenant_id,title,original_file_name,storage_key,mime_type,size_bytes,checksum_sha256,document_category,facility_id,asset_id,vendor_id,task_id,transaction_id,uploaded_by_principal,deleted_at,created_at,updated_at,row_revision,content_source_version', 20, 6
  UNION ALL SELECT 'operations', 'oj_command_receipts', 'tenant_id,actor_key,operation,command_key,request_sha256,response_status,result_json,created_at', 8, 1
  UNION ALL SELECT 'operations', 'oj_correction_links', 'tenant_id,original_id,replacement_id,corrected_by_principal,created_at', 5, 2
  UNION ALL SELECT 'operations', 'oj_audit_outbox', 'event_id,tenant_id,actor_principal,event_type,request_id,payload_json,occurred_at,delivered_at', 8, 1
  UNION ALL SELECT 'operations', 'oj_document_access_policy', 'tenant_id,document_id,classification_revision,access_state,audience,source_version,reviewed_checksum_sha256,policy_version,decided_by_principal,decided_at,decision_reason', 11, 2
  UNION ALL SELECT 'operations', 'oj_task_work_notes', 'note_id,tenant_id,task_id,author_principal,note_text,note_review_state,reviewed_note_sha256,operational_text,review_principal,reviewed_at,created_at', 11, 1
  UNION ALL SELECT 'operations', 'oj_task_text_reviews', 'tenant_id,task_id,source_description_sha256,source_version,operational_description,reviewed_by_principal,reviewed_at', 7, 1
  UNION ALL SELECT 'operations', 'oj_asset_images', 'tenant_id,document_id,asset_id,captured_on,captured_precision,phase,caption,alt_text,pixel_width,pixel_height', 10, 2
  UNION ALL SELECT 'operations', 'oj_image_derivatives', 'cache_key,tenant_id,document_id,source_version,source_sha256,variant,transform_version,status,lease_token,lease_until,retry_at,storage_key,output_sha256,mime_type,size_bytes', 15, 1
  UNION ALL SELECT 'guided sample', 'oj_guide_workspaces', 'tenant_id,generation,seed_revision,initial_fingerprint,preferences_json,created_at', 6, 1
  UNION ALL SELECT 'guided sample', 'oj_guide_runs', 'run_id,tenant_id,owner_principal,flow_id,generation,state_json,revision,updated_at', 8, 1
  UNION ALL SELECT 'guided sample', 'oj_guide_events', 'event_id,tenant_id,run_id,event_key,step_id,kind,actor_principal,persona,payload_json,created_at', 10, 1
  UNION ALL SELECT 'guided sample', 'oj_guide_reset_archives', 'archive_id,tenant_id,previous_generation,actor_principal,archive_json,created_at', 6, 1
  UNION ALL SELECT 'guided sample', 'oj_guide_retained_objects', 'storage_key,tenant_id,archive_id', 3, 2
  UNION ALL SELECT 'authority', 'om_journey_authority_schema', 'schema_version,checksum_sha256,applied_at', 3, 0
  UNION ALL SELECT 'authority', 'om_journey_membership_revisions', 'church_id,user_id,row_revision,updated_at', 4, 0
  UNION ALL SELECT 'authority', 'om_journey_membership_commands', 'church_id,actor_key,command_key,request_sha256,result_principal,created_at', 6, 0
  UNION ALL SELECT 'authority', 'om_journey_access_events', 'event_id,church_id,actor_principal,subject_principal,prior_json,current_json,request_id,occurred_at', 8, 0
  UNION ALL SELECT 'ledger', 'oj_schema_migrations', 'migration_name,checksum_sha256,applied_steps,completed_at', 4, 0
  UNION ALL SELECT 'registry', 'churches', 'id,name,database_name,is_active,client_status', 5, 0
  UNION ALL SELECT 'registry', 'users', 'id,church_id,role,is_active,is_locked,account_status,must_change_password,force_password_change,account_expires_at,display_name,email', 11, 0
  UNION ALL SELECT 'registry', 'roles', 'id,name', 2, 0
  UNION ALL SELECT 'registry', 'user_roles', 'user_id,role_id,church_id', 3, 0
  UNION ALL SELECT 'registry', 'om_products', 'id,product_key', 2, 0
  UNION ALL SELECT 'registry', 'om_church_products', 'product_id,church_id', 2, 0
),
observed AS (
  SELECT s.label, s.db_role, e.family, e.tbl,
         CASE WHEN t.TABLE_NAME IS NULL THEN 'not visible'
              WHEN t.TABLE_TYPE <> 'BASE TABLE' THEN 'not base table'
              WHEN COALESCE(t.ENGINE, '') <> 'InnoDB' THEN 'check storage engine'
              WHEN NOT EXISTS (
                SELECT 1 FROM information_schema.STATISTICS AS k
                WHERE k.TABLE_SCHEMA = s.db_name AND k.TABLE_NAME = e.tbl AND k.INDEX_NAME = 'PRIMARY'
              ) THEN 'check primary key'
              WHEN e.field_count <> (
                SELECT COUNT(*) FROM information_schema.COLUMNS AS c
                WHERE c.TABLE_SCHEMA = s.db_name AND c.TABLE_NAME = e.tbl
                  AND FIND_IN_SET(c.COLUMN_NAME, e.fields_csv) > 0
              ) THEN 'check columns'
              WHEN e.tbl = 'oj_tenants' AND NOT EXISTS (
                SELECT 1 FROM information_schema.COLUMNS AS c
                WHERE c.TABLE_SCHEMA = s.db_name AND c.TABLE_NAME = e.tbl
                  AND c.COLUMN_NAME = 'external_church_key' AND c.DATA_TYPE = 'varbinary'
                  AND c.CHARACTER_MAXIMUM_LENGTH = 128 AND c.IS_NULLABLE = 'NO'
              ) THEN 'check V003 identity'
              WHEN e.min_local_fks > (
                SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS AS f
                WHERE f.CONSTRAINT_SCHEMA = s.db_name AND f.TABLE_NAME = e.tbl
                  AND f.UNIQUE_CONSTRAINT_SCHEMA = s.db_name
              ) THEN 'check foreign keys'
              ELSE 'shape matched' END AS finding
  FROM scoped_dbs AS s
  JOIN expected AS e ON
    (s.db_role = 'registry' AND e.family IN ('registry', 'authority'))
    OR e.family IN ('operations', 'ledger', 'guided sample')
  LEFT JOIN information_schema.TABLES AS t ON t.TABLE_SCHEMA = s.db_name AND t.TABLE_NAME = e.tbl
)
SELECT label AS db_label, family AS comparison_group, COUNT(*) AS comparison_tables,
       COUNT(CASE WHEN finding = 'shape matched' THEN 1 END) AS shape_matches,
       COUNT(CASE WHEN finding = 'not visible' THEN 1 END) AS not_visible,
       CASE WHEN COUNT(CASE WHEN finding = 'not visible' THEN 1 END) = COUNT(*) THEN 'entire group not visible'
            ELSE GROUP_CONCAT(CASE WHEN finding <> 'shape matched' THEN CONCAT(tbl, ' (', finding, ')') END)
       END AS review
FROM observed
GROUP BY label, family
ORDER BY label, family;
