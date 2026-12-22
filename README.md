# MeraPro — Türkiye Akıllı Balıkçılık & Deniz Tahmini

Türkiye denizleri (Karadeniz, Marmara & Boğazlar, Ege, Akdeniz) ve tatlı suları için geliştirilmiş kişisel balıkçılık tahmin, derinlik haritası ve dinamik takım/yem rehberi.

## Özellikler
- **Bilimsel Saatlik Tahmin (72 Saat):** Barometrik basınç değişimi (`ΔP/3s`), deniz yüzeyi sıcaklığı (SST), rüzgâr yönü/şiddeti (Poyraz, Lodos vb.), dalga, akıntı, deniz seviyesi hareketi ve cihaz içi Solunar astronomi hesabı.
- **24 Türkiye Balık Türü + 6/2 Tebliğ Yasal Limitleri:** Bölge, mevsim, su sıcaklığı ve derinliğe göre aktif tür sıralaması + yasal boy sınırı ve otomatik av yasağı uyarısı.
- **Dinamik Takım Özellikleri & Yem Önerisi:** O anki rüzgâr, akıntı ve ışık durumuna göre kurşun/sahte ağırlığı ve renk önerisini otomatik uyarlar.
- **Uydu + Derinlik + Oşinografi Haritası:** Esri Uydu, EMODnet Batimetri (haritaya dokununca metre derinlik ölçümü), OpenSeaMap ve Copernicus Marine SST & Klorofil katmanları.
- **Özel Av Günlüğü & Arkadaş Paylaşımı:** Sunucusuz, tamamen cihazda saklanan av kayıtları, kişisel kalibrasyon, çevrimdışı önbellek, Kırmızı Işık Gece Modu ve WhatsApp üzerinden JSON yedek paylaşımı.

## Bulut Üzerinden APK Derleme
Repo `main` dalına her yüklendiğinde `.github/workflows/build-apk.yml` otomatik olarak imzalı Android APK oluşturup **Releases** sayfasına yükler.
