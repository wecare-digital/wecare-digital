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
    if place in CITY_ALIASES or place in CITIES or len(place) < 4:
        return CITY_ALIASES.get(place, place)
    return _repair(place, CITY_NAMES)


def _repair(word, vocabulary):
    """Accept one unique edit, including swapped adjacent letters."""
    if word in vocabulary or not word.isalpha():
        return word
    matches = set()
    for name in vocabulary:
        if abs(len(name) - len(word)) > 1:
            continue
        a, b = sorted((word, name), key=len)
        i = next((i for i in range(len(a)) if a[i] != b[i]), len(a))
        if len(a) < len(b):
            ok = a[i:] == b[i+1:]
        else:
            ok = a[i+1:] == b[i+1:] or (a[i:i+2][::-1] == b[i:i+2] and a[i+2:] == b[i+2:])
        if ok:
            matches.add(name)
    return matches.pop() if len(matches) == 1 else word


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


# Normalise common travel phrasing before extracting dates. Keep unknown names
# editable. A bare pair must consist of recognised places, never arbitrary words.
CITIES = set("delhi kolkata mumbai chennai bengaluru hyderabad goa pune jaipur dubai london paris "
             "ahmedabad kochi patna lucknow guwahati singapore bangkok varanasi srinagar indore "
             "del ccu bom blr maa hyd goi gox pnq jai dxb lhr cdg amd cok pat lko gau sin bkk".split())
CITIES.update("bhubaneswar chandigarh coimbatore bhopal amritsar nagpur surat vadodara jodhpur "
              "udaipur ranchi raipur mangalore madurai mysore dhaka doha portblair patna agra "
              "jammu dehradun bagdogra trivandrum tokyo sydney melbourne toronto frankfurt "
              "istanbul kathmandu colombo muscat nyc jfk lax sfo".split())
CITIES.update({"new york", "abu dhabi", "port blair", "san francisco", "los angeles"})
CITY_NAMES = {name for name in CITIES if len(name) >= 5 and name.isalpha()}
CITY_ALIASES.update({"kolkat": "kolkata", "kolkota": "kolkata",
                     "dheli": "delhi", "banglore": "bengaluru"})
