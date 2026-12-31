# Oʻzgarishlar

Uzbek text of CHANGELOG.md for the "What's new" page. Same format: keep the
version headings, the `### New`, `### Improved` and `### Fixed` headings and the
`[try:<action>]` endings as they are there. A version missing here is shown in
English.

## 0.20.0 — 2026-12-31

### New

- **Serverlar holati.** Barcha hostlarning CPU, xotira, eng toʻla diski va yiqilgan servislari bitta sahifada: pastki paneldagi “Holat”ni bosing. Serverga yuk tushirmaydigan qilib yasalgan: Termly oʻzi hech qachon ulanmaydi, yangilamaguningizcha oxirgi natijalar turadi. Ulanib turgan hostlaringiz sahifa ochiq paytda har 30 soniyada yangilanadi. CPU, xotira va servislar uchun Linux server kerak. [try:health]

## 0.19.0 — 2026-12-30

### New

- **Terminalda AI bilan birga ishlash.** Terminalda “AIʼga koʻrsatish”ni bosing (`Ctrl+Shift+L`) va ekrandagi xato haqida agentingizdan soʻrang. U keyingi buyruqni xira matnda taklif qila oladi: `Tab` uni yozadi, faqat Enter bosganingizda ishlaydi. Agentlar terminalni faqat siz koʻrsatib turganingizda koʻradi. Agentlar yangi vositalarni koʻrishi uchun ularni qayta ulang.
- **Agent ishini qayta koʻrish.** Sessiyani qaytadan tomosha qiling: buyruqlar, sabablar, tasdiqlaringiz, fayl oʻzgarishlari va natijalar. Ulashish uchun bitta veb-sahifa qilib saqlang; server nomlari va IP manzillar, oʻzingiz oʻchirmasangiz, yashiriladi. Fayl oʻzgarishlari shu versiyadan boshlab yoziladi. [try:replay]

## 0.18.0 — 2026-12-29

### New

- **Oʻzingizga qulay tezkor tugmalar.** Sozlamalar → Tezkor tugmalar boʻlimida terminal va ilova tugmalarini, jumladan nusxalash va qoʻyishni oʻzgartirasiz. [try:shortcuts]
- **Terminaldan qidirish.** `Ctrl+F` chiqqan matndan qidiradi; katta-kichik harfni farqlash va regular ifodalar bor. Bu tugma endi serverga yetib bormaydi; vim yoki shellda kerak boʻlsa, Tezkor tugmalarda boshqasini tanlang.
- **Agent fayl yuklab olishi mumkin.** `download_file` bilan agent faylni serverdan Yuklanmalar papkangizga nusxalaydi. Har doim avval soʻraydi va mavjud faylni almashtirmaydi.
- **Eski fayl nusxalarini tozalash.** Host ustida oʻng tugmani bosib, “Eski fayl nusxalari…”ni tanlang: fayl oʻzgarishlaridan qolgan `.termly-bak` nusxalarini koʻrasiz va tanlaganlaringizni oʻchirasiz.

## 0.17.0 — 2026-12-28

### New

- **Maxfiy maʼlumotlar agentlardan yashiriladi.** Maxfiy kalitlar, tokenlar, URL ichidagi parollar va `DB_PASSWORD` kabi qiymatlar agent oʻqiydigan matnda va faollik jurnalida [REDACTED] boʻlib chiqadi. Termly har bir maxfiy maʼlumotni taniy olmaydi, shuning uchun agentga nimani oʻqitayotganingizga eʼtiborli boʻling.
- **Agentning fayldagi oʻzgarishini qaytarish.** AI faolligida oʻzgarishni ochib, “Oʻzgarishni qaytarish…”ni tanlang: Termly farqni koʻrsatadi va oldingi versiyani tiklaydi. Qaytarishning oʻzini ham qaytarsa boʻladi. [try:activity]
- **1 soatga yoki doim ruxsat.** Tasdiqlash yonidagi strelka aynan shu buyruqqa qayta soʻramasdan ishlashga ruxsat beradi. Xavfli buyruqlar, root buyruqlari va fayl oʻzgarishlari baribir har safar soʻraladi.
- **Butun rejani bir marta tasdiqlash.** Agent 10 tagacha qadamni birga yuborishi mumkin (`run_plan`). Har bir buyruq va fayl oʻzgarishini koʻrasiz, bir marta tasdiqlaysiz, Termly esa birinchi xato bergan qadamda toʻxtaydi. Agentlar yangi vositani koʻrishi uchun ularni qayta ulang.

