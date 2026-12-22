# SAG gilam do‘koni

Sotuvchilar telefondan savdo qiladi va mijozdan olgan to‘lovini qayd etadi. Admin savdo, ombor va hisobotlarni ko‘radi. Omborchi mahsulotlarni va sanoqlarni yuritadi. Tan narxi, mahsulot xarajati va foyda faqat admin hisobidan olinadi.

| Bo‘lim | Imkoniyat |
| --- | --- |
| Savdo va kassa | Telefon uchun savdo oynasi, naqd/karta/o‘tkazma, aralash va qisman to‘lov, qisman qaytarish |
| Ombor | O‘lchami bo‘yicha mahsulot kartasi, artikul va shtrix-kod, dona/metr/m², rulon qoldig‘i, kirim, harakatlar, sanoq va admin tasdig‘i |
| Katalog | Mahsulotlar va kategoriyalardan mustaqil rasm, nom va m² kartalari; barcha xodimlar ko‘radi, admin boshqaradi |
| Mijozlar | Ixtiyoriy mijoz kartasi, avansli bron, qarz muddati va to‘lov tarixi, bonus balansi va bonus ishlatiladigan mahsulotlar |
| Aksiyalar | Rasmli galereya, muddatli yoki o‘chirilguncha aksiya, chegirma, mahsulot birligi bo‘yicha sotuvchi KPI |
| Boshqaruv | Xodim hisoblari, oylik va KPI to‘lovlari, xarajatlar, kunlik/oylik/yillik va erkin davr hisobotlari, CSV, amallar tarixi, Telegram |

## Ishga tushirish

