CREATE TABLE backup_restores (
  owner TEXT NOT NULL REFERENCES users(id),
  fingerprint TEXT NOT NULL,
  PRIMARY KEY(owner, fingerprint)
);
ALTER TABLE comments ADD COLUMN imported_author TEXT;
ALTER TABLE activity ADD COLUMN imported_author TEXT;
ALTER TABLE personal_activity ADD COLUMN imported_author TEXT;
