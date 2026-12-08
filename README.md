# Arena Atışma

Dostlarınla birgə və ya bir-birinizə qarşı oynaya biləcəyin 3D atışma oyunu. Birinci şəxs görünüşü, 10 silah, 3 rejim, 12 oyunçuya qədər.

## 1. Qurulum (2 dəqiqə)

1. [Node.js](https://nodejs.org) yüklə (18 və ya daha yeni versiya). Başqa heç nə quraşdırmaq lazım deyil.
2. Bu qovluqda terminal aç və yaz:

   ```
   node server.js
   ```
3. Brauzerdə `http://localhost:3000` aç. Adını yaz, **Oyuna qoşul** bas.

Server işə düşəndə konsolda "Eyni Wi-Fi-da" ünvanı da görünəcək.

> Oyun Chrome, Edge və ya Firefox ilə kompüterdə oynanır. 3D şəkil və kitabxana (Three.js) internetdən yüklənir, ona görə oynayarkən internet lazımdır.

## 2. Dostlar necə qoşulur?

**Eyni Wi-Fi-dasınızsa:** dostlar brauzerdə konsolda yazılan ünvanı açır, məsələn `http://192.168.1.15:3000`. Qoşula bilmirlərsə, kompüterin firewall-u 3000 portuna icazə verməlidir.

**Fərqli yerlərdəsinizsə (ən asan yol):** serveri öz kompüterində saxla və müvəqqəti açıq link yarat. Hesab açmaq lazım deyil:

```
cloudflared tunnel --url http://localhost:3000
```

([cloudflared yükləmə səhifəsi](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)). Verilən `https://....trycloudflare.com` linkini dostlara göndər. Alternativ: `ngrok http 3000`.

**Daimi server istəyirsənsə:** layihəni Render, Railway, Fly.io və ya istənilən Node.js hostinqinə yüklə. Start əmri `node server.js` olsun. Server `PORT` dəyişənini avtomatik oxuyur, `/health` ünvanı yoxlama üçündür.

## 3. Otaq və rejimlər

- **Otaq kodu** boş qalsa, yeni otaq yaranır və kod ekranın sol yuxarısında görünür. Ora klikləyin (və ya Esc basıb "Dəvət linkini kopyala") və dostlara göndərin. Link açılanda kod avtomatik yazılır.
- Dostlar eyni kodu yazıb qoşulur. Rejimi otağı yaradan seçir.

| Rejim | Qayda |
|---|---|
| Hamı hamıya qarşı | Hər kəs tək oynayır. 20 öldürməyə ilk çatan qalibdir. |
| Komanda döyüşü | Qırmızı və Mavi komandalar avtomatik bərabər bölünür. Öz komandana atəş zədə vurmur. 30 xala ilk çatan qalibdir. |
| Zombi salqını | Tək və ya dostlarla oynayırsan. Qaranlıq şəhərdə (160×160 m, 26 ev) 10 mərhələ zombidən sağ çıxmalısan. Pistoletlə başlayırsan, evlərdə silah, kask, bədənlik, dərman tap. Mərhələ bitəndə 18 saniyə fasilə olur, canın bərpa olunur, ölənlər canlanır, yerdəki əşyalar yenilənir. Zombi növləri: adi, qaçan (3-cü mərhələdən), tüpürən (4-dən), tank (6-dan). 5-ci və 10-cu mərhələdə BOSS var. 10-u keçsən qalibsən. Hamı ölsə oyun 1-ci mərhələdən yenidən başlayır. Əlavə imkanlar: **fənər** (L), **xal mağazası** (B): zombi öldürüb, mərhələ bitirib, dostu qaldırıb xal qazanırsan, xalla zədə/məqazin/doldurma/regenerasiya təkmilləşdirmələri, qumbara, tibbi çanta, kask və bədənlik alırsan. Ölən dostu **E basılı saxlayıb** 3 saniyəyə qaldıra bilərsən (qırmızı işıq sütunu məzarı göstərir). Hər mərhələdən sonra nəticə cədvəli çıxır. |
| Birgə | Hamınız birlikdə botlara qarşısınız. Dalğalar getdikcə güclənir. Ölən oyunçu növbəti dalğada canlanır. Hamı eyni anda ölsə oyun bitir. |

Raund bitəndən 8 saniyə sonra yeni oyun avtomatik başlayır.

## 3a. Xəritələr

Lobbidə otaq yaradanda xəritə seçilir (qoşulanlar otağın xəritəsini görür).

- **Arena**: böyüdülmüş beton meydança. Hər oyun başlayanda və hər ölümdən sonra **silah seçim ekranı** açılır: 1 tapança + 2 əsas silah seçirsən, "Başla" basırsan. Seçim yadda qalır. Birgə (bot) rejimi yalnız burada işləyir.
- **Açıq dünya**: 700×700 metrlik nəhəng ərazi (əvvəlkindən ~15 dəfə böyük), ~220 ev, kəndlər, meşələr, daşlar, qutular. Hamı **silahsız, kasksız, bədənliksiz** başlayır. Evlərin içində və qutuların yanında yerdə əşyalar var (~650 yer): 10 silah, 3 səviyyəli kask və bədənlik, tibbi çanta, bandaj, qumbara, tüstü, durbin, susdurucu. Üstünə yaxınlaşmaq kifayətdir, avtomatik götürülür. Götürülən əşya 45 saniyəyə yenidən çıxır. Ölən oyunçunun daşıdığı bütün silahlar, kaskı və bədənliyi düşür.
  - **3 slot:** eyni anda ən çox 3 silah daşıyırsan. Slotlar doludursa yerdəki silah götürülmür. **Q** (telefonda **AT** düyməsi) ilə əlindəki silahı yerə ata bilərsən, sonra başqasını götürərsən.
  - **Nadirlik:** silah nə qədər güclüdürsə, bir o qədər az tapılır (ən çox P92, ən az AWM).
- **Maşın** (açıq dünyada 8 ədəd): yaxınlaşıb **E** bas, minirsən. W/S qaz-əyləc, A/D sükan, Boşluq əl əyləci, yenə E ilə düşürsən. Maşınla adam vurmaq zədə verir. Telefonda ekrandakı **MİN/DÜŞ** düyməsi var.


## 4. İdarəetmə

| Düymə | İş |
|---|---|
| W A S D | hərəkət |
| Siçan | ətrafa baxmaq |
| Sol klik | atəş |
| Sağ klik | nişan almaq (snayperdə durbin) |
| Boşluq | tullanmaq (alçaq qutuların üstünə çıxmaq olar) |
| Ctrl (basılı saxla) + W | sürətli qaçış |
| W-ni 2 saniyə basılı saxla | **avtomatik qaçış** (aşağıya bax) |
| Shift (basılı saxla) | əyilmək: daha yavaş, amma hədəf kiçilir və güllələr üstündən keçə bilər |
| 1 - 0 və ya siçan çarxı | silah dəyişmək |
| G / H | qumbara / tüstü qumbarası |
| R | doldurmaq |
| Tab (basılı saxla) | xal cədvəli |
| Enter | söhbət |
| E | maşına min / maşından düş |
| B | mağaza (zombi rejimi) |
| L | fənər (zombi rejimi) |
| Q | silahı yerə at (açıq dünya, 3 slot) |
| F | əlindəki bomba/tüstüdən təsadüfi birini at (telefonda FIRLAT düyməsi). Tam ekran üçün ekrandakı ⛶ düyməsi və ya brauzerin F11-i |
| Esc | fasilə (buradan Ayarlara girmək olar) |

> Oyun açılmayanda ekranın altında qırmızı xəta yazısı çıxır. Server və oyun faylları fərqli versiyadadırsa, oyuna girəndə "FAYL UYĞUNSUZLUĞU" xəbərdarlığı görünür: bütün 5 faylı birlikdə yeniləyin.

## 5. Silahlar (10 ədəd)

| Silah | Zədə | Atəş | Dolu | Qeyd |
|---|---|---|---|---|
| P92 (tapança) | 22 | orta | 12 | dəqiq |
| Deagle | 46 | yavaş | 7 | güclü tapança |
| UZI | 10 | çox sürətli | 30 | yaxın məsafə, səpələnir |
| M416 | 14 | sürətli | 30 | ən universal |
| AKM | 19 | sürətli | 30 | M416-dan güclü, geri təpən çox |
| SKS | 36 | orta | 10 | dəqiq, uzaq məsafə (yarımavtomat) |
| M249 | 13 | sürətli | 75 | pulemyot, doldurması uzundur |
| S12K (pompalı) | 8 saçma x 11 | yavaş | 6 | yaxında çox güclü |
| Kar98k | 85 | çox yavaş | 5 | uzaq məsafə |
| AWM | 110 | çox yavaş | 5 | ən güclü snayper |

Silah dəyişmək: **1 2 3 4 5 6 7 8 9 0** düymələri və ya siçan çarxı. Telefonda yuxarıdakı rəqəmlərə toxunun.

## 6. Kask və bədənlik (3 səviyyə)

| Səviyyə | Kask | Bədənlik |
|---|---|---|
| 1 | 50 dayanıqlıq, zədənin 45%-ni udur | 60 dayanıqlıq, 35% |
| 2 | 90 dayanıqlıq, 60% | 100 dayanıqlıq, 50% |
| 3 | 130 dayanıqlıq, 75% | 150 dayanıqlıq, 65% |

Kask başa, bədənlik bədənə dəyən zədəni azaldır. Dayanıqlıq bitəndən sonra tam zədə keçir. Yüksək səviyyəli kask/bədənlik aşağıdakını əvəz edir. Eyni səviyyəni götürsəniz dayanıqlıq bərpa olur. Arenada hamı 2-ci səviyyə ilə başlayır, açıq dünyada heç nə olmadan. Botlarda kask və bədənlik yoxdur.

## 6b. Qumbaralar, əlavələr, müalicə

- **Qumbara (G)**: 3 saniyədən sonra partlayır, 8 metr radiusda zədə verir (yaxında öldürür). Divarlar partlayışı saxlayır, bədənlik zədəni azaldır. Öz qumbaranız sizə də zərər verir, komanda rejimində komanda yoldaşlarına verməz.
- **Tüstü qumbarası (H)**: 1,5 saniyədən sonra 15 saniyəlik tüstü buludu yaradır, görünüşü bağlayır.
- **Durbin**: nişan alanda (ADS) yaxınlaşdırma güclənir, istənilən silahla işləyir.
- **Susdurucu**: atəşi yalnız 28 metr yaxınlıqdakılar eşidir və görür, atəş alovu görünmür.
- **Tibbi çanta**: canı tam doldurur. **Bandaj**: +20 can.

Açıq dünyada bunların hamısı evlərdə və qutuların yanında tapılır. Arenada hər kəs 2 qumbara və 1 tüstü qumbarası ilə doğulur. Telefonda ekranın yuxarı sağında "BOMBA" və "TÜSTÜ" düymələri var (düzülüşü ayarlarda dəyişmək olar).

### Avtomatik qaçış

2 saniyə fasiləsiz irəli getsəniz, personaj özü qaçmağa başlayır və W-ni buraxsanız da qaçmağa davam edir. Geri getmək istəsəniz (S), əyilsəniz (Shift), nişan alsanız və ya divara dirənsəniz, normal yerişə keçir. Ayarlardan söndürmək olar.

## 6a. Ayarlar

Lobbidə "Ayarlar" düyməsi, oyun içində Esc → Ayarlar (telefonda ⚙ düyməsi):

- Səsləri ümumiyyətlə açıb bağlamaq və ümumi səs səviyyəsi
- Ayrıca: atəş səsləri, addım səsləri, zərbə/xəbərdarlıq səsləri
- Siçan həssaslığı
- Avtomatik qaçışı açıb bağlamaq
- Telefonda: **düymələrin yerini və ölçüsünü dəyişmək**. "Düymələrin yerini dəyiş" seçin, düyməni barmaqla istədiyiniz yerə sürüşdürün, aşağıdakı çubuqla böyüdün/kiçildin, "Hazır" basın. "Sıfırla" ilkin düzülüşü qaytarır.

Ayarlar brauzerdə yadda qalır.

## 7. Telefonda oynamaq

Telefonun brauzerində eyni linki açın, telefonu **üfüqi** tutun.

- Solda joystik: hərəkət. Sağ tərəfdə ekranı barmaqla sürüşdürün: ətrafa baxmaq.
- Düymələr: ATƏŞ, TULLAN, NİŞAN (aç/bağla), DOLDUR, ƏYİL (aç/bağla), QAÇ (aç/bağla), CƏDVƏL.
- Silah dəyişmək üçün yuxarıdakı silah adına toxunun.
- Android Chrome-da oyun tam ekrana keçir. iPhone-da Safari tam ekranı dəstəkləmir, ən yaxşı nəticə üçün "Paylaş → Ana ekrana əlavə et" ilə quraşdırıb oradan açın.
- Zəif telefonlarda kölgələr və şəkil keyfiyyəti avtomatik azaldılır.

## 8. Layihənin quruluşu

```
server.js          oyun serveri (asılılıqsız: HTTP + WebSocket + oyun qaydaları + botlar)
public/index.html  menyu və ekran interfeysi
public/client.js   3D müştəri (Three.js), idarəetmə, səs, HUD
public/shared.js   server və brauzerin ortaq istifadə etdiyi xəritə, silahlar, toqquşma hesabı
```

**Dəyişdirmək istəyirsənsə:** silahların rəqəmləri (`WEAPONS`) və xəritə (`addBox`, `sym` sətirləri) `public/shared.js` faylındadır. Qalib xalı və otaq ölçüsü `server.js`-in yuxarısındadır. Fayl dəyişəndən sonra serveri yenidən başladın.

## 9. Texniki qeydlər

- Hərəkət oyunçunun öz brauzerində hesablanır, atəş, zədə, öldürmə və xal isə serverdə. Server oyunçunun sürətini yoxlayır, amma bu, ciddi aldatma müdafiəsi deyil. Dost oyunları üçün yetərlidir.
- Gecikmə kompensasiyası yoxdur. İnternet üzərindən yüksək pinqlə (150 ms-dən çox) vurmaq çətinləşə bilər.
- Ctrl+W brauzer qısayolu olduğu üçün tam ekran açıq olmalıdır (menyudakı qutu). Tam ekranı söndürsəniz, Ctrl+W oyunu yox, brauzer səhifəsini bağlaya bilər.
- Fayllar GitHub-a `public` qovluğu olmadan, birbaşa kökə yüklənibsə də server işləyir.

## Telefon ayarları

Ayarlar pəncərəsində (⚙): baxış həssaslığı, nişan (ADS) həssaslığı, yuxarı-aşağı həssaslıq, sürətlənmə əyrisi, **giroskopla nişan almaq** (telefonu fiziki çevirərək; sağ-sol və yuxarı-aşağı tərsinə çevirmə seçimləri var, iPhone-da icazə soruşulur), düymələrin yerini və ölçüsünü dəyişmək.

## Dəqiqlik (nişan)
- İlk atəş, dayanmış və ya nişan (sağ düymə) alınmış vəziyyətdə güllə düz nişan nöqtəsinə dəyir.
- Sapma yalnız ardıcıl atəşdə, qaçarkən və havada artır; əyilmək və nişan almaq azaldır.
- Server hədəfi sənin gördüyün yerə qaytarır (gecikmə kompensasiyası), buna görə hərəkət edən düşmənə də nişan aldığın yerə dəyir.

## Xəritə və menyu
- Açıq dünya və zombi rejimində sol yuxarıda mini xəritə (radar) var: sən mərkəzdəsən, sarı ox baxış istiqamətidir, maşınlar mavi, zombilər yaşıl, boss qırmızıdır.
- **M** düyməsi və ya mini xəritəyə toxunmaq/klikləmək böyük xəritəni açıb bağlayır.
- Fasilə və Ayarlar pəncərəsində **Seçim ekranına qayıt** düyməsi var (telefonda dişli ⚙ → Ayarlar).

## Giroskop (yenilənib)
Giroskop artıq `deviceorientation` ilə telefonun baxış istiqamətini (ekrandan içəri) hesablayır və dəyişikliyi nişana tətbiq edir. Ekranın fırlanma bucağından asılı deyil: telefonu sola çevirsən sola, sağa çevirsən sağa, yuxarı qaldırsan yuxarı, aşağı endirsən aşağı baxır. Yalnız bu məlumat gəlmirsə köhnə `rotationRate` üsulu ehtiyat kimi işləyir. Bir ox tərsdirsə, Ayarlarda "tərsinə" qutularından birini işarələ.

## Telefon: silah slotları
1/2/3 slot düymələri (ekranın yuxarı ortasında) artıq toxunuşa cavab verir: əvvəl şəffaf baxış sahəsi 2 və 3-cü düymənin üstünü örtürdü. Atəş düyməsinə qısa toxunuş da artıq atəş edir.

## Telefon: silah dəyişmək
Sağ tərəfdə (FIRLAT düyməsinin altında) böyük **SİLAH DƏYİŞ** düyməsi var: hər toxunuşda növbəti slotdakı silaha keçir. Yuxarı ortadakı 1/2/3 yazılarına toxunmaq da işləyir. Düymənin yerini Ayarlar → düymələri dəyiş bölməsindən sürüşdürə bilərsən.

## Donma (görünüşü pisləşdirmədən)
- Qrafika standart olaraq **Yüksək**dir (kölgələr, kənar hamarlaşdırma və ekran həlli əvvəlki kimi).
- Kölgə xəritəsi hər kadr yox, hər 2-ci kadrda (və ya oyunçu 2 m yerini dəyişəndə) yenilənir: gözlə fərq görünmür, GPU yükü azalır.
- Açıq dünyanın birləşdirilmiş hissələri 110 m-dən 48 m-ə kiçildildi: görünməyən və kölgə qutusundan kənar hissələr tam çəkilmir.
- Statik dünya obyektlərinin matrisləri hər kadr yenidən hesablanmır.
- İstəyə bağlı: Ayarlar → Qrafika keyfiyyəti → "Avtomatik" donanda keyfiyyəti özü aşağı salır; "Orta/Aşağı" əl ilə seçilir.

## Battle Royale (açıq dünyanı əvəz edir)
- Giriş ekranında rejim: **Battle Royale**. Xəritə avtomatik açıq dünya (island) olur; köhnə "Açıq dünya" seçimi çıxarılıb.
- **İsınma (30 san):** hamı xəritənin təsadüfi yerində doğulur, silah/kask/bədənlik axtarır, maşın sürür. Bu müddətdə atəş və zərər yoxdur.
- **Matç:** sayğac bitəndə boş yerlər botlarla doldurulur (cəmi 8 nəfər), buna görə tək də oynamaq olur. Qırmızı zona mərhələlərlə daralır (5 mərhələ); zonadan kənarda hər saniyə zərər alırsan və zərər mərhələ artdıqca güclənir.
- Zonanı görmək üçün: göydən qırmızı divar, mini xəritədə qırmızı örtük (ağ dairə = növbəti zona). **M** böyük xəritəni açır.
- Ölən oyunçu yenidən doğulmur (matç bitəndə yeni matç başlayır); ekranda "Eliminasiya: #yer" yazılır. Son sağ qalan **qalib** olur.
- Silahlar yerdən götürülür, yer təzələnmir (hər silah/dəstək bir dəfə). Ölən botlar bəzən silah buraxır.
- Matçdan sonra otaq özü yenidən 20 saniyəlik isınma ilə başlayır.
- Matç gedərkən sonradan qoşulan oyunçu növbəti matçı gözləyir. Versiya 9: bütün fayllar yenilənməlidir.

## Yeni: rütbə, tapşırıqlar, dəri, zombi məzmunu, çat (versiya 10)
**Rütbə və tapşırıqlar** (giriş ekranı → "Tapşırıqlar · rütbə · dəri")
- XP: öldürmə +10, baş atışı +5, zombi +4, boss +50, mərhələ +10…+60, matç sonu +20, qələbə +100.
- 60 səviyyə, 11 rütbə (Əsgər → General). Hər gün 3 gündəlik, hər həftə 3 həftəlik tapşırıq (öldür, baş atışı, zombi, mərhələ, qələbə, Battle Royale top-3…). Tamamlayanda əlavə XP.
- Gedişat bu cihazda brauzerdə saxlanılır (başqa cihaza keçmir).

**Dəri və aksesuar** (səviyyə ilə açılır)
- Silah dəriləri: Standart, Kamuflyaj (2), Səhra (4), Neon (8), Buz (12), Qan (16), Qızıl (22), Karbon (30). Dəri baxış modelində və digər oyunçuların əlindəki silahda görünür.
- Aksesuarlar: Tutacaq (2: geri təpmə −30%, sapma −15%), Uzun maqazin (5: +40%), Lazer (9: qucaqdan atəşdə sapma −25%).

**Zombi rejimi**
- Yeni zombilər: **Partlayan** (3-cü mərhələdən; yaxınlaşıb partlayır, öldürəndə də kiçik partlayış verir və yanındakı zombilərə zərər vurur), **Zəhərli** (5-ci mərhələdən; öləndə 7 saniyəlik zəhər buludu qoyur).
- Mağazada (B): **Sirli qutu** (950 xal, təsadüfi silah; slotlar doludursa əlindəkini əvəz edir) və **Silah təkmilləşdirmə ★** (2500 xal, əlindəki silah: zədə +60%, maqazin +30%).

**Səs çatı (ping)**
- **V** (telefonda **ÇAT** düyməsi) panel açır; 1–6 və ya toxunuşla seç: Bura get, Diqqət düşmən, Kömək lazım, Silah burada, Təhlükə, Təşəkkürlər. Baxdığın yerdə rəngli işarə və məsafə görünür, komanda yoldaşları səs siqnalı və səsli oxunuş (Ayarlarda söndürmək olar) eşidir. Komanda döyüşündə yalnız öz komandana, birgə və zombi rejimində hamıya gedir; "Hamı hamıya" və Battle Royale-də söndürülüb.

## Sürətli oyun, açıq otaqlar, izləmə, öyrədici, dəvət

- **Sürətli oyun**: lobidə seçilmiş rejim üçün ən dolu açıq otağa qoşulur; yoxdursa yeni açıq otaq yaradır.
- **Açıq otaqlar**: lobidə siyahı (6 saniyədən bir yenilənir), klik edəndə qoşulur. Server `GET /rooms` JSON qaytarır. Yalnız kodsuz (təsadüfi kodlu) otaqlar siyahıda görünür; özün kod yazaraq açdığın otaq gizlidir. Gedən Battle Royale otaqlarına qoşulmaq olmur.
- **İzləmə**: BR, Zombi və Birgə rejimdə ölən oyunçu sağ qalanı üçüncü şəxsdən izləyir. ◀ ▶ düymələri və ← → (A/D) ilə növbəti oyunçuya keç.
- **Öyrədici**: ilk dəfə oyuna girəndə 4 səhifəlik qısa izah (telefon və kompüter üçün ayrı). Ayarlardan "Öyrədicini yenidən göstər".
- **Dəvət linki**: yuxarı soldakı koda klik edib `?room=KOD` linkini kopyala; link açılanda otaq və (varsa `&mode=`) rejim avtomatik doldurulur.

## Yenidən qoşulma, hərəkət yoxlaması, oyun sonu statistikası (VERSION 11)

- **Avtomatik yenidən qoşulma**: bağlantı kəsiləndə (şəbəkə dəyişməsi, ekranın sönməsi) oyunçu serverdə 25 saniyə saxlanılır. Klient eyni otağa gizli açarla (`tok`) 12 dəfəyə qədər yenidən qoşulmağa çalışır; mövqe, can və silahlar qalır. 25 saniyədən sonra oyunçu otaqdan çıxarılır. Menyu düyməsi `bye` göndərir və oyunçu dərhal çıxır.
- **Hərəkət yoxlaması (server)**: sürət büdcəsi (uzunmüddətli orta ≤ 10.6 m/s), saniyədə ~40-dan çox hərəkət mesajı qəbul edilmir, ani yuxarı qalxma məhdudlaşdırılır, mövqe divarlardan kənara itələnir (`S.resolve`). Atəş əvvəlki kimi serverdə yoxlanır.
- **Oyun sonu statistikası**: matç bitəndə öldürmə, ölüm, dəqiqlik, baş atışı, vurulan zərər, ən çox işlədilən silah və vaxt göstərilir.
- `GET /rooms` yalnız canlı oyunçusu olan açıq otaqları göstərir.

## Realistik görünüş

Standart olaraq açıqdır; Ayarlar → Qrafika → "Realistik görünüş" ilə söndürülür (menyuya qayıdanda tətbiq olunur).

- **İşıq**: sRGB rəng axını və filmik (ACES) ton xəritəsi, günəş/səma işığı yenidən tənzimlənib, gecə zombi xəritəsi mavi tonda, ağız alovu şüalı tekstura ilə.
- **Materiallar**: yer, divar, yeşik, konteyner və evlərdə tekstura rəngindən çıxarılan bump xəritəsi (çatlar, tikişlər işığa reaksiya verir). Telefonda performans üçün bump söndürülüb.
- **Silahlar**: PBR metal/plastik/taxta, səma əksi (PMREM), yumrulanmış kənarlar.
- **Əsgər və zombilər**: yumrulanmış gövdə, silindrik qol-ayaq, sferik baş, boyun, daha təbii rənglər.
- **Kamera**: yüngül vinyet.
- Gizli açarlar (localStorage): `arena-bump=0/1`, `arena-tm=0` (ton xəritəsini söndür), `arena-real=0`.
- Proqram təminatı (software) renderində realistik rejim köhnəyə görə ~1.4-1.8 dəfə yavaş ölçüldü; real GPU-da fərq daha kiçik gözlənilir, amma ölçülməyib.

## Hesab, çat, şikayət

- **Hesab**: lobidə "Hesab · giriş". Ad (3-14 simvol) və parol (min. 6) ilə qeydiyyat/giriş. Parol `scrypt` ilə hash olunur, düz mətn saxlanmır. Rütbə, dəri və tapşırıqlar (4 saniyə gecikmə ilə) serverə yazılır; başqa cihazdan girəndə yüklənir. Qeydiyyatlı ad qonaq tərəfindən istifadə edilə bilməz. Giriş cəhdləri məhdudlaşdırılıb (6/10 dəq), qeydiyyat IP başına saatda 5.
- **Saxlama**: `data/accounts.json` (qovluğu `DATA_DIR` mühit dəyişəni ilə dəyişmək olar). **Render-in pulsuz planında disk hər deploy-da sıfırlanır**, hesablar itə bilər. Daimi saxlama üçün Render Disk qoşub `DATA_DIR`-i ora yönəlt. Sıfırlanma halında oyun xəbərdarlıq verir; irəliləyiş cihazda qalır və yeni hesab açanda serverə yenidən yazılır.
- **Ehtiyat kodu**: "Kodu kopyala" rütbə və dərilərin `ARENA1....` kodunu verir, "Kodu yüklə" ilə başqa cihazda bərpa olunur (hesabdan asılı deyil).
- **Çat**: kompüterdə Enter, telefonda "YAZI" düyməsi. Server tərəfində 10 saniyədə 5 mesaj limiti.
- **Oyunçular**: fasilə menyusunda və telefonda "OYUNÇULAR" düyməsi ilə siyahı: **Sus** (öz tərəfində mesajları gizlədir, yadda qalır) və **Şikayət**. Otaqdakı insanların yarısı (minimum 3 nəfər) şikayət etsə oyunçu otaqdan çıxarılır və IP/hesab üzrə 10 dəqiqə qoşula bilmir.
- Qeyd: oyun müştəri tərəfli olduğu üçün rütbə/XP saxtalaşdırıla bilər; hesab yalnız saxlama və köçürmə üçündür.

## Görünüş: binalar, ağaclar, şəhər, maşın

- Evlər: qapı/pəncərə çərçivələri, şüşə, sökük, dam kənarı, baca, qapı pilləsi (yalnız görünüş; toqquşma dəyişməyib). `shared.js` indi `map.openings` yazır.
- Ağaclar: çoxpilləli şam, yumru çətirli yarpaqlı ağac, konus gövdə.
- Uzaq şəhər: mərtəbəli şüşə fasad, yanan pəncərələr, dam avadanlığı; dağlar qayalıq və qarlı.
- Maşın: yumrulanmış gövdə, yamaclı şüşə, təkər və disk, faralar, güzgü.

## Hesab: saxlanma, bərpa kodu, XP yoxlaması
**Daimi saxlanma (Render pulsuz plan diski sıfırlanır).** Hesablar GitHub Gist-də saxlanır:
1. github.com/gists → **secret** gist yarat, fayl adı `accounts.json`, məzmun `{}`.
2. GitHub → Settings → Developer settings → Personal access tokens → yalnız **gist** icazəsi olan token yarat.
3. Render → Environment: `GIST_ID` (gist-in URL-dəki id-si) və `GITHUB_TOKEN` əlavə et. Redeploy.
Bu iki dəyişən yoxdursa server köhnə qaydada `DATA_DIR/accounts.json` faylına yazır (Render-də itə bilər). Server Gist-i oxuya bilməyincə heç nə yazmır (mövcud hesabları əzməmək üçün), 30 san-dən bir təkrar cəhd edir. Yazma 6 san gecikməylə toplu edilir.

**Bərpa kodu.** Qeydiyyatda bir dəfə göstərilir (`XXXX-XXXX-XXXX-XXXX`). Parolu unutsan giriş pəncərəsində "Parolu unutdum" → ad + kod + yeni parol. Kod bir dəfəlikdir: istifadə olunanda yenisi verilir, bütün köhnə sessiyalar ləğv olunur. Daxil olmuş istifadəçi parametrlərdən yeni kod yarada bilər. Server yalnız kodun hash-ini saxlayır.

**XP yoxlaması (server tərəfi).** Müştəri XP göndərir, server qəbul etdiyini qaytarır:
- Serverin özü gördüyü hadisələr (öldürmə, dalğa, oyun sonu) büdcə yığır.
- İlk saxlamada köhnə (hesabsız) irəliləyiş üçün birdəfəlik `MIGRATE_CAP = 8000` XP.
- Gündəlik tapşırıq büdcəsi `QUEST_DAY = 1200` XP (UTC günü).
- Büdcədən çox və ya köhnə cihazdan gələn geri qaytarma rədd edilir.
**Məhdudiyyət:** bu saxtakarlığı tam bağlamır, yalnız XP-ni xeyli çətin və məhdud edir (hərəkət client-authoritative qalır).

**Çat:** Esc (göstərici kilidi açılanda), çöldə klik və ya klaviatura bağlananda (telefon) çat sahəsi avtomatik bağlanır.

## Bayraq tutma (CTF)
Otaq yaradanda rejim: "Bayraq tutma". Arena xəritəsi, Qırmızı (şimal, z=-39) və Mavi (cənub, z=+39) bazalar.
- Düşmən bayrağına toxun → götürürsən. Öz bazana, **öz bayrağın yerində olarkən**, apar → komandaya 1 xal.
- Daşıyıcı ölsə, çıxsa və ya bağlantısı kəssə bayraq düşür. Düşmən bayrağına toxunsa 20 saniyədən sonra özü qayıdır; öz komandanın düşmüş bayrağına toxunsan dərhal yerinə qayıdır.
- 3 xal toplayan komanda qalib. Vaxt 10 dəq; bitəndə çox xalı olan qalib, bərabərdirsə bərabərlik.
- Ekranda bayraqların məsafə işarəsi və göy şüası var. Öldükdən sonra öz bazada, yükləmə seçimindən sonra canlanırsan.
- Şəkil: server `ctfLogic`, klient `updateFlags`. Xallar komanda xallarıdır (öldürmə sayılmır).

## Ana menyu (lobi)
Oyun açılanda real oyunlardakı kimi ana menyu görünür:
- **Üstdə:** logo, rütbə/XP kartı, "Hesab", "Tapşırıqlar · rütbə · dəri", "Ayarlar".
- **Solda:** seçilmiş rejimin böyük şəkli, adı, qısa izahı və etiketləri (xəritə, oyunçu sayı, hədəf). Altında 6 rejim kartı: karta toxunanda rejim seçilir. Son seçim yadda qalır.
- **Sağda:** ad, böyük **OYNA** düyməsi (açıq otaq varsa ona, yoxdursa yeni otağa qoşur), otaq kodu, açıq otaqlar, xəritə, həssaslıq, tam ekran.
- Telefonda (üfüqi) iki sütun saxlanır, OYNA düyməsi yuxarıda görünür. Çox dar ekranda sütunlar alt-alta düzülür.
- Şəkillər **layihənin kökündə** olmalıdır (GitHub-da `server.js` ilə eyni qovluq): `mode-ffa.jpg`, `mode-tdm.jpg`, `mode-ctf.jpg`, `mode-coop.jpg`, `mode-br.jpg`, `mode-zombie.jpg` (960×540). Yüklənməsə şəkil yerində rəngli fon qalır, oyun işləyir.
- Köhnə `<select id="mode">` gizli saxlanır, kodun qalan hissəsi onunla işləyir.
