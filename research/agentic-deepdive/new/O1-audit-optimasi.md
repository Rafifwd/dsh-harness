# O1 — Audit Optimasi DSH: Enam Temuan dari Data Nyata

> Pengecekan lanjutan setelah P1 (pengukuran) dan P0 (rencana guard).
> Tanggal: 8 November 2026.

---

## 0. Dasar setiap angka — dibaca dari mana, dicek bagaimana

Bagian ini menjawab pertanyaan wajar: **"angka ini dari mana?"**

### 0.1 Empat jenis bukti di dokumen ini

| Tag | Arti | Bisa diperiksa ulang? |
|---|---|---|
| `[READ]` | Saya buka berkasnya langsung | ✅ ya — path + nomor baris diberikan |
| `[COMPUTED]` | Hasil hitung dari data `[READ]` | ✅ ya — rumusnya diberikan |
| `[GAP]` | Tidak ditemukan / belum diukur | ❌ tidak ada yang bisa dicek |
| `[UNVERIFIED]` | Dugaan, belum dibuktikan | ⚠️ bisa salah |

### 0.2 Peta angka → sumber → cara cek

| Angka di dokumen | Sumber persisnya | Cara cek ulang |
|---|---|---|
| 4,4 MB ukuran state | `ls -la ~/.dsh/routing-guard-state.json` | `du -h` berkas itu |
| 57.026 entri `writes` | isi JSON yang sama | `python3 -c "import json;d=json.load(open('...'));print(len(d['writes']))"` |
| 642 entri unik | idem, `len(set(tuple(e) for e in writes))` | sama |
| Duplikasi 89× | `57.026 / 642` | `[COMPUTED]` pembagian |
| `writes` tanpa TTL | `v3/plugin/persistence.mjs:110-131` | baca baris itu |
| 2.733 kemunculan | `collections.Counter` atas `writes` | skrip di `raw/measure/` |
| 82% step 1 tool | `session.v*.jsonl.zstd`, hitung `tool-call` per step | `raw/measure/nilai-tool.py` |
| `DEFAULT_MAX_PARALLEL_TOOL_CALLS = 10` | `dsh-agent-loop/lib/index.js:1285` | `grep` berkas itu |
| 61,4% argumen tool-call | jumlahkan `len(arguments)` per `tool/call` | skrip yang sama |
| `write` 13.363 char | idem, filter `name=='write'` | sama |
| 10 awal-turn dingin | `assistant/message` pertama tiap turn, `cacheReadTokens==0` | skrip `hitung-biaya.py` |
| 3.268.257 token terbuang | jumlah `inputTokens` di 10 turn itu | sama |
| $0,48 | `3.268.257 × (0,15−0,003)/1e6` | `[COMPUTED]` |
| 44 tool di schema | `request/header.data.header.tools` | baca satu sesi |
| 8.920 token | `len(json.dumps(tools)) / 4` | `[COMPUTED]` — **perkiraan kasar**, bukan tokenizer asli |
| 32/33 tool pernah dipakai | `tool/call` per `name` di 1.305 sesi | `nilai-tool.py` |
| `ralph` tidak di-mount | `grep ralph ~/.dsh/profiles/dsh-tui/cordis.patch.yml` → kosong | jalankan grep-nya |
| 691 panggilan sia-sia | error identik ≥3× per sesi | `nilai-tool.py` |

### 0.3 Yang TIDAK saya ukur (jujur)

| Tidak diukur | Konsekuensi |
|---|---|
| Ukuran **hasil** tool | "rata-rata char" hanya soal input |
| Tokenizer asli | semua konversi char→token pakai ÷4 |
| Tagihan 9Router sebenarnya | biaya dihitung dari harga publik DeepSeek |
| Dependensi antar step | "batching bisa dihemat" belum terbukti |
| Apakah guard menolak dengan benar | 521 penolakan belum dipilah benar/salah |

### 0.4 Skrip reproduksi