WORDS = {
    "दिल्ली": "delhi", "कोलकाता": "kolkata", "मुंबई": "mumbai", "गोवा": "goa",
    "দিল্লি": "delhi", "দিল্লী": "delhi", "কলকাতা": "kolkata", "মুম্বাই": "mumbai", "গোয়া": "goa",
    "से": "to", "থেকে": "to", "तक": "", "যাব": "", "जाना": "", "है": "",
    "कल": "tomorrow", "আগামীকাল": "tomorrow", "কাল": "tomorrow", "আজ": "today", "आज": "today",
    "सुबह": "morning", "সকালে": "morning", "शाम": "evening", "সন্ধ্যায়": "evening",
    "রাতে": "night", "रात": "night", "वापसी": "return", "ফিরতি": "return",
    "फ्लाइट": "", "ফ্লাইট": "", "se": "to", "tak": "", "kal": "tomorrow",
    "subah": "morning", "shaam": "evening", "waapas": "return", "wapas": "return",
}
# Curated language normalization: do not send original text or identifiers to Nova.
# Full words/phrases only; never translate arbitrary numeric values or airport codes.
LANGUAGE_PHRASES = {
    "नई दिल्ली": "delhi", "नयी दिल्ली": "delhi", "नई दिल्‍ली": "delhi",
    "নতুন দিল্লি": "delhi", "day after tomorrow": "day after tomorrow",
    "हवाई टिकट": "", "हवाई यात्रा": "", "বিমানের টিকিট": "", "বিমান টিকিট": "",
    "जाना है": "", "जाने के लिए": "", "चाहिए": "", "जाना चाहता हूं": "",
    "जाना चाहती हूं": "", "যেতে চাই": "", "যাবো": "", "যেতে হবে": "",
    "jana hai": "", "jaana hai": "", "jana h": "", "chahiye": "", "chaiye": "",
    "jaana chahta hu": "", "jana chahti hu": "", "phir wapas": "return",
    "फिर वापस": "return",
}
WORDS.update({
    "बेंगलुरु":"bengaluru", "बैंगलोर":"bengaluru", "बंगलौर":"bengaluru",
    "चेन्नई":"chennai", "हैदराबाद":"hyderabad", "पुणे":"pune", "जयपुर":"jaipur",
    "अहमदाबाद":"ahmedabad", "पटना":"patna", "लखनऊ":"lucknow", "दुबई":"dubai",
    "সিঙ্গাপুর":"singapore", "চেন্নাই":"chennai", "হায়দরাবাদ":"hyderabad",
    "বেঙ্গালুরু":"bengaluru", "ব্যাঙ্গালোর":"bengaluru", "পুনে":"pune",
    "জয়পুর":"jaipur", "ঢাকা":"dhaka", "দুবাই":"dubai", "লন্ডন":"london",
    "मुझे":"", "हमको":"", "हम":"", "की":"", "को":"", "लिए":"",
    "আমাকে":"", "আমি":"", "আমরা":"", "যাব":"", "জন":"", "টি":"",
    "mujhe":"", "muje":"", "humko":"", "humein":"", "hame":"", "jana":"",
    "jaana":"", "hai":"", "hain":"", "ko":"", "liye":"", "ka":"", "ki":"",
    "फ्लाइट्स":"", "उड़ान":"", "टिकट":"", "विमान":"", "বিমান":"", "টিকিট":"",
    "aaj":"today", "aj":"today", "agamikal":"tomorrow",
    "वयस्क":"adults", "बच्चे":"children", "बच्चा":"child", "शिशु":"infant",
    "प्राप्तवयस्क":"adults", "प्राप्तবয়স্ক":"adults", "প্রাপ্তবয়স্ক":"adults",
    "প্রাপ্তবয়স্ক":"adults", "বাচ্চা":"child", "শিশু":"infant",
    "bacche":"children", "bachche":"children", "bache":"children", "baccha":"child",
    "bachcha":"child", "bacha":"child", "vayask":"adults", "bachha":"child",
    "एक":"1", "दो":"2", "तीन":"3", "चार":"4", "पांच":"5", "पाँच":"5",
    "एकটি":"1", "एकজন":"1", "দুই":"2", "তিন":"3", "চার":"4", "পাঁচ":"5",
    "ek":"1", "chaar":"4", "paanch":"5",
    "जनवरी":"jan", "फरवरी":"feb", "मार्च":"mar", "अप्रैल":"apr", "मई":"may",
    "जून":"jun", "जुलाई":"jul", "अगस्त":"aug", "सितंबर":"sep", "अक्टूबर":"oct",
    "नवंबर":"nov", "दिसंबर":"dec", "জানুয়ারি":"jan", "ফেব্রুয়ারি":"feb",
    "মার্চ":"mar", "এপ্রিল":"apr", "মে":"may", "জুন":"jun", "জুলাই":"jul",
    "আগস্ট":"aug", "সেপ্টেম্বর":"sep", "অক্টোবর":"oct", "নভেম্বর":"nov", "ডিসেম্বর":"dec",
    "दोपहर":"afternoon", "দুপুরে":"afternoon", "दुपहर":"afternoon",
    "dopahar":"afternoon", "raat":"night", "sham":"evening",
    "वापस":"return", "ফেরত":"return", "ফিরব":"return", "फिर":"", "phir":"",
    "इकोनॉमी":"economy", "बिजनेस":"business", "ইকোনমি":"economy",
    "सीधी":"direct", "सीधा":"direct", "সরাসরি":"direct",
})
# Additional Indian-script travel vocabulary. These closed dictionaries are
# used only by F009; unknown wording stays editable rather than guessed.
WORDS.update({
    # Marathi (Devanagari)
    "मुंबईहून":"mumbai to", "पुण्याहून":"pune to", "दिल्लीहून":"delhi to",
    "मुंबईला":"mumbai", "दिल्लीला":"delhi", "पुण्याला":"pune",
    "कोलकात्याला":"kolkata", "पासून":"to", "पर्यंत":"", "उद्या":"tomorrow",
    "आज":"today", "प्रौढ":"adults", "मुले":"children", "मुलं":"children",
    "बाळ":"infant", "परत":"return",
    # Gujarati
    "દિલ્હી":"delhi", "મુંબઈ":"mumbai", "અમદાવાદ":"ahmedabad", "સુરત":"surat",
    "કોલકાતા":"kolkata", "ચેન્નઈ":"chennai", "બેંગલુરુ":"bengaluru",
    "થી":"to", "સુધી":"", "આવતીકાલે":"tomorrow", "આજે":"today",
    "પુખ્ત":"adults", "બાળકો":"children", "શિશુ":"infant", "પરત":"return",
    # Punjabi (Gurmukhi)
    "ਦਿੱਲੀ":"delhi", "ਮੁੰਬਈ":"mumbai", "ਅੰਮ੍ਰਿਤਸਰ":"amritsar",
    "ਚੰਡੀਗੜ੍ਹ":"chandigarh", "ਕੋਲਕਾਤਾ":"kolkata", "ਤੋਂ":"to", "ਤੱਕ":"",
    "ਅੱਜ":"today", "ਭਲਕੇ":"tomorrow", "ਬਾਲਗ":"adults", "ਬੱਚੇ":"children",
    "ਵਾਪਸੀ":"return",
    # Tamil
    "சென்னை":"chennai", "டெல்லி":"delhi", "தில்லி":"delhi", "மும்பை":"mumbai",
    "கொல்கத்தா":"kolkata", "பெங்களூரு":"bengaluru", "மதுரை":"madurai",
    "சென்னையிலிருந்து":"chennai to", "மும்பைக்கு":"mumbai", "டெல்லிக்கு":"delhi",
    "இருந்து":"to", "வரை":"", "நாளை":"tomorrow", "இன்று":"today",
    "பெரியவர்கள்":"adults", "குழந்தைகள்":"children", "கைக்குழந்தை":"infant",
    # Telugu
    "హైదరాబాద్":"hyderabad", "ఢిల్లీ":"delhi", "ముంబై":"mumbai",
    "చెన్నై":"chennai", "కోల్‌కతా":"kolkata", "కోల్‌కతాకు":"kolkata",
    "బెంగళూరు":"bengaluru", "నుంచి":"to", "నుండి":"to", "వరకు":"",
    "రేపు":"tomorrow", "ఈరోజు":"today", "పెద్దలు":"adults", "పిల్లలు":"children",
    "శిశువు":"infant", "తిరుగు":"return",
    # Kannada
    "ಬೆಂಗಳೂರು":"bengaluru", "ದೆಹಲಿ":"delhi", "ಮುಂಬೈ":"mumbai",
    "ಚೆನ್ನೈ":"chennai", "ಕೋಲ್ಕತ್ತಾ":"kolkata", "ಮಂಗಳೂರು":"mangalore",
    "ಬೆಂಗಳೂರಿನಿಂದ":"bengaluru to", "ದೆಹಲಿಗೆ":"delhi", "ಮುಂಬೈಗೆ":"mumbai",
    "ಇಂದ":"to", "ತನಕ":"", "ನಾಳೆ":"tomorrow", "ಇಂದು":"today",
    "ವಯಸ್ಕರು":"adults", "ಮಕ್ಕಳು":"children", "ಶಿಶು":"infant",
    # Malayalam
    "കൊച്ചി":"kochi", "ഡൽഹി":"delhi", "മുംബൈ":"mumbai", "ചെന്നൈ":"chennai",
    "ബെംഗളൂരു":"bengaluru", "കൊൽക്കത്ത":"kolkata", "കൊച്ചിയിൽ":"kochi",
    "നിന്ന്":"to", "വരെ":"", "നാളെ":"tomorrow", "ഇന്ന്":"today",
    "മുതിർന്നവർ":"adults", "കുട്ടികൾ":"children", "ശിശു":"infant",
    # Odia
    "ଭୁବନେଶ୍ୱର":"bhubaneswar", "ଦିଲ୍ଲୀ":"delhi", "ମୁମ୍ବାଇ":"mumbai",
    "କୋଲକାତା":"kolkata", "ରୁ":"to", "ପର୍ଯ୍ୟନ୍ତ":"", "ଆସନ୍ତାକାଲି":"tomorrow",
    "ଆଜି":"today", "ବୟସ୍କ":"adults", "ପିଲା":"children",
    # Assamese
    "গুৱাহাটী":"guwahati", "দিল্লী":"delhi", "মুম্বাই":"mumbai",
    "কলকাতা":"kolkata", "পৰা":"to", "লৈ":"", "কাইলৈ":"tomorrow",
    "আজি":"today", "প্ৰাপ্তবয়স্ক":"adults", "শিশু":"infant",
    # Urdu (Arabic script)
    "دہلی":"delhi", "ممبئی":"mumbai", "کولکاتا":"kolkata", "حیدرآباد":"hyderabad",
    "چنئی":"chennai", "سے":"to", "تک":"", "آج":"today", "بالغ":"adults",
    "بچے":"children", "واپسی":"return",
})
# Common mixed-script text with explicit connectors, no open-ended translation.
LANGUAGE_PHRASES.update({
    "હવાઈ ટિકિટ":"", "ਵਾਪਸ ਆਉਣਾ":"return", "విమానం కావాలి":"",
    "விமான டிக்கெட்":"", "ವಿಮಾನ ಟಿಕೆಟ್":"", "വിമാന ടിക്കറ്റ്":"",
    "ہوائی ٹکٹ":"", "دو بالغ":"2 adults",
})

