import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

export function openDatabase(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  const exists = name => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
  if (exists('users') && !exists('d1_migrations')) {
    db.close();
    throw Error('Existing database has no migration history; verify the import before starting.');
  }
  db.exec('CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  const dir = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort()) {
    if (db.prepare('SELECT 1 FROM d1_migrations WHERE name=?').get(file)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(readFileSync(new URL(file, dir), 'utf8'));
      db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(file);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); db.close(); throw error; }
  }
  class Query {
    constructor(sql, args=[]) { this.sql=sql; this.args=args; }
    bind(...args) { return new Query(this.sql,args); }
    first() { return Promise.resolve(db.prepare(this.sql).get(...this.args) || null); }
    all() { return Promise.resolve({results:db.prepare(this.sql).all(...this.args)}); }
    execute() {
      const query=db.prepare(this.sql);
      if (query.columns().length) return {results:query.all(...this.args),success:true};
      const result=query.run(...this.args);
      return {results:[],success:true,meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}};
    }
    run() { return Promise.resolve(this.execute()); }
  }
  return {close:()=>db.close(), DB:{
    prepare:sql=>new Query(sql),
    async batch(queries) {
      db.exec('BEGIN IMMEDIATE');
      try {
        // No await inside the transaction: another request cannot interleave writes.
        const result=queries.map(q=>q.execute());
        db.exec('COMMIT'); return result;
      } catch(error) { db.exec('ROLLBACK'); throw error; }
    },
  }};
}