### Improved

- Tanlagan ranglar sxemangiz endi faqat terminalni emas, butun ilovani boʻyaydi. [try:settings]

### Fixed

- Bitta faylga bir soniya ichida qilingan ikki oʻzgarish endi bitta zaxira nusxani boʻlishmaydi.

## 0.16.1 — 2026-12-25

### New

- **Muharrirda root sifatida saqlash.** Loginingiz faylni, masalan, /etc/nginx ichidagisini oʻzgartira olmasa, Termly uni sudo bilan saqlashni taklif qiladi. Faylning egasi va ruxsatlari oʻzgarmaydi. Sudo paroli host sozlamalaridan olinadi.

### Improved

- **Agentlar tunnellari oʻzi yopiladi.** Agent boshqa vaqt soʻramasa, 1 soatdan keyin, koʻpi bilan 8 soatda. Muddat tasdiqlash oynasida koʻrinadi.
- **Serverlaringizga yengilroq.** Agent papkada nima joy egallaganini qidirsa, qidiruv eng past ustuvorlikda ishlaydi va serverda `timeout` boʻlsa, 20 soniyada toʻxtaydi.

## 0.16.0 — 2026-12-25

### New

- **Port yoʻnaltirish.** Faqat serverning oʻziga koʻrinadigan xizmatga, masalan, MySQL yoki Redisʼga shu kompyuterdagi port orqali ulaning yoki server orqali SOCKS5 proksi oching. Hostda oʻng tugma → “Port yoʻnaltirish…”: bir marta saqlang va bir bosishda yoqing. Ulanish uzilsa, dastur portdan foydalanganda Termly qayta ulanadi. [try:ports]
- **AI agentlar uchun tunnellar.** Agent serverdagi xizmatga port ochishni soʻrashi mumkin (`open_tunnel`) va ishi tugagach uni yopadi. Bu har doim tasdigʻingizni talab qiladi, favqulodda oʻchirgich esa agentlar ochgan barcha tunnellarni yopadi. Tunnel ichidan nima oʻtayotganini Termly koʻrmaydi.
- ~/.ssh/configʼdagi `LocalForward` va `DynamicForward` yangi hostlar bilan birga import qilinadi.

## 0.15.1 — 2026-12-25

### Improved

- “Yangiliklar” sahifasi ham endi oʻzbekcha, barcha versiyalar uchun.

### Fixed

- Oʻzbekcha sanalar endi “2026 M12 25” emas, 25.12.2026 koʻrinishida chiqadi.

## 0.15.0 — 2026-12-25

### New

- **Termly oʻzbek tilida.** Sozlamalarda English yoki Oʻzbekchaʼni tanlang. Tarjima ilova, xato xabarlari, trey, bildirishnomalar va Telegram botni qamrab oladi, birinchi ishga tushishda esa tizim tiliga moslashadi. [try:settings]
- **Termlyʼni qoʻllab-quvvatlash.** Sarlavha qatoridagi yurakcha tugmasi Termlyʼni kim yaratganini koʻrsatadi; u yerdan GitHubʼda yulduzcha bosish, muammo yoki gʻoya yuborish mumkin. [try:support]

## 0.14.0 — 2026-12-25

### New

- **Fayllarni joyida tahrirlash.** Fayl menejerida matnli faylni ikki marta bosing (yoki `Enter`, yoki oʻng tugma va Tahrirlash): u serverda boʻlsa ham, shu kompyuterda boʻlsa ham tabda ochiladi. 20 ga yaqin til uchun sintaksis ranglari, `Ctrl+F` bilan qidirish va `Ctrl+S` bilan saqlash bor. 2 MB gacha boʻlgan UTF-8 matnlar uchun.
- **Bildirmasdan ustiga yozilmaydi.** Tahrirlayotganingizda fayl serverda oʻzgargan boʻlsa, Termly farqni koʻrsatadi va tanlovni sizga qoldiradi. Ulanish uzilsa, matningiz ochiq qoladi va keyingi saqlashda qayta ulanadi.
- Saqlanmagan oʻzgarishlar boʻlsa, Termly tabni yopish, chiqish yoki yangilashdan oldin soʻraydi.

