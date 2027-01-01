import test from "node:test";
import assert from "node:assert/strict";
import { environment, client, register } from "./support/database.mjs";

test("Full account backup includes history and receipts, isolates private books and excludes credentials", async () => {
  const env = environment(),
    a = client(env, "backup-a"),
    b = client(env, "backup-b");
  const ua = await register(a, "a@example.com", "الف"),
    ub = await register(b, "b@example.com", "ب");
  const insert = (table, data) =>
    env.db
      .prepare(
        `INSERT INTO ${table} (${Object.keys(data).join(",")}) VALUES (${Object.keys(
          data,
        )
          .map(() => "?")
          .join(",")})`,
      )
      .run(...Object.values(data));
  for (const [id, owner] of [
    ["g", ua.id],
    ["private-g", ub.id],
  ]) {
    insert("groups", {
      id,
      name: id,
      owner,
      invite: "secret-invite-" + id,
      archived: 1,
    });
    insert("members", { group_id: id, user_id: owner });
    insert("expenses", {
      id: "e-" + id,
      group_id: id,
      creator: owner,
      title: id,
      amount: 200,
      currency: "IRT",
      date: "2026-12-08",
      category: "food",
      mode: "equal",
      allocations: "[]",
      payers: "[]",
      receipt: "data:image/png;base64,AAAA",
      deleted: 1,
    });
    insert("comments", {
      id: "c-" + id,
      expense_id: "e-" + id,
      user_id: owner,
      body: "نظر",
    });
  }
  for (const [id, owner, peer] of [
    ["own", ua.id, null],
    ["shared", ub.id, ua.id],
    ["private", ub.id, null],
  ]) {
    insert("personal_accounts", {
      id,
      owner,
      peer_user_id: peer,
      name: "nickname-" + id,
      personal_note: "note-" + id,
      invite: "secret-" + id,
      archived: 1,
    });
    insert("personal_entries", {
      id: "p-" + id,
      account_id: id,
      creator: owner,
      kind: "payment",
      title: id,
      amount: 200,
      currency: "IRT",
      payer: "owner",
      owner_share: 0,
      owner_delta: 200,
      date: "2026-12-08",
    });
  }
  insert("settlement_batches", {
    id: "batch",
    owner: ua.id,
    person: "contact:own",
    guard: 1,
  });
  insert("batch_payments", {
    payment_id: "p-own",
    batch_id: "batch",
    scope: "person",
  });
  insert("bulk_item_closures", {
    item_key: "key",
    batch_id: "batch",
    scope: "person",
    source_id: "p-own",
  });
  insert("item_settlements", {
    source_key: "item",
    scope: "person",
    source_id: "p-own",
    payment_id: "p-shared",
    creator: ua.id,
  });
  assert.equal((await client(env, "anonymous")("/backup")).status, 401);
  const result = await a("/backup");
  assert.equal(result.status, 200);
  const { data } = result.data;
  assert.deepEqual(
    data.groups.map((x) => x.id),
    ["g"],
  );
  assert.equal(data.expenses[0].receipt, "data:image/png;base64,AAAA");
  assert.equal(data.expenses[0].deleted, 1);
  assert.equal(data.comments.length, 1);
  assert.deepEqual(data.personal_accounts.map((x) => x.id).sort(), [
    "own",
    "shared",
  ]);
  assert.equal(
    data.personal_accounts.find((x) => x.id === "own").personal_note,
    "note-own",
  );
  assert.equal(
    data.personal_accounts.find((x) => x.id === "shared").personal_note,
    "",
  );
  assert.equal(data.personal_accounts.find((x) => x.id === "shared").name, "ب");
  assert.equal(data.personal_entries.length, 2);
  assert.equal(data.item_settlements.length, 1);
  assert.equal(data.bulk_item_closures.length, 1);
  assert.equal(data.settlement_batches.length, 1);
  const text = JSON.stringify(result.data);
  for (const secret of [
    "secret-invite",
    "secret-own",
    "note-shared",
    "nickname-shared",
    "private-g",
    "password",
    "recovery",
    "token_hash",
    "sessions",
  ])
    assert.equal(text.includes(secret), false, secret);
  env.db.prepare("DELETE FROM members WHERE group_id=?").run("g");
  assert.equal((await a("/backup")).data.data.expenses.length, 0);
  env.db.close();
});

test("Empty account exports valid empty collections", async () => {
  const env = environment(),
    a = client(env, "empty-backup");
  await register(a, "empty@example.com", "تازه");
  const response = await a("/backup");
  assert.equal(response.status, 200);
  for (const rows of Object.values(response.data.data))
    assert.deepEqual(rows, []);
  env.db.close();
});

