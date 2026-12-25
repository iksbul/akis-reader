# Akış

Mac, Windows ve Android için sade PDF ve metin okuma/düzenleme uygulaması. Dosyalar yerel olarak açılır; belge içeriği bir sunucuya gönderilmez. Temalar, yazı tipi, boyut, okuma hızı, son belge ve okuma konumu bu cihazda hatırlanır. Mac ve Windows'ta masaüstü arayüzü, Android'de ise telefon için tasarlanmış sade mobil arayüz kullanılır.

## Kullanım

### Masaüstü (Mac ve Windows)

- **Dosya aç:** PDF, UTF-8 TXT ve Markdown dosyaları. Sürükleyip okuma alanına bırakma da desteklenir.
- **Okuma / Düzenle:** Metin dosyaları doğrudan düzenlenir. PDF’de “Metni düzenle” çıkarılan metni açar; yeni PDF çıktısı sayfaları yeniden düzenler. Özgün PDF’nin sayfa içindeki metnini yerinde değiştirmez.
- **Not ekle:** PDF’ye bağlı notlar, kaydedilen PDF’nin sonundaki Notlar sayfalarında yer alır.
- **Kaydet:** TXT/Markdown, düzenlenen metinden PDF veya özgün PDF’nin notlu kopyası. Kaydetme iptal edilirse değişiklikler korunur. Hem PDF notları hem çıkarılmış metin değişmişse “Kaydet ve aç” bunları ayrı dosyalara kaydeder.
- **Görünüm:** Aydınlık, Kâğıt ve Gece temaları; metinlerde yazı boyutu ve Lora, Inter, Atkinson Hyperlegible, Merriweather yazı tipi seçimi; PDF’de yakınlaştırma. Gece ve Kâğıt temaları PDF sayfalarına da uygulanır; görseller de ekran üzerinde renk dönüşümünden geçer. Kaydedilen PDF’nin özgün renkleri korunur.
- **Otomatik kaydırma:** Oynat düğmesi veya Boşluk ile başlat/duraklat. Hız 60–450 kelime/dakika arasında ayarlanır. Sağ kenardaki dikey sürgüyü yukarı çekince hız artar, aşağı çekince azalır; odak modunda da kullanılabilir. Hızıma uyum sağla açıkken yalnızca yukarı tuşu hızı %10 azaltır, aşağı tuşu %5 artırır. Fare tekeri ve trackpad ile normal kaydırma hızı değiştirmez. Düzeltmeler arasında iki saniye beklenir; basılı tutulan tuş tekrarları hızı değiştirmez. Düzenlerken otomatik kaydırma durur.
- **Odak modu:** F ile açıp kapat. Okuma başladıktan üç saniye sonra oynatıcı, sağdaki hız sürgüsü, odak modundan çık düğmesi ve alttaki sayfa/yüzde çubuğu tamamen görünmez olur. Fare, trackpad veya klavye etkinliğinde geri gelir. Escape veya “Odak modundan çık” ile odak modunu kapat.
- **Kaldığın yer:** Uygulama yeniden açıldığında son belgeyi ve PDF’de sayfa içindeki, metinde paragraf içindeki okuma noktasını geri yükler. Masaüstünde dosya taşınmış, silinmiş veya değiştirilmişse uygulama belge açmadan boş okuma ekranında başlar; dosyayı yeniden açtığında okuma baştan başlar. Android’de belgenin bir kopyası uygulama deposunda tutulduğu için son belge her zaman yeniden açılabilir.
- **Yakınlaştırma:** Okuma sırasında +/− veya sayısal klavyedeki +/− ile belgeyi %60–200 arasında yakınlaştır. Mac dokunmatik yüzeyinde iki parmakla büyütme/küçültme hareketi ve Command+fare kaydırma desteklenir; normal kaydırma okumayı sürdürür. Yakınlaştırma menüleri büyütmez. Metin yazarken bu kısayollar devreye girmez.
- **Kısayollar:** Mac’te Command+O / Command+S; Windows’ta Ctrl+O / Ctrl+S. Klavye kısayolları Android’de kullanılmaz.