### Improved

- Faylni ikki marta bosish endi uni narigi tomonga nusxalamaydi, balki ochadi. Nusxalash uchun torting yoki Serverga yuklash va Yuklab olishʼdan foydalaning.

## 0.13.0 — 2026-12-24

### New

- **Fayl menejeri (SFTP).** Host fayllarini shu kompyuter fayllari bilan yonma-yon koʻring: hostdagi papka tugmasi, oʻng tugma menyusi yoki `Ctrl+K` orqali. Nusxalash uchun fayl va papkalarni bir tomondan ikkinchisiga torting yoki Serverga yuklash va Yuklab olishʼdan foydalaning.
- **Kuzatib boriladigan uzatishlar.** Har bir nusxalash jarayoni va tezligi koʻrinadi, uni bekor qilish mumkin. Xato bergan yoki bekor qilingan yuklab olish chala fayl qoldirmaydi, Termly esa bir xil nomli narsani almashtirishdan oldin soʻraydi.
- Nomini oʻzgartirish (`F2`), oʻchirish (`Del`), yangi papka, yashirin fayllarni koʻrsatish yoki berkitish va qoʻlda yozsa boʻladigan yoʻl qatori. Termly qayta ishga tushganda fayl tablari tiklanadi.

## 0.12.0 — 2026-12-18

### New

- **Buyruq natijalari Telegramʼda.** Tasdiqlangan buyruq tugagach, tasdiqlash xabarida chiqish kodi, davomiyligi va natijasi koʻrinadi, qolgani uchun Batafsil tugmasi bor. [try:settings]
- **Telegram bot koʻproq narsa qiladi.** `/history` soʻnggi buyruqlarni natijalari bilan koʻrsatadi (toʻliq natija uchun raqamni bosing), `/failed` xato va rad etishlarni koʻrsatadi, `/find nginx` tarixdan qidiradi, `/pending` kutayotgan soʻrovlarni chat pastiga qaytaradi, `/stats` oxirgi 24 soatni sanaydi, `/hosts` hostlar va ularning ruxsatini koʻrsatadi, `/status` esa endi agentlar ruxsati va agentlarni ham koʻrsatadi. Hammasi `/help` roʻyxatida.
- **Soʻramasdan bajarilgan buyruqlardan xabardor boʻling.** Sozlamalarda yoki botdagi `/notify` bilan Oʻchiq, Xatolar yoki Hammasiʼni tanlang. Xatolar (standart tanlov) xato bergan, rad etilgan va noldan farqli kod bilan tugagan buyruqlarni qamraydi.
- **Telefondan favqulodda oʻchirish.** `/stop` tasdiqdan keyin agentlar ruxsatini oʻchiradi. U faqat oʻchira oladi; qayta yoqish Termlyʼning oʻzida.

## 0.11.0 — 2026-12-13

### New

- Telegram orqali tasdiqlashni yoqish va oʻchirish: Sozlamalardagi “Tasdiqlash soʻrovlarini Telegramʼga yuborish” tugmasidan foydalaning yoki botingizga `/off` va `/on` yuboring (`/status` holatini koʻrsatadi). Termly har holda oʻz oynasida ham soʻraydi.

## 0.10.1 — 2026-12-04

### Fixed

- macOS: menyu qatoridagi belgi endi rangli ilova belgisi emas, boshqa belgilar kabi oddiy bir rangli “t.” boʻldi va yorugʻ hamda qorongʻi rejimga moslashadi.

## 0.10.0 — 2026-12-04

### New

