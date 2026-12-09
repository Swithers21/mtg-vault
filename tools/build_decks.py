#!/usr/bin/env python3
"""MTG Vault's tournament decks (the Decks tab), from two open projects on GitHub:

  MTGODecklistCache (github.com/Jiliac/MTGODecklistCache): the deck lists of MTGO's Challenges, Qualifiers and
      Showcases and of Melee's tournaments, as JSON, updated every day.
  MTGOFormatData (github.com/Badaro/MTGOFormatData, MIT licence): each format's archetypes as rules ("4 Ragavan in
      the main deck, no Colossus Hammer"), so each deck gets the name players call it ("Boros Energy").

  decks.json  every format with decks, and every deck: its format, archetype, event and placing, date, where it's
              from, and its cards by name with how many (main deck, then sideboard). The app matches the names to your
              cards. The same layout as Card Vault's.
  version.json gets a "decks" fingerprint, so the app fetches the lists again only when they change.

Run after build_data.py, into the same folder:
  python build_decks.py path/to/MTGODecklistCache path/to/MTGOFormatData out_dir [days]
"""
import glob
import hashlib
import json
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone

FORMAT = 1
FORMATS = ["Standard", "Pioneer", "Modern", "Legacy", "Vintage", "Pauper"]
PER_FORMAT = 200            # decks kept in a format, newest first
TOP = 8                     # places kept from each event
MIN_PLAYERS_MELEE = 24      # a Melee event this big or bigger
# MTGO's events worth keeping (not leagues: those are 5-0 lists, hundreds a week)
MTGO_EVENT = re.compile(r"challenge|qualifier|showcase|championship|super|playoff|premier", re.I)

COLOR_NAMES = {
    "W": "Mono-White", "U": "Mono-Blue", "B": "Mono-Black", "R": "Mono-Red", "G": "Mono-Green",
    "WU": "Azorius", "UB": "Dimir", "BR": "Rakdos", "RG": "Gruul", "WG": "Selesnya",
    "WB": "Orzhov", "UR": "Izzet", "BG": "Golgari", "WR": "Boros", "UG": "Simic",
    "WUB": "Esper", "UBR": "Grixis", "BRG": "Jund", "WRG": "Naya", "WUG": "Bant",
    "WBG": "Abzan", "WUR": "Jeskai", "UBG": "Sultai", "WBR": "Mardu", "URG": "Temur",
    "UBRG": "4c", "WBRG": "4c", "WURG": "4c", "WUBG": "4c", "WUBR": "4c", "WUBRG": "5c", "": "Colorless"}


def loose_json(path):
    """MTGOFormatData's files are read by a lenient reader, so some have a comma before a closing bracket."""
    with open(path, encoding="utf-8-sig") as f:
        text = f.read()
    text = re.sub(r"^\s*//.*$", "", text, flags=re.M)
    text = re.sub(r",(\s*[}\]])", r"\1", text)
    return json.loads(text)


def front(name):
    """A card's name to compare by: its front face ("Fable of the Mirror-Breaker // Reflection of Kiki-Jiki" is Fable),
    lowercased, plain quotes."""
    n = str(name or "").split("//")[0].split(" / ")[0].strip().lower()
    return n.replace("’", "'").replace("‘", "'")


def ordered(colors):
    return "".join(c for c in "WUBRG" if c in colors)