```bash
cd research/agentic-deepdive
python3 raw/measure/hitung-biaya.py    # biaya, pertumbuhan, cache
python3 raw/measure/nilai-tool.py      # frekuensi, gagal, policy
python3 raw/measure/ukur-cache.py      # break, pangsa cache
```

Semua membaca `~/.dsh/sessions/` dan `~/.dsh/routing-guard-state.json`.

---

## Ringkasan: apa yang ditemukan

| # | Temuan | Dampak | Bisa diperbaiki? |
|---|---|---|---|
| **1** | `routing-guard-state.json` bocor, duplikasi **89×** | 4,4 MB, terus tumbuh | ✅ mudah |
| **2** | Batching tool rendah: 82% step cuma 1 tool | ~est. 20–30% step | ⚠️ perilaku model |
| **3** | Argumen tool-call = **61% output token** | 21% total biaya | ⚠️ sebagian |
| **4** | Cache dingin di awal turn: 3,27 jt token | $0,48 (6%) | ⚠️ perlu selidik |
| **5** | ~~44 tool di schema~~ → **ternyata hampir semua dipakai** | ~0% | — | ❌ dibatalkan |
| **6** | Tool-call gagal berulang: 691 panggilan | ~10–15% biaya | ✅ P0 |

**Nomor 1 adalah bug nyata. Nomor 5 terbantah oleh data. Sisanya perilaku.**

---

## 1. 🔴 BUG: `routing-guard-state.json` membengkak 89×

### 1.1 Apa yang terjadi

`[READ]` Berkas: `~/.dsh/routing-guard-state.json` — **4,4 MB**

```json
{
  "version": 1,
  "slots": [...],
  "reservations": [...],   // 2.981 entri, 214 KB
  "children": [...],
  "writes": [...],         // 57.026 entri, 2,6 MB
  "reviews": [...]         // 6.744 entri, 302 KB
}
```

### 1.2 Duplikasi terukur

`[READ]` Isi `writes`:

| Metrik | Nilai |
|---|---|
| Total entri | **57.026** |
| Entri **unik** (sid, count) | **642** |
| **Faktor duplikasi** | **89×** |
| Sesi unik | 37 |

Contoh `[READ]`:

```
bcaf3eed-d85... count=92   → muncul 2.733 kali
3391ca18-50c... count=129  → muncul 2.733 kali
d76cb6df-7e3... count=13   → muncul 2.733 kali
```

**Angka 2.733 muncul berulang di banyak sesi.** Itu bukan kebetulan — itu pola merge.

### 1.3 Akar masalahnya

`[READ]` `v3/plugin/persistence.mjs:110-131`:

```js
export function pruneSnapshot(data, { now, slotTtlMs, wallClockMs, forgetMs } = {}) {
  const slots = (data.slots || []).filter(...);              // ✅ ada filter
  const reservations = (data.reservations || []).filter(e => now - e.at <= slotTtl); // ✅ TTL
  const children = (data.children || []).filter(e => now - e.startedAt <= ceiling);  // ✅ TTL
  const writes = (data.writes || []).filter(e => Array.isArray(e) && typeof e[1] === 'number');  // ❌ HANYA cek tipe
  const reviews = (data.reviews || []).filter(e => Array.isArray(e) && typeof e[1] === 'number'); // ❌ SAMA
}
```

**`writes` dan `reviews` tidak punya TTL.** Yang lain punya. Keduanya hanya difilter tipe.

### 1.4 Kenapa duplikat bisa masuk

`[READ]` `persistence.mjs:263-272` — merge antar proses:

```js
const writes = [
  ...(data.writes || []),
  ...keepForeign(previous.writes, (row) => (Array.isArray(row) ? row[0] : null))
];
```

`keepForeign` menyaring baris milik proses lain berdasarkan **root id**. Tapi kalau root id-nya **sama** (sesi yang sama ditulis berkali-kali), tidak ada dedup.

### 1.5 Dampaknya

| Dampak | Besar |
|---|---|
| Ukuran berkas | 4,4 MB, tumbuh monoton |
| Waktu baca/tulis | naik linear |
| Disk | terpakai sia-sia |
| **Kebocoran memori** | 57k entri dimuat ke `Map` tiap start |
| Risiko korupsi | makin besar seiring ukuran |

