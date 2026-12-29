CREATE TABLE supplement_logs (
  date TEXT NOT NULL,
  supplement_key TEXT NOT NULL CHECK (supplement_key IN ('creatine', 'magnesium', 'vitamin_d3', 'omega_3')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (date, supplement_key)
);
