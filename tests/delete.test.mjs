import test from "node:test";
import assert from "node:assert/strict";
import { environment, client, register } from "./support/database.mjs";

test("Group owner can delete a group with all dependent records and only the owner is allowed", async () => {
  const env = environment(),
    a = client(env, "group-del-a"),
    b = client(env, "group-del-b"),
    stranger = client(env, "group-del-c");
  await register(a, "owner@example.com", "مالک");
  await register(b, "member@example.com", "عضو");
  await register(stranger, "stranger@example.com", "غریبه");
  const au = (await a("/me")).data.user;
  const gid = (await a("/groups", "POST", { name: "سفر", currency: "IRT" }))
    .data.id;
  const invite = (await a("/groups/" + gid)).data.group.invite;
  assert.equal((await b("/join", "POST", { invite })).status, 200);
  const bu = (await b("/me")).data.user;
  const group = (await a("/groups/" + gid)).data;
  const aid = group.members.find((m) => m.user_id === au.id).id;
  const bid = group.members.find((m) => m.user_id === bu.id).id;
  assert.equal(
    (
      await a("/groups/" + gid + "/expenses", "POST", {
        requestId: crypto.randomUUID(),
        title: "شام",
        amount: 1000,
        currency: "IRT",
        date: "2026-01-01",
        category: "food",
        mode: "equal",
        entries: [
          { id: aid, value: 1 },
          { id: bid, value: 1 },
        ],
        payers: [{ id: aid, value: 1000 }],
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await b("/groups/" + gid + "/settlements", "POST", {
        sender: bid,
        receiver: aid,
        amount: 100,
        currency: "IRT",
        date: "2026-01-02",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await a("/statements", "POST", {
        scope: "group",
        group_id: gid,
        participant_id: bid,
        days: 30,
      })
    ).status,
    200,
  );
  assert.equal((await b("/groups/" + gid, "DELETE")).status, 403);
  assert.equal((await stranger("/groups/" + gid, "DELETE")).status, 404);
  const removed = await a("/groups/" + gid, "DELETE");
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.data, { ok: true });
  assert.equal((await a("/groups/" + gid)).status, 404);
  for (const table of [
    "groups",
    "members",
    "expenses",
    "settlements",
    "activity",
    "group_participants",
    "statement_links",
  ])
    assert.equal(
      env.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n,
      0,
      table,
    );
  assert.deepEqual(env.db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("Deleting a friend removes the personal book, entries, links and detaches group guest", async () => {
  const env = environment(),
    a = client(env, "friend-del-a"),
    b = client(env, "friend-del-b");
  await register(a, "friend-a@example.com", "من");
  await register(b, "friend-b@example.com", "دیگری");
  const id = (
    await a("/people", "POST", {
      requestId: crypto.randomUUID(),
      name: "سارا",
      currency: "IRT",
    })
  ).data.id;
  assert.equal(
    (
      await a(`/people/${id}/entries`, "POST", {
        requestId: crypto.randomUUID(),
        kind: "payment",
        title: "قرض",
        amount: 50000,
        currency: "IRT",
        paid_by: "self",
        my_share: 0,
        date: "2026-02-01",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await a("/statements", "POST", {
        scope: "person",
        account_id: id,
        days: 30,
      })
    ).status,
    200,
  );
  const gid = (await a("/groups", "POST", { name: "خانه", currency: "IRT" }))
    .data.id;
  const guest = (
    await a("/groups/" + gid + "/members", "POST", { account_id: id })
  ).data.id;
  const au = (await a("/me")).data.user;
  const aid = (await a("/groups/" + gid)).data.members.find(
    (m) => m.user_id === au.id,
  ).id;
  assert.equal(
    (
      await a("/groups/" + gid + "/expenses", "POST", {
        requestId: crypto.randomUUID(),
        title: "خرید",
        amount: 10000,
        currency: "IRT",
        date: "2026-02-02",
        category: "home",
        mode: "equal",
        entries: [
          { id: aid, value: 1 },
          { id: guest, value: 1 },
        ],
        payers: [{ id: aid, value: 10000 }],
      })
    ).status,
    200,
  );
  assert.equal((await b(`/people/${id}`, "DELETE")).status, 404);
  const removed = await a(`/people/${id}`, "DELETE");
  assert.equal(removed.status, 200);
  assert.equal((await a(`/people/${id}`)).status, 404);
  assert.deepEqual((await a("/people")).data.people, []);
  assert.equal(
    env.db
      .prepare("SELECT COUNT(*) AS n FROM personal_entries WHERE account_id=?")
      .get(id).n,
    0,
  );
  assert.equal(
    env.db
      .prepare("SELECT COUNT(*) AS n FROM personal_activity WHERE account_id=?")
      .get(id).n,
    0,
  );
  assert.equal(env.db.prepare("SELECT COUNT(*) AS n FROM statement_links").get().n, 0);
  const participant = env.db
    .prepare("SELECT * FROM group_participants WHERE group_id=? AND id=?")
    .get(gid, guest);
  assert.equal(participant.name, "سارا");
  assert.equal(participant.contact_id, null);
  const groupData = (await a("/groups/" + gid)).data;
  assert.equal(groupData.expenses.length, 1);
  assert.equal(groupData.group.owner, au.id);
  assert.deepEqual(env.db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("Shared personal account can only be deleted by its owner and disappears for the peer", async () => {
  const env = environment(),
    a = client(env, "shared-del-a"),
    b = client(env, "shared-del-b");
  await register(a, "shared-a@example.com", "مالک");
  await register(b, "shared-b@example.com", "شریک");
  const id = (
    await a("/people", "POST", {
      requestId: crypto.randomUUID(),
      name: "دوست مشترک",
      currency: "IRT",
    })
  ).data.id;
  const invite = (await a(`/people/${id}/invite`, "POST", {})).data.invite;
  assert.equal((await b("/people/join", "POST", { invite })).status, 200);
  assert.equal((await b(`/people/${id}`)).status, 200);
  assert.equal((await b(`/people/${id}`, "DELETE")).status, 403);
  assert.equal((await a(`/people/${id}`, "DELETE")).status, 200);
  assert.equal((await b(`/people/${id}`)).status, 404);
  assert.deepEqual((await b("/people")).data.people, []);
  assert.deepEqual(env.db.prepare("PRAGMA foreign_key_check").all(), []);
});
