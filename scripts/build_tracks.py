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
from html.parser import HTMLParser
from pathlib import Path
from typing import Iterable


ROOT = Path(__file__).resolve().parents[1]
CSV_FIELDS = (
    "id",
    "word",
    "phonetic",
    "translation",
    "example",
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
KENNISNET_LISTS = (
    ("groep1_basis", "Groep 1 Basis", "Basiswoorden_groep_1", 1003),
    ("groep1_uitbreiding", "Groep 1 Uitbreiding", "Basiswoorden_groep_1_uitbreiding", 505),
    ("groep2_basis", "Groep 2 Basis", "Basiswoorden_groep_2", 1009),
    ("groep2_uitbreiding", "Groep 2 Uitbreiding", "Basiswoorden_groep_2_uitbreiding", 502),
)
KENNISNET_THEME_PAGES = {
    "groep1": "Groep_1_op_thema",
    "groep2": "Groep_2_op_thema",
}
KENNISNET_BASE_URL = "https://woorden.wiki.kennisnet.nl/"
BAK_THEME_ICONS = {
    "algemeen": "📚",
    "mensen": "👨‍👩‍👧‍👦",
    "werkwoorden": "🏃",
    "sociale vaardigheden": "🤝",
    "groeten - welkom & afscheid": "👋",
    "gevoelens": "❤️",
    "omgaan met elkaar": "🤝",
    "lichaam": "🧍",
    "lichaamsdelen": "🧍",
    "zintuigen": "👀",
    "persoonlijke verzorging": "🧼",
    "eruitzien / kleren": "👕",
    "wassen en plassen": "🧼",
    "ziek": "🤒",
    "eten en drinken": "🍽️",
    "eten": "🍽️",
    "drinken": "🥤",
    "fruit": "🍎",
    "snoep": "🍬",
    "smaken": "😋",
    "koken": "🍳",
    "boodschappen doen": "🛒",
    "op school": "🏫",
    "wegwijs in de groep": "🏫",
    "kringroutines": "⭕",
    "instructietaal/denktaal": "💭",
    "doen": "🏃",
    "denken": "💭",
    "communiceren": "💬",
    "overig": "📚",
    "belangrijke woordjes": "🔤",
    "vraagwoorden": "❓",
    "spelen en werken": "🧸",
    "omgaan met spullen": "🧸",
    "knutselen": "✂️",
    "knutselen en tekenen": "🎨",
    "tekenen": "🎨",
    "schrijven": "✍️",
    "speelgoed": "🧸",
    "rollenspel en sprookjes": "🧚",
    "kleuren": "🎨",
    "kleuren extra": "🎨",
    "muziek en geluid": "🎵",
    "geluid en muziek": "🎵",
    "bewegen & spelen": "⚽",
    "feest": "🎉",
    "feest vieren": "🎉",
    "verjaardag": "🎂",
    "uitjes": "🎡",
    "kerst": "🎄",
    "sinterklaas": "🎁",
    "rekenen - vergelijken - ruimte en tijd": "🔢",
    "rekenen / hoeveelheid": "🔢",
    "hoeveelheid": "🔢",
    "vergelijken": "⚖️",
    "ordenen & vergelijken & meten": "⚖️",
    "ruimte": "🌌",
    "richting / de weg": "🧭",
    "vormen": "🔺",
    "tijdsbeleving en tijdsbesef": "🕒",
    "dagen en maanden": "📅",
    "tijd": "🕒",
    "in en om het huis": "🏠",
    "huis": "🏠",
    "huis - werken": "🧹",
    "thuis": "🏠",
    "buren": "🏘️",
    "familie": "👨‍👩‍👧‍👦",
    "kleding en uiterlijk": "👕",
    "straat & verkeer": "🚦",
    "op straat": "🚦",
    "vervoer / verkeer": "🚌",
    "op reis": "✈️",
    "vakantie / op reis": "✈️",
    "natuur": "🌿",
    "water": "💧",
    "vuur": "🔥",
    "dieren": "🐾",
    "huisdieren": "🐾",
    "tuin en park": "🌳",
    "kleine diertjes": "🐞",
    "boerderij": "🚜",
    "dierentuin": "🦁",
    "planten": "🌱",
    "planten en bloemen": "🌷",
    "seizoenen & weer": "🌦️",
    "weer / de seizoenen": "🌦️",
    "beleefd zijn": "🙏",
    "brandweer": "🚒",
    "instructietaal / schooltaal": "💬",
    "kringconventies": "⭕",
    "lezen en schrijven": "📖",
    "lichaamstaal": "🙋",
    "school": "🏫",
    "spel en sport": "⚽",
    "tellen en getalsbegrip": "🔢",
    "ruimtelijke en meetkundige oriëntatie": "📐",
    "woonomgeving": "🏠",
    "ziek zijn": "🤒",
    "extra": "✨",
}


def _fallback_rows(text: str) -> list[tuple[str, str, str, str, str]]:
    rows = []
    for line in text.strip().splitlines():
        parts = line.split("|")
        if len(parts) == 4:
            word, phonetic, translation, icon = (part.strip() for part in parts)
            example = ""
        elif len(parts) == 5:
            word, phonetic, translation, example, icon = (
                part.strip() for part in parts
            )
        else:
            raise ValueError(f"Invalid fallback row: {line}")
        rows.append((word, phonetic, translation, example, icon))
    return rows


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
    "pn": _fallback_rows("""我|ngo5|I, me|我叫小明。|👶
你|nei5|you|你同我一齊玩。|👶
爸爸|baa4 baa1|father|爸爸陪我去公園。|👨
媽媽|maa4 maa1|mother|媽媽煮咗好味嘅飯。|👩
屋企|uk1 kei2|home|我哋返屋企啦。|🏠
水|seoi2|water|我口渴，要飲水。|💧
食|sik6|to eat|我食咗一個蘋果。|🍚
飲|jam2|to drink|小朋友飲水。|🥤
手|sau2|hand|我用手揸住個球。|✋
眼|ngaan5|eye|我用眼睛睇圖畫。|👁️
耳仔|ji5 zai2|ear|我用耳仔聽歌。|👂
口|hau2|mouth|我用口講早晨。|👄
車|ce1|car|爸爸揸車送我返學。|🚗
球|kau4|ball|我同朋友踢波。|⚽
拜拜|baai3 baai3|bye-bye|我同老師講拜拜。|👋"""),
    "k1": _fallback_rows("""貓|maau1|cat|隻貓喺梳化上面瞓覺。|🐱
狗|gau2|dog|隻狗喺花園玩。|🐶
蘋果|ping4 gwo2|apple|我食咗一個紅蘋果。|🍎
香蕉|hoeng1 ziu1|banana|我帶咗香蕉做小食。|🍌
巴士|baa1 si2|bus|我哋坐巴士去學校。|🚌
樹|syu6|tree|隻雀仔喺樹上面唱歌。|🌳
花|faa1|flower|我送一朵花畀媽媽。|🌼
鳥|niu5|bird|隻鳥喺天空飛。|🐦
魚|jyu4|fish|條魚喺水入面游水。|🐟
雨|jyu5|rain|落雨喇，我哋帶雨傘。|🌧️
太陽|taai3 joeng4|sun|太陽出嚟喇，我哋去玩。|☀️
月亮|jyut6 loeng6|moon|夜晚嘅月亮又圓又光。|🌙
書|syu1|book|我同爸爸一齊睇書。|📘
鞋|haai4|shoe|我著好鞋準備出門。|👟
朋友|pang4 jau5|friend|我同朋友一齊玩。|🧒"""),
    "k2": _fallback_rows("""公園|gung1 jyun4|park|我哋喺公園玩滑梯。|🌳
學校|hok6 haau6|school|我每日同朋友返學校。|🏫
老師|lou5 si1|teacher|老師教我哋唱歌。|👩‍🏫
同學|tung4 hok6|classmate|我同同學一齊畫畫。|🧒
早餐|zou2 caan1|breakfast|我早餐食多士同雞蛋。|🍞
牛奶|ngau4 naai5|milk|我早餐飲一杯牛奶。|🥛
雞蛋|gai1 daan2|egg|我哋用雞蛋整早餐。|🥚
衣服|ji1 fuk6|clothes|我自己揀今日嘅衣服。|👕
帽|mou2|hat|出太陽喇，我戴帽出街。|🧢
雨傘|jyu5 saan3|umbrella|落雨嗰陣記得帶雨傘。|☂️
屋|uk1|house|我哋住喺一間細屋。|🏠
窗|coeng1|window|我打開窗睇吓天氣。|🪟
門|mun4|door|請你輕輕閂門。|🚪
高|gou1|tall, high|嗰棵樹好高。|⬆️
快|faai3|fast|隻兔仔跑得好快。|⚡"""),
    "k3": _fallback_rows("""早晨|zou2 san4|morning|早晨，我哋一齊返學啦。|🌅
夜晚|je6 maan5|night|夜晚我同屋企人睇故事書。|🌙
星期|sing1 kei4|week|一個星期有七日。|📅
今日|gam1 jat6|today|今日我哋去公園玩。|📆
聽日|ting1 jat6|tomorrow|聽日我會帶本書返學。|📆
昨天|zok3 tin1|yesterday|昨天我同家人去海邊。|📆
開心|hoi1 sam1|happy|收到朋友嘅卡，我好開心。|😊
傷心|soeng1 sam1|sad|隻小狗走失咗，我有啲傷心。|😢
生氣|saang1 hei3|angry|玩具壞咗，我有啲生氣。|😠
跑步|paau2 bou6|to run|我同哥哥喺操場跑步。|🏃
跳舞|tiu3 mou5|to dance|我哋跟住音樂跳舞。|💃
唱歌|coeng3 go1|to sing|小朋友一齊唱歌。|🎤
畫畫|waak6 waa2|to draw|我用蠟筆畫畫。|🎨
洗手|sai2 sau2|to wash hands|食飯之前要洗手。|🧼
刷牙|caat3 ngaa4|to brush teeth|我每日早晚都刷牙。|🪥"""),
    "primary_ks1": _fallback_rows("""家庭|gaa1 ting4|family|我同家庭一齊食晚飯。|🏠
健康|gin6 hong1|health|做運動有益健康。|❤️
食物|sik6 mat6|food|我哋要珍惜食物。|🍚
水果|seoi2 gwo2|fruit|我每日食新鮮水果。|🍎
蔬菜|so1 coi3|vegetables|我哋晚餐有好多蔬菜。|🥬
運動|wan6 dung6|exercise|我每個星期做幾次運動。|⚽
安全|on1 cyun4|safety|過馬路要注意安全。|🦺
天氣|tin1 hei3|weather|今日天氣好，我哋去遠足。|🌦️
季節|gwai3 zit3|season|春天係我最鍾意嘅季節。|🍂
動物|dung6 mat6|animal|我哋去動物園睇動物。|🐾
海洋|hoi2 joeng4|ocean|海洋入面有好多魚。|🌊
交通|gaau1 tung1|transport|香港有好多方便嘅交通工具。|🚌
城市|sing4 si5|city|呢個城市有好多高樓。|🏙️
農場|nung4 coeng4|farm|我哋喺農場見到牛同羊。|🚜
圖書館|tou4 syu1 gun2|library|我每個星期去圖書館借書。|📚"""),
    "primary_ks2": _fallback_rows("""自然|zi6 jin4|nature|我哋去郊外欣賞大自然。|🌿
環境|waan4 ging2|environment|我哋要一齊保護環境。|🌎
植物|zin6 mat6|plant|植物需要陽光同水先會生長。|🌱
昆蟲|kwan1 cung4|insect|花園入面有好多昆蟲。|🐞
太空|taai3 hung1|outer space|太空入面有好多星星。|🚀
地球|dei6 kau4|Earth|我哋要愛護地球。|🌍
科學|fo1 hok6|science|我鍾意做有趣嘅科學實驗。|🔬
歷史|lik6 si2|history|我哋喺課堂學習香港歷史。|📖
文化|man4 faa3|culture|每個地方都有自己嘅文化。|🎭
音樂|jam1 ngok6|music|我聽住音樂做功課。|🎵
藝術|ngai6 seot6|art|博物館展出好多藝術作品。|🎨
社區|se5 keoi1|community|我哋一齊令社區更美好。|🏘️
合作|hap6 zok3|cooperation|大家合作完成呢個活動。|🤝
責任|zaak3 jam6|responsibility|照顧小植物係我嘅責任。|✅
未來|mei6 loi4|future|我希望未來成為醫生。|🔮"""),
}

