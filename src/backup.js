// Explicit field lists prevent credentials and invitation tokens entering exports.
const groupScope =
  "group_id IN (SELECT group_id FROM members WHERE user_id=?1)";
const accountScope =
  "account_id IN (SELECT id FROM personal_accounts WHERE owner=?1 OR peer_user_id=?1)";
const paymentScope =
  "payment_id IN (SELECT id FROM settlements WHERE " +
  groupScope +
  ") OR payment_id IN (SELECT id FROM personal_entries WHERE " +
  accountScope +
  ")";
const closureScope =
  "((scope='group' AND source_id IN (SELECT id FROM expenses WHERE " +
  groupScope +
  ")) OR (scope='person' AND source_id IN (SELECT id FROM personal_entries WHERE " +
  accountScope +
  ")))";
const tables = [
  [
    "groups",
    "id name emoji currency owner archived simplify_debts defaults created_at",
    "id IN (SELECT group_id FROM members WHERE user_id=?1)",
  ],
  ["members", "group_id user_id", groupScope],
  ["group_participants", "group_id id user_id name removed", groupScope],
  [
    "expenses",
    "id group_id creator title amount currency date category note mode allocations payers receipt version deleted created_at",
    groupScope,
  ],
  [
    "settlements",
    "id group_id sender receiver amount currency date creator deleted",
    groupScope,
  ],
  [
    "comments",
    "id expense_id user_id body created_at",
    "expense_id IN (SELECT id FROM expenses WHERE " + groupScope + ")",
  ],
  ["activity", "id group_id user_id message created_at", groupScope],
  [
    "recurring",
    "id group_id creator template cadence next_date active calendar",
    groupScope,
  ],
  ["imports", "id group_id user_id count created_at", groupScope],
  [
    "personal_accounts",
    "id owner name currency peer_user_id archived created_at",
    "owner=?1 OR peer_user_id=?1",
  ],
  [
    "personal_entries",
    "id account_id creator kind title amount currency payer owner_share owner_delta date note version deleted created_at",
    accountScope,
  ],
  [
    "personal_activity",
    "id account_id user_id message created_at",
    accountScope,
  ],
  [
    "item_settlements",
    "source_key scope source_id payment_id creator created_at",
    paymentScope,
  ],
  ["batch_payments", "payment_id batch_id scope", paymentScope],
  ["bulk_item_closures", "item_key batch_id scope source_id", closureScope],
  [
    "settlement_batches",
    "id owner reversed created_at",
    "id IN (SELECT batch_id FROM batch_payments WHERE " +
      paymentScope +
      ") OR id IN (SELECT batch_id FROM bulk_item_closures WHERE " +
      closureScope +
      ")",
  ],
];

export async function accountBackup(env, user) {
  const sections = tables.map(([table, fields, where]) => {
    const pairs = fields
      .split(" ")
      .map((field) =>
        table === "personal_accounts" && field === "name"
          ? "'name',CASE WHEN owner=?1 THEN name ELSE (SELECT name FROM users WHERE users.id=personal_accounts.owner) END"
          : `'${field}',${field}`,
      );
    if (table === "group_participants")
      pairs.push(
        "'contact_id',CASE WHEN contact_id IN (SELECT id FROM personal_accounts WHERE owner=?1) THEN contact_id ELSE NULL END",
      );
    if (table === "settlement_batches")
      pairs.push("'person',CASE WHEN owner=?1 THEN person ELSE NULL END");
    if (["comments", "activity", "personal_activity"].includes(table))
      pairs.push(
        `'author_name',COALESCE(imported_author,(SELECT name FROM users WHERE id=${table}.user_id))`,
      );
    if (table === "personal_accounts") {
      pairs.push(
        "'personal_note',CASE WHEN owner=?1 THEN personal_note ELSE '' END",
      );
      pairs.push(
        "'owner_name',(SELECT name FROM users WHERE users.id=personal_accounts.owner)",
      );
      pairs.push(
        "'peer_name',(SELECT name FROM users WHERE users.id=personal_accounts.peer_user_id)",
      );
    }
    return env.DB.prepare(
      `SELECT json_object(${pairs.join(",")}) AS row FROM ${table} WHERE ${where}`,
    ).bind(user.id);
  });
  // A transactional read batch keeps the snapshot consistent without packing all receipts into a single D1 row.
  const results = await env.DB.batch(sections);
  return {
    format: "dongshar-account-backup",
    version: 1,
    exported_at: new Date().toISOString(),
    user: { id: user.id, name: user.name, email: user.email },
    date_format: "ISO-8601",
    description:
      "بکاپ حساب دنگشار؛ قابل ورود از بخش تنظیمات به یک حساب دیگر. فایل رمزگذاری نشده است.",
    data: Object.fromEntries(
      tables.map(([name], i) => [
        name,
        results[i].results.map((r) => JSON.parse(r.row)),
      ]),
    ),
  };
}
