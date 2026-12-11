import { useEffect, useState } from "react";
import { LINKS } from "../content.js";
import { GITHUB } from "./SocialLinks.jsx";

// the dates are plain days ("2026-12-08"), so they are read and written in UTC to keep them from slipping a day
const fmt = (iso, options) => new Date(iso).toLocaleDateString("en-US", { timeZone: "UTC", ...options });

// My recent GitHub contribution calendar (/api/contributions), under the Spotify card on Home.
// A column is a week, Sunday on top; the shades are the ones GitHub gives each day on my profile.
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

  const { total, days } = calendar;
  const summary = `${total.toLocaleString("en-US")} contributions since ${fmt(days[0].date, { month: "long" })}`;
  return (
    <a className="contrib" href={LINKS.github} target="_blank" rel="noopener noreferrer"
       aria-label={`Simone's GitHub: ${summary}`}>
      <span className="np-label">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={GITHUB} /></svg>
        Simone's GitHub · {summary}
      </span>
      <span className="contrib-grid" aria-hidden="true">
        {days.map(({ date, count, level }) => (
          <i key={date} data-level={level}
             title={`${count} contribution${count === 1 ? "" : "s"} on ${fmt(date, { month: "short", day: "numeric" })}`} />
        ))}
      </span>
    </a>
  );
}