- **Telefondan tasdiqlash.** Sozlamalarda oʻzingizning Telegram botingizni ulang (@BotFatherʼda yarating, tokenini joylashtiring, soʻng unga bir martalik kodni yuboring). Shundan keyin tasdiqlash soʻrovlari Telegramʼga ham Tasdiqlash va Rad etish tugmalari bilan keladi, shuning uchun kompyuterdan uzoqda ham agentga davom etishga ruxsat bera olasiz. Faqat bogʻlangan chatingizga boʻysunadi, bot tokeni tizim kalitlar omborida turadi, xabarda esa soʻrovga javob berilgani yoki vaqti tugagani koʻrinadi. Soʻrov matni Telegram serverlari orqali oʻtadi. [try:settings]
- **Saqlangan parollar uchun Touch ID / Windows Hello.** Sozlamalarda “Saqlangan parollar uchun Touch ID (Windows Hello) talab qilish”ni yoqing: Termly saqlangan parol, kalit passphraseʼi yoki sudo parolini ishlatishdan oldin sizdan tasdiq soʻraydi. Bu terminallaringizga ham, AI agentlarga ham tegishli. Bitta tasdiq 15 daqiqa amal qiladi. [try:settings]

## 0.9.2 — 2026-12-04

### Fixed

- Uzun oynalar endi aylantiriladi. Sozlamalarning pasti kesilib, “Fonda ishlashda davom etish” koʻrinmay qolgan edi; “Agentni ulash” va “Snippetlar”da ham kichikroq oynalarda shu muammo bor edi. [try:settings]

## 0.9.1 — 2026-12-04

### Fixed

- macOS: Termly ishga tushganda endi Mac parolingizni soʻramaydi. Ilgari u qaysi hostlarda saqlangan parol borligini koʻrsatish uchungina Keychainʼni oʻqirdi; endi parolni faqat ulanayotganda oʻqiydi.
- macOS: ilova endi har bir relizda bir xil Termly sertifikati bilan imzolanadi, shuning uchun Keychain soʻroviga “Always Allow” deb javob bersangiz, yangilanishlar qayta soʻramaydi. 0.9.1 birinchi ishga tushganda oxirgi marta soʻraydi.
- macOS: matn maydonlari yozganingizni endi avtomatik tuzatmaydi va bosh harfga oʻzgartirmaydi (“root” “root”ligicha qoladi).

## 0.9.0 — 2026-12-03

### New

- **Fonda ishlashda davom etish.** Sozlamalarda “Fonda ishlashda davom etish”ni yoqsangiz, oyna yopilganda Termly tizim treyida (macOSʼda menyu qatorida) qoladi va AI agentlar serverlaringizga kira oladi. Oyna yashirin paytda tasdiqlash soʻrovlari tizim bildirishnomasi boʻlib keladi. Termlyʼni trey belgisidan oching yoki yoping.

## 0.8.2 — 2026-12-03

### Fixed

- `as_root` endi vositalar roʻyxati 0.8.0 dan oldingi agentlarda ham ishlaydi (ular uni “true” matni koʻrinishida yuboradi).

## 0.8.1 — 2026-12-03

### Fixed

- `sudo`ni oʻzi yozgan (va shu sababli “a password is required” javobini olgan) agentga endi oʻrniga `as_root` berish aytiladi; bu parametrni hali koʻrmasa, MCP sozlamalarida Termlyʼni qayta ulashingizni soʻraydi. 0.8.0 dan oldin ishga tushgan agentlar qayta ulanguncha eski vositalar roʻyxatini ishlatadi.

## 0.8.0 — 2026-12-03

### New

- **AI agentlar uchun root buyruqlari.** Oddiy foydalanuvchi sifatida kiradigan serverlaringizda agentlar endi root sifatida buyruq bajarishi, fayl oʻqishi, yozishi va yuklashi mumkin (`as_root`); Docker va xizmat vositalari ham sudo ishlatadi. Host sozlamalaridagi “Root buyruqlari (sudo)” Termlyʼga sudo parolni qayerdan olishini aytadi: parolsiz (NOPASSWD), login parolingiz yoki tizim kalitlar omborida saqlanadigan alohida sudo paroli. Agentlar parolni hech qachon koʻrmaydi, ular root sifatida qilmoqchi boʻlgan oʻzgarishlar esa “root sifatida” belgisi bilan har doim tasdigʻingizni kutadi. [try:new-host]

## 0.7.1 — 2026-12-02

### New

