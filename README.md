# AUTO3D

สร้างโมเดล 3 มิติจากคำสั่ง (ไทยหรืออังกฤษ) หรือ Drawing ได้ไฟล์ STEP และมาโครที่สร้างไฟล์ SLDPRT พร้อม Feature Tree ใน SOLIDWORKS 2018 ขึ้นไป

เว็บ: https://jittrakan-k.github.io/auto3d/ (ไม่ต้องติดตั้ง ทำงานในเบราว์เซอร์ล้วน)

มี 2 แบบในโปรเจกต์เดียว
| | เว็บบน GitHub Pages (`docs/`) | แอปบนเครื่อง (`app/`) |
|---|---|---|
| เปิดใช้ | ลิงก์เว็บ ไม่ต้องติดตั้ง | `install.bat` แล้ว `start.bat` |
| STEP | ได้ | ได้ |
| มาโคร .swb สำหรับ SOLIDWORKS 2018 ขึ้นไป | ได้ พร้อมปุ่มบน toolbar ของ SOLIDWORKS | ได้ |
| สร้าง SLDPRT ให้ทันที | ใช้มาโคร (ไม่ต้องติดตั้งอะไร) | ได้ ผ่าน SOLIDWORKS ในเครื่อง |
| แบบ 2D จาก STEP (PDF, DXF, SVG) | ได้ ที่หน้า Drawing | ไม่มี |
| สร้างทันทีโดยไม่ใช้ AI | ได้ สำหรับแผ่น บล็อก เพลา ท่อ หน้าแปลน พร้อมรู ร่อง ช่อง มุมมน ลบคม | ใช้ AI เท่านั้น |
| ใช้ AI ออกแบบ | ใช้แชต Claude Pro ได้ฟรี (คัดลอกคำสั่งไปวาง แล้ววางคำตอบกลับ) หรือใส่ API key ของตัวเองเพื่อให้ทำอัตโนมัติ | เก็บในไฟล์ `.env` บนเครื่อง |

## ใช้เว็บ
1. พิมพ์คำสั่ง เช่น "Steel plate 120x80x10, M8 holes at 4 corners 10 from edge, R5 corners" หรือแนบ Drawing (PDF, รูปภาพ, DXF) แล้วกด **Build model**
2. ชิ้นงานง่ายสร้างได้ทันที ชิ้นที่ซับซ้อนหรือมี Drawing จะส่งให้ Claude ออกแบบ
   - **Claude Pro** (ค่าเริ่มต้น ไม่เสียเงินเพิ่ม): กด **Copy request** ไปวางในแชต Claude แล้ววางคำตอบกลับ กด **Build from answer**
   - ส่ง Drawing ได้ในการวางครั้งเดียว: ที่ **Settings** คัดลอก project instructions ไปวางใน Claude project แล้ววางลิงก์ project ในเว็บ หลังเว็บอัปเดตให้คัดลอก project instructions ใหม่
   - **API key** (ไม่บังคับ): ใส่ที่ Settings เว็บจะเรียก Claude ให้อัตโนมัติ ค่าใช้จ่ายคิดแยกจาก Claude Pro
3. ตรวจตารางขนาด ค่าที่มีป้าย "ค่าประมาณ" คือค่าที่ AI เดาเอง แก้ตัวเลขแล้วกด **Update model** ได้ทันที
4. ดาวน์โหลด **STEP** หรือ **SOLIDWORKS macro** งานเก่าอยู่ที่หน้า **History** ปุ่ม **Guide** มีทัวร์สั้นสำหรับครั้งแรก

ครั้งแรกที่เปิด เว็บจะโหลดตัวสร้างโมเดลขนาดประมาณ 23 MB ครั้งต่อไปเบราว์เซอร์จะจำไว้
ไฟล์ `docs/index.html` ดับเบิลคลิกเปิดจากโฟลเดอร์ตรง ๆ ไม่ได้ ต้องเปิดผ่านลิงก์ Pages หรือเซิร์ฟเวอร์ เช่น `python -m http.server -d docs` แล้วเปิด `http://localhost:8000`

## ได้ไฟล์ .SLDPRT ด้วยมาโคร
ตั้งปุ่มครั้งเดียว (ขั้นตอนเดียวกับในเว็บ หัวข้อ Open in SOLIDWORKS)
1. ในเว็บกด **Copy** ที่ launcher code
2. ใน SOLIDWORKS ไปที่ Tools › Macro › New เซฟเป็น `AUTO_DESIGN_3D.swp` วางโค้ดทับทั้งหมด แล้วกด Ctrl+S
3. Tools › Customize › Commands › Macro ลาก New Macro Button ไปวางบน toolbar แล้วเลือกไฟล์ .swp