class Format:
    def __init__(self, root, name):
        base = os.path.join(root, "Formats", name)
        self.archetypes = []
        for path in sorted(glob.glob(os.path.join(base, "Archetypes", "*.json"))):
            try:
                self.archetypes.append(loose_json(path))
            except (ValueError, OSError):
                pass
        self.fallbacks = []
        for path in sorted(glob.glob(os.path.join(base, "Fallbacks", "*.json"))):
            try:
                fb = loose_json(path)
                fb["_cards"] = {front(c) for c in fb.get("CommonCards") or []}
                if fb["_cards"]:
                    self.fallbacks.append(fb)
            except (ValueError, OSError):
                pass
        colors = loose_json(os.path.join(root, "Formats", "card_colors.json"))
        self.nonland = {front(x["Name"]): x.get("Color") or "" for x in colors.get("NonLands") or []}
        self.land = {front(x["Name"]): x.get("Color") or "" for x in colors.get("Lands") or []}
        try:
            over = loose_json(os.path.join(base, "color_overrides.json"))
            for x in over.get("NonLands") or []:
                self.nonland[front(x["Name"])] = x.get("Color") or ""
            for x in over.get("Lands") or []:
                self.land[front(x["Name"])] = x.get("Color") or ""
        except (ValueError, OSError):
            pass

    def color(self, main, side):
        # (the main deck's colours: a blue card in the sideboard doesn't make a red deck Izzet)
        cs = set()
        for n in main:
            cs.update(self.nonland.get(n, ""))
        if not cs:
            for n in main:
                cs.update(self.land.get(n, ""))
        return ordered(cs)

    @staticmethod
    def holds(cond, main, side):
        t = str(cond.get("Type") or "").lower()
        cards = [front(c) for c in cond.get("Cards") or []]
        both = main | side
        if t == "inmainboard":
            return all(c in main for c in cards)
        if t == "insideboard":
            return all(c in side for c in cards)
        if t == "inmainorsideboard":
            return all(c in both for c in cards)
        if t == "oneormoreinmainboard":
            return any(c in main for c in cards)
        if t == "oneormoreinsideboard":
            return any(c in side for c in cards)
        if t == "oneormoreinmainorsideboard":
            return any(c in both for c in cards)
        if t == "twoormoreinmainboard":
            return len({c for c in cards if c in main}) >= 2
        if t == "twoormoreinsideboard":
            return len({c for c in cards if c in side}) >= 2
        if t == "twoormoreinmainorsideboard":
            return len({c for c in cards if c in both}) >= 2
        if t == "doesnotcontain":
            return not any(c in both for c in cards)
        if t == "doesnotcontainmainboard":
            return not any(c in main for c in cards)
        if t == "doesnotcontainsideboard":
            return not any(c in side for c in cards)
        return False

    def name(self, main_list, side_list):
        """The deck's archetype: the most particular archetype whose rules it meets (then a variant of it, if it
        meets one's), with its colours first when the archetype says so ("Izzet Prowess"); else the closest of the
        format's general kinds by the cards it shares ("Golgari Midrange"); else its colours ("Dimir deck")."""
        main, side = {front(n) for n, _ in main_list}, {front(n) for n, _ in side_list}
        col = COLOR_NAMES.get(self.color(main, side), "")
        best = None
        for a in self.archetypes:
            conds = a.get("Conditions") or []
            if conds and all(self.holds(c, main, side) for c in conds):
                if best is None or len(conds) > len(best.get("Conditions") or []):
                    best = a
        if best is not None:
            name, with_color = spaced(best.get("Name")) or "Deck", best.get("IncludeColorInName")
            for v in best.get("Variants") or []:
                vc = v.get("Conditions") or []
                if vc and all(self.holds(c, main, side) for c in vc):
                    name, with_color = spaced(v.get("Name")) or name, v.get("IncludeColorInName")
                    break
            return (col + " " + name).strip() if with_color and col else name
        top, score = None, 0.0
        for fb in self.fallbacks:
            s = len(fb["_cards"] & main) / len(fb["_cards"])
            if s > score:
                top, score = fb, s
        if top is not None and score >= 0.1:
            return (col + " " + spaced(top.get("Name"))).strip() if top.get("IncludeColorInName") and col else spaced(top.get("Name")) or "Deck"
        return (col + " deck") if col else "Deck"


def spaced(name):
    """"AmuletTitan" -> "Amulet Titan" (some archetypes are named like their file)."""
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", str(name or "")).strip()


def place_of(result):
    m = re.match(r"\s*(\d+)", str(result or ""))
    return int(m.group(1)) if m else None


def pairs(entries):
    out = []
    for e in entries or []:
        n, c = str(e.get("CardName") or "").strip(), e.get("Count")
        if n and isinstance(c, int) and c > 0:
            out.append((n, c))
    return out


def read_events(cache, since):
    """Each event's file from the last days, newest first: (date, source, data)."""
    found = []
    for src, folder in (("mtgo", "mtgo.com_limited_data"), ("mtgo", "mtgo.com"), ("melee", "melee.gg")):
        for path in glob.glob(os.path.join(cache, "Tournaments", folder, "*", "*", "*", "*.json")):
            parts = path.replace("\\", "/").split("/")
            try:
                day = date(int(parts[-4]), int(parts[-3]), int(parts[-2]))
            except (ValueError, IndexError):
                continue
            if day < since:
                continue
            if src == "mtgo" and not MTGO_EVENT.search(os.path.basename(path)):
                continue
            found.append((day, src, path))
    found.sort(key=lambda x: x[0], reverse=True)
    for day, src, path in found:
        try:
            with open(path, encoding="utf-8") as f:
                yield day, src, json.load(f)
        except (OSError, ValueError):
            continue


