-- Optional .204 parish listener only. Execute once on om-devdb as the
-- approved view owner. Never replace an existing object automatically.
-- Return only IDs already present in the Journey permission projection.
DELIMITER //
BEGIN NOT ATOMIC
  IF LOWER(SUBSTRING_INDEX(@@hostname,'.',1)) <> 'om-devdb'
     OR BINARY COALESCE(DATABASE(),'') <> BINARY 'om_admin_dev'
     OR @@autocommit <> 1 OR @@in_transaction <> 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Expected om_admin_dev on om-devdb in a clean session';
  END IF;

  CREATE SQL SECURITY DEFINER VIEW om_admin_dev.om_journey_46_ready AS
    SELECT DISTINCT c.id AS church_id, u.id AS user_id
      FROM om_admin_dev.om_admin_effective_permissions p
      JOIN orthodoxmetrics_db_dev.churches c ON c.id=p.church_id
      JOIN orthodoxmetrics_db_dev.users u ON u.id=p.user_id
     WHERE c.id=46 AND BINARY p.product_key=BINARY 'om-journey'
       AND c.is_active=1 AND BINARY c.client_status=BINARY 'active_paid'
       -- These labels cannot redirect the connection from om_church_46_dev.
       AND BINARY c.database_name IN (BINARY 'om_church_46_dev', BINARY 'om_church_46')
       AND u.is_active=1 AND u.is_locked=0 AND BINARY u.account_status=BINARY 'active'
       AND u.must_change_password=0 AND u.invite_security_required=0
       AND (u.account_expires_at IS NULL OR u.account_expires_at>UTC_TIMESTAMP(6))
       AND (u.church_id=46 OR (u.church_id IS NULL AND BINARY u.role IN (BINARY 'admin',BINARY 'super_admin')));
END//
DELIMITER ;
