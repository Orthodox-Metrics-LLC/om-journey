-- First standalone Journey migration, development pilot only.
-- Execute on om-devdb using the local MariaDB client with om_church_46_dev selected.
-- All DDL is additive. MariaDB commits DDL individually. A partial install stops on rerun.
DELIMITER //
BEGIN NOT ATOMIC
  DECLARE existing_count INT DEFAULT 0;
  DECLARE acquired INT DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    IF acquired = 1 THEN DO RELEASE_LOCK('journey.dev.46.bootstrap'); END IF;
    RESIGNAL;
  END;

  IF LOWER(SUBSTRING_INDEX(@@hostname, '.', 1)) <> 'om-devdb'
     OR BINARY COALESCE(DATABASE(), '') <> BINARY 'om_church_46_dev'
     OR @@foreign_key_checks <> 1 OR @@check_constraint_checks <> 1 OR @@unique_checks <> 1
     OR @@autocommit <> 1 OR @@in_transaction <> 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Journey requires om-devdb, om_church_46_dev and enabled integrity checks';
  END IF;

  SET acquired = GET_LOCK('journey.dev.46.bootstrap', 5);
  IF COALESCE(acquired, 0) <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Another Journey migration is active';
  END IF;

  IF (SELECT COUNT(*) FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
        AND TABLE_NAME IN ('baptism_records','marriage_records','funeral_records')) <> 3 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Expected the parish 46 development register set';
  END IF;
  SELECT COUNT(*) INTO existing_count FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME REGEXP '^(oj_|omj_|om_journey_|journey_|chms_)';
  IF existing_count <> 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Journey objects already present. Inspect existing or partial migrations before continuing';
  END IF;

  CREATE TABLE journey_parish (
    church_id INT NOT NULL PRIMARY KEY,
    schema_version INT UNSIGNED NOT NULL,
    applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT j_parish_dev CHECK (church_id = 46),
    CONSTRAINT j_parish_version CHECK (schema_version > 0)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE journey_households (
    church_id INT NOT NULL,
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    name VARCHAR(160) NOT NULL,
    address VARCHAR(512) NULL,
    status ENUM('active','inactive') NOT NULL DEFAULT 'active',
    registered_on DATE NOT NULL,
    revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (church_id, id),
    KEY j_household_lookup (church_id, name),
    CONSTRAINT j_household_church FOREIGN KEY (church_id) REFERENCES journey_parish(church_id),
    CONSTRAINT j_household_name CHECK (CHAR_LENGTH(TRIM(name)) > 0)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE journey_people (
    church_id INT NOT NULL,
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    household_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    is_anchor BOOLEAN NOT NULL DEFAULT FALSE,
    anchor_household CHAR(36) CHARACTER SET ascii COLLATE ascii_bin
      AS (IF(is_anchor, household_id, NULL)) PERSISTENT,
    first_name VARCHAR(160) NOT NULL,
    last_name VARCHAR(160) NOT NULL,
    ecclesiastical_name VARCHAR(160) NULL,
    baptismal_name VARCHAR(160) NULL,
    birth_date DATE NULL,
    deceased_date DATE NULL,
    transfer_parish VARCHAR(255) NULL,
    status ENUM('active','visitor','catechumen','inactive','transferred','deceased') NOT NULL,
    email VARCHAR(254) NULL,
    phone VARCHAR(64) NULL,
    address VARCHAR(512) NULL,
    directory_visible BOOLEAN NOT NULL DEFAULT FALSE,
    directory_contact_visible BOOLEAN NOT NULL DEFAULT FALSE,
    email_consent BOOLEAN NOT NULL DEFAULT FALSE,
    sms_consent BOOLEAN NOT NULL DEFAULT FALSE,
    revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (church_id, id),
    UNIQUE KEY j_anchor (church_id, anchor_household),
    KEY j_person_lookup (church_id, last_name, first_name, birth_date),
    CONSTRAINT j_person_home FOREIGN KEY (church_id, household_id) REFERENCES journey_households(church_id,id),
    CONSTRAINT j_person_names CHECK (CHAR_LENGTH(TRIM(first_name)) > 0 AND CHAR_LENGTH(TRIM(last_name)) > 0),
    CONSTRAINT j_person_dates CHECK (deceased_date IS NULL OR birth_date IS NULL OR deceased_date >= birth_date),
    CONSTRAINT j_person_flags CHECK (is_anchor IN (0,1) AND directory_visible IN (0,1)
      AND directory_contact_visible IN (0,1) AND email_consent IN (0,1) AND sms_consent IN (0,1)
      AND directory_contact_visible <= directory_visible)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE journey_relationships (
    church_id INT NOT NULL,
    from_person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    to_person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    kind ENUM('spouse','child','guardian','extended_family','godparent','godchild','sponsor') NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (church_id, from_person_id, to_person_id, kind),
    CONSTRAINT j_rel_from FOREIGN KEY (church_id, from_person_id) REFERENCES journey_people(church_id,id),
    CONSTRAINT j_rel_to FOREIGN KEY (church_id, to_person_id) REFERENCES journey_people(church_id,id),
    CONSTRAINT j_rel_distinct CHECK (from_person_id <> to_person_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE journey_membership_history (
    church_id INT NOT NULL,
    person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    revision BIGINT UNSIGNED NOT NULL,
    status ENUM('active','visitor','catechumen','inactive','transferred','deceased') NOT NULL,
    changed_by INT NOT NULL,
    changed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (church_id, person_id, revision),
    CONSTRAINT j_membership_person FOREIGN KEY (church_id, person_id) REFERENCES journey_people(church_id,id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE journey_command_receipts (
    church_id INT NOT NULL,
    operation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    actor_user_id INT NOT NULL,
    action_name VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_hash BINARY(32) NOT NULL,
    result_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (church_id, operation_id),
    CONSTRAINT j_receipt_actor CHECK (actor_user_id > 0),
    CONSTRAINT j_receipt_church FOREIGN KEY (church_id) REFERENCES journey_parish(church_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE journey_audit (
    church_id INT NOT NULL,
    operation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    entity_type VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    entity_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    revision BIGINT UNSIGNED NOT NULL,
    origin ENUM('application','ombrain') NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (church_id, operation_id, entity_type, entity_id),
    KEY j_audit_record (church_id, entity_type, entity_id, revision),
    CONSTRAINT j_audit_receipt FOREIGN KEY (church_id, operation_id) REFERENCES journey_command_receipts(church_id,operation_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE journey_vendors (
    church_id INT NOT NULL,
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    name VARCHAR(160) NOT NULL,
    service_category VARCHAR(128) NULL,
    contact_name VARCHAR(160) NULL,
    email VARCHAR(254) NULL,
    phone VARCHAR(64) NULL,
    website_url VARCHAR(1024) NULL,
    notes TEXT NULL,
    status ENUM('active','inactive') NOT NULL DEFAULT 'active',
    revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (church_id, id),
    KEY j_vendor_lookup (church_id, name),
    CONSTRAINT j_vendor_church FOREIGN KEY (church_id) REFERENCES journey_parish(church_id),
    CONSTRAINT j_vendor_name CHECK (CHAR_LENGTH(TRIM(name)) > 0)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE journey_facilities (
    church_id INT NOT NULL,
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    name VARCHAR(160) NOT NULL,
    facility_type VARCHAR(100) NOT NULL,
    description TEXT NULL,
    address VARCHAR(512) NULL,
    status ENUM('active','inactive') NOT NULL DEFAULT 'active',
    revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (church_id, id),
    KEY j_facility_lookup (church_id, name),
    CONSTRAINT j_facility_church FOREIGN KEY (church_id) REFERENCES journey_parish(church_id),
    CONSTRAINT j_facility_name CHECK (CHAR_LENGTH(TRIM(name)) > 0)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE journey_assets (
    church_id INT NOT NULL,
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    name VARCHAR(160) NOT NULL,
    inventory_code VARCHAR(100) NULL,
    facility_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    category VARCHAR(128) NOT NULL,
    quantity DECIMAL(15,4) NOT NULL,
    unit_of_measure VARCHAR(64) NOT NULL,
    condition_status ENUM('good','fair','poor','needs_repair') NOT NULL,
    status ENUM('active','retired','disposed') NOT NULL DEFAULT 'active',
    purchase_date DATE NULL,
    acquisition_cents BIGINT UNSIGNED NULL,
    notes TEXT NULL,
    revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (church_id, id),
    UNIQUE KEY j_inventory (church_id, inventory_code),
    CONSTRAINT j_asset_church FOREIGN KEY (church_id) REFERENCES journey_parish(church_id),
    CONSTRAINT j_asset_facility FOREIGN KEY (church_id, facility_id) REFERENCES journey_facilities(church_id,id),
    CONSTRAINT j_asset_quantity CHECK (quantity > 0),
    CONSTRAINT j_asset_name CHECK (CHAR_LENGTH(TRIM(name)) > 0)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  -- The marker is last. No parish records, user roles, grants or samples are seeded.
  INSERT INTO journey_parish (church_id, schema_version) VALUES (46, 1);
  DO RELEASE_LOCK('journey.dev.46.bootstrap');
  SELECT DATABASE() AS db_name, 46 AS church_id, 1 AS journey_schema_version;
END//
DELIMITER ;
