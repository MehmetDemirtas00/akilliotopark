# AGENTS.md — YOBÜ M.M.F. Pilot Akıllı Otopark ve Dinamik Yönlendirme Sistemi

Bu belge, **Yozgat Bozok Üniversitesi – Erdoğan Akdağ Kampüsü | Mühendislik-Mimarlık Fakültesi (M.M.F.) Pilot Akıllı Otopark ve Dinamik Yönlendirme Sistemi** web uygulamasının değişmez mühendislik, mimari, veri ve arayüz kurallarını sabitler. Proje üzerinde yapılacak tüm geliştirmeler bu kurallara birebir bağlı kalmalıdır.

---

## 1. Proje ve Mekânsal Planlama Kuralları (Pafta 1 & Pafta 6)

- **Proje Adı:** Yozgat Bozok Üniversitesi – Erdoğan Akdağ Kampüsü | Mühendislik-Mimarlık Fakültesi (M.M.F.) Pilot Akıllı Otopark ve Dinamik Yönlendirme Sistemi
- **Ölçek ve Alan:** Tekil pilot açık otopark; yaklaşık **832 m²** (**52.00 m × 16.00 m**), ortada **6.00 m** tek yönlü sirkülasyon koridoru.
- **Toplam Kapasite:** **32 Park Cebi**
  - **30 Standart Cep:** `2.50 m × 5.00 m` (`P-03 .. P-32`)
  - **2 Engelli Cebi:** `3.50 m × 5.00 m` (`P-01`, `P-02`)
- **2D Kroki Yerleşim Düzeni:**
  1. **En Üst:** `MÜHENDİSLİK-MİMARLIK FAKÜLTESİ BİNASI`, ortada `Ana Giriş` ve boydan boya `Yaya Bağlantı Yolu`.
  2. **Üst Sıra (`P-01 .. P-16`):** `P-01` ve `P-02` mavi Engelli Park Yeri. Başlangıçta **6 boş, 10 dolu**.
  3. **Orta Koridor (`6.00 m`):** Soldan `ARAÇ GİRİŞİ` (Giriş Bariyeri + Akıllı Giriş Tabelası) → sağa doğru `TEK YÖNLÜ SİRKÜLASYON AKIŞI` okları → sağdan `ARAÇ ÇIKIŞI`.
  4. **Alt Sıra (`P-17 .. P-32`):** Başlangıçta **5 boş, 11 dolu**.
  5. **En Alt:** `Kampüs İçi Ring Yolu (Atatürk Yolu)`, ölçek çubuğu (`0 - 5 - 10 - 20 m`) ve Kuzey oku (`K`).

---

## 2. Kesin Başlangıç Durumu (Immutable Initial Snapshot)

Uygulama açıldığında ve sıfırlandığında aşağıdaki başlangıç dağılımı eksiksiz sağlanmalıdır:

- **Toplam:** `32`
- **Dolu (`DOLU`):** `21`
- **Boş (`BOS`):** `11`
- **Engelli Boş:** `1` (`P-02` boş, `P-01` dolu)
- **Doluluk Oranı:** `%65.6` (`21 / 32 = 65.625%`)
- **Başlangıçta BOŞ Olan 11 Cep:**
  - **Üst Sıra (6 adet):** `P-02` (Engelli Boş), `P-04`, `P-08`, `P-10`, `P-11`, `P-15`
  - **Alt Sıra (5 adet):** `P-19`, `P-20`, `P-22`, `P-25`, `P-32`
- **Başlangıçta DOLU Olan 21 Cep:** `P-01` (Engelli Dolu) dahil kalan tüm cepler (`P-01, P-03, P-05, P-06, P-07, P-09, P-12, P-13, P-14, P-16, P-17, P-18, P-21, P-23, P-24, P-26, P-27, P-28, P-29, P-30, P-31`).

---

## 3. Donanım Mimarisi ve Gizlilik Kısıtlaması

- **ESP32 Sensor Node Dağılımı (4 Node × 8 Cep = 32 Cep):**
  - `NODE-1`: `P-01 .. P-08`
  - `NODE-2`: `P-09 .. P-16`
  - `NODE-3`: `P-17 .. P-24`
  - `NODE-4`: `P-25 .. P-32`
- **Bileşenler:** `32× HC-SR04` ultrasonik mesafe sensörü, `32× Kırmızı/Yeşil LED` + `220 Ω` direnç, `5V/2A` besleme, `Kampüs Wi-Fi`.
- **KRİTİK GİZLİLİK KISITLAMASI:** Sistemde **kamera veya plaka tanıma (HGS) kesinlikle yoktur**. Kişisel veri gizliliği ilkesi gereği yalnızca temassız HC-SR04 ultrasonik mesafe algılama kullanılır. Kullanıcı arayüzünde (`index.html`, `app.js`, `data.js`) kamera, plaka tanıma veya HGS ifadeleri hiçbir yerde yer almamalıdır.

---

## 4. Mühendislik ve Yazılım Mantığı Kuralları

