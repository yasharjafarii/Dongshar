import { currencies, split } from "../public/ledger.js";
import { personalDelta } from "../public/personal-ledger.js";
import { isAccountBackup } from "../public/backup-format.js";

function invalid() {
  throw Object.assign(Error("فایل بکاپ ناقص است یا دادهٔ ناسازگار دارد."), {
    status: 400,
  });
}
function text(value) {
  if (typeof value !== "string") invalid();
  return value;
}
function integer(value, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) invalid();
  return value;
}
function flag(value) {
  return integer(value, 0, 1);
}
function choice(value, options) {
  if (!options.includes(value)) invalid();
  return value;
}
function currency(value) {
  if (typeof value !== "string" || !currencies[value]) invalid();
  return value;
}
function day(value) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    invalid();
  return value;
}
function timestamp(row) {
  const value = text(row.created_at);
  day(value.slice(0, 10));
  if (!/^\d{4}-\d\d-\d\d[ T](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?Z?$/.test(value)) invalid();
  return value;
}
function index(rows) {
  const ids = new Map();
  for (const row of rows) {
    if (!text(row.id) || ids.has(row.id)) invalid();
    ids.set(row.id, crypto.randomUUID());
  }
  return ids;
}
function lookup(map, key) {
  if (!map.has(key)) invalid();
  return map.get(key);
}

// Build only new rows. No identifier from the file is ever used to address a live row.
function restoreRows(backup, owner) {
  const d = backup.data,
    source = text(backup.user.id);
  const output = new Map();
  function add(table, row) {
    if (!output.has(table)) output.set(table, []);
    output.get(table).push(row);
  }
  const accounts = index(d.personal_accounts),
    groups = index(d.groups),
    expenses = index(d.expenses),
    entries = index(d.personal_entries),
    payments = index(d.settlements),
    batches = index(d.settlement_batches);
  const flipped = new Set(),
    contacts = new Map(),
    groupContactKeys = new Map(),
    participants = new Map(),
    expenseGroups = new Map(),
    personalBooks = new Map(),
    groupPayments = new Map();
  for (const a of d.personal_accounts) {
    const own = a.owner === source;
    if (!own && a.peer_user_id !== source) invalid();
    if (!own) flipped.add(a.id);
    const id = accounts.get(a.id),
      peer = own ? a.peer_user_id : a.owner;
    if (peer && !contacts.has(peer)) contacts.set(peer, id);
    add("personal_accounts", {
      id,
      owner,
      name: text(a.name),
      currency: currency(a.currency),
      personal_note: own ? text(a.personal_note) : "",
      archived: flag(a.archived),
      created_at: timestamp(a),
    });
  }
  const participantRows = new Map();
  for (const p of d.group_participants) {
    lookup(groups, p.group_id);
    if (!participantRows.has(p.group_id)) participantRows.set(p.group_id, []);
    participantRows.get(p.group_id).push(p);
  }
  for (const g of d.groups) {
    const group_id = groups.get(g.id),
      map = new Map();
    participants.set(g.id, map);
    // Keep relative ID order: simplify() uses it to break ties between equal balances.
    const people = lookup(participantRows, g.id).sort((a, b) =>
      text(a.id).localeCompare(text(b.id)),
    );
    const explicitContacts = new Set(
        people
          .filter((p) => p.user_id !== source && p.contact_id)
          .map((p) => lookup(accounts, p.contact_id)),
      ),
      usedContacts = new Set();
    for (const [i, p] of people.entries()) {
      if (map.has(p.id)) invalid();
      const id = `${group_id}-${String(i).padStart(8, "0")}`;
      map.set(p.id, id);
      const self = p.user_id === source;
      let contact_id = null;
      if (!self) {
        if (p.contact_id) contact_id = lookup(accounts, p.contact_id);
        else if (p.user_id) {
          const candidate = contacts.get(p.user_id);
          // A shared personal account may already back its own guest participant
          // in this group; never attach two participants to the same contact.
          if (candidate && !explicitContacts.has(candidate) && !usedContacts.has(candidate))
            contact_id = candidate;
        }
      }
      if (!self && contact_id && usedContacts.has(contact_id)) invalid();
      if (!self && p.user_id && !contact_id) {
        contact_id = crypto.randomUUID();
        add("personal_accounts", {
          id: contact_id,
          owner,
          name: text(p.name),
          currency: currency(g.currency),
          personal_note: "",
          archived: flag(p.removed),
          created_at: timestamp(g),
        });
      }
      if (!self && contact_id) usedContacts.add(contact_id);
      if (!self && p.user_id) contacts.set(p.user_id, contact_id);
      if (!self) groupContactKeys.set(
        `contact:${g.id}:${p.id}`, "contact:" + (contact_id || `${group_id}:${id}`)
      );
      add("group_participants", {
        id,
        group_id,
        name: text(p.name),
        user_id: self ? owner : null,
        added_by: owner,
        contact_id: self ? null : contact_id || null,
        removed: flag(p.removed),
      });
    }
    if (people.filter((p) => p.user_id === source && !p.removed).length !== 1)
      invalid();
    let defaults = null;
    if (g.defaults) {
      const old = JSON.parse(g.defaults);
      const mapped = old.entries.map((e) => ({
        id: lookup(map, e.id),
        value: e.value,
      }));
      split(10000, old.mode, mapped);
      defaults = JSON.stringify({ mode: old.mode, entries: mapped });
    }
    add("groups", {
      id: group_id,
      owner,
      name: text(g.name),
      currency: currency(g.currency),
      emoji: text(g.emoji),
      invite: crypto.randomUUID(),
      archived: flag(g.archived),
      simplify_debts: flag(g.simplify_debts === undefined ? 0 : g.simplify_debts),
      defaults,
      created_at: timestamp(g),
    });
    add("members", { group_id, user_id: owner });
  }
  function expenseFields(e, map) {
    const amount = integer(e.amount, 1, 1e12);
    function shares(list) {
      const mapped = (typeof list === "string" ? JSON.parse(list) : list).map(
        (x) => ({ id: lookup(map, x.id), value: integer(x.value, 0, amount) }),
      );
      if (
        new Set(mapped.map((x) => x.id)).size !== mapped.length ||
        mapped.reduce((sum, x) => sum + x.value, 0) !== amount
      )
        invalid();
      return mapped;
    }
    const receipt = e.receipt ?? null;
    if (
      receipt !== null &&
      (text(receipt).length > 350000 ||
        !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(receipt))
    )
      invalid();
    return {
      amount,
      currency: currency(e.currency),
      date: day(e.date),
      title: text(e.title),
      note: text(e.note),
      category: text(e.category),
      mode: choice(e.mode, ["equal", "exact", "percent", "shares"]),
      receipt,
      allocations: shares(e.allocations),
      payers: shares(e.payers),
    };
  }
  for (const e of d.expenses) {
    const fields = expenseFields(e, lookup(participants, e.group_id));
    expenseGroups.set(e.id, e.group_id);
    add("expenses", {
      id: expenses.get(e.id),
      group_id: lookup(groups, e.group_id),
      creator: owner,
      ...fields,
      allocations: JSON.stringify(fields.allocations),
      payers: JSON.stringify(fields.payers),
      deleted: flag(e.deleted),
      version: integer(e.version, 1),
      created_at: timestamp(e),
    });
  }
  for (const s of d.settlements) {
    const map = lookup(participants, s.group_id);
    groupPayments.set(s.id, s);
    add("settlements", {
      id: payments.get(s.id),
      group_id: lookup(groups, s.group_id),
      creator: owner,
      sender: lookup(map, s.sender),
      receiver: lookup(map, s.receiver),
      amount: integer(s.amount, 1, 1e12),
      currency: currency(s.currency),
      date: day(s.date),
      deleted: flag(s.deleted),
    });
  }
  for (const e of d.personal_entries) {
    const flip = flipped.has(e.account_id),
      payer = choice(e.payer, ["owner", "peer"]);
    const delta = personalDelta(e.kind, e.amount, payer, e.owner_share);
    if (e.owner_delta !== delta) invalid();
    const account_id = lookup(accounts, e.account_id);
    personalBooks.set(e.id, account_id);
    add("personal_entries", {
      id: entries.get(e.id),
      account_id,
      creator: owner,
      kind: e.kind,
      title: text(e.title),
      amount: e.amount,
      currency: currency(e.currency),
      payer: flip ? (payer === "owner" ? "peer" : "owner") : payer,
      owner_share:
        flip && e.kind === "expense" ? e.amount - e.owner_share : e.owner_share,
      owner_delta: flip ? -delta : delta,
      date: day(e.date),
      note: text(e.note),
      version: integer(e.version, 1),
      deleted: flag(e.deleted),
      created_at: timestamp(e),
    });
  }
  for (const r of d.recurring) {
    const template = expenseFields(
      JSON.parse(r.template),
      lookup(participants, r.group_id),
    );
    add("recurring", {
      id: crypto.randomUUID(),
      group_id: lookup(groups, r.group_id),
      creator: owner,
      template: JSON.stringify(template),
      cadence: choice(r.cadence, ["weekly", "monthly"]),
      calendar: choice(r.calendar, ["gregory", "persian"]),
      next_date: day(r.next_date),
      active: flag(r.active),
    });
  }
  const authorNames = new Map(
    d.group_participants
      .filter((p) => p.user_id)
      .map((p) => [p.user_id, p.name]),
  );
  authorNames.set(source, backup.user.name);
  for (const a of d.personal_accounts) {
    if (a.owner_name) authorNames.set(a.owner, a.owner_name);
    if (a.peer_name && a.peer_user_id)
      authorNames.set(a.peer_user_id, a.peer_name);
  }
  for (const [table, parent, key, field] of [
    ["comments", expenses, "expense_id", "body"],
    ["activity", groups, "group_id", "message"],
    ["personal_activity", accounts, "account_id", "message"],
    ["imports", groups, "group_id", "count"],
  ])
    for (const r of d[table])
      add(table, {
        id: crypto.randomUUID(),
        [key]: lookup(parent, r[key]),
        user_id: owner,
        ...(field === "count"
          ? {}
          : {
              imported_author: text(
                r.author_name ?? authorNames.get(r.user_id) ?? "عضو سابق",
              ),
            }),
        [field]: field === "count" ? integer(r.count) : text(r[field]),
        created_at: timestamp(r),
      });

  function sourceItem(scope, id, key) {
    choice(scope, ["person", "group"]);
    if (scope === "person") {
      if (key !== "person:" + id) invalid();
      return {
        source_id: lookup(entries, id),
        key: "person:" + entries.get(id),
      };
    }
    const map = lookup(participants, lookup(expenseGroups, id)),
      prefix = "group:" + id + ":";
    if (!text(key).startsWith(prefix)) invalid();
    const pair = key.slice(prefix.length);
    // Participant IDs may themselves contain colons (guest:<account>).
    for (const [old, first] of map) {
      if (!pair.startsWith(old + ":")) continue;
      const second = map.get(pair.slice(old.length + 1));
      if (second)
        return {
          source_id: lookup(expenses, id),
          key:
            "group:" +
            expenses.get(id) +
            ":" +
            [first, second].sort().join(":"),
        };
    }
    invalid();
  }
  function payment(scope, id) {
    return lookup(
      choice(scope, ["person", "group"]) === "person" ? entries : payments,
      id,
    );
  }
  const batchContact = new Map();
  for (const r of d.batch_payments) {
    const batch_id = lookup(batches, r.batch_id);
    add("batch_payments", {
      batch_id,
      scope: r.scope,
      payment_id: payment(r.scope, r.payment_id),
    });
    if (r.scope === "person")
      batchContact.set(
        r.batch_id,
        "contact:" + lookup(personalBooks, r.payment_id),
      );
    else {
      const s = lookup(groupPayments, r.payment_id),
        ps = participantRows.get(s.group_id);
      const peer = ps.find(
        (p) =>
          p.user_id !== source && (p.id === s.sender || p.id === s.receiver),
      );
      if (peer && !batchContact.has(r.batch_id)) {
        const contact = peer.contact_id
          ? accounts.get(peer.contact_id)
          : contacts.get(peer.user_id);
        batchContact.set(
          r.batch_id,
          "contact:" +
            (contact ||
              groups.get(s.group_id) +
                ":" +
                participants.get(s.group_id).get(peer.id)),
        );
      }
    }
  }
  for (const r of d.settlement_batches) {
    let person = batchContact.get(r.id);
    if (typeof r.person === "string") {
      const contact = r.person.startsWith("user:")
        ? contacts.get(r.person.slice(5))
        : accounts.get(r.person.slice(8));
      if (contact) person = "contact:" + contact;
      else if (groupContactKeys.has(r.person)) person = groupContactKeys.get(r.person);
    }
    add("settlement_batches", {
      id: batches.get(r.id),
      owner,
      // Some legacy snapshots omit the counterparty of a fully reversed batch.
      person: person || "archived:" + batches.get(r.id),
      guard: 1,
      reversed: flag(r.reversed),
      created_at: timestamp(r),
    });
  }
  for (const r of d.item_settlements) {
    const item = sourceItem(r.scope, r.source_id, r.source_key);
    add("item_settlements", {
      scope: r.scope,
      source_id: item.source_id,
      source_key: item.key,
      payment_id: payment(r.scope, r.payment_id),
      creator: owner,
      created_at: timestamp(r),
    });
  }
  for (const r of d.bulk_item_closures) {
    const item = sourceItem(r.scope, r.source_id, r.item_key);
    add("bulk_item_closures", {
      scope: r.scope,
      source_id: item.source_id,
      item_key: item.key,
      batch_id: lookup(batches, r.batch_id),
    });
  }
  return output;
}

const insertOrder = [
  "personal_accounts",
  "groups",
  "group_participants",
  "members",
  "personal_entries",
  "expenses",
  "settlements",
  "recurring",
  "comments",
  "activity",
  "personal_activity",
  "imports",
  "settlement_batches",
  "batch_payments",
  "item_settlements",
  "bulk_item_closures",
];

export async function restoreBackup(env, user, file, digest) {
  if (
    !isAccountBackup(file) ||
    !insertOrder.every((k) => Array.isArray(file.data?.[k]))
  )
    invalid();
  const fingerprint = await digest(JSON.stringify([file.user?.id, file.data]));
  const marker = env.DB.prepare(
    "SELECT 1 FROM backup_restores WHERE owner=? AND fingerprint=?",
  ).bind(user.id, fingerprint);
  if (await marker.first()) return { duplicate: true };
  let output;
  try {
    output = restoreRows(file, user.id);
  } catch {
    invalid();
  }
  const queries = [
    env.DB.prepare(
      "INSERT INTO backup_restores(owner,fingerprint) VALUES(?,?)",
    ).bind(user.id, fingerprint),
  ];
  for (const table of insertOrder) {
    const rows = output.get(table);
    if (!rows?.length) continue;
    const keys = Object.keys(rows[0]);
    const sql = `INSERT INTO ${table} (${keys.join(",")}) SELECT ${keys.map((k) => `json_extract(value,'$.${k}')`).join(",")} FROM json_each(?)`;
    let chunk = [],
      size = 0;
    for (const row of rows) {
      const value = JSON.stringify(row);
      if (chunk.length && size + value.length > 350000) {
        queries.push(env.DB.prepare(sql).bind("[" + chunk.join(",") + "]"));
        chunk = [];
        size = 0;
      }
      chunk.push(value);
      size += value.length;
    }
    queries.push(env.DB.prepare(sql).bind("[" + chunk.join(",") + "]"));
  }
  try {
    await env.DB.batch(queries);
  } catch (error) {
    if (await marker.first()) return { duplicate: true };
    if (/constraint/i.test(error.message)) invalid();
    throw error;
  }
  return {
    duplicate: false,
    groups: file.data.groups.length,
    accounts: file.data.personal_accounts.length,
  };
}
