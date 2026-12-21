import { useEffect, useState } from "react";
import { todayKey, deviceTimezone } from "../domain/journal";
export function useToday(timezone = deviceTimezone()) {
  const [today, setToday] = useState(() => todayKey(timezone));
  useEffect(() => {
    const update = () => setToday(todayKey(timezone));
    const timer = window.setInterval(update, 15000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [timezone]);
  return today;
}
