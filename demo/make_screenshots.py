#!/usr/bin/env python3
"""Render screenshots + demo slides from demo/numbers.json (seed-mode run).
Numbers are the real output of the engine on the labelled demo seed."""
import json, os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
N = json.load(open(os.path.join(ROOT, "demo/numbers.json")))
W, H = 1280, 720
BG, CARD, LINE = (11,16,23), (18,26,38), (34,49,74)
TEXT, MUTED, ACCENT = (230,237,247), (143,163,189), (45,212,191)
AMBER, RED, GREEN = (251,191,36), (248,113,113), (74,222,128)
FD = "/usr/share/fonts/truetype/dejavu"
F = lambda n, s: ImageFont.truetype(os.path.join(FD, n), s)
B = lambda s: F("DejaVuSans-Bold.ttf", s)
R = lambda s: F("DejaVuSans.ttf", s)

def canvas(title, sub=""):
    img = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 6], fill=ACCENT)
    d.text((48, 26), "Long Tail Ledger", font=B(22), fill=ACCENT)
    d.text((W-48-d.textlength("DEMO SEED DATA", font=B(15)), 28), "DEMO SEED DATA", font=B(15), fill=AMBER)
    d.text((48, 64), title, font=B(38), fill=TEXT)
    if sub: d.text((48, 116), sub, font=R(20), fill=MUTED)
    return img, d

def money(n): return ("-$" if n < 0 else "$") + f"{abs(round(n)):,}"

pools = sorted(N["pools"], key=lambda p: p["risk"]["total"])

# ---- Screenshot 1: screener ----
img, d = canvas("Risk screener — Solana pools", "24 pools in universe · 6 dead, kept in on purpose · $500 position")
cols = [("Pool",48),("DEX",300),("Reserve",470),("Vol 24h",640),("Age",800),("Top-10",900),("Risk",1010),("Verdict",1120)]
y = 168
for name, x in cols: d.text((x, y), name, font=B(17), fill=MUTED)
y += 34
for p in pools[:11]:
    col = MUTED if p["dead"] else TEXT
    d.text((48, y), p["symbol"] + ("  DEAD" if p["dead"] else ""), font=B(19), fill=RED if p["dead"] else TEXT)
    d.text((300, y), p["dex"], font=R(18), fill=col)
    d.text((470, y), money(p["reserveUsd"]), font=R(18), fill=col)
    d.text((640, y), money(p["volume24hUsd"]), font=R(18), fill=col)
    d.text((800, y), f"{p['ageDays']}d", font=R(18), fill=col)
    d.text((900, y), f"{p['top10Pct']}%", font=R(18), fill=col)
    d.rectangle([1010, y+4, 1070, y+14], fill=(13,21,33))
    d.rectangle([1010, y+4, 1010+int(60*p["risk"]["total"]/100), y+14], fill=AMBER)
    d.text((1078, y), str(p["risk"]["total"]), font=B(18), fill=TEXT)
    v = p["risk"]["verdict"]
    d.text((1120, y), v, font=B(16), fill=RED if v=="AVOID" else AMBER if v=="WATCH" else GREEN)
    y += 42
d.text((48, y+8), "Data: CoinGecko API (live mode) · seed shown · click a row for the full breakdown", font=R(16), fill=MUTED)
img.save(os.path.join(ROOT, "screenshots/1-screener.png"))

# ---- Screenshot 2: backtest / bias ----
img, d = canvas("Backtest — the bias, priced", "Same momentum rule, same fees + slippage. Only the universe changes.")
h, s = N["honest"], N["survivors"]
d.rounded_rectangle([48, 168, 1232, 268], 12, fill=(13,21,33), outline=LINE)
d.rectangle([48, 168, 56, 268], fill=AMBER)
lines = [f"Survivors-only universe says {money(s['totalPnlUsd'])}.  With the {N['deadPools']} dead pools left in: {money(h['totalPnlUsd'])}.",
         f"Survivorship bias = {money(N['biasUsd'])} of imaginary profit."]
for i, ln in enumerate(lines):
    d.text((76, 192+i*38), ln, font=B(23) if i else R(23), fill=AMBER if i else TEXT)
# equity curves
def curve(points, color, box, lo, hi):
    x0,y0,x1,y1 = box
    vals = [p["equityUsd"] for p in points] or [0]
    span = (hi-lo) or 1
    pts = [(x0 + i/max(len(vals)-1,1)*(x1-x0), y1 - (v-lo)/span*(y1-y0)) for i,v in enumerate(vals)]
    if len(pts) > 1: d.line(pts, fill=color, width=3)
box = (70, 310, 1210, 560)
d.rounded_rectangle([48, 292, 1232, 584], 12, fill=(13,21,33), outline=LINE)
_all = [p["equityUsd"] for p in N["curveS"]+N["curveH"]] + [0]
_lo, _hi = min(_all), max(_all)
curve(N["curveS"], AMBER, box, _lo, _hi); curve(N["curveH"], ACCENT, box, _lo, _hi)
d.text((76, 306), "— survivors-only (biased)", font=B(17), fill=AMBER)
d.text((76, 332), "— honest (dead pools in)", font=B(17), fill=ACCENT)
stats = [(str(h["trades"]), "trades"), (str(h["deadPoolTrades"]), "in dead pools"),
         (f"{h['winRate']*100:.0f}%", "win rate"), (money(h["totalPnlUsd"]), "PnL honest"),
         (money(h["maxDrawdownUsd"]), "max drawdown")]
x = 48
for v, lab in stats:
    d.rounded_rectangle([x, 604, x+224, 684], 10, fill=CARD, outline=LINE)
    d.text((x+16, 616), v, font=B(26), fill=TEXT); d.text((x+16, 652), lab, font=R(15), fill=MUTED)
    x += 240
img.save(os.path.join(ROOT, "screenshots/2-backtest.png"))

# ---- Screenshot 3: risk breakdown ----
worst = max(pools, key=lambda p: p["risk"]["total"])
img, d = canvas(f"Why {worst['symbol']} scores {worst['risk']['total']}/100 — {worst['risk']['verdict']}",
                "Every component exposed. No black-box score.")
y = 180
for part in worst["risk"]["parts"]:
    d.text((48, y), part["label"], font=B(20), fill=TEXT)
    d.rounded_rectangle([430, y+4, 1010, y+18], 7, fill=(13,21,33))
    d.rounded_rectangle([430, y+4, 430+int(580*part["score"]/part["weight"]), y+18], 7, fill=ACCENT)
    d.text((1030, y), f"{part['score']:.1f}/{part['weight']}", font=R(19), fill=TEXT)
    d.text((430, y+26), part["detail"], font=R(17), fill=MUTED)
    y += 74
d.text((48, y+6), "Assumptions on screen: $500 position · 25 bps fee/side · 90% dead-pool haircut · constant-product impact", font=R(17), fill=MUTED)
img.save(os.path.join(ROOT, "screenshots/3-risk-breakdown.png"))
print("screenshots done", worst["symbol"], worst["risk"]["total"])
