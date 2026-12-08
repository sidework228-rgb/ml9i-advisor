#!/usr/bin/env python3
"""Build the v1 site datasets (src/data/*.json) from the local research folder.

Usage (from the repo root):
    python3 -I scripts/build-data.py [--src ~/Documents/ML9I] [--out src/data]

Reads only these sources (all outside the repo, read-only):
  research/chances/chances.md               main page of the in-game "Chance" document (Com2uS)
  research/chances/sheets/**.csv            the workbooks it links, one CSV per tab
  flows/reroll/tiers.json                   our own reroll tier scoring (names only + points)
  research/pitch-arsenals-2026-10-13.md     our own pitch arsenals, read from game screens

HARD RULE: nothing from 9inningscompanion.com is shipped. The arsenal tables' "Base OVR" and
"Base STA" columns came from the Companion and are dropped; research/companion-*.csv and
skills-companion-*.md are never opened.

Writes packs.json, tiers.json, arsenals.json, sources.json. Exits 1 if a hard validation check
fails (rates that don't sum to 100%, a tier or arsenal card that can't be resolved is only a warning).
Python 3.9+ stdlib only.
"""
import argparse
import csv
import hashlib
import json
import os
import re
import sys
from collections import OrderedDict, defaultdict

GRADES = ["Normal", "Bronze", "Silver", "Gold", "Diamond"]
SUM_TOL = 0.01  # percentage points; the doc truncates each rate to 10 decimals

# Chance-document capture (see research/README.md): page + workbooks fetched 2026-11-06,
# reflecting Com2uS's 2026-10-29 update.
CHANCE_URL = "https://hive-fn.qpyou.cn/markup/img/tf/mlb9innings/mlb9innings17_en.html"
CHANCE_CAPTURED = "2026-11-06"
CHANCE_PUBLISHED = "2026-10-29"

W4 = "Chance_297_20261029_(4)"
W6 = "Chance_295_20261001_(6)"

# Per-player packs we ship: (id, family, workbook dir, filename prefix, linked grade-pack id or None).
PLAYER_PACKS = [
    ("legend-player-pack", "legend", W4, "27_", "all-legend-player-pack"),
    ("legend-pitcher-batter-player-pack", "legend", W4, "28_", "all-legend-player-pack"),
    ("all-supreme-player-pack", "supreme", W6, "01_", None),
    ("supreme-player-pack", "supreme", W4, "37_", None),
    ("2nd-supreme-player-pack", "supreme", W4, "39_", None),
    ("3rd-supreme-player-pack", "supreme", W4, "41_", None),
    ("4th-supreme-player-pack", "supreme", W4, "43_", None),
    ("5th-supreme-player-pack", "supreme", W4, "45_", None),
    ("6th-supreme-player-pack", "supreme", W4, "47_", None),
    ("7th-supreme-player-pack", "supreme", W4, "49_", None),
    ("1st-draft-supreme-player-pack", "supreme", W6, "03_", None),
    ("2nd-draft-supreme-player-pack", "supreme", W6, "05_", None),
    ("3rd-draft-supreme-player-pack", "supreme", W6, "07_", None),
    ("4th-draft-supreme-player-pack", "supreme", W6, "09_", None),
    ("5th-draft-supreme-player-pack", "supreme", W6, "11_", None),
    ("6th-draft-supreme-player-pack", "supreme", W6, "13_", None),
    ("7th-draft-supreme-player-pack", "supreme", W6, "15_", None),
    ("normal-vintage-player-pack", "vintage", W4, "21_", "basic-vintage-player-pack"),
    ("intermediate-vintage-player-pack", "vintage", W4, "22_", "intermediate-vintage-player-pack"),
    ("premium-vintage-player-pack", "vintage", W4, "23_", "premium-vintage-player-pack"),
    ("position-selective-vintage-premium-pack", "vintage", W4, "24_", "premium-vintage-player-pack"),
    ("ultimate-vintage-player-pack", "vintage", W4, "25_", "ultimate-vintage-player-pack"),
    ("diamond-vintage-player-pack", "vintage", W4, "26_", None),
]

