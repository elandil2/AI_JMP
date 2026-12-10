# Faz 3 — CEVA güvenli mola alanları (7 Aralık 2026)

Kaynak: "GV F 34 Nakliye Araçları Güvenli Mola Alanları" (29.09.2026), ilk sayfa, 1157 nokta (81 il).
Liste CEVA'ya özeldir: repoya konmaz. Supabase "affiliate" projesinde `safe_rest_areas` tablosunda durur
(RLS açık, politika yok, tarayıcı anahtarı okuyamaz; yalnız sunucu service role ile okur).
Yükleme: `npx tsx --env-file=.env.local scripts/load-safe-rest-areas.ts` (girdi: gitignore'daki `data/private/safe_rest_areas.json`).

## Motor
- Rota çizgisine 1,5 km'den yakın alanlar "rota üzerinde" sayılır (yol kenarındaki tır parkları).
- Mola, yasal sınırdan en fazla 1 sa (11 sa dinlenme için 1,5 sa) önceki en geç CEVA alanına alınır; asla sınırdan sonraya değil.
  Önceki duraktan 1 saatten kısa süre sonraki alan kullanılmaz.
- Alan kullanmak yolculuğa 11 sa dinlenme ekleyecekse ya da birden fazla ek 45 dk mola getirecekse o mola hesaplanan noktada kalır.
- Uygun alan yoksa eski hesaplanan nokta kullanılır. Liste okunamazsa raporlar eskisi gibi çalışır.
- Rapor: şemada ve zaman akışında alan adı, ili ve adresi; "CEVA güvenli mola alanı (GV F 34) … Alanın yönü ve girişi teyit edilmeli."

## Kayıtlı 6 rota (alansız → alanlı)
| Rota | CEVA alanına konan mola | Toplam süre |
|---|---|---|
| Ankara | 2/2 | 11 sa 21 dk → aynı |
| Eskişehir | 1/1 | aynı |
| İstanbul Avrupa | 1/1 | aynı |
| Malatya | 4/4 | aynı |
| Malatya, Aksaray üzerinden | 3/4 (son dinlenme hesaplanan nokta) | aynı |
| Van | 6/7 (son mola hesaplanan nokta) | 65 sa 16 dk → 66 sa 1 dk (+1 mola) |

Hiçbir rotada sert kural ihlali yok. Tesis adları liste gibi CEVA'ya özel olduğu için burada yazılmaz.

Çevrimdışı karşılaştırma: `npx tsx scripts/compare-rest-areas.ts` (özel JSON gerekir).
