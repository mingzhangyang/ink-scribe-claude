-- Model calls per client within one UTC day, for the per-client daily cap. The hash covers the date, so rows of
-- different days (and published notes) cannot be linked. The daily cleanup deletes every earlier day.
CREATE TABLE ai_client_usage (
  day TEXT NOT NULL,                  -- YYYY-MM-DD (UTC)
  client_hash TEXT NOT NULL,
  calls INTEGER NOT NULL,
  PRIMARY KEY (day, client_hash)
);