- **Yangiliklar.** Har bir versiyadagi oʻzgarishlar bitta sahifada. Holat qatoridagi versiyani bosing yoki buyruqlar palitrasida (`Ctrl+K`) “Yangiliklar”ni qidiring.

### Fixed

- **Server kaliti oʻzgargan.** Server qayta oʻrnatilgan boʻlsa, ogohlantirishda endi davom etish yoʻli bor: “Server qayta oʻrnatilgan…” → “Kalitni almashtirib ulanish” ikkinchi tasdiqdan keyin yangi kalitni yozib oladi. Termly uni oʻz faylida saqlaydi va ~/.ssh/known_hostsʼni hech qachon tahrirlamaydi. Faqat yana xato bera oladigan Qayta urinish tugmasi bu ogohlantirishdan olib tashlandi.

## 0.7.0 — 2026-12-02

### New

- **Boʻlingan panellar.** Bitta tabda 4 tagacha terminal: `Ctrl+Shift+D` oʻngga, `Ctrl+Shift+E` pastga boʻladi, `Ctrl+Shift+→` panellar orasida yuradi, `Ctrl+W` faol panelni yopadi. Boshqa serverni yoniga qoʻyish uchun hostda oʻng tugma → “Yonma-yon ochish”. [try:split]
- **Birdan yozish.** `Ctrl+Shift+B` yozganingizni tabdagi barcha panellarga yuboradi: bir ishni bir nechta serverda bajarish uchun. [try:broadcast]
- **Snippetlar.** Koʻp ishlatadigan buyruqlaringizni saqlang va `Ctrl+Shift+S` bilan faol panelda, tabning barcha panellarida yoki barcha ochiq terminallarda ishga tushiring. [try:snippets]
- **Avtomatik qayta ulanish.** Ulanish uzilsa, terminal tobora uzayadigan tanaffuslar bilan, tarmoq qaytganda esa darhol oʻzi qayta ulanadi. Uzilgan ulanish taxminan 45 soniyada aniqlanadi.
- **Sessiyani tiklash.** Termlyʼni ishga tushirganingizda ochiq turgan tab va panellar qaytadi. Ikkalasini ham Sozlamalarda oʻchirish mumkin. [try:settings]
- **Jump hostlar.** Bastion orqali ulaning: jump host sifatida boshqa saqlangan hostni tanlang (zanjir ham ishlaydi). ~/.ssh/configʼdagi `ProxyJump` import qilinadi. AI agentlar ham shu yoʻldan yuradi. [try:new-host]

## 0.6.2 — 2026-12-02

### Fixed

- `mode` berilgan `upload_file` endi macOS va BSD serverlarda ishlaydi (ularning chmod buyrugʻi `--` ajratgichini fayl nomi deb olardi).

## 0.6.1 — 2026-12-02

### Fixed

- Agent qoidalaridagi host va teg tanlagichi endi Termlyʼning oʻz roʻyxatini ishlatadi, shuning uchun qorongʻi rejimda oq boʻlib qolmaydi.

## 0.6.0 — 2026-12-02

### New

- **Har bir agentga alohida token.** Claude Code, Claude Desktop, Cursor va boshqalarni alohida agent qilib qoʻshing. Har biri tasdiqlash va faollik jurnalida oʻz nomi bilan koʻrinadi, uni alohida oʻchirish, yangi token berish yoki olib tashlash mumkin; oʻchirilsa, ayni damdagi ishi darhol toʻxtaydi. Mavjud sozlamangiz “Default” agenti sifatida ishlayveradi. [try:agents]
- **Oʻz qoidalaringiz.** Host, teg yoki hamma joy uchun: buyruq yoki yoʻl shabloni boʻyicha (`docker compose * restart`, `/etc/nginx/*`) doim soʻrash, ruxsat berish yoki rad etish. Taqiqlangan buyruqlar taqiqligicha, faqat oʻqish hostlari shundayligicha qoladi, ruxsat qoidalari esa zanjirlangan buyruqlarga hech qachon mos kelmaydi. [try:agents]
- **read_file.** Agentlar fayllarni qator raqamlari bilan, sahifalab oʻqiy oladi. Maxfiy maʼlumot boʻlishi mumkin boʻlgan fayllar (maxfiy kalitlar, .env, /etc/shadow, bulut kirish maʼlumotlari) va ularni oʻqiydigan buyruqlar tasdigʻingizni talab qiladi.
- **upload_file.** Agentlar oʻzlari yuborgan yoki kompyuteringizdagi fayllarni yuklay oladi (ikkinchisi doim soʻraydi). Yoʻq papkalar yaratiladi, mavjud fayllar zaxiralanadi va yuklangach SHA-256 tekshiriladi.

