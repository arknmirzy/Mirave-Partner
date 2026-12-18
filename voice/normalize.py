"""Spell out numbers, money, times and symbols: the voice model skips raw digits."""
import re

ONES = ("zero one two three four five six seven eight nine ten eleven twelve thirteen "
        "fourteen fifteen sixteen seventeen eighteen nineteen").split()
TENS = "x x twenty thirty forty fifty sixty seventy eighty ninety".split()
SOUNDS = {"hmph": "humph", "pfft": "puh"}


def words(n):
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + (f" {ONES[n % 10]}" if n % 10 else "")
    if n < 1000:
        return f"{ONES[n // 100]} hundred" + (f" {words(n % 100)}" if n % 100 else "")
    for value, name in ((10**12, "trillion"), (10**9, "billion"), (10**6, "million"), (1000, "thousand")):
        if n >= value:
            q, r = divmod(n, value)
            return f"{words(q)} {name}" + (f" {words(r)}" if r else "")


def number(s):
    whole, _, fraction = s.replace(",", "").partition(".")
    if len(whole) > 15 or (len(whole) > 1 and whole[0] == "0"):
        out = " ".join(ONES[int(d)] for d in whole)
    elif len(whole) == 4 and "," not in s and not fraction and 1900 <= int(whole) <= 2099:
        a, b = int(whole[:2]), int(whole[2:])
        if a == 20 and b < 10:
            out = words(int(whole))
        else:
            out = f"{words(a)} " + (words(b) if b >= 10 else f"oh {words(b)}" if b else "hundred")
    else:
        out = words(int(whole))
    if fraction:
        out += " point " + " ".join(ONES[int(d)] for d in fraction)
    return out


NUM = r"(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?"


def clock(m):
    hour, minute = int(m.group(1)), int(m.group(2))
    tail = "o'clock" if not minute else f"oh {words(minute)}" if minute < 10 else words(minute)
    return f"{words(hour)} {tail}"


def money(m):
    value = m.group(1)
    unit = "dollar" if value == "1" else "dollars"
    return f"{number(value)}{m.group(2) or ''} {unit}"


def normalize(text):
    text = re.sub(r"\b([01]?[0-9]|2[0-3]):([0-5][0-9])\b", clock, text)
    text = re.sub(r"\$\s?(" + NUM + r")(\s(?:thousand|million|billion))?", money, text)
    text = re.sub("(" + NUM + r")\s?%", lambda m: number(m.group(1)) + " percent", text)
    text = re.sub(NUM, lambda m: f" {number(m.group(0))} ", text)
    text = re.sub(r"(?i)\b(" + "|".join(SOUNDS) + r")\b", lambda m: SOUNDS[m.group(1).lower()], text)
    text = text.replace("&", " and ")
    return re.sub(r"\s+([.,!?;:])", r"\1", re.sub(r"\s+", " ", text)).strip()