ทุกชิ้นงาน: ดาวน์โหลดมาโคร (`<ชื่อ>_AD3D.swb`) แล้วกดปุ่ม ไฟล์ `.SLDPRT` จะเซฟไว้ที่ Downloads ถ้าไม่มีปุ่มให้ใช้ Tools › Macro › Run

สิ่งที่มาโครทำ
- รูทั้งหมดสร้างด้วย Hole Wizard มาตรฐาน JIS รวมถึงรูที่ AI วาดเป็น Cut วงกลม (ทะลุ หรือลึกอย่างน้อยครึ่งของ Ø) และรูที่ได้จาก Pattern หรือ Mirror รูชนิดและขนาดเดียวกันบนหน้าเดียวกันรวมเป็นฟีเจอร์เดียว รู THRU ใช้ Up To Next ก่อน ถ้าไม่ได้จึงใช้ Through All ถ้า SOLIDWORKS ไม่รับ Hole Wizard มาโครจะเจาะด้วย Sketch แทนและแจ้งชื่อรูนั้นในข้อความตอนจบ
- หลังสร้างเสร็จ ทำ Fully Define Sketch ทุกสเก็ตช์โดยวัดจาก Origin
- เทียบปริมาตรและจุดศูนย์ถ่วงกับ STEP ทุกฟีเจอร์ บันทึกไว้ใน `AUTO3D_log.txt`
- ไฟล์ SLDPRT เป็นรุ่นเดียวกับ SOLIDWORKS ที่รันมาโคร ต้องการรุ่น 2018 ให้รันบนเครื่องที่มี SOLIDWORKS 2018

## แปลง STEP เป็นแบบ 2D
หน้า **Drawing** (`docs/drawing.html`) รับไฟล์ STEP หรือชิ้นงานจากหน้าหลัก แล้ววางมุมมองด้านหน้า บน ขวา (third angle) และไอโซเมตริก พร้อมเส้นซ่อน เส้นศูนย์กลาง ขนาดรวม ขนาดรู และกรอบชื่อแบบ ดาวน์โหลดได้เป็น PDF, DXF R12 (แยกเลเยอร์) และ SVG
ไฟล์ SLDPRT/SLDDRW เปิดได้เฉพาะใน SOLIDWORKS ให้ Save As เป็น STEP (ชิ้นงาน) หรือ PDF/DXF (แบบ) จาก SOLIDWORKS

## แอปบนเครื่อง Windows (ไม่บังคับ)
ใช้เมื่ออยากให้แอปสั่ง SOLIDWORKS ในเครื่องสร้าง SLDPRT เอง เว็บไม่ต้องใช้แอปนี้แล้ว
### ติดตั้ง
1. ดาวน์โหลด https://github.com/Jittrakan-K/auto3d/archive/refs/heads/main.zip แล้วแตกไฟล์ไว้ที่ไหนก็ได้ เช่น `Documents\auto3d-main`
2. ดับเบิลคลิก `install.bat` (ครั้งแรกใช้เวลาหลายนาที และต้องต่ออินเทอร์เน็ต)
3. ดับเบิลคลิก `test_solidworks.bat` เพื่อทดสอบกับ SOLIDWORKS ในเครื่อง ผลอยู่ในไฟล์ `sw_test_log.txt`
4. ดับเบิลคลิก `start.bat` เว็บจะเปิดเองที่ http://127.0.0.1:8765 ปิดด้วย `stop.bat`
5. กดปุ่ม **ตั้งค่า** แล้วใส่ Claude API key จาก platform.claude.com

ปุ่มชิ้นงานตัวอย่างใช้ได้ทันทีโดยไม่ต้องมี API key ครั้งต่อไปที่มีรุ่นใหม่ ดับเบิลคลิก `update.bat` ในโฟลเดอร์เดิม

### วิธีใช้
1. พิมพ์คำสั่ง หรือแนบ Drawing (PDF, รูปภาพ, DXF) แล้วกด **สร้างโมเดล**
2. ตรวจตารางขนาด ค่าที่มีป้าย "ค่าประมาณ" คือค่าที่ AI เดาเอง ต้องตรวจก่อนใช้
3. แก้ตัวเลขแล้วกด **อัปเดตโมเดล** ได้ทันที ไม่เสียค่า AI
4. อยากแก้รูปทรง ให้พิมพ์คำสั่งเพิ่ม เช่น "เพิ่มรูตรงกลาง Ø20" แล้วกด **สร้างโมเดล**
5. กด **ดาวน์โหลด STEP**, **สร้าง SLDPRT** หรือ **ดาวน์โหลดมาโคร**