## 0.5.3 — 2026-12-02

### Fixed

- Birinchi ulanishdagi “Ishonish va ulanish” endi ~/.ssh/known_hostsʼda Termly oʻqiy olmaydigan qatorlar (xeshlangan, wildcard, @cert-authority yoki noodatiy kalit turlari) boʻlsa ham ishlaydi; ilgari soʻrov qayta-qayta chiqardi.
- Host kalitini tekshirish boshqa sababdan oʻtmasa, Termly endi soʻrovni takrorlamay, sababini koʻrsatadi.

## 0.5.2 — 2026-12-02

### Fixed

- Hostlarni papkalar orasida tortish endi Windowsʼda ishlaydi (oyna tortish hodisalarini ushlab qolmaydi).
- Oʻrnatuvchi endi Windowsʼga keshlangan belgilarni yangilashni aytadi, shuning uchun yangilanishdan keyin vazifalar panelida va Start menyusida yangi Termly logotipi koʻrinadi.
- Relizlar faqat barcha platformalar yuklangandan keyin chiqadi, shuning uchun reliz hali yigʻilayotganda macOS “None of the fallback platforms were found” xatosini koʻrmaydi.

## 0.5.1 — 2026-12-02

### Fixed

- Windowsʼdagi “Could not listen on 127.0.0.1:47821” xatosi: Termly endi bitta nusxada ishlaydi (qayta ochilsa, mavjud oyna oldinga chiqadi), yopilayotgan nusxa portni boʻshatishini kutadi, port boshqa dasturda boʻlsa, boʻsh portga oʻtib, agent sozlamasini qayta nusxalashni aytadi.

## 0.5.0 — 2026-12-02

### New

- **Papkalar.** Hostlar roʻyxatida papka yarating, nomini oʻzgartiring va olib tashlang, hostlarni ular orasida torting yoki oʻng tugma menyusidagi “Papkaga koʻchirish”dan foydalaning. Host oynasida “Papka” maydoni va hostni toʻgʻridan-toʻgʻri papkaga qoʻshadigan + tugmasi bor.
- **Hostlarda oʻng tugma menyusi.** Terminal ochish, tekshirish, tahrirlash, koʻchirish yoki oʻchirish.

### Improved

- Yangi logotip: miltillovchi kursorli kichik “t” harfi.
- Agentlar har bir hostning papkasini koʻradi, shuning uchun “Productionʼdagi har bir serverni tekshir” deyishingiz mumkin.

## 0.4.0 — 2026-12-02

### New

- **AI agentlar (MCP).** Agentlar Termly orqali serverlaringizda ishlay oladi. “Agentni ulash” Claude Code, Claude Desktop va Cursorʼni bir bosishda sozlaydi; agentlar faqat host aliaslarini koʻradi, manzil, kalit yoki parollarni hech qachon koʻrmaydi. [try:agents]
- **Oʻqish vositalari.** Tizim umumiy holati, disk bandligi, jarayonlar, xizmatlar, loglar, tarmoq, HTTP vaqtini tekshirish, Docker konteynerlar va loglar.
- **Oʻzgartirish vositalari.** Buyruq ishga tushirish, faylga yozish, xizmat yoki konteynerni qayta ishga tushirish.
- **Tasdiqlash.** Agent aytgan sabab koʻrsatilgan oyna: buyruqni bajarilishidan oldin tahrirlang yoki fayl yozilishidan oldin farqini koʻring (eski fayl zaxiralanadi). Xavfli buyruqlar hatto “avto” hostlarda ham doim soʻraydi; halokatlilari rad etiladi.
- **AI faolligi paneli.** `Ctrl+Shift+A` bilan ochiladi: qidiruv, saqlanib qoladigan audit jurnali va hammasini birdan toʻxtatadigan favqulodda oʻchirgich bor. [try:activity]
- **Buyruqlar palitrasi va tezkor tugmalar.** `Ctrl+K` palitra, `Ctrl+W` tabni yopish, `Ctrl+T` terminalni tez ochish, `Ctrl+Tab` / `Ctrl+1` tab almashtirish, `Ctrl+,` sozlamalar, `Ctrl+=` / `Ctrl+-` shrift oʻlchami, `Ctrl+Shift+C` / `Ctrl+Shift+V` nusxalash va qoʻyish, matn belgilangan boʻlsa `Ctrl+C` nusxalaydi. [try:palette]

