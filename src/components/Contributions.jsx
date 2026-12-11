import { useEffect, useState } from "react";
import { LINKS } from "../content.js";
import { GITHUB } from "./SocialLinks.jsx";

// the dates are plain days ("2026-12-08"), so they are read and written in UTC to keep them from slipping a day
const fmt = (iso, options) => new Date(iso).toLocaleDateString("en-US", { timeZone: "UTC", ...options });
const ORDINALS = new Intl.PluralRules("en-US", { type: "ordinal" });
const SUFFIX = { one: "st", two: "nd", few: "rd", other: "th" };
// GitHub's wording: "12 contributions on December 8th."
function tip({ date, count }) {
  const day = new Date(date).getUTCDate();
  return `${count || "No"} contribution${count === 1 ? "" : "s"} on ${fmt(date, { month: "long" })} ${day}${SUFFIX[ORDINALS.select(day)]}.`;
}

// My last year of GitHub contributions (/api/contributions), under the Spotify card on Home: the squares of the
// graph on my GitHub profile (a column per week with Sunday on top, GitHub's shade for each day) and nothing else.
export default function Contributions() {
  const [calendar, setCalendar] = useState(null);
  useEffect(() => {
    let stopped = false;
    fetch("/api/contributions")
      .then((res) => (res.status === 200 ? res.json() : null))
      .then((data) => { if (!stopped) setCalendar(data); })
      .catch(console.error);
    return () => { stopped = true; };
  }, []);
  if (!calendar?.days?.length) return null;

  const { days } = calendar;
  const first = new Date(days[0].date).getUTCDay(); // the first week may start midweek
  const weeks = Math.ceil((days.length + first) / 7);
  const total = days.reduce((sum, day) => sum + day.count, 0).toLocaleString("en-US");
  return (
    <a className="contrib" href={LINKS.github} target="_blank" rel="noopener noreferrer"
       aria-label={`Simone's GitHub: ${total} contributions in the last year`}>
      <span className="contrib-head">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={GITHUB} /></svg>
        {total} contributions in the last year
      </span>
      <span className="contrib-grid" style={{ gridTemplateColumns: `repeat(${weeks}, 1fr)` }} aria-hidden="true">
        {days.map((day, i) => (
          <i key={day.date} data-level={day.level} title={tip(day)}
             style={{ gridColumn: Math.floor((i + first) / 7) + 1, gridRow: ((i + first) % 7) + 1 }} />
        ))}
      </span>
    </a>
  );
}
