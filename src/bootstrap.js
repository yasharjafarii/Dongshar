import { overview } from "./overview.js";
import { peopleListData, personalDetailData } from "./personal.js";

function decode(e) {
  return {
    ...e,
    allocations: JSON.parse(e.allocations),
    payers: JSON.parse(e.payers),
  };
}

export async function meData({ env, user, all }) {
  return {
    user,
    groups: await all(
      env,
      "SELECT g.*,(SELECT COUNT(*) FROM group_participants WHERE group_id=g.id AND removed=0) AS member_count FROM groups g JOIN members m ON m.group_id=g.id WHERE m.user_id=? ORDER BY g.created_at DESC",
      user.id,
    ),
  };
}

export async function groupDetailData({ env, user, one, all }, id) {
  const group = await one(
    env,
    "SELECT g.*,(SELECT p.id FROM group_participants p WHERE p.group_id=g.id AND p.user_id=m.user_id) AS my_member_id FROM groups g JOIN members m ON m.group_id=g.id WHERE g.id=? AND m.user_id=?",
    id,
    user.id,
  );
  if (!group) return null;
  const [members, expenses, settlements, activity, recurring] =
    await Promise.all([
      all(
        env,
        "SELECT p.id,COALESCE(u.name,p.name) AS name,p.user_id,p.contact_id,p.removed FROM group_participants p LEFT JOIN users u ON u.id=p.user_id WHERE p.group_id=? ORDER BY p.rowid",
        id,
      ),
      all(
        env,
        "SELECT id,group_id,creator,title,amount,currency,date,category,note,mode,allocations,payers,version,deleted,created_at,(receipt IS NOT NULL) AS has_receipt FROM expenses WHERE group_id=? AND deleted=0 ORDER BY date DESC,created_at DESC",
        id,
      ),
      all(
        env,
        "SELECT * FROM settlements WHERE group_id=? AND deleted=0 ORDER BY date DESC",
        id,
      ),
      all(
        env,
        "SELECT a.*,COALESCE(a.imported_author,u.name) AS name FROM activity a JOIN users u ON u.id=a.user_id WHERE a.group_id=? ORDER BY a.created_at DESC LIMIT 100",
        id,
      ),
      all(
        env,
        "SELECT id,template,cadence,next_date,active FROM recurring WHERE group_id=? AND active=1",
        id,
      ),
    ]);
  return {
    group,
    members,
    expenses: expenses.map(decode),
    settlements,
    activity,
    recurring: recurring.map((x) => ({
      ...x,
      template: JSON.parse(x.template),
    })),
  };
}

// Everything the app needs to render a view, in a single network round trip.
export async function bootstrapData(ctx, { groupId, personId } = {}) {
  const [me, people, overall, group, person] = await Promise.all([
    meData(ctx),
    peopleListData(ctx),
    overview(ctx),
    groupId ? groupDetailData(ctx, groupId) : null,
    personId ? personalDetailData(ctx, personId) : null,
  ]);
  const data = {
    user: me.user,
    groups: me.groups,
    people,
    overview: overall.people,
  };
  if (groupId) data.group = group;
  if (personId) data.person = person;
  return data;
}
