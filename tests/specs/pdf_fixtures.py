# Input files for the PDF tool tests, made with independent libraries (reportlab, pypdf,
# python-docx, python-pptx, openpyxl, Pillow) and a tiny hand-written PDF writer for the
# structures those libraries can't make (marked watermarks, XMP, PDF/A claims, comment authors).
# Usage: python3 -I pdf_fixtures.py OUTDIR
import io, os, sys, zlib, datetime
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4, letter, A5, landscape
from reportlab.lib.colors import CMYKColorSep, CMYKColor, Color
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from pypdf import PdfReader, PdfWriter
from PIL import Image

out = sys.argv[1]
P = lambda n: os.path.join(out, n)
SENTENCE = 'Alpha beta gamma delta epsilon.'

def doc(name, changed=None, pages=5):
    c = canvas.Canvas(P(name), pagesize=A4)
    c.setTitle('Five pages'); c.setAuthor('Test Author')
    pdfmetrics.registerFont(TTFont('DejaVu', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
    for i in range(1, pages + 1):
        c.setFont('Helvetica-Bold', 28); c.drawString(72, 760, f'Page {i}' + (' changed' if changed == i else ''))
        c.setFont('Helvetica', 12); c.drawString(72, 720, SENTENCE)
        if i == 2:
            c.setFillColorRGB(1, 0, 0); c.rect(72, 500, 100, 100, fill=1, stroke=0)
        if i == 3:
            c.setFillColor(CMYKColor(0, 1, 1, 0)); c.rect(72, 500, 100, 100, fill=1, stroke=0)
            c.setFillColor(CMYKColorSep(0, 0.2, 1, 0, spotName='PANTONE 123 C', density=1)); c.rect(200, 500, 100, 100, fill=1, stroke=0)
            c.setFillColorRGB(0, 0, 0); c.setFont('DejaVu', 12); c.drawString(72, 450, 'Embedded font text')
        c.setFillColorRGB(0, 0, 0)
        c.showPage()
    c.save()

doc('five.pdf')
doc('five-changed.pdf', changed=3)

# Mixed page sizes, one page rotated.
c = canvas.Canvas(P('mixed-raw.pdf'))
for size, label in [(A4, 'A4'), (landscape(letter), 'Letter landscape'), (A5, 'A5'), (A4, 'Rotated')]:
    c.setPageSize(size); c.setFont('Helvetica', 20); c.drawString(40, 40, label); c.showPage()
c.save()
r = PdfReader(P('mixed-raw.pdf')); w = PdfWriter()
for i, p in enumerate(r.pages):
    if i == 3: p.rotate(90)
    w.add_page(p)
w.write(P('mixed.pdf'))

# Text watermark drawn on every page.
c = canvas.Canvas(P('wm-text.pdf'), pagesize=A4)
for i in range(3):
    c.setFont('Helvetica', 14); c.drawString(72, 760, f'Real content on page {i + 1}')
    c.saveState(); c.setFillColorRGB(0.8, 0.8, 0.8); c.setFont('Helvetica-Bold', 60); c.translate(300, 400); c.rotate(45); c.drawCentredString(0, 0, 'CONFIDENTIAL'); c.restoreState()
    c.showPage()
c.save()

# Attachments.
w = PdfWriter(); w.append(P('five.pdf'), pages=(0, 1))
w.add_attachment('notes.txt', b'hello from an attachment\n')
w.add_attachment('data.csv', b'a,b\n1,2\n')
w.write(P('attached.pdf'))

# Password-protected.
w = PdfWriter(); w.append(P('five.pdf'), pages=(0, 2)); w.encrypt(user_password='old-pass', owner_password='owner-x', algorithm='AES-256'); w.write(P('locked.pdf'))

# ---------- a tiny PDF writer ----------
def raw_pdf(name, objs, version='1.4', info=None):
    """objs: list of bytes bodies for objects 1..n; obj 1 must be the catalog."""
    b = io.BytesIO(); b.write(f'%PDF-{version}\n%\xe2\xe3\xcf\xd3\n'.encode('latin1')); offs = []
    for i, body in enumerate(objs, 1):
        offs.append(b.tell()); b.write(f'{i} 0 obj\n'.encode() + body + b'\nendobj\n')
    x = b.tell(); n = len(objs) + 1
    b.write(f'xref\n0 {n}\n0000000000 65535 f \n'.encode() + b''.join(f'{o:010d} 00000 n \n'.encode() for o in offs))
    b.write(f'trailer\n<< /Size {n} /Root 1 0 R{f" /Info {info} 0 R" if info else ""} >>\nstartxref\n{x}\n%%EOF\n'.encode())
    open(P(name), 'wb').write(b.getvalue())
def stream(d, data):
    return f'<< {d} /Length {len(data)} >>\nstream\n'.encode() + data + b'\nendstream'

# Watermark as marked content (an Artifact with /Subtype /Watermark) and as an optional-content layer.
content = (b'BT /F1 14 Tf 72 760 Td (Body text stays) Tj ET\n'
           b'/Artifact << /Type /Pagination /Subtype /Watermark >> BDC q 0.8 g BT /F1 50 Tf 100 400 Td (SAMPLE MARK) Tj ET Q EMC\n'
           b'/OC /L1 BDC BT /F1 30 Tf 100 300 Td (LAYER MARK) Tj ET EMC\n')
xmp = b'''<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/" pdfaid:part="1" pdfaid:conformance="B"><dc:creator><rdf:Seq><rdf:li>Secret Person</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'''
raw_pdf('marked.pdf', [
    b'<< /Type /Catalog /Pages 2 0 R /Metadata 7 0 R /OCProperties << /OCGs [6 0 R] /D << /ON [6 0 R] >> >> >>',
    b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> /Properties << /L1 6 0 R >> >> /Contents 4 0 R /Annots [9 0 R] /PieceInfo << /App << /Private (x) >> >> >>',
    stream('', content),
    b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    b'<< /Type /OCG /Name (Watermark) >>',
    stream('/Type /Metadata /Subtype /XML', xmp),
    b'<< /Title (Secret title) /Author (Secret Person) /Creator (Hand writer) /Producer (Test producer) /CreationDate (D:20200102030405Z) >>',
    b'<< /Type /Annot /Subtype /Text /Rect [10 10 30 30] /Contents (A note) /T (Secret Person) >>',
], version='1.4', info=8)

# ---------- office files ----------
img = Image.new('RGB', (120, 60), (37, 125, 224)); img.save(P('blue.png'))
from docx import Document
from docx.shared import Pt, Inches
d = Document(); d.add_heading('Quarterly Report', 0); d.add_heading('Summary', level=1)
p = d.add_paragraph('Sales grew in every region. '); p.add_run('This sentence is bold.').bold = True
d.add_paragraph('First bullet', style='List Bullet'); d.add_paragraph('Second bullet', style='List Bullet')
d.add_paragraph('Step one', style='List Number'); d.add_paragraph('Step two', style='List Number')
t = d.add_table(rows=3, cols=3)
for i, row in enumerate([['Region', 'Q1', 'Q2'], ['North', '10', '12'], ['South', '8', '9']]):
    for j, v in enumerate(row): t.cell(i, j).text = v
d.add_picture(P('blue.png'), width=Inches(2))
d.add_page_break(); d.add_heading('Appendix', level=1); d.add_paragraph('The end of the document.')
d.save(P('report.docx'))

from openpyxl import Workbook
wb = Workbook(); ws = wb.active; ws.title = 'Sales'
ws.append(['Item', 'Qty', 'Price', 'When', 'Share'])
for i in range(1, 31): ws.append([f'Item {i}', i, round(i * 1.25, 2), datetime.date(2024, 1, i if i <= 28 else 28), i / 100])
for r in range(2, 32): ws.cell(r, 5).number_format = '0%'; ws.cell(r, 4).number_format = 'yyyy-mm-dd'
h = wb.create_sheet('Hidden'); h.append(['secret']); h.sheet_state = 'hidden'
o = wb.create_sheet('Notes'); o.append(['Note']); o.append(['Remember the milk'])
wb.save(P('book.xlsx'))

from pptx import Presentation
from pptx.util import Inches as PI, Pt as PPt
from pptx.dml.color import RGBColor
prs = Presentation()
s = prs.slides.add_slide(prs.slide_layouts[0]); s.shapes.title.text = 'Launch Plan'; s.placeholders[1].text = 'Spring edition'
s = prs.slides.add_slide(prs.slide_layouts[1]); s.shapes.title.text = 'Goals'; tf = s.placeholders[1].text_frame; tf.text = 'Ship on time'; tf.add_paragraph().text = 'Delight users'
s.notes_slide.notes_text_frame.text = 'Speak slowly here'
s = prs.slides.add_slide(prs.slide_layouts[6]); box = s.shapes.add_shape(1, PI(0.5), PI(0.5), PI(3), PI(2)); box.fill.solid(); box.fill.fore_color.rgb = RGBColor(0xF4, 0x72, 0x30); box.text = 'Orange box'
s.shapes.add_picture(P('blue.png'), PI(5), PI(0.5), PI(4), PI(2))
tbl = s.shapes.add_table(2, 2, PI(0.5), PI(4), PI(6), PI(1.5)).table; tbl.cell(0, 0).text = 'Name'; tbl.cell(0, 1).text = 'Score'; tbl.cell(1, 0).text = 'Ana'; tbl.cell(1, 1).text = '9'
prs.save(P('deck.pptx'))

import base64
png64 = base64.b64encode(open(P('blue.png'), 'rb').read()).decode()
open(P('page.html'), 'w').write(f'''<!doctype html><html><head><title>Field Guide</title><style>h1{{color:red}}</style><script>document.write("evil")</script></head>
<body><h1>Field Guide</h1><p>Birds of the <b>northern</b> coast, <i>listed</i> by size.</p>
<ul><li>Puffin</li><li>Gannet<ul><li>Northern gannet</li></ul></li></ul><ol><li>Watch</li><li>Wait</li></ol>
<table><tr><th>Bird</th><th>Length</th></tr><tr><td>Puffin</td><td>30 cm</td></tr></table>
<pre>code block
  indented</pre><blockquote>Quiet please.</blockquote><img src="data:image/png;base64,{png64}" width="120" height="60"><img src="https://example.com/x.png"><div hidden>Hidden text</div></body></html>''')
print('ok')