# What a brand-new account's inbox gives (flows/reroll/README.md, observed 2026-10-13/14).
NEW_ACCOUNT = [
    {"item": "Legend Player Pack", "qty": 1, "ref": "legend-player-pack", "scored": True},
    {"item": "ALL Supreme Player Pack", "qty": 1, "ref": "all-supreme-player-pack", "scored": True},
    {"item": "Ultimate Vintage Player Pack", "qty": 1, "ref": "ultimate-vintage-player-pack", "scored": True},
    {"item": "Diamond Skill Trainer Recruit Ticket", "qty": 1, "ref": "diamond-skill-trainer-recruit-ticket", "scored": True},
    {"item": "Ultimate Skill Trainer Recruit Ticket", "qty": 1, "ref": "ultimate-skill-trainer-recruit-ticket", "scored": True},
    {"item": "Signature Player Pack", "qty": 3, "ref": "all-signature-player-pack", "scored": False},
    {"item": "Signature Team Selective Pack", "qty": 2, "ref": "all-team-selective-signature-pack", "scored": False},
    {"item": "Team Selective Diamond Pack", "qty": 1, "ref": "all-team-selective-diamond-pack", "scored": False},
    {"item": "Wish Diamond Prime Pack", "qty": 1, "ref": None, "scored": False},
]

PITCH_TYPES = OrderedDict([
    ("4S", "Four-seam fastball"), ("2S", "Two-seam fastball"), ("CH", "Changeup"), ("SL", "Slider"),
    ("CU", "Curveball"), ("SI", "Sinker"), ("SPL", "Splitter"), ("FK", "Forkball"),
    ("KN", "Knuckleball"), ("KC", "Knuckle curve"), ("CT", "Cutter"),
])

warnings = []
errors = []


def warn(msg):
    warnings.append(msg)


def fail(msg):
    errors.append(msg)


def slug(s):
    s = s.lower().replace("™", "").replace("&", "and")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


def pct(s):
    s = s.strip().rstrip("%").strip()
    return float(s) if s else None


def norm_name(s):
    """Key for matching card names across sources: B.Gibson'68 == B.Gibson '68."""
    return re.sub(r"[\s’`]", "", s).replace("’", "'").lower()


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        h.update(f.read())
    return h.hexdigest()


def r10(x):
    return round(x, 10)


# ---------------------------------------------------------------- Chance main page

def parse_table(lines, i):
    """Parse a markdown table starting at lines[i] (first '|' line). Returns (rows, next_i)."""
    rows = []
    while i < len(lines) and lines[i].startswith("|"):
        cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
        if not all(re.fullmatch(r"-*", c) for c in cells):
            rows.append(cells)
        i += 1
    return rows, i


BULLET_SPLIT = re.compile(r"(?<=[.)%])\s+-\s+(?=[A-Z\[])")
HEADING = re.compile(r"^(?:###\s+|-\s+)?\[([^\[\]]+)\]\s*$")


def parse_chance_page(path):
    lines = open(path, encoding="utf-8").read().splitlines()
    grade_packs, acquisition, tickets = [], [], []
    i = 0
    while i < len(lines):
        m = HEADING.match(lines[i].strip())
        if not m:
            i += 1
            continue
        title = m.group(1).strip()
        j = i + 1
        while j < len(lines) and not lines[j].strip():
            j += 1
        if j >= len(lines) or not lines[j].startswith("|"):
            i += 1
            continue
        rows, k = parse_table(lines, j)
        # bullets until the next heading
        notes = []
        while k < len(lines) and not HEADING.match(lines[k].strip()) and not lines[k].startswith("###"):
            t = lines[k].strip()
            if t.startswith("- "):
                notes.extend(n.strip() for n in BULLET_SPLIT.split(t[2:]) if n.strip())
            k += 1
        header = [c.lower() for c in rows[0]]
        if header[:3] == ["card grade", "card color", "acquisition rate"]:
            rates = OrderedDict()
            for r in rows[1:]:
                rates[r[0]] = pct(r[2])
            grade_packs.append(make_grade_pack(title, rates, notes))
        elif header == ["category", "acquisition rate"]:
            acquisition.append({"title": title, "rows": [{"category": r[0], "rate": pct(r[1])} for r in rows[1:]],
                                "notes": notes})
        elif "ticket" in header[0] and len(rows) > 1 and [c.upper() for c in rows[1][1:5]] == ["BRONZE", "SILVER", "GOLD", "DIAMOND"]:
            # the converted table repeats the header as its first data row
            body = [r for r in rows[1:] if r[1].upper() != "BRONZE"]
            cols = [c.capitalize() for c in rows[1][1:5]] if rows[1][1].upper() == "BRONZE" else \
                ["Bronze", "Silver", "Gold", "Diamond"]
            for r in body:
                rates = OrderedDict((g, pct(v)) for g, v in zip(cols, r[1:5]) if pct(v))
                tickets.append({"id": slug(r[0]), "title": r[0], "table": title, "grade_rates": rates})
        i = k
    return grade_packs, acquisition, tickets


