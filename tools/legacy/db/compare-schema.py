#!/usr/bin/env python3
"""
Canlı şema dökümünü (pg_dump --schema-only) koddan çıkarılan envanterle karşılaştırır ve
eksiksiz bir envanter raporu üretir. Döküm TEK DOĞRU KAYNAKTIR; kod envanteri yalnız
"depoda tanımı olmayan / kaymış" nesneleri bulmak için kullanılır.

Kullanım:
    python3 tools/legacy/db/compare-schema.py \\
        tools/legacy/db/legacy-schema.sql tools/legacy/db/code-inventory.json \\
        [tools/legacy/db/row-counts.txt] > docs/legacy/veritabani-envanteri.md
"""
from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("extract_inventory", HERE / "extract-inventory.py")
assert spec and spec.loader
extract = importlib.util.module_from_spec(spec)
spec.loader.exec_module(extract)


def load_row_counts(path: Path | None) -> dict[str, int]:
    counts: dict[str, int] = {}
    if not path or not path.exists():
        return counts
    for line in path.read_text(encoding="utf-8").splitlines():
        parts = line.strip().split(";")
        if len(parts) == 3 and parts[0] == "public":
            counts[parts[1]] = int(parts[2])
    return counts


def main() -> None:
    if len(sys.argv) < 3:
        sys.exit("kullanım: compare-schema.py <legacy-schema.sql> <code-inventory.json> [row-counts.txt]")
    dump_path = Path(sys.argv[1]).resolve()
    code = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
    counts = load_row_counts(Path(sys.argv[3]).resolve() if len(sys.argv) > 3 else None)
    dump = extract.parse_sql(dump_path.parent, [dump_path])

    dump_tables = dump["tables"]
    code_tables = set(code["sql"]["tables"]) | set(code["types"]["table_to_row"])
    used_tables = set(code["usage"]["tables"])

    out: list[str] = []
    w = out.append
    w("# Eski Veritabanı Envanteri (canlı şema)\n")
    w("> `tools/legacy/db/compare-schema.py` ile **üretilir**; elle düzenlemeyin.")
    w(f"> Kaynak: `{dump_path.name}` (pg_dump --schema-only). Kod envanteri yalnız fark tespiti içindir.\n")

    w("## Özet\n")
    w("| Nesne | Adet |")
    w("|-------|-----:|")
    for label, key in [("Tablo", "tables"), ("Index", "indexes"), ("Trigger", "triggers"), ("Fonksiyon", "functions"),
                       ("Enum tipi", "types"), ("View", "views"), ("Sequence", "sequences"), ("Eklenti", "extensions")]:
        value = dump[key]
        w(f"| {label} | {len(value)} |")
    if counts:
        w(f"| Toplam satır (yaklaşık) | {sum(counts.values()):,} |".replace(",", "."))
    w("")

    only_dump = sorted(set(dump_tables) - code_tables)
    only_code = sorted(code_tables - set(dump_tables))
    w("## Farklar\n")
    w(f"- **Yalnız canlı şemada olan tablolar ({len(only_dump)}):** " + (", ".join(f"`{t}`" for t in only_dump) or "yok"))
    w(f"- **Kodda geçip canlı şemada olmayan tablolar ({len(only_code)}):** " + (", ".join(f"`{t}`" for t in only_code) or "yok"))
    unused = sorted(t for t in dump_tables if t not in used_tables)
    w(f"- **Uygulamanın hiç sorgulamadığı tablolar ({len(unused)}):** " + (", ".join(f"`{t}`" for t in unused) or "yok"))
    w("")

    w("## Tablolar\n")
    for name in sorted(dump_tables):
        t = dump_tables[name]
        rows = counts.get(name)
        w(f"### `{name}`" + (f" — ~{rows:,} satır".replace(",", ".") if rows is not None else ""))
        w("")
        code_cols = set(code["sql"]["tables"].get(name, {}).get("columns", {}))
        row_type = code["types"]["table_to_row"].get(name)
        code_cols |= set(code["types"]["interfaces"].get(row_type or "", {}))
        w("| Kolon | Tanım | Kodda |")
        w("|-------|-------|:-----:|")
        for col, info in t["columns"].items():
            definition = info["def"].replace("|", "\\|")
            w(f"| `{col}` | `{definition[:110]}` | {'✓' if col in code_cols else '—'} |")
        missing = sorted(code_cols - set(t["columns"]))
        if missing:
            w(f"\nKodda olup canlı şemada olmayan kolonlar: {', '.join(f'`{c}`' for c in missing)}")
        cons = t["constraints"]
        if cons:
            w("\nKısıtlar:")
            for c in cons:
                w(f"- `{c.get('name', '')}` {c['def'][:160]}")
        idx = [i for i in dump["indexes"] if i["table"] == name]
        if idx:
            w("\nIndex'ler:")
            for i in idx:
                w(f"- `{i['name']}`{' UNIQUE' if i['unique'] else ''} {i['def'][:140]}")
        trg = [x for x in dump["triggers"] if x["table"] == name]
        if trg:
            w("\nTrigger'lar:")
            for x in trg:
                w(f"- `{x['name']}` {x['timing'][:60]} → `{x['function']}`")
        w("")

    w("## Fonksiyonlar\n")
    w("| Fonksiyon | Argümanlar | Dönüş | DEFINER | Uygulama çağırıyor |")
    w("|-----------|-----------|-------|:-------:|:------------------:|")
    rpc = set(code["usage"]["rpc"])
    for f in sorted(dump["functions"], key=lambda f: f["name"]):
        w(f"| `{f['name']}` | `{f['args'][:70]}` | {f['returns']} | {'✓' if f['security_definer'] else ''} | {'✓' if f['name'] in rpc else ''} |")
    w("")
    if dump["types"]:
        w("## Enum tipleri\n")
        for t in dump["types"]:
            w(f"- `{t['name']}`: {', '.join(t['values'])}")
        w("")
    if dump["views"]:
        w("## View'lar\n")
        for v in dump["views"]:
            w(f"- `{v['name']}`")
        w("")
    w("## Eklentiler\n")
    w(", ".join(f"`{e['name']}`" for e in dump["extensions"]) or "yok")
    sys.stdout.write("\n".join(out) + "\n")


if __name__ == "__main__":
    main()
