# ADR 0013 — Rezervasyon, takvim kilidi ve ödeme defteri

**Durum:** Kabul (Faz 5) · **Tarih:** 2026-11-20

## Bağlam

Eski sistemde alınan tutar rezervasyon satırında elle düzenlenen bir sayıydı; iade, depozito ve düzeltmeler iz
bırakmıyordu. Çakışma kontrolü yalnız uygulamadaydı, aynı anda gelen iki talep aynı tarihleri alabiliyordu;
ret/iptal sonrası takvim ayrı bir adımda açılıyordu. Fiyat istemciden geliyor, sunucu tarafından yeniden
hesaplanmıyordu.

## Karar

1. **Sunucu otoriter fiyat.** Public ve admin uçları tutar kabul etmez; fiyat motoru (`quoteStay`) sunucuda
   çalışır, sonuç rezervasyona **snapshot** olarak dondurulur (kur dahil, 8 ondalık). Kur yoksa fiyat verilmez
   (tahmini kur kullanılmaz). Tek istisna: yetkili adminin gerekçeli **özel fiyatı** (denetlenir).
2. **Takvim kilidi.** Rezervasyon/sahip bloğu yazan her işlem, veritabanı blok koruyucusuyla aynı anahtarla
   (`villa_blocks:<villa>`) işlem kilidi alır. Ön kontroller (müsaitlik, minimum konaklama, boş gün) bu kilit
   altında yapılır; eşzamanlı talepler sıraya girer, ikincisi güncel takvimi görür ve 409 alır. Veritabanı
   (EXCLUDE + harici takvim koruyucusu) kilit unutulsa bile son güvencedir.
3. **Takvim = durumun yan etkisi.** Rezervasyon bloğunu yalnız `reservations_sync_block` yazar; ret/iptal bloğu
   aynı transaction'da siler, yeniden açma bloğu tekrar ekler (çakışma kontrolüyle). Tarih/villa değişmeyen
   güncellemeler bloğa dokunmaz: sonradan gelen bir harici olay mevcut rezervasyonun onayını engellemez,
   takvim yanıtında `conflicts` olarak raporlanır.
4. **Ekleme-yalnız ödeme defteri** (`reservation_payments`): tahsilat, iade, depozito alındı/iade/kesinti.
   Satır silinmez, değiştirilmez; yalnız bir kez gerekçeyle iptal (void) edilir. `paid_try_minor` ve depozito
   toplamlarını **yalnız trigger** hesaplar (rezervasyon satırı kilitli); uygulama bu alanlara yazamaz.
   Kurallar: iade alınanı aşamaz; depozito iadesi + kesintisi alınan depozitoyu aşamaz; onaylı rezervasyonun
   alınan tutarı sıfıra düşemez. Domain (`validateLedger`) anlaşılır mesaj için önce, CHECK'ler kesin olarak sonra.
5. **Ödemeyi onayla tek işlemdir:** tahsilat kaydı + durum "onaylandı" + ödeme linki "ödendi" + onay maili
   (outbox). Bir adım başarısızsa hiçbiri uygulanmaz.
6. **İyimser eşzamanlılık:** her yazım `revision`'ı artırır; düzenleme eski revizyonla 409 alır.
7. **Kişisel veri:** `guests.view_pii` yoksa ad, telefon, e-posta, adres maskelenir ve misafir adı/telefonla
   arama yapılamaz. Kimlik numarası şifreli saklanır; açık görüntüleme ayrı uçtur ve her seferinde denetlenir.

8. **Bekleyen public talebin süresi (KRR-22, karar 2026-11-20).**
   - Ödemesi alınmamış, bekleyen ve PUBLIC kanaldan gelen talep, oluşturulmasından **48 saat** sonra otomatik
     reddedilir; takvim bloğu aynı transaction'da kalkar, misafire bilgilendirme maili (outbox) gider, durum
     geçmişine gerekçe ("Ödeme süresi doldu (48 saat) — otomatik ret") ve denetim kaydı (`reservation.expired`) yazılır.
   - Son tarih `reservations.expires_at` kolonundadır; yalnız public talepte dolu olabilir (DB CHECK). Admin kayıtları,
     ödemesi alınmış (alınan > 0) ve onaylı talepler etkilenmez.
   - Admin talep bazında son tarihi uzatabilir (`POST /reservations/:id/expiry`, `reservations.update`): yalnız süresi
     işleyen talepte, mevcut tarihten sonraya, bugünden en fazla 30 gün ileri; gerekçe zorunlu; denetlenir
     (`reservation.expiry_extend`, önceki/yeni tarih ve gerekçe).
   - Zamanlanmış iş (`expire-pending-requests`, 10 dakikada bir) idempotenttir: her talep kendi transaction'ında, satır
     `FOR UPDATE SKIP LOCKED` ile kilitlenip koşullar kilitli satırda yeniden denetlenir; reddedilmiş talep tekrar
     işlenmez, eşzamanlı ikinci kopya kilitli satırı atlar, iş kilidi ikinci kopyayı hiç başlatmaz. İşlem sırasında
     gelen ödeme satır kilidiyle sıralanır.
   - Yorum kararı: admin tarafından yeniden açılan (reddedilen → bekleyen) talepte süre kaldırılır (`expires_at = NULL`);
     talep artık admin yönetimindedir. Aksi hâlde geçmiş son tarih yüzünden hemen yeniden reddedilirdi.

## Yetki eşlemesi (KRR-16)

| İşlem                                  | İzin                           |
| -------------------------------------- | ------------------------------ |
| Onay, tahsilat, iade, depozito, void   | `reservations.confirm_payment` |
| Ret, iptal                             | `reservations.cancel`          |
| Yeniden açma, düzenleme, ödeme linki   | `reservations.update`          |
| Sahip bloğu, harici takvim kaynak/olay | `availability.*`               |
| Kur girişi                             | `settings.update`              |

## Sonuçlar

- Finansal geçmiş denetlenebilir; "alınan tutar neden bu?" sorusu defterden yanıtlanır.
- İptal edilen rezervasyonun iadesi ayrı bir defter kaydıdır (otomatik iade yok; iade politikası iş kararı).
- Mail gönderimi outbox üzerinden (ADR 0014).
