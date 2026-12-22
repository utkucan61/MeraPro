export interface FishingKnot {
  id: string;
  name: string;
  subtitle: string;
  strengthPct: string;
  bestFor: string;
  steps: string[];
  tip: string;
}

/**
 * 5 Essential Offline Shore-Fishing Knots with step-by-step Turkish instructions.
 * Vector illustrations are rendered inline in AdviceTab so they work 100% offline & in Night Mode.
 */
export const FISHING_KNOTS: FishingKnot[] = [
  {
    id: 'fg',
    name: 'FG Knot (İp ↔ Lider)',
    subtitle: 'En ince & yüzükten takılmayan düğüm',
    strengthPct: '%95 – %100',
    bestFor: 'Spin & LRF: Örgü ip ile Fluorocarbon lider birleştirme',
    steps: [
      'İp misinayı gergin tut (kamışa veya eline hafif ger). Fluorocarbon lideri ipin altından geçir.',
      'Lideri ipin etrafında bir alttan bir üstten çapraz sararak sıkı örgü yap (16–20 tur).',
      'İpin boş ucuyla hem ana ipi hem lideri birlikte kavrayan 2 ters yarım düğüm (half-hitch) atıp kilitle.',
      'Lider ucunu 2 mm bırakıp kes; son olarak sadece ana ip üzerine 4 yarım düğümle bitir.',
    ],
    tip: 'Sıkarken ipi ıslat ve iki ucu zıt yöne sertçe çek; düğüm koyulaşıp lideri ısırınca tamamdır.',
  },
  {
    id: 'palomar',
    name: 'Palomar Düğümü',
    subtitle: 'Karanlıkta 5 saniyede atılan en sağlam düğüm',
    strengthPct: '%95',
    bestFor: 'Klips, fırdöndü, jighead ve halkalı iğneler (özellikle örgü ip)',
    steps: [
      'İp veya misinayı ikiye katlayıp (15 cm) oluşan halkayı klips/iğne gözünden geçir.',
      'Katlı halka ile ana gövde üzerinde basit bir adi düğüm (overhand knot) at — henüz sıkma.',
      'Halkanın ucunu klipsin veya iğnenin tamamından geçir.',
      'Düğümü tükürük/su ile ıslat ve iki ucu birden çekerek sıkıştır.',
    ],
    tip: 'Gece kıyıda elin üşüdüğünde en az hata yapılan ve örgü ipte asla kaymayan düğümdür.',
  },
  {
    id: 'rapala',
    name: 'Rapala (Halkalı) Düğümü',
    subtitle: 'Sahteye serbest yüzüş aksiyonu verir',
    strengthPct: '%85 – %90',
    bestFor: 'Maket balıklar (minnow, WTD su üstü) — klips kullanmadan',
    steps: [
      'Lider üzerinde sahteden 10 cm geride gevşek bir adi düğüm (basit halka) yap.',
      'Ucu sahtenin burun halkasından geçirip tekrar o gevşek adi düğümün içinden geri çıkar.',
      'Boş ucu ana misinanın etrafında 4 kez sar.',
      'Ucu tekrar adi düğümün içinden ve oluşan son halkadan geçir, ıslatıp sık (burunda küçük serbest halka kalır).',
    ],
    tip: 'Küçük LRF/spin maketlerinde klips ağırlığını kaldırıp doğal aksiyonu belirgin artırır.',
  },
  {
    id: 'albright',
    name: 'Albright / Gelişmiş Lider',
    subtitle: 'Rüzgârda hızlı İp ↔ Lider bağlantısı',
    strengthPct: '%88 – %92',
    bestFor: 'Rüzgârlı kıyıda FG Knot zorlaşınca hızlı lider bağlama',
    steps: [
      'Kalın Fluorocarbon liderin ucunu U şeklinde bük (5 cm halka).',
      'İnce örgü ipi bu U halkasının içinden geçir ve liderin iki kolu etrafına geriye doğru 10–12 sıkı tur sar.',
      'İp ucunu başladığın yönden U halkasının içine geri sok (girdiği taraftan çıkmalı).',
      'Islatıp yavaşça lider ve ipi çekerek sargıları U ucuna oturt, fazlalıkları kes.',
    ],
    tip: 'Sargılar üst üste binmeden yan yana oturursa yüzüklerden pürüzsüz geçer.',
  },
  {
    id: 'snell',
    name: 'Pala / İğne Bağlama (Snell)',
    subtitle: 'Yemli köstek & hırsızlı lüfer takımı',
    strengthPct: '%95',
    bestFor: 'Deliksiz (palalı) yemli iğneler, çipura/mırmır/eşkina köstekleri',
    steps: [
      'Misinayı iğne palasının önünden düz yatırıp pala boyunca geri dönen bir halka (U) oluştur.',
      'Boş ucu hem iğne gövdesini hem halkanın üst kolunu birlikte saracak şekilde paladan aşağı 6–7 tur sar.',
      'Sargıların kaymaması için parmağınla tutup ana misinayı yukarı doğru çekerek halkayı kapat.',
      'Islatıp iyice sık; misinanın mutlaka iğne palasının İÇ (ön) tarafından çıkmasını sağla.',
    ],
    tip: 'Misina palanın önünden çıkarsa balık vurduğunda iğne ucu otomatik olarak damağa döner.',
  },
];
