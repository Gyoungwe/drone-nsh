var W = Object.defineProperty;
var z = (e, t, r) => t in e ? W(e, t, { enumerable: !0, configurable: !0, writable: !0, value: r }) : e[t] = r;
var c = (e, t, r) => z(e, typeof t != "symbol" ? t + "" : t, r);
const l = class l {
  constructor(t) {
    c(this, "_date");
    if (t instanceof l)
      this._date = new Date(t.toDate());
    else if (t instanceof Date)
      this._date = new Date(t);
    else if (typeof t == "string" || typeof t == "number")
      if (typeof t == "string") {
        const r = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        r ? this._date = new Date(
          parseInt(r[1], 10),
          parseInt(r[2], 10) - 1,
          parseInt(r[3], 10)
        ) : isNaN(new Date(t).getTime()) ? this._date = new Date(t.replace(/-/g, "/")) : this._date = new Date(t);
      } else
        this._date = new Date(t);
    else
      this._date = /* @__PURE__ */ new Date();
  }
  toDate() {
    return this._date;
  }
  isValid() {
    return !isNaN(this._date.getTime());
  }
  diff(t, r = "day") {
    const a = new l(t).toDate();
    switch (r) {
      case "year":
        return this._date.getFullYear() - a.getFullYear();
      case "month":
        return (this._date.getFullYear() - a.getFullYear()) * 12 + (this._date.getMonth() - a.getMonth());
      case "day":
      default:
        return Math.floor(
          (Date.UTC(
            this._date.getFullYear(),
            this._date.getMonth(),
            this._date.getDate()
          ) - Date.UTC(
            a.getFullYear(),
            a.getMonth(),
            a.getDate()
          )) / (1e3 * 60 * 60 * 24)
        );
    }
  }
  startOf(t) {
    const r = new Date(this._date);
    switch (t) {
      case "year":
        r.setMonth(0), r.setDate(1), r.setHours(0, 0, 0, 0);
        break;
      case "month":
        r.setDate(1), r.setHours(0, 0, 0, 0);
        break;
      case "day":
        r.setHours(0, 0, 0, 0);
        break;
    }
    return new l(r);
  }
  endOf(t) {
    const r = new Date(this._date);
    switch (t) {
      case "year":
        r.setMonth(11), r.setDate(31), r.setHours(23, 59, 59, 999);
        break;
      case "month":
        r.setDate(
          new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate()
        ), r.setHours(23, 59, 59, 999);
        break;
      case "day":
        r.setHours(23, 59, 59, 999);
        break;
    }
    return new l(r);
  }
  add(t, r) {
    const a = new Date(this._date);
    switch (r) {
      case "year":
        a.setFullYear(a.getFullYear() + t);
        break;
      case "month":
        a.setMonth(a.getMonth() + t);
        break;
      case "day":
        a.setDate(a.getDate() + t);
        break;
    }
    return new l(a);
  }
  subtract(t, r) {
    return this.add(-t, r);
  }
  format(t) {
    const r = {
      YYYY: this._date.getFullYear(),
      MM: (this._date.getMonth() + 1).toString().padStart(2, "0"),
      DD: this._date.getDate().toString().padStart(2, "0"),
      HH: this._date.getHours().toString().padStart(2, "0"),
      mm: this._date.getMinutes().toString().padStart(2, "0"),
      ss: this._date.getSeconds().toString().padStart(2, "0"),
      dddd: l.daysOfWeek[this._date.getDay()]
    };
    return t.replace(/YYYY|MM|DD|HH|mm|ss|dddd/g, (a) => r[a].toString());
  }
  year(t) {
    if (t === void 0) return this._date.getFullYear();
    const r = new Date(this._date);
    return r.setFullYear(t), new l(r);
  }
  month(t) {
    if (t === void 0) return this._date.getMonth();
    const r = new Date(this._date);
    return r.setMonth(t), new l(r);
  }
  date(t) {
    if (t === void 0) return this._date.getDate();
    const r = new Date(this._date);
    return r.setDate(t), new l(r);
  }
  day(t) {
    if (t === void 0)
      return this._date.getDay();
    {
      const r = this._date.getDay(), a = t - r, o = new Date(this._date);
      return o.setDate(this._date.getDate() + a), new l(o);
    }
  }
  isBefore(t) {
    const r = new l(t).toDate();
    return this._date.getTime() < r.getTime();
  }
  isAfter(t) {
    const r = new l(t).toDate();
    return this._date.getTime() > r.getTime();
  }
  isSame(t, r = "day") {
    const a = new l(t).toDate();
    switch (r) {
      case "year":
        return this._date.getFullYear() === a.getFullYear();
      case "month":
        return this._date.getFullYear() === a.getFullYear() && this._date.getMonth() === a.getMonth();
      case "day":
      default:
        return this._date.getFullYear() === a.getFullYear() && this._date.getMonth() === a.getMonth() && this._date.getDate() === a.getDate();
    }
  }
  isBetween(t, r, a) {
    const o = new l(t).startOf(a).toDate(), n = new l(r).endOf(a).toDate(), s = this.toDate();
    return s >= o && s <= n;
  }
};
c(l, "daysOfWeek", [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
]);
let F = l;
const _ = (e) => new F(e), w = (e) => _(e).startOf("day"), b = (e, t) => {
  e = w(e), t = w(t);
  const r = t.diff(e, "day");
  return Array.from({ length: r + 1 }, (a, o) => e.add(o, "day"));
}, V = {
  // 1999 元旦 1 天、春节、劳动节、国庆节放假 3天
  1999: {
    "New Year's Day,元旦": 1,
    "Spring Festival,春节": 3,
    "Labour Day,劳动节": 3,
    "National Day,国庆节": 3
  },
  // 2008 劳动节改为 1 天，增加清明、端午、中秋各 1 天
  2008: {
    "Tomb-sweeping Day,清明": 1,
    "Labour Day,劳动节": 1,
    "Dragon Boat Festival,端午": 1,
    "Mid-autumn Festival,中秋": 1
  },
  // 2014 春节剔除除夕，改为初一、二、三，依旧 3 天
  // 2015 增加 中国人民抗日战争暨世界反法西斯战争胜利70周年纪念日 1 天
  2015: {
    "Anti-Fascist 70th Day,中国人民抗日战争暨世界反法西斯战争胜利70周年纪念日": 1
  },
  // 2025 春节和劳动节 各增加 1 天
  2025: {
    "Spring Festival,春节": 4,
    "Labour Day,劳动节": 2
  }
};
class Z {
  constructor() {
    c(this, "dayDetails", {});
    c(this, "holidays", {});
    c(this, "workdays", {});
    c(this, "inLieuDays", {});
  }
  /** year at */
  y(t) {
    return this.dayDetails.year = t, this;
  }
  /** 查询某年 节假日天数 */
  getHolidayDays(t, r) {
    let a = 0;
    for (const [o, n] of Object.entries(V)) {
      if (parseInt(o) > t) break;
      n[r] !== void 0 && (a = n[r]);
    }
    return a;
  }
  mark(t) {
    return this.dayDetails.holiday = t, this;
  }
  save(t, r, a) {
    if (!this.dayDetails.year)
      throw new Error("should set year before saving holiday");
    if (!this.dayDetails.holiday)
      throw new Error("should set holiday before saving holiday");
    this.dayDetails.month = t, this.dayDetails.day = r, this.dayDetails.dayType = a;
    const o = _(`${this.dayDetails.year}-${t}-${r}`).format(
      "YYYY-MM-DD"
    ), n = this.getHolidayDays(
      this.dayDetails.year,
      this.dayDetails.holiday
    ), s = `${this.dayDetails.holiday},${n}`;
    return a === 2 ? this.holidays[o] = s : a === 1 ? this.workdays[o] = s : a === 3 && (this.inLieuDays[o] = s), this;
  }
  to(t, r) {
    if (!this.dayDetails.holiday || !this.dayDetails.year || !this.dayDetails.month || !this.dayDetails.day)
      throw new Error("should set year/month/day before saving holiday range");
    const a = _(
      `${this.dayDetails.year}-${this.dayDetails.month}-${this.dayDetails.day}`
    ), o = _(`${this.dayDetails.year}-${t}-${r}`);
    if (o.isBefore(a) || o.isSame(a))
      throw new Error("end date should be after start date");
    const n = this.getHolidayDays(
      this.dayDetails.year,
      this.dayDetails.holiday
    ), s = `${this.dayDetails.holiday},${n}`, d = o.diff(a, "day");
    for (let i = 1; i <= d; i++) {
      const h = a.add(i, "day").format("YYYY-MM-DD");
      this.dayDetails.dayType === 2 ? this.holidays[h] = s : this.dayDetails.dayType === 1 ? this.workdays[h] = s : this.dayDetails.dayType === 3 && (this.inLieuDays[h] = s);
    }
    return this;
  }
  /** work day */
  w(t, r) {
    return this.save(
      t,
      r,
      1
      /* Workday */
    );
  }
  /** rest */
  r(t, r) {
    return this.save(
      t,
      r,
      2
      /* Holiday */
    );
  }
  /** in-lieu */
  i(t, r) {
    return this.save(
      t,
      r,
      3
      /* InLieu */
    );
  }
  /** New Year's Day 元旦 */
  ny() {
    return this.mark(
      "New Year's Day,元旦"
      /* NY */
    );
  }
  /** Spring Festival 春节 */
  s() {
    return this.mark(
      "Spring Festival,春节"
      /* S */
    );
  }
  /** Tomb-sweeping Day 清明 */
  t() {
    return this.mark(
      "Tomb-sweeping Day,清明"
      /* T */
    );
  }
  /** Labour Day 五一 */
  l() {
    return this.mark(
      "Labour Day,劳动节"
      /* L */
    );
  }
  /** Dragon Boat Festival 端午 */
  d() {
    return this.mark(
      "Dragon Boat Festival,端午"
      /* D */
    );
  }
  /** National Day 国庆节 */
  n() {
    return this.mark(
      "National Day,国庆节"
      /* N */
    );
  }
  /** Mid-autumn Festival 中秋 */
  m() {
    return this.mark(
      "Mid-autumn Festival,中秋"
      /* M */
    );
  }
  /** Anti-Fascist 70th Day 中国人民抗日战争暨世界反法西斯战争胜利70周年纪念日 */
  a() {
    return this.mark(
      "Anti-Fascist 70th Day,中国人民抗日战争暨世界反法西斯战争胜利70周年纪念日"
      /* A */
    );
  }
}
const G = () => {
  const e = new Z();
  return e.y(2027).ny().r(1, 1).to(1, 3).s().r(2, 5).to(2, 13).w(1, 31).w(2, 14).i(2, 11).i(2, 12).t().r(4, 3).to(4, 5).l().r(5, 1).to(5, 5).w(5, 8).i(5, 5).d().r(6, 9).n().r(10, 1).to(10, 7).w(9, 26).w(10, 9).i(10, 6).i(10, 7).m().r(9, 15), e.y(2026).ny().r(1, 1).to(1, 3).w(1, 4).i(1, 2).s().r(2, 15).to(2, 23).w(2, 14).w(2, 28).i(2, 20).i(2, 23).t().r(4, 4).to(4, 6).l().r(5, 1).to(5, 5).w(5, 9).i(5, 5).d().r(6, 19).to(6, 21).m().r(9, 25).to(9, 27).n().r(10, 1).to(10, 7).w(9, 20).w(10, 10).i(10, 6).i(10, 7), e.y(2025).ny().r(1, 1).s().r(1, 28).to(2, 4).w(1, 26).w(2, 8).i(2, 3).i(2, 4).t().r(4, 4).to(4, 6).l().r(5, 1).to(5, 5).w(4, 27).i(5, 5).d().r(5, 31).to(6, 2).n().r(10, 1).to(10, 8).w(9, 28).w(10, 11).i(10, 7).i(10, 8).m().r(10, 6), e.y(2024).ny().r(1, 1).s().r(2, 10).to(2, 17).w(2, 4).w(2, 18).i(2, 15).to(2, 16).t().r(4, 4).to(4, 6).w(4, 7).i(4, 5).l().r(5, 1).to(5, 5).w(4, 28).w(5, 11).i(5, 2).to(5, 3).d().r(6, 10).m().r(9, 15).to(9, 17).w(9, 14).i(9, 16).n().r(10, 1).to(10, 7).w(9, 29).w(10, 12).i(10, 4).i(10, 7), e.y(2023).ny().r(1, 1).to(1, 2).s().r(1, 21).to(1, 27).w(1, 28).to(1, 29).i(1, 26).to(1, 27).t().r(4, 5).l().r(4, 29).to(5, 3).w(4, 23).w(5, 6).i(5, 2).to(5, 3).d().r(6, 22).to(6, 24).w(6, 25).i(6, 23).m().r(9, 29).n().r(9, 30).to(10, 6).w(10, 7).to(10, 8).i(10, 5).to(10, 6), e.y(2022).ny().r(1, 1).to(1, 3).s().r(1, 31).to(2, 6).w(1, 29).w(1, 30).i(2, 3).to(2, 4).t().r(4, 3).to(4, 5).w(4, 2).i(4, 4).l().r(4, 30).to(5, 4).w(4, 24).w(5, 7).i(5, 3).to(5, 4).d().r(6, 3).to(6, 5).m().r(9, 10).to(9, 12).n().r(10, 1).to(10, 7).w(10, 8).w(10, 9).i(10, 6).to(10, 7).ny().r(12, 31), e.y(2021).ny().r(1, 1).to(1, 3).s().r(2, 11).to(2, 17).w(2, 7).w(2, 20).i(2, 16).to(2, 17).t().r(4, 3).to(4, 5).l().r(5, 1).to(5, 5).w(4, 25).w(5, 8).i(5, 4).to(5, 5).d().r(6, 12).to(6, 14).m().r(9, 19).to(9, 21).w(9, 18).i(9, 20).n().r(10, 1).to(10, 7).w(9, 26).w(10, 9).i(10, 6).to(10, 7), e.y(2020).ny().r(1, 1).s().r(1, 24).to(2, 2).w(1, 19).i(1, 29).t().r(4, 4).to(4, 6).l().r(5, 1).to(5, 5).w(4, 26).w(5, 9).i(5, 4).to(5, 5).d().r(6, 25).to(6, 27).w(6, 28).i(6, 26).n().r(10, 1).to(10, 8).w(9, 27).w(10, 10).i(10, 7).to(10, 8), e.y(2019).ny().r(1, 1).s().r(2, 4).to(2, 10).w(2, 2).to(2, 3).i(2, 4).i(2, 8).t().r(4, 5).to(4, 7).l().r(5, 1).to(5, 4).w(4, 28).w(5, 5).i(5, 2).i(5, 3).d().r(6, 7).to(6, 9).m().r(9, 13).to(9, 15).n().r(10, 1).to(10, 7).w(9, 29).w(10, 12).i(10, 4).i(10, 7), e.y(2018).ny().r(1, 1).s().r(2, 15).to(2, 21).w(2, 11).w(2, 24).i(2, 19).to(2, 21).t().r(4, 5).to(4, 7).w(4, 8).i(4, 6).l().r(4, 29).to(5, 1).w(4, 28).i(4, 30).d().r(6, 18).n().r(10, 1).to(10, 7).w(9, 29).to(9, 30).i(10, 4).to(10, 5).m().r(9, 24).ny().r(12, 30).to(12, 31).w(12, 29).i(12, 31), e.y(2017).ny().r(1, 1).to(1, 2).s().r(1, 27).to(2, 2).w(1, 22).w(2, 4).i(2, 1).to(2, 2).t().r(4, 2).to(4, 4).w(4, 1).i(4, 3).l().r(5, 1).d().r(5, 28).to(5, 30).w(5, 27).i(5, 29).n().r(10, 1).to(10, 8).w(9, 30).i(10, 6).m().r(10, 4), e.y(2016).ny().r(1, 1).s().r(2, 7).to(2, 13).w(2, 6).w(2, 14).i(2, 11).to(2, 12).t().r(4, 4).l().r(5, 1).to(5, 2).d().r(6, 9).to(6, 11).w(6, 12).i(6, 10).m().r(9, 15).to(9, 17).w(9, 18).i(9, 16).n().r(10, 1).to(10, 7).w(10, 8).to(10, 9).i(10, 6).to(10, 7), e.y(2015).ny().r(1, 1).to(1, 3).w(1, 4).i(1, 2).s().r(2, 18).to(2, 24).w(2, 15).w(2, 28).i(2, 23).to(2, 24).t().r(4, 5).to(4, 6).l().r(5, 1).d().r(6, 20).r(6, 22).m().r(9, 27).n().r(10, 1).to(10, 7).w(10, 10).i(10, 7).a().r(9, 3).to(9, 4).w(9, 6).i(9, 4), e.y(2014).ny().r(1, 1).s().r(1, 31).to(2, 6).w(1, 26).w(2, 8).i(2, 5).to(2, 6).t().r(4, 5).to(4, 7).l().r(5, 1).to(5, 3).w(5, 4).i(5, 2).d().r(6, 2).m().r(9, 8).n().r(10, 1).to(10, 7).w(9, 28).w(10, 11).i(10, 6).to(10, 7), e.y(2013).ny().r(1, 1).to(1, 3).w(1, 5).to(1, 6).i(1, 2).to(1, 3).s().r(2, 9).to(2, 15).w(2, 16).to(2, 17).i(2, 14).to(2, 15).t().r(4, 4).to(4, 6).w(4, 7).i(4, 5).l().r(4, 29).to(5, 1).w(4, 27).to(4, 28).i(4, 29).to(4, 30).d().r(6, 10).to(6, 12).w(6, 8).to(6, 9).i(6, 10).to(6, 11).m().r(9, 19).to(9, 21).w(9, 22).i(9, 20).n().r(10, 1).to(10, 7).w(9, 29).w(10, 12).i(10, 4).i(10, 7), e.y(2012).ny().r(1, 1).to(1, 3).i(1, 3).s().r(1, 22).to(1, 28).w(1, 21).w(1, 29).i(1, 26).to(1, 27).t().r(4, 2).to(4, 4).w(3, 31).w(4, 1).i(4, 2).to(4, 3).l().r(4, 29).to(5, 1).w(4, 28).i(4, 30).d().r(6, 22).r(6, 24).m().r(9, 30).n().r(10, 1).to(10, 7).w(9, 29).i(10, 5), e.y(2011).ny().r(1, 1).to(1, 3).s().r(2, 2).to(2, 8).w(1, 30).w(2, 12).i(2, 7).to(2, 8).t().r(4, 3).to(4, 5).w(4, 2).i(4, 4).l().r(4, 30).to(5, 2).d().r(6, 4).r(6, 6).m().r(9, 10).to(9, 12).n().r(10, 1).to(10, 7).w(10, 8).to(10, 9).i(10, 6).to(10, 7).ny().w(12, 31), e.y(2010).ny().r(1, 1).to(1, 3).s().r(2, 13).to(2, 19).w(2, 20).to(2, 21).i(2, 18).to(2, 19).t().r(4, 3).to(4, 5).l().r(5, 1).to(5, 3).d().r(6, 14).to(6, 16).w(6, 12).to(6, 13).i(6, 14).to(6, 15).m().r(9, 22).to(9, 24).w(9, 19).w(9, 25).i(9, 23).to(9, 24).n().r(10, 1).to(10, 7).w(9, 26).w(10, 9).i(10, 6).to(10, 7), e.y(2009).ny().r(1, 1).to(1, 3).w(1, 4).i(1, 2).s().r(1, 25).to(1, 31).w(1, 24).w(2, 1).i(1, 29).to(1, 30).t().r(4, 4).to(4, 6).l().r(5, 1).to(5, 3).d().r(5, 28).to(5, 30).w(5, 31).i(5, 29).n().r(10, 1).to(10, 8).w(9, 27).w(10, 10).i(10, 7).to(10, 8).m().r(10, 3), e.y(2008).ny().r(1, 1).s().r(2, 6).to(2, 12).w(2, 2).to(2, 3).i(2, 11).to(2, 12).t().r(4, 4).to(4, 6).l().r(5, 1).to(5, 3).w(5, 4).i(5, 2).d().r(6, 7).to(6, 9).m().r(9, 13).to(9, 15).n().r(9, 29).to(10, 5).w(9, 27).to(9, 28).i(9, 29).to(9, 30), e.y(2007).ny().r(1, 1).to(1, 3).i(1, 2).to(1, 3).s().r(2, 18).to(2, 24).w(2, 17).w(2, 25).i(2, 22).to(2, 23).l().r(5, 1).to(5, 7).w(4, 28).to(4, 29).i(5, 4).i(5, 7).n().r(10, 1).to(10, 7).w(9, 29).to(9, 30).i(10, 4).to(10, 5).ny().r(12, 30).to(12, 31).w(12, 29).i(12, 31), e.y(2006).ny().r(1, 1).to(1, 3).s().r(1, 29).to(2, 4).w(1, 28).w(2, 5).i(2, 2).to(2, 3).l().r(5, 1).to(5, 7).w(4, 29).to(4, 30).i(5, 4).to(5, 5).n().r(10, 1).to(10, 7).w(9, 30).w(10, 8).i(10, 5).to(10, 6).ny().w(12, 30).to(12, 31), e.y(2005).ny().r(1, 1).to(1, 3).s().r(2, 9).to(2, 15).w(2, 5).to(2, 6).i(2, 14).to(2, 15).l().r(5, 1).to(5, 7).w(4, 30).w(5, 8).i(5, 5).to(5, 6).n().r(10, 1).to(10, 7).w(10, 8).to(10, 9).i(10, 6).to(10, 7), e.y(2004).ny().r(1, 1).s().r(1, 22).to(1, 28).w(1, 17).to(1, 18).i(1, 27).to(1, 28).l().r(5, 1).to(5, 7).w(5, 8).to(5, 9).i(5, 6).to(5, 7).n().r(10, 1).to(10, 7).w(10, 9).to(10, 10).i(10, 6).to(10, 7), {
    holidays: e.holidays,
    workdays: e.workdays,
    inLieuDays: e.inLieuDays
  };
}, { holidays: S, workdays: N, inLieuDays: J } = G(), D = (e) => {
  const t = w(e);
  if (!t.isValid())
    throw new Error(
      `unsupported type ${typeof e}, expected type is Date or Dayjs`
    );
  return t;
}, $ = (e) => !g(e), g = (e) => {
  const t = D(e), r = t.day(), a = t.format("YYYY-MM-DD");
  return !!(N[a] || r >= 1 && r <= 5 && !S[a]);
}, K = (e) => {
  const t = D(e);
  return !!J[t.format("YYYY-MM-DD")];
}, Q = (e) => {
  const t = D(e), r = t.format("YYYY-MM-DD");
  if (N[r])
    return {
      date: r,
      work: !0,
      name: N[r]
    };
  if (S[r])
    return {
      date: r,
      work: !1,
      name: S[r]
    };
  {
    const a = t.day();
    return {
      date: r,
      work: a !== 0 && a !== 6,
      name: t.format("dddd")
    };
  }
}, X = (e, t, r = !0) => {
  const a = D(e), o = D(t);
  return r ? b(a, o).filter($).map((n) => n.format("YYYY-MM-DD")) : b(a, o).filter((n) => S[n.format("YYYY-MM-DD")]).map((n) => n.format("YYYY-MM-DD"));
}, tt = (e, t, r = !0) => {
  const a = D(e), o = D(t);
  return r ? b(a, o).filter(g).map((n) => n.format("YYYY-MM-DD")) : b(a, o).filter((n) => g(n) && n.day() >= 1 && n.day() <= 5).map((n) => n.format("YYYY-MM-DD"));
}, et = (e = 0, t = _()) => {
  if (t = w(t), e === 0) {
    if (g(t))
      return t.format("YYYY-MM-DD");
    e = 1;
  }
  const r = e > 0 ? 1 : -1;
  let a = Math.abs(e);
  for (; a > 0; )
    t = t.add(r, "day"), g(t) && a--;
  return t.format("YYYY-MM-DD");
}, rt = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.defineProperty({
  __proto__: null,
  findWorkday: et,
  getDayDetail: Q,
  getHolidaysInRange: X,
  getWorkdaysInRange: tt,
  isHoliday: $,
  isInLieu: K,
  isWorkday: g
}, Symbol.toStringTag, { value: "Module" })), at = {
  the_beginning_of_spring: [4.6295, 3.87],
  rain_water: [19.4599, 18.73],
  the_waking_of_insects: [6.3926, 5.63],
  the_spring_equinox: [21.4155, 20.646],
  pure_brightness: [5.59, 4.81],
  grain_rain: [20.888, 20.1],
  the_beginning_of_summer: [6.318, 5.52],
  lesser_fullness_of_grain: [21.86, 21.04],
  grain_in_beard: [6.5, 5.678],
  the_summer_solstice: [22.2, 21.37],
  lesser_heat: [7.928, 7.108],
  greater_heat: [23.65, 22.83],
  the_beginning_of_autumn: [8.35, 7.5],
  the_end_of_heat: [23.95, 23.13],
  white_dew: [8.44, 7.646],
  the_autumn_equinox: [23.822, 23.042],
  code_dew: [9.098, 8.318],
  frost_descent: [24.218, 23.438],
  the_beginning_of_winter: [8.218, 7.438],
  lesser_snow: [23.08, 22.36],
  greater_snow: [7.9, 7.18],
  the_winter_solstice: [22.6, 21.94],
  lesser_cold: [6.11, 5.4055],
  greater_cold: [20.84, 20.12]
}, E = {
  1: ["lesser_cold", "greater_cold"],
  2: ["the_beginning_of_spring", "rain_water"],
  3: ["the_waking_of_insects", "the_spring_equinox"],
  4: ["pure_brightness", "grain_rain"],
  5: ["the_beginning_of_summer", "lesser_fullness_of_grain"],
  6: ["grain_in_beard", "the_summer_solstice"],
  7: ["lesser_heat", "greater_heat"],
  8: ["the_beginning_of_autumn", "the_end_of_heat"],
  9: ["white_dew", "the_autumn_equinox"],
  10: ["code_dew", "frost_descent"],
  11: ["the_beginning_of_winter", "lesser_snow"],
  12: ["greater_snow", "the_winter_solstice"]
}, ot = {
  "1900_greater_cold": -1,
  "1900_lesser_cold": -1,
  "1900_rain_water": -1,
  "1900_the_beginning_of_spring": -1,
  "1902_grain_in_beard": 1,
  "1911_the_beginning_of_summer": 1,
  "1914_the_beginning_of_spring": -1,
  "1914_the_winter_solstice": 1,
  "1915_the_waking_of_insects": -1,
  "1922_greater_heat": 1,
  "1925_lesser_heat": 1,
  "1927_white_dew": 1,
  "1928_the_summer_solstice": 1,
  "1942_the_autumn_equinox": 1,
  "1947_the_beginning_of_spring": -1,
  "1947_the_winter_solstice": 1,
  "1948_the_waking_of_insects": -1,
  "1951_the_winter_solstice": 1,
  "1978_lesser_snow": 1,
  "1979_greater_cold": 1,
  "1980_the_winter_solstice": 1,
  "1982_lesser_cold": 1,
  "1984_the_winter_solstice": 1,
  "2002_the_beginning_of_autumn": 1,
  "2008_lesser_fullness_of_grain": 1,
  "2016_lesser_heat": 1,
  "2019_lesser_cold": -1,
  "2021_the_winter_solstice": -1,
  "2026_rain_water": -1,
  "2082_greater_cold": 1,
  "2089_frost_descent": 1,
  "2089_the_beginning_of_winter": 1,
  "2100_greater_cold": -1,
  "2100_greater_heat": 1,
  "2100_lesser_cold": -1,
  "2100_pure_brightness": 1,
  "2100_rain_water": -1,
  "2100_the_winter_solstice": 1
}, C = {
  lesser_cold: "小寒",
  greater_cold: "大寒",
  the_beginning_of_spring: "立春",
  rain_water: "雨水",
  the_waking_of_insects: "惊蛰",
  the_spring_equinox: "春分",
  pure_brightness: "清明",
  grain_rain: "谷雨",
  the_beginning_of_summer: "立夏",
  lesser_fullness_of_grain: "小满",
  grain_in_beard: "芒种",
  the_summer_solstice: "夏至",
  lesser_heat: "小暑",
  greater_heat: "大暑",
  the_beginning_of_autumn: "立秋",
  the_end_of_heat: "处暑",
  white_dew: "白露",
  the_autumn_equinox: "秋分",
  code_dew: "寒露",
  frost_descent: "霜降",
  the_beginning_of_winter: "立冬",
  lesser_snow: "小雪",
  greater_snow: "大雪",
  the_winter_solstice: "冬至"
}, T = (e, t, r) => {
  const a = e >= 2e3 ? 21 : 20, o = e % 100, n = 0.2422, s = at[r][a === 21 ? 1 : 0];
  let d = Math.floor(o / 4);
  [
    "lesser_cold",
    "greater_cold",
    "the_beginning_of_spring",
    "rain_water"
  ].includes(r) && (d = Math.floor((o - 1) / 4));
  let i = Math.floor(o * n + s) - d;
  const h = ot[`${e}_${r}`];
  return h && (i += h), _(`${e}-${t}-${i}`).format("YYYY-MM-DD");
}, nt = (e, t) => {
  const r = [];
  let a = w(e);
  const o = w(t || e);
  for (; a.isBefore(o) || a.isSame(o); ) {
    const n = a.year(), s = a.month() + 1;
    E[s].forEach((d) => {
      const i = _(T(n, s, d));
      (i != null && i.isBefore(o) || i != null && i.isSame(o)) && (i != null && i.isAfter(a) || i != null && i.isSame(a)) && r.push({
        date: i.format("YYYY-MM-DD"),
        term: d,
        name: C[d],
        index: 1
      });
    }), a = s === 12 ? a.add(1, "year").startOf("year") : a.add(1, "month").startOf("month");
  }
  return r;
}, H = (e, t) => {
  let r = w(e).subtract(1, "month");
  const a = w(t || e).add(1, "month"), o = [];
  for (; r.isBefore(a) || r.isSame(a); ) {
    const s = r.year(), d = r.month() + 1;
    E[d].forEach((i) => {
      const h = _(T(s, d, i));
      o.push({ term: i, date: h });
    }), r.month() === 11 ? r = r.add(1, "year").startOf("year") : r = r.add(1, "month").startOf("month");
  }
  const n = [];
  return o.forEach((s, d) => {
    for (let i = s.date; o[d + 1] && i.isBefore(o[d + 1].date); i = i.add(1, "day"))
      n.push({
        day: i,
        term: s.term,
        name: C[s.term],
        index: i.diff(s.date, "day") + 1
      });
  }), t || (t = e), n.filter((s) => s.day.isBetween(e, t, "day")).map((s) => ({
    date: s.day.format("YYYY-MM-DD"),
    term: s.term,
    name: s.name,
    index: s.index
  }));
}, st = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.defineProperty({
  __proto__: null,
  getSolarTermDate: T,
  getSolarTerms: nt,
  getSolarTermsInRange: H
}, Symbol.toStringTag, { value: "Module" })), f = [
  19416,
  19168,
  42352,
  21717,
  53856,
  55632,
  91476,
  22176,
  39632,
  21970,
  //1900-1909
  19168,
  42422,
  42192,
  53840,
  119381,
  46400,
  54944,
  44450,
  38320,
  84343,
  //1910-1919
  18800,
  42160,
  46261,
  27216,
  27968,
  109396,
  11104,
  38256,
  21234,
  18800,
  //1920-1929
  25958,
  54432,
  59984,
  92821,
  23248,
  11104,
  100067,
  37600,
  116951,
  51536,
  //1930-1939
  54432,
  120998,
  46416,
  22176,
  107956,
  9680,
  37584,
  53938,
  43344,
  46423,
  //1940-1949
  27808,
  46416,
  86869,
  19872,
  42416,
  83315,
  21168,
  43432,
  59728,
  27296,
  //1950-1959
  44710,
  43856,
  19296,
  43748,
  42352,
  21088,
  62051,
  55632,
  23383,
  22176,
  //1960-1969
  38608,
  19925,
  19152,
  42192,
  54484,
  53840,
  54616,
  46400,
  46752,
  103846,
  //1970-1979
  38320,
  18864,
  43380,
  42160,
  45690,
  27216,
  27968,
  44870,
  43872,
  38256,
  //1980-1989
  19189,
  18800,
  25776,
  29859,
  59984,
  27480,
  23232,
  43872,
  38613,
  37600,
  //1990-1999
  51552,
  55636,
  54432,
  55888,
  30034,
  22176,
  43959,
  9680,
  37584,
  51893,
  //2000-2009
  43344,
  46240,
  47780,
  44368,
  21977,
  19360,
  42416,
  86390,
  21168,
  43312,
  //2010-2019
  31060,
  27296,
  44368,
  23378,
  19296,
  42726,
  42208,
  53856,
  60005,
  54576,
  //2020-2029
  23200,
  30371,
  38608,
  19195,
  19152,
  42192,
  118966,
  53840,
  54560,
  56645,
  //2030-2039
  46496,
  22224,
  21938,
  18864,
  42359,
  42160,
  43600,
  111189,
  27936,
  44448,
  //2040-2049
  84835,
  37744,
  18936,
  18800,
  25776,
  92326,
  59984,
  27296,
  108228,
  43744,
  //2050-2059
  37600,
  53987,
  51552,
  54615,
  54432,
  55888,
  23893,
  22176,
  42704,
  21972,
  //2060-2069
  21200,
  43448,
  43344,
  46240,
  46758,
  44368,
  21920,
  43940,
  42416,
  21168,
  //2070-2079
  45683,
  26928,
  29495,
  27296,
  44368,
  84821,
  19296,
  42352,
  21732,
  53600,
  //2080-2089
  59752,
  54560,
  55968,
  92838,
  22224,
  19168,
  43476,
  41680,
  53584,
  62034,
  //2090-2099
  54560
  //2100
], O = [
  "零",
  "一",
  "二",
  "三",
  "四",
  "五",
  "六",
  "七",
  "八",
  "九"
], x = [
  "正",
  "二",
  "三",
  "四",
  "五",
  "六",
  "七",
  "八",
  "九",
  "十",
  "冬",
  "腊"
], A = [
  "甲",
  "乙",
  "丙",
  "丁",
  "戊",
  "己",
  "庚",
  "辛",
  "壬",
  "癸"
], B = [
  "子",
  "丑",
  "寅",
  "卯",
  "辰",
  "巳",
  "午",
  "未",
  "申",
  "酉",
  "戌",
  "亥"
], it = [
  "鼠",
  "牛",
  "虎",
  "兔",
  "龙",
  "蛇",
  "马",
  "羊",
  "猴",
  "鸡",
  "狗",
  "猪"
], y = { year: 1899, month: 12, days: 30 }, R = (e) => {
  let t = 348;
  for (let r = 32768; r > 8; r >>= 1)
    t += f[e - 1900] & r ? 1 : 0;
  return t + k(e);
}, L = (e) => f[e - 1900] & 15, k = (e) => L(e) ? f[e - 1900] & 65536 ? 30 : 29 : 0, v = (e) => A[e % 10] + B[e % 12], Y = (e, t) => e === y.year && t === y.month ? y.days : f[e - 1900] & 65536 >> t ? 30 : 29, dt = (e) => it[(e - 4) % 12], lt = (e) => {
  const t = ["初", "十", "廿", "三十"];
  if (e === 10) return "初十";
  if (e === 20) return "二十";
  if (e === 30) return "三十";
  const r = Math.floor(e / 10), a = e % 10;
  return t[r] + O[a];
}, _t = (e) => `${A[(e - 4) % 10]}${B[(e - 4) % 12]}年`, I = (e, t) => {
  const r = [];
  for (let a = e; a <= t; a++)
    r.push({
      year: a,
      lunarYear: _t(a),
      lunarYearCN: a.toString().split("").map((o) => O[Number(o)]).join("")
    });
  return r;
}, j = (e) => {
  const t = L(e);
  return {
    year: e,
    leapMonth: t || void 0,
    leapMonthCN: t ? `闰${x[t - 1]}月` : void 0,
    days: t ? f[e - 1900] & 65536 ? 30 : 29 : 0
  };
}, ht = (e) => {
  let t = 14;
  if (e < 0 && e >= -y.days)
    return {
      lunarYear: y.year,
      lunarMon: y.month,
      lunarDay: e + y.days + 1,
      isLeap: !1,
      monthCycle: t - 1
    };
  let r = 0, a = 1900;
  for (; a < 2100 && e > 0; a++)
    r = R(a), e -= r, t += 12;
  e < 0 && (e += r, a--, t -= 12);
  const o = L(a);
  let n = !1, s = 0;
  for (let d = 1; d < 13 && e >= 0; d++)
    o > 0 && d === o + 1 && !n ? (--d, n = !0, r = k(a)) : r = Y(a, d), n && d === o + 1 && (n = !1), e -= r, n || t++, s = d;
  return e < 0 && (e += r, s--, t--), {
    lunarYear: a,
    lunarMon: s + 1,
    lunarDay: e + 1,
    isLeap: n,
    monthCycle: t
  };
}, M = (e) => {
  const t = _(e), [r, a, o] = t.format("YYYY-MM-DD").split("-").map(Number), n = Math.floor(
    (Date.UTC(r, a - 1, o) - Date.UTC(1900, 0, 31)) / (24 * 60 * 60 * 1e3)
  ), { lunarYear: s, lunarMon: d, lunarDay: i, isLeap: h, monthCycle: p } = ht(n);
  return {
    date: t.format("YYYY-MM-DD"),
    // 公历日期
    lunarYear: s,
    // 农历年份
    lunarMon: d,
    // 农历月份
    lunarDay: i,
    // 农历日期
    isLeap: h,
    // 是否闰月
    zodiac: dt(s),
    // 生肖
    yearCyl: v(s - 1864),
    // 年柱
    monCyl: v(p),
    // 月柱
    dayCyl: v(n + 40),
    // 日柱
    lunarYearCN: `${s.toString().split("").map((m) => O[Number(m)]).join("")}`,
    // 农历年份中文表示
    lunarMonCN: `${x[d - 1]}月`,
    // 农历月份中文表示
    lunarDayCN: lt(i)
    // 农历日期中文表示
  };
}, U = (e, t) => {
  const r = _(e), a = _(t), o = [];
  for (let n = r; n.isBefore(a) || n.isSame(a, "day"); n = n.add(1, "day"))
    o.push(M(n));
  return o;
}, P = (e) => {
  const t = typeof e == "string" ? e.trim() : e, r = typeof t == "string" && /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(t) ? t : _(t).format("YYYY-MM-DD"), [a, o, n] = r.split(/[-/]/).map(Number);
  if (a === y.year && o === y.month && n >= 1 && n <= y.days)
    return {
      date: _(new Date(1900, 0, n)).format("YYYY-MM-DD"),
      isLeap: !1,
      leapMonthDate: void 0
    };
  if (!f[a - 1900] || !(o >= 1 && o <= 12 && n >= 1 && n <= 30))
    return { date: void 0, isLeap: !1, leapMonthDate: void 0 };
  let s = 0;
  for (let u = 1900; u < a; u++)
    s += R(u);
  const d = L(a);
  for (let u = 1; u < o; u++)
    s += Y(a, u), u === d && (s += k(a));
  s += n - 1;
  const i = _(new Date(1900, 0, 31)), h = Y(a, o), p = n <= h ? i.add(s, "day").format("YYYY-MM-DD") : void 0, m = d === o && n <= k(a) ? i.add(s + h, "day").format("YYYY-MM-DD") : void 0;
  return {
    date: p ?? m,
    isLeap: p === void 0 && m !== void 0,
    leapMonthDate: m
  };
}, yt = {
  getLunarYears: I,
  getYearLeapMonth: j,
  getLunarDate: M,
  getLunarDatesInRange: U,
  getSolarDateFromLunar: P
}, ut = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.defineProperty({
  __proto__: null,
  default: yt,
  getLunarDate: M,
  getLunarDatesInRange: U,
  getLunarYears: I,
  getSolarDateFromLunar: P,
  getYearLeapMonth: j,
  monthDays: Y
}, Symbol.toStringTag, { value: "Module" })), wt = {
  1: {
    // 正月
    1: ["春节", "鸡日", "元始天尊诞辰"],
    2: ["犬日"],
    3: ["猪日", "小年朝"],
    4: ["羊日", "孙天医诞辰"],
    5: ["牛日", "破五日", "开市", "路神诞辰"],
    6: ["马日"],
    7: ["人日", "送火神"],
    8: ["谷日", "阎王诞辰"],
    9: ["天日", "玉皇诞辰"],
    10: ["地日", "石头生日"],
    13: ["上(试)灯日", "关公升天日"],
    15: ["元宵节", "上元节", "正灯日", "天官诞辰"],
    18: ["落灯日"],
    25: ["天仓(填仓)节"]
  },
  2: {
    // 二月
    1: ["太阳生日"],
    2: ["春龙节", "土地公生日", "济公活佛生日"],
    3: ["文昌帝君诞辰"],
    12: ["百花生日(花朝节)"],
    15: ["九天玄女诞辰", "太上老君诞辰", "精忠岳王诞辰"],
    19: ["观音菩萨诞辰"],
    21: ["普贤菩萨诞辰"]
  },
  3: {
    3: ["上巳节"],
    15: ["赵公元帅诞辰", "泰山老母诞辰"]
  },
  4: {
    1: ["祭雹神"],
    4: ["文殊菩萨诞辰"],
    8: ["浴佛节(龙华会)"],
    12: ["蛇王诞辰"],
    14: ["吕洞宾诞辰"],
    18: ["华佗诞辰"],
    28: ["药王(神农)诞辰"]
  },
  5: {
    5: ["端午节"],
    13: ["雨节", "黄帝诞辰"]
  },
  6: {
    1: ["半年节"],
    6: ["晒衣节"],
    19: ["观音菩萨得道"],
    24: ["雷神诞辰", "荷花生日", "关公诞辰"]
  },
  7: {
    1: ["祭海神"],
    7: ["乞巧节"],
    15: ["中元(鬼)节", "地官诞辰(孟兰盆会)"],
    18: ["西王母诞辰"],
    20: ["棉花生日"],
    23: ["诸葛亮诞辰"],
    30: ["地藏菩萨诞辰"]
  },
  8: {
    1: ["天医节"],
    3: ["灶君生日"],
    8: ["瑶池大会"],
    15: ["中秋节"],
    20: ["水稻生日"],
    28: ["孔子诞辰"]
  },
  9: {
    9: ["重阳节"],
    19: ["观音菩萨出家"]
  },
  10: {
    1: ["十月朝", "寒衣节"],
    15: ["下元节", "水官诞辰"]
  },
  12: {
    8: ["腊八节"],
    23: ["官家送灶"],
    24: ["民间送灶"],
    25: ["接玉皇"]
  }
}, ct = [
  // 处理寒食节（清明前一日）
  (e, t) => {
    const r = e.add(1, "day");
    H(r).find(
      (o) => o.term === "pure_brightness"
    ) && t.push({
      date: e.format("YYYY-MM-DD"),
      name: "寒食节",
      type: "solar_term"
    });
  },
  // 处理除夕（农历腊月最后一日）
  (e, t) => {
    const r = M(e);
    if (r.lunarMon === 12 && r.lunarDay === Y(r.lunarYear, 12)) {
      const a = e.format("YYYY-MM-DD");
      ["除夕", "封井", "祭井神", "贴春联", "迎财神"].forEach((o) => {
        t.push({
          date: a,
          name: o,
          type: "lunar"
        });
      });
    }
  }
], q = (e, t) => {
  var n;
  const r = [];
  let a = _(e);
  const o = _(t || e);
  for (; a.isBefore(o) || a.isSame(o); ) {
    const s = M(a);
    s.isLeap || (((n = wt[s.lunarMon]) == null ? void 0 : n[s.lunarDay]) || []).forEach((i) => {
      r.push({
        date: a.format("YYYY-MM-DD"),
        name: i,
        type: "lunar"
      });
    }), ct.forEach((d) => d(a, r)), a = a.add(1, "day");
  }
  return r.reduce((s, d) => {
    const i = s.find((h) => h.date === d.date);
    return i ? i.name.push(d.name) : s.push({ date: d.date, name: [d.name] }), s;
  }, []);
}, Dt = {
  getLunarFestivals: q
}, gt = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.defineProperty({
  __proto__: null,
  default: Dt,
  getLunarFestivals: q
}, Symbol.toStringTag, { value: "Module" })), mt = {
  ...rt,
  ...st,
  ...ut,
  ...gt
};
export {
  mt as default,
  et as findWorkday,
  Q as getDayDetail,
  X as getHolidaysInRange,
  M as getLunarDate,
  U as getLunarDatesInRange,
  q as getLunarFestivals,
  I as getLunarYears,
  P as getSolarDateFromLunar,
  T as getSolarTermDate,
  nt as getSolarTerms,
  H as getSolarTermsInRange,
  tt as getWorkdaysInRange,
  j as getYearLeapMonth,
  $ as isHoliday,
  K as isInLieu,
  g as isWorkday,
  Y as monthDays
};