def make_grade_pack(title, rates, notes):
    name = re.sub(r"(,\s*)?Grade Rates?$|\s+Rates$", "", title).strip()
    same = []
    for n in notes:
        m = re.match(r"^(?:All the Packs purchased with Stars, including )?(.+?) ha(?:ve|s) the same (?:acquisition )?rate", n)
        if m and "," in m.group(1) or (m and " and " in m.group(1)):
            same.extend(p.strip() for p in re.split(r",\s*|\s+and\s+", m.group(1)) if p.strip())
    return OrderedDict([
        ("id", slug(re.sub(r"(,\s*)?(Grade )?Rates?$", "", title))),
        ("title", name),
        ("rates", rates),
        ("same_rate_packs", same),
        ("notes", notes),
        ("source", "chances.md [" + title + "]"),
    ])


# ---------------------------------------------------------------- sheets

def find_sheet(sheets_dir, workbook, prefix):
    d = os.path.join(sheets_dir, workbook)
    hits = [f for f in sorted(os.listdir(d)) if f.startswith(prefix) and f.endswith(".csv")]
    if len(hits) != 1:
        raise SystemExit("expected one sheet %s%s* in %s, found %r" % (workbook, prefix, d, hits))
    return os.path.join(workbook, hits[0])


def read_sheet(path):
    """Returns (title, [(section or None, row dict)]). Sections are lines like 'PITCHER SP,,,,,'."""
    with open(path, encoding="utf-8", newline="") as f:
        rows = list(csv.reader(f))
    title = rows[0][0].split(" / ")[0].strip()
    out, section, header = [], None, None
    for r in rows[1:]:
        if not r or not any(c.strip() for c in r):
            continue
        if r[0] == "Grade":
            header = r
            continue
        if r[0].startswith("*"):
            continue
        if header is None or r[0] not in GRADES:
            if re.fullmatch(r"(BATTER|PITCHER)\b.*", r[0]) and not any(c.strip() for c in r[1:]):
                section = r[0].strip()
            continue
        rate = pct(r[-1])
        out.append((section, {"grade": r[0], "type": r[1], "name": r[2].strip(), "rate": rate}))
    return title, out