def normalise_language(text):
    for phrase, value in sorted(LANGUAGE_PHRASES.items(), key=lambda pair: -len(pair[0])):
        text = re.sub(r"(?<!\S)" + re.escape(phrase) + r"(?!\S)", value, text)
    # Match a whole token while preserving delimiters used by the itinerary parser.
    parts = re.split(r"([\s,;!?।॥]+)", text)
    normalized = "".join(WORDS.get(part, part) for part in parts).replace("।", " ").replace("॥", " ")
    # English "do" and "teen" are not numeric unless immediately before a traveller label.
    return re.sub(r"\b(do|teen)\s+(?=adults?\b|children\b|child\b|infants?\b)",
                  lambda m: {"do":"2", "teen":"3"}[m[1]] + " ", normalized)

AIRLINES = {"air india express": "IX", "air india": "AI", "indigo": "6E", "spicejet": "SG",
            "akasa": "QP", "emirates": "EK", "qatar airways": "QR", "vistara": "UK"}
PERIODS = ("morning", "afternoon", "evening", "night")


def prepare(text, today):
    if not isinstance(text, str) or len(text) > 200:
        raise ValueError
    text = unicodedata.normalize("NFKC", text).casefold()
    text = "".join(str(unicodedata.decimal(c)) if c.isdecimal() else c for c in text)
    text = normalise_language(text)
    text = " ".join(text.split())
    text = re.sub(r"\b(?:tomoorw|tomorow|tommorow|tommorrow|tomorrw|tmrw|tmr)\b", "tomorrow", text)
    text = re.sub(r"^(?:please )?(?:find |show me |book )?(?:a )?flights? (?:from )?", "", text)
    text = re.sub(r"\b(?:cheapest|cheap|flight tickets?|flights?|please|find|show me|one[ -]way)\b", " ", text)
    text = re.sub(r"\b(?:round[ -]trip|return trip)\b", "return", text)
    filters = {}
    for name, code in AIRLINES.items():
        text, hits = re.subn(r"\b" + name + r"\b", " ", text)
        if hits:
            filters.setdefault("airlines", []).append(code)
    for period in PERIODS:
        text, hits = re.subn(r"\b" + period + r"\b", " ", text)
        if hits:
            filters.setdefault("times", []).append(period)
    text, direct = re.subn(r"\b(?:non[ -]?stop|direct)\b", " ", text)
    if direct:
        filters["nonstop"] = True
    budget = re.search(r"\b(?:under|below|within|up to|budget of)\s*(?:₹|inr)?\s*(\d+(?:,\d{3})*)\s*(k)?\b", text)
    if budget:
        value = int(budget[1].replace(",", "")) * (1000 if budget[2] else 1)
        if 100 <= value <= 10000000:
            filters["maxPrice"] = value
        text = text[:budget.start()] + " " + text[budget.end():]
    text = re.sub(r"\bnext week\b", "next monday", text)
    weekdays = [day.lower() for day in calendar.day_name]
    names = set(weekdays) | {"tomorrow", "today"}
    text = re.sub(r"\b[a-z]{5,10}\b", lambda m: _repair(m[0], names), text)
    reference = today
    def weekday(m):
        nonlocal reference
        modifier, name = m[1], m[2] or m[3]
        target = next(i for i, day in enumerate(weekdays) if day.startswith(name[:3]))
        offset = (target - reference.weekday()) % 7
        if not offset and modifier in ("next", "coming", "upcoming"):
            offset = 7
        reference += timedelta(days=offset)
        return reference.isoformat()
    # Require a modifier for abbreviations so SAT and other airport codes stay intact.
    pattern = (r"\b(?:(next|this|coming|upcoming|on)\s+(mon|tues?|wed|thur?s?|fri|sat|sun|" +
               "|".join(weekdays) + r")|(" + "|".join(weekdays) + r"))\b\.?")
    text = re.sub(pattern, weekday, text)
    text = " ".join(text.split()).strip(" ,")
    text = re.sub(r"^(today|tomorrow|day after tomorrow|\d{4}-\d{2}-\d{2}) (.+?)(?=,| return | \d+ (?:adults?|child(?:ren)?|infants?|seated infant)\b|$)", r"\2 \1", text)
    text = re.sub(r",\s*(?:,\s*)+", ", ", text)
    return text, filters


