ALTER TABLE groups ADD COLUMN simplify_debts INTEGER NOT NULL DEFAULT 0
  CHECK (simplify_debts IN (0, 1));
