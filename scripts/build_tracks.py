#!/usr/bin/env python3
"""Build level-separated curriculum CSVs and their runtime manifest."""

from __future__ import annotations

import argparse
import csv
import gzip
import html
import json
import re
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Iterable


ROOT = Path(__file__).resolve().parents[1]
CSV_FIELDS = (
    "id",
    "word",
    "phonetic",
    "translation",
    "level",
    "category",
    "icon",
    "audio_file",
)
HSK_SOURCE_BASE = (
    "https://raw.githubusercontent.com/krmanik/cedict-json/"
    "63c2569948629323b515833930fdd10f285401b6/"
    "HSK%20Meaning/Separate%20Pinyin/HSK%20{level}.tsv"
)
CEDICT_URL = (
    "https://www.mdbg.net/chinese/export/"
    "cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz"
)
MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024
REQUEST_TIMEOUT_SECONDS = 20
HSK_LEVELS = (
    ("hsk1", "HSK1", "HSK 1 (Beginner)", "1"),
    ("hsk2", "HSK2", "HSK 2 (Elementary)", "2"),
    ("hsk3", "HSK3", "HSK 3 (Intermediate)", "3"),
    ("hsk4", "HSK4", "HSK 4 (Upper Intermediate)", "4"),
    ("hsk5", "HSK5", "HSK 5 (Advanced)", "5"),
    ("hsk6", "HSK6", "HSK 6 (Proficient)", "6"),
    ("hsk7-9", "HSK7-9", "HSK 7-9 (Advanced)", "7-9"),
)


def _fallback_rows(text: str) -> list[tuple[str, str, str, str]]:
    rows = []
    for line in text.strip().splitlines():
        parts = line.split("|")
        if len(parts) != 4:
            raise ValueError(f"Invalid fallback row: {line}")
        rows.append((part.strip() for part in parts))
    return [tuple(row) for row in rows]  # type: ignore[return-value]


# Each fallback has at least 15 original starter entries so offline builds remain usable.
HSK_FALLBACKS = {
    "1": _fallback_rows("""我|wǒ|I, me|
你|nǐ|you|
他|tā|he, him|
她|tā|she, her|
我们|wǒmen|we, us|
是|shì|to be|
不|bù|not|
有|yǒu|to have|
在|zài|at, in|
好|hǎo|good|
这|zhè|this|
那|nà|that|
来|lái|to come|
去|qù|to go|
水|shuǐ|water|"""),
    "2": _fallback_rows("""朋友|péngyou|friend|
工作|gōngzuò|work, job|
时间|shíjiān|time|
觉得|juéde|to feel, think|
因为|yīnwèi|because|
所以|suǒyǐ|therefore|
但是|dànshì|but|
可以|kěyǐ|can, may|
知道|zhīdào|to know|
帮助|bāngzhù|to help|
开始|kāishǐ|to begin|
结束|jiéshù|to finish|
可能|kěnéng|possible|
旅游|lǚyóu|to travel|
问题|wèntí|question, problem|"""),
    "3": _fallback_rows("""参加|cānjiā|to participate|
比较|bǐjiào|relatively, compare|
重要|zhòngyào|important|
需要|xūyào|to need|
决定|juédìng|to decide|
发现|fāxiàn|to discover|
完成|wánchéng|to complete|
选择|xuǎnzé|to choose|
环境|huánjìng|environment|
文化|wénhuà|culture|
影响|yǐngxiǎng|influence|
解决|jiějué|to solve|
提高|tígāo|to improve|
注意|zhùyì|to pay attention|
关系|guānxì|relationship|"""),
    "4": _fallback_rows("""安排|ānpái|to arrange|
保证|bǎozhèng|to guarantee|
标准|biāozhǔn|standard|
材料|cáiliào|material|
成功|chénggōng|success|
负责|fùzé|to be responsible|
计划|jìhuà|plan|
经验|jīngyàn|experience|
结果|jiéguǒ|result|
继续|jìxù|to continue|
联系|liánxì|to contact|
明确|míngquè|clear|
能力|nénglì|ability|
情况|qíngkuàng|situation|
要求|yāoqiú|requirement|"""),
    "5": _fallback_rows("""按时|ànshí|on time|
表现|biǎoxiàn|performance|
措施|cuòshī|measure|
发展|fāzhǎn|development|
法律|fǎlǜ|law|
改善|gǎishàn|to improve|
获得|huòdé|to obtain|
基础|jīchǔ|foundation|
价值|jiàzhí|value|
交流|jiāoliú|to communicate|
领域|lǐngyù|field, domain|
目标|mùbiāo|goal|
判断|pànduàn|to judge|
趋势|qūshì|trend|
资源|zīyuán|resource|"""),
    "6": _fallback_rows("""保持|bǎochí|to maintain|
承担|chéngdān|to undertake|
成熟|chéngshú|mature|
范围|fànwéi|scope|
改善|gǎishàn|to improve|
结构|jiégòu|structure|
进展|jìnzhǎn|progress|
开展|kāizhǎn|to carry out|
利益|lìyì|interest, benefit|
面对|miànduì|to face|
判断|pànduàn|to judge|
深入|shēnrù|in-depth|
完善|wánshàn|to perfect|
相当|xiāngdāng|quite, equivalent|
责任|zérèn|responsibility|"""),
    "7-9": _fallback_rows("""摆脱|bǎituō|to break free from|
倡导|chàngdǎo|to advocate|
筹备|chóubèi|to prepare|
典型|diǎnxíng|typical|
反思|fǎnsī|to reflect|
宏观|hóngguān|macroscopic|
机制|jīzhì|mechanism|
精确|jīngquè|precise|
跨越|kuàyuè|to span, cross|
落实|luòshí|to implement|
契机|qìjī|opportunity|
融入|róngrù|to integrate into|
视野|shìyě|horizon, field of vision|
协商|xiéshāng|to consult|
严谨|yánjǐn|rigorous|"""),
}

