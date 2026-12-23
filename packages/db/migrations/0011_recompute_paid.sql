-- 0010 sonrası eşitleme: alınan tutar, elle girilen iki alanın toplamına çekilir (0009–0010 arasında
-- formdan girilmiş yapılmış ödemeler alınan tutara yansır). Yalnız farklı olan kayıtlara dokunulur;
-- tutar alanları dışında hiçbir değer değişmez (trigger alınan tutarı yeniden hesaplar).
UPDATE reservations
   SET prepayment_paid_try_minor = prepayment_paid_try_minor
 WHERE paid_try_minor IS DISTINCT FROM prepayment_paid_try_minor + on_arrival_paid_try_minor;