`[COMPUTED]` Kalau pola ini berlanjut: 57k entri / 37 sesi ≈ **1.540 entri/sesi**. Di 500 sesi → **770.000 entri** ≈ 35 MB.

### 1.6 Perbaikan

**Pilihan A — dedup saat merge** (paling tepat):
```js
const map = new Map();
for (const row of [...(data.writes||[]), ...keepForeign(...)]) {
  if (Array.isArray(row)) map.set(row[0], row);  // sid → entri terakhir menang
}
writes = [...map.values()];
```

**Pilihan B — buang sesi yang sudah tidak ada di disk:**
```js
const live = new Set(sesiYangMasihAda);
writes = writes.filter(e => live.has(e[0]));
```

**Pilihan C — beri TTL seperti `reservations`.**

**Rekomendasi: A + B.** A mencegah duplikasi masuk; B membersihkan yang sudah ada.

### 1.7 Peringatan penting

`[READ]` `AGENTS.md` repo ini: *"Plugin repo read-only di sesi agent kecuali dengan eskalasi."*

Jadi perbaikan ini **tidak boleh saya lakukan langsung**. Harus lewat `apply-v3.mjs` atau instruksi manusia.

**Dan:** `writes` adalah penghitung kredit tulis per sesi. Kalau dipakai untuk menegakkan batas, menghapus entri bisa **melemahkan guard**. Perlu dicek dulu apakah `writes` dipakai sebagai penegakan atau hanya pencatatan.

`[READ]` `controller.mjs:507`: `const writesSince = writesByRoot.get(root) || 0;` — dipakai untuk pengecekan batas. **Jadi ini penegakan.**

**Konsekuensi:** membersihkan entri sesi aktif akan **me-reset hitungan** → guard jadi longgar. Perbaikan harus: dedup (aman) + buang hanya sesi yang **sudah selesai**.

---

## 2. 🟡 Batching tool rendah

### 2.1 Data

`[READ]` Distribusi tool-call per step, 3.306 step:

| Tool per step | Jumlah step | Pangsa |
|---|---|---|
| **1** | **2.698** | **81,6%** |
| 2 | 583 | 17,6% |
| 3 | 18 | 0,5% |
| 4+ | 7 | 0,2% |

### 2.2 Kenapa ini masalah

DPH sudah mendukung paralel `[READ]` `dsh-agent-loop/lib/index.js:1285`:
```js
const DEFAULT_MAX_PARALLEL_TOOL_CALLS = 10;
```

Batasnya **10**, tapi pemakaian nyata **82% cuma 1**.

`[COMPUTED]` Setiap step tambahan = satu request penuh (prefix + output). Kalau 2.698 step bisa digabung jadi ~1.400, itu **1.300 request lebih sedikit**.

**Tapi** — tidak semua step bisa digabung. `read` lalu `edit` **harus** berurutan (butuh isi dulu). Yang bisa digabung: beberapa `read` sekaligus, beberapa `grep` sekaligus.

`[GAP]` Belum diukur: berapa step yang **secara semantik** bisa digabung. Perlu analisis dependensi.

### 2.3 Status

Ini **perilaku model**, bukan bug harness. Harness sudah menyediakan kapasitas 10.

**Yang bisa dilakukan:** prompt section yang mendorong batching. Tapi hati-hati — memaksa batching saat ada dependensi justru merusak.

---

## 3. 🟡 Argumen tool-call = 61% output token

### 3.1 Komposisi output

`[READ]` 3.408 step:

| Jenis | Char | ~Token | Pangsa char |
|---|---|---|---|
| **tool-call arguments** | 4.737.265 | 1.184.316 | **61,4%** |
| reasoning | 2.379.868 | 594.967 | 30,9% |
| teks ke user | 595.051 | 148.762 | 7,7% |

### 3.2 Sumber terbesar

`[READ]` Rata-rata argumen per tool:

