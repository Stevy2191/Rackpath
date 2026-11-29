-- Buildings carry their site's name as display text (locations.site, kept
-- in step with site_id). 0016 linked buildings that had no site label to
-- the project's MAIN site without filling the text in; this does.
UPDATE locations SET site = (SELECT s.name FROM sites s WHERE s.id = locations.site_id)
WHERE site_id IS NOT NULL;
