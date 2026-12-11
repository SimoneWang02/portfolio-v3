import { useEffect, useState } from "react";

const POLL_MS = 30000;
const MIN_POLL_MS = 3000;

// My current (or last played) Spotify track, or null. Polls /api/now-playing every 30 s, and right when the
// current song should end so the next one shows up promptly; pauses while the tab is hidden.
// Used once, in App: the card on Home shows it, and the chibi wears headphones while it is playing.
export function useNowPlaying() {
  const [track, setTrack] = useState(null);

  useEffect(() => {
    let timer, stopped = false, latest = 0;
    async function load() {
      clearTimeout(timer);
      if (document.hidden) return; // picked up again by the visibilitychange listener
      const mine = ++latest; // coming back to the tab mid-fetch starts a newer load: that one sets the track and the next poll
      let next = POLL_MS;
      try {
        const res = await fetch("/api/now-playing");
        if (!res.ok) throw new Error(`HTTP ${res.status}`); // a server hiccup keeps the last track; only 204 means nothing is playing
        const data = res.status === 200 ? await res.json() : null;
        if (stopped || mine !== latest) return;
        setTrack(data);
        if (data?.playing && data.progressMs != null && data.durationMs) {
          next = Math.min(POLL_MS, data.durationMs - data.progressMs + 1500);
        }
      } catch (err) {
        console.error(err);
      }
      if (!stopped && mine === latest) timer = setTimeout(load, Math.max(next, MIN_POLL_MS));
    }
    const onVisibility = () => { if (!document.hidden) load(); };
    load();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, []);

  return track;
}
