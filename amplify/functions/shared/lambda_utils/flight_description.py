"""F009a subset of src/components/flight/parseQuery.ts. Never log the sentence."""
import calendar
import re
from datetime import date

MONTHS = {name.lower(): i for names in (calendar.month_name, calendar.month_abbr)
          for i, name in enumerate(names) if i}
DATE = r"(?:on )?(\d{1,2})(?:st|nd|rd|th)? (\w+)(?: (\d{4}))?"
PLACE = r"[a-z][a-z .'-]{1,29}"


def _day(match, today):
    day, month, year = match.groups()[-3:]
    m = MONTHS[month]
    d = date(int(year or today.year), m, int(day))
    if not year and d < today:
        d = d.replace(year=d.year + 1)
    return d.isoformat()


def parse(text, today):
    if not isinstance(text, str) or len(text) > 200:
        raise ValueError
    text = " ".join(text.lower().split())
    parts = re.split(r"\s*,\s*|\s+(?=(?:then|return|back) )", text)
    legs, pax, returning = [], {}, False
    for part in parts:
        person = re.fullmatch(r"([0-9]) (adults?|child(?:ren)?|infants?)", part)
        if person:
            key = {"adult": "adults", "child": "children", "infan": "infants"}[person[2][:5]]
            if key in pax:
                raise ValueError
            pax[key] = person[1]
        elif part in ("economy", "premium economy", "business", "first", "first class"):
            if "cabin" in pax:
                raise ValueError
            pax["cabin"] = part.removesuffix(" class").capitalize()
        elif back := re.fullmatch(r"(?:return|back) " + DATE, part):
            if len(legs) != 1:
                raise ValueError
            returning = True
            legs.append([legs[0][1], legs[0][0], _day(back, today)])
        else:
            if returning or len(legs) >= 6:
                raise ValueError
            route = part.removeprefix("then ").removeprefix("from ")
            match = re.fullmatch(r"(.+?) " + DATE, route)
            if not match:
                raise ValueError
            pair = match[1].split(" to ")
            if len(pair) == 1 and legs and part.startswith("then "):
                pair.insert(0, legs[-1][1])
            if len(pair) != 2 or not all(re.fullmatch(PLACE, p) for p in pair):
                raise ValueError
            legs.append([*pair, _day(match, today)])
    if not legs:
        raise ValueError
    return ("Return" if returning else "Multi-city" if len(legs) > 1 else "One-way"), legs, pax
