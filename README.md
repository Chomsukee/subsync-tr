# SubSync TR 1.9.3

Stremio için Türkçe altyazı eklentisi. Bir film ya da dizi bölümü için Türkçe kaynak bulduğunda **Ana** ve **Alternatif** seçeneklerini sunar. Farklı bir disk zamanlaması doğrulanırsa **BluRay** seçeneği de görünür. Real-Debrid hesabı, yerel yapay zekâ modeli veya video dosyası gerektirmez.

## Bilgisayarda çalıştırma

1. Node.js 22 veya daha yeni bir sürüm kurun.
2. Projeyi indirip klasöründe `node server.mjs` komutunu çalıştırın. Harici paket gerekmez.
3. Stremio Desktop’ta eklenti arama alanına `http://127.0.0.1:17848/manifest.json` adresini yapıştırıp kurulumu onaylayın.
4. Video oynatırken sunucu açık kalsın. Durdurmak için Ctrl+C kullanın.

Sunucu yalnızca bu bilgisayarda dinler. Portu değiştirmek için `PORT` ortam değişkenini ayarlayın. Kendi HTTPS sunucunuzda çalıştırmak için `worker.mjs` içindeki `handle(request)` işlevine standart bir Request iletin. İstek adresinin kökü eklentinin erişilebilir adresi olmalıdır.

## Altyazı seçimi

Ana dosyanın puanını sürüm eşleşmesi, FPS, zamanlama uyumu, tutarlılık, kapsam ve metin kalitesi belirler. Eklenti uygun bir referans bulursa sabit gecikmeyi, hız farkını veya film boyunca birkaç kez değişen kaymaları düzeltebilir. Ses analizi yapmaz.

1.9.3 ile çevirmen notları süre kontrolünün dışında tutulur. Farklı WEB sürümleri zaman çizelgelerine göre karşılaştırılır. Disk sürümlerinde bölgesel düzeltmelerin son sahneleri kötüleştirip kötüleştirmediği kontrol edilir.

Eklenti aynı altyazının sabit bir farkla kaydırılmış kopyalarını ayırt eder. Film boyunca geçerli tek bir düzeltme bulunamadığında, benzer zamanlamaları bölümler hâlinde karşılaştırır. Düzeltmeyi hesaplarken ayırdığı repliklerle sonucu sınar. Başlangıç, orta ve son bölümlerdeki eşleşmeleri kontrol eder. Referans altyazı ile uyum, oynatılan videoyla tam senkron garantisi vermez.

BluRay eşleştirmesinde mevcutsa disk türü, kurgu, çözünürlük, dosya boyutu ve kare hızı kullanılır. Güvenilir bir alternatif bulunamazsa üçüncü seçenek gösterilmez.

Alternatif için önce farklı zamanlaması olan bir çeviri aranır. Tek kaynakta özgün satırlar ve süreler kullanılabilir. Bu durumda iki seçenek aynı görünebilir. Türkçe kaynak yoksa liste boş döner.

## Veri akışı

Arama için kullanıcı API anahtarı gerekmez. Eklenti OpenSubtitles v3, TR Altyazı, TheSubtitleDB ve OpenSubtitles PRO servislerine içerik kimliği, varsa sezon ve bölüm bilgisiyle istek gönderir. Cinemeta film süresi ve dizi kimliği sağlayabilir. İngilizce referans eksik olduğunda Gestdown dizi sorgusu yapılabilir. Dosya adı yerel eşleştirmede kullanılır. Stremio geçerli bir video özeti (videoHash) sağlarsa eklenti OpenSubtitles v3’e bu özet ve varsa dosya boyutuyla ek bir istek gönderir. Video ve ses aktarılmaz. Altyazılar geçici olarak bellekte tutulur. Kaynak servislerin erişilebilirliği değişebilir. Bu depo altyazı dosyası veya ortak bir sunucu adresi içermez.

## Yerel hafıza

Sonuçlar sunucu işleminin belleğinde tutulur. Sunucu kapanınca bu önbellek temizlenir. İsteğe bağlı SUBSYNC_CONFIG ortam değişkeni yerel tercihleri içeren bir JSON dosyasının yolunu alır. Bu dosyayı depo dışında tutun. Varsayılan kurulum için yapılandırma dosyası veya veritabanı gerekmez.

## Test

```sh
node --test
node stress.mjs
node extended-stress.mjs
```

Testler örnek ağ yanıtları kullanır. Hata bildirirken kişisel erişim bağlantılarını ve anahtarları paylaşmayın.

## Lisans

[MIT](LICENSE)
