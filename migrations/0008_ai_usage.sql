-- Model calls per UTC day, for the site-wide daily cap. Counts only: no request, client or content data.
CREATE TABLE ai_usage (
  day TEXT PRIMARY KEY,               -- YYYY-MM-DD (UTC)
  calls INTEGER NOT NULL
);