### Android (mobil arayüz)

- **Sade okuma ekranı:** Metin ekran genişliğine sığar; yatay kaydırma veya kırpılan satır olmaz. PDF'deki satır, paragraf ve sayfa ayrımları korunur; metin kendiliğinden paragraflara bölünmez. Varsayılan okuma biçimi sayfanın aşağı doğru sürekli kaymasıdır; `%X okundu` göstergesi ve ilerleme çubuğu kaydırdıkça güncellenir.
- **Sayfa sayfa isteğe bağlı:** Ayarlar panelindeki **Okuma biçimi** bölümünden `Sayfa sayfa` seçilirse metin sütunlara bölünür, `Sayfa X / Y` göstergesi kullanılır ve yatay kaydırma sayfa değiştirir. Varsayılan `Kaydırma` seçeneğine dönüldüğünde okunan yer korunur.
- **Yazı boyutu:** İki parmakla büyütme/küçültme veya ayarlar panelindeki A−/A+ düğmeleri yalnızca metni büyütür (16–34 px); metin yeniden akar, içerik uzar ve okunan yer korunur.
- **Hız okları:** Sağ kenardaki dikey iki ok okuma hızını 15 kelime/dk adımlarla artırır veya azaltır (60–450 kelime/dk). Hız uygulama yeniden açıldığında korunur.
- **Otomatik kaydırma:** Alt çubuktaki oynat/duraklat düğmesi içeriği kelime/dk hızına göre aşağı kaydırır ve belgenin sonunda durur. Metne dokunmak veya kaydırmak oynatmayı duraklatır. `Sayfa sayfa` biçiminde sayfaları kelime/dk hızına göre çevirir; önceki/sonraki düğmeleri ve yatay kaydırma hareketi sayfa değiştirir.
- **Alt çubuk:** Kaydırma biçiminde önceki/sonraki düğmeleri bir ekran yukarı/aşağı kaydırır.
- **Belge açma ve kaydetme:** PDF, UTF-8 TXT ve Markdown dosyaları sistem dosya seçicisinden açılır. Kaydetme, Android'in paylaş/kaydet sayfasını açar; PDF'ler özgün baytlarıyla, metinler UTF-8 olarak kaydedilir. Paylaşım yolu 60 MB ile sınırlıdır.
- **Ayarlar paneli:** Alttan açılan panelden okuma biçimi (Kaydırma / Sayfa sayfa), Aydınlık/Kâğıt/Gece teması, Kitap/Sade/Berrak yazı tipi ve yazı boyutu seçilir; başka belge açılabilir veya belge kaydedilebilir. Panel arka plana dokununca, kapat düğmesiyle veya geri tuşuyla kapanır.
- **Kaldığın yer ve geri tuşu:** Son belge ve okuma konumu uygulama deposunda (IndexedDB) tutulur; uygulama yeniden açıldığında kaldığın yerden devam eder. Geri tuşu açık paneli kapatır, otomatik kaydırmayı durdurur; aksi halde konumu kaydedip uygulamadan çıkar.

## Paketleri açma

macOS için **Akis-1.4.2-arm64.dmg** (Apple Silicon) veya **Akis-1.4.2-x64.dmg** (Intel) dosyasını indir. DMG’yi aç, **Akis** uygulamasını **Applications** klasörüne sürükle. Paket notarized olmadığı için ilk açılışta macOS “doğrulanamadı” uyarısı gösterebilir; **Sistem Ayarları → Gizlilik ve Güvenlik → Yine de Aç** ile bir kez onayla. Terminal komutu gerekmez.

Android için **Akis-1.4.2-Android.apk** dosyasını indir. APK’yi telefonda aç ve **Bilinmeyen kaynaklardan yüklemeye izin ver** onayını ver; uygulama Android 6.0 ve üzerinde çalışır. Güncelleme için yeni APK’yi aynı şekilde yükle; okuma konumu ve son belge korunur.

