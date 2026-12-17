-- run once on an existing mysql database
ALTER TABLE boards ADD COLUMN public_slug VARCHAR(80) UNIQUE;