def known(place):
    return normalise_city(place) in CITIES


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
    text, _ = prepare(text, today)
    text = _normalise(text, today)
    if re.fullmatch(r"[a-z]{3}( [a-z]{3}){2,6}", text) and all(known(w) for w in text.split()):
        points = text.split()
        return "Multi-city", [[a, b, ""] for a, b in zip(points, points[1:])], {}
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
            # Explicit direction in conversational descriptions is deterministic.
            # Only rewrite two recognised whole places; do not guess at unknown
            # words, routes with extra destinations, or ambiguous directions.
            reverse = re.fullmatch(
                r"(?:(?:i (?:want|need) to (?:go|fly|travel)|heading|going|flying|travelling|traveling|fly|travel) )?"
                r"to (.+?) from (.+)", places)
            forward = re.fullmatch(
                r"(?:(?:i (?:want|need) to (?:go|fly|travel)|heading|going|flying|travelling|traveling|fly|travel) )"
                r"from (.+?) to (.+)", places)
            if reverse and all(known(p) for p in reverse.groups()):
                pair = [reverse[2], reverse[1]]
            elif forward and all(known(p) for p in forward.groups()):
                pair = list(forward.groups())
            else:
                pair = places.split(" to ")
            if len(pair) == 1 and not part.startswith("then "):
                pair = re.split(r"\s*(?:->|[/‐‑–—→>-])\s*", places)
            if len(pair) == 1:
                splits = [(places[:i], places[i+1:]) for i, c in enumerate(places)
                          if c == " " and known(places[:i]) and known(places[i+1:])]
                if len(splits) == 1:
                    pair = splits[0]
            pair = [normalise_city(place) for place in pair]
            if len(pair) == 1 and legs and part.startswith("then "):
                pair.insert(0, legs[-1][1])
            if places.startswith("to ") and known(places[3:]) and not legs:
                pair = ["", normalise_city(places[3:])]
            if len(pair) != 2 or not all(re.fullmatch(PLACE, p) or (not p and places.startswith("to ")) for p in pair):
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