ไฟล์ทุกงานอยู่ในโฟลเดอร์ `output`

## ไฟล์ที่ได้
| ไฟล์ | สร้างโดย | หมายเหตุ |
|---|---|---|
| `.step` | เว็บหรือแอป ไม่ต้องใช้ SOLIDWORKS | STEP AP203 เปิดได้ใน SOLIDWORKS ทุกเวอร์ชัน แต่เป็น Solid ไม่มี Feature Tree |
| `.swb` | เว็บหรือแอป | มาโคร รันใน SOLIDWORKS 2018 ขึ้นไป ได้ SLDPRT พร้อม Feature Tree รุ่นเดียวกับโปรแกรมที่รัน |
| `_SW<รุ่น>.SLDPRT` | แอปบนเครื่อง ผ่าน SOLIDWORKS ในเครื่อง | มี Feature Tree รุ่นไฟล์ตรงกับรุ่นโปรแกรมที่ใช้สร้าง |

SOLIDWORKS เซฟย้อนหลังได้จำกัด (2025 เซฟย้อนได้ถึง 2023) ถ้าต้องการไฟล์รุ่น 2018 ให้รันมาโครบนเครื่องที่มี SOLIDWORKS 2018 หรือส่ง STEP ซึ่งเปิดได้ทันทีแต่ไม่มี Feature Tree

## การทำงาน
```
คำสั่ง / Drawing -> Claude เขียนแผนฟีเจอร์ JSON -> ตรวจรูปแบบและสร้างด้วย OpenCASCADE
                                                   |-> STEP + ภาพ 3D บนเว็บ
                                                   |-> มาโคร SOLIDWORKS สร้างทีละฟีเจอร์
                                                       แล้วเทียบปริมาตรและจุดศูนย์ถ่วงกับ STEP
```
AI ส่งเพียงแผน JSON ระบบไม่รันโค้ดที่ AI เขียน ถ้าแผนผิด ข้อผิดพลาดจะส่งกลับให้ AI แก้สูงสุด 4 รอบ

## ผลทดสอบ
- ทดสอบกับ SOLIDWORKS 2025 จริงด้วยชิ้นงานตัวอย่าง ทั้งการสร้างผ่าน `test_solidworks.bat` และการรันมาโคร `.swb` ปริมาตรและจุดศูนย์ถ่วงตรงกับ STEP ทุกฟีเจอร์ รวมรู Hole Wizard (JIS)
- เว็บ GitHub Pages ได้ปริมาตร จุดศูนย์ถ่วงทุกฟีเจอร์ และข้อความมาโครตรงกับแอปบนเครื่องทั้ง 4 ชิ้น ตรวจด้วย `tools/parity.mjs`
- ยังไม่ได้ทดสอบกับ SOLIDWORKS 2018 จริง คำสั่ง API ที่มาโครใช้มีอยู่ในคู่มือรุ่น 2018 แต่ถ้ามาโครแจ้งฟีเจอร์ที่ต้องตรวจ ให้ตรวจฟีเจอร์นั้นใน SOLIDWORKS

## ขอบเขต
- สร้างได้: Extrude, Cut, Revolve, Hole (รวม Counterbore, Countersink และรูเกลียว), Fillet, Chamfer
- เฉพาะเว็บ GitHub Pages: Linear Pattern, Circular Pattern, Mirror, Rib, Sweep, Loft, Sheet Metal (Base Flange)
  - มาโครสั่ง SOLIDWORKS สร้างเป็นฟีเจอร์จริงของ SOLIDWORKS ก่อน ถ้า SOLIDWORKS ไม่รับหรือปริมาตรไม่ตรง Pattern, Mirror, Rib และ Sheet Metal จะสร้างแทนด้วย Extrude/Cut ที่ได้รูปทรงเดียวกัน ส่วน Sweep และ Loft จะแจ้งให้สร้างเองในข้อความตอนจบ
  - ฟีเจอร์ชุดนี้ยังไม่ได้ทดสอบใน SOLIDWORKS จริง
  - Rib ยืดถึงกรอบนอกของชิ้นงาน เหมาะกับครีบเสริมมุม
- ตรวจเทียบ Drawing: ขนาดรวม จำนวนรู และจำนวนรูแต่ละขนาด ถ้าไม่ตรงจะส่งกลับให้ AI แก้ และขึ้นในกล่อง Please confirm พร้อมค่าที่ AI ประมาณเอง
- ยังไม่รองรับ: Assembly, เกลียวจริงใน STEP, Draft บนผิว, การสร้าง SLDDRW (แบบ 2D ได้เป็น PDF, DXF, SVG จากหน้า Drawing)
- ไม่อ่าน DWG ให้ Save As เป็น DXF หรือ PDF ก่อน
- โมเดลจาก Drawing ต้องให้วิศวกรตรวจก่อนนำไปผลิตเสมอ