## 0.2.3 — 2026-12-02

### New

- **Ranglar sxemalari.** Sozlamalarda (oʻng yuqoridagi tishli gʻildirak) birini tanlang: Ilovaga mos, Termly Dark/Light, Tokyo Night, Catppuccin Mocha, One Dark, Dracula, Nord, GitHub Light, Solarized Light. [try:settings]
- Shrift oʻlchami va kursor turi (chiziq, blok, tagchiziq) sozlanadi va ochiq tablarga darhol qoʻllanadi.

### Improved

- Terminalning yangi ranglari: Termlyʼga moslangan toʻliq 16 rangli palitra, `ls`, git va promptlar qorongʻi va yorugʻ mavzularda aniq koʻrinadi.

## 0.2.2 — 2026-12-02

### Improved

- Tezroq terminal: bosilgan tugmalar TCP toʻplashi (Nagle) sababli ushlanib qolmay, darhol yuboriladi, SSH orqali yozish oddiy terminaldagidek seziladi.
- Tez yozilgan va qoʻyilgan matn tartibi aniq saqlanadi.

## 0.2.1 — 2026-12-02

### Improved

- Yangilanish xabari endi oʻzi chiqadi: Termly ishga tushganda, har 30 daqiqada va oynaga qaytganingizda tekshiradi.
- “Keyinroq” yangilanishni butunlay oʻtkazib yubormay, 12 soatga yashiradi.

## 0.2.0 — 2026-12-02

### New

- **SSH terminallar.** Hostni (yoki terminal belgisini) ikki marta bosing: tabda interaktiv shell ochiladi, oʻlchami oʻzgaradi va qayta ulana oladi.
- Maxfiy kalit faylini tanlash uchun “Tanlash…” tugmasi, jumladan \\wsl.localhost ichidagi kalitlar uchun ham.

### Improved

- Windowsʼda kalitlar rad etilsa, faqat WSLʼda (distributiv ichidagi ~/.ssh) turgan kalitlar avtomatik sinab koʻriladi.

## 0.1.2 — 2026-12-02

### New

- **Ulanishni tekshirish.** Istalgan hostni tahrirlash oynasidan yoki roʻyxatdan tekshiring: kechikish, kirish usuli va server OSʼi koʻrinadi.
- Server kalitlari ~/.ssh/known_hosts boʻyicha tekshiriladi; yangi serverlar tasdiqlashingiz uchun fingerprintini koʻrsatadi, oʻzgargan kalitlar bloklanadi.

### Improved

- “Agent / standart” kirishi endi ssh kabi ishlaydi: avval ssh-agent yoki Pageant, keyin ~/.ssh/id_ed25519, id_ecdsa, id_rsa.

## 0.1.1 — 2026-12-02

### New

- **Hostlar.** Serverlarni qoʻshing, tahrirlang va oʻchiring; parol va kalit passphraseʼlari tizim kalitlar omborida saqlanadi. [try:new-host]
- ~/.ssh/configʼdagi hostlarni bir bosishda import qilish. [try:import]
- Har bir host uchun AI agentlar ruxsati darajasi: faqat oʻqish, soʻrash yoki avto.
- Avtomatik yangilanish: Termly GitHub Releasesʼni tekshiradi va yangi versiyalarni bir bosishda oʻrnatadi.

## 0.1.0 — 2026-12-01

### New

- Birinchi ishlab chiqish buildi.
