#!/usr/bin/env python3
"""
Eski projedeki (tatilin-yeri-next) test dosyalarını sınıflandırır ve
docs/legacy/test-envanteri.md dosyasını üretir.

Kullanım:
    python3 tools/legacy/classify-tests.py <eski-proje-yolu> > docs/legacy/test-envanteri.md
    python3 tools/legacy/classify-tests.py <liste.txt>      > docs/legacy/test-envanteri.md

Liste dosyası biçimi (eski projeye doğrudan erişim yoksa): her satırda "yol|test_sayısı".

Eski projeyi yalnız OKUR. Sınıflandırma dosya adı kalıplarına dayanır; ilk eşleşen kural kazanır.
Bir dosyanın yanlış sınıflandığı görülürse kural listesi düzeltilir ve envanter yeniden üretilir.
"""
from __future__ import annotations

import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

# (hedef, faz, açıklama, kalıplar) — sıra önemlidir: ilk eşleşen kazanır.
RULES: list[tuple[str, str, str, list[str]]] = [
    (
        "Taşınmaz",
        "—",
        "Eski kablolamayı / migration arkeolojisini doğrular. İçerdikleri akış sırası kuralları "
        "(ör. önce fiyat doğrula, sonra yaz) ilgili fazın servis testlerinde senaryo olarak ele alınır",
        [
            r"OrchestrationContract",
            r"tr-byte-identity",
            r"legacy-brand-cleanup",
            r"revalidate-actions-invalidation",
            r"layout-wrappers-cache-usage",
            r"request-locale-render-order",
            r"html-lang-layout",
            r"(cms-page-read|page-translations)-wiring",
            r"settings-translations-084-schema",
            r"symmetric-content-mirror-migrations",
            r"popup-settings-datepicker-layer",
            r"villa-zip-share-modal-layer",
        ],
    ),
    (
        "Veritabanı",
        "Faz 2",
        "Kısıt / şema davranışı → DB entegrasyon testi",
        [r"migration-\d+", r"translation-schema", r"settings-translations-schema"],
    ),
    (
        "Güvenlik / API",
        "Faz 3",
        "Kimlik, yetki, rate limit, güvenlik başlıkları → API testi",
        [
            r"/auth/",
            r"sec0[135]-",
            r"admin-api-permission",
            r"server-action-authz",
            r"admin-auth-refresh",
            r"admin-section-guard",
            r"ssrf-guard",
            r"r2-presign-and-csp",
            r"sec05-",
        ],
    ),
    (
        "Domain",
        "Faz 1",
        "Saf iş kuralı → @villa/domain birim testi",
        [
            r"price-engine",
            r"price-coverage",
            r"/currency\.test",
            r"damage-deposit",
            r"date-range",
            r"availability-validator",
            r"admin-calendar-daily-price",
            r"reservation-service/(commission|conflict|deposit|errors|payload|pool-heating|price-verify|sec06-(date|price))",
            r"reservation-helpers/",
            r"reservation-create-helpers/",
            r"reservation-detail-helpers/(compute|formatReservationDate)",
            r"useBookingEngine",
            r"external-calendar-past",
            r"kiraligim/(ranges|webhook-verify)",
            r"ktb/(ktb-document-number|license-state|ktb-license-parser)",
            r"offer-request-humanize",
            r"pool-label",
            r"villa-layout-label",
            r"distance-label",
            r"search/normalize",
            r"ai-search-",
            r"voice-spoken-text-parser",
            r"discount-collection-(availability|selection)",
            r"villa-admin-helpers/(normalizers|payload|distances|private-token|cloneVillaPayload)",
            r"villas-form-helpers/(validation|payload|hydrate|audit)",
            r"public-reservation-form/(build|validate)",
            r"reservation-identity-passport",
            r"reservation-phone2",
            r"villa-sort-drag-speed",
        ],
    ),
    (
        "Servis (API + DB)",
        "Faz 4–6",
        "Kullanım senaryosu → API servis testi (gerçek PostgreSQL)",
        [
            r"reservation-service/",
            r"tests/integration/kiraligim",
            r"kiraligim/",
            r"ktb/",
            r"external-calendar-event-activate",
            r"external-reservations-past-filter",
            r"villa-discounts-cleanup",
            r"villa-admin-helpers/",
            r"discount-collection-visibility",
            r"homepage-reviews-newest10",
            r"villa-review-admin",
            r"h02-draft-content-visibility",
            r"gallery-direct-upload",
            r"settings-public-payload",
            r"site-locales-admin-route",
            r"phase4-root-locale-api",
            r"payment-methods-route-locale",
            r"site-popup\.test",
            r"\.service\.test",
            r"-action\.test",
            r"-translations?-action",
            r"translation-repository",
            r"payment-method-translations",
            r"settings-translation-service",
            r"villa-sort-order-panel",
            r"villa-listesi-pasif-scope",
            r"faz5-dalga2-villa",
            r"site-asset-version",
        ],
    ),
    (
        "i18n / SEO / Yönlendirme",
        "Faz 4, 8",
        "Dil, slug, hreflang, sitemap, sözlük → @villa/i18n ve web testleri",
        [
            r"locale",
            r"routing",
            r"seo",
            r"sitemap",
            r"robots",
            r"dictionary",
            r"faz6-",
            r"faz7-",
            r"phase3-",
            r"phase4-",
            r"content-",
            r"symmetric-content",
            r"translation",
            r"i18n",
            r"structured-data",
            r"taxonomy-landing",
            r"tr-leak",
            r"get-(villa-)?translation",
            r"cms-page",
            r"faz5-",
        ],
    ),
    (
        "Arayüz (admin)",
        "Faz 7",
        "Bileşen davranışı → admin bileşen testi (gerekiyorsa yeniden yazılır)",
        [
            r"Page\.test\.tsx",
            r"PriceCard",
            r"LiveDatePriceSummary",
            r"edit-date-change-price",
            r"external-reservation-list",
            r"villa-listesi-",
            r"settings-upload-field",
            r"admin-gallery",
            r"manualPrepayment",
        ],
    ),
    (
        "Arayüz (public)",
        "Faz 8",
        "Bileşen davranışı → web adası / sayfa testi",
        [r"\.tsx$", r"voice-", r"hero-", r"reservation-share"],
    ),
]