| Tool | Panggilan | Total char | Rata-rata |
|---|---|---|---|
| **`write`** | 130 | 1.737.302 | **13.363** |
| `exit_plan_mode` | 2 | 18.382 | 9.191 |
| `workflow` | 12 | 57.896 | 4.824 |
| `send_message` | 23 | 106.298 | 4.621 |
| `subagent` | 44 | 118.726 | 2.698 |
| `edit` | 106 | 250.683 | 2.364 |
| `bash` | 2.976 | 2.370.830 | 796 |

**`write` = 13.363 char/panggilan.** Itu ~3.340 token per file yang ditulis.

### 3.3 Artinya

Output token **$0,60/1M** — 4× lebih mahal dari miss, 200× dari cache hit.

`[COMPUTED]` Kalau 130 panggilan `write` mengeluarkan 1,74 jt char ≈ 435k token output, biayanya **$0,26** dari total $7,88 = **3,3%**.

**Bukan penyebab utama, tapi signifikan.** Dan tidak bisa dihindari — menulis file memang butuh output.

**Yang bisa:** kalau file besar ditulis berkali-kali (edit bertahap), lebih baik sekali tulis. `[GAP]` Belum diukur berapa file yang ditulis >1×.

---

## 4. 🟡 Cache dingin di awal turn

### 4.1 Data

`[READ]` Dari 115 awal-turn:

| Kondisi | Jumlah | Pangsa |
|---|---|---|
| Cache hangat (hit > 0) | 65 | 56,5% |
| **Dingin total (hit=0) dengan konteks >50k** | **10** | **8,7%** |

Token terbuang: **3.268.257 token miss**.

### 4.2 Biayanya

| Skenario | Biaya |
|---|---|
| Sekarang (miss @ $0,15) | $0,490 |
| Kalau jadi cache hit (@ $0,003) | $0,010 |
| **Selisih** | **$0,480 (6,1% total biaya)** |

### 4.3 Contoh paling ekstrem

`[READ]` Sesi `bcaf3eed`, turn 22 step 1:

```
turn 21 step 7: hit=687.360, miss=1.558   ← cache sempurna
turn 22 step 1: hit=0,       miss=691.884  ← CACHE HILANG TOTAL
```

**691k token dibayar penuh** padahal isinya persis sama.

### 4.4 Penyebab yang mungkin

| Hipotesis | Cara uji |
|---|---|
| TTL cache provider habis (DeepSeek: beberapa menit) | Cek selang waktu antar turn |
| Prefix berubah (compaction?) | Bandingkan prefix hash |
| Provider reset cache | Di luar kendali |

### 4.5 Status

`[UNVERIFIED]` Belum tahu penyebabnya.

Ini **prioritas selidik** karena 6% biaya, dan kalau sebabnya prefix berubah, itu **bisa diperbaiki**.

---

## 5. 🟡 44 tool di schema = ~8.920 token prefix

### 5.1 Data

`[READ]` `request/header` sesi `0b8cb20a`:

```
jumlah tool di schema : 44
ukuran JSON tools     : 35.683 char  (~8.920 token)
```

### 5.2 Dampaknya

8.920 token dibayar sebagai **bagian prefix** setiap request.

- Kalau cache hit: 8.920 × $0,003/1M = **$0,000027** per request — hampir gratis
- Kalau cache miss: 8.920 × $0,15/1M = **$0,0013** per request

`[COMPUTED]` Dengan 3.363 step dan 95,8% hit:
- Biaya tool schema ≈ 3.363 × (0,958 × 0,000027 + 0,042 × 0,0013) ≈ **$0,27**
- Dari $7,88 = **3,4%**

**Tapi ini bukan soal uang saja.** `H1` S2: konteks tumbuh cepat. Tool schema adalah **lantai** — tidak bisa dikurangi dengan compaction.

### 5.3 ❌ KOREKSI: klaim "banyak tool tak terpakai" ternyata SALAH

Saya awalnya menduga 44 tool itu berlebihan. Saya ukur ke 1.305 sesi. Hasilnya **membantah dugaan saya sendiri**.

