"""Best-effort product info extraction from a page the user supplies. Returns ONLY fields actually found."""
import ipaddress, json, re, socket, urllib.robotparser
from urllib.parse import urlparse
import httpx

UA = "AICommandOfficeEngine/0.1 (user-initiated product lookup)"


def _public(host):
    for fam, *_x, sa in socket.getaddrinfo(host, None):
        ip = ipaddress.ip_address(sa[0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved: return False
    return True


def extract(url):
    u = urlparse(url)
    if u.scheme not in ("http", "https") or not u.hostname: raise ValueError("only http(s) URLs")
    if not _public(u.hostname): raise ValueError("refusing private/local address")
    try:
        rp = urllib.robotparser.RobotFileParser(); rp.parse(httpx.get(f"{u.scheme}://{u.netloc}/robots.txt", timeout=8, headers={"User-Agent": UA}).text.splitlines())
        if not rp.can_fetch(UA, url): raise PermissionError("robots.txt disallows automated access; enter details manually")
    except (httpx.HTTPError, UnicodeError): pass
    r = httpx.get(url, timeout=15, follow_redirects=True, headers={"User-Agent": UA, "Accept-Language": "en,ms;q=0.8"})
    if r.status_code >= 400: raise RuntimeError(f"page returned HTTP {r.status_code}; enter details manually")
    return parse(r.text, url)


def parse(html, url=""):
    out, meta = {}, lambda k: (re.search(r'<meta[^>]+(?:property|name)=["\']%s["\'][^>]*content=["\']([^"\']*)' % re.escape(k), html, re.I) or [None, None])[1]
    t = meta("og:title") or (re.search(r"<title[^>]*>([^<]+)", html, re.I) or [None, None])[1]
    if t: out["name"] = t.strip()
    d = meta("og:description") or meta("description")
    if d: out["description"] = d.strip()
    if meta("og:image"): out["image"] = meta("og:image")
    for blk in re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', html, re.S | re.I):
        try: data = json.loads(blk)
        except ValueError: continue
        for n in (data if isinstance(data, list) else data.get("@graph", [data])):
            if isinstance(n, dict) and "Product" in str(n.get("@type")):
                off = n.get("offers"); off = off[0] if isinstance(off, list) and off else off
                if isinstance(off, dict) and off.get("price"): out["price"] = f"{off.get('priceCurrency', '')} {off['price']}".strip(); out["price_source"] = "page structured data"
                if n.get("brand"): out["brand"] = n["brand"].get("name") if isinstance(n["brand"], dict) else str(n["brand"])
    out["source_url"] = url; out["note"] = "Only fields found on the page are returned. Verify before publishing; fill the rest manually."
    return out