Node.js 22.12+ va tranzaksiyalarni qo‘llovchi MongoDB Atlas klasteri kerak. [Atlas ulanish yo‘riqnomasi](https://www.mongodb.com/docs/atlas/driver-connection/)

```sh
npm ci
cp backend/.env.example backend/.env
```

`backend/.env` faylida `MONGODB_URI` va `JWT_SECRET` ni belgilang. Atlas URI ichida SAG uchun alohida ma’lumotlar bazasi nomini yozing. Atlas tarmoq ro‘yxatiga ilova serverining IP manzilini kiriting. Maxfiy qiymatlarni muhit o‘zgaruvchilarida saqlang. Birinchi ishga tushirishda `npm run seed` interaktiv ravishda `SAG Owner` hisobining parolini so‘raydi va `admin` loginini MongoDBga yozadi. Mavjud administrator hisobi bo‘lsa, yangi hisob yaratilmaydi.

```sh
npm run seed
npm run dev
```

Brauzerda [localhost:5173](http://localhost:5173) ni oching. Telefon kompyuter bilan bir Wi‑Fi tarmog‘ida bo‘lsa, Vite ko‘rsatgan Network manzilidan foydalaning. Admin panelidan har bir sotuvchiga alohida login yarating. Sotuvchi Yangi sotuv bo‘limidan savdo qiladi.

Ishlab chiqarish serverida `npm run build` dan keyin `NODE_ENV=production npm start` buyrug‘i React ilovasi, API va Socket.IO xizmatini bitta manzildan beradi. HTTPS proksi `/socket.io` uchun WebSocket upgrade so‘rovlarini o‘tkazishi kerak. Proksi ortidagi server uchun `HOST` va `TRUST_PROXY_HOPS` ni joylashuvga moslang.

## GitHub, Vercel va VPS deploy

`main` branchdagi `frontend/` papkasi Vercelda Vite loyiha sifatida avtomatik deploy bo‘ladi. Vercel production environment variables: `VITE_API_URL=https://sag-gilam-dokon.my-hotels.uz/api` va `VITE_SOCKET_URL=https://sag-gilam-dokon.my-hotels.uz`. `frontend/vercel.json` ichki sahifalarga SPA rewrite beradi.

Backend VPSdagi `sag-store/backend` papkasida PM2 ostida `127.0.0.1:4050` portida ishlaydi. `sag-gilam-dokon.my-hotels.uz` Nginx orqali HTTPS bilan shu portga uzatiladi. VPSdagi `backend/.env` GitHubga yuborilmaydi; unda `PORT=4050`, `HOST=127.0.0.1`, `TRUST_PROXY_HOPS=1` va `FRONTEND_ORIGIN=https://sag-store.vercel.app` bo‘lishi kerak.

Bir kirimda bir nechta gilam rasmi yuborilishi uchun shu Nginx saytining `server` blokida `client_max_body_size 32m;` bo‘lishi kerak. Sozlamani o‘zgartirgach `nginx -t` va Nginx reload qiling. Backend `POST /api/procurement/receipts` uchun 32 MB, boshqa API so‘rovlari uchun 5 MB JSON qabul qiladi. Mahsulot rasmlari serverda `PRODUCT_IMAGE_DIR=/root/sag-demo-data/product-images` papkasida saqlanadi (`ecosystem.config.cjs` da belgilangan). Lokal ishlab chiqishda `backend/uploads/product-images` ishlatiladi. Bu papka kod checkout’idan tashqarida, shuning uchun deploy paytida rasmlar o‘chmaydi. Papka mavjud bo‘lmasa, backend uni o‘zi yaratadi. Server zaxira nusxasiga shu papkani ham qo‘shing.

Mavjud MongoDB rasmlarini server papkasiga ko‘chirish uchun serverda bir marta:

```sh
cd <loyiha papkasi>/backend
npm run migrate:images -- --apply
```

Migratsiya avval rasmlarni server papkasiga ko‘chiradi, so‘ng MongoDB’dagi eski nusxalarini o‘chiradi. PM2 sozlamasidagi papka ishlatiladi.

`.github/workflows/deploy.yml` `main`ga backend yoki package fayllari yuborilganda kodni VPSdagi loyiha papkasiga uzatadi, backend paketlarini o‘rnatadi, faqat `sag-backend` PM2 jarayonini yangilaydi va `/api/health`ni tekshiradi. Workflow uchun repository secretlari `VPS_DEPLOY_KEY` (VPSdagi faqat SAG deploy skriptini bajarishga cheklangan SSH kalit) va `VPS_KNOWN_HOSTS` (VPSning tekshirilgan SSH host kaliti) kerak. Mavjud `pm2-root` systemd xizmati VPS qayta yoqilganda root PM2 jarayonlarini tiklaydi.

## Ko‘p do‘konli tuzilma (shopId)

Bitta nusxada bir nechta do‘kon ishlaydi. Har bir hujjatda `shop` maydoni bor va ma’lumotlar do‘konlar o‘rtasida aralashmaydi:

- So‘rov `auth` middleware'dan o‘tganda xodimning do‘koni `AsyncLocalStorage` kontekstiga yoziladi (`backend/src/utils/tenant.js`).
- Global Mongoose plagini (`backend/src/models/tenant-plugin.js`) barcha `find/update/delete/count/aggregate/bulkWrite` so‘rovlariga `shop` filtrini qo‘shadi va yangi hujjatga `shop` qo‘yadi. Kontekst bo‘lmasa so‘rov xato bilan to‘xtaydi (boshqa do‘kon ma’lumotini ko‘rsatib yubormaslik uchun). Ataylab barcha do‘konlar bo‘yicha ishlash kerak bo‘lsa, `.setOptions({ allShops: true })` beriladi.
- Unikal qoidalar (shtrix-kod, telefon, administrator, nom) do‘kon ichida tekshiriladi. Login (`username`) butun tizimda yagona, shuning uchun kirish sahifasida do‘kon kodi so‘ralmaydi.
- Socket.IO xonalari `<shopId>:<rol>` ko‘rinishida, Telegram bot va hisobotlar asosiy (`primary`) do‘kon uchun.
- `npm test` ichidagi `shop-isolation.test.js` ikki do‘kon o‘rtasidagi izolyatsiyani tekshiradi.

Eski (do‘konsiz) bazani ko‘chirish: avval zaxira nusxa oling, so‘ng `npm run migrate:shops` (faqat ko‘rsatadi) va `npm run migrate:shops:apply` (asosiy do‘kon yaratadi, barcha hujjatlarni unga biriktiradi, indekslarni yangilaydi). Bajarilmaguncha server ishga tushmaydi.

## Hisoblash qoidalari

Admin **Mahsulotlar → Tahrirlash → Mahsulot rasmi** orqali JPG, PNG yoki WebP rasm yuklaydi, almashtiradi yoki olib tashlaydi. 3 MB gacha fayl asl format va sifatida server papkasiga saqlanadi; tahrirda eski fayl o‘chiriladi. Katalog rasmlarini ham tahrirlash va olib tashlash mumkin.

Mahsulot qatoridagi **Aksiyaga qo‘yish** yoki **Aksiyalar → Yangi aksiya** orqali istalgan mahsulotni tanlang. **Belgilangan vaqtgacha** turi Toshkent vaqti bo‘yicha tugaydi; **O‘chirilguncha** turi esa admin o‘chirguncha davom etadi. Muddatni keyin tahrirlash, aksiyani **Aksiyalarni boshqarish → O‘chirish / Yoqish** orqali boshqarish mumkin. Galereya mahsulotning joriy rasmi, aksiya narxi va muddatini ko‘rsatadi. Tugagan yoki o‘chirilgan aksiya yangi savdo va bron hisobiga qo‘llanmaydi.

- Pul butun so‘mda yuritiladi. Dona butun sonda, metr va m² uchta kasr xonasigacha hisoblanadi. Kirimda o‘rtacha tan narxi yangilanadi. Sotuv va qaytarish avval saqlangan narx va KPI asosida hisoblanadi.
- Mijoz kartasi oddiy savdoda ixtiyoriy. Qarzga savdoda mijoz va to‘lov muddati kiritiladi. Bron avansi pulni qabul qilgan xodim nomi bilan qayd etiladi va savdoda yakuniy summadan ayiriladi. Bekor qilingan yoki muddati o‘tgan bronning avansi alohida qaytariladi.
- Bir mahsulotga ustma-ust aksiyalar tushsa, katta chegirma qo‘llanadi. Sotuvchi aksiya narxidan yana 5% gacha qo‘shimcha chegirma bera oladi. Katta chegirmani admin o‘z hisobidan kiritadi. Bonus faqat ruxsat berilgan mahsulotlarga sarflanadi va qaytarishda tegishli bonus/KPI tuzatiladi.
- Hisobot sanalari Toshkent vaqti bo‘yicha. Qarz qoldig‘i joriy holatni ko‘rsatadi. Tushum to‘lov va qaytarilgan pullarni, sof savdo esa savdo va mahsulot qaytarish qiymatini ko‘rsatadi. Operatsion foyda sof savdodan sotilgan mahsulot tan narxi va ro‘yxatdagi xarajatlarni ayirib hisoblanadi. Oylik to‘lovlari alohida bo‘limda yuritiladi.

## Dashboard

Boshqaruv panelida rangli kartalar orqali sof savdo, sof tushum, operatsion foyda yoki sotuvchining KPI’si va hozirgi mijozlar qarzi ko‘rsatiladi. Bugun, kecha, 7 kun, shu oy va shu yil tugmalari davrni almashtiradi. Savdo va xarajatlar bitta chiziqli grafikda ikki xil rang bilan ko‘rsatiladi; uzun davrlar hafta yoki oy bo‘yicha jamlanadi. So‘nggi savdolar, katta to‘lov diagrammasi, ombor nazorati va administrator uchun xodimlar savdosi alohida kartalarda. Sotuvchi faqat o‘z savdo va tushumlarini ko‘radi; omborchi uchun ombor ko‘rsatkichlari chiqadi.

Kam qoldiq, erkin qoldig‘i tugagan va bronlangan mahsulotlar soni butun faol katalog bo‘yicha hisoblanadi. Ro‘yxatda eng kam qolgan 6 ta mahsulot ko‘rsatiladi. Miqdorlar o‘z birligida saqlanadi. Qaytarilgan savdo so‘nggi savdolar jadvalida alohida belgilanadi va sof summa qaytarishlar ayrilgandan keyin ko‘rsatiladi.

## Hisobotlar

**Hisobotlar** sahifasida bugun, kecha, so‘nggi 7 kun, shu oy, o‘tgan oy yoki shu yilni tanlang. Erkin davr 366 kungacha bo‘lishi mumkin; barcha sanalar Toshkent vaqti bo‘yicha hisoblanadi. Administrator xodim bo‘yicha filtrlaydi, sotuvchi esa faqat o‘z natijalarini ko‘radi. Tanlangan davr va xodim sahifa manzilida saqlanadi.

Umumiy natija, kunlik jadval, **Top xodimlar** va **Top mahsulotlar** alohida tablarda. Top xodimlar reytingi sof savdo summasi yoki sotuvlar soni bo‘yicha tanlanadi; mahsulotlar diagrammasi Top mahsulotlar tabida joylashgan. Administrator barcha xodimlar bo‘yicha hisobotda xaridlar va uzoq vaqt sotilmagan mahsulotlarni ham ko‘radi. Kunlik jadval sahifalanadi. Eng ko‘p sotilgan 10 ta mahsulot miqdor bo‘yicha diagrammada ko‘rsatiladi; dona, metr va m² alohida tanlanadi, qaytarishlar ayriladi. Sotuv summasi bo‘yicha Top 10 jadvali ham saqlanadi. Miqdor mahsulotning o‘z o‘lchov birligida ko‘rsatiladi.

Sof savdo — davrdagi savdolar minus shu davrda qaytarilgan mahsulotlar. Sof tushum — mijozlardan qabul qilingan pul minus mijozlarga qaytarilgan pul; qarz to‘lovlari va bron avanslari ham hisobga olinadi. Xodim filtri savdo va qaytarishlarda sotuv egasiga, pul tushumida esa pulni qabul qilgan xodimga qo‘llanadi. O‘rtacha sotuv yalpi savdoning sotuvlar soniga nisbatidir. Tannarx va operatsion foyda faqat administratorga ko‘rinadi.

Mijozlar qarzi, yetkazib beruvchilarga qarz/avans va pul hisoblari qoldig‘i **hozirgi holatni** bildiradi; ular davr aylanmasidan ajratilgan. **CSV yuklash** joriy sana va xodim filtrlari bo‘yicha kunlik satrlar va jami satrini chiqaradi.

## Xarid, yetkazib beruvchi va ishlab chiqarish kirimi

**Paxta:** `Ombor → Kirim qilish`da mahsulot guruhidan `Paxta`ni tanlang. `Yangi` tanlovi orqali paxta turi, 1 kg sotuv narxi, to‘y vazni va 1 kg xarid narxini so‘mda birga kiriting; mavjud turni ham tanlash mumkin. Paxta turi, to‘ylar soni va 1 to‘y vaznini kiriting. Vazn boshlanishida 25 kg bo‘ladi. Masalan, 3 ta 25 kg to‘y 75 kg kirim bo‘ladi. Savdoda `Paxta` tabidan turni tanlab, sotiladigan butun to‘ylar sonini kiriting; summa to‘ylar soni × to‘y vazni × 1 kg sotuv narxi bo‘yicha hisoblanadi. Qoldiq `Mahsulotlar → Paxtalar`da to‘y va kg kesimida ko‘rinadi.

Bu amallar administrator uchun ochiq. Ish tartibi:

1. **Yetkazib beruvchilar** bo‘limida hamkorni yarating. Doimiy hamkorni asosiy qilib belgilang. Boshlang‘ich qoldiqda bizning qarzimiz yoki avval berilgan avans yoziladi; keyin o‘tkaziladigan eski kirimlarni bu summaga qo‘shmang.
2. **Kirim hujjatlari → Yangi kirim** yoki mahsulot yonidagi **+** orqali manbani tanlang. Xaridda yetkazib beruvchi va bir nechta mahsulot bitta hujjatga kiritiladi. Miqdor, birlik xarid narxi, sana, ixtiyoriy tashqi hujjat raqami va to‘lov muddati yoziladi. Rulonlarda har bir rulon uchun alohida belgi kerak. Tekshirish bosqichidan keyin hujjat tasdiqlanadi.
3. **O‘z ishlab chiqarishi** kirimida mahsulot, miqdor va tannarx yetarli. Ombor qiymati oshadi, yetkazib beruvchi qarzi va pul chiqimi yaratilmaydi. Bu bir korxona ichidagi tayyor mahsulot kirimi; alohida korxonadan xarid bo‘lsa, xarid turidan foydalaning.
4. **Yetkazib beruvchiga to‘lovlar → Pul hisoblari** orqali haqiqiy boshlang‘ich mablag‘ bilan naqd yoki bank hisobini oching. Hisobga kelgan mablag‘ sababini yozib kiriting. Yetkazib beruvchiga to‘lovni qayd etish yoki pul hisobidan to‘lash mumkin.
5. **To‘lov / avans** orqali hamkor, pul manbasi, summa, to‘lov usuli va sanani kiriting. Mablag‘ manbadan atomar yechiladi. Bir to‘lov bir nechta xaridni yopadi; bir xarid bir nechta to‘lov bilan yopiladi. Avval boshlang‘ich qarz, keyin muddati oldin kelgan xaridlar qoplanadi. Muayyan xaridni birinchi qoplash ham mumkin. Ortiqcha pul avans bo‘lib qolib, keyingi xaridda avtomatik ishlatiladi.
6. Hamkorning **Hisob** oynasida qarz, avans, boshlang‘ich qoldiq va har bir amaldan keyingi balans ko‘rinadi. Musbat balans bizning qarzimiz, manfiy balans berilgan avansdir. Tarix, hujjatlar va to‘lovlar sahifalanadi.

Tasdiqlangan kirim va to‘lovlar tahrirlanmaydi yoki o‘chirilmaydi. Xato kirim faqat keyingi ombor harakati yoki tegishli bron bo‘lmasa bekor qilinadi; dastlabki qoldiq va tannarx tiklanadi. Ajratilgan pul boshqa qarzlarga yoki avansga qayta taqsimlanadi. Xato qayd etilgan yoki to‘liq qaytgan to‘lov sabab bilan bekor qilinadi; pul hisobidan to‘langan bo‘lsa, pul shu hisobga qaytadi. Amallar auditga yoziladi va bir so‘rov qayta yuborilganda ikki marta bajarilmaydi.

**Avvalgi kirimlar:** eski yozuvlar avtomatik xarid yoki ishlab chiqarish deb taxmin qilinmaydi. `Kirim hujjatlari → Avvalgi kirimlar` orqali bittalab tekshiring. O‘tkazish omborni qayta oshirmaydi yoki pulni qayta yechmaydi; mavjud to‘lovlar hamkor hisobida saqlanadi. Tekshirilmagan yozuvlar soni ko‘rsatiladi va yangi qarz jamiga qo‘shilmaydi. To‘lov yozilgan eski kirimni ishlab chiqarish deb belgilash bloklanadi. Eski `/products/:id/receive` va `/stock/payables/:id/payments` yozish API’lari `410` qaytaradi; yangi kirim va to‘lovlar `/api/procurement` orqali bajariladi.

Xarid va to‘lovlar foydadan qayta xarajat sifatida ayrilmaydi. Hisobotda sotilgan mahsulot tannarxi foydaga ta’sir qiladi; xaridlar, yetkazib beruvchiga pul chiqimlari va joriy qarz/avans alohida ko‘rsatiladi. Miqdor dona uchun butun, metr/m² uchun uch kasrgacha; pul butun so‘mda. Bir hujjatda 100 tagacha qator bo‘lishi mumkin.

## Telegram

Telegram uchun `TELEGRAM_BOT_TOKEN` va `TELEGRAM_CHAT_ID` ni serverda belgilang. Bir nechta chatga yuborish uchun IDlarni vergul bilan ajrating: `TELEGRAM_CHAT_ID=123456789,-1001234567890`. Sozlamalarda do‘kon ma’lumotlari va Telegram ma’lumotlari alohida bo‘limlarda saqlanadi. Admin Telegram bo‘limida toggle orqali avtomatik hisobotni yoqadi yoki o‘chiradi va yuborish soatini belgilaydi. O‘zgarishlar avtomatik saqlanadi. Bot oldingi kun hisobotini har kuni, oldingi oynikini oyning birinchi kuni va oldingi yilnikini 1-yanvarda yuboradi.

## Sinov

`npm run build` frontendni yig‘adi. `npm test` backend testlarini ishga tushiradi. MongoDB bilan integratsiya uchun alohida test replika set manzilini `TEST_MONGODB_URI` orqali bering. Testlar o‘z vaqtinchalik bazasidan foydalanadi.

Demo ma’lumotlarini faqat yangi `sag_demo` bazasiga `npm run demo` orqali kiriting. Demo loginlari `admin`, `aziz`, `madina`, `jasur`. Standart demo paroli `SAG-demo-2026!`, muhitdagi `DEMO_PASSWORD` uni almashtiradi. Galereyadagi demo rasmlar [products](frontend/public/products) papkasida. Ular ImageGen’da *olti xil gilamning yorug‘ parket ustidagi katalog surati* tavsifi asosida tayyorlangan.