## ค่าตั้งใน .env (แอปบนเครื่อง)
| ชื่อ | ใช้ทำอะไร |
|---|---|
| `ANTHROPIC_API_KEY` | คีย์ Claude |
| `AUTODESIGN_MODEL` | โมเดล AI |
| `AUTODESIGN_SW_TEMPLATE` | ที่อยู่เทมเพลต Part หากหาอัตโนมัติไม่เจอ |
| `AUTODESIGN_PORT` | พอร์ตของเว็บ ค่าเริ่มต้น 8765 |
| `AUTODESIGN_WEB_ORIGINS` | เว็บที่แอปยอมรับคำขอ ค่าเริ่มต้น `https://jittrakan-k.github.io` |

## สำหรับนักพัฒนา
```
app/            เว็บเซิร์ฟเวอร์ (FastAPI) และหน้าเว็บ
  plan.py       รูปแบบแผนฟีเจอร์ JSON ที่ AI เขียน
  cad_engine.py สร้างรูปทรงด้วย OpenCASCADE และส่งออก STEP/STL
  sw_backend.py สั่ง SOLIDWORKS ผ่าน COM แล้วเทียบผลกับ STEP ทุกฟีเจอร์
  sw_macro.py   เขียนมาโคร .swb ที่ใช้ได้ใน SOLIDWORKS 2018 ขึ้นไป
  ai_planner.py เรียก Claude และส่งข้อผิดพลาดกลับให้แก้
  static/       หน้าเว็บ HTML5 แบบแผ่นแบบงาน
examples/       ชิ้นงานตัวอย่าง
tests/          ชุดทดสอบ (รันได้ทุกระบบ ไม่ต้องมี SOLIDWORKS)
docs/           เว็บ GitHub Pages ทำงานในเบราว์เซอร์ล้วน
  js/plan.js    ตรวจแผน JSON (กฎเดียวกับ app/plan.py)
  js/cad.js     สร้างรูปทรงด้วย OpenCASCADE WebAssembly
  js/macro.js   เขียนมาโคร .swb (ข้อความเดียวกับ app/sw_macro.py)
  js/ai.js      เรียก Claude จากเบราว์เซอร์ด้วยคีย์ของผู้ใช้
tools/          คัดลอกกฎไป docs/ และตรวจว่าเว็บได้ผลเหมือนแอปบนเครื่อง
design/         ไฟล์ดีไซน์และภาพเรนเดอร์ชิ้นงานตัวอย่าง
```
- ติดตั้งสำหรับพัฒนา: `pip install -r requirements-dev.txt` แล้วรัน `python -m pytest`
- คัดลอก `.env.example` เป็น `.env` แล้วใส่ API key ไฟล์ `.env` ไม่ถูกส่งขึ้น GitHub
- แก้ `app/plan.py`, `app/sw_macro.py` หรือ `examples/` แล้วรัน `python -m tools.export_web_assets` เพื่ออัปเดต `docs/`
- ตรวจว่าเว็บได้ผลเหมือนแอป: `python -m tools.dump_reference` แล้ว `cd tools && npm install && npm run parity`
- เว็บอัปเดตเองเมื่อ push ขึ้น branch `main` (GitHub Pages ตั้งไว้ที่ Branch `main` โฟลเดอร์ `/docs`)
- แก้มาโครแล้วให้เปลี่ยน build stamp ทั้งใน `app/sw_macro.py`, `docs/js/macro.js` และ `tools/reference.json` ให้ตรงกัน
- ตรวจฟีเจอร์ที่มีเฉพาะเว็บ: `cd tools && npm install && node features.mjs`
- `docs/assets/system-prompt.txt`, `chat-format.txt`, `plan-schema.json` และ `macro-features.bas` แก้ที่ `docs/` โดยตรง (เว็บใหม่กว่าแอปบนเครื่อง) อย่ารัน `tools.export_web_assets` ทับไฟล์เหล่านี้

## สัญญาอนุญาตของส่วนประกอบ
- OpenCASCADE ผ่าน replicad-opencascadejs: LGPL-2.1 (`docs/vendor/kernel/opencascade.LICENSE`)
- replicad: MIT (`docs/vendor/kernel/replicad.LICENSE`)
- three.js: MIT (`docs/vendor/three.LICENSE`)
- ฟอนต์ IBM Plex: SIL Open Font License
- ฟอนต์ Press Start 2P (โลโก้): SIL Open Font License
