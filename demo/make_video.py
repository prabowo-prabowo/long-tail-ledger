#!/usr/bin/env python3
"""Build demo/demo.mp4: slides (PIL) + flite narration (ffmpeg) + captions."""
import json, os, subprocess, textwrap
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SLIDES = os.path.join(ROOT, "demo/slides"); os.makedirs(SLIDES, exist_ok=True)
N = json.load(open(os.path.join(ROOT, "demo/numbers.json")))
W, H = 1280, 720
BG, TEXT, MUTED, ACCENT, AMBER = (11,16,23), (230,237,247), (143,163,189), (45,212,191), (251,191,36)
FD = "/usr/share/fonts/truetype/dejavu"
B = lambda s: ImageFont.truetype(os.path.join(FD, "DejaVuSans-Bold.ttf"), s)
R = lambda s: ImageFont.truetype(os.path.join(FD, "DejaVuSans.ttf"), s)

SLIDE_DEFS = [
    ("Long Tail Ledger", ["Backtest Solana long-tail strategies", "with the dead pools left in."],
     "Long Tail Ledger. A backtester for Solana long-tail pools that leaves the dead pools in, and prices the survivorship bias everyone else hides."),
    ("The problem: survivors only", ["Pools that died quietly disappear from backtests.",
     "Every strategy looks better than it was.", "On the long tail, most pools die. The bias is the story."],
     "Most DEX backtests test on survivors. Pools that died quietly disappear, so every strategy looks better than it was. On the long tail, where most pools die, that bias is the whole story."),
    ("Risk screener", None,
     "The screener scores every Solana pool from CoinGecko data: liquidity against your position size, holder concentration, mint and freeze authority, age, volatility, staleness. Dead pools stay visible, flagged."),
    ("No black-box score", None,
     "Every score expands into its reasons. No black box. You see the price impact of your own size before you paper-trade."),
    ("The bias, priced", None,
     "Run a momentum rule twice: survivors only, and honest, with dead pools in. Same fees, same slippage. Here the gap is six hundred four dollars of imaginary profit, on a five hundred dollar position size."),
    ("CoinGecko data + Solana wallet", ["onchain trending/new pools · hourly OHLCV · token info",
     "include_inactive_source=true keeps dead pools in the universe",
     "Phantom connect · decision log snapshots every assumption"],
     "CoinGecko onchain endpoints supply the universe, hourly O H L C V, and token security. Include inactive source is what keeps dead pools in. Connect a Solana wallet, and every paper decision is logged with its assumptions."),
    ("Numbers right. Risk visible.", ["Bias priced in dollars.", "Paper only — until your track record earns real money."],
     "Numbers right, risk visible, bias priced. Long Tail Ledger. Paper only, until your track record earns real money."),
]
SHOTS = {2: "screenshots/1-screener.png", 3: "screenshots/3-risk-breakdown.png", 4: "screenshots/2-backtest.png"}

def text_slide(idx, title, lines, caption):
    img = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 6], fill=ACCENT)
    d.text((64, 90), title, font=B(52 if idx == 0 else 44), fill=TEXT)
    y = 210
    for ln in lines or []:
        d.text((64, y), ln, font=R(28), fill=MUTED); y += 52
    cap(d, caption)
    return img

def cap(d, caption):
    d.rectangle([0, 632, W, H], fill=(8, 12, 20))
    y = 644
    for ln in textwrap.wrap(caption, 92)[:2]:
        d.text((48, y), ln, font=R(20), fill=(203, 213, 225)); y += 27

segments = []
for i, (title, lines, narration) in enumerate(SLIDE_DEFS):
    if i in SHOTS:
        img = Image.open(os.path.join(ROOT, SHOTS[i])).convert("RGB").resize((W, H))
        cap(ImageDraw.Draw(img), narration)
    else:
        img = text_slide(i, title, lines, narration)
    slide = os.path.join(SLIDES, f"slide_{i:02d}.png"); img.save(slide)
    wav = os.path.join(SLIDES, f"voice_{i:02d}.wav")
    txt = os.path.join(SLIDES, f"voice_{i:02d}.txt")
    open(txt, "w").write(narration)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi",
                    "-i", f"flite=textfile={txt}:voice=slt",
                    "-ar", "44100", wav], check=True)
    dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
        "format=duration", "-of", "csv=p=0", wav], text=True)) + 0.6
    seg = os.path.join(SLIDES, f"seg_{i:02d}.mp4")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-loop", "1", "-i", slide, "-i", wav,
                    "-t", f"{dur:.2f}", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30",
                    "-c:a", "aac", "-shortest", seg], check=True)
    segments.append(seg)
    print(i, title, f"{dur:.1f}s")

concat = os.path.join(SLIDES, "concat.txt")
open(concat, "w").write("\n".join(f"file '{s}'" for s in segments))
out = os.path.join(ROOT, "demo/demo.mp4")
subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", concat,
                "-c", "copy", out], check=True)
dur = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                               "-of", "csv=p=0", out], text=True).strip()
print("demo.mp4", dur, "s", os.path.getsize(out), "bytes")
