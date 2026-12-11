import {
  jalaliParts,
  fromJalali,
  jalaliDays,
  toJalali,
  faDigits,
  months,
} from "./jalali.js";
document.addEventListener("click", (e) => {
  const button = e.target.closest("[data-calendar]");
  if (!button) return;
  const input = document.getElementById(button.dataset.calendar);
  let initial;
  try {
    initial = fromJalali(input.value);
  } catch {
    initial = new Date().toLocaleDateString("en-CA", {
      timeZone: "Asia/Tehran",
    });
  }
  const selectedDate = jalaliParts(initial);
  let { year, month } = selectedDate;
  const dialog = document.createElement("dialog");
  dialog.className = "calendar-dialog";
  dialog.setAttribute("aria-label", "تقویم شمسی");
  document.body.append(dialog);
  function render() {
    const first = fromJalali(`${year}/${month}/1`),
      offset = (new Date(first + "T12:00:00Z").getUTCDay() + 1) % 7;
    dialog.innerHTML = `<div class="modal-head"><h2>انتخاب تاریخ شمسی</h2><button type="button" class="iconbtn" data-close aria-label="بستن تقویم">×</button></div><div class="modal-body"><div class="calendar-toolbar"><button type="button" class="iconbtn" data-step="-1" aria-label="ماه قبل">→</button><select aria-label="ماه شمسی" data-month>${months.map((n, i) => `<option value="${i + 1}" ${month === i + 1 ? "selected" : ""}>${n}</option>`).join("")}</select><input aria-label="سال شمسی" data-year inputmode="numeric" value="${faDigits(year)}" maxlength="4"><button type="button" class="iconbtn" data-step="1" aria-label="ماه بعد">←</button></div><div class="calendar-grid">${["ش", "ی", "د", "س", "چ", "پ", "ج"].map((n) => `<span class="muted small">${n}</span>`).join("")}${"<span></span>".repeat(offset)}${Array.from(
      { length: jalaliDays(year, month) },
      (_, i) => {
        const d = i + 1;
        const selected = year === selectedDate.year && month === selectedDate.month && d === selectedDate.day;
        return `<button type="button" class="calendar-day ${selected ? "selected" : ""}" aria-pressed="${selected}" data-day="${d}" aria-label="${faDigits(d)} ${months[month - 1]} ${faDigits(year)}">${faDigits(d)}</button>`;
      },
    ).join(
      "",
    )}</div><button type="button" class="btn soft" data-today>امروز</button><p class="error" role="alert"></p></div>`;
  }
  dialog.addEventListener("click", (event) => {
    const el = event.target.closest("button");
    if (!el) return;
    if (el.hasAttribute("data-close")) dialog.close();
    if (el.dataset.step) {
      if ((year === 1200 && month === 1 && el.dataset.step === "-1") ||
          (year === 1600 && month === 12 && el.dataset.step === "1")) return;
      month += Number(el.dataset.step);
      if (month === 0) {
        month = 12;
        year--;
      }
      if (month === 13) {
        month = 1;
        year++;
      }
      render();
      dialog.querySelector(`[data-step="${el.dataset.step}"]`).focus();
    }
    if (el.dataset.day || el.hasAttribute("data-today")) {
      const iso = el.dataset.day
        ? fromJalali(`${year}/${month}/${el.dataset.day}`)
        : new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Tehran" });
      input.value = toJalali(iso, true);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      dialog.close();
    }
  });
  dialog.addEventListener("change", (event) => {
    if (event.target.hasAttribute("data-month")) {
      month = Number(event.target.value);
      render();
      dialog.querySelector("[data-month]").focus();
    }
    if (event.target.hasAttribute("data-year")) {
      const n = Number(
        event.target.value
          .replace(/[۰-۹]/g, (c) => "۰۱۲۳۴۵۶۷۸۹".indexOf(c))
          .replace(/[٠-٩]/g, (c) => "٠١٢٣٤٥٦٧٨٩".indexOf(c)),
      );
      if (Number.isInteger(n) && n >= 1200 && n <= 1600) {
        year = n;
        render();
        dialog.querySelector("[data-year]").focus();
      } else
        dialog.querySelector(".error").textContent =
          "سال باید بین ۱۲۰۰ تا ۱۶۰۰ باشد";
    }
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    input.focus();
  });
  render();
  dialog.showModal();
});
