"use client";

import { useAction } from "convex/react";
import { useState, useEffect } from "react";
import { api } from "../../convex/_generated/api";

/**
 * Format an epoch-ms timestamp for `<input type="datetime-local">` in the
 * browser's local timezone.
 */
export function toDatetimeLocal(timestamp) {
  if (!timestamp) return "";
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

/**
 * Parse `<input type="datetime-local">` into an epoch-ms timestamp, returning
 * `null` when cleared so Convex mutations unset the field rather than
 * dropping `undefined` during serialization.
 */
export function toTimestamp(datetimeLocal) {
  if (!datetimeLocal) return null;
  const ts = new Date(datetimeLocal).getTime();
  return Number.isNaN(ts) ? null : ts;
}

/**
 * Track server-aligned `Date.now()` by fetching `api.content.getServerTime`
 * once on mount and subtracting the observed client clock skew.
 */
export function useServerNow(tickMs = 30000) {
  const getServerTime = useAction(api.content.getServerTime);
  const [clock, setClock] = useState(() => ({
    clientSkew: 0,
    now: Date.now(),
    isSynced: false,
  }));

  useEffect(() => {
    let mounted = true;
    const fallbackTimer = setTimeout(() => {
      if (!mounted) return;
      setClock((prev) => (prev.isSynced ? prev : { ...prev, now: Date.now() - prev.clientSkew, isSynced: true }));
    }, 2500);

    getServerTime()
      .then((serverNow) => {
        if (!mounted) return;
        clearTimeout(fallbackTimer);
        const skew = Date.now() - serverNow;
        setClock({
          clientSkew: skew,
          now: Date.now() - skew,
          isSynced: true,
        });
      })
      .catch(() => {
        if (!mounted) return;
        clearTimeout(fallbackTimer);
        setClock((prev) => ({
          ...prev,
          now: Date.now() - prev.clientSkew,
          isSynced: true,
        }));
      });
    return () => {
      mounted = false;
      clearTimeout(fallbackTimer);
    };
  }, [getServerTime]);

  useEffect(() => {
    if (!tickMs) return;
    const interval = setInterval(() => {
      setClock((prev) => ({
        ...prev,
        now: Date.now() - prev.clientSkew,
      }));
    }, tickMs);
    return () => clearInterval(interval);
  }, [tickMs]);

  return clock;
}
