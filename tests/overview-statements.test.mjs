import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { environment, client, register } from "./support/database.mjs";
import { balances, minimizeTransfers, simplify } from "../public/ledger.js";

test("Balancing finds the true minimum when greedy creates an extra payment", () => {
  const net = { a: -8, b: -7, c: -5, d: 10, e: 8, f: 2 };
  assert.equal(simplify(net).length, 5);
  const plan = minimizeTransfers(net);
  assert.equal(plan.exact, true);
  assert.equal(plan.transfers.length, 4);
  const settled = balances(
    [],
    plan.transfers.map((t) => ({ ...t, currency: "IRT" })),
  ).IRT;
  for (const [id, value] of Object.entries(net))
    assert.equal(settled[id], -value);
  assert.deepEqual(minimizeTransfers({ x: 0 }), {
    transfers: [],
    exact: true,
  });
  const large = Object.fromEntries(
    Array.from({ length: 14 }, (_, i) => ["m" + i, i < 7 ? -1 : 1]),
  );
  assert.equal(minimizeTransfers(large).exact, false);
});

test("The overview-link migration preserves existing read-only links", () => {
  const db = new DatabaseSync(":memory:"),
    dir = new URL("../migrations/", import.meta.url),
    files = readdirSync(dir).filter((x) => x.endsWith(".sql")).sort();
  for (const file of files.filter((x) => x < "0010_overview_statements.sql"))
    db.exec(readFileSync(new URL(file, dir), "utf8"));
  db.prepare(
    "INSERT INTO users(id,name,email,password,salt,recovery) VALUES('host','Host','host@test.com','hash','salt','recovery')",
  ).run();
  db.prepare(
    "INSERT INTO personal_accounts(id,owner,name,currency) VALUES('account','host','Friend','IRT')",
  ).run();
  db.prepare(
    "INSERT INTO statement_links(id,token_hash,owner,scope,account_id,expires,created_at) VALUES('old','hash','host','person','account',9999999999999,'2026-01-01')",
  ).run();
  db.exec("BEGIN IMMEDIATE");
  db.exec(readFileSync(new URL("0010_overview_statements.sql", dir), "utf8"));
  db.exec("COMMIT");
  const old = db
    .prepare("SELECT * FROM statement_links WHERE id='old'")
    .get();
  assert.equal(old.token_hash, "hash");
  assert.equal(old.account_id, "account");
  assert.equal(old.person_key, null);
  assert.equal(old.created_at, "2026-01-01");
  db.prepare(
    "INSERT INTO statement_links(id,token_hash,owner,scope,person_key,expires) VALUES('new','new-hash','host','overview','contact:account',9999999999999)",
  ).run();
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  db.close();
});

async function account(host, friend, name, currency, title, amount) {
  const id = (
    await host("/people", "POST", {
      requestId: crypto.randomUUID(),
      name,
      currency,
      note: "PRIVATE_CONTACT_NOTE",
    })
  ).data.id;
  assert.equal(
    (
      await host(`/people/${id}/entries`, "POST", {
        requestId: crypto.randomUUID(),
        kind: "expense",
        title,
        amount,
        currency,
        paid_by: "self",
        my_share: 0,
        date: "2026-10-02",
        note: "PRIVATE_ENTRY_NOTE",
      })
    ).status,
    200,
  );
  const issued = await host(`/people/${id}/invite`, "POST", {});
  assert.equal(issued.status, 200, JSON.stringify(issued.data));
  const invite = issued.data.invite;
  const joined = await friend("/people/join", "POST", { invite });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  return id;
}