CANTONESE_FALLBACKS = {
    "pn": _fallback_rows("""我|ngo5|I, me|👶
你|nei5|you|👶
爸爸|baa4 baa1|father|👨
媽媽|maa4 maa1|mother|👩
屋企|uk1 kei2|home|🏠
水|seoi2|water|💧
食|sik6|to eat|🍚
飲|jam2|to drink|🥤
手|sau2|hand|✋
眼|ngaan5|eye|👁️
耳仔|ji5 zai2|ear|👂
口|hau2|mouth|👄
車|ce1|car|🚗
球|kau4|ball|⚽
拜拜|baai3 baai3|bye-bye|👋"""),
    "k1": _fallback_rows("""貓|maau1|cat|🐱
狗|gau2|dog|🐶
蘋果|ping4 gwo2|apple|🍎
香蕉|hoeng1 ziu1|banana|🍌
巴士|baa1 si2|bus|🚌
樹|syu6|tree|🌳
花|faa1|flower|🌼
鳥|niu5|bird|🐦
魚|jyu4|fish|🐟
雨|jyu5|rain|🌧️
太陽|taai3 joeng4|sun|☀️
月亮|jyut6 loeng6|moon|🌙
書|syu1|book|📘
鞋|haai4|shoe|👟
朋友|pang4 jau5|friend|🧒"""),
    "k2": _fallback_rows("""公園|gung1 jyun4|park|🌳
學校|hok6 haau6|school|🏫
老師|lou5 si1|teacher|👩‍🏫
同學|tung4 hok6|classmate|🧒
早餐|zou2 caan1|breakfast|🍞
牛奶|ngau4 naai5|milk|🥛
雞蛋|gai1 daan2|egg|🥚
衣服|ji1 fuk6|clothes|👕
帽|mou2|hat|🧢
雨傘|jyu5 saan3|umbrella|☂️
屋|uk1|house|🏠
窗|coeng1|window|🪟
門|mun4|door|🚪
高|gou1|tall, high|⬆️
快|faai3|fast|⚡"""),
    "k3": _fallback_rows("""早晨|zou2 san4|morning|🌅
夜晚|je6 maan5|night|🌙
星期|sing1 kei4|week|📅
今日|gam1 jat6|today|📆
聽日|ting1 jat6|tomorrow|📆
昨天|zok3 tin1|yesterday|📆
開心|hoi1 sam1|happy|😊
傷心|soeng1 sam1|sad|😢
生氣|saang1 hei3|angry|😠
跑步|paau2 bou6|to run|🏃
跳舞|tiu3 mou5|to dance|💃
唱歌|coeng3 go1|to sing|🎤
畫畫|waak6 waa2|to draw|🎨
洗手|sai2 sau2|to wash hands|🧼
刷牙|caat3 ngaa4|to brush teeth|🪥"""),
    "primary_ks1": _fallback_rows("""家庭|gaa1 ting4|family|🏠
健康|gin6 hong1|health|❤️
食物|sik6 mat6|food|🍚
水果|seoi2 gwo2|fruit|🍎
蔬菜|so1 coi3|vegetables|🥬
運動|wan6 dung6|exercise|⚽
安全|on1 cyun4|safety|🦺
天氣|tin1 hei3|weather|🌦️
季節|gwai3 zit3|season|🍂
動物|dung6 mat6|animal|🐾
海洋|hoi2 joeng4|ocean|🌊
交通|gaau1 tung1|transport|🚌
城市|sing4 si5|city|🏙️
農場|nung4 coeng4|farm|🚜
圖書館|tou4 syu1 gun2|library|📚"""),
    "primary_ks2": _fallback_rows("""自然|zi6 jin4|nature|🌿
環境|waan4 ging2|environment|🌎
植物|zin6 mat6|plant|🌱
昆蟲|kwan1 cung4|insect|🐞
太空|taai3 hung1|outer space|🚀
地球|dei6 kau4|Earth|🌍
科學|fo1 hok6|science|🔬
歷史|lik6 si2|history|📖
文化|man4 faa3|culture|🎭
音樂|jam1 ngok6|music|🎵
藝術|ngai6 seot6|art|🎨
社區|se5 keoi1|community|🏘️
合作|hap6 zok3|cooperation|🤝
責任|zaak3 jam6|responsibility|✅
未來|mei6 loi4|future|🔮"""),
}

