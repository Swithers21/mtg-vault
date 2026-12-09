// ---------- a deck list you paste in (from Moxfield, Archidekt, Arena, MTGO or MTGGoldfish) ----------
// "4 Lightning Bolt", "4x Lightning Bolt (2X2) 117", "1 Sol Ring *F*", "SB: 2 Duress"; headings "Deck", "Sideboard",
// "Commander", "Companion" (with or without a colon, or as "// Sideboard"); in a list with no headings, a blank line
// after the main deck starts the sideboard (MTGO's way). A maybeboard is left out.
export function parseList(text) {
  const main = [], side = [], commander = [];
  let to = main, headed = false, sawCard = false, skip = false;
  for (const raw of String(text || "").replace(/\r/g, "").split("\n")) {
    let line = raw.trim();
    if (!line) { if (!headed && sawCard && to === main) to = side; continue; }
    const head = /^(?:\/\/\s*)?(deck|main\s*deck|mainboard|main|sideboard|side\s*board|side|commanders?|companions?|maybeboard|maybe|considering|tokens?)\s*:?\s*(?:\(\d+\))?\s*$/i.exec(line);
    if (head) {
      const h = head[1].toLowerCase();
      headed = true; skip = /maybe|consider|token/.test(h);
      to = /^(deck|main)/.test(h) ? main : /^side/.test(h) ? side : /^command/.test(h) ? commander : /^companion/.test(h) ? side : main;
      continue;
    }
    if (skip || /^(\/\/|#)/.test(line)) continue;
    let dest = to;
    const sb = /^sb:\s*/i.exec(line);
    if (sb) { dest = side; line = line.slice(sb[0].length); }
    const m = /^(\d{1,3})\s*x?\s+(.+)$/i.exec(line);
    if (!m) continue;
    let name = m[2].replace(/\s+\*[^*]*\*\s*$/g, "").replace(/\s+\[[^\]]*\]\s*$/g, "").replace(/\s+\([A-Z0-9]{2,6}\)\s*\S*\s*$/i, "")
      .replace(/\s+#\S+\s*$/, "").replace(/\s+\^[^^]*\^\s*$/, "").trim();
    if (!name) continue;
    sawCard = true;
    dest.push([name, +m[1]]);
  }
  return {main, side, commander};
}