DUTCH_BAK_FALLBACKS = {
    "groep1_basis": _fallback_rows("""school|sxoːl|school|Ik ga met mijn vriend naar school.|🏫
klas|klɑs|classroom|We zitten samen in de klas.|🏫
juf|jʏf|teacher|De juf leest een verhaal voor.|👩‍🏫
stoel|stul|chair|Ik zet de stoel bij de tafel.|🪑
tafel|ˈtaːfəl|table|We tekenen aan de tafel.|🪑
raam|raːm|window|Ik kijk door het raam naar buiten.|🪟
deur|døːr|door|Doe de deur zachtjes dicht.|🚪
boom|boːm|tree|De vogel zit in de boom.|🌳
bloem|blum|flower|De bloem ruikt lekker.|🌼
vogel|ˈvoːɣəl|bird|De vogel fluit in de tuin.|🐦
fiets|fits|bicycle|Ik fiets met mijn papa naar school.|🚲
brood|broːt|bread|Ik eet brood bij het ontbijt.|🍞
kaas|kaːs|cheese|Ik doe kaas op mijn boterham.|🧀
regen|ˈreːɣən|rain|De regen tikt op het raam.|🌧️
zon|zɔn|sun|De zon schijnt vandaag.|☀️"""),
    "groep1_uitbreiding": _fallback_rows("""mama|ˈmaːmaː|mother|Mama geeft mij een knuffel.|👩
papa|ˈpaːpaː|father|Papa leest een boek voor.|👨
huis|ɦœys|house|Ik speel thuis in het huis.|🏠
water|ˈʋaːtər|water|Ik drink een beetje water.|💧
melk|mɛlk|milk|De baby drinkt melk.|🥛
appel|ˈɑpəl|apple|Ik eet een rode appel.|🍎
bal|bɑl|ball|Ik rol de bal naar jou.|⚽
boek|buk|book|We lezen samen een boek.|📘
bed|bɛt|bed|Ik lig lekker in bed.|🛏️
kat|kɑt|cat|De kat slaapt op de mat.|🐱
hond|ɦɔnt|dog|De hond rent naar buiten.|🐶
neus|nøːs|nose|Ik ruik met mijn neus.|👃
hand|ɦɑnt|hand|Ik was mijn handen.|✋
auto|ˈʌutoː|car|De auto rijdt op de weg.|🚗
dag|dɑx|day|Het is een mooie dag.|☀️"""),
    "groep2_basis": _fallback_rows("""vriend|vrint|friend|Mijn vriend speelt met mij.|🧒
familie|faːˈmili|family|Ik eet samen met mijn familie.|👨‍👩‍👧
ziekenhuis|ˈzikə(n)ɦœys|hospital|De dokter werkt in het ziekenhuis.|🏥
apotheek|aːpoːˈteːk|pharmacy|Mama haalt medicijnen bij de apotheek.|💊
winkel|ˈʋɪŋkəl|shop|We kopen appels in de winkel.|🏬
boerderij|buˈfɛidəˌrɛi|farm|De koe woont op de boerderij.|🚜
konijn|koːˈnɛin|rabbit|Het konijn knabbelt aan een wortel.|🐰
vlinder|ˈvlɪndər|butterfly|De vlinder vliegt naar een bloem.|🦋
slapen|ˈslaːpə(n)|to sleep|Ik ga om acht uur slapen.|😴
wassen|ˈʋɑsə(n)|to wash|Ik ga mijn handen wassen.|🧼
vandaag|vɑnˈdaːx|today|Vandaag spelen we buiten.|📆
morgen|ˈmɔrxə(n)|tomorrow|Morgen gaan we naar oma.|📆
gisteren|ˈɣɪstərə(n)|yesterday|Gisteren las ik een boek.|📆
verkeer|vərˈkeːr|traffic|We kijken goed uit in het verkeer.|🚦
verkeerslicht|vərˈkeːrˌlɪxt|traffic light|We wachten tot het verkeerslicht groen is.|🚦"""),
    "groep2_uitbreiding": _fallback_rows("""verjaardag|vərˈjaːrdaːx|birthday|We zingen samen voor haar verjaardag.|🎂
cadeau|kaˈdoː|gift|Ik geef mijn vriend een cadeau.|🎁
taart|taːrt|cake|We eten een stukje taart.|🎂
kaars|kaːrs|candle|Ik blaas de kaars uit.|🕯️
zingen|ˈzɪŋə(n)|to sing|We zingen een vrolijk lied.|🎤
tekenen|ˈteːkənə(n)|to draw|Ik teken een huis met een boom.|🎨
bouwen|ˈbʌu̯ə(n)|to build|We bouwen samen een hoge toren.|🧱
speelgoed|ˈspeːlɣut|toys|Ik ruim mijn speelgoed op.|🧸
pop|pɔp|doll|De pop zit naast de beer.|🪆
beer|beːr|teddy bear|Ik slaap met mijn zachte beer.|🧸
trein|trɛin|train|De trein rijdt naar het station.|🚂
puzzel|ˈpʏzəl|puzzle|We maken samen een puzzel.|🧩
speeltuin|ˈspeːltœyn|playground|We spelen in de speeltuin.|🛝
vriendje|ˈvrintjə|little friend|Mijn vriendje komt bij mij spelen.|🧒
samen|ˈsaːmə(n)|together|We lezen samen een boek.|🤝"""),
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


class _KennisnetContentParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.content_depth = 0
        self.toc_depth = 0
        self.capture_tag: str | None = None
        self.capture_data: list[str] = []
        self.heading_h2 = ""
        self.heading_h3 = ""
        self.paragraphs: list[tuple[str, str, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = dict(attrs)
        if tag == "div":
            if not self.content_depth and attributes.get("id") == "mw-content-text":
                self.content_depth = 1
                return
            if self.content_depth:
                self.content_depth += 1
                if self.toc_depth or attributes.get("id") == "toc":
                    self.toc_depth += 1
            return
        if not self.content_depth or self.toc_depth:
            return
        if tag in {"h2", "h3", "p"}:
            self.capture_tag = tag
            self.capture_data = []
        elif tag == "br" and self.capture_tag == "p":
            self.capture_data.append(" ")

    def handle_endtag(self, tag: str) -> None:
        if tag == "div" and self.content_depth:
            self.content_depth -= 1
            if self.toc_depth:
                self.toc_depth -= 1
            return
        if not self.content_depth or self.toc_depth or self.capture_tag != tag:
            return
        text = " ".join("".join(self.capture_data).split())
        if tag == "h2":
            self.heading_h2 = text
            self.heading_h3 = ""
        elif tag == "h3":
            self.heading_h3 = text
        elif tag == "p" and text:
            self.paragraphs.append((self.heading_h2, self.heading_h3, text))
        self.capture_tag = None
        self.capture_data = []

    def handle_data(self, data: str) -> None:
        if self.content_depth and not self.toc_depth and self.capture_tag:
            self.capture_data.append(data)


def _parse_kennisnet_page(contents: str) -> _KennisnetContentParser:
    parser = _KennisnetContentParser()
    parser.feed(contents)
    parser.close()
    if not parser.paragraphs:
        raise ValueError("page contained no readable word-list paragraphs")
    return parser


def _split_kennisnet_words(text: str) -> list[str]:
    words = []
    for item in text.split(","):
        word = re.sub(r"\s+", " ", item).strip(" \t\r\n.;:")
        if word:
            words.append(word)
    return words


def _theme_lookup_key(word: str) -> str:
    word = re.sub(r"\s*\([^)]*\)", "", word)
    return re.sub(r"\s+", " ", word).strip(" \t\r\n.;:").casefold()


def parse_kennisnet_word_list(contents: str) -> list[str]:
    parser = _parse_kennisnet_page(contents)
    words: list[str] = []
    for heading, _subheading, paragraph in parser.paragraphs:
        if not re.fullmatch(r"[A-Z]", heading):
            continue
        words.extend(_split_kennisnet_words(paragraph))
    if not words:
        raise ValueError("page contained no words under A-Z headings")
    return words


def parse_kennisnet_themes(contents: str) -> dict[str, str]:
    parser = _parse_kennisnet_page(contents)
    themes: dict[str, str] = {}
    for heading, subheading, paragraph in parser.paragraphs:
        theme = subheading or heading
        if not theme or theme.casefold() == "inhoud":
            continue
        for word in _split_kennisnet_words(paragraph):
            themes.setdefault(word.casefold(), theme)
            themes.setdefault(_theme_lookup_key(word), theme)
    if not themes:
        raise ValueError("page contained no words grouped by theme headings")
    return themes


def load_dutch_bak_sources(
    download: bool,
) -> tuple[dict[str, list[str]], dict[str, str], list[str]]:
    if not download:
        return {}, {}, []

    pages = {
        f"list:{key}": f"{KENNISNET_BASE_URL}{slug}"
        for key, _title, slug, _expected_count in KENNISNET_LISTS
    }
    pages.update(
        {
            f"theme:{key}": f"{KENNISNET_BASE_URL}{slug}"
            for key, slug in KENNISNET_THEME_PAGES.items()
        }
    )
    try:
        downloaded: dict[str, str] = {}
        with ThreadPoolExecutor(max_workers=len(pages)) as executor:
            requests = {
                executor.submit(fetch_url, url): key for key, url in pages.items()
            }
            for future in as_completed(requests):
                downloaded[requests[future]] = future.result().decode("utf-8-sig")

        lists: dict[str, list[str]] = {}
        for key, title, _slug, expected_count in KENNISNET_LISTS:
            words = parse_kennisnet_word_list(downloaded[f"list:{key}"])
            if len(words) != expected_count:
                raise ValueError(
                    f"{title} parsed {len(words)} words; expected {expected_count}"
                )
            lists[key] = words

        themes: dict[str, str] = {}
        for key in KENNISNET_THEME_PAGES:
            themes.update(parse_kennisnet_themes(downloaded[f"theme:{key}"]))
        return lists, themes, []
    except (OSError, UnicodeError, ValueError, urllib.error.URLError) as error:
        warning = f"Kennisnet BAK download unavailable; using starter lists ({error})"
        print(f"Warning: {warning}", file=sys.stderr)
        return {}, {}, [warning]


def _kennisnet_rows(
    words: list[str],
    themes: dict[str, str],
    key: str,
    level: str,
) -> tuple[list[dict[str, str]], int]:
    rows = []
    themed_count = 0
    for index, word in enumerate(words, 1):
        theme = themes.get(word.casefold()) or themes.get(_theme_lookup_key(word), "")
        icon = BAK_THEME_ICONS.get(theme.casefold(), "")
        example_word = re.sub(r"\s*\([^)]*\)", "", word).strip() or word
        themed_count += bool(icon)
        rows.append(
            {
                "id": f"nl-bak-{key}-{index:04d}",
                "word": word,
                "phonetic": "",
                "translation": "",
                "example": f"Kijk, dit is {example_word}.",
                "level": level,
                "category": "toddler",
                "icon": icon,
                "audio_file": f"audio/dutch_bak/{key}/{index:04d}.mp3",
            }
        )
    if not rows:
        raise ValueError(f"Refusing to build an empty Kennisnet level: {key}")
    return rows, themed_count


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
                "example": "",
                "level": level,
                "category": "adult",
                "icon": "",
                "audio_file": f"audio/mandarin/{key}/{index:03d}.mp3",
            }
        )
    return rows


def _fallback_track_rows(
    entries: list[tuple[str, str, str, str, str]],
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
            "example": example,
            "level": level,
            "category": category,
            "icon": icon,
            "audio_file": f"audio/{audio_directory}/{index:03d}.mp3",
        }
        for index, (word, phonetic, translation, example, icon) in enumerate(entries, 1)
    ]