DUTCH_FALLBACKS = {
    "peuters": _fallback_rows("""mama|ˈmaːmaː|mother|👩
papa|ˈpaːpaː|father|👨
huis|ɦœys|house|🏠
water|ˈʋaːtər|water|💧
melk|mɛlk|milk|🥛
appel|ˈɑpəl|apple|🍎
bal|bɑl|ball|⚽
boek|buk|book|📘
bed|bɛt|bed|🛏️
kat|kɑt|cat|🐱
hond|ɦɔnt|dog|🐶
neus|nøːs|nose|👃
hand|ɦɑnt|hand|✋
auto|ˈʌutoː|car|🚗
dag|dɑx|day|☀️"""),
    "kleuters_groep1": _fallback_rows("""school|sxoːl|school|🏫
klas|klɑs|classroom|🏫
juf|jʏf|teacher|👩‍🏫
stoel|stul|chair|🪑
tafel|ˈtaːfəl|table|🪑
raam|raːm|window|🪟
deur|døːr|door|🚪
boom|boːm|tree|🌳
bloem|blum|flower|🌼
vogel|ˈvoːɣəl|bird|🐦
fiets|fits|bicycle|🚲
brood|broːt|bread|🍞
kaas|kaːs|cheese|🧀
regen|ˈreːɣən|rain|🌧️
zon|zɔn|sun|☀️"""),
    "kleuters_groep2": _fallback_rows("""vriend|vrint|friend|🧒
familie|faːˈmili|family|👨‍👩‍👧
ziekenhuis|ˈzikə(n)ɦœys|hospital|🏥
apotheek|aːpoːˈteːk|pharmacy|💊
winkel|ˈʋɪŋkəl|shop|🏬
boerderij|buˈfɛidəˌrɛi|farm|🚜
konijn|koːˈnɛin|rabbit|🐰
vlinder|ˈvlɪndər|butterfly|🦋
slapen|ˈslaːpə(n)|to sleep|😴
wassen|ˈʋɑsə(n)|to wash|🧼
vandaag|vɑnˈdaːx|today|📆
morgen|ˈmɔrxə(n)|tomorrow|📆
gisteren|ˈɣɪstərə(n)|yesterday|📆
verkeer|vərˈkeːr|traffic|🚦
verkeerlicht|vərˈkeːrˌlɪxt|traffic light|🚦"""),
}