test("One friend link combines every personal book and direct group balance, scoped by identity", async () => {
  const env = environment(),
    host = client(env, "host"),
    friend = client(env, "friend"),
    stranger = client(env, "stranger"),
    anon = client(env, "anon"),
    h = await register(host, "host@test.com", "یاشار"),
    f = await register(friend, "friend@test.com", "بهار");
  await register(stranger, "stranger@test.com", "ناشناس");
  const first = await account(host, friend, "بهار", "IRT", "قرض شخصی", 100),
    second = await account(host, friend, "دفتر دوم بهار", "USD", "خرید دلاری", 2500);
  const sameName = (
    await host("/people", "POST", {
      requestId: crypto.randomUUID(),
      name: "بهار",
      currency: "IRT",
    })
  ).data.id;
  const thirdAccount = (
    await host("/people", "POST", {
      requestId: crypto.randomUUID(),
      name: "مهسا",
      currency: "IRT",
    })
  ).data.id;
  assert.equal(
    (
      await host(`/people/${sameName}/entries`, "POST", {
        requestId: crypto.randomUUID(),
        kind: "payment",
        title: "UNRELATED_SAME_NAME_ENTRY",
        amount: 999,
        currency: "IRT",
        paid_by: "self",
        date: "2026-10-02",
      })
    ).status,
    200,
  );

  const group1 = (
      await host("/groups", "POST", {
        name: "سفر",
        currency: "IRT",
      })
    ).data.id,
    b1 = (
      await host(`/groups/${group1}/members`, "POST", {
        account_id: first,
      })
    ).data.id,
    third = (
      await host(`/groups/${group1}/members`, "POST", {
        account_id: thirdAccount,
      })
    ).data.id;
  assert.equal(
    (
      await host(`/groups/${group1}/expenses`, "POST", {
        requestId: crypto.randomUUID(),
        title: "شام سه نفره",
        note: "PRIVATE_GROUP_NOTE",
        amount: 90,
        currency: "IRT",
        date: "2026-10-03",
        category: "food",
        mode: "equal",
        entries: [h.id, b1, third].map((id) => ({ id, value: 1 })),
        payers: [{ id: b1, value: 90 }],
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await host(`/groups/${group1}/expenses`, "POST", {
        requestId: crypto.randomUUID(),
        title: "UNRELATED_THIRD_PERSON_EXPENSE",
        amount: 10,
        currency: "IRT",
        date: "2026-10-03",
        category: "food",
        mode: "equal",
        entries: [{ id: third, value: 1 }],
        payers: [{ id: third, value: 10 }],
      })
    ).status,
    200,
  );
  assert.equal(
    (await host(`/groups/${group1}`, "PUT", { name: "سفر", archived: true }))
      .status,
    200,
  );
  const group2 = (
      await host("/groups", "POST", {
        name: "سفر دوم",
        currency: "USD",
      })
    ).data.id,
    b2 = (
      await host(`/groups/${group2}/members`, "POST", {
        account_id: second,
      })
    ).data.id;
  assert.equal(
    (
      await host(`/groups/${group2}/expenses`, "POST", {
        requestId: crypto.randomUUID(),
        title: "هتل",
        amount: 2000,
        currency: "USD",
        date: "2026-10-04",
        category: "home",
        mode: "equal",
        entries: [
          { id: h.id, value: 1 },
          { id: b2, value: 1 },
        ],
        payers: [{ id: h.id, value: 2000 }],
      })
    ).status,
    200,
  );
  const p = (await host("/overview")).data.people.find(
    (row) => row.id === "user:" + f.id,
  );
  assert.ok(p);
  assert.equal(p.accounts.length, 2);
  assert.equal(p.groups.length, 2);
  assert.deepEqual(p.balances, { IRT: 70, USD: 3500 });
  assert.equal(
    (await stranger("/statements", "POST", {
      scope: "overview",
      person_key: p.id,
    })).status,
    404,
  );
  assert.equal(
    (await host("/statements", "POST", {
      scope: "overview",
      person_key: "contact:" + sameName + "-forged",
    })).status,
    404,
  );
  const scope = { scope: "overview", person_key: p.id },
    created = await host("/statements", "POST", scope);
  assert.equal(created.status, 200);
  assert.equal(
    (await stranger("/statements?" + new URLSearchParams(scope))).status,
    404,
  );
  const report = await anon("/public/" + created.data.token);
  assert.equal(report.status, 200);
  assert.equal(report.data.scope, "overview");
  assert.deepEqual(report.data.balances, { IRT: -40, USD: -3500 });
  assert.equal(report.data.viewer_name, "بهار");
  assert.equal(report.data.host_name, "یاشار");
  assert.equal(report.data.sections.length, 4);
  const byTitle = new Map(report.data.sections.map((s) => [s.title, s]));
  for (const [title, kind, balances, archived] of [
    ["بهار", "person", { IRT: -100 }, false],
    ["دفتر دوم بهار", "person", { USD: -2500 }, false],
    ["سفر", "group", { IRT: 60 }, true],
    ["سفر دوم", "group", { USD: -1000 }, false],
  ]) {
    const { rows, ...section } = byTitle.get(title);
    assert.ok(rows);
    assert.equal(section.kind, kind);
    assert.deepEqual(section.balances, balances);
    assert.equal(section.archived, archived);
  }
  assert.ok(report.data.sections.every((s) => s.rows.every((r) => !("note" in r))));
  assert.deepEqual(
    byTitle.get("سفر").rows.map((r) => r.title),
    ["شام سه نفره"],
  );
  assert.deepEqual(
    byTitle.get("سفر").optimized_transfers.IRT
      .map((t) => [t.direction, t.counterparty, t.amount])
      .sort((a, b) => a[1].localeCompare(b[1], "fa")),
    [
      ["owed", "مهسا", 30],
      ["owed", "یاشار", 30],
    ].sort((a, b) => a[1].localeCompare(b[1], "fa")),
  );
  const text = JSON.stringify(report.data);
  for (const secret of [
    "PRIVATE_CONTACT_NOTE",
    "PRIVATE_ENTRY_NOTE",
    "PRIVATE_GROUP_NOTE",
    "UNRELATED_SAME_NAME_ENTRY",
    "UNRELATED_THIRD_PERSON_EXPENSE",
    "host@test.com",
    "friend@test.com",
    "token_hash",
    "owner_delta",
  ])
    assert.equal(text.includes(secret), false, secret);
  assert.equal((await anon("/public/" + created.data.token, "POST", {})).status, 405);
  assert.equal(
    (await stranger("/statements/" + created.data.id, "DELETE")).status,
    404,
  );
  // The bearer link is live: a real repayment updates only the relevant pair.
  assert.equal(
    (
      await host(`/groups/${group2}/settlements`, "POST", {
        sender: b2,
        receiver: h.id,
        amount: 400,
        currency: "USD",
        date: "2026-10-05",
      })
    ).status,
    200,
  );
  assert.deepEqual(
    (await anon("/public/" + created.data.token)).data.balances,
    { IRT: -40, USD: -3100 },
  );
  const replacement = await host("/statements", "POST", scope);
  assert.equal(replacement.status, 200);
  assert.equal((await anon("/public/" + created.data.token)).status, 404);
  assert.equal(
    (await host("/statements/" + replacement.data.id, "DELETE")).status,
    200,
  );
  assert.equal((await anon("/public/" + replacement.data.token)).status, 404);
  assert.deepEqual(env.db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("Group-only friend gets a combined link; removing the friend invalidates it", async () => {
  const env = environment(),
    host = client(env, "host"),
    friend = client(env, "friend"),
    anon = client(env, "anon"),
    h = await register(host, "host@test.com", "یاشار"),
    f = await register(friend, "friend@test.com", "سارا");
  const group = (
    await host("/groups", "POST", { name: "خانه", currency: "IRT" })
  ).data.id;
  const invite = (await host(`/groups/${group}`)).data.group.invite;
  assert.equal((await friend("/join", "POST", { invite })).status, 200);
  const key = "user:" + f.id,
    p = (await host("/overview")).data.people.find((row) => row.id === key);
  assert.ok(p);
  assert.equal(p.accounts.length, 0);
  assert.equal(p.groups.length, 1);
  const link = await host("/statements", "POST", {
    scope: "overview",
    person_key: key,
  });
  assert.equal(link.status, 200);
  const report = await anon("/public/" + link.data.token);
  assert.equal(report.status, 200);
  assert.equal(report.data.sections.length, 1);
  assert.equal(report.data.sections[0].title, "خانه");
  assert.deepEqual(report.data.balances, {});
  assert.equal(
    (
      await host(
        `/groups/${group}/members/${encodeURIComponent(f.id)}`,
        "DELETE",
      )
    ).status,
    200,
  );
  assert.equal((await anon("/public/" + link.data.token)).status, 404);
  assert.equal((await host("/statements?" + new URLSearchParams({
    scope: "overview",
    person_key: key,
  }))).status, 404);
  assert.deepEqual(env.db.prepare("PRAGMA foreign_key_check").all(), []);
});
