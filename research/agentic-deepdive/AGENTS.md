# AGENTS.md — `research/agentic-deepdive` (Laboratorium Riset Empiris, Knowledge Graph, & Telemetri DSH)

> **PERINGATAN KONTEKS (Beda dengan Root `dst-routing-v3` & Beda dengan `~/.dsh/AGENTS.md`):**
> Direktori ini adalah **korpus riset ilmiah, Knowledge Graph (`graphify-out/`), dan laboratorium telemetri/audit log sesi DSH**.
> - **Bukan tempat menulis kode plugin!** Jika Anda ingin mengubah kode guard/router (`v3/plugin/*.mjs`, `v4/`, `plugin-tests/`), naik ke root `/home/rafif/Projects/dst-routing-v3/AGENTS.md`.
> - Semua skrip pengukuran di folder ini bersifat **100% READ-ONLY** terhadap `~/.dsh/sessions/` dan `~/.dsh/routing-guard-ledger.jsonl`.

---

## 1. Tujuan & Ruang Lingkup Direktori Ini

Menyediakan **fondasi bukti empiris, model matematika biaya/konteks, bedah arsitektur internal DeepSeek Harness (`v0.2.0-rc.2`), Knowledge Graph terstruktur, serta perkakas audit otomatis (*Dreaming*)** yang menjadi dasar seluruh keputusan desain di DSH v3 dan DSH v4.

---

## 2. Struktur Direktori & Peta Modul (`34 Dokumen di new/`)

| Path | Fungsi & Isi Utama |
|---|---|
| `HANDOFF.md` | **Mulai dari sini untuk sesi riset/audit** — status korpus, ringkasan temuan kuantitatif, klaim yang gugur, dan cara menjalankan ulang pengukuran. |
| `new/README.md` | Indeks lengkap seluruh **34 dokumen** di `new/`. |
| `new/A1-evaluasi-dan-jawaban-strategis.md` | **Evaluasi Forensik `tennis-book` (18 sesi)** & jawaban berbasis riset atas 6 masalah utama orkestrasi, skill overlap, `/grill-me`, dan alokasi 34 model. |
| `new/X3-MASTERPLAN-dsh-v4-deepseek1017.md` | **Blueprint Teknis DSH v4 (WP-0 s/d WP-6)** yang telah dieksekusi & dipasang ke mesin (`310/310 PASS`). |
| `new/X4-PANDUAN-FLOW-DSH-V4.md` | **Buku Pegangan Alur Kerja Harian DSH v4** (Mode Auto-Pilot vs Mode Dual-Gear `Argon` + `deepseek-1017`, diagram 9 langkah, kamus `/ship` `/grill` `/spec` `/goal`). |
| `new/H1-definisi-harness-bagus.md` & `SINTESIS.md` | Definisi harness bagus, 5 sifat terukur (`S1`–`S5`), 11 hal yang wajib ditiru, dan 6 hal yang wajib dihindari. |
| `new/M1` s/d `new/M4` | Metode dasar: *Context Rot & Clash* (`M1`), 9 Keputusan Desain `K1`–`K9` (`M2`), Prediktor Delegasi `F1`–`F4` & Kontrak 6-Field (`M3`), 8 Langkah Pengukuran (`M4`). |
| `new/D1` s/d `new/D13` | Bedah kode internal DSH: Cordis (`D1`), 109 service/36 seam (`D2`), lifecycle (`D3`), pipeline tool 18 langkah & `ToolGuard` (`D4`), caching & compaction (`D5`), session log (`D6`), 20 titik ekstensi (`D7`), ADR ditolak/kunci/arsip (`D8`–`D10`), plan mode (`D11`), verifikasi kode (`D12`), dan 3 loop bawaan `agent-loop`/`goal`/`ralph` (`D13`). |
| `new/R1` s/d `new/R3`, `new/S2`, `new/V1` | Riset lanjutan: Orkestrasi Mahal vs Murah (`R1`), Loop Engineering (`R2`), Graph Engineering (`R3`), Pohon Keputusan Loop/Graph (`S2`), Adaptasi 4 Video Karpathy/Cherny/Hollman/Mukta (`V1`). |
| `new/P0`, `new/P1`, `new/O1`, `new/O2`, `new/X1`, `new/X2` | Data empiris mesin ini: pengukuran 44 sesi (`P1`), cetak biru guard anti-pengulangan (`P0`), audit optimasi & bug state 89× (`O1`), rapor 67 tool dari 47.862 panggilan (`O2`), urutan eksekusi (`X1`), dan audit cakupan orkestrasi (`X2`). |
| `graphify-out/` & `new/G1-peta-pengetahuan.md` | **Knowledge Graph v2** (`graph.json`, `GRAPH_REPORT.md`, `graph.html` — 67 node, 96 edge, 7 hyperedge, 9 komunitas `C0`–`C8`), dibangun deterministik oleh `raw/graph/bangun-graph.py`. |
| `raw/measure/` | **4 skrip telemetri Python (stdlib-only, 0 token API):** `dream-audit.py`, `hitung-biaya.py`, `nilai-tool.py`, `ukur-cache.py`. |
| `DREAMING-LATEST.md` | Laporan kesehatan lintas-sesi terbaru hasil eksekusi `dream-audit.py`. |
| `packs/` & `raw/` | Arsip 27 paket komparasi brand v1 (`packs/`) dan 270+ berkas bahan mentah primer (`raw/`). |