BUSINESS_FALLBACKS = {
    "需要": ("xūyào", "to need"),
    "想": ("xiǎng", "to want, think"),
    "可以": ("kěyǐ", "can, may"),
    "能够": ("nénggòu", "to be able to"),
    "应该": ("yīnggāi", "should"),
    "必须": ("bìxū", "must"),
    "觉得": ("juéde", "to feel, think"),
    "认为": ("rènwéi", "to consider, think"),
    "知道": ("zhīdào", "to know"),
    "了解": ("liǎojiě", "to understand"),
    "学习": ("xuéxí", "to study, learn"),
    "支持": ("zhīchí", "to support"),
    "计划": ("jìhuà", "plan"),
    "项目": ("xiàngmù", "project"),
    "数据": ("shùjù", "data"),
    "测试": ("cèshì", "to test"),
    "验证": ("yànzhèng", "to verify"),
    "方案": ("fāng'àn", "plan, proposal"),
    "问题": ("wèntí", "question, problem"),
    "用户": ("yònghù", "user"),
    "团队": ("tuánduì", "team"),
    "讨论": ("tǎolùn", "to discuss"),
    "明天": ("míngtiān", "tomorrow"),
    "工作": ("gōngzuò", "work"),
    "时间": ("shíjiān", "time"),
    "解决": ("jiějué", "to solve"),
    "设计": ("shèjì", "to design"),
    "开发": ("kāifā", "to develop"),
    "SkinIQ": ("SkinIQ", "SkinIQ product name"),
}


def fetch_url(url: str, max_bytes: int = MAX_DOWNLOAD_BYTES) -> bytes:
    request = urllib.request.Request(
        url,
        headers={"User-Agent": "words-curriculum-builder/1.0"},
    )
    with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
        content = response.read(max_bytes + 1)
    if len(content) > max_bytes:
        raise ValueError(f"Download exceeded the {max_bytes}-byte limit: {url}")
    return content


def clean_html(value: str) -> str:
    value = re.sub(r"<[^>]*>", " ", value)
    return re.sub(r"\s+", " ", html.unescape(value)).strip()


def parse_hsk_tsv(contents: str) -> list[tuple[str, str, str]]:
    parsed: list[tuple[str, str, str]] = []
    seen_words: set[str] = set()
    for columns in csv.reader(contents.splitlines(), delimiter="\t"):
        if len(columns) < 5:
            continue
        word = columns[0].strip()
        if not word or word in seen_words:
            continue
        pronunciation = re.findall(
            r"<span class=['\"](?:t|tone)\d+['\"]>(.*?)</span>",
            columns[2],
            flags=re.IGNORECASE,
        )
        phonetic = " ".join(clean_html(item) for item in pronunciation).strip()
        meanings = re.findall(r"<li[^>]*>(.*?)</li>", columns[4], flags=re.IGNORECASE)
        translation = "; ".join(
            meaning for meaning in (clean_html(item) for item in meanings[:3]) if meaning
        )
        if word and phonetic and translation:
            parsed.append((word, phonetic, translation))
            seen_words.add(word)
    return parsed


TONE_MARKS = {
    "a": ("ā", "á", "ǎ", "à"),
    "e": ("ē", "é", "ě", "è"),
    "i": ("ī", "í", "ǐ", "ì"),
    "o": ("ō", "ó", "ǒ", "ò"),
    "u": ("ū", "ú", "ǔ", "ù"),
    "ü": ("ǖ", "ǘ", "ǚ", "ǜ"),
}


def numbered_pinyin_to_marks(value: str) -> str:
    def convert_syllable(syllable: str) -> str:
        match = re.fullmatch(r"([a-züv:]+)([1-5])", syllable.lower())
        if not match:
            return syllable
        base, tone_text = match.groups()
        if tone_text == "5":
            return base.replace("v", "ü").replace("u:", "ü")
        base = base.replace("v", "ü").replace("u:", "ü")
        vowel_index = -1
        for preferred in ("a", "e"):
            if preferred in base:
                vowel_index = base.index(preferred)
                break
        if vowel_index < 0 and "ou" in base:
            vowel_index = base.index("o")
        if vowel_index < 0:
            vowel_index = max(
                (index for index, character in enumerate(base) if character in "aeiouü"),
                default=-1,
            )
        if vowel_index < 0:
            return base
        vowel = base[vowel_index]
        marked = TONE_MARKS[vowel][int(tone_text) - 1]
        return base[:vowel_index] + marked + base[vowel_index + 1 :]

    return " ".join(convert_syllable(part) for part in value.split())


