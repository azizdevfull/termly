/**
 * Backend messages and their Uzbek text. `{0}`, `{1}`… stand for any text and
 * are translated on their own. The first match wins: specific ones go first.
 */
export const uzErrors: [en: string, uz: string][] = [
  // Hosts
  [
    "Host saved, but the keychain refused the secret: {0}",
    "Host saqlandi, lekin tizim kalitlar ombori maxfiy maʼlumotni qabul qilmadi: {0}",
  ],
  [
    "The sudo password cannot contain a line break",
    "Sudo parolida yangi qator belgisi boʻlishi mumkin emas",
  ],
  [
    "Enter the sudo password, or choose another sudo option",
    "Sudo parolini kiriting yoki boshqa sudo variantini tanlang",
  ],
  ["Could not find your home folder", "Uy papkangiz topilmadi"],
  ["No SSH config found at {0}", "SSH config topilmadi: {0}"],
  ["Could not read {0}: {1}", "{0} oʻqib boʻlmadi: {1}"],
  ["The jump hosts form a loop", "Jump hostlar halqa hosil qilyapti"],
  [
    "At most {0} jump hosts in a row",
    "Ketma-ket koʻpi bilan {0} ta jump host mumkin",
  ],
  [
    "The jump host was removed; pick another one",
    "Jump host olib tashlangan; boshqasini tanlang",
  ],
  ["Enter the password first", "Avval parolni kiriting"],
  [
    "Hosts are available in the desktop app.",
    "Hostlar desktop ilovada ishlaydi.",
  ],
  ["alias must not be empty", "alias boʻsh boʻlmasligi kerak"],
  [
    "alias {0} may only contain letters, digits, '-', '_' and '.'",
    "{0} aliasida faqat harf, raqam, '-', '_' va '.' boʻlishi mumkin",
  ],
  ["address must not be empty", "manzil boʻsh boʻlmasligi kerak"],
  ["port must not be 0", "port 0 boʻlmasligi kerak"],
  ["user must not be empty", "foydalanuvchi boʻsh boʻlmasligi kerak"],
  [
    "folder name must be 1 to {0} characters without line breaks",
    "papka nomi 1 dan {0} tagacha belgi boʻlishi va yangi qatorsiz yozilishi kerak",
  ],
  [
    "a host cannot be its own jump host",
    "host oʻziga oʻzi jump host boʻla olmaydi",
  ],
  [
    "sudo can use the login password only on hosts that log in with a password",
    "sudo login parolini faqat parol bilan kiriladigan hostlarda ishlata oladi",
  ],
  ["a host named {0} already exists", "{0} nomli host allaqachon bor"],
  ["host not found", "host topilmadi"],
  [
    "could not read or write hosts file: {0}",
    "hostlar faylini oʻqib yoki yozib boʻlmadi: {0}",
  ],
  ["hosts file is corrupt: {0}", "hostlar fayli buzilgan: {0}"],
  ["{0}: invalid port {1}", "{0}: notoʻgʻri port {1}"],

  // Connections
  [
    "jump host {0}: authentication failed (tried {1})",
    "jump host {0}: autentifikatsiya oʻtmadi (sinab koʻrildi: {1})",
  ],
  ["jump host {0}: {1}", "jump host {0}: {1}"],
  ["timed out after {0}s", "{0} soniyada javob kelmadi"],
  ["host key check failed: {0}", "host kalitini tekshirib boʻlmadi: {0}"],
  ["authentication timed out", "autentifikatsiya vaqti tugadi"],
  ["could not save host key: {0}", "host kalitini saqlab boʻlmadi: {0}"],
  ["could not open a channel: {0}", "kanal ochib boʻlmadi: {0}"],
  ["could not start the command: {0}", "buyruqni ishga tushirib boʻlmadi: {0}"],
  ["could not send input: {0}", "kiritilgan maʼlumotni yuborib boʻlmadi: {0}"],
  ["could not open a session: {0}", "sessiya ochib boʻlmadi: {0}"],
  ["could not allocate a terminal: {0}", "terminal ajratib boʻlmadi: {0}"],
  ["could not start a shell: {0}", "shell ishga tushmadi: {0}"],
  ["could not load key {0}: {1}", "{0} kalitini yuklab boʻlmadi: {1}"],
  ["could not read {0}: {1}", "{0} oʻqib boʻlmadi: {1}"],
  ["could not update {0}: {1}", "{0} yangilanmadi: {1}"],
  [
    "it is encrypted; set its passphrase",
    "u shifrlangan; passphraseʼini kiriting",
  ],
  ["no keys loaded", "kalit yuklanmagan"],
  ["not running", "ishlamayapti"],
  [
    "neither OpenSSH agent nor Pageant is running",
    "OpenSSH agent ham, Pageant ham ishlamayapti",
  ],
  ["session is closed", "sessiya yopilgan"],
  ["Could not reconnect. {0}", "Qayta ulanib boʻlmadi. {0}"],
  [
    "Open a terminal or the files of this host to connect again.",
    "Qayta ulanish uchun shu hostning terminalini yoki fayllarini oching.",
  ],
  // What `ssh` tried, listed when the login is refused.
  ["ssh-agent: {0}", "ssh-agent: {0}"],
  ["key {0}: {1}", "kalit {0}: {1}"],
  ["key {0}", "kalit {0}"],
  ["password", "parol"],

  // Port forwarding
  [
    "the server does not allow port forwarding (AllowTcpForwarding in sshd_config)",
    "server port yoʻnaltirishga ruxsat bermaydi (sshd_configʼdagi AllowTcpForwarding)",
  ],
  ["the server could not connect to {0}", "server {0} manziliga ulana olmadi"],
  [
    "the server did not answer the health check",
    "server holat soʻroviga javob bermadi",
  ],
  ["the connection was lost: {0}", "ulanish uzildi: {0}"],
  [
    "the local port must be from 1 to 65535",
    "lokal port 1 dan 65535 gacha boʻlishi kerak",
  ],
  [
    "{0} is not a valid target for a forwarded port",
    "{0} yoʻnaltirilgan port uchun yaroqli manzil emas",
  ],
  [
    "the name can be at most {0} characters without line breaks",
    "nom koʻpi bilan {0} ta belgi boʻlishi va yangi qatorsiz yozilishi kerak",
  ],
  ["this port forward no longer exists", "bu yoʻnaltirilgan port endi yoʻq"],
  [
    "port {0} is not available on the user's computer; {1} is free",
    "kompyuteringizda {0}-port band; {1} boʻsh",
  ],
  [
    "port {0} is not available on the user's computer",
    "kompyuteringizda {0}-port band",
  ],

  // Files
  [
    "The connection was lost. Reconnect to go on.",
    "Ulanish uzildi. Davom etish uchun qayta ulaning.",
  ],
  [
    "The connection was closed. Reconnect to go on.",
    "Ulanish yopilgan. Davom etish uchun qayta ulaning.",
  ],
  ["Nothing to copy", "Nusxalanadigan narsa yoʻq"],
  ["“{0}” is not a valid name", "“{0}” nomi yaroqsiz"],
  ["no such file or folder", "bunday fayl yoki papka yoʻq"],
  ["permission denied", "ruxsat yoʻq"],
  ["it already exists", "u allaqachon bor"],
  ["the server did not answer in time", "server vaqtida javob bermadi"],
  ["the server refused SFTP: {0}", "server SFTPʼni rad etdi: {0}"],
  ["could not start SFTP: {0}", "SFTP ishga tushmadi: {0}"],
  [
    "the file is larger than {0} MB, too large for the editor",
    "fayl {0} MB dan katta, muharrir uchun juda katta",
  ],
  ["this is not a UTF-8 text file", "bu UTF-8 matnli fayl emas"],
  ["The file changed meanwhile: {0}", "Fayl shu orada oʻzgardi: {0}"],
  ["this is not a regular file", "bu oddiy fayl emas"],

  // Settings and confirmation
  ["could not save settings: {0}", "sozlamalarni saqlab boʻlmadi: {0}"],
  ["the system tray is not available: {0}", "tizim treyi mavjud emas: {0}"],
  ["you cancelled the confirmation", "tasdiqlashni bekor qildingiz"],
  ["the confirmation failed", "tasdiqlash oʻtmadi"],
  ["the confirmation failed: {0}", "tasdiqlash oʻtmadi: {0}"],
  [
    "too many failed attempts; try again later",
    "muvaffaqiyatsiz urinishlar juda koʻp; keyinroq urinib koʻring",
  ],
  [
    "Touch ID / Windows Hello is not set up on this computer",
    "Bu kompyuterda Touch ID / Windows Hello sozlanmagan",
  ],
  [
    "Touch ID / Windows Hello is only available on macOS and Windows",
    "Touch ID / Windows Hello faqat macOS va Windowsʼda bor",
  ],
  [
    "this computer cannot confirm it is you",
    "bu kompyuter sizligingizni tasdiqlay olmaydi",
  ],
  ["no answer to the confirmation", "tasdiqlashga javob berilmadi"],

  // Telegram
  ["could not reach Telegram: {0}", "Telegramʼga ulanib boʻlmadi: {0}"],
  [
    "unexpected answer from Telegram: {0}",
    "Telegramʼdan kutilmagan javob: {0}",
  ],
  ["Telegram refused: {0}", "Telegram rad etdi: {0}"],
  ["no reason given", "sababi aytilmagan"],
  ["Telegram is not connected", "Telegram ulanmagan"],
  [
    "could not save the Telegram settings: {0}",
    "Telegram sozlamalarini saqlab boʻlmadi: {0}",
  ],
  [
    "this does not look like a bot token from @BotFather",
    "bu @BotFather bergan bot tokeniga oʻxshamaydi",
  ],
  ["this bot has no username", "bu botning usernameʼi yoʻq"],
  ["no chat is linked yet", "hali birorta chat bogʻlanmagan"],

  // Agents
  [
    "could not save agent settings: {0}",
    "agent sozlamalarini saqlab boʻlmadi: {0}",
  ],
  [
    "another Termly is already serving agents on port {0}; close it and turn access on again",
    "boshqa Termly {0}-portda agentlarga xizmat koʻrsatyapti; uni yoping va ruxsatni qayta yoqing",
  ],
  [
    "Port {0} is used by another program, so Termly now uses {1}. Copy the setup into your agents again.",
    "{0}-port boshqa dastur tomonidan band, shuning uchun Termly endi {1}-portda ishlaydi. Sozlamani agentlaringizga qaytadan nusxalang.",
  ],
  ["could not listen on {0}: {1}", "{0} manzilini tinglab boʻlmadi: {1}"],
  ["this agent no longer exists", "bu agent endi mavjud emas"],
  ["give the agent a name", "agentga nom bering"],
  ["at most {0} agents", "koʻpi bilan {0} ta agent"],
  ["at most {0} rules", "koʻpi bilan {0} ta qoida"],
  ["this request is no longer waiting", "bu soʻrov endi kutilmayapti"],
  [
    "a rule needs a command or path pattern",
    "qoidaga buyruq yoki yoʻl shabloni kerak",
  ],
  [
    "a pattern can be at most {0} characters",
    "shablon koʻpi bilan {0} ta belgidan iborat boʻlishi mumkin",
  ],
  [
    "allow rules cannot contain ; & | ` $ ( ) < or > (pattern `{0}`)",
    "ruxsat qoidalarida ; & | ` $ ( ) < yoki > boʻlishi mumkin emas (shablon: `{0}`)",
  ],
  ["allow pattern `{0}` is too broad", "`{0}` ruxsat shabloni juda keng"],
  ["pick a host", "host tanlang"],
  ["pick a tag", "teg tanlang"],

  // Why an agent's action was refused
  ["blocked by Termly policy: {0}", "Termly siyosati taqiqladi: {0}"],
  [
    "this host is read-only for agents; ask the user to change its access level in Termly",
    "bu host agentlar uchun faqat oʻqishga ochiq; kirish darajasini Termlyʼda oʻzgartirish mumkin",
  ],
  [
    "denied by the user's rule `{0}`; do not try to work around it",
    "`{0}` qoidangiz rad etdi",
  ],
  ["denied by the user", "siz rad etdingiz"],
  ["denied from Telegram", "Telegramʼdan rad etildi"],
  ["timed out waiting for the user", "javobingizni kutish vaqti tugadi"],
  ["cancelled", "bekor qilindi"],
  ["stopped by the kill switch", "favqulodda oʻchirgich toʻxtatdi"],
  ["agent access was turned off", "agentlar ruxsati oʻchirildi"],
  ["this agent was turned off", "bu agent oʻchirildi"],
  ["this agent's token was replaced", "bu agentning tokeni almashtirildi"],
  ["this agent was removed", "bu agent olib tashlandi"],
  ["the host was removed", "host olib tashlangan"],
  [
    "no sudo password is set for this host",
    "bu host uchun sudo paroli belgilanmagan",
  ],
  [
    "no sudo password is saved for this host; set it in the host's settings in Termly",
    "bu host uchun sudo paroli saqlanmagan; uni Termlyʼda host sozlamalarida kiriting",
  ],
  [
    "sudo asks for a password on this server; set it in the host's settings in Termly",
    "bu serverda sudo parol soʻraydi; uni Termlyʼda host sozlamalarida kiriting",
  ],
  [
    "the server rejected the saved sudo password",
    "server saqlangan sudo parolini qabul qilmadi",
  ],
  [
    "your login may not use sudo for this on the server",
    "loginingizga serverda buning uchun sudo ishlatishga ruxsat yoʻq",
  ],
  ["the server has no sudo", "serverda sudo yoʻq"],
  ["could not save as root: {0}", "root sifatida saqlab boʻlmadi: {0}"],
  [
    "the saved sudo password contains a line break",
    "saqlangan sudo parolida yangi qator belgisi bor",
  ],
  [
    "the host key of {0} is not trusted yet; ask the user to open a terminal to it in Termly once and accept the fingerprint",
    "{0} kalitiga hali ishonch bildirilmagan; Termlyʼda unga bir marta terminal ochib, fingerprintni qabul qiling",
  ],
  [
    "the host key of {0} CHANGED since it was trusted; Termly refuses to connect until the user checks it",
    "{0} kaliti ishonch bildirilganidan keyin OʻZGARGAN; siz tekshirmaguningizcha Termly ulanmaydi",
  ],
  [
    "authentication to {0} failed (tried {1})",
    "{0} autentifikatsiyasi oʻtmadi (sinab koʻrildi: {1})",
  ],
  ["could not connect to {0}: {1}", "{0} hostiga ulanib boʻlmadi: {1}"],

  // Risks
  ["deletes the root filesystem", "ildiz fayl tizimini oʻchiradi"],
  ["formats a disk", "diskni formatlaydi"],
  ["overwrites a disk", "disk ustiga yozadi"],
  ["wipes a disk", "diskni tozalab tashlaydi"],
  ["fork bomb", "fork bomba"],
  [
    "changes ownership or permissions of /",
    "/ egasini yoki ruxsatlarini oʻzgartiradi",
  ],
  ["deletes files", "fayllarni oʻchiradi"],
  ["stops or restarts the server", "serverni toʻxtatadi yoki qayta yuklaydi"],
  ["stops or disables a service", "xizmatni toʻxtatadi yoki oʻchirib qoʻyadi"],
  ["kills processes", "jarayonlarni majburan toʻxtatadi"],
  ["changes the firewall", "firewallʼni oʻzgartiradi"],
  [
    "changes users or passwords",
    "foydalanuvchilar yoki parollarni oʻzgartiradi",
  ],
  [
    "changes permissions recursively",
    "ruxsatlarni ichki papkalari bilan oʻzgartiradi",
  ],
  ["deletes database data", "maʼlumotlar bazasidagi maʼlumotni oʻchiradi"],
  ["deletes every row of a table", "jadvalning barcha qatorlarini oʻchiradi"],
  [
    "rewrites or discards git history",
    "git tarixini qayta yozadi yoki yoʻq qiladi",
  ],
  [
    "removes or stops containers or data",
    "konteynerlar yoki maʼlumotni oʻchiradi yoki toʻxtatadi",
  ],
  ["stops containers", "konteynerlarni toʻxtatadi"],
  ["removes the crontab", "crontabʼni oʻchiradi"],
  [
    "runs a script downloaded from the internet",
    "internetdan yuklangan skriptni ishga tushiradi",
  ],
  ["removes packages", "paketlarni oʻchiradi"],
  ["overwrites system files", "tizim fayllari ustiga yozadi"],
  [
    "edits critical system configuration",
    "muhim tizim konfiguratsiyasini tahrirlaydi",
  ],
  ["edits system configuration", "tizim konfiguratsiyasini tahrirlaydi"],
  [
    "changes who can log in over SSH",
    "SSH orqali kim kira olishini oʻzgartiradi",
  ],
  ["opens a root shell", "root shell ochadi"],
  ["truncates files", "fayllarni boʻshatadi"],
  ["truncates a file", "faylni boʻshatadi"],
  [
    "may read keys, passwords or other secrets",
    "kalit, parol yoki boshqa maxfiy maʼlumotni oʻqishi mumkin",
  ],
  [
    "reads a file that may hold keys, passwords or other secrets",
    "kalit, parol yoki boshqa maxfiy maʼlumot boʻlishi mumkin boʻlgan faylni oʻqiydi",
  ],
  ["empty command", "boʻsh buyruq"],
  ["several steps are risky", "bir nechta qadam xavfli"],
  ["stopped at step {0} of {1}", "{1} qadamdan {0}-qadamda toʻxtadi"],
  ["this now needs the user's approval", "bu endi tasdigʻingizni talab qiladi"],
  [
    "this action needs your approval every time",
    "bu amal har safar tasdigʻingizni talab qiladi",
  ],

  // Undo
  ["this entry is no longer in the history", "bu yozuv tarixda endi yoʻq"],
  ["this change cannot be undone", "bu oʻzgarishni qaytarib boʻlmaydi"],
  ["the backup is no longer on the server", "zaxira nusxa serverda endi yoʻq"],
  [
    "the file changed after you opened this; look at it again",
    "siz ochganingizdan keyin fayl oʻzgardi; qaytadan koʻrib chiqing",
  ],
  ["could not read the file", "faylni oʻqib boʻlmadi"],
  ["not a regular file", "oddiy fayl emas"],
  ["the server could not restore the file", "server faylni tiklay olmadi"],
  [
    "copies a file from this computer to the server",
    "faylni shu kompyuterdan serverga nusxalaydi",
  ],

  // Downloads and old copies
  ["no such file", "bunday fayl yoʻq"],
  ["larger than {0} MiB", "{0} MiB dan katta"],
  [
    "could not find the Downloads folder: {0}",
    "Yuklanmalar papkasi topilmadi: {0}",
  ],
  [
    "too many files with this name in the Downloads folder",
    "Yuklanmalar papkasida shu nomli fayllar juda koʻp",
  ],
  [
    "{0} exists by now; try again",
    "{0} allaqachon paydo boʻldi; qayta urining",
  ],
  ["could not save {0}: {1}", "{0} saqlanmadi: {1}"],
  ["the server sent something unexpected", "serverdan kutilmagan javob keldi"],
  ["the file did not arrive in full", "fayl toʻliq yetib kelmadi"],
  [
    "the file changed or was damaged on the way; try again",
    "fayl yoʻlda oʻzgardi yoki buzildi; qayta urining",
  ],
  ["the search failed", "qidirib boʻlmadi"],
  ["some copies could not be deleted", "baʼzi nusxalarni oʻchirib boʻlmadi"],
  ["pick 1 to {0} copies", "1 tadan {0} tagacha nusxa tanlang"],
  ["{0} is not a copy Termly made", "{0} Termly yaratgan nusxa emas"],

  // Shared terminals
  ["agent access is off", "agentlar ruxsati oʻchiq"],
  ["the terminal was closed", "terminal yopilgan"],
  ["the Termly window did not answer", "Termly oynasi javob bermadi"],
  [
    "the user stopped sharing this terminal",
    "terminalni koʻrsatish toʻxtatilgan",
  ],
  ["replaced by a newer one", "yangiroq taklif bilan almashtirildi"],
  ["dismissed by the user", "foydalanuvchi taklifni olmadi"],

  // Last: the widest patterns
  ["{0} already exists", "{0} allaqachon bor"],
];
