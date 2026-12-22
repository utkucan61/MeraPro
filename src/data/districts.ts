import type { BasinId, WaterMode } from '../types/index.ts';

export interface TurkishDistrict {
  id: string;
  province: string;
  district: string;
  lat: number;
  lon: number;
  basin: BasinId;
  waterMode: WaterMode;
}

/**
 * Curated directory of Turkish coastal & key inland fishing districts grouped by province.
 * Combined with live Open-Meteo geocoding search for any village, bay, lake, or dam.
 */
export const TURKISH_DISTRICTS: TurkishDistrict[] = [
  // KARADENİZ
  { id: 'tr-trabzon-ortahisar', province: 'Trabzon', district: 'Ortahisar (Merkez)', lat: 41.0082, lon: 39.7168, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-trabzon-akcaabat', province: 'Trabzon', district: 'Akçaabat', lat: 41.0285, lon: 39.5850, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-trabzon-yomra', province: 'Trabzon', district: 'Yomra', lat: 40.9620, lon: 39.8580, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-trabzon-arsin', province: 'Trabzon', district: 'Arsin', lat: 40.9570, lon: 39.9320, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-trabzon-arakli', province: 'Trabzon', district: 'Araklı', lat: 40.9410, lon: 40.0620, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-trabzon-surmene', province: 'Trabzon', district: 'Sürmene', lat: 40.9160, lon: 40.1160, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-trabzon-of', province: 'Trabzon', district: 'Of', lat: 40.9450, lon: 40.2680, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-trabzon-vakfikebir', province: 'Trabzon', district: 'Vakfıkebir', lat: 41.0530, lon: 39.2780, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-trabzon-besikduzu', province: 'Trabzon', district: 'Beşikdüzü', lat: 41.0550, lon: 39.2280, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-trabzon-carsibasi', province: 'Trabzon', district: 'Çarşıbaşı', lat: 41.0840, lon: 39.3850, basin: 'black_sea', waterMode: 'marine' },

  { id: 'tr-rize-merkez', province: 'Rize', district: 'Merkez', lat: 41.0255, lon: 40.5177, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-rize-cayeli', province: 'Rize', district: 'Çayeli', lat: 41.0930, lon: 40.7280, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-rize-pazar', province: 'Rize', district: 'Pazar', lat: 41.1810, lon: 40.8880, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-rize-ardesen', province: 'Rize', district: 'Ardeşen', lat: 41.1920, lon: 40.9870, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-rize-findikli', province: 'Rize', district: 'Fındıklı', lat: 41.2730, lon: 41.1420, basin: 'black_sea', waterMode: 'marine' },

  { id: 'tr-artvin-hopa', province: 'Artvin', district: 'Hopa', lat: 41.3920, lon: 41.4180, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-artvin-arhavi', province: 'Artvin', district: 'Arhavi', lat: 41.3530, lon: 41.3050, basin: 'black_sea', waterMode: 'marine' },

  { id: 'tr-giresun-merkez', province: 'Giresun', district: 'Merkez', lat: 40.9185, lon: 38.3920, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-giresun-bulancak', province: 'Giresun', district: 'Bulancak', lat: 40.9410, lon: 38.2320, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-giresun-tirebolu', province: 'Giresun', district: 'Tirebolu', lat: 41.0080, lon: 38.8140, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-giresun-gorele', province: 'Giresun', district: 'Görele', lat: 41.0330, lon: 39.0040, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-giresun-espiye', province: 'Giresun', district: 'Espiye', lat: 40.9520, lon: 38.7050, basin: 'black_sea', waterMode: 'marine' },

  { id: 'tr-ordu-altinordu', province: 'Ordu', district: 'Altınordu (Merkez)', lat: 40.9862, lon: 37.8797, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-ordu-persembe', province: 'Ordu', district: 'Perşembe', lat: 41.0690, lon: 37.7720, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-ordu-fatsa', province: 'Ordu', district: 'Fatsa', lat: 41.0340, lon: 37.4980, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-ordu-unye', province: 'Ordu', district: 'Ünye', lat: 41.1320, lon: 37.2850, basin: 'black_sea', waterMode: 'marine' },

  { id: 'tr-samsun-atakum', province: 'Samsun', district: 'Atakum', lat: 41.3390, lon: 36.2780, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-samsun-ilkadim', province: 'Samsun', district: 'İlkadım (Merkez)', lat: 41.2928, lon: 36.3360, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-samsun-bafra', province: 'Samsun', district: 'Bafra (Kıyı)', lat: 41.6820, lon: 35.9480, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-samsun-terme', province: 'Samsun', district: 'Terme', lat: 41.2350, lon: 36.9950, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-samsun-ondokuzmayis', province: 'Samsun', district: '19 Mayıs', lat: 41.5050, lon: 36.1120, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-samsun-yakakent', province: 'Samsun', district: 'Yakakent', lat: 41.6360, lon: 35.5310, basin: 'black_sea', waterMode: 'marine' },

  { id: 'tr-sinop-merkez', province: 'Sinop', district: 'Merkez', lat: 42.0268, lon: 35.1625, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-sinop-gerze', province: 'Sinop', district: 'Gerze', lat: 41.8050, lon: 35.2040, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-sinop-ayancik', province: 'Sinop', district: 'Ayancık', lat: 41.9460, lon: 34.5880, basin: 'black_sea', waterMode: 'marine' },

  { id: 'tr-kastamonu-inebolu', province: 'Kastamonu', district: 'İnebolu', lat: 41.9780, lon: 33.7640, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-kastamonu-cide', province: 'Kastamonu', district: 'Cide', lat: 41.8940, lon: 32.9980, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-kastamonu-abana', province: 'Kastamonu', district: 'Abana', lat: 41.9810, lon: 34.0120, basin: 'black_sea', waterMode: 'marine' },

  { id: 'tr-bartin-amasra', province: 'Bartın', district: 'Amasra', lat: 41.7510, lon: 32.3860, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-bartin-inkumu', province: 'Bartın', district: 'Merkez (İnkumu)', lat: 41.6620, lon: 32.2260, basin: 'black_sea', waterMode: 'marine' },

  { id: 'tr-zonguldak-merkez', province: 'Zonguldak', district: 'Merkez', lat: 41.4564, lon: 31.7900, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-zonguldak-eregli', province: 'Zonguldak', district: 'Karadeniz Ereğli', lat: 41.2810, lon: 31.4180, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-zonguldak-caycuma', province: 'Zonguldak', district: 'Filyos (Çaycuma)', lat: 41.5730, lon: 32.0310, basin: 'black_sea', waterMode: 'marine' },

  { id: 'tr-duzce-akcakoca', province: 'Düzce', district: 'Akçakoca', lat: 41.0910, lon: 31.1240, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-sakarya-karasu', province: 'Sakarya', district: 'Karasu', lat: 41.1080, lon: 30.6920, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-sakarya-sapanca', province: 'Sakarya', district: 'Sapanca (Göl)', lat: 40.7150, lon: 30.2650, basin: 'freshwater', waterMode: 'freshwater' },
  { id: 'tr-kocaeli-kandira', province: 'Kocaeli', district: 'Kandıra (Kefken/Kerpe)', lat: 41.1680, lon: 30.2150, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-kocaeli-korfez', province: 'Kocaeli', district: 'İzmit / Körfez', lat: 40.7520, lon: 29.8050, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-kocaeli-karamursel', province: 'Kocaeli', district: 'Karamürsel', lat: 40.6950, lon: 29.6150, basin: 'marmara_bosphorus', waterMode: 'marine' },

  // İSTANBUL & MARMARA
  { id: 'tr-ist-sariyer', province: 'İstanbul', district: 'Sarıyer (Tarabya/Kilyos)', lat: 41.1660, lon: 29.0580, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-ist-besiktas', province: 'İstanbul', district: 'Beşiktaş (Arnavutköy)', lat: 41.0672, lon: 29.0455, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-ist-beykoz', province: 'İstanbul', district: 'Beykoz (Çubuklu/Anadolu Kavağı)', lat: 41.1320, lon: 29.0880, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-ist-uskudar', province: 'İstanbul', district: 'Üsküdar (Kandilli/Kuleli)', lat: 41.0590, lon: 29.0510, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-ist-kadikoy', province: 'İstanbul', district: 'Kadıköy (Moda/Caddebostan)', lat: 40.9680, lon: 29.0520, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-ist-pendik', province: 'İstanbul', district: 'Pendik / Kartal', lat: 40.8690, lon: 29.2340, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-ist-tuzla', province: 'İstanbul', district: 'Tuzla', lat: 40.8150, lon: 29.3020, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-ist-sile', province: 'İstanbul', district: 'Şile (Karadeniz)', lat: 41.1830, lon: 29.6150, basin: 'black_sea', waterMode: 'marine' },
  { id: 'tr-ist-avcilar', province: 'İstanbul', district: 'Avcılar / Büyükçekmece', lat: 40.9780, lon: 28.6980, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-ist-silivri', province: 'İstanbul', district: 'Silivri', lat: 41.0710, lon: 28.2450, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-ist-terkos', province: 'İstanbul', district: 'Arnavutköy (Terkos Gölü)', lat: 41.3180, lon: 28.5820, basin: 'freshwater', waterMode: 'freshwater' },

  { id: 'tr-tekirdag-suleymanpasa', province: 'Tekirdağ', district: 'Süleymanpaşa (Merkez)', lat: 40.9740, lon: 27.5150, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-tekirdag-sarkoy', province: 'Tekirdağ', district: 'Şarköy', lat: 40.6110, lon: 27.1180, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-tekirdag-marmaraereglisi', province: 'Tekirdağ', district: 'Marmaraereğlisi', lat: 40.9670, lon: 27.9560, basin: 'marmara_bosphorus', waterMode: 'marine' },

  { id: 'tr-bursa-mudanya', province: 'Bursa', district: 'Mudanya', lat: 40.3780, lon: 28.8840, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-bursa-gemlik', province: 'Bursa', district: 'Gemlik', lat: 40.4320, lon: 29.1520, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-bursa-iznik', province: 'Bursa', district: 'İznik (Göl)', lat: 40.4290, lon: 29.7120, basin: 'freshwater', waterMode: 'freshwater' },
  { id: 'tr-yalova-merkez', province: 'Yalova', district: 'Merkez / Çınarcık', lat: 40.6590, lon: 29.2680, basin: 'marmara_bosphorus', waterMode: 'marine' },

  { id: 'tr-canakkale-merkez', province: 'Çanakkale', district: 'Merkez (Boğaz)', lat: 40.1520, lon: 26.4050, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-canakkale-gelibolu', province: 'Çanakkale', district: 'Gelibolu / Saros', lat: 40.4120, lon: 26.6720, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-canakkale-eceabat', province: 'Çanakkale', district: 'Eceabat', lat: 40.1815, lon: 26.3620, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-canakkale-ayvacik', province: 'Çanakkale', district: 'Ayvacık (Assos)', lat: 39.4860, lon: 26.3380, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-canakkale-gokceada', province: 'Çanakkale', district: 'Gökçeada', lat: 40.2010, lon: 25.9020, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-canakkale-bozcaada', province: 'Çanakkale', district: 'Bozcaada', lat: 39.8350, lon: 26.0710, basin: 'aegean', waterMode: 'marine' },

  { id: 'tr-balikesir-ayvalik', province: 'Balıkesir', district: 'Ayvalık / Cunda', lat: 39.3350, lon: 26.6480, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-balikesir-edremit', province: 'Balıkesir', district: 'Edremit (Akçay/Altınoluk)', lat: 39.5750, lon: 26.9180, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-balikesir-erdek', province: 'Balıkesir', district: 'Erdek', lat: 40.3980, lon: 27.7920, basin: 'marmara_bosphorus', waterMode: 'marine' },
  { id: 'tr-balikesir-bandirma', province: 'Balıkesir', district: 'Bandırma', lat: 40.3560, lon: 27.9720, basin: 'marmara_bosphorus', waterMode: 'marine' },

  // EGE
  { id: 'tr-izmir-urla', province: 'İzmir', district: 'Urla', lat: 38.3680, lon: 26.7640, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-izmir-cesme', province: 'İzmir', district: 'Çeşme', lat: 38.3260, lon: 26.3020, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-izmir-foca', province: 'İzmir', district: 'Foça', lat: 38.6710, lon: 26.7520, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-izmir-dikili', province: 'İzmir', district: 'Dikili', lat: 39.0720, lon: 26.8850, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-izmir-seferihisar', province: 'İzmir', district: 'Seferihisar (Sığacık)', lat: 38.1940, lon: 26.7840, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-izmir-karaburun', province: 'İzmir', district: 'Karaburun (Mordoğan)', lat: 38.6380, lon: 26.5160, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-izmir-guzelbahce', province: 'İzmir', district: 'Güzelbahçe / Narlıdere', lat: 38.3740, lon: 26.8950, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-izmir-menderes', province: 'İzmir', district: 'Menderes (Gümüldür/Özdere)', lat: 38.0550, lon: 27.0150, basin: 'aegean', waterMode: 'marine' },

  { id: 'tr-aydin-kusadasi', province: 'Aydın', district: 'Kuşadası', lat: 37.8610, lon: 27.2550, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-aydin-didim', province: 'Aydın', district: 'Didim (Akbük)', lat: 37.3580, lon: 27.2740, basin: 'aegean', waterMode: 'marine' },

  { id: 'tr-mugla-bodrum', province: 'Muğla', district: 'Bodrum', lat: 37.0320, lon: 27.4300, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-mugla-milas', province: 'Muğla', district: 'Milas (Güllük/Ören)', lat: 37.2430, lon: 27.5890, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-mugla-datca', province: 'Muğla', district: 'Datça', lat: 36.7220, lon: 27.6880, basin: 'aegean', waterMode: 'marine' },
  { id: 'tr-mugla-marmaris', province: 'Muğla', district: 'Marmaris', lat: 36.8510, lon: 28.2740, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-mugla-fethiye', province: 'Muğla', district: 'Fethiye', lat: 36.6250, lon: 29.1080, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-mugla-ortaca', province: 'Muğla', district: 'Ortaca (Dalyan/Sarıgerme)', lat: 36.7060, lon: 28.6950, basin: 'mediterranean', waterMode: 'marine' },

  // AKDENİZ
  { id: 'tr-antalya-konyaalti', province: 'Antalya', district: 'Konyaaltı / Muratpaşa', lat: 36.8580, lon: 30.6380, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-antalya-kas', province: 'Antalya', district: 'Kaş', lat: 36.1970, lon: 29.6370, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-antalya-kemer', province: 'Antalya', district: 'Kemer (Adrasan/Çıralı)', lat: 36.5980, lon: 30.5660, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-antalya-alanya', province: 'Antalya', district: 'Alanya', lat: 36.5430, lon: 31.9990, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-antalya-manavgat', province: 'Antalya', district: 'Manavgat / Side', lat: 36.7660, lon: 31.3880, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-antalya-finike', province: 'Antalya', district: 'Finike / Kumluca', lat: 36.2940, lon: 30.1520, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-antalya-gazipasa', province: 'Antalya', district: 'Gazipaşa', lat: 36.2620, lon: 32.2880, basin: 'mediterranean', waterMode: 'marine' },

  { id: 'tr-mersin-mezitli', province: 'Mersin', district: 'Mezitli / Yenişehir', lat: 36.7420, lon: 34.5420, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-mersin-silifke', province: 'Mersin', district: 'Silifke (Taşucu)', lat: 36.3060, lon: 33.8920, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-mersin-erdemli', province: 'Mersin', district: 'Erdemli', lat: 36.6020, lon: 34.3120, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-mersin-anamur', province: 'Mersin', district: 'Anamur', lat: 36.0260, lon: 32.8350, basin: 'mediterranean', waterMode: 'marine' },

  { id: 'tr-adana-karatas', province: 'Adana', district: 'Karataş', lat: 36.5650, lon: 35.3740, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-adana-yumurtalik', province: 'Adana', district: 'Yumurtalık', lat: 36.7660, lon: 35.7920, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-hatay-iskenderun', province: 'Hatay', district: 'İskenderun / Arsuz', lat: 36.5880, lon: 36.1650, basin: 'mediterranean', waterMode: 'marine' },
  { id: 'tr-hatay-samandag', province: 'Hatay', district: 'Samandağ', lat: 36.0680, lon: 35.9480, basin: 'mediterranean', waterMode: 'marine' },

  // TATLI SU / İÇ SULAR
  { id: 'tr-konya-beysehir', province: 'Konya', district: 'Beyşehir (Göl)', lat: 37.7550, lon: 31.5250, basin: 'freshwater', waterMode: 'freshwater' },
  { id: 'tr-isparta-egirdir', province: 'Isparta', district: 'Eğirdir (Göl)', lat: 37.8750, lon: 30.8550, basin: 'freshwater', waterMode: 'freshwater' },
  { id: 'tr-ankara-kesikkopru', province: 'Ankara', district: 'Balâ (Kesikköprü Barajı)', lat: 39.3760, lon: 33.4280, basin: 'freshwater', waterMode: 'freshwater' },
  { id: 'tr-ankara-kurtbogazi', province: 'Ankara', district: 'Kazan (Kurtboğazı Barajı)', lat: 40.2850, lon: 32.7050, basin: 'freshwater', waterMode: 'freshwater' },
  { id: 'tr-kirsehir-hirfanli', province: 'Kırşehir', district: 'Kaman (Hirfanlı Barajı)', lat: 39.2550, lon: 33.5450, basin: 'freshwater', waterMode: 'freshwater' },
  { id: 'tr-bolu-abant', province: 'Bolu', district: 'Abant / Yeniçağa', lat: 40.6060, lon: 31.2810, basin: 'freshwater', waterMode: 'freshwater' },
  { id: 'tr-elazig-keban', province: 'Elazığ', district: 'Keban Baraj Gölü', lat: 38.8050, lon: 38.7550, basin: 'freshwater', waterMode: 'freshwater' },
  { id: 'tr-eskisehir-porsuk', province: 'Eskişehir', district: 'Porsuk Barajı', lat: 39.6350, lon: 30.2850, basin: 'freshwater', waterMode: 'freshwater' },
];

export function getProvinces(): string[] {
  return Array.from(new Set(TURKISH_DISTRICTS.map((d) => d.province)));
}

/** Spherical Haversine distance in kilometers */
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * 100% offline fallback: finds the nearest Turkish district in our catalog
 * so GPS NEVER falls back to ugly raw coordinate numbers.
 */
export function findNearestTurkishDistrict(
  lat: number,
  lon: number
): { district: TurkishDistrict; distanceKm: number } {
  let best = TURKISH_DISTRICTS[0];
  let bestDist = Infinity;
  for (const d of TURKISH_DISTRICTS) {
    const dist = haversineKm(lat, lon, d.lat, d.lon);
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return { district: best, distanceKm: Number(bestDist.toFixed(1)) };
}
