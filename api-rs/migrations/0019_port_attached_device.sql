-- The end device a port connects to: a switch port to the laptop, access
-- point or camera at the other end (often through patch panels and wall
-- jacks that don't need to be documented). The device can be anywhere at
-- the site, in a rack or not. Full cabling between ports still works as
-- before; this is the quick way to say "port 15 goes to pve1".
--
-- SQLite has no ADD COLUMN IF NOT EXISTS; sqlx records which migrations
-- have run, so this ALTER runs exactly once per database.
ALTER TABLE ports ADD COLUMN attached_device_id INTEGER REFERENCES devices (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_ports_attached_device ON ports (attached_device_id);
