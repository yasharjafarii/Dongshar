import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/database.mjs';
import {client,register} from './support/database.mjs';

test('Linux SQLite adapter supports authentication, backup and atomic rollback',async()=>{
  const db=openDatabase(':memory:');
  try {
    const a=client(db,'linux-test');
    await register(a,'linux@example.com','آزمایش سرور');
    const result=await a('/backup');
    assert.equal(result.status,200);
    assert.equal(result.data.user.name,'آزمایش سرور');
    await assert.rejects(db.DB.batch([
      db.DB.prepare("INSERT INTO auth_limits(key,count,expires) VALUES('rollback',1,1)"),
      db.DB.prepare("INSERT INTO auth_limits(key,count,expires) VALUES('rollback',1,1)"),
    ]));
    assert.equal(await db.DB.prepare("SELECT * FROM auth_limits WHERE key='rollback'").first(),null);
    assert.ok(await db.DB.prepare("SELECT 1 FROM d1_migrations WHERE name='0009_backup_restores.sql'").first());
  }finally{db.close();}
});