test("Transfer clones books, carries item settlements and receipts, and is atomic and retryable", async () => {
  const env = environment(),
    a = client(env, "source"),
    b = client(env, "destination");
  const host = await register(a, "transfer-a@example.com", "مبدأ");
  await register(b, "transfer-b@example.com", "مقصد");
  const book = (
    await a("/people", "POST", {
      requestId: crypto.randomUUID(),
      name: "سارا",
      currency: "IRT",
    })
  ).data.id;
  const g = (await a("/groups", "POST", { name: "سفر", currency: "IRT" })).data
    .id;
  const guest = (await a(`/groups/${g}/members`, "POST", { account_id: book }))
    .data.id;
  await a("/groups/" + g, "PUT", { name: "سفر", archived: false, simplify_debts: true });
  const expense = await a(`/groups/${g}/expenses`, "POST", {
    title: "شام",
    amount: 200,
    currency: "IRT",
    date: "2026-10-02",
    category: "food",
    mode: "equal",
    entries: [
      { id: host.id, value: 1 },
      { id: guest, value: 1 },
    ],
    payers: [{ id: host.id, value: 200 }],
    receipt: "data:image/png;base64,AAAA",
    cadence: "weekly",
  });
  assert.equal(expense.status, 200);
  const person = "contact:" + book,
    item = (await a("/items?person=" + person)).data.items[0];
  assert.equal(
    (
      await a("/items/settle", "POST", {
        person,
        item: item.key,
        version: item.version,
        date: "2026-10-03",
      })
    ).status,
    200,
  );
  const file = (await a("/backup")).data;
  const existing = (
    await b("/groups", "POST", { name: "قبلی", currency: "IRT" })
  ).data.id;
  const broken = structuredClone(file);
  broken.data.settlements[0].sender = existing;
  assert.equal((await b("/backup/restore", "POST", broken)).status, 400);
  assert.equal((await b("/backup")).data.data.groups.length, 1);
  assert.equal(
    (await client(env, "anonymous")("/backup/restore", "POST", file)).status,
    401,
  );
  assert.equal((await b("/backup/restore", "POST", file)).status, 200);
  assert.equal((await b("/backup/restore", "POST", file)).data.duplicate, true);
  const copy = (await b("/backup")).data.data;
  const clonedGroup = copy.groups.find((row) => row.id !== existing);
  assert.equal(clonedGroup.simplify_debts, 1);
  assert.notEqual(clonedGroup.id, g);
  assert.equal((await a("/groups/" + clonedGroup.id)).status, 404);
  assert.equal(copy.expenses[0].receipt, file.data.expenses[0].receipt);
  assert.equal(copy.recurring.length, 1);
  const newPerson = "contact:" + copy.personal_accounts[0].id;
  const newItem = (await b("/items?person=" + newPerson)).data.items[0];
  assert.equal(newItem.settled, true);
  assert.equal(
    (
      await b("/items/undo", "POST", {
        person: newPerson,
        item: newItem.key,
        version: newItem.version,
      })
    ).status,
    200,
  );
  assert.equal(
    (await a("/items?person=" + person)).data.items[0].settled,
    true,
  );
  assert.deepEqual(env.db.prepare("PRAGMA foreign_key_check").all(), []);
  env.db.close();
});

test("A shared personal ledger keeps the exporting peer's perspective in an independent account", async () => {
  const env = environment(),
    owner = client(env, "owner"),
    peer = client(env, "peer"),
    destination = client(env, "destination");
  await register(owner, "owner@test.com", "سارا");
  const source = await register(peer, "peer@test.com", "من");
  await register(destination, "destination@test.com", "مقصد");
  const book = (
    await owner("/people", "POST", {
      requestId: crypto.randomUUID(),
      name: "نام خصوصی",
      currency: "USD",
      note: "یادداشت خصوصی",
    })
  ).data.id;
  env.db
    .prepare("UPDATE personal_accounts SET peer_user_id=? WHERE id=?")
    .run(source.id, book);
  assert.equal(
    (
      await owner(`/people/${book}/entries`, "POST", {
        requestId: crypto.randomUUID(),
        kind: "expense",
        title: "خرید",
        amount: 1000,
        currency: "USD",
        paid_by: "self",
        my_share: 300,
        date: "2026-10-02",
      })
    ).status,
    200,
  );
  const backup = (await peer("/backup")).data;
  assert.equal(
    (await destination("/backup/restore", "POST", backup)).status,
    200,
  );
  const restored = (await destination("/backup")).data.data
    .personal_accounts[0];
  assert.equal(restored.name, "سارا");
  assert.equal(restored.personal_note, "");
  assert.equal(restored.peer_user_id, null);
  assert.deepEqual(
    (await destination("/people/" + restored.id)).data.balances,
    (await peer("/people/" + book)).data.balances,
  );
  env.db.close();
});

test("Backup restores when a shared personal account also backs a guest in a group with its peer member", async () => {
  const env = environment(),
    owner = client(env, "owner"),
    peer = client(env, "peer"),
    destination = client(env, "destination");
  await register(owner, "owner@test.com", "میزبان");
  const peerUser = await register(peer, "peer@test.com", "همتا");
  await register(destination, "destination@test.com", "مقصد");
  const book = (
    await owner("/people", "POST", {
      requestId: crypto.randomUUID(),
      name: "دوست مشترک",
      currency: "IRT",
    })
  ).data.id;
  const g = (await owner("/groups", "POST", { name: "سفر", currency: "IRT" }))
    .data.id;
  assert.equal(
    (await owner(`/groups/${g}/members`, "POST", { account_id: book })).status,
    200,
  );
  const groupInvite = (await owner("/groups/" + g)).data.group.invite;
  assert.equal(
    (await peer("/join", "POST", { invite: groupInvite })).status,
    200,
  );
  const invite = (await owner(`/people/${book}/invite`, "POST", {})).data
    .invite;
  assert.equal((await peer("/people/join", "POST", { invite })).status, 200);
  assert.equal(peerUser.id, (await peer("/me")).data.user.id);
  const backup = (await owner("/backup")).data;
  // Version 1 backups taken before the preference existed omit the field.
  delete backup.data.groups[0].simplify_debts;
  const restored = await destination("/backup/restore", "POST", backup);
  assert.equal(restored.status, 200, JSON.stringify(restored.data));
  assert.equal(restored.data.duplicate, false);
  const copy = (await destination("/backup")).data.data;
  assert.equal(copy.groups.length, 1);
  assert.equal(copy.groups[0].simplify_debts, 0);
  assert.equal(copy.group_participants.length, 3);
  assert.equal(
    new Set(copy.group_participants.map((p) => p.contact_id).filter(Boolean))
      .size,
    2,
  );
  assert.deepEqual(env.db.prepare("PRAGMA foreign_key_check").all(), []);
  env.db.close();
});
