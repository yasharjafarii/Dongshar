import test from "node:test";
import assert from "node:assert/strict";
import {
  minor,
  split,
  balances,
  simplify,
  directPairs,
  nextDate,
} from "../public/ledger.js";
test("Persian and Arabic digits parse exactly, with no floating money", () => {
  assert.equal(minor("۱۲۳٬۴۵۶", "IRT"), 123456);
  assert.equal(minor("١٢٫٣٤", "USD"), 1234);
  assert.throws(() => minor("1.001", "USD"));
  assert.throws(() => minor("-1"));
  assert.throws(() => minor("1e9"));
});
test("Remainders are allocated deterministically and preserve the sum", () => {
  assert.deepEqual(
    split(100, "equal", [
      { id: "a", value: 1 },
      { id: "b", value: 1 },
      { id: "c", value: 1 },
    ]).map((x) => x.value),
    [34, 33, 33],
  );
  for (let n = 1; n < 1000; n++) {
    const result = split(n, "shares", [
      { id: "a", value: 3 },
      { id: "b", value: 7 },
      { id: "c", value: 1 },
    ]);
    assert.equal(
      result.reduce((s, x) => s + x.value, 0),
      n,
    );
  }
});
test("Unequal and percentage splits validate totals and membership uniqueness", () => {
  assert.throws(() => split(100, "exact", [{ id: "a", value: 99 }]));
  assert.throws(() => split(100, "percent", [{ id: "a", value: 99 }]));
  assert.throws(() => split(100, "shares", [{ id: "a", value: 0 }]));
  assert.throws(() =>
    split(100, "equal", [
      { id: "a", value: 1 },
      { id: "a", value: 1 },
    ]),
  );
  assert.deepEqual(
    split(101, "percent", [
      { id: "a", value: 25 },
      { id: "b", value: 75 },
    ]).map((x) => x.value),
    [25, 76],
  );
});
test("Multiple payers and settlements reconcile, currencies stay separate", () => {
  const expenses = [
    {
      amount: 100,
      currency: "IRT",
      payers: [
        { id: "a", value: 70 },
        { id: "b", value: 30 },
      ],
      allocations: [
        { id: "a", value: 25 },
        { id: "b", value: 25 },
        { id: "c", value: 50 },
      ],
    },
    {
      amount: 10,
      currency: "USD",
      payers: [{ id: "c", value: 10 }],
      allocations: [{ id: "a", value: 10 }],
    },
  ];
  const b = balances(expenses);
  assert.deepEqual(b, { IRT: { a: 45, b: 5, c: -50 }, USD: { c: 10, a: -10 } });
  const payments = simplify(b.IRT).map((x) => ({ ...x, currency: "IRT" }));
  assert.deepEqual(balances(expenses, payments).IRT, { a: 0, b: 0, c: 0 });
});
test("Debt simplification preserves every balance over many varied ledgers", () => {
  for (let k = 1; k < 100; k++) {
    const b = { a: k * 13, b: -k * 7, c: k * 3, d: -k * 9 };
    const p = simplify(b);
    const result = { ...b };
    for (const t of p) {
      result[t.sender] += t.amount;
      result[t.receiver] -= t.amount;
    }
    assert.ok(Object.values(result).every((n) => n === 0));
    assert.ok(p.length <= 3);
  }
});
test("Direct member ledger keeps real pairwise debts instead of rerouting them through the group", () => {
  const expenses = [
    {
      amount: 100,
      currency: "IRT",
      payers: [{ id: "a", value: 100 }],
      allocations: [{ id: "c", value: 100 }],
    },
    {
      amount: 100,
      currency: "IRT",
      payers: [{ id: "c", value: 100 }],
      allocations: [{ id: "b", value: 100 }],
    },
    {
      amount: 1000,
      currency: "USD",
      payers: [
        { id: "a", value: 700 },
        { id: "b", value: 300 },
      ],
      allocations: [
        { id: "a", value: 250 },
        { id: "b", value: 250 },
        { id: "c", value: 500 },
      ],
    },
  ];
  const settlements = [
    { sender: "b", receiver: "c", amount: 40, currency: "IRT" },
  ];
  const net = balances(expenses, settlements),
    direct = directPairs(expenses, settlements);
  // Group simplification moves B's debt to C into a direct B -> A payment.
  assert.deepEqual(simplify(net.IRT), [
    { sender: "b", receiver: "a", amount: 60 },
    { sender: "c", receiver: "a", amount: 40 },
  ]);
  // The real ledger keeps C's debt to A and B's remaining debt to C.
  assert.equal(direct.IRT.a.c, 100);
  assert.equal(direct.IRT.c.a, -100);
  assert.equal(direct.IRT.c.b, 60);
  assert.equal(direct.IRT.b.c, -60);
  assert.equal(direct.IRT.a.b || 0, 0);
  assert.equal(direct.USD.a.c, 450);
  assert.equal(direct.USD.b.c, 50);
  assert.equal(direct.USD.c.a, -450);
  assert.equal(direct.USD.c.b, -50);
  assert.equal(direct.USD.a.b || 0, 0);
  for (const [currency, values] of Object.entries(net)) {
    for (const [id, value] of Object.entries(values)) {
      assert.equal(
        Object.values(direct[currency][id] || {}).reduce((s, n) => s + n, 0),
        value,
      );
    }
  }
});
test("Direct member ledger reconciles with net balances and settles pair by pair for varied ledgers", () => {
  let seed = 42;
  const next = (n) => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed % n;
    },
    ids = ["a", "b", "c", "d", "e"];
  for (let round = 0; round < 80; round++) {
    const expenses = [];
    for (let i = 0; i < 1 + next(6); i++) {
      const amount = 100 + next(100000),
        currency = next(2) ? "IRT" : "USD",
        participants = ids.slice(0, 2 + next(4)),
        entries = participants.map((id) => ({ id, value: next(8) + 1 })),
        allocations = split(amount, "shares", entries),
        payerCount = 1 + next(participants.length),
        chosen = participants
          .map((id) => ({ id, order: next(100000) }))
          .sort((a, b) => a.order - b.order)
          .slice(0, payerCount)
          .map((x) => x.id),
        payers = split(
          amount,
          "shares",
          chosen.map((id) => ({ id, value: next(8) + 1 })),
        );
      expenses.push({ amount, currency, allocations, payers });
    }
    const settlements = [];
    for (let i = 0; i < next(3); i++) {
      const sender = ids[next(ids.length)],
        receiver = ids[next(ids.length)];
      if (sender === receiver) continue;
      settlements.push({
        sender,
        receiver,
        amount: 1 + next(50000),
        currency: next(2) ? "IRT" : "USD",
      });
    }
    const net = balances(expenses, settlements),
      direct = directPairs(expenses, settlements);
    for (const [currency, values] of Object.entries(net)) {
      assert.equal(
        Object.values(values).reduce((s, n) => s + n, 0),
        0,
        "net balances must always sum to zero",
      );
      for (const id of new Set([...Object.keys(values), ...Object.keys(direct[currency] || {})]))
        assert.equal(
          Object.values(direct[currency]?.[id] || {}).reduce((s, n) => s + n, 0),
          values[id] || 0,
          `row ${id} must reconcile with net balance`,
        );
      for (const [a, row] of Object.entries(direct[currency] || {}))
        for (const [b, n] of Object.entries(row))
          assert.equal(direct[currency][b][a], -n);
    }
    // Paying every direct pair must clear both the pairwise ledger and every
    // member's net balance, with no third-party rerouting involved.
    const allPairs = [];
    for (const [currency, matrix] of Object.entries(direct))
      for (const [creditor, row] of Object.entries(matrix))
        for (const [debtor, n] of Object.entries(row))
          if (n > 0)
            allPairs.push({
              sender: debtor,
              receiver: creditor,
              amount: n,
              currency,
            });
    const settled = balances(expenses, [...settlements, ...allPairs]),
      cleared = directPairs(expenses, [...settlements, ...allPairs]);
    for (const values of Object.values(settled))
      assert.ok(Object.values(values).every((n) => n === 0));
    for (const matrix of Object.values(cleared))
      assert.ok(
        Object.values(matrix).every((row) =>
          Object.values(row).every((n) => n === 0),
        ),
      );
  }
});
test("Monthly and weekly recurrence handle leap years and year rollover", () => {
  assert.equal(nextDate("2024-01-31", "monthly"), "2024-02-29");
  assert.equal(nextDate("2025-01-31", "monthly"), "2025-02-28");
  assert.equal(nextDate("2025-12-28", "weekly"), "2026-01-04");
  assert.equal(nextDate("2025-12-31", "monthly"), "2026-01-31");
});