def parse_cedict(contents: str) -> dict[str, tuple[str, str]]:
    entries: dict[str, tuple[str, str]] = {}
    pattern = re.compile(r"^\S+\s+(\S+)\s+\[([^\]]+)\]\s+/(.*)/$")
    for line in contents.splitlines():
        match = pattern.match(line.strip())
        if not match:
            continue
        word, numbered_pinyin, definitions = match.groups()
        pinyin = numbered_pinyin_to_marks(numbered_pinyin)
        translation = "; ".join(
            definition.strip()
            for definition in definitions.split("/")[:2]
            if definition.strip()
        )
        if pinyin and translation:
            entries.setdefault(word, (pinyin, translation))
    return entries


def lookup_or_segment(
    word: str,
    lexicon: dict[str, tuple[str, str]],
) -> tuple[str, str, bool]:
    exact = lexicon.get(word)
    if exact:
        return exact[0], exact[1], False

    segments: list[tuple[str, str]] = []
    offset = 0
    while offset < len(word):
        if not "\u3400" <= word[offset] <= "\u9fff":
            end = offset + 1
            while end < len(word) and not "\u3400" <= word[end] <= "\u9fff":
                end += 1
            segments.append((word[offset:end], ""))
            offset = end
            continue

        match = None
        for end in range(min(len(word), offset + 6), offset, -1):
            candidate = word[offset:end]
            if candidate in lexicon:
                match = (candidate, *lexicon[candidate])
                break
        if match is None:
            return "", "", True
        segments.append((match[1], match[2]))
        offset += len(match[0])

    phonetic = " ".join(phonetic for phonetic, _ in segments if phonetic)
    translation = "; ".join(meaning for _, meaning in segments if meaning)
    return phonetic, translation, True


def _hsk_rows(
    words: Iterable[tuple[str, str, str]],
    key: str,
    level: str,
) -> list[dict[str, str]]:
    rows = []
    for index, entry in enumerate(words, 1):
        word, phonetic, translation = entry[:3]
        rows.append(
            {
                "id": f"zh-{key}-{index:03d}",
                "word": word,
                "phonetic": phonetic,
                "translation": translation,
                "level": level,
                "category": "adult",
                "icon": "",
                "audio_file": f"audio/mandarin/{key}/{index:03d}.mp3",
            }
        )
    return rows


def _fallback_track_rows(
    entries: list[tuple[str, str, str, str]],
    prefix: str,
    level: str,
    category: str,
    audio_directory: str,
) -> list[dict[str, str]]:
    return [
        {
            "id": f"{prefix}-{index:03d}",
            "word": word,
            "phonetic": phonetic,
            "translation": translation,
            "level": level,
            "category": category,
            "icon": icon,
            "audio_file": f"audio/{audio_directory}/{index:03d}.mp3",
        }
        for index, (word, phonetic, translation, icon) in enumerate(entries, 1)
    ]


