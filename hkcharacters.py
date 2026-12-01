import urllib.request
from pptx import Presentation
from pptx.util import Pt

# 1. Fetch official Hong Kong HKSCS-2016 mapping table from Unicode/Gov mirror
url = "https://www.ogcio.gov.hk/en/our_work/business/tech_promotion/ccli/terms/doc/hkscs-2016-big5-iso.txt"
# Alternative: generate full CJK Unified Ideographs + Extension A/B blocks used in HK
chars = []
# Common Big5 + HKSCS Unicode ranges
ranges = [
    (0x4E00, 0x9FFF),  # CJK Unified Ideographs (20,992 chars - covers 99% of HK usage)
    (0x3400, 0x4DBF),  # CJK Extension A (covers many HKSCS characters)
]

for start, end in ranges:
    for codepoint in range(start, end + 1):
        chars.append(chr(codepoint))

# 2. Build PowerPoint deck (800 chars per slide = ~35 slides)
prs = Presentation()
blank_layout = prs.slide_layouts[6]
chunk_size = 800
font_to_test = "Noto Sans TC"  # Change to your target font

for i in range(0, len(chars), chunk_size):
    slide = prs.slides.add_slide(blank_layout)
    textbox = slide.shapes.add_textbox(Pt(20), Pt(20), Pt(920), Pt(500))
    tf = textbox.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.text = "".join(chars[i:i + chunk_size])
    p.font.name = font_to_test
    p.font.size = Pt(11)

prs.save("HK_Character_Font_Audit.pptx")
print(f"Generated {len(prs.slides)} slides covering {len(chars)} characters.")