Windows için **Akis-Windows-Portable.exe** tek dosyalık sürümdür. Kurulum veya ZIP çıkarma gerekmez; dosyaya çift tıklayınca uygulama açılır. Gerekli dosyalar çalışırken her açılışa ait geçici bir klasöre çıkarılır, uygulama kapanınca bu klasör temizlenir. Tema ve hız tercihleri kullanıcı profilinde saklanır. Alternatif Windows ZIP paketini bir klasöre çıkarıp içindeki **Akis.exe** dosyasını açabilirsin; bu yöntemde yanındaki dosyalar aynı klasörde kalmalıdır.

Bu 1.4.2 sürümünde Windows paketi imzasız, macOS paketi ise yalnızca ad-hoc imzalıdır ve notarized değildir. Android APK’si release anahtarıyla imzalanır ancak Google Play dışında dağıtıldığı için ilk kurulumda bilinmeyen kaynak onayı gerekir.

## Bu sürümün sınırları

Parola isteyen PDF’ler ve OCR desteklenmez. Taranmış PDF’ler sayfa olarak okunabilir; metin çıkarılamıyorsa düzenleme düğmesi kapanır. Çok sütunlu PDF’lerde çıkarılan metnin sırası her zaman özgün okuma sırasına uymayabilir. Dosya boyutu sınırı 100 MB, PDF sayfa sınırı 1000’dir. Android’de kaydetme, dosyayı paylaşım sayfasına hazırladığı için 60 MB ile sınırlıdır; daha büyük belgeler metin olarak kaydedilebilir. Çok büyük belgeler düşük belleğe sahip telefonlarda uygulamayı kapatabilir. İlk PDF açılışında metin çıkarılması tamamlanana kadar yükleme göstergesi görünür. Görünür PDF sayfaları ve yakındaki sayfalar çizilir.

## Geliştirme

Node.js 22.12+ ve npm veya pnpm gerekir. Kilit dosyası pnpm ile üretilmiştir.

```sh
pnpm install
pnpm exec electron --version
pnpm run build
pnpm start
```

Electron ikilisi indirilmemişse `node node_modules/electron/install.js` çalıştırılır. Arayüzü geliştirmek için `pnpm dev` ve başka bir terminalde `pnpm exec electron . --dev` kullanılır.

```sh
pnpm run package:mac
pnpm run package:mac-intel
pnpm run package:win
pnpm run package:win-portable
```

Paketler `dist-app/` içine yazılır. Tek dosyalık Windows çıktısı `dist-app/portable/Akis-Windows-Portable.exe` konumundadır. Mevcut Windows klasörünü tekrar derlemeden tek EXE yapmak için `node scripts/portable.mjs /tam/yol/Akis-win32-x64 /tam/yol/cikti` kullanılabilir. Dağıtılan uygulama yalnızca derlenmiş arayüz, yerel PDF worker/yazı tipleri ve Electron dosyalarını içerir. Üçüncü taraf lisansları `public/licenses.txt` içinde yer alır.

Android sürümü Capacitor ile mobil için tasarlanmış ayrı arayüzü kullanır; giriş noktası `src/boot.jsx` platforma göre mobil veya masaüstü arayüzünü yükler. Web çıktısını ve yerel Android projesini eşitlemek için:

```sh
pnpm run build
pnpm exec cap sync android
pnpm exec cap open android
```

Android Studio’da `assembleRelease` çalıştırıldığında APK `android/app/build/outputs/apk/release/` altına yazılır. Release imzası için `android/keystore.properties` dosyası gerekir; bu dosya ve anahtar deposu sürüm kontrolüne eklenmez. GitHub Actions’ta `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` ve `ANDROID_KEY_PASSWORD` gizli değerleri kullanılır. `v*` etiketiyle yayımlanan sürümlerde `.github/workflows/android-apk.yml` imzalı APK’yi ve SHA-256 dosyasını release sayfasına ekler.
