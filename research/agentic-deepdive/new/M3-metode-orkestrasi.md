# M3 — Metode Orkestrasi: Kapan Memecah, Kapan Tidak

> Modul 3 dari rencana v2. Ditulis 8 November 2026.
> Tujuan: memberi **prediktor** untuk memutuskan, bukan daftar pola.

---

## 1. Masalahnya

Literatur multi-agen penuh klaim yang bertentangan:

| Sumber | Klaim |
|---|---|
| Anthropic | multi-agent **+90,2%** pada eval riset internal |
| Kim et al. | **+80,8%** pada Finance Agent, **−70,0%** pada PlanCraft |
| Tran & Kiela | single-agent **menyamai atau mengalahkan** pada budget setara |
| Cognition | multi-agent **rapuh**; "actions carry implicit decisions" |
| Gao et al. | manfaat **menyusut** seiring model makin kuat |

Semua ini benar pada kondisi masing-masing. Yang tidak ada: **prediktor sebelum menjalankan**.

---

## 2. Prediktor yang bisa dipakai

Dari sintesis bukti, empat faktor menentukan apakah memecah membantu:

### F1 — Apakah sub-bagian dapat dikerjakan tanpa saling melihat?

Kalau ya → memecah membantu. Kalau tidak → memecah merusak.

**Bukti**: Kim et al. Finance Agent, sub-bagian (berita, filing, operasi) benar-benar independen → **+80,8%**. PlanCraft: merakit dinding diorite butuh urutan (cari resep → cek inventori → rakit), dan dipecah jadi 3 peran yang 2 redundan → **−70,0%**. `[READ]`

**Uji sebelum**: tulis langkah-langkah. Kalau ada panah A→B (B butuh hasil A), jangan diparalelkan.

### F2 — Apakah baseline single-agent sudah kuat?

Kalau ya → memecah merugikan.

**Bukti**: Kim et al. menemukan bahwa setelah single-agent melewati **~45%** akurasi, menambah agen memberi hasil negatif (β = −0,236, p = 0,004). `[VIA-TEKKI]`

**Uji sebelum**: jalankan single-agent dulu pada 20 task. Kalau >45%, jangan memecah.

### F3 — Apakah konteks melampaui satu jendela?

Kalau ya → memecah membantu, karena isolasi konteks.

**Bukti**: Anthropic: multi-agent berguna untuk *"information that exceeds single context windows"*. `[READ]`

**Uji sebelum**: ukur token yang dibutuhkan single-agent. Kalau >50% jendela, pertimbangkan memecah.

### F4 — Apakah error akan teramplifikasi?

Kalau ya → topologi sentral wajib.

**Bukti**: Kim et al. amplifikasi error: independent **17,2x**, decentralized 7,8x, hybrid 5,1x, **centralized 4,4x**. `[VIA-TEKKI]`

**Uji sebelum**: kalau ada langkah yang bisa salah dan kesalahannya menyebar, pakai sentral.

---

## 3. Matriks keputusan

| F1 independen | F2 baseline lemah | F3 konteks besar | → | Pola |
|---|---|---|---|---|
| ✅ | ✅ | — | | **paralel independen** (map-reduce) |
| ✅ | ❌ | — | | **single-agent** — jangan memecah |
| ❌ | ✅ | ✅ | | **sentrik: orkestrator + subagen investigasi** |
| ❌ | ❌ | — | | **single-agent linear** |
| — | — | ✅ tapi task sekuensial | | **single-agent + compaction**, bukan subagen |

---

## 4. Kontrak delegasi

Kalau memutuskan memecah, kontraknya menentukan hasil. Dari Anthropic: `[READ]`

> "Each subagent needs an **objective, an output format, guidance on the tools and sources to use, and clear task boundaries**. Without detailed task descriptions, agents duplicate work, leave gaps, or fail to find necessary information."

Kegagalan nyata yang mereka alami: satu subagen meneliti krisis chip otomotif 2021 sementara dua lainnya menduplikasi riset rantai pasok 2025. `[READ]`

### 4.1 Format kontrak minimum

```
Tujuan    : <satu kalimat, hasil akhir yang diinginkan>
Batasan   : <apa yang TIDAK boleh dikerjakan>
Input     : <apa yang sudah diketahui / file yang relevan>
Output    : <format persis yang harus dikembalikan>
Bukti     : <path:line atau URL + jenis bukti>
Batas     : <kapan berhenti dan lapor gagal>
```

Yang paling sering hilang: **Batas**. Tanpa itu, subagen menjelajah tanpa henti.

### 4.2 Yang hilang saat handoff

Isolasi konteks adalah keuntungan **dan** kerugian. Cognition:

> "Actions carry implicit decisions, and conflicting decisions carry bad results." `[READ]`

Contoh nyata mereka: subagen 1 membangun latar game gaya Super Mario, subagen 2 membangun burung dengan gaya lain — karena keduanya tidak melihat satu sama lain. `[READ]`

**Mitigasi**: kalau sub-bagian saling memengaruhi **gaya atau antarmuka**, jangan diparalelkan.

---

## 5. Review: temuan yang mengubah praktik

Ini bagian yang paling mengejutkan dan paling penting.

### 5.1 Review lintas-keluarga GAGAL

Studi preregistered 183 sesi replay (Stephens, 12 Okt 2026): `[READ]`

> "At three of four checkpoints the cross-family reviewer fails... We conclude that the gain usually attributed to model diversity is **mostly the gain of an independent second look, which a fresh same-model session provides**, and that **where the second look is placed matters more than who takes it**."

