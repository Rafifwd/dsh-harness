---
name: ui-craft
description: Membangun dan memverifikasi antarmuka web dengan bukti referensi, satu design system yang dipersist, hukum anti-slop, dan pemeriksaan browser nyata. Pakai saat mendesain, membangun ulang, atau mereview halaman/komponen/dashboard. Bukan untuk kerja backend atau edit copy.
user-invocable: true
disable-model-invocation: false
---

# UI Craft

Design intelligence + bukti. Kontrak delegasi, kelas tugas, dan gate dua tahap **bukan** di sini — lihat `ship-protocol`.

## Path absolut (sudah diverifikasi di mesin ini)

```bash
SKILLS_DIR="${AGENT_SKILLS_DIR:-$HOME/.agents/skills}"
UI_SEARCH="$SKILLS_DIR/ui-ux-pro-max/scripts/search.py"
UI_REFS="$SKILLS_DIR/better-ui/REFERENCE-INDEX.md"
```

Jangan menulis ke kedua direktori itu. Keduanya read-only: `data/`, `scripts/`, dan `sites/` adalah sumber yang dikonsumsi skill ini.

Kedua path sudah dijalankan di mesin ini, exit code tercatat:

```
python3 "$UI_SEARCH" "resort tennis booking" --design-system              -> exit=0
python3 "$UI_SEARCH" "..." --design-system --persist -p "WP4 Demo" \
        --output-dir "<project-root>"                                     -> exit=0
        (menulis <project-root>/design-system/wp4-demo/MASTER.md)
sed -n '3,6p' "$UI_REFS"                                                  -> exit=0
sed -n '1,8p' sites/19-grabandgo/ANALYSIS.md                              -> exit=0
```

## 1. Referensi dulu

Baca 2–3 baris relevan `$UI_REFS` (kolom `Best for` + bucket), perhatikan huruf `Cap` (`C` captured, `P`/`F`/`U` hanya screenshot artikel). Lalu buka `sites/<NN>-<slug>/ANALYSIS.md` yang dirujuk dan ambil constraint konkret: layout system, motion, type pairing, peran warna. Baris `P`/`F`/`U` tidak boleh jadi bukti motion, responsive, atau hex persis — katakan begitu.

## 2. Satu MASTER.md per arah visual

```bash
python3 "$UI_SEARCH" "<domain + keywords>" --design-system --persist -p "<Project>" --output-dir "<project-root>"
```

Hasilnya `design-system/<slug>/MASTER.md` di dalam project root — jangan di direktori skill. Override per halaman: `--page "<page>"`. Kalau `MASTER.md` sudah ada, baca dan patuhi — **jangan** regenerate.

Pengecualian yang sah: **`--force` setelah arah visual/tema berubah secara material** (`search.py` melewati `MASTER.md` yang sudah ada tanpa `--force`). Sebelum `--force`, commit `MASTER.md` lama dan catat alasan perubahan di `ACTIVE-SPEC.md` — `design-system/` WAJIB di-commit, bukan di-ignore, kalau tidak penimpaan tidak bisa di-rollback.

## 3. Enam hukum anti-slop

1. **Pasangan surface+ink eksplisit, dengan angka.** Tiap pasangan teks/latar ditulis sebagai token dan diukur: teks ≥ **4.5:1**, batas komponen/ikon ≥ **3:1** (WCAG AA). Dilarang "satu warna + opacity acak" sebagai hierarki.
2. **Dua peran tipografi.** Display (heading, `clamp()`, tracking negatif) dan UI (body/label, 14–16px). Angka uang/stok/tanggal memakai `font-variant-numeric: tabular-nums`. Satu keluarga untuk keduanya boleh; satu ukuran untuk keduanya tidak.
3. **Aset brand nyata wajib.** Logo/foto produk asli atau wordmark berbasis teks yang disetujui. Monogram karangan ("A" dalam lingkaran sebagai logo pengganti) dilarang.
4. **Ikon SVG saja**: `stroke="currentColor"` + `aria-hidden="true"` (atau `aria-label` bila ikon satu-satunya label). Emoji sebagai ikon dilarang — termasuk di tombol, badge, dan empty state.
5. **Density mobile-first di 390x844.** Aksi primer terlihat tanpa scroll dangkal; jangan tenggelam di bawah hero/dekorasi. Token (`--space-*`, `--radius-*`, `--color-*`) identik di seluruh `/admin/*`; tidak ada halaman yang memakai skala sendiri.
6. **Copy yang punya sumber.** Setiap klaim fitur/kecepatan/fasilitas menyebut asalnya: PRD, path kode, atau data. Tanpa sumber → hapus klaimnya, jangan diperhalus.

## 4. Verifikasi browser nyata

Di **360 / 390 / 768 / 1440** px, dengan browser sungguhan (bukan `curl`):

- `document.documentElement.scrollWidth <= window.innerWidth` — tidak ada overflow horizontal.
- Target sentuh ≥ **44x44 px**; jarak antar target ≥ 8 px.
- ARIA benar: `role="grid"` wajib punya `role="row"`, `role="row"` punya `role="gridcell"`; heading berurutan tanpa lompatan level.
- Fokus keyboard terlihat (`:focus-visible`), urutan tab masuk akal, `prefers-reduced-motion` dihormati.
- Paste angka aktual per viewport. Yang tidak diperiksa ditulis sebagai tidak diperiksa.

## 5. Gate produk

Kirim ke route `zd/claude-sonnet-4-6` **pada provider `nine-router`** (atau `oc/nemotron-3.5-lightning-free` bila kuota Claude hemat), **satu pass terkonsolidasi**: path komponen, token CSS, dan seluruh copy UI. Minta verdict ACCEPT/REVISE + temuan blocking. Ini gate lintas-keluarga dari penulis, jadi independen. Gate ini tidak menggantikan oracle deterministik di `ship-protocol`.
