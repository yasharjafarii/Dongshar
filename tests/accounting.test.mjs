import test from "node:test";
import assert from "node:assert/strict";
import { environment, client, register } from "./support/database.mjs";

async function threePersonGroup(host) {
  const accounts = {};
  for (const name of ["آرش", "بهار"]) {
    accounts[name] = (
      await host("/people", "POST", {
        requestId: crypto.randomUUID(),
        name,
        currency: "IRT",
      })
    ).data.id;
  }
  const group = (
      await host("/groups", "POST", { name: "سفر مستقیم", currency: "IRT" })
    ).data,
    arashMember = (
      await host(`/groups/${group.id}/members`, "POST", {
        account_id: accounts["آرش"],
      })
    ).data.id,
    baharMember = (
      await host(`/groups/${group.id}/members`, "POST", {
        account_id: accounts["بهار"],
      })
    ).data.id;
  return { group, accounts, arashMember, baharMember };
}

function expense(title, amount, date, entries, payers) {
  return {
    title,
    amount,
    currency: "IRT",
    date,
    category: "food",
    mode: "equal",
    entries: entries.map((id) => ({ id, value: 1 })),
    payers,
  };
}

async function seedTwoExpenses(host, group, hostMember, arashMember, baharMember) {
  // Dinner: Arash pays 90 for all three => Bahar and Yashar each owe Arash 30.
  // Taxi: Bahar pays 30 for Bahar and Yashar => Yashar owes Bahar 15.
  // Net: Arash +60, Bahar -15, Yashar -45.
  // Direct: Yashar owes Arash 30 and Bahar 15; Bahar owes Arash 30.
  for (const payload of [
    expense(
      "شام",
      90,
      "2026-10-02",
      [hostMember, arashMember, baharMember],
      [{ id: arashMember, value: 90 }],
    ),
    expense(
      "تاکسی",
      30,
      "2026-10-03",
      [hostMember, baharMember],
      [{ id: baharMember, value: 30 }],
    ),
  ]) {
    const r = await host(`/groups/${group.id}/expenses`, "POST", {
      ...payload,
      requestId: crypto.randomUUID(),
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
}

function personInGroup(people, groupId, participantId) {
  return people.find((p) =>
    p.groups.some(
      (g) => g.id === groupId && g.participant_id === participantId,
    ),
  );
}

test("Direct pair debts drive overview, member reports and item settlement", async () => {
  const env = environment(),
    a = client(env, "a"),
    anon = client(env, "anon"),
    host = await register(a, "host@test.com", "یاشار");
  const { group, accounts, arashMember, baharMember } =
    await threePersonGroup(a);
  await seedTwoExpenses(a, group, host.id, arashMember, baharMember);
  let people = (await a("/overview")).data.people,
    arash = personInGroup(people, group.id, arashMember),
    bahar = personInGroup(people, group.id, baharMember);
  assert.ok(arash && bahar);
  assert.equal(arash.balances.IRT, -30);
  assert.equal(bahar.balances.IRT, -15);
  assert.equal(arash.group_balances.IRT, -30);
  assert.equal(bahar.group_balances.IRT, -15);

  const arashLink = await a("/statements", "POST", {
      scope: "group",
      group_id: group.id,
      participant_id: arashMember,
    }),
    arashReport = await anon("/public/" + arashLink.data.token);
  assert.equal(arashReport.status, 200);
  assert.equal(arashReport.data.balances.IRT, 60);
  const arashTransfers = arashReport.data.sections[0].transfers.IRT;
  assert.equal(arashTransfers.length, 2);
  assert.deepEqual(
    arashTransfers.find((t) => t.counterparty === "بهار"),
    { direction: "owed", counterparty: "بهار", amount: 30 },
  );
  assert.deepEqual(
    arashTransfers.find((t) => t.counterparty === "یاشار"),
    { direction: "owed", counterparty: "یاشار", amount: 30 },
  );
  assert.deepEqual(
    arashReport.data.sections[0].optimized_transfers.IRT
      .map((t) => [t.direction, t.counterparty, t.amount])
      .sort((a, b) => a[1].localeCompare(b[1], "fa")),
    [
      ["owed", "یاشار", 45],
      ["owed", "بهار", 15],
    ].sort((a, b) => a[1].localeCompare(b[1], "fa")),
  );

  const baharLink = await a("/statements", "POST", {
      scope: "group",
      group_id: group.id,
      participant_id: baharMember,
    }),
    baharReport = await anon("/public/" + baharLink.data.token);
  assert.equal(baharReport.data.balances.IRT, -15);
  const baharTransfers = baharReport.data.sections[0].transfers.IRT;
  assert.equal(baharTransfers.length, 2);
  assert.deepEqual(
    baharTransfers.find((t) => t.counterparty === "یاشار"),
    { direction: "owed", counterparty: "یاشار", amount: 15 },
  );
  assert.deepEqual(
    baharTransfers.find((t) => t.counterparty === "آرش"),
    { direction: "owes", counterparty: "آرش", amount: 30 },
  );
  assert.deepEqual(baharReport.data.sections[0].optimized_transfers.IRT, [
    { direction: "owes", counterparty: "آرش", amount: 15 },
  ]);

  // A person-scope statement with Arash shows only the real Arash-Yashar pair
  // balance (30), not the simplified 45 routed through the group.
  const directLink = await a("/statements", "POST", {
      scope: "person",
      account_id: accounts["آرش"],
    }),
    directReport = await anon("/public/" + directLink.data.token);
  assert.equal(directReport.status, 200);
  assert.equal(directReport.data.balances.IRT, 30);
  const directGroup = directReport.data.sections.find((s) => s.kind === "group");
  assert.ok(directGroup);
  assert.equal(directGroup.basis, "direct-ledger");
  assert.equal(directGroup.balances.IRT, 30);

  // Item settlement for Yashar with Bahar only exposes the taxi share (15),
  // never the unrelated dinner debt to Arash.
  const items = (await a("/items?person=" + encodeURIComponent(bahar.id))).data
    .items;
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "تاکسی");
  assert.equal(items[0].delta, -15);
  assert.equal(
    (
      await a("/items/settle", "POST", {
        person: bahar.id,
        item: items[0].key,
        version: items[0].version,
        date: "2026-10-04",
      })
    ).status,
    200,
  );
  people = (await a("/overview")).data.people;
  arash = personInGroup(people, group.id, arashMember);
  bahar = personInGroup(people, group.id, baharMember);
  assert.equal(arash.balances.IRT, -30);
  assert.equal(bahar.balances.IRT, 0);
  const hostLink = await a("/statements", "POST", {
      scope: "group",
      group_id: group.id,
      participant_id: arashMember,
    }),
    hostReport = await anon("/public/" + hostLink.data.token);
  assert.equal(hostReport.data.balances.IRT, 60);
  const hostTransfers = hostReport.data.sections[0].transfers.IRT;
  assert.equal(hostTransfers.length, 2);
  assert.deepEqual(
    hostTransfers.find((t) => t.counterparty === "بهار"),
    { direction: "owed", counterparty: "بهار", amount: 30 },
  );
  assert.deepEqual(
    hostTransfers.find((t) => t.counterparty === "یاشار"),
    { direction: "owed", counterparty: "یاشار", amount: 30 },
  );
});

test("Bulk settlement pays the real direct pair and leaves other people's balances untouched", async () => {
  const env = environment(),
    a = client(env, "a"),
    anon = client(env, "anon"),
    host = await register(a, "host@test.com", "یاشار");
  const { group, arashMember, baharMember } = await threePersonGroup(a);
  await seedTwoExpenses(a, group, host.id, arashMember, baharMember);
  const overview = (await a("/overview")).data.people,
    bahar = personInGroup(overview, group.id, baharMember);
  assert.ok(bahar);
  const preview = await a("/settle-all?person=" + encodeURIComponent(bahar.id));
  assert.equal(preview.status, 200);
  assert.equal(preview.data.totals.IRT, -15);
  assert.deepEqual(
    preview.data.rows.map((r) => ({
      scope: r.scope,
      currency: r.currency,
      delta: r.delta,
    })),
    [{ scope: "group", currency: "IRT", delta: -15 }],
  );
  const requestId = crypto.randomUUID();
  const confirmed = await a("/settle-all", "POST", {
    person: bahar.id,
    requestId,
    fingerprint: preview.data.fingerprint,
    date: "2026-10-04",
  });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
  let people = (await a("/overview")).data.people,
    arash = personInGroup(people, group.id, arashMember),
    afterBahar = personInGroup(people, group.id, baharMember);
  assert.equal(arash.balances.IRT, -30);
  assert.equal(afterBahar.balances.IRT, 0);
  const detail = (await a("/groups/" + group.id)).data;
  assert.equal(detail.settlements.length, 1);
  assert.equal(detail.settlements[0].sender, host.id);
  assert.equal(detail.settlements[0].receiver, baharMember);
  assert.equal(detail.settlements[0].amount, 15);
  // Bahar still owes Arash 30 directly; that obligation was not routed to Yashar.
  const baharReport = await anon(
    "/public/" +
      (
        await a("/statements", "POST", {
          scope: "group",
          group_id: group.id,
          participant_id: baharMember,
        })
      ).data.token,
  );
  assert.equal(baharReport.data.balances.IRT, -30);
  assert.deepEqual(baharReport.data.sections[0].transfers.IRT, [
    { direction: "owes", counterparty: "آرش", amount: 30 },
  ]);
  assert.equal(
    (await a("/settle-all/undo", "POST", { id: requestId })).status,
    200,
  );
  people = (await a("/overview")).data.people;
  assert.equal(
    personInGroup(people, group.id, baharMember).balances.IRT,
    -15,
  );
});

test("Multi-currency split modes, multiple payers and partial repayments reconcile direct pairs", async () => {
  const env = environment(),
    a = client(env, "a"),
    anon = client(env, "anon"),
    host = await register(a, "host@test.com", "یاشار");
  const { group, accounts, arashMember, baharMember } =
    await threePersonGroup(a);
  const posts = [
    // USD shares: Arash pays $120 for Yashar $30, himself $30, Bahar $60.
    // Direct: Yashar owes Arash $30; Bahar owes Arash $60.
    {
      title: "هتل",
      amount: 12000,
      currency: "USD",
      date: "2026-10-02",
      category: "home",
      mode: "exact",
      entries: [
        { id: host.id, value: 3000 },
        { id: arashMember, value: 3000 },
        { id: baharMember, value: 6000 },
      ],
      payers: [{ id: arashMember, value: 12000 }],
      note: "PRIVATE_HOTEL_NOTE",
    },
    // IRT percent with two payers: Yashar pays 70,000 and Bahar pays 30,000
    // for a 100,000 bill split 20% / 30% / 50%.
    // Net: Yashar +50,000, Arash -30,000, Bahar -20,000.
    // Direct: Arash owes Yashar 30,000; Bahar owes Yashar 20,000.
    {
      title: "بلیت",
      amount: 100000,
      currency: "IRT",
      date: "2026-10-03",
      category: "travel",
      mode: "percent",
      entries: [
        { id: host.id, value: 20 },
        { id: arashMember, value: 30 },
        { id: baharMember, value: 50 },
      ],
      payers: [
        { id: host.id, value: 70000 },
        { id: baharMember, value: 30000 },
      ],
    },
  ];
  for (const payload of posts) {
    const r = await a(`/groups/${group.id}/expenses`, "POST", {
      ...payload,
      requestId: crypto.randomUUID(),
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  // Bahar partially repays Arash $20; she still owes him $40 directly.
  assert.equal(
    (
      await a(`/groups/${group.id}/settlements`, "POST", {
        sender: baharMember,
        receiver: arashMember,
        amount: 2000,
        currency: "USD",
        date: "2026-10-04",
      })
    ).status,
    200,
  );
  let people = (await a("/overview")).data.people,
    arash = personInGroup(people, group.id, arashMember),
    bahar = personInGroup(people, group.id, baharMember);
  // From Yashar's perspective: he owes Arash $30 and is owed 30,000 IRT by
  // Arash and 20,000 IRT by Bahar. Bahar's USD debt to Arash is separate.
  assert.deepEqual(arash.balances, { USD: -3000, IRT: 30000 });
  assert.deepEqual(bahar.balances, { USD: 0, IRT: 20000 });

  const arashLink = await a("/statements", "POST", {
      scope: "group",
      group_id: group.id,
      participant_id: arashMember,
    }),
    arashReport = await anon("/public/" + arashLink.data.token);
  assert.equal(arashReport.status, 200);
  assert.deepEqual(arashReport.data.balances, { USD: 7000, IRT: -30000 });
  assert.deepEqual(
    arashReport.data.sections[0].transfers,
    {
      USD: [
        { direction: "owed", counterparty: "بهار", amount: 4000 },
        { direction: "owed", counterparty: "یاشار", amount: 3000 },
      ],
      IRT: [{ direction: "owes", counterparty: "یاشار", amount: 30000 }],
    },
  );
  const reportText = JSON.stringify(arashReport.data);
  for (const secret of [
    "PRIVATE_HOTEL_NOTE",
    "host@test.com",
    "token_hash",
    "owner_delta",
  ])
    assert.equal(reportText.includes(secret), false, secret);
  assert.equal(JSON.stringify(arashReport.data).includes("سهم شما"), false);

  const directLink = await a("/statements", "POST", {
      scope: "person",
      account_id: accounts["آرش"],
    }),
    directReport = await anon("/public/" + directLink.data.token);
  const directGroup = directReport.data.sections.find(
    (s) => s.kind === "group",
  );
  assert.equal(directGroup.basis, "direct-ledger");
  assert.deepEqual(directGroup.balances, { USD: 3000, IRT: -30000 });
  assert.deepEqual(directReport.data.balances, { USD: 3000, IRT: -30000 });

  const preview = await a("/settle-all?person=" + encodeURIComponent(arash.id));
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.data.totals, { USD: -3000, IRT: 30000 });
  assert.deepEqual(
    preview.data.rows
      .map((r) => ({ currency: r.currency, delta: r.delta }))
      .sort((x, y) => x.currency.localeCompare(y.currency)),
    [
      { currency: "IRT", delta: 30000 },
      { currency: "USD", delta: -3000 },
    ],
  );
  const requestId = crypto.randomUUID();
  assert.equal(
    (
      await a("/settle-all", "POST", {
        person: arash.id,
        requestId,
        fingerprint: preview.data.fingerprint,
        date: "2026-10-05",
      })
    ).status,
    200,
  );
  people = (await a("/overview")).data.people;
  arash = personInGroup(people, group.id, arashMember);
  bahar = personInGroup(people, group.id, baharMember);
  // Yashar's direct accounts with Arash are settled; Bahar still owes Yashar
  // 20,000 IRT and Arash $40 USD.
  assert.deepEqual(arash.balances, { USD: 0, IRT: 0 });
  assert.deepEqual(bahar.balances, { USD: 0, IRT: 20000 });
  const afterArash = await a("/statements", "POST", {
      scope: "group",
      group_id: group.id,
      participant_id: arashMember,
    }),
    afterReport = await anon("/public/" + afterArash.data.token);
  assert.deepEqual(afterReport.data.sections[0].transfers, {
    USD: [{ direction: "owed", counterparty: "بهار", amount: 4000 }],
    IRT: [],
  });

  // Settling Yashar and Bahar covers only their direct IRT pair (20,000),
  // leaving Bahar's $40 debt to Arash untouched.
  const baharPreview = await a(
    "/settle-all?person=" + encodeURIComponent(bahar.id),
  );
  assert.deepEqual(baharPreview.data.totals, { IRT: 20000 });
  assert.equal(
    (
      await a("/settle-all", "POST", {
        person: bahar.id,
        requestId: crypto.randomUUID(),
        fingerprint: baharPreview.data.fingerprint,
        date: "2026-10-06",
      })
    ).status,
    200,
  );
  const fullySettled = await anon("/public/" + afterArash.data.token);
  assert.deepEqual(fullySettled.data.sections[0].transfers, {
    USD: [{ direction: "owed", counterparty: "بهار", amount: 4000 }],
    IRT: [],
  });
});

test("Member removal blocks a zero-net member who still has open direct pairs", async () => {
  const env = environment(),
    a = client(env, "a"),
    host = await register(a, "host@test.com", "یاشار");
  const { group, arashMember, baharMember } = await threePersonGroup(a);
  // Yashar pays 100 for Arash only (Arash owes Yashar 100).
  // Arash pays 100 for Bahar only (Bahar owes Arash 100).
  // Arash's net is zero, but both of his direct pairs are still open.
  for (const payload of [
    expense(
      "قرض اول",
      100,
      "2026-10-02",
      [arashMember],
      [{ id: host.id, value: 100 }],
    ),
    expense(
      "قرض دوم",
      100,
      "2026-10-03",
      [baharMember],
      [{ id: arashMember, value: 100 }],
    ),
  ]) {
    assert.equal(
      (
        await a(`/groups/${group.id}/expenses`, "POST", {
          ...payload,
          requestId: crypto.randomUUID(),
        })
      ).status,
      200,
    );
  }
  const base = `/groups/${group.id}/members/${encodeURIComponent(arashMember)}`;
  assert.equal((await a(base, "DELETE")).status, 409);
  assert.equal(
    (
      await a(`/groups/${group.id}/settlements`, "POST", {
        sender: arashMember,
        receiver: host.id,
        amount: 100,
        currency: "IRT",
        date: "2026-10-04",
      })
    ).status,
    200,
  );
  // Arash is now owed 100 by Bahar, so removal is still blocked.
  assert.equal((await a(base, "DELETE")).status, 409);
  assert.equal(
    (
      await a(`/groups/${group.id}/settlements`, "POST", {
        sender: baharMember,
        receiver: arashMember,
        amount: 100,
        currency: "IRT",
        date: "2026-10-04",
      })
    ).status,
    200,
  );
  assert.equal((await a(base, "DELETE")).status, 200);
  assert.deepEqual(env.db.prepare("PRAGMA foreign_key_check").all(), []);
});
