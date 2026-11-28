-- More rack kinds (two-post and four-post open frames, wall brackets) and
-- the rack's manufacturer and model.
--
-- racks.rack_type has a CHECK listing the old kinds, and SQLite can't change
-- a CHECK without rebuilding the table, so the kind moves to a new column,
-- frame_type. The API still calls it rack_type. The old column stays,
-- written with the nearest old kind, so nothing that reads it breaks.
--
-- SQLite has no ADD COLUMN IF NOT EXISTS; sqlx records which migrations
-- have run, so these ALTERs run exactly once per database.

ALTER TABLE racks ADD COLUMN frame_type TEXT NOT NULL DEFAULT 'enclosed'
    CHECK (frame_type IN ('two_post', 'four_post', 'enclosed', 'wall_mount', 'wall_bracket', 'other'));

-- An open frame was almost always a four-post rack; it can be changed.
UPDATE racks SET frame_type = CASE rack_type
    WHEN 'open_frame' THEN 'four_post'
    WHEN 'wall_mount' THEN 'wall_mount'
    WHEN 'other' THEN 'other'
    ELSE 'enclosed'
END;

ALTER TABLE racks ADD COLUMN manufacturer TEXT CHECK (manufacturer IS NULL OR length(manufacturer) <= 100);
ALTER TABLE racks ADD COLUMN model TEXT CHECK (model IS NULL OR length(model) <= 100);
