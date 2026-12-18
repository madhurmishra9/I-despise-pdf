# Fixtures for "Open Any File": one file per kind, most with a misleading or
# missing extension, so the tool has to work out the type from the contents.
# Run as: python3 -I open_fixtures.py OUTDIR
import base64, gzip, io, os, sqlite3, sys, tarfile, zipfile

from PIL import Image
from reportlab.pdfgen import canvas

out = sys.argv[1]
P = lambda n: os.path.join(out, n)

def write(name, data):
    with open(P(name), 'wb') as f:
        f.write(data if isinstance(data, bytes) else data.encode('utf-8'))

def png(color=(30, 110, 230), size=(40, 30)):
    b = io.BytesIO(); Image.new('RGB', size, color).save(b, 'PNG'); return b.getvalue()

# Pictures and PDFs under the wrong name, or none
write('photo.dat', png())
c = canvas.Canvas(P('noext'), pagesize=(300, 200)); c.drawString(40, 120, 'Hidden PDF page one'); c.showPage(); c.drawString(40, 120, 'Hidden PDF page two'); c.save()
write('logo.txt', '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><rect width="64" height="32" fill="#e5322d"/></svg>')

# Text in different shapes
write('script.py', 'import os\n\ndef greet(name):\n    """Say hello."""\n    return f"hello {name}"\n\nprint(greet(os.name))\n')
write('settings.conf', '{"name": "Local Toolbox", "tools": 568, "offline": true, "tags": ["pdf", "image"]}')
write('people.txt', 'name,city,age\nAsha,Pune,31\nBen,Leeds,27\nChloé,Lyon,44\n')
write('readme.md', '# Welcome\n\nSome **bold** text and a list:\n\n- one\n- two\n')
write('page.htm', '<!doctype html><html><head><title>Hello page</title><script>document.title="pwned"</script></head><body><h1>Safe heading</h1><p onclick="alert(1)">Body text</p><img src="https://example.com/x.png"></body></html>')
write('letter.rtf', r'{\rtf1\ansi{\fonttbl{\f0 Times;}}{\colortbl;\red255\green0\blue0;}\f0 Dear reader,\par This is \b bold\b0  and caf\'e9.\par{\*\generator Hidden}The end.}')
write('utf16.txt', '\ufeffUnicode text: naïve café ✓'.encode('utf-16-le'))
write('legacy.txt', 'Price: 5 \x80 for a caf\xe9'.encode('latin-1'))
write('empty.txt', b'')

# Email: multipart with an encoded subject, HTML + text parts and an attachment
att = base64.b64encode(b'attachment bytes').decode()
write('message', '\r\n'.join([
    'From: Asha <asha@example.com>', 'To: ben@example.com', 'Subject: =?utf-8?B?' + base64.b64encode('Quarterly café plan'.encode()).decode() + '?=',
    'Date: Mon, 1 Dec 2026 10:00:00 +0000', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="XYZ"', '',
    '--XYZ', 'Content-Type: multipart/alternative; boundary="ALT"', '',
    '--ALT', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '', 'Hello Ben, the plan is r=C3=A9ady.', '',
    '--ALT', 'Content-Type: text/html; charset=utf-8', '', '<p>Hello <b>Ben</b>, the plan is ready.</p><script>alert(1)</script>', '', '--ALT--',
    '--XYZ', 'Content-Type: application/pdf; name="plan.pdf"', 'Content-Disposition: attachment; filename="plan.pdf"', 'Content-Transfer-Encoding: base64', '', att, '', '--XYZ--', '']))