def format_of(text):
    t = str(text or "").lower()
    for f in FORMATS:
        if f.lower() in t:
            return f
    return None


def build(cache, fmt_root, days=30, today=None):
    today = today or datetime.now(timezone.utc).date()
    since = today - timedelta(days=days)
    rules = {f: Format(fmt_root, f) for f in FORMATS if os.path.isdir(os.path.join(fmt_root, "Formats", f))}
    names, name_at = [], {}
    by_format = {f: [] for f in rules}
    seen = set()
    for day, src, ev in read_events(cache, since):
        t = ev.get("Tournament") or {}
        f = format_of(t.get("Formats")) or format_of(t.get("Name"))
        if f not in rules or len(by_format[f]) >= PER_FORMAT:
            continue
        decks = ev.get("Decks") or []
        if src == "melee" and len(decks) < MIN_PLAYERS_MELEE:
            continue
        event = re.sub(r"\s+", " ", str(t.get("Name") or "")).strip()
        # (only the top 8; Melee's names are often in two languages, "标准杯3 / Standard Cup 3": the English one)
        if " / " in event and re.search(r"[^\x00-\x7f]", event.split(" / ")[0]):
            event = event.split(" / ", 1)[1].strip()
        for d in decks:
            if len(by_format[f]) >= PER_FORMAT:
                break
            place = place_of(d.get("Result"))
            if place is None or place > TOP:
                continue
            main, side = pairs(d.get("Mainboard")), pairs(d.get("Sideboard"))
            if sum(c for _, c in main) < 40:
                continue
            key = (f, tuple(sorted(main)), tuple(sorted(side)))
            if key in seen:
                continue
            seen.add(key)
            uri = str(d.get("AnchorUri") or "")
            if src == "mtgo":
                ref = uri.split("/decklist/", 1)[1] if "/decklist/" in uri else ""
            else:
                ref = uri.rsplit("/", 1)[1] if "/Decklist/View/" in uri else ""
            flat = []
            for lst in (main, side):
                out = []
                for n, c in lst:
                    if n not in name_at:
                        name_at[n] = len(names)
                        names.append(n)
                    out += [name_at[n], c]
                flat.append(out)
            by_format[f].append([f, rules[f].name(main, side), event, place, day.isoformat(), src, ref, flat[0], flat[1]])
    formats, decks = [], []
    for f in FORMATS:
        ds = by_format.get(f) or []
        if not ds:
            continue
        fi = len(formats)
        formats.append([f, "Constructed", max(d[4] for d in ds), 1, "", "mtgo"])
        for d in ds:
            d[0] = fi
            decks.append(d)
    return {"format": FORMAT, "generated": datetime.now(timezone.utc).isoformat(), "names": names, "formats": formats, "decks": decks}


def write(out_dir, data):
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    path = os.path.join(out_dir, "decks.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(path + ".tmp", path)
    stamp = hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]
    vpath = os.path.join(out_dir, "version.json")
    with open(vpath, encoding="utf-8") as f:
        version = json.load(f)
    version["decks"] = stamp
    with open(vpath + ".tmp", "w", encoding="utf-8") as f:
        json.dump(version, f, separators=(",", ":"))
    os.replace(vpath + ".tmp", vpath)
    return stamp, len(text)


def main(argv):
    if len(argv) not in (4, 5):
        print(__doc__)
        return 2
    if not os.path.exists(os.path.join(argv[3], "version.json")):
        print("No card data in %s to go with (build_data.py first): the deck lists wait." % argv[3])
        return 1
    data = build(argv[1], argv[2], int(argv[4]) if len(argv) == 5 else 30)
    if not data["decks"]:
        print("No tournament decks found: the app keeps the last ones.")
        return 1
    stamp, size = write(argv[3], data)
    per = {}
    for d in data["decks"]:
        per[data["formats"][d[0]][0]] = per.get(data["formats"][d[0]][0], 0) + 1
    print("MTG Vault decks: %d decks (%s), %d card names, %d KB (%s)" % (
        len(data["decks"]), ", ".join("%s %d" % kv for kv in per.items()), len(data["names"]), size // 1024, stamp))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
