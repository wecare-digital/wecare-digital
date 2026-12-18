"""Read-only catalogue artwork generator. No credentials, AWS writes, price changes or publication."""
import argparse
import concurrent.futures
import hashlib
import io
import json
import pathlib
import re
import urllib.request

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROWS = json.loads("[[\"sutra\",\"GOS7K4M2\",\"PRODUCTS\",\"SUTRA\",\"Run customer journeys simply.\",\"green\",\"sutra\",true],[\"atmos-nano-climate\",\"NCL8K4M2\",\"PRODUCTS\",\"NANO CLIMATE\",\"Air and weather intelligence.\",\"blue\",\"vayulok\",true],[\"elsewhere-arogya-yatra\",\"BRX5N8Q3\",\"PRODUCTS\",\"AROGYA YATRA\",\"Medical travel and appointments.\",\"red\",\"elsewhere-arogya-yatra\",true],[\"visa\",\"EVS9P4L7\",\"ELSEWHERE\",\"VISA\",\"Prepare and track visa steps.\",\"blue\",\"visa\",false],[\"trip\",\"ETR6M3K8\",\"ELSEWHERE\",\"TRIP\",\"Plan trips around your needs.\",\"blue\",\"trip\",false],[\"activities\",\"ACT7Q5M3\",\"ELSEWHERE\",\"ACTIVITIES\",\"Find activities for the trip.\",\"blue\",\"activities\",false],[\"expo-week\",\"EXP4Q7N5\",\"PRODUCTS\",\"EXPO WEEK\",\"Explore places before you go.\",\"blue\",\"expo-week\",false],[\"drafting\",\"DDF8K5P2\",\"DASTAVEZ\",\"DRAFTING\",\"Draft the business documents.\",\"amber\",\"drafting\",false],[\"registration\",\"DRG7M4Q9\",\"DASTAVEZ\",\"REGISTRATION\",\"Organise registration papers.\",\"amber\",\"registration\",false],[\"legal-reference\",\"DLR5P8K3\",\"DASTAVEZ\",\"LEGAL REFERENCE\",\"Find the source that applies.\",\"amber\",\"legal-reference\",false],[\"guided-resolution\",\"CGR9N6M4\",\"CLEAR CLOSURE\",\"GUIDED RESOLUTION\",\"Find a clearer path forwards.\",\"purple\",\"guided-resolution\",false],[\"case-submission\",\"CCS7K3P8\",\"CLEAR CLOSURE\",\"CASE SUBMISSION\",\"Prepare and submit your case.\",\"purple\",\"case-submission\",false],[\"paperwork\",\"CPW5M9Q2\",\"CLEAR CLOSURE\",\"PAPERWORK\",\"Prepare the needed paperwork.\",\"purple\",\"paperwork\",false],[\"puja-guidance\",\"RPG8N4K6\",\"AASTHA\",\"VIDHI\",\"Follow puja steps one by one.\",\"amber\",\"puja-guidance\",true],[\"diy-puja-kit\",\"RDK6P3M9\",\"AASTHA\",\"SAMAGRI\",\"Puja essentials, kept simple.\",\"amber\",\"diy-puja-kit\",true],[\"aastha-panchang\",\"PNC6K4Q8\",\"AASTHA\",\"PANCHANG\",\"Traditional calendar guidance.\",\"amber\",\"aastha-panchang\",true],[\"anew\",\"ANW7Q5K2\",\"PRODUCTS\",\"ANEW\",\"See your choice more clearly.\",\"green\",\"anew\",false],[\"kaushal\",\"KSL9M2Q4\",\"HUNAR\",\"KAUSHAL\",\"Build useful skills for work.\",\"blue\",\"kaushal\",false],[\"prastuti\",\"PST7K4N2\",\"HUNAR\",\"PRASTUTI\",\"Present your profile clearly.\",\"blue\",\"prastuti\",false],[\"niji-setu\",\"NJS5K8Q3\",\"PRODUCTS\",\"NIJI SETU\",\"Call without sharing numbers.\",\"blue\",\"niji-setu\",false],[\"submit-request\",\"RSR7M2P9\",\"REQUEST\",\"SUBMIT REQUEST\",\"Start a tracked request here.\",\"amber\",\"submit-request\",false],[\"request-amendment\",\"RAM5Q8K4\",\"REQUEST\",\"REQUEST AMENDMENT\",\"Change a request in progress.\",\"amber\",\"request-amendment\",false],[\"drop-docs\",\"RDD9P3M7\",\"REQUEST\",\"DROP DOCS\",\"Send your required documents.\",\"amber\",\"drop-docs\",false],[\"vault\",\"RVT6K4Q8\",\"REQUEST\",\"VAULT\",\"Get copies of your documents.\",\"amber\",\"vault\",false],[\"track\",\"SHT8M5P3\",\"SHIPMENTS\",\"TRACK\",\"Track your shipment for free.\",\"blue\",\"track\",true],[\"request-pickup\",\"SHP7Q4N9\",\"SHIPMENTS\",\"REQUEST PICKUP\",\"Arrange collection of papers.\",\"blue\",\"request-pickup\",false],[\"merchandise\",\"PMD9Q3P6\",\"PARTNER\",\"MERCHANDISE\",\"WECARE.DIGITAL branded goods.\",\"green\",\"merchandise\",false],[\"kiosk\",\"PKS7K5M4\",\"PARTNER\",\"KIOSK\",\"Put your kiosk to work today.\",\"green\",\"kiosk\",false],[\"contribute\",\"CNT5Q2M8\",\"PRODUCTS\",\"CONTRIBUTE\",\"Support our editorial work.\",\"green\",\"anew\",true]]")
COLORS = {"green":"#2F855A","blue":"#1D4ED8","amber":"#F0A818","red":"#C2413B","purple":"#7C3AED"}

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--font", required=True, type=pathlib.Path)
    p.add_argument("--out", required=True, type=pathlib.Path)
    args = p.parse_args()
    assert len(ROWS) == 29 and len({r[1] for r in ROWS}) == 29
    assert all(re.fullmatch(r"[A-Z0-9]{8}", r[1]) for r in ROWS)
    args.out.mkdir(parents=True, exist_ok=False)
    products = args.out / "products"
    products.mkdir()

    def font(size, weight):
        f = ImageFont.truetype(str(args.font), size)
        f.set_variation_by_axes([14, weight])
        return f

    def load(stem):
        url = "https://wecare.digital/api/catalog-media/" + stem + "-4096.png"
        with urllib.request.urlopen(url, timeout=45) as resp:
            if resp.headers.get_content_type() != "image/png":
                raise ValueError("Unexpected content type: " + stem)
            data = resp.read(5_000_001)
        if len(data) > 5_000_000:
            raise ValueError("Oversize: " + stem)
        im = Image.open(io.BytesIO(data))
        im.load()
        if im.size != (4096,4096) or im.format != "PNG":
            raise ValueError("Incorrect master: " + stem)
        return im.convert("RGB"), hashlib.sha256(data).hexdigest()

    def wrap(s, f, limit):
        if f.getlength(s) <= limit:
            return [s]
        words = s.split()
        pairs = [(" ".join(words[:i]), " ".join(words[i:])) for i in range(1, len(words))]
        fit = [pair for pair in pairs if max(f.getlength(x) for x in pair) <= limit]
        if not fit:
            raise ValueError("Title overflow: " + s)
        return list(min(fit, key=lambda pair: abs(f.getlength(pair[0])-f.getlength(pair[1]))))

    def render(row):
        stem, sku, family, title, subtitle, color, source, redraw = row
        original, source_hash = load(source)
        im = original.copy()
        ftitle, flabel, fsub, fsku = font(450,700), font(120,600), font(170,400), font(155,500)
        if redraw:
            lines = wrap(title, ftitle, 3370)
            if fsub.getlength(subtitle) > 3370:
                raise ValueError("Subtitle overflow: " + stem)
            box = (285,1295,3890,2940)
            w, h = box[2]-box[0], box[3]-box[1]
            mask = Image.new("L", (w,h), 0)
            ImageDraw.Draw(mask).rectangle((36,36,w-37,h-37), fill=255)
            mask = mask.filter(ImageFilter.GaussianBlur(12))
            im.paste(Image.new("RGB",(w,h),"white"),box[:2],mask)
            d = ImageDraw.Draw(im)
            d.text((384,1470), family, font=flabel, fill=COLORS[color], anchor="lt")
            top = 1760 if len(lines)==1 else 1650
            for i, line in enumerate(lines):
                d.text((384,top+405*i),line,font=ftitle,fill="#111111",anchor="lt")
            rule_y = 2350 if len(lines)==1 else 2530
            d.rounded_rectangle((384,rule_y,1000,rule_y+80),radius=40,fill=COLORS[color])
            d.text((384,rule_y+220),subtitle,font=fsub,fill="#151515",anchor="lt")
        d = ImageDraw.Draw(im)
        sku_text = "SKU: " + sku
        assert fsku.getlength(sku_text) < 1600
        d.text((3712,3650),sku_text,font=fsku,fill="#454545",anchor="rt")
        protected = [(0,0,2200,1250),(2950,0,4096,1250),(0,3000,1600,4096)]
        for rect in protected:
            if ImageChops.difference(im.crop(rect),original.crop(rect)).getbbox():
                raise ValueError("Protected original artwork changed: " + stem)
        target = products / (stem + "-4096.png")
        im.save(target, format="PNG", compress_level=6)
        with Image.open(target) as saved:
            saved.load()
            assert saved.format == "PNG" and saved.size == (4096,4096)
            assert ImageChops.difference(saved.convert("RGB"),im).getbbox() is None
            preview = saved.convert("RGB").resize((256,256),Image.Resampling.LANCZOS)
        meta = {"filename":target.name,"sku":sku,"family":family,"title":title,
                "subtitle":subtitle,"redrawn":redraw,"width":4096,"height":4096,
                "bytes":target.stat().st_size,"sha256":hashlib.sha256(target.read_bytes()).hexdigest(),
                "source":source+"-4096.png","sourceSha256":source_hash,
                "originalLogoAndCornersPreserved":True}
        print("QA:", target.name, sku, target.stat().st_size, "bytes", flush=True)
        return preview,meta

    sheet = Image.new("RGB",(5*276+16,6*276+16),"#e8eae7")
    manifest = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        for i,(preview,meta) in enumerate(pool.map(render,ROWS)):
            sheet.paste(preview,(16+(i%5)*276,16+(i//5)*276))
            manifest.append(meta)
    assert len(manifest)==29
    sheet.save(args.out/"catalogue-v4-contact-sheet.png",format="PNG")
    (args.out/"catalogue-v4-manifest.json").write_text(
        json.dumps({"version":"v4-review","count":len(manifest),
                    "source":"V3 original public masters","skuPosition":"bottom right",
                    "embeddedPrice":False,"items":manifest},ensure_ascii=False,indent=2)+"\n",
        encoding="utf-8")
    print("REVIEW_SET_READY",len(manifest))

if __name__ == "__main__":
    main()
