-- Devices on a shelf (tray) keep a left-to-right order, so a rack drawing
-- can show them side by side as they sit. NULL: after the numbered ones.
--
-- SQLite has no ADD COLUMN IF NOT EXISTS; sqlx records which migrations
-- have run, so this ALTER runs exactly once per database.

ALTER TABLE devices ADD COLUMN tray_position INTEGER
    CHECK (tray_position IS NULL OR tray_position BETWEEN 1 AND 99);

-- Devices already on shelves get positions in code order.
UPDATE devices SET tray_position = (
    SELECT COUNT(*) FROM devices o
    WHERE o.parent_device_id = devices.parent_device_id AND o.code <= devices.code
)
WHERE parent_device_id IS NOT NULL;