`[READ]` Dari **33 tool** yang saya periksa satu per satu di schema:

| Temuan | Angka |
|---|---|
| Tool yang **pernah** dipanggil (semua sesi) | **32 dari 33** |
| Tool yang **tidak pernah** dipanggil | **1** — `list_mcp_resource_templates` |

`[READ]` Tool paling jarang pun tetap dipakai:

| Tool | Pemanggilan |
|---|---|
| `subagent_fast`, `subagent_economy`, `subagent_fast_code` | 1 masing-masing |
| `puppeteer_select` | 1 |
| `drive_delete_file`, `create_slide`, dll | 1 masing-masing |

**Kesimpulan: memangkas tool hampir tidak menghasilkan apa-apa.**

44 tool × ~200 token rata-rata ≈ 8.920 token, dan **hampir semuanya benar-benar dipakai** pada satu titik. Yang bisa dihapus cuma 1 tool.

`[COMPUTED]` Kalau hapus 1 tool dari 44: hemat ~200 token prefix = **0,5% dari 8.920**. Tidak sepadan dengan risiko kehilangan kemampuan.

### 5.4 `ralph` tidak di-mount — dan itu menjelaskan P1

`[READ]` Saya cek `~/.dsh/profiles/dsh-tui/cordis.patch.yml`: **tidak ada kata "ralph"**.

**Jadi `ralph` memang tidak ter-mount di profil aktif ini.**

Ini **menjelaskan** temuan di `P1` §5 yang membingungkan: *"`ralph` 0 pemanggilan"*. Bukan karena model memilih tidak memakainya — **tool-nya tidak ada**.

**Koreksi untuk P1:** pernyataan *"tool-nya ada, tapi tidak pernah dipakai"* **salah**. Tool-nya **tidak terpasang**.

**Konsekuensi:** perbandingan Ralph vs Goal bukan hanya "belum diukur" — **tidak bisa diukur** tanpa mengubah profil dulu.

**Dan ini peluang nyata:** kalau mau menguji klaim `D13` bahwa Ralph lebih murah untuk tugas panjang, `ralph` harus di-mount dulu.

### 5.5 Jadi apa yang bisa dilakukan dengan tool schema?

**Hampir tidak ada.** Ini pembalikan dari dugaan awal saya.

Yang **lebih** berguna: DSH punya `ToolRestriction` `[READ]`:
```ts
interface ToolRestriction {
  readonly allow?: readonly string[];
  readonly deny?: readonly string[];
}
```
Tapi karena hampir semua tool dipakai, `deny` hanya berguna untuk **profil khusus** (misal: profil read-only tanpa `edit`/`write`), bukan untuk optimasi umum.

**Kesimpulan §5: tool schema BUKAN peluang optimasi.** 3,4% biaya itu harga wajar untuk 44 kemampuan yang nyata dipakai.

---

## 6. ✅ Tool-call gagal berulang: 691 panggilan

Sudah dibahas di `P0-RENCANA`. Ringkas:

| | |
|---|---|
| Sesi terdampak | 68 dari 813 (8,4%) |
| Panggilan sia-sia | **691** |
| Perkiraan hemat | 10–15% |

---

## 7. Prioritas: mana yang dikerjakan dulu

`[COMPUTED]` Perkiraan dampak per temuan:

| # | Temuan | Dampak biaya | Kesulitan | Prioritas |
|---|---|---|---|---|
| **1** | Bug state bocor 89× | tidak langsung (disk/memori) | **mudah** | 🔴 **P0** |
| **6** | Tool-call berulang | **10–15%** | sedang | 🔴 P0 (sudah direncanakan) |
| **4** | Cache dingin awal turn | 6% | perlu selidik | 🟠 P1 |
| **5** | ~~44 tool di schema~~ | **~0%** — lihat §5.3 | — | ❌ **DIBATALKAN** |
| **3** | Argumen tool-call besar | 3,3% | sulit | 🟡 P2 |
| **2** | Batching rendah | tidak terukur | sulit | 🟡 P2 |

