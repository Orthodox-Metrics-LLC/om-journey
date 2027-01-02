-- Optional .204 parish listener only. Execute once on om-devdb as the
-- approved view owner. Never replace an existing object automatically.
-- The reader sees only the ID of this eligible development parish.
CREATE SQL SECURITY DEFINER VIEW om_admin_dev.om_journey_46_ready AS
  SELECT c.id AS church_id
    FROM orthodoxmetrics_db_dev.churches c
   WHERE c.id = 46
     AND c.is_active = 1
     AND BINARY c.client_status = BINARY 'active_paid'
     AND BINARY c.database_name = BINARY 'om_church_46_dev';