def build_player_pack(pid, family, rel, title, rows, grade_ref):
    sections = OrderedDict()
    for sec, r in rows:
        sections.setdefault(sec, []).append(r)
    out_sections = []
    for sec, rs in sections.items():
        players = OrderedDict()  # (name, type, occurrence) -> rates
        seen = defaultdict(int)
        for r in rs:
            key = (r["name"], r["type"])
            # a name repeated within the same grade is a different card (e.g. two-way B.Ruth)
            occ = seen[(key, r["grade"])]
            seen[(key, r["grade"])] += 1
            players.setdefault((r["name"], r["type"], occ), OrderedDict())[r["grade"]] = r10(r["rate"])
        plist = []
        for (name, typ, occ), rates in players.items():
            p = OrderedDict([("name", name), ("type", typ), ("rates", rates)])
            if occ:
                p["dup"] = occ + 1
            plist.append(p)
        by_grade, by_grade_type = OrderedDict(), OrderedDict()
        for r in rs:
            by_grade[r["grade"]] = by_grade.get(r["grade"], 0.0) + r["rate"]
            k = r["grade"] + "/" + r["type"]
            by_grade_type[k] = by_grade_type.get(k, 0.0) + r["rate"]
        total = sum(by_grade.values())
        s = OrderedDict()
        if sec:
            s["section"] = sec
        s["total"] = round(total, 6)
        s["grade_rates"] = OrderedDict((g, round(v, 6)) for g, v in sorted(by_grade.items(), key=lambda kv: GRADES.index(kv[0])))
        s["grade_type_rates"] = OrderedDict((k, round(v, 6)) for k, v in by_grade_type.items())
        s["players"] = plist
        out_sections.append(s)
    return OrderedDict([
        ("id", pid), ("title", title), ("family", family), ("grade_pack", grade_ref),
        ("sheet", rel), ("sections", out_sections),
    ])


def split_legend_pb(pack, legend_sps):
    """The Legend (Pitcher/Batter) sheet lists both choices back to back with no header; split them
    by each card's Silver rate (one value per choice) and label the side holding the SP arsenals."""
    sec = pack["sections"][0]
    groups = OrderedDict()
    for p in sec["players"]:
        groups.setdefault(p["rates"].get("Silver"), []).append(p)
    if len(groups) != 2:
        fail("legend P/B pack: expected 2 rate groups, got %d" % len(groups))
        return {}
    new, roles = [], {}
    for rate, plist in groups.items():
        is_p = any(norm_name(p["name"]) in legend_sps for p in plist)
        name = "PITCHER" if is_p else "BATTER"
        by_grade = OrderedDict()
        for p in plist:
            roles[p["name"]] = "P" if is_p else "B"
            for g, v in p["rates"].items():
                by_grade[g] = by_grade.get(g, 0.0) + v
        new.append(OrderedDict([
            ("section", name), ("total", round(sum(by_grade.values()), 6)),
            ("grade_rates", OrderedDict((g, round(v, 6)) for g, v in by_grade.items())),
            ("grade_type_rates", OrderedDict((g + "/Legend", round(v, 6)) for g, v in by_grade.items())),
            ("players", plist)]))
    pack["sections"] = new
    return roles


# ---------------------------------------------------------------- tiers & arsenals

