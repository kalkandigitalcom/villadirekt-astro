#!/usr/bin/env python3
"""
Eski projenin (tatilin-yeri-next) veritabanı envanterini KAYNAK KODDAN çıkarır.

Kaynaklar:
  1. db/migrations/**/*.sql (aktif + _archive + _drafts) → tablo, kolon, constraint,
     index, trigger, fonksiyon, extension tanımları ve hangi dosyada oldukları
  2. types/database.ts → elle tutulan Row arayüzleri (çekirdek tabloların kolonları;
     bu tabloların CREATE TABLE tanımı repoda YOK)
  3. lib/ ve app/ → uygulamanın çağırdığı RPC fonksiyonları ve kullandığı tablolar

Çıktı: JSON (stdout). Eski projeyi yalnız OKUR.
Not: SQL ayrıştırma düzenli ifadelere dayanır; canlı şema dökümü (pg_dump) geldiğinde
bu envanter onunla karşılaştırılır (bkz. compare-schema.py). Döküm tek doğru kaynaktır.

Kullanım:
    python3 tools/legacy/db/extract-inventory.py <eski-proje-yolu> > tools/legacy/db/code-inventory.json
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

IDENT = r'(?:"?[A-Za-z_][A-Za-z0-9_]*"?\.)?"?([A-Za-z_][A-Za-z0-9_]*)"?'


def strip_comments(sql: str) -> str:
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.S)
    return re.sub(r"--[^\n]*", " ", sql)


def split_statements(sql: str) -> list[str]:
    """Noktalı virgülle böler; $$ / $etiket$ gövdelerini ve tek tırnaklı metinleri korur."""
    out, buf = [], []
    i, n = 0, len(sql)
    dollar: str | None = None
    in_quote = False
    while i < n:
        ch = sql[i]
        if dollar:
            if sql.startswith(dollar, i):
                buf.append(dollar)
                i += len(dollar)
                dollar = None
                continue
        elif in_quote:
            if ch == "'":
                in_quote = False
        else:
            m = re.match(r"\$[A-Za-z_]*\$", sql[i:])
            if m:
                dollar = m.group(0)
                buf.append(dollar)
                i += len(dollar)
                continue
            if ch == "'":
                in_quote = True
            elif ch == ";":
                stmt = "".join(buf).strip()
                if stmt:
                    out.append(stmt)
                buf = []
                i += 1
                continue
        buf.append(ch)
        i += 1
    tail = "".join(buf).strip()
    if tail:
        out.append(tail)
    return out


def split_top_level(body: str) -> list[str]:
    parts, depth, cur = [], 0, []
    for ch in body:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append("".join(cur).strip())
            cur = []
        else:
            cur.append(ch)
    if "".join(cur).strip():
        parts.append("".join(cur).strip())
    return parts


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def parse_sql(root: Path, files: list[Path] | None = None) -> dict:
    inv: dict = {
        "tables": {},
        "indexes": [],
        "triggers": [],
        "functions": [],
        "extensions": [],
        "drops": [],
        "files": [],
        "types": [],
        "views": [],
        "sequences": [],
    }

    def table(name: str) -> dict:
        return inv["tables"].setdefault(
            name, {"columns": {}, "constraints": [], "created_in": None, "altered_in": [], "comment": None}
        )

    for path in files if files is not None else sorted((root / "db").rglob("*.sql")):
        rel = path.relative_to(root).as_posix() if path.is_relative_to(root) else path.name
        status = "draft" if "_drafts" in rel else "archive" if "_archive" in rel else "active"
        inv["files"].append({"file": rel, "status": status})
        sql = strip_comments(path.read_text(encoding="utf-8", errors="replace"))
        for stmt in split_statements(sql):
            s = norm(stmt)
            src = {"file": rel, "status": status}

            m = re.match(rf"CREATE TABLE (?:IF NOT EXISTS )?{IDENT}\s*\((.*)\)\s*$", s, re.I)
            if m:
                t = table(m.group(1))
                t["created_in"] = src
                for part in split_top_level(m.group(2)):
                    if re.match(r"(CONSTRAINT|PRIMARY KEY|UNIQUE|CHECK|FOREIGN KEY|EXCLUDE)\b", part, re.I):
                        named = re.match(r"CONSTRAINT\s+\"?(\w+)\"?\s+(.*)", part, re.I | re.S)
                        if named:
                            t["constraints"].append({"name": named.group(1), "def": named.group(2), **src})
                        else:
                            t["constraints"].append({"def": part, **src})
                    else:
                        cm = re.match(r'"?([A-Za-z_][A-Za-z0-9_]*)"?\s+(.*)', part)
                        if cm:
                            t["columns"][cm.group(1)] = {"def": cm.group(2), **src}
                continue

            m = re.match(rf"ALTER TABLE (?:IF EXISTS )?(?:ONLY )?{IDENT}\s+(.*)$", s, re.I)
            if m:
                t = table(m.group(1))
                t["altered_in"].append(rel)
                for action in split_top_level(m.group(2)):
                    am = re.match(r'ADD COLUMN (?:IF NOT EXISTS )?"?([A-Za-z_][A-Za-z0-9_]*)"?\s+(.*)', action, re.I)
                    if am:
                        t["columns"][am.group(1)] = {"def": am.group(2), **src}
                        continue
                    am = re.match(r'DROP COLUMN (?:IF EXISTS )?"?([A-Za-z_][A-Za-z0-9_]*)"?', action, re.I)
                    if am:
                        t["columns"].pop(am.group(1), None)
                        inv["drops"].append({"what": f"column {m.group(1)}.{am.group(1)}", **src})
                        continue
                    am = re.match(r"ADD CONSTRAINT (\S+)\s+(.*)", action, re.I)
                    if am:
                        t["constraints"].append({"name": am.group(1), "def": am.group(2), **src})
                        continue
                    am = re.match(r"DROP CONSTRAINT (?:IF EXISTS )?(\S+)", action, re.I)
                    if am:
                        t["constraints"] = [c for c in t["constraints"] if c.get("name") != am.group(1)]
                        continue
                    am = re.match(r'ALTER COLUMN "?([A-Za-z_][A-Za-z0-9_]*)"?\s+(.*)', action, re.I)
                    if am:
                        col = t["columns"].setdefault(am.group(1), {"def": "(yalnız ALTER ile görüldü)", **src})
                        col.setdefault("alters", []).append(am.group(2))
                continue

            m = re.match(rf"CREATE (UNIQUE )?INDEX (?:CONCURRENTLY )?(?:IF NOT EXISTS )?(\S+) ON (?:ONLY )?{IDENT}\s*(.*)$", s, re.I)
            if m:
                inv["indexes"].append(
                    {"name": m.group(2), "table": m.group(3), "unique": bool(m.group(1)), "def": m.group(4), **src}
                )
                continue

            m = re.match(rf"CREATE (?:OR REPLACE )?(?:CONSTRAINT )?TRIGGER (\S+) (.*?) ON {IDENT} (.*)$", s, re.I)
            if m:
                fn = re.search(r"EXECUTE (?:FUNCTION|PROCEDURE) (?:\w+\.)?(\w+)", m.group(4), re.I)
                inv["triggers"].append(
                    {"name": m.group(1), "table": m.group(3), "timing": m.group(2), "function": fn.group(1) if fn else None, **src}
                )
                continue

            m = re.match(rf"CREATE (?:OR REPLACE )?FUNCTION {IDENT}\s*\((.*?)\)\s*RETURNS (\S+(?: TABLE)?)", s, re.I)
            if m:
                inv["functions"].append(
                    {"name": m.group(1), "args": norm(m.group(2)), "returns": m.group(3), "security_definer": "SECURITY DEFINER" in s.upper(), **src}
                )
                continue

            m = re.match(rf"CREATE TYPE {IDENT} AS ENUM \((.*)\)", s, re.I)
            if m:
                inv["types"].append({"name": m.group(1), "values": re.findall(r"'([^']*)'", m.group(2)), **src})
                continue

            m = re.match(rf"CREATE (?:OR REPLACE )?(?:MATERIALIZED )?VIEW {IDENT}", s, re.I)
            if m:
                inv["views"].append({"name": m.group(1), "def": s[:400], **src})
                continue

            m = re.match(rf"CREATE SEQUENCE {IDENT}", s, re.I)
            if m:
                inv["sequences"].append({"name": m.group(1), **src})
                continue

            m = re.match(r'CREATE EXTENSION (?:IF NOT EXISTS )?"?(\w+)"?', s, re.I)
            if m:
                inv["extensions"].append({"name": m.group(1), **src})
                continue

            m = re.match(r"DROP (TABLE|FUNCTION|TRIGGER|INDEX|VIEW) (?:IF EXISTS )?(.*)$", s, re.I)
            if m:
                inv["drops"].append({"what": f"{m.group(1).lower()} {m.group(2)[:120]}", **src})
                continue

            m = re.match(rf"COMMENT ON TABLE {IDENT} IS '(.*)'", s, re.I)
            if m:
                table(m.group(1))["comment"] = m.group(2)[:300]
    return inv


def parse_types(root: Path) -> dict:
    text = (root / "types/database.ts").read_text(encoding="utf-8")
    interfaces: dict = {}
    for m in re.finditer(r"export interface (\w+Row)\s*\{(.*?)\n\}", text, re.S):
        body = re.sub(r"/\*.*?\*/", "", m.group(2), flags=re.S)
        body = re.sub(r"//[^\n]*", "", body)
        fields = {}
        for fm in re.finditer(r"^\s*(\w+)(\??):\s*([^;]+);", body, re.M):
            fields[fm.group(1)] = (fm.group(3).strip() + (" (opsiyonel)" if fm.group(2) else ""))
        interfaces[m.group(1)] = fields
    mapping = {}
    for m in re.finditer(r"^\s{6}(\w+): \{\s*\n\s*Row: (\w+);", text, re.M):
        mapping[m.group(1)] = m.group(2)
    return {"interfaces": interfaces, "table_to_row": mapping}


def parse_usage(root: Path) -> dict:
    rpc, tables = {}, {}
    for path in list((root / "lib").rglob("*.ts")) + list((root / "app").rglob("*.ts")) + list((root / "app").rglob("*.tsx")):
        text = path.read_text(encoding="utf-8", errors="replace")
        rel = path.relative_to(root).as_posix()
        for m in re.finditer(r"""\.rpc\(\s*["'](\w+)["']""", text):
            rpc.setdefault(m.group(1), set()).add(rel)
        for m in re.finditer(r"""\.from\(\s*["'](\w+)["']\s*\)""", text):
            tables.setdefault(m.group(1), set()).add(rel)
        for m in re.finditer(r"\b(?:FROM|JOIN|INTO|UPDATE)\s+(?:public\.)?([a-z_][a-z0-9_]+)\b", text):
            name = m.group(1)
            if "_" in name or name in {"villa", "settings", "menu", "pages", "faqs", "reservations"}:
                tables.setdefault(name, set()).add(rel)
    return {
        "rpc": {k: sorted(v) for k, v in sorted(rpc.items())},
        "tables": {k: len(v) for k, v in sorted(tables.items())},
    }


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("kullanım: extract-inventory.py <eski-proje-yolu>")
    root = Path(sys.argv[1]).resolve()
    result = {"sql": parse_sql(root), "types": parse_types(root), "usage": parse_usage(root)}
    json.dump(result, sys.stdout, ensure_ascii=False, indent=1, sort_keys=True)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
