import test from "node:test";
import assert from "node:assert/strict";
import { environment, client, register } from "./support/database.mjs";

test("Bootstrap returns the full initial view in one round trip", async () => {
  const env = environment(),
    a = client(env, "bootstrap-a"),
    b = client(env, "bootstrap-b");
  const reg = await a("/auth/register", "POST", {
    email: "bootstrap@test.com",
    name: "من",
    password: "long-password-123",
  });
  assert.equal(reg.status, 200);
  assert.equal(reg.data.user.email, "bootstrap@test.com");
  assert.deepEqual(reg.data.bootstrap.groups, []);
  assert.deepEqual(reg.data.bootstrap.people, []);
  assert.deepEqual(reg.data.bootstrap.overview, []);
  assert.equal(reg.data.bootstrap.user.password, undefined);

  const g = (await a("/groups", "POST", { name: "سفر", currency: "IRT" }))
    .data.id;
  await a("/groups/" + g + "/expenses", "POST", {
    requestId: crypto.randomUUID(),
    title: "شام",
    amount: 100000,
    currency: "IRT",
    date: "2026-01-01",
    category: "food",
    mode: "equal",
    entries: [{ id: (await a("/me")).data.groups[0].owner, value: 1 }],
    payers: [{ id: (await a("/me")).data.user.id, value: 100000 }],
  });
  const person = (
    await a("/people", "POST", {
      requestId: crypto.randomUUID(),
      name: "سارا",
      currency: "IRT",
    })
  ).data.id;
  await a("/people/" + person + "/entries", "POST", {
    requestId: crypto.randomUUID(),
    kind: "payment",
    title: "قرض",
    amount: 50000,
    currency: "IRT",
    paid_by: "self",
    date: "2026-01-01",
  });

  const extra = await a(
    "/people/" + person + "/entries",
    "POST",
    {
      requestId: crypto.randomUUID(),
      kind: "payment",
      title: "خرید",
      amount: 25000,
      currency: "IRT",
      paid_by: "self",
      date: "2026-01-02",
    },
    "https://dong.test",
    { "X-Dong-Bootstrap": "1", "X-Dong-Person": person },
  );
  assert.equal(extra.status, 200);
  assert.equal(extra.data.bootstrap.person.account.id, person);
  assert.equal(extra.data.bootstrap.person.entries.length, 2);

  const boot = await a(
    `/bootstrap?group=${g}&person=${person}`,
  );
  assert.equal(boot.status, 200);
  assert.equal(boot.data.groups.length, 1);
  assert.equal(boot.data.group.group.id, g);
  assert.equal(boot.data.group.expenses.length, 1);
  assert.equal(boot.data.group.expenses[0].allocations.length, 1);
  assert.equal(boot.data.person.account.id, person);
  assert.equal(boot.data.person.entries.length, 2);
  assert.equal(boot.data.people.length, 1);
  assert.equal(boot.data.overview.length, 1);

  // Login includes the same bootstrap payload, so signing in needs one request.
  const login = await a("/auth/login", "POST", {
    email: "bootstrap@test.com",
    password: "long-password-123",
  });
  assert.equal(login.status, 200);
  assert.equal(login.data.bootstrap.groups.length, 1);
  assert.equal(login.data.bootstrap.overview.length, 1);

  // Another user requesting the group gets group:null rather than its data.
  await register(b, "bootstrap-other@test.com", "دیگری");
  const other = await b(`/bootstrap?group=${g}&person=${person}`);
  assert.equal(other.status, 200);
  assert.equal(other.data.group, null);
  assert.equal(other.data.person, null);
});