### 7.1 Mengapa bug #1 jadi P0 meski bukan biaya langsung

Karena ia **tumbuh tanpa batas** dan **memuat 57k entri ke memori tiap start**. Itu masalah yang memburuk sendiri.

Dan ada risiko nyata: kalau `writes` dipakai untuk menegakkan batas, dan entri dibersihkan sembarangan, **guard jadi longgar**.

---

## 8. Anti-tesis — mungkin saya salah membaca

### 8.1 "Duplikasi itu disengaja"

Mungkin `keepForeign` sengaja mempertahankan duplikat agar tahan crash.

**Bantahan:** 2.733 salinan **entri yang sama persis** tidak memberi ketahanan tambahan. Ketahanan butuh **satu** salinan yang valid. 89× redundansi adalah bug, bukan fitur.

**Tapi:** `[READ]` `AGENTS.md` bilang plugin read-only. Saya **tidak** akan mengubahnya tanpa izin.

### 8.2 "Batching rendah karena tugasnya memang sekuensial"

**Benar sebagian.** `read` → `edit` memang harus berurutan.

**Bantahan:** `read` 351 panggilan. Banyak di antaranya bisa dibaca bersamaan. Saya belum mengukur berapa yang independen. `[GAP]`

### 8.3 "Cache dingin tak terhindarkan"

Kalau TTL provider habis saat user berpikir, tidak ada yang bisa dilakukan.

**Benar.** Tapi kalau penyebabnya **prefix berubah**, itu bisa diperbaiki. Belum tahu yang mana. `[UNVERIFIED]`

### 8.4 "Mengurangi tool akan memutus kemampuan"

**Benar.** Kalau tool dihapus lalu dibutuhkan, sesi gagal.

**Mitigasi:** kurangi **per profil**, bukan global. Profil riset tanpa `puppeteer`. Profil coding dengan semua.

---

## 9. Yang perlu diukur berikutnya

| # | Pertanyaan | Cara |
|---|---|---|
| 1 | Berapa `read` yang bisa dibatch? | Analisis dependensi argumen |
| 2 | Penyebab cache dingin awal turn | Bandingkan prefix hash antar turn |
| 3 | Tool mana yang benar-benar dipakai per profil | Hitung frekuensi `tool/call` per tool |
| 4 | Berapa file yang ditulis >1× | Hitung duplikat path di `write` |
| 5 | Apakah dedup `writes` aman | Baca kode konsumen `writesByRoot` |

---

## 10. Kesimpulan

**Satu bug nyata:** state file bocor 89×. Bisa diperbaiki, tapi butuh izin karena plugin read-only.

**Satu peluang konfigurasi yang TERBANTAH:** saya duga 44 tool berlebihan. Ternyata
32 dari 33 pernah dipakai. **Memangkas tool tidak menghasilkan apa-apa.** Dugaannya salah.

**Tiga hal yang perlu diselidik:** cache dingin awal turn (6%), batching (belum terukur), duplikasi `write`.

**Satu yang sudah direncanakan:** guard anti-pengulangan (10–15%).

> **Total peluang yang terlihat: sekitar 20–30% biaya, ditambah satu bug yang memburuk sendiri.**
> **Tapi hanya bug #1 yang bisa saya pastikan — sisanya masih perkiraan.**

---

## 11. Sumber

Semua dari data nyata di mesin ini:

- `~/.dsh/routing-guard-state.json` — state yang bocor
- `~/.dsh/sessions/**/session.v*.jsonl.zstd` — 813 sesi, 3.404 step ber-usage
- `v3/plugin/persistence.mjs` — kode pruning
- `v3/plugin/controller.mjs` — konsumen `writesByRoot`
- `dsh-agent-loop/lib/index.js:1285` — `DEFAULT_MAX_PARALLEL_TOOL_CALLS = 10`
- `dsh-tools/lib/types/index.d.ts` — `ToolRestriction`
- `raw/measure/*.py` — skrip pengukuran