def write_track_csv(path: Path, rows: list[dict[str, str]]) -> None:
    if not rows:
        raise ValueError(f"Refusing to write an empty track: {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=CSV_FIELDS, extrasaction="raise")
        writer.writeheader()
        writer.writerows(rows)


def load_hsk_sources(download: bool) -> tuple[dict[str, list[tuple[str, str, str]]], list[str]]:
    if not download:
        return {}, []
    results: dict[str, list[tuple[str, str, str]]] = {}
    errors: list[str] = []
    with ThreadPoolExecutor(max_workers=len(HSK_LEVELS)) as executor:
        requests = {
            executor.submit(
                fetch_url,
                HSK_SOURCE_BASE.format(level=source_level),
            ): (key, source_level)
            for key, _, _, source_level in HSK_LEVELS
        }
        for future in as_completed(requests):
            key, source_level = requests[future]
            try:
                text = future.result().decode("utf-8-sig")
                entries = parse_hsk_tsv(text)
                if not entries:
                    raise ValueError("source contained no usable entries")
                results[key] = entries
            except (OSError, UnicodeError, ValueError, urllib.error.URLError) as error:
                errors.append(f"{key}: {error}")
                print(f"Warning: using fallback HSK {source_level} data ({error})", file=sys.stderr)
    return results, errors


def load_business_vocabulary(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        rows = list(csv.DictReader(source))
    required = {"id", "word", "audio_file"}
    headers = set(rows[0]) if rows else set()
    if not required.issubset(headers):
        raise ValueError(f"{path} must contain columns: {', '.join(sorted(required))}")
    return rows


def build_business_rows(
    source_rows: list[dict[str, str]],
    lexicon: dict[str, tuple[str, str]],
) -> tuple[list[dict[str, str]], int, int]:
    result = []
    missing = 0
    segmented = 0
    for row in source_rows:
        word = (row.get("word") or "").strip()
        if not word:
            continue
        phonetic, translation, used_segmentation = lookup_or_segment(word, lexicon)
        if not phonetic or not translation:
            phonetic, translation = BUSINESS_FALLBACKS.get(word, (phonetic, translation))
        if used_segmentation:
            segmented += 1
        if not phonetic or not translation:
            missing += 1
        result.append(
            {
                "id": f"business-{row['id'].strip()}",
                "word": word,
                "phonetic": phonetic,
                "translation": translation,
                "level": "All",
                "category": "adult",
                "icon": "",
                "audio_file": (row.get("audio_file") or "").strip(),
            }
        )
    return result, missing, segmented


def build_tracks(
    output_dir: Path,
    vocabulary_path: Path,
    download: bool = True,
) -> dict[str, object]:
    hsk_sources, hsk_errors = load_hsk_sources(download)
    cedict: dict[str, tuple[str, str]] = {}
    if download:
        try:
            cedict_bytes = fetch_url(CEDICT_URL)
            cedict = parse_cedict(gzip.decompress(cedict_bytes).decode("utf-8-sig"))
        except (OSError, UnicodeError, ValueError, urllib.error.URLError) as error:
            print(f"Warning: CC-CEDICT enrichment unavailable ({error})", file=sys.stderr)

    manifest_tracks: list[dict[str, object]] = []
    hsk_levels: list[dict[str, str]] = []
    for key, level, title, source_level in HSK_LEVELS:
        entries = hsk_sources.get(key) or [
            (word, phonetic, translation)
            for word, phonetic, translation, _icon in HSK_FALLBACKS[source_level]
        ]
        rows = _hsk_rows(entries, key, level)
        relative_file = f"mandarin/{key.replace('-', '_')}.csv"
        write_track_csv(output_dir / relative_file, rows)
        hsk_levels.append({"id": key, "title": title, "file": relative_file, "code": level})
        print(f"Wrote {len(rows)} Mandarin entries to {relative_file}")
    manifest_tracks.append(
        {
            "id": "mandarin-hsk",
            "title": "Mandarin HSK 1-9",
            "description": "Mandarin vocabulary organized by HSK level.",
            "language": "zh-CN",
            "category": "adult",
            "levels": hsk_levels,
        }
    )

    cantonese_levels: list[dict[str, str]] = []
    for key, title in (
        ("pn", "Pre-Nursery (PN)"),
        ("k1", "Kindergarten 1 (K1)"),
        ("k2", "Kindergarten 2 (K2)"),
        ("k3", "Kindergarten 3 (K3)"),
        ("primary_ks1", "Primary Key Stage 1"),
        ("primary_ks2", "Primary Key Stage 2"),
    ):
        category = "toddler" if key in {"pn", "k1", "k2", "k3"} else "adult"
        level = key.upper().replace("_", " ")
        rows = _fallback_track_rows(
            CANTONESE_FALLBACKS[key],
            f"yue-{key}",
            level,
            category,
            f"cantonese/{key}",
        )
        relative_file = f"cantonese/{key}.csv"
        write_track_csv(output_dir / relative_file, rows)
        cantonese_levels.append({
            "id": key,
            "title": title,
            "file": relative_file,
            "code": level,
            "category": category,
        })
        print(f"Wrote {len(rows)} Cantonese starter entries to {relative_file}")
    manifest_tracks.append(
        {
            "id": "cantonese-edb",
            "title": "Hong Kong EDB School Cantonese",
            "description": "Starter Jyutping vocabulary for Hong Kong school stages.",
            "language": "zh-HK",
            "category": "toddler",
            "levels": cantonese_levels,
        }
    )

    dutch_levels: list[dict[str, str]] = []
    for key, title in (
        ("peuters", "Peuters (2-4 jaar)"),
        ("kleuters_groep1", "Kleuters Groep 1"),
        ("kleuters_groep2", "Kleuters Groep 2"),
    ):
        rows = _fallback_track_rows(
            DUTCH_FALLBACKS[key],
            f"nl-bak-{key}",
            title,
            "toddler",
            f"dutch_bak/{key}",
        )
        relative_file = f"dutch_bak/{key}.csv"
        write_track_csv(output_dir / relative_file, rows)
        dutch_levels.append(
            {"id": key, "title": title, "file": relative_file, "code": title}
        )
        print(f"Wrote {len(rows)} Dutch starter entries to {relative_file}")
    manifest_tracks.append(
        {
            "id": "dutch-bak",
            "title": "Basiswoordenlijst Amsterdamse Kleuters (BAK)",
            "description": "Dutch vocabulary for toddlers and kindergarten learners.",
            "language": "nl-NL",
            "category": "toddler",
            "levels": dutch_levels,
        }
    )

    business_source = load_business_vocabulary(vocabulary_path)
    business_rows, missing_business_entries, segmented_business_entries = build_business_rows(
        business_source, cedict
    )
    business_file = "mandarin/grooming_beauty.csv"
    write_track_csv(output_dir / business_file, business_rows)
    manifest_tracks.append(
        {
            "id": "mandarin-business",
            "title": "Mandarin Project, Engineering & Grooming Vocabulary",
            "description": "Project, engineering, and grooming vocabulary migrated from vocabulary.csv.",
            "language": "zh-CN",
            "category": "adult",
            "levels": [
                {
                    "id": "all",
                    "title": "Full Vocabulary",
                    "file": business_file,
                    "code": "All",
                }
            ],
        }
    )
    print(f"Wrote {len(business_rows)} business entries to {business_file}")
    if missing_business_entries:
        print(
            f"Warning: {missing_business_entries} business entries need phonetic/translation data.",
            file=sys.stderr,
        )

    manifest = {
        "version": 1,
        "sources": [
            {
                "name": "HSK Meaning (Separate Pinyin), krmanik/cedict-json",
                "url": "https://github.com/krmanik/cedict-json/tree/63c2569948629323b515833930fdd10f285401b6/HSK%20Meaning/Separate%20Pinyin",
                "license": "CC BY-SA 4.0",
                "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
                "changes": "Filtered by HSK level and converted to the app CSV schema.",
            },
            {
                "name": "CC-CEDICT",
                "url": CEDICT_URL,
                "license": "CC BY-SA 4.0",
                "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
                "changes": "Used to enrich migrated business vocabulary with pinyin and English definitions.",
            },
            {
                "name": "Local vocabulary.csv",
                "license": "Local project source",
                "changes": "Migrated as a multi-topic Mandarin vocabulary track; retained requested grooming_beauty.csv filename.",
            },
            {
                "name": "Original starter fallback lists",
                "license": "Original project content",
                "changes": "Used for Cantonese, Dutch BAK, and any HSK level whose download is unavailable.",
            },
        ],
        "tracks": manifest_tracks,
        "build": {
            "hskSourceFallbackLevels": [
                key for key, _, _, _ in HSK_LEVELS if key not in hsk_sources
            ],
            "hskDownloadWarnings": hsk_errors,
            "ccCedictLoaded": bool(cedict),
            "cantoneseUsesOriginalStarterLists": True,
            "dutchUsesOriginalStarterLists": True,
            "businessEntriesSegmented": segmented_business_entries,
            "businessEntriesMissingEnrichment": missing_business_entries,
        },
    }
    manifest_path = output_dir / "manifest.json"
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Wrote manifest to {manifest_path}")
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=ROOT / "public" / "tracks",
        help="Output directory (default: public/tracks)",
    )
    parser.add_argument(
        "--vocabulary",
        type=Path,
        default=ROOT / "vocabulary.csv",
        help="Existing vocabulary CSV to migrate",
    )
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Skip external downloads and use the built-in HSK fallback lists",
    )
    args = parser.parse_args()
    try:
        build_tracks(args.output_dir.resolve(), args.vocabulary.resolve(), not args.offline)
    except (OSError, ValueError, csv.Error) as error:
        print(f"Could not build curriculum tracks: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