def baby_question(text):
    text = normalise_language(unicodedata.normalize("NFKC", text).casefold())
    return bool(re.search(r"\b(?:baby|babies|infants?)\b", text, re.I)
                and not re.search(r"\b(?:lap|seated|seats?)\b", text, re.I))


def safe_prompt(text, today):
    """Only send controlled grammar and anonymous placeholders, never raw text."""
    prepared, _ = prepare(text, today)
    # Don't guess ambiguous dates, extra destinations or passenger quantities.
    parts = _normalise(prepared, today).split(",")
    main = parts[0].strip()
    matches = list(re.finditer(r"\b" + DATE + r"\b", main))
    if len(matches) > 1:
        return None
    day = ""
    if matches:
        try:
            day = _day(matches[0], today)
        except (ValueError, KeyError):
            return None
        main = main[:matches[0].start()] + " DATE " + main[matches[0].end():]
    if re.search(r"\d|@|https?://|\b(?:then|via|back|return|returning|or|versus)\b", main):
        return None
    places, tokens = [], []
    grammar = {"from", "to", "between", "and", "leaving", "depart", "departing", "departures",
               "out", "of", "starting", "in", "for", "heading", "going", "arrive", "arriving",
               "destination", "origin", "fly", "travel", "want", "need", "visit", "at", "DATE"}
    for word in main.split():
        if known(word):
            tokens.append("A" if not places else "B")
            places.append(normalise_city(word))
        elif word in grammar:
            tokens.append(word)
        else:
            tokens.append("_")
    if len(places) != 2 or places[0] == places[1]:
        return None
    return " ".join(tokens), places, day, parts[1:]