def parse_arsenals(path):
    lines = open(path, encoding="utf-8").read().splitlines()
    out = {"legend": [], "supreme": []}
    cur = None
    i = 0
    while i < len(lines):
        t = lines[i].strip()
        if t.startswith("## Legend"):
            cur = "legend"
        elif t.startswith("## Supreme"):
            cur = "supreme"
        elif t.startswith("|") and cur:
            rows, i = parse_table(lines, i)
            hdr = [c.lower() for c in rows[0]]
            ci, ai = hdr.index("card"), hdr.index("arsenal (grade)")
            # Base OVR / Base STA columns (Companion data) are deliberately not read.
            for r in rows[1:]:
                pitches = []
                for tok in r[ai].split(","):
                    typ, grade = tok.strip().rsplit(" ", 1)
                    if typ not in PITCH_TYPES:
                        fail("arsenals: unknown pitch type %r for %s" % (typ, r[ci]))
                    pitches.append(OrderedDict([("type", typ), ("grade", grade)]))
                stated = int(re.sub(r"\D", "", r[hdr.index("pitches")]))
                if stated != len(pitches):
                    fail("arsenals: %s says %d pitches, lists %d" % (r[ci], stated, len(pitches)))
                out[cur].append(OrderedDict([("card", r[ci].strip()), ("role", "SP"), ("pitches", pitches)]))
            cur = None if cur == "supreme" else cur
            continue
        i += 1
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=os.path.expanduser("~/Documents/ML9I"))
    ap.add_argument("--out", default="src/data")
    a = ap.parse_args()
    src, out = a.src, a.out
    chances = os.path.join(src, "research", "chances")
    sheets_dir = os.path.join(chances, "sheets")
    tiers_path = os.path.join(src, "flows", "reroll", "tiers.json")
    ars_path = os.path.join(src, "research", "pitch-arsenals-2026-10-13.md")
    page_path = os.path.join(chances, "chances.md")

    # --- Chance page
    grade_packs, acquisition, tickets = parse_chance_page(page_path)
    gp_ids = {g["id"] for g in grade_packs}
    for g in grade_packs:
        s = sum(g["rates"].values())
        if abs(s - 100) > SUM_TOL:
            fail("grade pack %s sums to %.4f%%" % (g["id"], s))
    for t in tickets:
        s = sum(t["grade_rates"].values())
        if abs(s - 100) > SUM_TOL:
            fail("ticket %s sums to %.4f%%" % (t["id"], s))

    # --- arsenals first (used to label legend P/B sides)
    ars = parse_arsenals(ars_path)
    legend_sps = {norm_name(x["card"]) for x in ars["legend"]}

    # --- player packs
    player_packs, sheets_used = [], []
    legend_roles = {}
    for pid, family, wb, prefix, gref in PLAYER_PACKS:
        rel = find_sheet(sheets_dir, wb, prefix)
        sheets_used.append(rel)
        title, rows = read_sheet(os.path.join(sheets_dir, rel))
        p = build_player_pack(pid, family, rel, title, rows, gref)
        if pid == "legend-pitcher-batter-player-pack":
            legend_roles = split_legend_pb(p, legend_sps)
        if gref and gref not in gp_ids:
            fail("player pack %s links missing grade pack %s" % (pid, gref))
        for s in p["sections"]:
            if abs(s["total"] - 100) > SUM_TOL:
                fail("player pack %s section %s sums to %.6f%%" % (pid, s.get("section"), s["total"]))
            if gref in gp_ids:
                gp = next(g for g in grade_packs if g["id"] == gref)
                for g, v in gp["rates"].items():
                    got = s["grade_rates"].get(g, 0.0)
                    if abs(got - v) > SUM_TOL:
                        fail("player pack %s %s: %s = %.4f%%, Chance page says %s%%" %
                             (pid, s.get("section") or "", g, got, v))
            dups = [x["name"] for x in s["players"] if x.get("dup")]
            if dups:
                warn("%s lists %s twice in the same grade (two separate cards, e.g. pitcher + batter; "
                     "the sheet doesn't say which is which, kept as entries with dup=2)" % (pid, ", ".join(dups)))
        player_packs.append(p)

    # Supreme packs are not on the Chance main page: derive their grade table from the sheet.
    for p in player_packs:
        if p["family"] == "supreme":
            s = p["sections"][0]
            gp = OrderedDict([
                ("id", p["id"]), ("title", p["title"]),
                ("rates", OrderedDict((g, round(v, 6)) for g, v in reversed(list(s["grade_rates"].items())))),
                ("same_rate_packs", []), ("notes", []),
                ("source", "derived from sheet " + p["sheet"] + " (no grade table on the Chance page)"),
            ])
            grade_packs.append(gp)
            p["grade_pack"] = p["id"]

    # --- Legend card index
    legend_pack = next(p for p in player_packs if p["id"] == "legend-player-pack")
    legends = [x["name"] for x in legend_pack["sections"][0]["players"]]
    legend_set = {norm_name(n) for n in legends}
    legend_pos = {}
    psv = next(p for p in player_packs if p["id"] == "position-selective-vintage-premium-pack")
    for s in psv["sections"]:
        for x in s["players"]:
            if x["type"] == "Legend":
                legend_pos.setdefault(x["name"], []).append(s["section"].split(" ", 1)[1])
    for vid in ("ultimate-vintage-player-pack", "premium-vintage-player-pack", "diamond-vintage-player-pack"):
        vp = next(p for p in player_packs if p["id"] == vid)
        vl = {norm_name(x["name"]) for s in vp["sections"] for x in s["players"] if x["type"] == "Legend"}
        if vl != legend_set:
            warn("%s Legend list differs from the Legend Player Pack: only in vintage %s, only in legend pack %s"
                 % (vid, sorted(vl - legend_set), sorted(legend_set - vl)))
    legend_cards = []
    for n in legends:
        c = OrderedDict([("name", n), ("role", legend_roles.get(n))])
        if n in legend_pos:
            c["positions"] = legend_pos[n]
        legend_cards.append(c)
    missing_role = [n for n in legends if n not in legend_roles]
    if missing_role:
        warn("legends with no pitcher/batter side in the Legend (P/B) pack: %s" % missing_role)

    supreme_names = OrderedDict()
    for p in player_packs:
        if p["family"] == "supreme":
            for x in p["sections"][0]["players"]:
                supreme_names.setdefault(norm_name(x["name"]), x["name"])
    all_sup = next(p for p in player_packs if p["id"] == "all-supreme-player-pack")
    all_sup_set = {norm_name(x["name"]) for x in all_sup["sections"][0]["players"]}
    not_in_all = sorted(v for k, v in supreme_names.items() if k not in all_sup_set)
    if not_in_all:
        warn("info: %d Supremes appear only in numbered/draft Supreme packs, not in the ALL Supreme pack: %s"
             % (len(not_in_all), not_in_all))

    # --- tiers (our own scoring; names mapped to Chance sheet names)
    raw_tiers = json.load(open(tiers_path, encoding="utf-8"))
    legend_by_norm = {norm_name(n): n for n in legends}
    tiers_out = OrderedDict()
    tiers_out["_doc"] = ("Our own reroll tier scoring (not Com2uS data). Card names follow the in-game Chance "
                         "sheets. Points are per new-account reroll; see rules.")
    unmatched_tiers = []
    for fam, index in (("legend", legend_by_norm), ("supreme", supreme_names)):
        tiers_out[fam] = OrderedDict()
        for tier, names in raw_tiers[fam].items():
            mapped = []
            for n in names:
                hit = index.get(norm_name(n))
                if hit is None:
                    unmatched_tiers.append("%s %s-tier %r" % (fam, tier, n))
                    warn("tier card not found in any %s pack: %r (kept as-is)" % (fam, n))
                    hit = n
                elif hit != n:
                    pass
                mapped.append(hit)
            tiers_out[fam][tier] = mapped
    tiers_out["points"] = raw_tiers["points"]
    tiers_out["pause_at_points"] = raw_tiers["pause_at_points"]
    tiers_out["rules"] = OrderedDict([
        ("S_tier_legend_or_supreme", "The Legend (from the Legend pack or the Ultimate Vintage pack) or the Supreme is S-tier; each card counts separately"),
        ("A_tier_legend_or_supreme", "The Legend or the Supreme is A-tier"),
        ("vintage_pack_gives_legend", "The Ultimate Vintage Player Pack gives a Legend"),
        ("legend_or_supreme_is_diamond_grade", "Any Legend or Supreme pulled is Diamond grade"),
        ("ultimate_ticket_gives_diamond_trainer", "The Ultimate Skill Trainer Recruit Ticket gives a Diamond skill trainer"),
        ("diamond_skill_trainer_level_III", "The Diamond Skill Trainer Recruit Ticket gives a level III (Legend Option III) trainer"),
    ])
    for k in tiers_out["points"]:
        if k not in tiers_out["rules"]:
            fail("tiers.json has a points key with no rule text: %s" % k)
    tiers_out["new_account_packs"] = OrderedDict([
        ("legend", "legend-player-pack"), ("supreme", "all-supreme-player-pack"),
        ("vintage", "ultimate-vintage-player-pack"),
        ("diamond_skill_trainer_ticket", "diamond-skill-trainer-recruit-ticket"),
        ("ultimate_skill_trainer_ticket", "ultimate-skill-trainer-recruit-ticket"),
    ])

    # --- arsenals: resolve against packs
    unmatched_ars = []
    for fam, index in (("legend", legend_by_norm), ("supreme", supreme_names)):
        for c in ars[fam]:
            hit = index.get(norm_name(c["card"]))
            if hit is None:
                unmatched_ars.append("%s %r" % (fam, c["card"]))
                warn("arsenal card not found in any %s pack: %r" % (fam, c["card"]))
            else:
                c["card"] = hit
                c["pitch_count"] = len(c["pitches"])
    for c in ars["legend"]:
        if legend_roles.get(c["card"]) == "B":
            warn("arsenal Legend %s is on the batter side of the Legend (P/B) pack" % c["card"])

    # --- skill-trainer tickets
    skill_csv = find_sheet(sheets_dir, "Skill_Trainer_Option_Rates_20260330_EN", "02_")
    sheets_used.append(skill_csv)
    legend_option = parse_legend_option(os.path.join(sheets_dir, skill_csv))
    for t in tickets:
        if "Skill Trainer" in t["title"]:
            t["kind"] = "skill_trainer"
            if t["id"] == "diamond-skill-trainer-recruit-ticket":
                t["legend_option_level_rates"] = legend_option["diamond"]
            elif t["id"] in ("premium-diamond-skill-trainer-recruit-ticket",
                             "premium-diamond-wish-skill-trainer-recruit-ticket"):
                # the level table is published for the Premium ticket; the page says Tier I never
                # appears for either Premium or Premium Wish, so both use it
                t["legend_option_level_rates"] = legend_option["premium"]
            elif t["grade_rates"].get("Diamond"):
                t["diamond_legend_option_level_rates"] = legend_option["diamond"]
                t["note"] = ("Diamond outcome assumed to roll Legend Option levels like a Diamond Skill Trainer "
                             "(the Chance doc doesn't state otherwise)")
        else:
            t["kind"] = "trainer"
    for need in ("diamond-skill-trainer-recruit-ticket", "ultimate-skill-trainer-recruit-ticket"):
        if need not in {t["id"] for t in tickets}:
            fail("ticket %s not found on the Chance page" % need)

    ids = {p["id"] for p in player_packs} | gp_ids | {t["id"] for t in tickets}
    for n in NEW_ACCOUNT:
        if n["ref"] and n["ref"] not in ids:
            fail("new-account item %s refers to missing id %s" % (n["item"], n["ref"]))
        if not n["ref"]:
            warn("new-account item %r has no rate table in the Chance capture" % n["item"])

    packs = OrderedDict([
        ("_doc", "Pack odds from Com2uS's in-game Chance document (rates in percent, as published; each "
                 "rate is truncated to 10 decimals so totals can be off by ~1e-8). grade_packs: one grade table "
                 "per pack family (same_rate_packs share it). player_packs: per-card rates for Legend, Supreme "
                 "and Vintage packs; a card's rates map grade -> percent chance of that exact card+grade per pull."),
        ("captured", CHANCE_CAPTURED), ("published", CHANCE_PUBLISHED),
        ("grade_order", GRADES),
        ("grade_packs", grade_packs),
        ("acquisition_rates", acquisition),
        ("tickets", tickets),
        ("legend_skill_count", legend_option["legend_skills"]),
        ("new_account_rewards", NEW_ACCOUNT),
        ("legend_cards", legend_cards),
        ("player_packs", player_packs),
    ])

    arsenals = OrderedDict([
        ("_doc", "Pitch arsenals of every Legend and Supreme starting pitcher, read from the game's Player Info "
                 "screens (our own capture). Grades S > A > B. Relievers not scanned."),
        ("captured", "2026-10-13"), ("game_version", "11.0.8"),
        ("pitch_types", PITCH_TYPES),
        ("legend", ars["legend"]), ("supreme", ars["supreme"]),
    ])

    validation = OrderedDict([
        ("grade_packs", len(grade_packs)),
        ("player_packs", len(player_packs)),
        ("player_rows", sum(len(s["players"]) for p in player_packs for s in p["sections"])),
        ("legend_cards", len(legends)),
        ("supreme_cards", len(supreme_names)),
        ("arsenal_cards", len(ars["legend"]) + len(ars["supreme"])),
        ("tickets", len(tickets)),
        ("unmatched_tier_names", unmatched_tiers),
        ("unmatched_arsenal_cards", unmatched_ars),
        ("errors", errors),
        ("warnings", warnings),
    ])

    files = [
        ("chance-page", "In-game Chance document, main page", "research/chances/chances.md", CHANCE_URL,
         CHANCE_CAPTURED, CHANCE_PUBLISHED, "packs.json"),
    ]
    for rel in sheets_used:
        files.append(("sheet:" + rel, "Chance workbook tab " + rel, "research/chances/sheets/" + rel,
                      "linked from " + CHANCE_URL, CHANCE_CAPTURED, None, "packs.json"))
    files += [
        ("tiers", "Reroll tier scoring (our analysis, agreed with Will 2026-10-14)", "flows/reroll/tiers.json",
         None, "2026-10-14", None, "tiers.json"),
        ("arsenals", "Pitch arsenals read from the game (v11.0.8)", "research/pitch-arsenals-2026-10-13.md",
         None, "2026-10-13", None, "arsenals.json"),
        ("new-account-contents", "Contents of a new account's inbox (our reroll runs)", "flows/reroll/README.md",
         None, "2026-10-14", None, "packs.json new_account_rewards"),
    ]
    sources = OrderedDict([
        ("_doc", "Provenance for src/data. Built by scripts/build-data.py from the local research folder. "
                 "Nothing here comes from 9inningscompanion.com."),
        ("files", [OrderedDict([("id", f[0]), ("title", f[1]), ("path", f[2]), ("origin", f[3]),
                                ("captured", f[4]), ("published", f[5]), ("used_for", f[6]),
                                ("sha256", sha256(os.path.join(src, f[2])))]) for f in files]),
        ("excluded", ["research/companion-*.csv", "research/skills-companion-*.md",
                      "Base OVR / Base STA columns of research/pitch-arsenals-2026-10-13.md (from 9inningscompanion.com)"]),
        ("validation", validation),
    ])

    os.makedirs(out, exist_ok=True)
    sizes = {}
    for name, obj in (("packs.json", packs), ("tiers.json", tiers_out), ("arsenals.json", arsenals),
                      ("sources.json", sources)):
        path = os.path.join(out, name)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":") if name == "packs.json" else None,
                      indent=None if name == "packs.json" else 1)
            f.write("\n")
        sizes[name] = os.path.getsize(path)

    print("wrote", ", ".join("%s (%.1f KB)" % (k, v / 1024) for k, v in sizes.items()),
          "total %.1f KB" % (sum(sizes.values()) / 1024))
    for k, v in validation.items():
        if k not in ("errors", "warnings"):
            print("  %s: %s" % (k, v))
    for w in warnings:
        print("WARN:", w)
    for e in errors:
        print("ERROR:", e)
    return 1 if errors else 0