COMPILED = [(t, f, d, [re.compile(p) for p in ps]) for t, f, d, ps in RULES]
TEST_CALL = re.compile(r"^\s*(it|test)(\.each\([^)]*\))?\(", re.M)


def classify(rel: str) -> tuple[str, str, str]:
    for target, phase, desc, patterns in COMPILED:
        if any(p.search(rel) for p in patterns):
            return target, phase, desc
    return "Sınıflandırılmadı", "?", "Elle incelenmeli"


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("kullanım: classify-tests.py <eski-proje-yolu>")
    source = Path(sys.argv[1]).resolve()
    rows = []
    if source.is_file():
        for line in source.read_text(encoding="utf-8").splitlines():
            if line.strip():
                rel, cases = line.rsplit("|", 1)
                rows.append((rel, int(cases), *classify(rel)))
    else:
        files = sorted(
            p for p in (source / "tests").rglob("*") if re.search(r"\.test\.tsx?$", p.name)
        )
        for p in files:
            rel = p.relative_to(source).as_posix()
            cases = len(TEST_CALL.findall(p.read_text(encoding="utf-8", errors="replace")))
            rows.append((rel, cases, *classify(rel)))

    by_target: dict[str, list[tuple]] = defaultdict(list)
    for r in rows:
        by_target[r[2]].append(r)
    file_count = Counter(r[2] for r in rows)
    case_count: Counter[str] = Counter()
    for r in rows:
        case_count[r[2]] += r[1]

    order = [t for t, *_ in RULES] + ["Sınıflandırılmadı"]
    out = []
    out.append("# Eski Test Envanteri\n")
    out.append(
        "> Bu dosya `tools/legacy/classify-tests.py` ile **üretilir**; elle düzenlemeyin.\n"
        "> Kaynak: `tatilin-yeri-next/tests`. Test sayısı `it(`/`test(` çağrılarından tahmin edilmiştir.\n"
    )
    out.append(
        "Eski testler satır satır taşınmaz. Her dosyanın koruduğu iş kuralı, hedef katmanda "
        "davranış testi olarak yeniden yazılır. Her faz raporu, o fazda karşılanan "
        "dosyaları bu listeye göre belirtir.\n"
    )
    out.append("## Özet\n")
    out.append("| Hedef | Faz | Dosya | Test (yaklaşık) | Açıklama |")
    out.append("|-------|-----|------:|----------------:|----------|")
    descs = {t: (f, d) for t, f, d, _ in RULES}
    descs["Sınıflandırılmadı"] = ("?", "Elle incelenmeli")
    for t in order:
        if file_count[t]:
            f, d = descs[t]
            out.append(f"| {t} | {f} | {file_count[t]} | {case_count[t]} | {d} |")
    out.append(f"| **Toplam** | | **{len(rows)}** | **{sum(case_count.values())}** | |\n")

    for t in order:
        items = by_target.get(t)
        if not items:
            continue
        out.append(f"## {t} ({descs[t][0]})\n")
        out.append("| Dosya | Test |")
        out.append("|-------|-----:|")
        for rel, cases, *_ in items:
            out.append(f"| `{rel}` | {cases} |")
        out.append("")
    sys.stdout.write("\n".join(out) + "\n")


if __name__ == "__main__":
    main()