def resolve(text, today, choose=None):
    """The model may choose direction only. Dates and passengers always come from rules."""
    _, filters = prepare(text, today)
    plan = text
    used = False
    try:
        trip, legs, pax = parse(text, today)
        if any(len(p.split()) > 3 or re.search(r"\b(?:heading|leaving|going|want|departing|fly|need)\b", p)
               for leg in legs for p in leg[:2]):
            raise ValueError
    except (ValueError, KeyError):
        candidate = safe_prompt(text, today)
        if not candidate or not choose:
            raise ValueError("Check the route") from None
        prompt, places, day, suffix = candidate
        answer = choose(prompt)
        if (answer not in ("AB", "BA")
                or (answer == "AB" and "to A from B" in prompt)
                or (answer == "BA" and "A to B" in prompt)):
            raise ValueError("Check the route")
        if answer == "BA":
            places.reverse()
        plan = ", ".join([(" to ".join(places) + " " + day).strip(), *suffix])
        if filters:
            plan += " " + filter_label(filters).replace(" · ", " ")
        trip, legs, pax = parse(plan, today)
        used = True
    return dict(trip=trip, legs=legs, pax=pax, filters=filters, plan=plan, assisted=used,
                checkInfant=baby_question(text))


def checked_filters(value):
    if not isinstance(value, dict):
        raise ValueError
    out = {}
    for key, allowed in (("times", PERIODS), ("airlines", AIRLINES.values())):
        if key in value:
            items = value[key]
            if not isinstance(items, list) or len(items) > len(allowed) or any(i not in allowed for i in items):
                raise ValueError
            out[key] = items
    if value.get("nonstop") is True:
        out["nonstop"] = True
    price = value.get("maxPrice")
    if type(price) is int and 100 <= price <= 10000000:
        out["maxPrice"] = price
    return out


def filter_label(prefs):
    labels = [t.title() for t in prefs.get("times", [])]
    labels.extend(k.title() for k, v in AIRLINES.items() if v in prefs.get("airlines", []))
    if prefs.get("nonstop"):
        labels.append("Nonstop")
    if prefs.get("maxPrice"):
        labels.append(f"Up to ₹{prefs['maxPrice']:,}")
    return " · ".join(labels)