def write_track_csv(path: Path, rows: list[dict[str, str]]) -> None:
    if not rows:
        raise ValueError(f"Refusing to write an empty track: {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=CSV_FIELDS, extrasaction="raise")
        writer.writeheader()
        writer.writerows(rows)


def inspect_unified_dutch_bak_csv(path: Path) -> tuple[dict[str, int], int]:
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        required_fields = {"id", "word", "level", "icon", "audio_file"}
        if not reader.fieldnames or not required_fields.issubset(reader.fieldnames):
            raise ValueError(
                f"{path} must contain columns: {', '.join(sorted(required_fields))}"
            )
        level_keys = {title: key for key, title, _slug, _count in KENNISNET_LISTS}
        counts = {key: 0 for key in level_keys.values()}
        icon_count = 0
        for line_number, row in enumerate(reader, 2):
            level = (row.get("level") or "").strip()
            if level not in level_keys:
                raise ValueError(f"{path} line {line_number} has unknown BAK level {level!r}")
            if not all((row.get(field) or "").strip() for field in ("id", "word", "audio_file")):
                raise ValueError(f"{path} line {line_number} is missing required values")
            counts[level_keys[level]] += 1
            icon_count += bool((row.get("icon") or "").strip())
    missing_levels = [
        title for _key, title, _slug, _count in KENNISNET_LISTS if not counts[level_keys[title]]
    ]
    if missing_levels:
        raise ValueError(f"{path} has no entries for levels: {', '.join(missing_levels)}")
    return counts, icon_count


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
                "example": row.get("example", "") or "",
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
    unified_dutch_file = output_dir / "dutch_bak" / "peuters_kleuters.csv"
    if unified_dutch_file.exists():
        dutch_word_counts, dutch_themed_word_count = inspect_unified_dutch_bak_csv(
            unified_dutch_file
        )
        dutch_sources, dutch_themes, dutch_errors = {}, {}, []
    else:
        dutch_sources, dutch_themes, dutch_errors = load_dutch_bak_sources(download)
        dutch_word_counts = {}
        dutch_themed_word_count = 0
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
            for word, phonetic, translation, _example, _icon in HSK_FALLBACKS[source_level]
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
    for key, title, _slug, _expected_count in KENNISNET_LISTS:
        if unified_dutch_file.exists():
            relative_file = "dutch_bak/peuters_kleuters.csv"
            source_label = "unified CSV"
        elif dutch_sources:
            rows, themed_count = _kennisnet_rows(
                dutch_sources[key], dutch_themes, key, title
            )
            dutch_themed_word_count += themed_count
            relative_file = f"dutch_bak/{key}.csv"
            source_label = "Kennisnet"
            write_track_csv(output_dir / relative_file, rows)
            dutch_word_counts[key] = len(rows)
        else:
            rows = _fallback_track_rows(
                DUTCH_BAK_FALLBACKS[key],
                f"nl-bak-{key}",
                title,
                "toddler",
                f"dutch_bak/{key}",
            )
            relative_file = f"dutch_bak/{key}.csv"
            source_label = "starter fallback"
            write_track_csv(output_dir / relative_file, rows)
            dutch_word_counts[key] = len(rows)
        dutch_levels.append(
            {"id": key, "title": title, "file": relative_file, "code": title}
        )
        count = dutch_word_counts[key]
        print(f"Registered {count} Dutch BAK entries ({source_label}) from {relative_file}")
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
                "name": "Kennisnet Basiswoordenlijst Amsterdamse Kleuters",
                "urls": [
                    f"{KENNISNET_BASE_URL}{slug}"
                    for _key, _title, slug, _expected_count in KENNISNET_LISTS
                ]
                + [
                    f"{KENNISNET_BASE_URL}{slug}"
                    for slug in KENNISNET_THEME_PAGES.values()
                ],
                "changes": "Parsed the four level lists and thematic pages; added starter example sentences and theme icons.",
            },
            {
                "name": "Original starter fallback lists",
                "license": "Original project content",
                "changes": "Used for Cantonese, offline Dutch BAK builds, and any HSK level whose download is unavailable.",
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
            "dutchUsesOriginalStarterLists": (
                not bool(dutch_sources) and not unified_dutch_file.exists()
            ),
            "dutchUsesUnifiedCsv": unified_dutch_file.exists(),
            "dutchDownloadWarnings": dutch_errors,
            "dutchWordCounts": dutch_word_counts,
            "dutchThemeIconCoverage": (
                round(dutch_themed_word_count / sum(dutch_word_counts.values()) * 100, 2)
                if dutch_sources or unified_dutch_file.exists()
                else 0
            ),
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
        help="Skip external downloads and use built-in starter lists",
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
