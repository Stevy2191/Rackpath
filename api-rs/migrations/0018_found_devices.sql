-- Devices that scans (ping and SNMP discovery) or integrations add by
-- themselves. found_by says which; new_since is when it was added and stays
-- set until someone marks it as checked ("Looks right"), so new devices can
-- be listed and reviewed.
--
-- SQLite has no ADD COLUMN IF NOT EXISTS; sqlx records which migrations
-- have run, so these ALTERs run exactly once per database.
ALTER TABLE devices ADD COLUMN found_by TEXT CHECK (found_by IS NULL OR found_by IN ('scan', 'integration'));
ALTER TABLE devices ADD COLUMN new_since TEXT;
CREATE INDEX IF NOT EXISTS idx_devices_new ON devices (project_id, new_since);