### 4.1 Tek Doğru Kaynak (Single Source of Truth)
- `Toplam`, `Boş`, `Dolu`, `Rezerve`, `Engelli Boş`, `Üst Sıra Boş`, `Alt Sıra Boş`, `Node bazlı sayımlar` ve `Doluluk Oranı` **asla** manuel `+1 / -1` sayaç değişkenleriyle tutulmaz.
- Her durum değişikliğinde tüm metrikler doğrudan 32 park cebinin güncel durum dizisinden (`spots`) tek bir merkezi fonksiyonla (`computeMetrics`) hesaplanır.
- Sabit değişmez (invariant): `dolu + bos + rezerve === 32`.

### 4.2 HC-SR04 Sensör Eşik ve Gürültü Filtresi
| Koşul | Karar | LED Durumu | Sunucu Paketi |
| :--- | :--- | :--- | :--- |
| `mesafe <= 0` (örn. `-1.0 cm`) | Geçersiz ölçüm / Yankı hatası | Önceki durum korunur | **Gönderilmez** (`Gürültü/Hatalı Ölçüm Filtrelendi` logu yazılır) |
| `0 < mesafe < 10.0` | `DOLU` | Kırmızı LED AKTİF, Yeşil SÖNÜK | HTTP POST JSON gönderilir |
| `10.0 <= mesafe <= 15.0` | Histerezis (Ölü Bant) | Önceki durum korunur | Durum değişimi bastırılır, loglanır |
| `mesafe > 15.0` | `BOS` | Yeşil LED AKTİF, Kırmızı SÖNÜK | HTTP POST JSON gönderilir |

- **Şeffaf Ölçek Notu:** Arayüzde şu bilgi açıkça belirtilir:
  > `<10 cm / >15 cm değerleri Wokwi prototip/maket eşikleridir; gerçek sahada 2.20 m üst montaj bandına ölçeklenir.`

### 4.3 Tek JSON Protokolü
Sensör düğümlerinden sunucuya giden paket biçimi sabittir:
```json
{"node_id":"NODE-1","spot_id":"P-04","distance_cm":6.8,"status":"DOLU"}
```
`status` alanı yalnızca `"DOLU"` veya `"BOS"` değerlerini alır.

### 4.4 15 Dakikalık Rezervasyon ve Yetkisiz Park İhlali
- Boş bir park cebi doğrudan haritadan tıklanarak veya `"En Yakın Boş Cebi Öner"` (Standart / Engelli filtresi, fakülte `Ana Giriş` noktasına en yakın boş cep) üzerinden **15:00** dakikalık geri sayımla rezerve edilebilir.
- Sunum ve test kolaylığı için aktif rezervasyonda **"Süreyi 5 sn'ye Hızlandır"** düğmesi bulunur.
- Süre `00:00` olduğunda sürücü gelmemişse cep otomatik olarak `BOS` durumuna döner ve loga kaydedilir.
- **"Geldim / Parkı Onayla"** düğmesi rezervasyonu tamamlayıp cebi `DOLU` durumuna geçirir.
- **Yetkisiz Park İhlali:** Sürücü `"Geldim / Parkı Onayla"` demeden rezerve cebe sensörden `DOLU` (`0 < mesafe < 10.0`) verisi gelirse:
  1. Sistem bunu yetkisiz park ihlali olarak yakalar ve ilgili cebi `DOLU` yapar.
  2. Kullanıcıya canlı ihlal bildirimi gösterir.
  3. Rezervasyonu aynı tipteki (`STANDART` veya `ENGELLI`), fakülte ana girişine en yakın başka bir boş cebe otomatik olarak aktarır.
  4. Olayı detaylı biçimde sistem loguna yazar.

---

## 5. Arayüz, Tasarım ve Dağıtım Kuralları

- **Teknoloji Yığını:** Saf HTML5 + CSS3 + Vanilla JavaScript (ES6). Sıfır harici kütüphane, sıfır CDN bağımlılığı, sıfır derleme (build) adımı.
- **Dosya Yolları:** Tüm referanslar göreceli (`style.css`, `data.js`, `app.js`) olmalıdır; hem yerel `index.html` açılışında (`file://`) hem de GitHub Pages'te sorunsuz çalışmalıdır.
- **Görsel Kimlik:** Kurumsal lacivert (`#0F2A4A`), temiz beyaz/açık gri zemin (`#F4F6F9` / `#FFFFFF`), yüksek kontrastlı LED renkleri (Yeşil `#16A34A`, Kırmızı `#DC2626`, Sarı/Turuncu `#D97706`, Engelli Mavi `#2563EB`), tamamen Türkçe ve mobil uyumlu düzen.
- **4 Sekme Yapısı:**
  1. `Canlı Otopark Haritası`
  2. `Yönetici Paneli`
  3. `Wokwi Sensör Simülatörü & Test`
  4. `Sistem Mimarisi & Proje Hakkında`

---

## 6. Proje Ekibi

| Ad Soyad | Öğrenci No | Bölüm | Görev |
| :--- | :--- | :--- | :--- |
| Hamza Yeşilyurt | 16008124062 | Bilgisayar Mühendisliği | Algoritma Tasarımı ve Veri Mantığı |
| Mehmet Demirtaş | 16008124061 | Bilgisayar Mühendisliği | Sistem Kodlaması ve Arayüz |
| Büşra Meral | 16006124008 | Elektrik-Elektronik Mühendisliği | Donanım ve Sensör Altyapısı |
| Ayça Çakır | 16005124014 | Şehir ve Bölge Planlama | Mekânsal Analiz ve Otopark Organizasyonu |
