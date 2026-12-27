"""Which questions need no agent: a fixed rule reads the question and names its tool path.

    next_bus    the next or first bus to one resort      search_place → next_buses
    snow        one resort's snow now                     snow_conditions
    stop_lines  the lines that stop somewhere             search_place → stop_lines
    open        everything else                           the agent decides

The rule abstains on doubt: `open` costs a few tokens, and a wrong path costs a wrong answer. So a
second wish, a comparison, a price, a date the tool can't answer or a place outside the valley all
make a question `open`. English, Japanese and Chinese. Scored by evals/route_eval.py.
"""

import re
import unicodedata
from dataclasses import dataclass
from typing import Literal

from hakuba_mcp import scope

Intent = Literal["next_bus", "snow", "stop_lines", "open"]


@dataclass(frozen=True)
class Route:
    intent: Intent
    path: tuple[str, ...] = ()  # the tools to call, in order; none = the agent decides


OPEN = Route("open")

RESORTS = {
    "happo-one": r"happo|八方",
    "hakuba47": r"hakuba ?47|白馬47|白马47",
    "goryu": r"goryu|五竜|五龍|五龙",
    "iwatake": r"iwatake|岩岳",
    "tsugaike": r"tsugaike|栂池|つがいけ",
    "norikura": r"norikura|乗鞍|乘鞍",
    "cortina": r"cortina|コルチナ",
    "sanosaka": r"sanosaka|さのさか|佐野坂",
    "kashimayari": r"kashimayari|鹿島槍|鹿岛枪",
    "jigatake": r"jii?gatake|爺[ガヶが]岳|爷岳",
}
_POINT = re.compile(r"-?\d+\.\d+\s*,\s*-?\d+\.\d+")
# the bus terminal carries the name of a resort it isn't
_TERMINAL = re.compile(
    r"(?:hakuba )?happo (?:bus )?terminal|(?:白馬|白马)?八方(?:のバス|バス|巴士)"
    r"(?:ターミナル|總站|总站)"
)

_BUS = re.compile(r"\bbus(?:es)?\b|shuttle|バス|シャトル|巴士|接駁|接驳|班車|班车|一班車|一班车")
_WHEN = re.compile(
    r"\bnext\b|\bfirst\b|\bwhen\b|what time|次|始発|最初|何時|いつ"
    r"|下一班|最早|第一班|幾點|几点|什麼時候|什么时候"
)
_WHICH_BUS = re.compile(r"which (?:shuttle|bus)\b")
_SNOW = re.compile(
    r"how deep|snow depth|(?:how much|how many).*\bsnow|積雪|积雪|雪深"
    r"|新雪.*(?:何|どれ|多少)|(?:多少|幾|几).*(?:新雪|雪)"
)
_LINES = re.compile(
    r"\b(?:which|what)\b[^?]*\b(?:lines?|routes?)\b[^?]*\b(?:stops? at|serves?|call at)\b"
    r"|(?:どの|何)(?:路線|系統)|(?:停まる|通る|止まる)(?:路線|系統)"
    r"|哪些.*(?:路線|线路|路线).*(?:停|經過|经过)"
)

# A question with any of these asks for more than its path returns.
_MORE = re.compile(
    # a choice, a plan or a comparison
    r"\bplan\b|\bmost\b|\bbest\b|\bbetter\b|deepest|deeper|quicker|faster|sooner|cheap|compare"
    r"|\bor\b|\bthan\b|recommend|一番(?!早)|最も|比較|おすすめ|どちら|還是|还是|最多|最深|比较|推薦|推荐"
    # money, other facts about the bus or the resort
    r"|price|\bcosts?\b|how much is|\bfare|\bpay\b|ticket|料金|値段|運賃|いくら|リフト券"
    r"|多少錢|多少钱|票價|票价|一日票|一日券|\bruns?\b|コース数|vertical|標高差|落差"
    r"|night ski|ナイター|夜滑|夜场"
    r"|\bdogs?\b|\bski bag|犬|狗|phone|電話|电话|运休|運休|cancel|suspend|crowd|混雑|人多"
    # another means of transport, or walking as the question
    r"|\btaxi|\bdrive\b|\bcar\b|highway|coach|高速|タクシー|計程車|出租车|on foot or|walk or"
    # a deadline or the last bus: next_buses looks forward only
    r"|\blast\b|\blatest\b|\bby \d|\bbefore \d|arrive by|need to be|最終|終バス|最後|末班|最晚"
    r"|までに着|前到|之前"
)
# next_buses goes to resorts only: not back to a station or a hotel
_BACK = re.compile(
    r"\bback\b|\breturn|\bto (?:jr |hakuba |the |my )*(?:station|hotel|lodge)"
    r"|駅(?:へ|まで|に戻|に帰|に行)|戻る|帰る|(?:回|到|去)[^,。?從从]{0,6}(?:站|駅|飯店|酒店)(?!牌)"
)
# snow_conditions knows now and the next 72 hours
_DATED = re.compile(
    r"\d{4}[-/年]\d|\d{1,2}月|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d"
    r"|\blast (?:year|season|week|month)|yesterday|去年|昨|先週|上週|上周"
    r"|上個月|上个月|\bwill\b|會有|会有"
)


def classify(question: str) -> Route:
    text = unicodedata.normalize("NFKC", question).casefold()
    if scope.outside_name(text) or _outside(text) or _MORE.search(text):
        return OPEN
    named = {r for r, name in RESORTS.items() if re.search(name, _TERMINAL.sub(" ", text))}
    bus, snow, lines = _BUS.search(text), _SNOW.search(text), _LINES.search(text)
    if lines:
        # the stop itself may carry a resort's name; a time is a second question
        return OPEN if snow or _WHEN.search(text) else Route("stop_lines", _from("stop_lines"))
    if snow:
        if bus or len(named) != 1 or _DATED.search(text):
            return OPEN
        return Route("snow", ("snow_conditions",))
    asks_next = _WHEN.search(text) or _WHICH_BUS.search(text)
    if bus and asks_next and named and not _BACK.search(text):
        given = _POINT.search(text)
        return Route("next_bus", ("next_buses",) if given else _from("next_buses"))
    return OPEN


def _from(tool: str) -> tuple[str, ...]:
    return ("search_place", tool)


def _outside(text: str) -> bool:
    """`scope.outside_name` forgives a text that also names Hakuba, which a trip from outside does:
    "a bus from Nagano Station to Hakuba"."""
    return any(
        scope.outside_name(part) for part in re.split(r"\bto\b|\bfrom\b|から|到|去|從|从", text)
    )
