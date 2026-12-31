/**
 * Uzbek texts by their English original. A key missing here is a type error
 * where it is used. `{name}` placeholders must appear in both.
 */
export const uz = {
  // Common
  Cancel: "Bekor qilish",
  Close: "Yopish",
  Copy: "Nusxalash",
  "Could not copy": "Nusxalab boʻlmadi",
  Delete: "Oʻchirish",
  "Delete…": "Oʻchirish…",
  "Delete {name}?": "{name} oʻchirilsinmi?",
  "Delete {name}": "{name}: oʻchirish",
  Edit: "Tahrirlash",
  "Edit…": "Tahrirlash…",
  "Edit {name}": "{name}: tahrirlash",
  Open: "Ochish",
  Refresh: "Yangilash",
  Remove: "Olib tashlash",
  "Remove {name}?": "{name} olib tashlansinmi?",
  Rename: "Nomini oʻzgartirish",
  "Rename…": "Nomini oʻzgartirish…",
  "Rename {name}": "{name}: nomini oʻzgartirish",
  Create: "Yaratish",
  Save: "Saqlash",
  Settings: "Sozlamalar",
  "{n} items": "{n} ta element",
  "{n} item": "{n} ta element",
  "This computer": "Shu kompyuter",
  "this computer": "shu kompyuter",
  Language: "Til",

  // App, version, updates
  "Could not load hosts": "Hostlarni yuklab boʻlmadi",
  "Termly updated to {version}": "Termly {version} versiyasiga yangilandi",
  "What's new": "Yangiliklar",
  "What's new in {version}": "{version} yangiliklari",
  "Updates are available in the desktop app.":
    "Yangilanishlar desktop ilovada ishlaydi.",
  "Could not check for updates": "Yangilanishni tekshirib boʻlmadi",
  "Termly {version} is the latest version":
    "Termly {version} — eng soʻnggi versiya",
  "Termly {version} is available": "Termly {version} chiqdi",
  "You have {version}.": "Sizda {version}.",
  "Update now": "Hozir yangilash",
  Later: "Keyinroq",
  "Discard and update": "Saqlamasdan yangilash",
  "Downloading Termly {version}…": "Termly {version} yuklanmoqda…",
  "Installing… Termly will restart":
    "Oʻrnatilmoqda… Termly qayta ishga tushadi",
  "Update failed": "Yangilab boʻlmadi",
  "Check for updates": "Yangilanishni tekshirish",

  // Shortcuts
  "Double-click": "Ikki marta bosish",
  "Open a terminal on a host": "Hostda terminal ochish",
  "Search hosts and actions": "Host va amallarni qidirish",
  "Quick-open a terminal": "Terminalni tez ochish",
  "Close pane or tab": "Panel yoki tabni yopish",
  "Next pane": "Keyingi panel",
  "Previous pane": "Oldingi panel",
  "Broadcast to all panes": "Barcha panellarga birdan yozish",
  "Run a snippet": "Snippet ishga tushirish",
  "Save the open file": "Ochiq faylni saqlash",
  "Next tab": "Keyingi tab",
  "Previous tab": "Oldingi tab",
  "Go to tab": "Tabga oʻtish",
  "New host": "Yangi host",
  "AI activity panel": "AI faolligi paneli",
  Paste: "Qoʻyish",
  Terminal: "Terminal",
  App: "Ilova",
  "Find in terminal": "Terminaldan qidirish",
  "Larger font": "Shriftni kattalashtirish",
  "Smaller font": "Shriftni kichraytirish",
  "Default font size": "Odatiy shrift oʻlchami",
  "Customize shortcuts": "Tezkor tugmalarni sozlash",
  "Customize…": "Sozlash…",
  "keys hotkeys copy paste": "tugma klavish nusxalash qoʻyish",
  "Choose your own keys for the terminal and the app, such as copy and paste.":
    "Terminal va ilova uchun oʻzingizga qulay tugmalarni tanlang, masalan nusxalash va qoʻyish.",
  "Click + and press the keys you want. An action can have several. Changes apply right away.":
    "+ ni bosing va kerakli tugmalarni bosing. Bitta amalda bir nechtasi boʻlishi mumkin. Oʻzgarish darhol ishlaydi.",
  "Press the new keys… Esc cancels.":
    "Yangi tugmalarni bosing… Esc bekor qiladi.",
  "Add Ctrl or Alt, or use F1–F12. Esc cancels.":
    "Ctrl yoki Alt qoʻshing yoki F1–F12 dan foydalaning. Esc bekor qiladi.",
  "Remove {keys}": "{keys} ni olib tashlash",
  "no keys": "tugma yoʻq",
  "Add keys": "Tugma qoʻshish",
  "Add keys for {action}": "Tugma qoʻshish: {action}",
  "Default keys for {action}": "Odatiy tugmalar: {action}",
  "Back to default": "Odatiyga qaytarish",
  "{keys} is used for “{action}”.": "{keys} band: “{action}”.",
  "Use it here": "Shu yerga olish",
  "Ctrl C copies only while text is selected; otherwise it stops the running program, as always. Keys you use here no longer reach the server: with Ctrl V for paste, for example, vim does not see it.":
    "Ctrl C faqat matn belgilanganda nusxalaydi; aks holda odatdagidek ishlab turgan dasturni toʻxtatadi. Bu yerdagi tugmalar serverga yetib bormaydi: masalan, qoʻyish uchun Ctrl V tanlansa, uni vim koʻrmaydi.",
  "Ctrl 1…9 goes to a tab, unless you use those keys here.":
    "Bu yerda band qilinmagan boʻlsa, Ctrl 1…9 tabga oʻtkazadi.",
  "Reset all": "Hammasini tiklash",

  // Terminal search
  "Bad pattern": "Ifoda notoʻgʻri",
  "No matches": "Topilmadi",
  "Match case": "Katta-kichik harfni farqlash",
  "Regular expression": "Regular ifoda",
  "Older match (Enter)": "Eskiroq moslik (Enter)",
  "Newer match (Shift Enter)": "Yangiroq moslik (Shift Enter)",

  // Old file copies
  "Old file copies": "Eski fayl nusxalari",
  "Old file copies…": "Eski fayl nusxalari…",
  "Termly keeps a .termly-bak copy each time an agent changes a file or you undo a change. Copies stay on the server until you delete them and may hold old passwords.":
    "Agent faylni oʻzgartirganda yoki siz oʻzgarishni qaytarganda Termly .termly-bak nusxasini qoldiradi. Nusxalar oʻzingiz oʻchirmaguningizcha serverda turadi va ularda eski parollar boʻlishi mumkin.",
  "Searching the server. This can take a minute…":
    "Serverdan qidirilmoqda. Bu bir daqiqacha davom etishi mumkin…",
  "The search was cut short; there may be more copies.":
    "Qidiruv oxirigacha bormadi; yana nusxalar boʻlishi mumkin.",
  "Searched without root: copies in folders your login cannot open are missing.":
    "Qidiruv root huquqisiz bajarildi: loginingiz ocha olmaydigan papkalardagi nusxalar roʻyxatda yoʻq.",
  "No copies found.": "Nusxa topilmadi.",
  "Select:": "Tanlash:",
  "Older than {n} days": "{n} kundan eski",
  None: "Hech biri",
  "{n} selected, {size}": "{n} ta tanlandi, {size}",
  "Delete {n} copies on {host}?":
    "{host} hostidagi {n} ta nusxa oʻchirilsinmi?",
  "This cannot be undone, and the file changes they belong to can no longer be undone either.":
    "Buni ortga qaytarib boʻlmaydi. Shu nusxalarga tegishli fayl oʻzgarishlarini ham endi qaytarib boʻlmaydi.",
  "{n} copies deleted": "{n} ta nusxa oʻchirildi",

  // Title bar, status bar, tabs
  "Search hosts and actions…": "Host va amallarni qidirish…",
  "Light theme": "Yorugʻ mavzu",
  "Dark theme": "Qorongʻi mavzu",
  "No hosts": "Host yoʻq",
  "{n} host(s)": "{n} ta host",
  "{n} active": "{n} ta faol",
  Activity: "Faollik",
  "Agents connect to {url}": "Agentlar shu yerga ulanadi: {url}",
  "Connect an AI agent": "AI agentni ulash",
  "MCP on": "MCP yoqiq",
  "MCP off": "MCP oʻchiq",
  "Not saved": "Saqlanmagan",
  "Broadcast on": "Birdan yozish yoqiq",
  "Close {name}": "{name}: yopish",
  Welcome: "Boshlash",
  "{name} · Files": "{name} · Fayllar",

  // Import
  "{n} already in the list": "{n} tasi roʻyxatda bor",
  "{n} could not be read": "{n} tasini oʻqib boʻlmadi",
  "Imported {n} host(s)": "{n} ta host import qilindi",
  "No new hosts in {path}": "Yangi host yoʻq: {path}",
  "Import failed": "Import qilib boʻlmadi",

  // Snippets
  "No connected terminal to send it to": "Yuborish uchun ulangan terminal yoʻq",
  "Open a terminal first.": "Avval terminal oching.",
  'Sent "{name}" to {n} terminals': "“{name}” {n} ta terminalga yuborildi",
  Snippets: "Snippetlar",
  "Commands you run often. Send one to the focused terminal with {keys}, or to every pane or every open terminal at once.":
    "Koʻp ishlatadigan buyruqlaringiz. {keys} bilan faol terminalga yoki birdaniga barcha panel yoki ochiq terminallarga yuboring.",
  "Commands you run often. Send one to the focused terminal, or to every pane or every open terminal at once.":
    "Koʻp ishlatadigan buyruqlaringiz. Birini faol terminalga yoki birdan barcha panel yoki ochiq terminallarga yuboring.",
  "(no Enter)": "(Enterʼsiz)",
  "Run in the focused terminal": "Faol terminalda ishga tushirish",
  Run: "Ishga tushirish",
  "Run in every pane of this tab": "Shu tabning barcha panellarida",
  "Run {name} in every pane": "{name}: barcha panellarda ishga tushirish",
  "Run in every open terminal": "Barcha ochiq terminallarda",
  "Run {name} in every open terminal":
    "{name}: barcha ochiq terminallarda ishga tushirish",
  "No snippets yet. Add one below, e.g. {example}.":
    "Hali snippet yoʻq. Quyida qoʻshing, masalan {example}.",
  "Edit snippet": "Snippetni tahrirlash",
  "New snippet": "Yangi snippet",
  "Name, e.g. Tail nginx errors": "Nomi, masalan Nginx xatolari",
  "Press Enter after typing it": "Yozgandan keyin Enter bosilsin",
  "Add snippet": "Snippet qoʻshish",

  // Folders
  "Could not move the host": "Hostni koʻchirib boʻlmadi",
  "Folder name": "Papka nomi",
  "New folder": "Yangi papka",
  "New folder…": "Yangi papka…",
  'Rename folder "{name}"': "“{name}” papkasi nomini oʻzgartirish",
  'Remove folder "{name}"?': "“{name}” papkasi olib tashlansinmi?",
  "Its {n} host(s) move to the top level. Nothing is deleted.":
    "Undagi {n} ta host yuqori darajaga koʻchadi. Hech narsa oʻchmaydi.",
  "Remove folder": "Papkani olib tashlash",

  // Unsaved changes
  "Discard unsaved changes?": "Saqlanmagan oʻzgarishlardan voz kechilsinmi?",
  "Not saved yet: {names}.": "Hali saqlanmagan: {names}.",
  "Close {name} without saving?": "{name} saqlanmasdan yopilsinmi?",
  "Your changes to this file will be lost.":
    "Bu fayldagi oʻzgarishlaringiz yoʻqoladi.",
  "Discard changes": "Oʻzgarishlardan voz kechish",
  "Discard and quit": "Saqlamasdan chiqish",

  // Agent tools
  "System overview": "Tizim umumiy holati",
  "Disk usage": "Disk bandligi",
  Processes: "Jarayonlar",
  "Service status": "Xizmat holati",
  "Read logs": "Loglarni oʻqish",
  Network: "Tarmoq",
  "HTTP check": "HTTP tekshiruv",
  "Docker containers": "Docker konteynerlar",
  "Docker logs": "Docker loglari",
  "Read file": "Faylni oʻqish",
  "Run command": "Buyruq ishga tushirish",
  "Run a plan": "Reja bajarish",
  "Write file": "Faylga yozish",
  "Upload file": "Fayl yuklash",
  "Download file": "Faylni yuklab olish",
  "Delete old copies": "Eski nusxalarni oʻchirish",
  "This copies the whole file to your computer, with any secrets in it. An agent that can read files here can read it too.":
    "Fayl ichidagi maxfiy maʼlumotlari bilan birga toʻliq kompyuteringizga nusxalanadi. Shu kompyuterdagi fayllarni oʻqiy oladigan agent uni ham oʻqiy oladi.",
  "Restart service": "Xizmatni qayta ishga tushirish",
  "Restart container": "Konteynerni qayta ishga tushirish",

  // Settings
  "Appearance and app behaviour. Changes apply right away.":
    "Koʻrinish va ilova ishlashi. Oʻzgarishlar darhol kuchga kiradi.",
  "Color scheme": "Ranglar sxemasi",
  "Colors the whole app. The sun / moon button switches between the light and the dark scheme you picked last.":
    "Butun ilovani boʻyaydi. Quyosh / oy tugmasi siz oxirgi tanlagan yorugʻ va qorongʻi sxema orasida almashtiradi.",
  "Font size": "Shrift oʻlchami",
  Smaller: "Kichikroq",
  Larger: "Kattaroq",
  Cursor: "Kursor",
  Bar: "Chiziq",
  Block: "Blok",
  Underline: "Tagchiziq",
  "Reconnect automatically": "Avtomatik qayta ulanish",
  "When a connection drops, try again with growing pauses until it is back.":
    "Ulanish uzilsa, tiklanguncha tobora uzayadigan tanaffuslar bilan qayta urinadi.",
  "Restore tabs on start": "Ishga tushganda tablarni tiklash",
  "Reopen the tabs and split panes you had open last time.":
    "Oxirgi marta ochiq turgan tab va panellar qayta ochiladi.",
  "Keep running in the background": "Fonda ishlashda davom etish",
  "Closing the window leaves Termly in the system tray (menu bar on macOS), so AI agents can still reach your servers. Approvals arrive as notifications. Quit from the tray icon.":
    "Oyna yopilsa, Termly tizim treyida (macOSʼda menyu qatorida) qoladi va AI agentlar serverlaringizga kira oladi. Tasdiqlash soʻrovlari bildirishnoma boʻlib keladi. Chiqish — trey belgisi orqali.",
  "Require {method} for saved passwords":
    "Saqlangan parollar uchun {method} talab qilish",
  "Before Termly uses a saved password, key passphrase or sudo password, {method} confirms it is you. One confirmation lasts 15 minutes.":
    "Termly saqlangan parol, kalit passphraseʼi yoki sudo parolini ishlatishidan oldin {method} sizligingizni tasdiqlaydi. Bitta tasdiq 15 daqiqa amal qiladi.",

  // Telegram
  Off: "Oʻchiq",
  On: "Yoqiq",
  Failures: "Xatolar",
  All: "Hammasi",
  "Approve from your phone (Telegram)": "Telefondan tasdiqlash (Telegram)",
  "Approval requests also go to your own Telegram bot, with Approve and Deny buttons, and each approved command's result follows. Send /help to the bot for history, failures, daily numbers and the kill switch. Commands and their output pass through Telegram's servers.":
    "Tasdiqlash soʻrovlari oʻzingizning Telegram botingizga ham Tasdiqlash va Rad etish tugmalari bilan boradi, tasdiqlangan har bir buyruq natijasi ham keladi. Tarix, xatolar, kunlik raqamlar va favqulodda oʻchirgich uchun botga /help yuboring. Buyruqlar va ularning natijasi Telegram serverlari orqali oʻtadi.",
  "In Telegram, open {bot}, send {command} and pick a name.":
    "Telegramʼda {bot}ʼni oching, {command} yuboring va nom tanlang.",
  "Paste the token it gives you here.":
    "U bergan tokenni shu yerga joylashtiring.",
  Connect: "Ulash",
  "Open {bot} in Telegram and send this message. The code works for 10 minutes.":
    "Telegramʼda {bot}ʼni oching va shu xabarni yuboring. Kod 10 daqiqa ishlaydi.",
  "Use another bot": "Boshqa bot ishlatish",
  "Send approval requests to Telegram":
    "Tasdiqlash soʻrovlarini Telegramʼga yuborish",
  "Termly always asks in its window too. You can also send /on or /off to @{bot}.":
    "Termly har doim oʻz oynasida ham soʻraydi. @{bot} botiga /on yoki /off yuborsangiz ham boʻladi.",
  "Also message me about commands that ran without asking:":
    "Soʻramasdan bajarilgan buyruqlar haqida ham xabar berish:",
  "Linked to {user} through {bot}": "{user} {bot} orqali bogʻlangan",
  "your chat": "Chatingiz",
  "Sent. Check Telegram.": "Yuborildi. Telegramʼni tekshiring.",
  "Send a test": "Sinov xabari yuborish",
  Disconnect: "Uzish",

  // Connection test
  "Connecting…": "Ulanmoqda…",
  "Connected in {ms} ms": "{ms} ms ichida ulandi",
  "via {method}": "usul: {method}",
  "First connection to jump host {name}":
    "{name} jump hostiga birinchi ulanish",
  "First connection to this server": "Bu serverga birinchi ulanish",
  "Check that this {algorithm} fingerprint matches the server before trusting it.":
    "Ishonch bildirishdan oldin bu {algorithm} fingerprint serverniki bilan mosligini tekshiring.",
  "Trust and connect": "Ishonish va ulanish",
  "Server refused the login": "Server kirishni rad etdi",
  "Could not connect": "Ulanib boʻlmadi",
  "Key of jump host {name} has changed":
    "{name} jump hostining kaliti oʻzgargan",
  "Server key has changed": "Server kaliti oʻzgargan",
  "The server presents a different key than the one recorded. This can mean someone is intercepting the connection, so Termly did not connect. It is expected only after the server was reinstalled or its SSH keys were regenerated.":
    "Server yozib olinganidan boshqa kalit koʻrsatyapti. Kimdir ulanishni ushlab turgan boʻlishi mumkin, shuning uchun Termly ulanmadi. Bu faqat server qayta oʻrnatilgan yoki SSH kalitlari qayta yaratilgan boʻlsa normal holat.",
  "Replace the key only if you know why it changed. If you can, compare the fingerprint above with the server's own ({command} on its host key). Termly records the new key in its own file; your ~/.ssh/known_hosts is not changed.":
    "Kalitni faqat nega oʻzgarganini bilsangiz almashtiring. Iloji boʻlsa, yuqoridagi fingerprintni serverning oʻzidagisi bilan solishtiring (host kalitida {command}). Termly yangi kalitni oʻz fayliga yozadi; ~/.ssh/known_hosts faylingiz oʻzgarmaydi.",
  "Replace key and connect": "Kalitni almashtirib ulanish",
  "The server was reinstalled…": "Server qayta oʻrnatilgan…",

  // AI activity
  Agent: "Agent",
  Reason: "Sabab",
  "Decided by": "Kim hal qildi",
  "(command edited)": "(buyruq tahrirlangan)",
  policy: "siyosat",
  user: "siz",
  timeout: "vaqt tugadi",
  "kill switch": "favqulodda oʻchirgich",
  Exit: "Chiqish kodi",
  Took: "Davomiyligi",
  "AI activity": "AI faolligi",
  "Kill switch: turn agent access off and cancel everything":
    "Favqulodda oʻchirgich: agentlar ruxsatini oʻchirib, hammasini bekor qiladi",
  "All agent access stopped": "Agentlarning barcha ruxsati toʻxtatildi",
  "Stop all": "Hammasini toʻxtatish",
  "Search tool, host, command…": "Vosita, host, buyruqni qidirish…",
  "Nothing matches.": "Mos keladigani yoʻq.",
  "No agent activity yet.": "Hali agent faolligi yoʻq.",
  "Connect an agent": "Agentni ulash",

  // Rules
  "Always ask": "Soʻrash",
  Allow: "Ruxsat",
  Deny: "Rad etish",
  "All hosts": "Barcha hostlar",
  "Removed host": "Olib tashlangan host",
  "Could not save the rule": "Qoidani saqlab boʻlmadi",
  "A rule matches an agent's command, or the file path for file tools. {star} matches any text. The most specific rule wins (host, then tag, then all hosts). Blocked commands stay blocked, read-only hosts stay read-only, and an allow rule never covers chained commands such as {example}.":
    "Qoida agent buyrugʻiga, fayl vositalarida esa fayl yoʻliga solishtiriladi. {star} istalgan matnga mos keladi. Eng aniq qoida ustun (host, keyin teg, keyin barcha hostlar). Taqiqlangan buyruqlar taqiqligicha, faqat oʻqish hostlari shundayligicha qoladi, ruxsat qoidasi esa {example} kabi zanjirlangan buyruqlarga hech qachon taalluqli emas.",
  "Remove rule": "Qoidani olib tashlash",
  exact: "aynan",
  "Only this exact command. Risky commands still ask.":
    "Faqat aynan shu buyruq. Xavfli buyruqlar baribir soʻraladi.",
  "Allowed for a while": "Vaqtincha ruxsat",
  "{agent}, until {time}": "{agent}, {time} gacha",
  "Take back": "Bekor qilish",
  "No rules yet. Each host's access level decides.":
    "Hali qoida yoʻq. Har bir hostning kirish darajasi hal qiladi.",
  "New rule": "Yangi qoida",
  "Where the rule applies": "Qoida qayerda amal qiladi",
  Tags: "Teglar",
  Hosts: "Hostlar",
  "Add rule": "Qoida qoʻshish",
  "Asks you first, even on auto hosts and for read-only tools.":
    "Avval sizdan soʻraydi, hatto avto hostlarda va faqat oʻqiydigan vositalarda ham.",
  "Runs without asking, even if Termly would flag it as risky. Keep the pattern narrow.":
    "Termly xavfli deb belgilasa ham, soʻramasdan bajariladi. Shablonni tor tuting.",
  "The agent is refused and told not to work around it.":
    "Agentga rad javobi beriladi va aylanib oʻtmaslik aytiladi.",

  // Approval
  "{agent} wants to {tool}": "{agent} ruxsat soʻrayapti: {tool}",
  "Runs through sudo": "sudo orqali bajariladi",
  "as root": "root sifatida",
  "+{n} waiting": "yana {n} ta kutmoqda",
  "Nothing runs until you approve. You can deny and tell the agent what to do instead.":
    "Siz tasdiqlamaguningizcha hech narsa bajarilmaydi. Rad etib, agentga oʻrniga nima qilishni aytishingiz mumkin.",
  "Flagged as risky: {risk}": "Xavfli deb belgilandi: {risk}",
  "Agent's reason": "Agent aytgan sabab",
  "No reason given.": "Sababi aytilmagan.",
  "File to read": "Oʻqiladigan fayl",
  "Its content goes to the agent and the AI provider behind it. Values that look like secrets are hidden, but Termly may miss some.":
    "Uning mazmuni agentga va uning ortidagi AI provayderga boradi. Maxfiy koʻringan qiymatlar yashiriladi, lekin Termly baʼzilarini oʻtkazib yuborishi mumkin.",
  "{n} steps, one after another": "{n} ta qadam, ketma-ket",
  "Approving runs all of them without asking again. Termly stops at the first step that fails; earlier steps stay in effect.":
    "Tasdiqlasangiz, hammasi qayta soʻralmasdan bajariladi. Termly birinchi xato bergan qadamda toʻxtaydi; undan oldingi qadamlar oʻz kuchida qoladi.",
  "More ways to approve": "Tasdiqlashning boshqa usullari",
  "This exact command on {host}": "Aynan shu buyruq, {host}",
  "Allow for 1 hour, this agent": "1 soatga ruxsat, shu agentga",
  "Always allow, all agents": "Doim ruxsat, barcha agentlarga",
  "{agent} may run this on {host} for 1 hour":
    "{agent} buni {host} hostida 1 soat davomida bajara oladi",
  "Agents may always run this on {host}":
    "Agentlar buni {host} hostida doim bajara oladi",
  "Take it back in AI agents → Rules.":
    "AI agentlar → Qoidalar boʻlimida bekor qilish mumkin.",

  // Undo
  Undo: "Oʻzgarishni qaytarish",
  "Undo…": "Oʻzgarishni qaytarish…",
  "Undo this change?": "Bu oʻzgarish qaytarilsinmi?",
  "Reading both versions…": "Ikkala versiya oʻqilmoqda…",
  "The file is already as it was before this change.":
    "Fayl allaqachon shu oʻzgarishdan oldingi holatda.",
  "The file changed again after this. Undoing drops those changes too.":
    "Fayl bundan keyin yana oʻzgargan. Qaytarsangiz, oʻsha oʻzgarishlar ham yoʻqoladi.",
  "This is what undoing changes:": "Qaytarish faylda nimani oʻzgartiradi:",
  "The file did not exist before. Undoing deletes it.":
    "Bu fayl oldin yoʻq edi. Qaytarish uni oʻchiradi.",
  "Binary file: {now} now, {before} before.":
    "Binar fayl: hozir {now}, oldin {before}.",
  "The current version is kept as a .termly-bak copy, so you can undo this too.":
    "Hozirgi versiya .termly-bak nusxasi sifatida saqlanadi, buni ham qaytarish mumkin.",
  Restore: "Tiklash",
  "Delete the file": "Faylni oʻchirish",
  "Change undone": "Oʻzgarish qaytarildi",
  You: "Siz",
  "Hidden secrets": "Yashirilgan maxfiy qiymatlar",
  "New file {path}": "Yangi fayl {path}",
  "Changes to {path}": "{path} oʻzgarishlari",
  "The current file is kept as a .termly-bak copy next to it.":
    "Joriy fayl yonida .termly-bak nusxasi boʻlib saqlanadi.",
  Command: "Buyruq",
  "Edited — your version will run":
    "Tahrirlandi — sizning variantingiz bajariladi",
  Editable: "Tahrirlash mumkin",
  "{esc} deny · {enter} approve": "{esc} rad etish · {enter} tasdiqlash",
  "Run my version": "Mening variantimni bajarish",
  Approve: "Tasdiqlash",
  From: "Qayerdan",
  "Content sent by the agent": "Agent yuborgan mazmun",
  To: "Qayerga",
  Size: "Hajmi",
  "mode {mode}": "ruxsatlar {mode}",
  "This copies a file from your computer to the server. Check that it holds nothing you want to keep private.":
    "Bu kompyuteringizdagi faylni serverga nusxalaydi. Ichida maxfiy qolishi kerak boʻlgan narsa yoʻqligini tekshiring.",
  "An existing file is kept as a .termly-bak copy next to it.":
    "Mavjud fayl yonida .termly-bak nusxasi boʻlib saqlanadi.",
  "{n} unchanged lines": "{n} ta oʻzgarmagan qator",
  "The current file could not be read in full; the diff may be incomplete.":
    "Joriy faylni toʻliq oʻqib boʻlmadi; diff toʻliq boʻlmasligi mumkin.",

  // Command palette
  "Command palette": "Buyruqlar palitrasi",
  Actions: "Amallar",
  "Split right": "Oʻngga boʻlish",
  "Split down": "Pastga boʻlish",
  "Browse files on this host": "Shu host fayllarini koʻrish",
  "sftp upload download": "sftp yuklash yuklab olish",
  "Toggle broadcast to all panes":
    "Barcha panellarga birdan yozishni yoqish/oʻchirish",
  "Manage snippets": "Snippetlarni boshqarish",
  "Import SSH config": "SSH configʼni import qilish",
  "Show AI activity": "AI faolligini koʻrsatish",
  "Toggle light / dark theme": "Yorugʻ / qorongʻi mavzuni almashtirish",
  "changelog release notes": "changelog oʻzgarishlar",
  "Open a terminal on…": "Terminal ochiladigan host…",
  "Browse files on…": "Fayllari koʻriladigan host…",
  "Run a snippet in the focused terminal…":
    "Faol terminalda snippet ishga tushirish…",
  "Search hosts, snippets and actions…": "Host, snippet va amallarni qidirish…",
  "No hosts yet.": "Hali host yoʻq.",
  "No matches.": "Hech narsa topilmadi.",

  // AI agents dialog
  "Run in a terminal:": "Terminalda bajaring:",
  "Add to {path}, then restart Claude Desktop:":
    "{path} fayliga qoʻshing, soʻng Claude Desktopʼni qayta ishga tushiring:",
  "Add to {path}:": "{path} fayliga qoʻshing:",
  "Any MCP client with streamable HTTP:":
    "Streamable HTTPʼli istalgan MCP klient:",
  "Each agent gets its own token, shows up by this name in approvals and the activity log, and can be turned off on its own.":
    "Har bir agent oʻz tokenini oladi, tasdiqlash va faollik jurnalida shu nom bilan koʻrinadi va alohida oʻchirilishi mumkin.",
  "Add agent": "Agent qoʻshish",
  "e.g. Claude Code on laptop": "masalan, noutbukdagi Claude Code",
  "{name} options": "{name} parametrlari",
  "Rename agent": "Agent nomini oʻzgartirish",
  "New token for {name}?": "{name} uchun yangi token olinsinmi?",
  "Its current setup stops working and anything it is doing now is stopped. Copy the new setup into the agent afterwards.":
    "Hozirgi sozlamasi ishlamay qoladi va ayni damdagi ishi toʻxtatiladi. Keyin yangi sozlamani agentga nusxalang.",
  "New token": "Yangi token",
  "Its token stops working at once and anything it is doing now is stopped. Its past activity stays in the log.":
    "Tokeni darhol ishlamay qoladi va ayni damdagi ishi toʻxtatiladi. Oldingi faolligi jurnalda qoladi.",
  "Add an agent": "Agent qoʻshish",
  Agents: "Agentlar",
  "No agents. Add one to get its setup.":
    "Agent yoʻq. Sozlamasini olish uchun qoʻshing.",
  "Set up {name}": "{name} sozlamasi",
  Other: "Boshqa",
  "Claude Desktop starts Termly as a small bridge; keep the app open.":
    "Claude Desktop Termlyʼni kichik koʻprik sifatida ishga tushiradi; ilova ochiq tursin.",
  "The token works like a password for this agent.":
    "Token bu agent uchun parol kabi ishlaydi.",
  "Hide token": "Tokenni yashirish",
  "Show token": "Tokenni koʻrsatish",
  "This agent is off; Termly refuses its calls until you turn it on.":
    "Bu agent oʻchiq; yoqmaguningizcha Termly uning soʻrovlarini rad etadi.",
  "AI agents": "AI agentlar",
  "Agents reach your servers through Termly on this computer. They see host aliases only, never addresses, keys or passwords.":
    "Agentlar serverlaringizga shu kompyuterdagi Termly orqali kiradi. Ular faqat host aliaslarini koʻradi, manzil, kalit yoki parollarni hech qachon koʻrmaydi.",
  "Agent access is available in the desktop app.":
    "Agentlar ruxsati desktop ilovada ishlaydi.",
  "Agent access is on": "Agentlar ruxsati yoqiq",
  "Agent access is off": "Agentlar ruxsati oʻchiq",
  "Agents cannot connect": "Agentlar ulana olmaydi",
  "Turn off": "Oʻchirish",
  "Turn on": "Yoqish",
  "Agents ({n})": "Agentlar ({n})",
  "Rules ({n})": "Qoidalar ({n})",

  // Hosts panel
  "The host and its saved password or passphrase are removed from this computer. The server itself is not touched.":
    "Host va uning saqlangan paroli yoki passphraseʼi shu kompyuterdan oʻchiriladi. Serverning oʻziga tegilmaydi.",
  "Deleted {name}": "{name} oʻchirildi",
  "Could not delete host": "Hostni oʻchirib boʻlmadi",
  "Move to folder": "Papkaga koʻchirish",
  "Remove from folder": "Papkadan chiqarish",
  "Agent access: {level}": "Agentlar ruxsati: {level}",
  "read-only": "faqat oʻqish",
  ask: "soʻrash",
  auto: "avto",
  password: "parol",
  key: "kalit",
  agent: "agent",
  "Open terminal": "Terminal ochish",
  "Open terminal on {name}": "{name}: terminal ochish",
  "Browse files (SFTP)": "Fayllarni koʻrish (SFTP)",
  "Browse files on {name}": "{name}: fayllarni koʻrish",
  "Browse files": "Fayllarni koʻrish",
  "Test connection": "Ulanishni tekshirish",
  "Test {name}": "{name}: tekshirish",
  "Open in split": "Yonma-yon ochish",
  "New host in this folder": "Shu papkada yangi host",
  "New host in {name}": "{name} papkasida yangi host",
  "New host here…": "Shu yerda yangi host…",
  "Rename folder…": "Papka nomini oʻzgartirish…",
  "Drag hosts here": "Hostlarni shu yerga torting",
  "Import ~/.ssh/config": "~/.ssh/configʼni import qilish",
  "Filter hosts": "Hostlarni saralash",
  "No hosts yet": "Hali host yoʻq",
  "Add a server or import your {path}.":
    "Server qoʻshing yoki {path} faylingizni import qiling.",
  "No hosts match “{filter}”": "“{filter}” boʻyicha host topilmadi",

  // Host dialog
  "Private key": "Maxfiy kalit",
  Password: "Parol",
  "Agent / default": "Agent / standart",
  "Read-only": "Faqat oʻqish",
  "Agents can only look: metrics, logs, status. Nothing that changes the server.":
    "Agentlar faqat koʻra oladi: metrikalar, loglar, holat. Serverni oʻzgartiradigan hech narsa yoʻq.",
  Ask: "Soʻrash",
  "Every change an agent wants to make waits for your approval.":
    "Agent qilmoqchi boʻlgan har bir oʻzgarish sizning tasdigʻingizni kutadi.",
  Auto: "Avto",
  "Safe changes run on their own; dangerous commands still wait for you.":
    "Xavfsiz oʻzgarishlar oʻzi bajariladi; xavfli buyruqlar baribir sizni kutadi.",
  "Root commands work only where sudo needs no password (NOPASSWD in sudoers).":
    "Root buyruqlari faqat sudo parol soʻramaydigan joyda ishlaydi (sudoersʼda NOPASSWD).",
  "sudo gets the login password. Agents never see it.":
    "sudo login parolini oladi. Agentlar uni hech qachon koʻrmaydi.",
  "sudo gets this password. Agents never see it.":
    "sudo shu parolni oladi. Agentlar uni hech qachon koʻrmaydi.",
  "Changes an agent asks to make as root always wait for your approval.":
    "Agent root sifatida qilmoqchi boʻlgan oʻzgarishlar har doim tasdigʻingizni kutadi.",
  "No password": "Parolsiz",
  "Login password": "Login paroli",
  "Sudo password": "Sudo paroli",
  "Choose a private key": "Maxfiy kalitni tanlang",
  Hide: "Yashirish",
  Show: "Koʻrsatish",
  "Saved {name}": "{name} saqlandi",
  "Added {name}": "{name} qoʻshildi",
  "Could not save host": "Hostni saqlab boʻlmadi",
  "Passwords and passphrases go to the OS keychain, never to agents.":
    "Parol va passphraseʼlar tizim kalitlar omboriga yoziladi, agentlarga hech qachon berilmaydi.",
  Alias: "Alias",
  "The name agents use for this server. Letters, digits, - _ .":
    "Agentlar bu server uchun ishlatadigan nom. Harf, raqam, - _ .",
  Address: "Manzil",
  "203.0.113.10 or server.example.com": "203.0.113.10 yoki server.example.com",
  Port: "Port",
  User: "Foydalanuvchi",
  Authentication: "Autentifikatsiya",
  "Private key file": "Maxfiy kalit fayli",
  "Browse…": "Tanlash…",
  Passphrase: "Passphrase",
  Stored: "Saqlangan",
  Optional: "Ixtiyoriy",
  "•••••• (unchanged)": "•••••• (oʻzgarmagan)",
  "Like the ssh command: keys in ssh-agent (or Pageant / OpenSSH agent on Windows) first, then {keys}.":
    "ssh buyrugʻi kabi: avval ssh-agent (Windowsʼda Pageant / OpenSSH agent) kalitlari, keyin {keys}.",
  Folder: "Papka",
  "Groups hosts in the list": "Roʻyxatda hostlarni guruhlaydi",
  none: "yoʻq",
  "Comma separated, e.g. prod, eu": "Vergul bilan, masalan prod, eu",
  "Jump host": "Jump host",
  "Connect through another saved host first, like ssh -J (bastion)":
    "Avval boshqa saqlangan host orqali ulanish, ssh -J kabi (bastion)",
  "Direct connection": "Toʻgʻridan-toʻgʻri ulanish",
  "AI agent access": "AI agentlar ruxsati",
  "Logs in as root, so agents need no sudo here.":
    "Root sifatida kiradi, shuning uchun agentlarga sudo kerak emas.",
  "Root commands (sudo)": "Root buyruqlari (sudo)",
  "A password cannot contain a line break":
    "Parolda yangi qator belgisi boʻlishi mumkin emas",
  "Kept in the OS keychain": "Tizim kalitlar omborida saqlanadi",
  "Add host": "Host qoʻshish",

  // Files
  Upload: "Serverga yuklash",
  Download: "Yuklab olish",
  "Upload {n} items": "{n} ta elementni serverga yuklash",
  "Download {n} items": "{n} ta elementni yuklab olish",
  "Could not open the file": "Faylni ochib boʻlmadi",
  "Could not open {name}": "{name} ochilmadi",
  "In {path}": "Joyi: {path}",
  "Could not create the folder": "Papkani yaratib boʻlmadi",
  "Could not rename": "Nomini oʻzgartirib boʻlmadi",
  "Delete {n} items?": "{n} ta element oʻchirilsinmi?",
  "They are removed from {where} for good, folders with everything inside. This cannot be undone.":
    "Ular butunlay oʻchiriladi ({where}), papkalar ichidagi hamma narsa bilan. Buni qaytarib boʻlmaydi.",
  "Could not delete": "Oʻchirib boʻlmadi",
  "Up one folder": "Bir papka yuqoriga",
  "Home folder": "Uy papkasi",
  "Hide dotfiles": "Yashirin fayllarni berkitish",
  "Show dotfiles": "Yashirin fayllarni koʻrsatish",
  "{name} path": "{name}: yoʻl",
  Name: "Nomi",
  Modified: "Oʻzgargan",
  "Files on {name}": "{name}: fayllar",
  "Only dotfiles here": "Bu yerda faqat yashirin fayllar bor",
  "This folder is empty": "Bu papka boʻsh",
  "Drag files here from the other side.":
    "Fayllarni narigi tomondan shu yerga torting.",
  "{n} selected": "{n} tasi tanlangan",
  done: "tayyor",
  cancelled: "bekor qilindi",
  "Cancel {name}": "{name}: bekor qilish",
  Transfers: "Uzatishlar",
  "Clear finished": "Tugaganlarini tozalash",
  "Open a folder on this computer first": "Avval shu kompyuterda papka oching",
  "Open a folder on {name} first": "Avval {name} hostida papka oching",
  "Replace {name}?": "{name} almashtirilsinmi?",
  "Replace {n} items?": "{n} ta element almashtirilsinmi?",
  "Already in {path}. Files are overwritten; folders are merged, and files in them with the same name are overwritten.":
    "{path} ichida allaqachon bor. Fayllar ustiga yoziladi; papkalar birlashtiriladi va ulardagi bir xil nomli fayllar ustiga yoziladi.",
  Replace: "Almashtirish",
  "Upload failed": "Serverga yuklab boʻlmadi",
  "Download failed": "Yuklab olib boʻlmadi",
  "Could not start the transfer": "Uzatishni boshlab boʻlmadi",
  "Connecting to {name}…": "{name} hostiga ulanmoqda…",
  "Could not open files on {name}": "{name} fayllarini ochib boʻlmadi",
  "Edit host": "Hostni tahrirlash",
  Retry: "Qayta urinish",
  "Connection to {name} lost": "{name} bilan ulanish uzildi",
  Reconnect: "Qayta ulanish",

  // Editor
  "Plain text": "Oddiy matn",
  "Could not save {name}": "{name} saqlanmadi",
  "Reload {name}?": "{name} qayta yuklansinmi?",
  "Your unsaved changes are replaced by the file on disk.":
    "Saqlanmagan oʻzgarishlaringiz oʻrniga diskdagi fayl keladi.",
  Reload: "Qayta yuklash",
  "Could not reload {name}": "{name} qayta yuklanmadi",
  "From its owner and permissions, your login probably cannot save this file":
    "Egasi va ruxsatlariga qaraganda, loginingiz bu faylni saqlay olmasa kerak",
  "Probably read-only": "Ehtimol faqat oʻqish uchun",
  "Wrap long lines": "Uzun qatorlarni oʻrash",
  "Reload from disk": "Diskdan qayta yuklash",
  Saved: "Saqlangan",
  "{name} changed on this computer": "{name} shu kompyuterda oʻzgargan",
  "{name} changed on {where}": "{name} {where} hostida oʻzgargan",
  "{name} was deleted on this computer": "{name} shu kompyuterda oʻchirilgan",
  "{name} was deleted on {where}": "{name} {where} hostida oʻchirilgan",
  "Someone or something else changed this file after you opened it. Nothing has been written yet.":
    "Siz ochganingizdan keyin bu faylni kimdir yoki nimadir oʻzgartirgan. Hali hech narsa yozilmadi.",
  "It is gone since you opened it. Saving creates it again.":
    "Siz ochganingizdan keyin u yoʻqolgan. Saqlasangiz, qaytadan yaratiladi.",
  "What overwriting would change": "Ustiga yozish nimani oʻzgartiradi",
  "The file is too large to compare here.":
    "Fayl bu yerda solishtirish uchun juda katta.",
  "Discard mine, load theirs": "Menikidan voz kechib, ularnikini yuklash",
  Overwrite: "Ustiga yozish",
  "Create again": "Qayta yaratish",

  // Terminal
  "Broadcast on: typing goes to all {n} panes":
    "Birdan yozish yoqiq: yozganingiz {n} ta panelning hammasiga boradi",
  "{keys} to stop": "Toʻxtatish: {keys}",
  "Close {name} pane": "{name} panelini yopish",
  "[connection lost]": "[ulanish uzildi]",
  "Connection to {name} lost. Reconnecting in {s}s":
    "{name} bilan ulanish uzildi. {s} soniyadan keyin qayta ulanadi",
  "attempt {n}": "{n}-urinish",
  Stop: "Toʻxtatish",
  Now: "Hozir",
  "Session ended": "Sessiya tugadi",
  "Session ended (exit {code})": "Sessiya tugadi (chiqish kodi {code})",

  // Welcome
  "Password, key or ssh-agent": "Parol, kalit yoki ssh-agent",
  "Bring hosts from ~/.ssh/config": "Hostlarni ~/.ssh/configʼdan olish",
  "Claude Code, Claude Desktop, Cursor": "Claude Code, Claude Desktop, Cursor",
  "SSH client and safe MCP gateway · agents do the work, you keep the keys":
    "SSH klient va xavfsiz MCP gateway · ishni agentlar qiladi, kalitlar sizda qoladi",
  Soon: "Tez orada",
  "How agents reach your servers": "Agentlar serverlaringizga qanday kiradi",
  "Agents see host aliases only, never keys or passwords. Each host has a level: {readOnly}, {ask} or {auto}. Dangerous commands always wait for your approval, and every action is logged.":
    "Agentlar faqat host aliaslarini koʻradi, kalit yoki parollarni hech qachon koʻrmaydi. Har bir hostning darajasi bor: {readOnly}, {ask} yoki {auto}. Xavfli buyruqlar har doim tasdigʻingizni kutadi va har bir amal jurnalga yoziladi.",
  Shortcuts: "Tezkor tugmalar",

  // Port forwarding
  "Port forwarding": "Port yoʻnaltirish",
  "Port forwarding…": "Port yoʻnaltirish…",
  "Reach a service that only the server can see, such as its database, from a port on this computer. The traffic goes through SSH.":
    "Faqat serverning oʻziga koʻrinadigan xizmatga, masalan, bazasiga shu kompyuterdagi port orqali ulaning. Trafik SSH ichidan oʻtadi.",
  "Add a host first.": "Avval host qoʻshing.",
  "No forwarded ports yet. Add one below.":
    "Hali yoʻnaltirilgan port yoʻq. Quyida qoʻshing.",
  "Opened by an AI agent": "AI agent ochgan",
  "Copy the local address": "Lokal manzilni nusxalash",
  "Copied {text}": "{text} nusxalandi",
  "Port {port} is not available: another program uses it, or the system reserves it.":
    "{port}-port band: uni boshqa dastur ishlatyapti yoki tizim oʻziga ajratgan.",
  "Use {port}": "{port} ni ishlatish",
  "New port": "Yangi port",
  "Edit port": "Portni tahrirlash",
  "Add port": "Port qoʻshish",
  Host: "Host",
  "One service": "Bitta xizmat",
  "SOCKS5 proxy": "SOCKS5 proksi",
  "Name, e.g. MySQL": "Nomi, masalan, MySQL",
  "Address on the server": "Serverdagi manzil",
  "Port here": "Shu yerdagi port",
  "Programs set to use this proxy reach everything the server can reach, with the server's address.":
    "Shu proksiga sozlangan dasturlar server yeta oladigan hamma joyga serverning manzili bilan ulanadi.",
  "Only programs on this computer can use the port. 127.0.0.1 is the server itself.":
    "Portdan faqat shu kompyuterdagi dasturlar foydalana oladi. 127.0.0.1 bu serverning oʻzi.",
  "{n} port(s) open": "{n} ta port ochiq",
  "tunnel mysql redis socks proxy": "tunnel mysql redis socks proksi",
  "Open port forwarding": "Port yoʻnaltirishni ochish",
  "Open a tunnel": "Tunnel ochish",
  "Close a tunnel": "Tunnelni yopish",
  "Port on this computer → where it leads from the server":
    "Shu kompyuterdagi port → serverdan qayerga olib boradi",
  "What goes through it is not shown or asked about again. Termly closes it after the time shown; the agent or you can close it earlier, in Port forwarding.":
    "Uning ichidan nima oʻtishi koʻrsatilmaydi va qayta soʻralmaydi. Termly uni koʻrsatilgan vaqtdan keyin yopadi; agent yoki siz “Port yoʻnaltirish”da ertaroq yopishingiz mumkin.",
  "closes at {time}": "{time} da yopiladi",
  "Save {name} as root?": "{name} root sifatida saqlansinmi?",
  "Your login may not change this file. Termly can save it with sudo; its owner and permissions stay the same. Later saves in this tab use sudo too.":
    "Loginingiz bu faylni oʻzgartira olmaydi. Termly uni sudo bilan saqlashi mumkin; egasi va ruxsatlari oʻzgarmaydi. Shu tabdagi keyingi saqlashlar ham sudo bilan boʻladi.",
  "Save as root": "Root sifatida saqlash",
  "Saves in this tab go through sudo": "Shu tabda saqlash sudo orqali boʻladi",

  // Support
  "Support Termly": "Termlyʼni qoʻllab-quvvatlash",
  "Termly is free and open source. A star on GitHub helps other people find it.":
    "Termly bepul va ochiq kodli. GitHubʼdagi yulduzcha uni boshqalar ham topishiga yordam beradi.",
  "Star on GitHub": "GitHubʼda yulduzcha bosish",
  "Report a problem or idea": "Muammo yoki gʻoya yuborish",
  "Made by": "Muallif",
  "Backend Engineer · Uzbekistan": "Backend Engineer · Oʻzbekiston",
  Website: "Veb-sayt",
  GitHub: "GitHub",
  YouTube: "YouTube",
  Telegram: "Telegram",
  "Could not open the link": "Havolani ochib boʻlmadi",
  "github star author": "github yulduzcha muallif",

  // What's new
  "Split a terminal": "Terminalni boʻlish",
  "Open a terminal first, then split it":
    "Avval terminal oching, keyin boʻling",
  "Turn on broadcast": "Birdan yozishni yoqish",
  "Broadcast needs a split terminal":
    "Birdan yozish uchun boʻlingan terminal kerak",
  "Split one first.": "Avval terminalni boʻling.",
  "Open snippets": "Snippetlarni ochish",
  "Open settings": "Sozlamalarni ochish",
  "Open AI agents": "AI agentlarni ochish",
  "Show activity": "Faollikni koʻrsatish",
  "Open palette": "Palitrani ochish",
  "Add a host": "Host qoʻshish",
  Import: "Import qilish",
  New: "Yangi",
  Improved: "Yaxshilandi",
  Fixed: "Tuzatildi",
  Installed: "Oʻrnatilgan",
  Latest: "Soʻnggi",
  "You have Termly {version}.": "Sizda Termly {version}.",
  "Everything that changed, version by version.":
    "Barcha oʻzgarishlar, versiyama-versiya.",

  // Terminals shared with agents
  "Read terminal": "Terminalni oʻqish",
  "Suggest a command": "Buyruq taklif qilish",
  "Share terminal with AI": "Terminalni AIʼga koʻrsatish",
  "Share with AI": "AIʼga koʻrsatish",
  "Visible to AI": "AI koʻryapti",
  "Stop sharing with AI agents": "AI agentlarga koʻrsatishni toʻxtatish",
  "Share with AI: agents can read this terminal and suggest commands":
    "AIʼga koʻrsatish: agentlar bu terminalni oʻqiydi va buyruq taklif qiladi",
  "Turn on agent access first": "Avval agentlar ruxsatini yoqing",
  "Could not share the terminal": "Terminalni koʻrsatib boʻlmadi",
  "AI agents can see this terminal": "AI agentlar bu terminalni koʻra oladi",
  "Ask your agent, for example: “look at the error in my Termly terminal”.":
    "Agentingizga yozing, masalan: “Termly terminalimdagi xatoga qara”.",
  Dismiss: "Kerak emas",
  Insert: "Qoʻyish",
  "Insert only types it. It runs when you press Enter.":
    "Bu faqat yozib qoʻyadi. Enter bosganingizda ishlaydi.",
  "Close the full-screen program first, then insert it.":
    "Avval toʻliq ekranli dasturni yoping, keyin qoʻying.",

  // Replay
  "Replay AI sessions": "AI ishini qayta koʻrish",
  "recording share html": "yozuv ulashish html",
  "Watch again what an agent did, why, and what you approved. The pace is shortened.":
    "Agent nima qilgani, nega qilgani va nimani tasdiqlaganingizni qayta koʻring. Vaqt qisqartirilgan.",
  "Reading the history…": "Tarix oʻqilmoqda…",
  Session: "Sessiya",
  "Hide server names and IP addresses":
    "Server nomlari va IP manzillarni yashirish",
  "Hide output and file contents": "Natija va fayl mazmunini yashirish",
  "Save as a web page": "Veb-sahifa qilib saqlash",
  "Replay saved": "Yozuv saqlandi",
  "Could not save the replay": "Yozuvni saqlab boʻlmadi",
  "The page contains exactly what plays here. Watch it to the end before you share it: domains, paths and secrets in an unknown format are not hidden.":
    "Sahifada aynan shu yerda koʻringan narsalar boʻladi. Ulashishdan oldin oxirigacha koʻring: domenlar, yoʻllar va notanish formatdagi maxfiy maʼlumotlar yashirilmaydi.",
  "No answer in time": "Vaqtida javob boʻlmadi",
  "Stopped by the kill switch": "Favqulodda oʻchirgich toʻxtatdi",
  "You dismissed it": "Siz taklifni olmadingiz",
  "You denied it": "Siz rad etdingiz",
  "You took the suggestion": "Siz taklifni oldingiz",
  "You edited and approved it": "Siz tahrirlab tasdiqladingiz",
  "You approved it": "Siz tasdiqladingiz",
  "Did not run": "Bajarilmadi",
  Failed: "Xato",
  Done: "Bajarildi",
  "{n} steps": "{n} ta qadam",
  "{n} step": "{n} ta qadam",
  "{n} approved": "{n} ta tasdiqlangan",
  "{n} denied": "{n} ta rad etilgan",
  Play: "Ijro etish",
  Pause: "Pauza",
  "Next step": "Keyingi qadam",
  "Previous step": "Oldingi qadam",
  Position: "Oʻrin",
  Speed: "Tezlik",
  "Waiting for your approval…": "Tasdigʻingiz kutilmoqda…",
  "New file": "Yangi fayl",
  "The previous version was not recorded": "Oldingi versiya yozib olinmagan",

  // Server health
  "Server health": "Serverlar holati",
  Health: "Holat",
  "Refresh all": "Hammasini yangilash",
  "Refresh {name}": "{name}: yangilash",
  "{n} need attention": "{n} tasi eʼtibor talab qiladi",
  "Termly never connects by itself: these are the last answers until you refresh. Servers you are already connected to update every 30 seconds while this page is open.":
    "Termly oʻzi hech qachon ulanmaydi: yangilamaguningizcha oxirgi natijalar turadi. Ulanib turgan serverlaringiz shu sahifa ochiq paytda har 30 soniyada yangilanadi.",
  CPU: "CPU",
  Memory: "Xotira",
  "Fullest disk": "Eng toʻla disk",
  Services: "Servislar",
  Checked: "Tekshirilgan",
  "Not checked": "Tekshirilmagan",
  Live: "Jonli",
  OK: "Joyida",
  "{n} failed": "{n} ta yiqilgan",
  "{n} CPU(s)": "{n} ta CPU",
  "load {values}": "yuklama {values}",
  "up {n} d": "{n} kundan beri ishlayapti",
  "up {n} h": "{n} soatdan beri ishlayapti",
  "just now": "hozirgina",
  "{n} min ago": "{n} daqiqa oldin",
  "{n} h ago": "{n} soat oldin",
  "This server's key is not trusted yet. Open a terminal to it once and check the fingerprint.":
    "Bu server kaliti hali tasdiqlanmagan. Unga bir marta terminal ochib, fingerprintni tekshiring.",
  "dashboard cpu memory disk services": "dashboard cpu xotira disk servislar",
};
