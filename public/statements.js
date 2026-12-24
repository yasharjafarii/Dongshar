import { currencies } from "./ledger.js";
import { displayDay } from "./jalali.js";
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const amount = (v, c) =>
  `${new Intl.NumberFormat("fa-IR").format(v / 10 ** currencies[c].digits)} <small>${esc(currencies[c].label)}</small>`;
export async function renderPublicStatement(token) {
  const app = document.getElementById("app");
  document.title = "صورتحساب فقط‌خواندنی — دنگشار";
  let robots = document.createElement("meta");
  robots.name = "robots";
  robots.content = "noindex,nofollow,noarchive";
  document.head.append(robots);
  let ref = document.createElement("meta");
  ref.name = "referrer";
  ref.content = "no-referrer";
  document.head.append(ref);
  const shell = (body) =>
    `<main class="statement-page"><header class="between"><a class="logo" href="/" aria-label="دنگشار"><img src="/icon.svg" alt="">دنگشار</a>${window.dongTheme.controls()}</header>${body}<footer class="footer">این لینک اجازهٔ تغییر حساب، عضویت در گروه یا ورود به حساب کاربری را نمی‌دهد.<br>این سایت و برنامه توسط یاشار جعفری ساخته شده است.</footer></main>`;
  app.innerHTML = shell('<div class="empty">در حال دریافت صورتحساب…</div>');
  try {
    const r = await fetch("/api/public/" + encodeURIComponent(token), {
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    const d = await r.json();
    if (!r.ok) throw Error(d.error || "گزارش در دسترس نیست");
    const isGroupLink = d.scope === "group",
      isOverviewLink = d.scope === "overview",
      groupTitle =
        d.sections.find((s) => s.kind === "group")?.title || "گروه",
      transferItems = (transfers = {}) =>
        Object.entries(transfers).flatMap(([currency, items]) =>
          (items || []).map((t) => ({ ...t, currency })),
        ),
      transferList = (transfers, title) => {
        const items = transferItems(transfers);
        return `<div class="statement-transfers"><h3>${title}</h3>${
          items.length
            ? `<ul>${items
                .map(
                  (t) =>
                    `<li class="${t.direction === "owes" ? "negative" : "positive"}">${
                      t.direction === "owes"
                        ? `شما به ${esc(t.counterparty)} بدهکارید: ${amount(t.amount, t.currency)}`
                        : `${esc(t.counterparty)} به شما بدهکار است: ${amount(t.amount, t.currency)}`
                    }</li>`,
                )
                .join("")}</ul>`
            : '<p class="small muted">در حال حاضر حساب مستقیم شما با اعضای این گروه تسویه است.</p>'
        }</div>`;
      };
    const allTransfers = {};
    const allOptimized = {};
    for (const s of d.sections)
      for (const [c, items] of Object.entries(s.transfers || {}))
        (allTransfers[c] ||= []).push(...items);
    for (const s of d.sections)
      for (const [c, items] of Object.entries(s.optimized_transfers || {}))
        (allOptimized[c] ||= []).push(...items);
    const sums = (bs, groupMode = false, summary = false) =>
      Object.entries(bs)
        .map(
          ([c, n]) =>
            `<div class="statement-amount ${n < 0 ? "negative" : "positive"}"><strong>${amount(Math.abs(n), c)}</strong><span class="small">${
              groupMode
                ? n > 0
                  ? "در مجموع از اعضای گروه طلبکارید"
                  : n < 0
                    ? "در مجموع به اعضای گروه بدهکارید"
                    : "ماندهٔ خالص شما در این گروه صفر است"
                : isOverviewLink && summary
                  ? n > 0
                    ? "در مجموع طلبکارید"
                    : n < 0
                      ? "در مجموع بدهکارید"
                      : "ماندهٔ خالص صفر است؛ جزئیات را ببینید"
                  : n > 0
                    ? `از ${esc(d.host_name)} طلبکارید`
                    : n < 0
                      ? `به ${esc(d.host_name)} بدهکارید`
                    : summary && isOverviewLink
                      ? "ماندهٔ خالص صفر است؛ دفترها را جدا بررسی کنید"
                      : "این دفتر تسویه است"
            }</span></div>`,
        )
        .join("") || '<p class="muted small">هنوز تراکنشی ثبت نشده است.</p>';
    app.innerHTML = shell(
      `<div class="intro"><span class="pill">فقط مشاهده · بدون نیاز به عضویت</span><h1>${
        isGroupLink
          ? `${esc(d.viewer_name)}، صورتحساب شما در گروه ${esc(groupTitle)}`
          : `${esc(d.viewer_name)}، ${isOverviewLink ? "کل حساب شما در گروه‌های مشترک و دفترهای شخصی" : "حساب شما با " + esc(d.host_name)}`
      }</h1><p class="muted">آخرین وضعیت ثبت‌شده · ${displayDay(d.generated_at)}</p></div><section class="card statement-summary"><h2>${
        isGroupLink
          ? `خلاصهٔ حساب شما در گروه ${esc(groupTitle)}`
          : isOverviewLink ? "جمع دفترهای شخصی و سهم شما در همهٔ گروه‌های مشترک" : `خلاصهٔ حساب با ${esc(d.host_name)}`
      }</h2>${isOverviewLink ? `<p class="notice">در دفترهای شخصی حساب شما با ${esc(d.host_name)} و در گروه‌ها حساب شما با همهٔ اعضای همان گروه نمایش داده می‌شود. هر ارز جداست. پیشنهادهای پرداختِ کم‌تعداد ممکن است طرف پرداخت را نسبت به بدهی مستقیم تغییر دهند و تا زمان پرداخت واقعی، تراکنش ثبت‌شده نیستند.</p>` : ""}${sums(d.balances, isGroupLink, true)}${
        isGroupLink ? transferList(allOptimized, "پیشنهاد پرداخت‌های کم‌تعداد برای شما") + `<details><summary>بدهی و طلب مستقیمِ ثبت‌شده</summary>${transferList(allTransfers, "حساب مستقیم با اعضا")}</details>` : ""
      }</section>${d.sections
        .map(
          (s) =>
            `<section class="card statement-section"><div class="card-head"><h2>${s.kind === "group" ? "گروه: " : ""}${esc(s.title)}</h2><span class="pill">${
               s.kind === "group"
                 ? isGroupLink
                   ? "صورتحساب عضو در گروه"
                  : isOverviewLink
                    ? "حساب شما با اعضای گروه"
                    : "حساب مستقیم در گروه"
                 : "دفتر شخصی"
            }${isOverviewLink && s.archived ? " · بایگانی‌شده" : ""}</span></div><div class="card-body">${sums(s.balances, (isGroupLink || isOverviewLink) && s.kind === "group")}${s.kind === "group" && isOverviewLink ? `${transferList(s.optimized_transfers, "پیشنهاد تسویهٔ این گروه با پرداخت‌های کم‌تعداد")}${Object.values(s.optimization_exact || {}).includes(false) ? '<p class="help">برای گروه بزرگ، این یک پیشنهاد کم‌تعداد است و حداقل مطلق تضمین نمی‌شود.</p>' : ""}` : ""}${
              s.kind === "group"
                ? `<p class="notice">${
                    isGroupLink
                      ? "این بخش ماندهٔ خالص شما در گروه و حساب مستقیم شما با هر عضو را بر اساس هزینه‌ها و تسویه‌های ثبت‌شده نشان می‌دهد؛ بدهی یک عضو به شما به‌خاطر بدهی شخص سوم به او تغییر داده نمی‌شود. ردیف‌ها فقط هزینه‌ها و پرداخت‌های مشترک شما با فرستندهٔ لینک را نشان می‌دهند؛ جمع آن‌ها لزوماً برابر ماندهٔ شما در گروه نیست. حساب، یادداشت‌ها، رسیدها و ریز تراکنش‌های سایر اعضا نمایش داده نمی‌شود."
                      : isOverviewLink
                        ? "ماندهٔ این گروه سهم خالص شما از همهٔ اعضاست. پیشنهاد بالا برای کم‌کردن تعداد پرداخت‌هاست و ممکن است با بدهی مستقیم متفاوت باشد. ردیف‌ها فقط هزینه‌ها و پرداخت‌های مشترک شما با فرستندهٔ لینک را نشان می‌دهند، نه ریز حساب دیگران."
                        : "ماندهٔ این بخش، حساب مستقیم شما و فرستنده پس از هزینه‌های مشترک و تسویه‌های بین شماست. ردیف‌ها فقط هزینه‌های مشترک این دو نفر و پرداخت‌های بین آن‌ها را نشان می‌دهند؛ در هزینه‌های چندنفره جمع ردیف‌ها ممکن است با ماندهٔ مستقیم برابر نباشد. حساب سایر اعضا نمایش داده نمی‌شود."
                  }</p>`
                : ""
            }${isOverviewLink && s.rows.length ? `<details class="statement-rows"><summary>ریز تراکنش‌های این دفتر (${new Intl.NumberFormat("fa-IR").format(s.rows.length)})</summary>` : ""}${s.rows.map((e) => `<article class="statement-row"><div class="between"><h3>${esc(e.title)}</h3><strong>${amount(e.total, e.currency)}</strong></div><p class="small muted">${displayDay(e.date)} · ${e.kind === "expense" ? "هزینهٔ مشترک" : "پرداخت / تسویه"}</p><div class="statement-details"><div>پرداخت شما: ${amount(e.viewer_paid, e.currency)}</div><div>پرداخت ${esc(d.host_name)}: ${amount(e.host_paid, e.currency)}</div>${e.kind === "expense" ? `<div>سهم شما: ${amount(e.viewer_share, e.currency)}</div><div>سهم ${esc(d.host_name)}: ${amount(e.host_share, e.currency)}</div>` : ""}</div>${e.note ? `<p class="wrap small">${esc(e.note)}</p>` : ""}</article>`).join("") || '<p class="empty small">تراکنش مشترکی در این بخش ثبت نشده است.</p>'}${isOverviewLink && s.rows.length ? "</details>" : ""}</div></section>`,
        )
        .join("")}<p class="help">اعتبار لینک تا ${displayDay(new Date(d.expires).toISOString())} است. اطلاعات با تازه‌سازی صفحه به‌روز می‌شود.</p>`,
    );
  } catch (e) {
    app.innerHTML = shell(
      `<section class="card empty"><h1>صورتحساب در دسترس نیست</h1><p>${esc(e.message)}</p><p class="small muted">برای دریافت لینک جدید با فرستنده تماس بگیرید.</p></section>`,
    );
  }
}
export function createStatementUI(ctx) {
  const { S, api, showModal, modal, guard, toast, num, day, refresh } = ctx;
  let scope = null;
  async function manage(value) {
    if (!guard()) return;
    scope = value;
    const q = new URLSearchParams(value),
      r = await api("/statements?" + q);
    showModal(
      "لینک مشاهدهٔ صورتحساب",
      `<p>دوستتان با این لینک بدون ورود یا عضویت، حساب خودش را می‌بیند و نمی‌تواند چیزی تغییر دهد.</p><div class="notice">${value.scope === "overview" ? "در هر گروه مشترک، به او نشان می‌دهیم چقدر و به کدام عضو باید بپردازد یا از کدام عضو بگیرد؛ پیشنهاد پرداخت‌ها برای کم‌شدن تعداد تراکنش‌هاست و ممکن است با بدهی مستقیم فرق کند. جمع گروه‌ها و دفترهای شخصی به تفکیک ارز دیده می‌شود؛ ریز حساب دیگران، یادداشت خصوصی، رسید و نظر نمایش داده نمی‌شود." : value.scope === "person" ? "حساب شخصی و حساب مستقیم این دوست در گروه‌های مشترک (پس از هزینه‌های مشترک و تسویه‌های بین شما دو نفر) در گزارش می‌آید." : "صورتحساب عضو انتخاب‌شده در گروه، با پیشنهاد پرداخت‌های کم‌تعداد و بدهی مستقیم به اعضا نمایش داده می‌شود؛ ریز ردیف‌ها فقط هزینه‌های مشترک او با فرستندهٔ لینک است. یادداشت خصوصی مخاطب، رسیدها، نظرها و ریز حساب سایر اعضا نمایش داده نمی‌شود."} دارندهٔ لینک می‌تواند آن را باز کند؛ فقط برای همان شخص بفرستید.</div>${r.links.map((l) => `<div class="between"><span class="small">لینک فعال تا ${day(new Date(l.expires).toISOString())}</span><button class="btn danger" data-action="statement-revoke" data-id="${l.id}">باطل کردن لینک</button></div>`).join("")}<div class="field"><label for="statement-days">اعتبار لینک</label><select id="statement-days"><option value="7">۷ روز</option><option value="30" selected>۳۰ روز</option><option value="90">۹۰ روز</option></select></div><p class="help">ساخت لینک جدید، لینک قبلی همین گزارش را باطل می‌کند.</p><div class="form-actions"><button class="btn secondary" data-action="close">بستن</button><button class="btn primary" data-action="statement-create">ساخت لینک فقط‌خواندنی</button></div>`,
    );
  }
  async function click(el) {
    const a = el.dataset.action;
    if (!a.startsWith("statement-") && a !== "group-add-friend") return false;
    if (a === "statement-overview") {
      await manage({ scope: "overview", person_key: el.dataset.person });
    } else if (a === "statement-person") {
      await manage({ scope: "person", account_id: S.personId });
    } else if (a === "statement-group") {
      if (!guard()) return true;
      const self = S.data.group.my_member_id || S.user.id;
      showModal(
        "صورتحساب کدام عضو؟",
        `<p class="muted small">برای هر عضو می‌توانید لینک «کل حساب با شما» در همهٔ دفترها، یا لینک «فقط این گروه» بسازید.</p>${
          S.data.members
            .filter((m) => m.id !== self)
            .map((m) => {
              const overall = S.overview?.find((p) =>
                p.groups.some(
                  (g) => g.id === S.selected && g.participant_id === m.id,
                ),
              );
              return `${overall ? `<button class="expense-row" data-action="statement-overview" data-person="${esc(overall.id)}"><strong>کل حساب با ${esc(m.name)}</strong><span class="small muted">شخصی + همهٔ گروه‌ها ←</span></button>` : ""}<button class="expense-row" data-action="statement-group-member" data-id="${m.id}"><strong>${esc(m.name)} · فقط این گروه</strong><span class="small muted">ساخت یا مدیریت لینک ←</span></button>`;
            })
            .join("") ||
          '<p class="empty">ابتدا یک دوست به گروه اضافه کنید.</p>'
        }`,
      );
    } else if (a === "statement-group-member")
      await manage({
        scope: "group",
        group_id: S.selected,
        participant_id: el.dataset.id,
      });
    else if (a === "statement-create") {
      el.disabled = true;
      try {
        const r = await api("/statements", "POST", {
          ...scope,
          days: Number(document.getElementById("statement-days").value),
        });
        showModal(
          "لینک صورتحساب آماده است",
          `<p class="small muted">فقط‌خواندنی، بدون ثبت‌نام · اعتبار تا ${day(new Date(r.expires).toISOString())}</p><label for="statement-link">لینک مشاهدهٔ صورتحساب</label><input id="statement-link" dir="ltr" readonly value="${esc(location.origin + "/#statement=" + r.token)}"><div class="form-actions"><button class="btn danger" data-action="statement-revoke" data-id="${r.id}">باطل کردن لینک</button><button class="btn primary" data-action="statement-copy">کپی لینک</button></div>`,
        );
      } catch (error) {
        el.disabled = false;
        throw error;
      }
    } else if (a === "statement-copy") {
      const input = document.getElementById("statement-link");
      try {
        await navigator.clipboard.writeText(input.value);
        toast("لینک صورتحساب کپی شد");
      } catch {
        input.select();
        toast("لینک را کپی کنید");
      }
    } else if (a === "statement-revoke") {
      el.disabled = true;
      try {
        await api("/statements/" + el.dataset.id, "DELETE");
        modal.close();
        toast("لینک باطل شد");
      } catch (error) {
        el.disabled = false;
        throw error;
      }
    } else if (a === "group-add-friend") {
      if (!guard()) return true;
      const candidates = S.people.filter(
        (p) =>
          !p.archived &&
          !S.data.members.some(
            (m) =>
              (!m.removed && m.contact_id === p.id) ||
              (!m.removed &&
                p.counterparty_id &&
                m.user_id === p.counterparty_id),
          ),
      );
      showModal(
        "افزودن از دوستان من",
        `<p class="muted small">دوستِ بدون حساب هم می‌تواند در تقسیم هزینه‌ها حضور داشته باشد. دوست متصل به حساب دنگشار، به گروه دسترسی خواهد داشت.</p>${candidates.map((p) => `<button class="expense-row" data-action="statement-add-member" data-id="${p.id}"><strong>${esc(p.name)}</strong><span class="small muted">${p.shared ? "عضو دارای حساب" : "عضو دستی، بدون دعوت"} · افزودن +</span></button>`).join("") || '<p class="empty">دوست جدیدی برای افزودن ندارید. از بخش دوستان یک نفر اضافه کنید.</p>'}`,
      );
    } else if (a === "statement-add-member") {
      el.disabled = true;
      await api("/groups/" + S.selected + "/members", "POST", {
        account_id: el.dataset.id,
      });
      modal.close();
      await refresh();
      toast("دوست به گروه اضافه شد");
    }
    return true;
  }
  return { click };
}
