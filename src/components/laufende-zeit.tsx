"use client";

import { useEffect, useState } from "react";

/** Zaehlt die laufende Arbeitszeit seit dem Einstempeln mit (Std:Min). */
export function LaufendeZeit({ seit }: { seit: string }) {
  const [jetzt, setJetzt] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setJetzt(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const minuten = Math.max(0, Math.floor((jetzt - new Date(seit).getTime()) / 60000));
  return (
    <span className="tabular-nums">
      {Math.floor(minuten / 60)}:{String(minuten % 60).padStart(2, "0")}
    </span>
  );
}
