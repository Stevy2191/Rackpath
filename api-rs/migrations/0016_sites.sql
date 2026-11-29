-- Sites: a project holds sites (a home, an office, the fairgrounds); a site
-- holds buildings (locations) and devices. A device belongs to a site
-- whether or not it is in a rack: devices in a building take the building's
-- site, devices that aren't in any building keep their own (devices.site_id).
--
-- ip_block is the site's address block, e.g. 10.10.0.0/16 (optional).
--
-- SQLite has no ADD COLUMN IF NOT EXISTS; sqlx records which migrations
-- have run, so the ALTERs below run exactly once per database.

CREATE TABLE IF NOT EXISTS sites (
    id          INTEGER PRIMARY KEY,
    project_id  INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    code        TEXT    NOT NULL
                CHECK (length(code) BETWEEN 1 AND 16 AND code NOT GLOB '*[^A-Z0-9._-]*'),
    name        TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    ip_block    TEXT    CHECK (ip_block IS NULL OR length(ip_block) <= 64),
    address     TEXT    CHECK (address IS NULL OR length(address) <= 255),
    notes       TEXT,
    created_at  TEXT    NOT NULL,
    updated_at  TEXT    NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sites_code ON sites (project_id, code);
CREATE INDEX IF NOT EXISTS idx_sites_project ON sites (project_id);

ALTER TABLE locations ADD COLUMN site_id INTEGER REFERENCES sites (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_locations_site ON locations (site_id);

ALTER TABLE devices ADD COLUMN site_id INTEGER REFERENCES sites (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_devices_site ON devices (site_id);

-- Existing data. Each distinct site label on a location becomes a site
-- (codes SITE01, SITE02… in label order; names are what people see).
INSERT INTO sites (project_id, code, name, created_at, updated_at)
SELECT project_id,
       'SITE' || printf('%02d', ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY site COLLATE NOCASE)),
       site,
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM (SELECT DISTINCT project_id, site FROM locations WHERE site IS NOT NULL);

-- Buildings without a label, and devices that aren't in any building, go
-- to a site named after the project (code MAIN).
INSERT INTO sites (project_id, code, name, created_at, updated_at)
SELECT p.id, 'MAIN', substr(p.name, 1, 100),
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM projects p
WHERE EXISTS (SELECT 1 FROM locations l WHERE l.project_id = p.id AND l.site IS NULL)
   OR EXISTS (SELECT 1 FROM devices d WHERE d.project_id = p.id
              AND d.room_id IS NULL AND d.rack_id IS NULL AND d.parent_device_id IS NULL);

UPDATE locations SET site_id = (
    SELECT s.id FROM sites s
    WHERE s.project_id = locations.project_id
      AND ((locations.site IS NOT NULL AND s.code GLOB 'SITE[0-9]*' AND s.name = locations.site)
        OR (locations.site IS NULL AND s.code = 'MAIN'))
);

-- Devices take the site of the building they're in; the rest go to MAIN.
UPDATE devices SET site_id = COALESCE(
    (SELECT l.site_id FROM search_entries se JOIN locations l ON l.id = se.location_id
     WHERE se.kind = 'device' AND se.ref_id = devices.id),
    (SELECT s.id FROM sites s WHERE s.project_id = devices.project_id AND s.code = 'MAIN')
);
