import test from "node:test";
import assert from "node:assert/strict";
import { environment, client, register } from "./support/database.mjs";

test("Debt simplification is a shared, owner-managed preference scoped to one group", async () => {
  const env = environment();
  const owner = client(env, "owner");
  const member = client(env, "member");
  await register(owner, "owner@example.com", "مدیر");
  await register(member, "member@example.com", "عضو");
  const create = async (name) =>
    (await owner("/groups", "POST", { name, currency: "IRT" })).data.id;
  const group = "/groups/" + (await create("سفر"));
  const other = "/groups/" + (await create("خانه"));
  const detail = async (actor, path) => (await actor(path)).data.group;
  const settings = { name: "سفر", archived: false };
  const created = await detail(owner, group);
  assert.equal(created.simplify_debts, 0);
  assert.equal(
    (await member("/join", "POST", { invite: created.invite })).status,
    200,
  );
  assert.equal(
    (await member(group, "PUT", { ...settings, simplify_debts: true })).status,
    403,
  );
  assert.equal(
    (await owner(group, "PUT", { ...settings, simplify_debts: true })).status,
    200,
  );
  assert.equal((await detail(member, group)).simplify_debts, 1);
  assert.equal((await detail(owner, other)).simplify_debts, 0);

  // An older client can rename a group without resetting a newer setting.
  assert.equal(
    (await owner(group, "PUT", { ...settings, name: "سفر دوم" })).status,
    200,
  );
  assert.equal((await detail(member, group)).simplify_debts, 1);
  assert.equal(
    (await owner(group, "PUT", { ...settings, simplify_debts: "false" }))
      .status,
    400,
  );
  assert.equal(
    (await owner(group, "PUT", { ...settings, simplify_debts: false })).status,
    200,
  );
  assert.equal((await detail(member, group)).simplify_debts, 0);
  env.db.close();
});
