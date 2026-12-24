CREATE TABLE statement_links_v10 (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  owner TEXT NOT NULL REFERENCES users(id),
  scope TEXT NOT NULL CHECK(scope IN ('person','group','overview')),
  account_id TEXT REFERENCES personal_accounts(id),
  group_id TEXT REFERENCES groups(id),
  participant_id TEXT,
  person_key TEXT,
  expires INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO statement_links_v10
  (id,token_hash,owner,scope,account_id,group_id,participant_id,expires,revoked,created_at)
SELECT id,token_hash,owner,scope,account_id,group_id,participant_id,expires,revoked,created_at
FROM statement_links;
DROP TABLE statement_links;
ALTER TABLE statement_links_v10 RENAME TO statement_links;
CREATE INDEX statement_owner ON statement_links(owner,scope,account_id,group_id,participant_id);
CREATE INDEX statement_overview_owner ON statement_links(owner,person_key) WHERE scope='overview';
