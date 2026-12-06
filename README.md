# Akış

Mac ve Windows için sade PDF ve metin okuma/düzenleme uygulaması. Dosyalar yerel olarak açılır; belge içeriği bir sunucuya gönderilmez. Temalar, yazı tipi, boyut, okuma hızı, son belge ve okuma konumu bu cihazda hatırlanır.

## Kullanım

- **Dosya aç:** PDF, UTF-8 TXT ve Markdown dosyaları. Sürükleyip okuma alanına bırakma da desteklenir.
- **Okuma / Düzenle:** Metin dosyaları doğrudan düzenlenir. PDF’de “Metni düzenle” çıkarılan metni açar; yeni PDF çıktısı sayfaları yeniden düzenler. Özgün PDF’nin sayfa içindeki metnini yerinde değiştirmez.
- **Not ekle:** PDF’ye bağlı notlar, kaydedilen PDF’nin sonundaki Notlar sayfalarında yer alır.
- **Kaydet:** TXT/Markdown, düzenlenen metinden PDF veya özgün PDF’nin notlu kopyası. Kaydetme iptal edilirse değişiklikler korunur. Hem PDF notları hem çıkarılmış metin değişmişse “Kaydet ve aç” bunları ayrı dosyalara kaydeder.
- **Görünüm:** Aydınlık, Kâğıt ve Gece temaları; metinlerde yazı boyutu ve Lora, Inter, Atkinson Hyperlegible, Merriweather yazı tipi seçimi; PDF’de yakınlaştırma. Gece ve Kâğıt temaları PDF sayfalarına da uygulanır; görseller de ekran üzerinde renk dönüşümünden geçer. Kaydedilen PDF’nin özgün renkleri korunur.
- **Otomatik kaydırma:** Oynat düğmesi veya Boşluk ile başlat/duraklat. Hız 60–450 kelime/dakika arasında ayarlanır. Sağ kenardaki dikey sürgüyü yukarı çekince hız artar, aşağı çekince azalır; odak modunda da kullanılabilir. Hızıma uyum sağla açıkken yalnızca yukarı tuşu hızı %10 azaltır, aşağı tuşu %5 artırır. Fare tekeri ve trackpad ile normal kaydırma hızı değiştirmez. Düzeltmeler arasında iki saniye beklenir; basılı tutulan tuş tekrarları hızı değiştirmez. Düzenlerken otomatik kaydırma durur.
- **Odak modu:** F ile açıp kapat. Okuma başladıktan üç saniye sonra oynatıcı, sağdaki hız sürgüsü, odak modundan çık düğmesi ve alttaki sayfa/yüzde çubuğu tamamen görünmez olur. Fare, trackpad veya klavye etkinliğinde geri gelir. Escape veya “Odak modundan çık” ile odak modunu kapat.
- **Kaldığın yer:** Uygulama yeniden açıldığında son belgeyi ve PDF’de sayfa içindeki, metinde paragraf içindeki okuma noktasını geri yükler. Dosya taşınmış, silinmiş veya değiştirilmişse uygulama belge açmadan boş okuma ekranında başlar; dosyayı yeniden açtığında okuma baştan başlar.
- **Yakınlaştırma:** Okuma sırasında +/− veya sayısal klavyedeki +/− ile belgeyi %60–200 arasında yakınlaştır. Mac dokunmatik yüzeyinde iki parmakla büyütme/küçültme hareketi ve Command+fare kaydırma desteklenir; normal kaydırma okumayı sürdürür. Yakınlaştırma menüleri büyütmez. Metin yazarken bu kısayollar devreye girmez.
- **Kısayollar:** Mac’te Command+O / Command+S; Windows’ta Ctrl+O / Ctrl+S.

## Paketleri açma

macOS için **Akis-1.2.2-arm64.dmg** (Apple Silicon) veya **Akis-1.2.2-x64.dmg** (Intel) dosyasını indir. DMG’yi aç, **Akis** uygulamasını **Applications** klasörüne sürükle. Paket notarized olmadığı için ilk açılışta macOS “doğrulanamadı” uyarısı gösterebilir; **Sistem Ayarları → Gizlilik ve Güvenlik → Yine de Aç** ile bir kez onayla. Terminal komutu gerekmez.

Windows için **Akis-Windows-Portable.exe** tek dosyalık sürümdür. Kurulum veya ZIP çıkarma gerekmez; dosyaya çift tıklayınca uygulama açılır. Gerekli dosyalar çalışırken her açılışa ait geçici bir klasöre çıkarılır, uygulama kapanınca bu klasör temizlenir. Tema ve hız tercihleri kullanıcı profilinde saklanır. Alternatif Windows ZIP paketini bir klasöre çıkarıp içindeki **Akis.exe** dosyasını açabilirsin; bu yöntemde yanındaki dosyalar aynı klasörde kalmalıdır.

Bu 1.2.2 sürümünde Windows paketi imzasız, macOS paketi ise yalnızca ad-hoc imzalıdır ve notarized değildir. Bu nedenle ilk açılışta işletim sistemi güvenlik uyarısı gösterebilir.

## Bu sürümün sınırları

Parola isteyen PDF’ler ve OCR desteklenmez. Taranmış PDF’ler sayfa olarak okunabilir; metin çıkarılamıyorsa düzenleme düğmesi kapanır. Çok sütunlu PDF’lerde çıkarılan metnin sırası her zaman özgün okuma sırasına uymayabilir. Dosya boyutu sınırı 100 MB, PDF sayfa sınırı 1000’dir. İlk PDF açılışında metin çıkarılması tamamlanana kadar yükleme göstergesi görünür. Görünür PDF sayfaları ve yakındaki sayfalar çizilir.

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
