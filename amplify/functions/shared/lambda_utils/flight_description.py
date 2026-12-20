"""F009a subset of src/components/flight/parseQuery.ts. Never log the sentence."""
import calendar
import re
import unicodedata
from datetime import date, timedelta

MONTHS = {name.lower(): i for names in (calendar.month_name, calendar.month_abbr)
          for i, name in enumerate(names) if i}
DATE = r"(?:on )?(\d{1,2})(?:st|nd|rd|th)? (\w+)(?: (\d{4}))?"
PLACE = r"[a-z][a-z .'-]{1,29}"


# Whole-place aliases only. Never fuzzy-match an airport code or choose between airports.
CITY_ALIASES = {
    "dehii": "delhi", "dehli": "delhi", "delih": "delhi", "dilli": "delhi",
    "new delhi": "delhi", "kolkatta": "kolkata", "calcutta": "kolkata",
    "bombay": "mumbai", "bangalore": "bengaluru", "madras": "chennai",
}


def normalise_city(value):
    place = " ".join(value.casefold().split())
    return CITY_ALIASES.get(place, place)


def _day(match, today):
    day, month, year = match.groups()[-3:]
    m = MONTHS[month]
    implicit = today.year + int((m, int(day)) < (today.month, today.day))
    return date(int(year or implicit), m, int(day)).isoformat()


def _numeric_day(match):
    day, month, year = match.groups()
    if not 1 <= int(month) <= 12:
        raise ValueError
    suffix = "" if not year else " " + ("20" + year if len(year) == 2 else year)
    return f"{day} {calendar.month_abbr[int(month)].lower()}{suffix}"


def _normalise(text, today):
    text = " ".join(unicodedata.normalize("NFKC", text).casefold().split()).rstrip(".,!? ")
    text = re.sub(r"^(?:please )?(?:find |show me |book )?(?:a )?flights? (?:from )?", "", text)
    text = re.sub(r"\b(?:business|economy) class\b", lambda m: m[0][:-6], text)
    # Expand relative days before splitting legs, relative to the same request date.
    offsets = {"today": 0, "tomorrow": 1, "day after tomorrow": 2}
    text = re.sub(r"\b(day after tomorrow|today|tomorrow)\b",
                  lambda m: (today + timedelta(days=offsets[m[0]])).strftime("%d %b %Y").lower(), text)
    text = re.sub(r"\b(\d{4})-(\d{2})-(\d{2})\b",
                  lambda m: date.fromisoformat(m[0]).strftime("%d %b %Y").lower(), text)
    text = re.sub(r"\b(\d{1,2})(?:st|nd|rd|th)?[-/ ]?([a-z]{3,9})\b",
                  lambda m: f"{m[1]} {m[2]}" if m[2] in MONTHS else m[0], text)
    text = re.sub(r"\b(\d{1,2})[./-](\d{1,2})(?:[./-](\d{4}|\d{2}))?\b", _numeric_day, text)
    text = re.sub(r"\b(kid|kids)\b", "child", text)
    text = re.sub(r"\b(?:baby|babies)\b", "infant", text)
    text = re.sub(r"\blap infants?\b|\binfants? (?:on |in )?(?:a |the )?lap\b", "infant", text)
    text = re.sub(r"\bseated infants?\b|\binfants? (?:with |in )?(?:a |own )?seats?\b", "seated infant", text)
    text = re.sub(r"\b(\d)\s*(?=adults?\b|child(?:ren)?\b|infants?\b|seated infant\b)", r"\1 ", text)
    text = re.sub(r"\s*[+&]\s*(?=\d)", ", ", text)
    # Split passenger details before dates so '28 Jan 2 adults' keeps day 28.
    text = re.sub(r",? (?:for |and |with )?(?=\d+ (?:adults?|child(?:ren)?|infants?|seated infant)\b)", ", ", text)
    text = re.sub(r",? (?:in )?(premium economy|economy|business|first(?: class)?)$", r", \1", text)
    return re.sub(r"\b([a-z]+) (\d{1,2})(?:st|nd|rd|th)?\b(?:,(?= \d{4}\b))?",
                  lambda m: f"{m[2]} {m[1]}" if m[1] in MONTHS else m[0], text)


def parse(text, today):
    if not isinstance(text, str) or len(text) > 200:
        raise ValueError
    text = _normalise(text, today)
    wants_return = text.endswith((" return", " return trip"))
    if wants_return:
        text = text.removesuffix(" trip").removesuffix(" return").rstrip(",")
    parts = re.split(r"\s*,\s*|\s+(?=(?:then|returning|return|back) )", text)
    legs, pax, returning = [], {}, False
    for part in parts:
        person = re.fullmatch(r"([0-9]) (adults?|child(?:ren)?|infants?|seated infant)", part)
        if person:
            key = {"child": "children", "children": "children", "seated infant": "infant_seats"}.get(person[2], person[2].rstrip("s") + "s")
            if key in pax:
                raise ValueError
            pax[key] = person[1]
        elif part in ("economy", "premium economy", "business", "first", "first class"):
            if "cabin" in pax:
                raise ValueError
            pax["cabin"] = part.removesuffix(" class").capitalize()
        elif back := re.fullmatch(r"(?:returning|return|back) " + DATE, part):
            if len(legs) != 1:
                raise ValueError
            returning = True
            legs.append([legs[0][1], legs[0][0], _day(back, date.fromisoformat(legs[0][2]))])
        else:
            if returning or len(legs) >= 6:
                raise ValueError
            route = part.removeprefix("then ").removeprefix("from ")
            match = re.fullmatch(r"(.+?) " + DATE, route)
            # A route alone is useful. Keep its date blank for the required picker.
            if not match and (legs or route.endswith(" on")):
                raise ValueError
            # Split after extracting dates. Preserve hyphenated city names around an explicit "to".
            places = match[1] if match else route
            pair = places.split(" to ")
            if len(pair) == 1 and not part.startswith("then "):
                pair = re.split(r"\s*(?:->|[-‐‑–—→>])\s*", places)
            pair = [normalise_city(place) for place in pair]
            if len(pair) == 1 and legs and part.startswith("then "):
                pair.insert(0, legs[-1][1])
            if len(pair) != 2 or not all(re.fullmatch(PLACE, p) for p in pair):
                raise ValueError
            reference = date.fromisoformat(legs[-1][2]) if legs else today
            legs.append([*pair, _day(match, reference) if match else ""])
    if not legs:
        raise ValueError
    if wants_return:
        if len(legs) != 1:
            raise ValueError
        legs.append([legs[0][1], legs[0][0], ""])
        returning = True
    return ("Return" if returning else "Multi-city" if len(legs) > 1 else "One-way"), legs, pax