def parse_legend_option(path):
    with open(path, encoding="utf-8", newline="") as f:
        rows = list(csv.reader(f))
    res = {"diamond": OrderedDict(), "premium": OrderedDict(), "legend_skills": None}
    mode = None
    skills = set()
    for r in rows:
        cells = [c.strip() for c in r]
        line = " ".join(cells)
        if "(Diamond Skill Trainer)" in line:
            mode = "diamond"
        elif "(Premium Diamond Skill Trainer" in line:
            mode = "premium"
        elif len(cells) > 2 and cells[1] in ("I", "II", "III") and cells[2].endswith("%") and mode:
            res[mode][cells[1]] = pct(cells[2])
        elif cells[1:2] == ["Legend Skill"]:
            mode = None
        elif len(cells) > 3 and cells[2] in ("I", "II", "III") and cells[1]:
            skills.add(cells[1])
        m = re.search(r"equal appearance rate of 1/(\d+)", line)
        if m:
            res["legend_skills"] = int(m.group(1))
    for k in ("diamond", "premium"):
        if abs(sum(res[k].values()) - 100) > SUM_TOL:
            fail("legend option level rates (%s) sum to %s" % (k, sum(res[k].values())))
    if res["legend_skills"] != len(skills):
        warn("legend option sheet says 1/%s per Legend Skill but lists %d skills" % (res["legend_skills"], len(skills)))
    return res


if __name__ == "__main__":
    sys.exit(main())
