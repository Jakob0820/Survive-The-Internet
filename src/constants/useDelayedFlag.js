import { useEffect, useState } from 'react';

// Wird erst true, wenn `active` länger als `delayMs` true ist; sobald `active` false wird, sofort wieder false.
// Damit erscheint z. B. der Hinweis "Server startet…" nur, wenn eine Anfrage wirklich länger dauert.
export default function useDelayedFlag(active, delayMs = 1000) {
  const [flag, setFlag] = useState(false);

  useEffect(() => {
    if (!active) {
      setFlag(false);
      return;
    }
    const timer = setTimeout(() => setFlag(true), delayMs);
    return () => clearTimeout(timer);
  }, [active, delayMs]);

  return flag;
}
