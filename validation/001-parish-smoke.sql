-- Standalone Journey development pilot. Run in a fresh MariaDB client session
-- on om-devdb after 001-parish.sql with om_church_46_dev already selected.
-- All test rows are synthetic. Success and error paths discard every test write.
DELIMITER //
BEGIN NOT ATOMIC
  DECLARE v_started BOOLEAN DEFAULT FALSE;
  DECLARE v_home CHAR(36);
  DECLARE v_person CHAR(36);
  DECLARE v_operation CHAR(36);
  DECLARE v_actor INT DEFAULT 2147483647;
  DECLARE v_hash BINARY(32);
  DECLARE v_duplicate BOOLEAN DEFAULT FALSE;
  DECLARE v_orphan BOOLEAN DEFAULT FALSE;
  DECLARE v_extra_anchor BOOLEAN DEFAULT FALSE;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION, SQLWARNING
  BEGIN
    IF v_started THEN ROLLBACK; END IF;
    RESIGNAL;
  END;

  IF LOWER(SUBSTRING_INDEX(@@hostname, '.', 1)) <> 'om-devdb'
     OR BINARY COALESCE(DATABASE(), '') <> BINARY 'om_church_46_dev'
     OR @@foreign_key_checks <> 1 OR @@check_constraint_checks <> 1 OR @@unique_checks <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Expected om-devdb, om_church_46_dev and enabled integrity checks';
  END IF;
  IF @@in_transaction <> 0 OR @@autocommit <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Open a fresh client session before running the Journey smoke test';
  END IF;
  IF (SELECT COUNT(*) FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' AND ENGINE = 'InnoDB'
        AND TABLE_NAME IN ('journey_parish','journey_households','journey_people',
                           'journey_membership_history','journey_command_receipts','journey_audit')) <> 6
     OR (SELECT COUNT(*) FROM journey_parish WHERE church_id = 46 AND schema_version = 1) <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Expected Journey schema version 1 and transactional tables';
  END IF;

  SET v_home = UUID();
  SET v_person = UUID();
  SET v_operation = UUID();
  SET v_hash = UNHEX(SHA2(CONCAT('synthetic-journey-family/', v_operation), 256));

  START TRANSACTION;
  SET v_started = TRUE;
  INSERT INTO journey_households (church_id, id, name, registered_on)
    VALUES (46, v_home, CONCAT('Synthetic household ', v_home), '2000-01-01');
  INSERT INTO journey_people (church_id, id, household_id, is_anchor, first_name, last_name, status)
    VALUES (46, v_person, v_home, TRUE, 'Synthetic', 'SmokeTest', 'visitor');
  INSERT INTO journey_membership_history (church_id, person_id, revision, status, changed_by)
    VALUES (46, v_person, 1, 'visitor', v_actor);
  INSERT INTO journey_command_receipts
    (church_id, operation_id, actor_user_id, action_name, request_hash, result_id)
    VALUES (46, v_operation, v_actor, 'people.createFamily', v_hash, v_person);
  INSERT INTO journey_audit (church_id, operation_id, entity_type, entity_id, revision, origin)
    VALUES (46, v_operation, 'household', v_home, 1, 'ombrain'),
           (46, v_operation, 'person', v_person, 1, 'ombrain');

  BEGIN
    DECLARE CONTINUE HANDLER FOR 1062 SET v_extra_anchor = TRUE;
    INSERT INTO journey_people (church_id, id, household_id, is_anchor, first_name, last_name, status)
      VALUES (46, UUID(), v_home, TRUE, 'Other', 'SmokeTest', 'visitor');
  END;
  IF NOT v_extra_anchor THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Journey accepted a second household anchor';
  END IF;

  -- A command cannot acquire a second receipt, even if its result changes.
  BEGIN
    DECLARE CONTINUE HANDLER FOR 1062 SET v_duplicate = TRUE;
    INSERT INTO journey_command_receipts
      (church_id, operation_id, actor_user_id, action_name, request_hash, result_id)
      VALUES (46, v_operation, v_actor, 'people.createFamily', v_hash, v_home);
  END;
  IF NOT v_duplicate THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Journey accepted a duplicate operation ID';
  END IF;

  -- The audit row must refer to an existing command in this parish.
  BEGIN
    DECLARE CONTINUE HANDLER FOR 1452 SET v_orphan = TRUE;
    INSERT INTO journey_audit (church_id, operation_id, entity_type, entity_id, revision, origin)
      VALUES (46, UUID(), 'person', v_person, 1, 'ombrain');
  END;
  IF NOT v_orphan THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Journey accepted an audit entry without a command receipt';
  END IF;

  IF (SELECT COUNT(*)
        FROM journey_command_receipts r
        JOIN journey_people p ON p.church_id = r.church_id AND p.id = r.result_id
        JOIN journey_households h ON h.church_id = p.church_id AND h.id = p.household_id
        JOIN journey_membership_history m ON m.church_id = p.church_id AND m.person_id = p.id
          AND m.revision = p.revision AND m.status = p.status AND m.changed_by = r.actor_user_id
        JOIN journey_audit a ON a.church_id = r.church_id AND a.operation_id = r.operation_id
       WHERE r.church_id = 46 AND r.operation_id = v_operation AND r.actor_user_id = v_actor
         AND r.action_name = 'people.createFamily' AND r.request_hash = v_hash
         AND p.id = v_person AND h.id = v_home AND p.anchor_slot = 1
         AND p.directory_visible = 0 AND p.directory_contact_visible = 0
         AND p.email_consent = 0 AND p.sms_consent = 0 AND a.origin = 'ombrain'
         AND ((a.entity_type = 'person' AND a.entity_id = p.id AND a.revision = p.revision)
           OR (a.entity_type = 'household' AND a.entity_id = h.id AND a.revision = h.revision))) <> 2 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Journey family, membership, receipt or audit verification failed';
  END IF;
  ROLLBACK;
  SET v_started = FALSE;

  IF EXISTS (SELECT 1 FROM journey_audit WHERE church_id = 46 AND operation_id = v_operation)
     OR EXISTS (SELECT 1 FROM journey_command_receipts WHERE church_id = 46 AND operation_id = v_operation)
     OR EXISTS (SELECT 1 FROM journey_membership_history WHERE church_id = 46 AND person_id = v_person)
     OR EXISTS (SELECT 1 FROM journey_people WHERE church_id = 46 AND id = v_person)
     OR EXISTS (SELECT 1 FROM journey_households WHERE church_id = 46 AND id = v_home) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Journey smoke test rows survived rollback';
  END IF;
  SELECT 'PASS' AS journey_smoke, 'Family, membership, receipt and audit verified. Rollback verified.' AS outcome;
END//
DELIMITER ;
