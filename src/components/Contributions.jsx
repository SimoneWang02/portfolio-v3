import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LINKS } from "../content.js";
import { latestWeeks } from "../contributionWeeks.js";
import { GITHUB } from "./SocialLinks.jsx";

// a square is never smaller than MIN_SQUARE, and grows to fill the row up to MAX_SQUARE (which only stops it once
// the whole year is showing in a card with room to spare); GAP is .contrib-grid's gap (px)
const MIN_SQUARE = 7.7, MAX_SQUARE = 8.3, GAP = 2;

// the dates are plain days ("2026-12-08"), so they are read and written in UTC to keep them from slipping a day
const fmt = (iso, options) => new Date(iso).toLocaleDateString("en-US", { timeZone: "UTC", ...options });
const ORDINALS = new Intl.PluralRules("en-US", { type: "ordinal" });
const SUFFIX = { one: "st", two: "nd", few: "rd", other: "th" };
// GitHub's wording: "12 contributions on December 8th."
function tip({ date, count }) {
  const day = new Date(date).getUTCDate();
  return `${count || "No"} contribution${count === 1 ? "" : "s"} on ${fmt(date, { month: "long" })} ${day}${SUFFIX[ORDINALS.select(day)]}.`;
}

// My recent GitHub contributions (/api/contributions sends a year), under the Spotify card on Home: a column per
// week with Sunday on top, in GitHub's shade for each day. It shows as many of the latest weeks as fit the card's
// width, and says since when.
let lastCalendar = null; // kept between visits to Home, so the card is there at once and the Spotify card above doesn't jump

export default function Contributions() {
  const [calendar, setCalendar] = useState(lastCalendar);
  useEffect(() => {
    let stopped = false;
    fetch("/api/contributions")
      .then((res) => (res.status === 200 ? res.json() : null))
      .then((data) => { lastCalendar = data; if (!stopped) setCalendar(data); })
      .catch(console.error);
    return () => { stopped = true; };
  }, []);

  // the grid's width decides how many weeks are drawn, so it is measured before the first paint and on every resize
  const grid = useRef(null);
  const [width, setWidth] = useState(0);
  const loaded = !!calendar?.days?.length;
  useLayoutEffect(() => {
    if (!loaded) return;
    const measure = () => setWidth(grid.current.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(grid.current);
    return () => ro.disconnect();
  }, [loaded]);
  if (!loaded) return null;

  const days = latestWeeks(calendar.days, Math.floor((width + GAP) / (MIN_SQUARE + GAP)));
  const total = days.reduce((sum, day) => sum + day.count, 0).toLocaleString("en-US");
  // "since April", with the year when that month was last year
  const since = !days.length || days.length === calendar.days.length ? "in the last year"
    : `since ${fmt(days[0].date, { month: "long", ...(days[0].date.slice(0, 4) !== days.at(-1).date.slice(0, 4) && { year: "numeric" }) })}`;
  const summary = `${total} contributions ${since}`;

  return (
    <a className="contrib" href={LINKS.github} target="_blank" rel="noopener noreferrer" aria-label={`${summary} on GitHub`}>
      <span className="np-label">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={GITHUB} /></svg>
        {days.length > 0 && summary}
      </span>
      <span className="contrib-grid" ref={grid} style={{ gridTemplateColumns: `repeat(${days.at(-1)?.column ?? 1}, minmax(0, ${MAX_SQUARE}px))` }} aria-hidden="true">
        {days.map((day) => (
          <i key={day.date} data-level={day.level} title={tip(day)} style={{ gridColumn: day.column, gridRow: day.row }} />
        ))}
      </span>
    </a>
  );
}