| Checkpoint | Hasil |
|---|---|
| RQ1 dalam Run | Codex 1/6 bug, fresh Claude **juga 1/6**; arah sebaliknya 0/3 |
| RQ2 plan check | Lolos hanya dengan Claude effort maksimum |
| RQ3 second look setelah review | **Berhasil** — Codex 16, fresh Claude 19, bar 6, temuan largely disjoint |
| RQ4 Spec review keluarga lain | **22 vs 23** dari 30 — kehilangan tangkapan |

**Konsekuensi**: praktik "reviewer harus beda keluarga model" **tidak didukung bukti**. Yang bekerja adalah **sesi baru**.

Keuntungan tambahan sesi baru: lebih murah, dan secara cache lebih baik (prefix sama → hit).

### 5.2 Yang lebih penting dari menemukan: menindaklanjuti

Dari sistem yang sama: `[READ]`

> "authors **declined 1.152 review findings** across 199 merged pull requests, and only **12** of those declines deferred the decision to a human or a later issue."

Dan: **209 architecture re-view menilai rencananya sendiri "Strong" 98% dari waktu.** `[READ]`

**Jadi lever-nya bukan menambah reviewer, tapi memastikan temuan ditindaklanjuti.**

### 5.3 Verification theater

Bentuk-bentuknya yang terdokumentasi:
- Model memverifikasi kodenya sendiri (bias oracle kode-dulu)
- Reviewer hanya memeriksa bahwa kode **compile**
- Tes lulus tapi tidak menguji perilaku yang diminta
- Review dilaporkan tapi tidak ditindaklanjuti
- Reviewer menilai rencananya sendiri

---

## 6. Pola kegagalan (MAST)

1.642 trace, 14 mode, 3 kategori, kappa 0,88. `[READ]`

| Kategori | Porsi |
|---|---|
| System design | **44,2%** |
| Inter-agent misalignment | 32,3% |
| Task verification | 23,5% |

Mode teratas: **step repetition 15,7%**, **reasoning-action mismatch 13,2%**.

### 6.1 Yang penting dari MAST

**Hampir separuh kegagalan bukan soal agennya, tapi soal desain sistemnya** — spesifikasi tugas tidak jelas, langkah diulang, tidak tahu kapan berhenti. Ini bisa diperbaiki **tanpa** mengubah model.

Dan **23,5% kegagalan verifikasi** — konsisten dengan temuan §5.

---

## 7. Anti-hipotesis

### 7.1 Apakah "sesi baru > beda keluarga" bisa digeneralisasi?

**Bantahan**: satu sistem (`thirdshift`), satu penulis, tidak di-peer-review, RQ1 hanya n=6 bug.
**Tanggapan**: semua benar. Ini **bukti tunggal** dengan desain preregistered — jauh lebih kuat dari argumen teoretis, tapi belum replikasi. **Jangan jadikan dogma**; jadikan hipotesis kerja yang lebih baik dari default lama.

### 7.2 Apakah multi-agent benar-benar tidak berguna?

**Bantahan**: Anthropic +90,2%.
**Tanggapan**: klaim itu **tidak menyamakan compute**, dan Anthropic sendiri menulis token usage menjelaskan **80% varians** di BrowseComp — yang justru melemahkan klaim arsitektur. Tapi untuk task yang benar-benar melampaui satu jendela konteks, isolasi konteks tetap nyata manfaatnya (F3).

### 7.3 Apakah prediktor F1–F4 terbukti?

**Bantahan**: tidak ada studi yang menguji keempatnya sebagai prediktor bersama.
**Tanggapan**: **Benar.** F1–F4 adalah **sintesis** dari pola di beberapa studi, bukan hasil uji. Harus diperlakukan sebagai hipotesis. Yang terverifikasi hanya komponennya satu per satu (F1 dari Kim, F2 dari Kim, F3 dari Anthropic, F4 dari Kim).

---

## 8. Rekomendasi operasional

1. **Mulai single-agent.** Jalankan pada 20 task. Kalau >45% akurasi, berhenti di situ.
2. **Kalau butuh memecah**, pecah hanya bagian yang **tidak saling melihat** (F1).
3. **Gunakan topologi sentral**, bukan desentral — amplifikasi error 4,4x vs 7,8x.
4. **Tulis kontrak delegasi lengkap**, terutama bagian **Batas**.
5. **Review dengan sesi baru**, bukan keluarga berbeda.
6. **Pastikan temuan ditindaklanjuti** — ukur tingkat penerimaan, bukan jumlah temuan.
7. **Verifikasi dengan oracle deterministik** sebelum mengandalkan reviewer model.

---

## 9. Gap

1. **Tidak ada prediktor teruji** sebelum menjalankan. F1–F4 adalah sintesis.
2. **K7 (review) bersandar satu studi** dan satu sistem.
3. **Tidak ada studi** tentang apakah menambah reviewer memperbaiki **tingkat penerimaan** temuan.
4. **Tidak ada perbandingan** topologi pada task yang sama dengan budget sama, lintas domain.

---

## 10. Sumber

1. Anthropic — How we built our multi-agent research system. `[READ]`
2. Cognition — Don't Build Multi-Agents. `[READ]`
3. Kim et al. — arXiv 2512.08296. `[READ]`
4. Tran & Kiela — arXiv 2604.02460. `[READ]`
5. Gao et al. — arXiv 2505.18286. `[READ]`
6. Stephens — Fresh Eyes Beat a Second Family. 12 Okt 2026. `[READ]`
7. MAST — arXiv 2503.13657. `[READ]`
8. Tekki — Splitting an Agent (ledger angka). `[VIA]`
