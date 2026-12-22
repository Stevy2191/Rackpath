-- Port layouts: a block of ports can keep its own first number wherever it
-- sits on the device, and a device can be mounted backwards.
--
-- SQLite has no ADD COLUMN IF NOT EXISTS; sqlx runs each migration exactly
-- once, so plain ADD COLUMN is safe here.
ALTER TABLE template_port_groups ADD COLUMN start_fixed INTEGER NOT NULL DEFAULT 0 CHECK (start_fixed IN (0, 1));
ALTER TABLE devices ADD COLUMN rack_reversed INTEGER NOT NULL DEFAULT 0 CHECK (rack_reversed IN (0, 1));