write('card.vcf', 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Asha Rao\r\nTEL;TYPE=CELL:+91 98765 43210\r\nEMAIL:asha@example.com\r\nORG:Local Toolbox\r\nEND:VCARD\r\n')
write('meeting.ics', 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nSUMMARY:Planning call\r\nDTSTART:20261218T093000Z\r\nLOCATION:Room 4\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n')

# Office files (Word saved as .zip on purpose)
import docx
d = docx.Document(); d.add_heading('Project Notes', 1); p = d.add_paragraph('Plain and '); p.add_run('bold words').bold = True
d.add_paragraph('First point', style='List Bullet'); d.add_paragraph('Second point', style='List Bullet')
t = d.add_table(rows=2, cols=2); t.cell(0, 0).text = 'Key'; t.cell(0, 1).text = 'Value'; t.cell(1, 0).text = 'Tools'; t.cell(1, 1).text = '568'
d.save(P('notes.zip'))
from pptx import Presentation
from pptx.util import Inches
prs = Presentation(); s = prs.slides.add_slide(prs.slide_layouts[0]); s.shapes.title.text = 'Deck title'; s.placeholders[1].text = 'Subtitle'
s2 = prs.slides.add_slide(prs.slide_layouts[1]); s2.shapes.title.text = 'Second'; s2.notes_slide.notes_text_frame.text = 'Remember this'
prs.save(P('slides.pptx'))
import openpyxl
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Budget'; ws.append(['Item', 'Cost']); ws.append(['Paper', 12]); ws.append(['Ink', 30]); wb.save(P('budget.xlsx'))

# OpenDocument text, written by hand (no office suite needed)
odt = io.BytesIO()
with zipfile.ZipFile(odt, 'w') as z:
    z.writestr(zipfile.ZipInfo('mimetype'), 'application/vnd.oasis.opendocument.text')
    z.writestr('content.xml', '<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text><text:h>OpenDoc heading</text:h><text:p>First<text:s text:c="2"/>paragraph.</text:p></office:text></office:body></office:document-content>')
    z.writestr('META-INF/manifest.xml', '<manifest/>')
write('doc.odt', odt.getvalue())

# EPUB with two chapters and a picture
ep = io.BytesIO()
with zipfile.ZipFile(ep, 'w') as z:
    z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip')
    z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    z.writestr('OEBPS/book.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Tiny Book</dc:title><dc:creator>A. Writer</dc:creator></metadata><manifest><item id="c1" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/two.xhtml" media-type="application/xhtml+xml"/><item id="i" href="img/dot.png" media-type="image/png"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>')
    z.writestr('OEBPS/text/one.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><h1>Chapter One</h1><p>It was a quiet morning.</p><img src="../img/dot.png" alt="dot"/></body></html>')
    z.writestr('OEBPS/text/two.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Two</title></head><body><h1>Chapter Two</h1><p>The end came softly.</p></body></html>')
    z.writestr('OEBPS/img/dot.png', png((200, 20, 20), (8, 8)))
write('novel.bin', ep.getvalue())

# Archives: a ZIP holding text, JSON and another ZIP; a .tar.gz; a lone .gz
inner = io.BytesIO()
with zipfile.ZipFile(inner, 'w') as z: z.writestr('deep/pic.png', png((10, 200, 60)))
outer = io.BytesIO()
with zipfile.ZipFile(outer, 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('readme.txt', 'Inside the archive.\n'); z.writestr('data/info.json', '{"ok": true}'); z.writestr('nested.zip', inner.getvalue())
write('bundle.data', outer.getvalue())
tb = io.BytesIO()
with tarfile.open(fileobj=tb, mode='w:gz') as t:
    raw = b'hello from tar\n'; ti = tarfile.TarInfo('hello.txt'); ti.size = len(raw); t.addfile(ti, io.BytesIO(raw))
write('backup.tgz', tb.getvalue())
write('log.gz', gzip.compress(b'line one\nline two of the log\n'))

# Media without a usable name (WAV is written by hand; the MP4 comes from ffmpeg in the spec)
import struct
rate = 8000; n = rate // 2; samples = b''.join(struct.pack('<h', int(8000 * ((i // 20) % 2 * 2 - 1))) for i in range(n))
write('sound.xyz', b'RIFF' + struct.pack('<I', 36 + len(samples)) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, rate, rate * 2, 2, 16) + b'data' + struct.pack('<I', len(samples)) + samples)

# Font, database, random bytes
with open('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 'rb') as f: write('typeface.bin', f.read())
db = sqlite3.connect(P('store.db')); db.execute('CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT)'); db.execute("INSERT INTO customers (name) VALUES ('Asha')"); db.commit(); db.close()
write('noise.bin', os.urandom(20000))
