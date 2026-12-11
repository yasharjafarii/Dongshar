import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

function migrate(db) {
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?");
  const legacy = !!exists.get("_migrations") && !exists.get("d1_migrations");
  if (!legacy && exists.get("users") && !exists.get("d1_migrations"))
    throw Error("Existing database has no migration history; verify the import before starting.");
  if (!legacy)
    db.exec("CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  const applied = db.prepare(`SELECT 1 FROM ${legacy ? "_migrations" : "d1_migrations"} WHERE name=?`);
  const record = db.prepare(legacy
    ? "INSERT INTO _migrations(name,applied_at) VALUES(?,unixepoch()*1000)"
    : "INSERT INTO d1_migrations(name) VALUES(?)");
  const dir = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) {
    db.exec("BEGIN IMMEDIATE");
    try {
      if (!applied.get(name)) {
        db.exec(readFileSync(new URL(name, dir), "utf8"));
        record.run(name);
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

export function openDatabase(file) {
  mkdirSync(dirname(resolve(file)), {recursive:true, mode:0o700});
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;");
    migrate(db);
  } catch (error) {
    db.close();
    throw error;
  }
  class Query {
    constructor(sql, args = []) { this.sql = sql; this.args = args; }
    bind(...args) { return new Query(this.sql, args); }
    async first() { return db.prepare(this.sql).get(...this.args) ?? null; }
    async all() { return {results: db.prepare(this.sql).all(...this.args)}; }
    execute() {
      const query = db.prepare(this.sql);
      if (query.columns().length) return {results:query.all(...this.args), success:true};
      const r = query.run(...this.args);
      return {results:[], success:true, meta:{changes:Number(r.changes), last_row_id:Number(r.lastInsertRowid)}};
    }
    async run() { return this.execute(); }
  }
  const DB = {
    prepare: sql => new Query(sql),
    async batch(queries) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const results = queries.map(query => query.execute());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return {DB, env:{DB}, db, close:() => db.close()};
}