---

## 3. Perintah Utama (Knowledge Graph & Telemetri Tanpa Token API)

Semua perintah dijalankan dari `/home/rafif/Projects/dst-routing-v3/research/agentic-deepdive`:

```bash
# --- A. Telemetri & Audit Lintas-Sesi (Read-Only, 0 API Key) ---
python3 raw/measure/dream-audit.py        # hasilkan DREAMING-LATEST.md dalam ~1,8 detik
python3 raw/measure/hitung-biaya.py       # hitung biaya riil, penghematan cache, break rate, & g
python3 raw/measure/nilai-tool.py         # rapor kegagalan per tool & pangsa gagal karena policy
python3 raw/measure/ukur-cache.py         # regresi P dan g per sesi & per model

# --- B. Query & Analisis Knowledge Graph v2 (Otomatis membaca ./graphify-out/graph.json) ---
graphify god-nodes --top 10
graphify affected "Tidak ada deteksi stagnasi" --depth 2
graphify affected "S1 Prefix stabil" --depth 2
graphify explain "Fase 1: Pesan error korektif & disiplin routing subagent"
graphify path "P0 Guard anti-pengulangan" "Definisi harness bagus"
graphify query "bagaimana cara memperbaiki kegagalan subagent dan orkestrasi" --budget 1200

# --- C. Rebuild Deterministik Knowledge Graph (Jika menambah node di bangun-graph.py) ---
python3 raw/graph/bangun-graph.py --stats
python3 raw/graph/bangun-graph.py
```

---

## 4. Disiplin Bukti & Aturan Lokal Riset

1. **Label Provenance Bukti Wajib Eksplisit:**
   - Setiap klaim atau angka di dokumen riset wajib memakai penanda:
     - `[READ]`: Dibaca langsung dari berkas sumber primer, kode DSH, atau log sesi `.jsonl.zstd`.
     - `[COMPUTED]`: Dihitung dengan skrip dari data primer (sebutkan skrip & rumusnya).
     - `[GAP]`: Belum terukur / belum terbukti — **dilarang ditebak atau disajikan sebagai fakta**.
2. **Kejujuran Ilmiah (Simpan Koreksi Diri):**
   - Jika pengukuran baru membantah hipotesis sebelumnya (seperti gugurnya dugaan "44 tool mubazir" atau "guard via hash argumen"), **jangan hapus jejaknya** — catat sebagai node/bagian `koreksi` atau `antitesis` beserta bukti angkanya.
3. **Aturan Pemeliharaan Knowledge Graph (`raw/graph/bangun-graph.py`):**
   - Graph dibangun secara deterministik (bukan ekstraksi LLM kotak hitam).
   - Setiap penambahan node wajib mematuhi `assert` bebas node yatim (0 isolated nodes) dan memakai relasi standar `DEFAULT_AFFECTED_RELATIONS` (`requires`, `implements`, `uses`, `extends`, `embeds`, `references`) dengan arah `dependent -> dependency` agar `graphify affected` selalu bekerja.
4. **Read-Only terhadap Data Sesi:**
   - Skrip di `raw/measure/` hanya boleh membaca `~/.dsh/sessions/` (via `zstd -dc`) dan tidak boleh memodifikasi log sesi atau state runtime.
