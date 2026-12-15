-- Property office records for Amazing Grace Home Living.
-- The API applies the same statements on startup. Run this file yourself only
-- if you want to create the table before the first request.
--
-- Use a Neon, Vercel Postgres, or Supabase connection string in DATABASE_URL.
-- On Vercel, use the pooled host. Keep this database off the public internet's
-- client apps: the browser never receives the connection string.
-- There is no Marketplace or Zillow credential in this schema.

CREATE TABLE IF NOT EXISTS pms_records (
  collection text NOT NULL,
  id text NOT NULL,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection, id)
);

CREATE INDEX IF NOT EXISTS pms_records_collection_idx ON pms_records (collection);
