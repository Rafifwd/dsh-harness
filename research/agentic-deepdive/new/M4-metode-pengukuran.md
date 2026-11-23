# M4 — Metode Pengukuran: Checklist yang Bisa Dijalankan

> Modul 4 dari rencana v2. Ditulis 8 November 2026.
> Tujuan: memberi orang lain alat untuk **mengukur harness mereka sendiri**, tanpa harus membaca seluruh korpus.

---

## Cara pakai dokumen ini

Jalankan berurutan. Setiap langkah punya: **apa yang diukur, bagaimana, dan apa yang dianggap lulus.** Kalau satu langkah tidak bisa dijalankan, catat sebagai GAP — jangan dilewati diam-diam.

---

## Langkah 1 — Ukur P dan g

### Yang diukur
`P` = konteks awal (system prompt + tool schemas + wrapper), `g` = pertumbuhan token per panggilan.

### Cara
1. Catat `input_tokens` **total** (termasuk cache read) dan `n_calls` untuk setiap trial. Minimal 30 trial.
2. Untuk setiap trial hitung `y = T/L` dan `x = (L−1)/2`.
3. Regresi linear `y = P + g·x`. Ambil intersep sebagai **P**, slope sebagai **g**.
4. Catat **R²**.

### Lulus bila
- R² ≥ 0,3 untuk paling tidak sebagian besar harness.
- P > 0 dan g > 0 (kalau negatif, model tidak berlaku — laporkan).

### Jebakan
- **`input` harus termasuk cache read.** Verifikasi: jumlahkan `input` per-call dan bandingkan dengan total di meter. Kalau beda, salah satunya bukan yang Anda kira.
- **P bukan konstanta.** Pada satu harness, P bisa berbeda 3x antar trial. Laporkan rentang, bukan hanya rata-rata.

---

## Langkah 2 — Hitung titik impas

### Yang diukur
Panjang trajektori `L*` di mana kontribusi preamble sama dengan kontribusi pertumbuhan.

### Cara
```
L* ≈ 2P / g
```
Bandingkan dengan **L median** aktual Anda.

### Tafsir
| Kondisi | Artinya | Optimasi yang tepat |
|---|---|---|
| `L << L*` | preamble dominan | kecilkan system prompt, defer tool schema |
| `L >> L*` | pertumbuhan dominan | compaction, tool-result clearing |
| `L ≈ L*` | seimbang | keduanya |

### Jebakan
Titik impas dihitung dari **P dan g agregat**, bukan per-trajektori. Kalau L median Anda jauh dari L*, jangan menganggapnya berlaku untuk semua task.

---

## Langkah 3 — Ukur cache: break per turn, bukan hit rate

### Yang diukur
Persentase **turn** yang memutus cache, dan **uncached share**.

### Cara
1. Untuk setiap panggilan `i`, ambil `input_i` dan `cached_i`.
2. **Break** didefinisikan sebagai `cached_i < cached_{i-1}` (cache menyusut).
3. Hitung: `break_per_turn = jumlah_break / jumlah_turn`.
4. Hitung: `uncached_share = Σ(input−cached) / Σ(input)`.

### Lulus bila
- `break_per_turn` di bawah **3%** (Neuralwatt: klien terbaik 1%, terburuk 3%).
- `uncached_share` di bawah **5%**.

### Jebakan
- **Hit rate menyesatkan.** 97% → 92% cached berarti **2,7x prefill**, bukan "turun 5%". Pakai uncached share.
- **Hit rate dipengaruhi beban kerja.** Sesi panjang otomatis punya hit rate lebih tinggi. Neuralwatt: *"about half of deepseek-harness's lead comes from users who run very long sessions."* Jangan menyimpulkan kualitas harness dari hit rate saja.

---

## Langkah 4 — Uji first-changed-byte

### Yang diukur
Apakah prompt Anda append-only.

### Cara
1. Catat prompt lengkap yang dikirim pada turn N dan N+1.
2. Diff keduanya, temukan **byte pertama yang berubah**.
3. Ulangi untuk 50 turn.

### Lulus bila
Byte pertama yang berubah **selalu berada di awal blok terbaru yang ditambahkan**, di setiap turn.

### Jebakan
Diff harus pada **teks yang benar-benar dikirim ke provider**, bukan pada struktur internal harness Anda. Serialisasi JSON bisa mengubah urutan key tanpa Anda sadari.

---

## Langkah 5 — Klasifikasikan setiap break

### Yang diukur
Siapa yang menulis byte pertama yang berubah.

### Kategori (dari Neuralwatt)
| Kategori | Contoh |
|---|---|
| **System-prompt banner** | tanggal, git status, environment |
| **Tool registration** | MCP connect/disconnect, subagent attach, skill load |
| **History rewrite** | compaction, dedupe, "latest copy" file view |
| **Memory injection** | memori disuntik di kepala prompt |

### Lulus bila
Tidak ada break yang tidak terklasifikasi.

### Jebakan
Perubahan **tool list** jarang terjadi (0,5% turn) tapi menyumbang **19% dari semua re-read token**. Jangan abaikan karena frekuensinya kecil.

---

## Langkah 6 — Ukur konsistensi: pass^k vs any^k

### Yang diukur
Jaminan vs peluang.

### Cara
Jalankan setiap task **3 kali** minimal.
- `pass_any^k` = task yang berhasil **≥1 kali**
- `pass_all^k` = task yang berhasil **di semua kali**

### Tafsir
| Metrik | Arti | Pakai untuk |
|---|---|---|
| `pass_any` | peluang berhasil kalau dicoba terus | kapasitas, throughput |
| `pass_all` | jaminan berhasil sekali jalan | SLA, keputusan tanpa pengawasan |

Gap antara keduanya = **ukuran inkonsistensi**.

### Jebakan
- **Jangan menyamakan `macro` dengan `pass^k`.** Diuji: `macro ≈ pass_mean3`, bukan `pass_all3`.
- Di dataset yang kami ukur, `pass^3` berkorelasi **1,00** dengan macro — konsistensi bukan dimensi terpisah. Di benchmark lain (τ-bench) konsistensi adalah masalah besar. Uji di domain Anda sendiri.

---

## Langkah 7 — Ukur biaya per keberhasilan

### Yang diukur
Bukan token per trial, tapi **token (dan dolar) per task terselesaikan**.

### Cara
```
token_per_pass = total_token / jumlah_pass
cost_per_pass  = total_biaya / jumlah_pass
```

### Jebakan
Harness yang gagal banyak akan tampak "murah per trial" tapi **mahal per pass**. Ini terjadi pada opencode: token/trial tertinggi, pass rendah → token/pass **9,3x** lebih buruk dari yang terbaik.

---

## Langkah 8 — JANGAN pakai korelasi token↔akurasi

### Yang diukur
Tidak ada — ini peringatan.

### Mengapa
Diukur pada 8 dataset: korelasi token↔akurasi berkisar **−0,72 sampai +0,52**. Tanda **berbalik** antar model.

| Dataset | Korelasi |
|---|---|
| GLM low / DeepSWE | −0,72 |
| GLM high / DeepSWE | −0,66 |
| GLM high / Terminal-Bench | +0,01 |
| DeepSeek high / DeepSWE | +0,47 |
| Flint | +0,52 |

### Yang **boleh** disimpulkan
- Token hampir sempurna memprediksi **waktu** (+0,92 dengan agent-seconds). Jadi token berguna untuk kapasitas, bukan kualitas.
- Harness yang gagal cenderung mengulang panggilan — itu observasi tentang mekanisme, bukan korelasi statistik.

---

## Tabel verifikasi angka

Setiap angka yang masuk kesimpulan harus punya baris di sini.

| Angka | Satuan | Sumber | Kondisi |
|---|---|---|---|
| P = 61.384 | token | regresi, 2.994 trial | GLM-5.3-Flash, effort high, DeepSWE |
| g = 372 | token/call | idem | idem |
| break per turn 1% | rasio | Neuralwatt | deepseek-harness, 30 hari produksi |
| uncached 1,6–11,1% | rasio | Neuralwatt | lintas ratusan klien |
| 2,7x prefill | rasio | Neuralwatt | 92% vs 97% cached |
| context clash −39% | persen | arXiv 2505.06120 | 6 task, 200.000+ percakapan simulasi |
| lost-in-middle | pola | arXiv 2307.03172 | **2023**, belum diverifikasi untuk 2026 |

---

## Checklist ringkas

```
[ ] 1. Hitung P dan g (regresi T/L vs (L-1)/2), laporkan R²
[ ] 2. Hitung titik impas 2P/g, bandingkan dengan L median
[ ] 3. Hitung break-per-turn (target <3%) dan uncached share (target <5%)
[ ] 4. Uji first-changed-byte pada 50 turn
[ ] 5. Klasifikasikan setiap break ke 4 kategori
[ ] 6. Ukur pass^any dan pass^all (min 3 run/task)
[ ] 7. Hitung token/pass dan cost/pass, bukan per trial
[ ] 8. JANGAN simpulkan apa pun dari korelasi token-akurasi
```

---

## Sumber

1. Paket W — regresi P dan g, titik impas. `[internal]`
2. Paket X — latency, pass^k, koreksi macro. `[internal]`
3. Neuralwatt — "Why harnesses matter for energy efficiency". `[READ]`
4. Paket D §7 — first-changed-byte, band uncached. `[internal]`
5. Paket P, S, U — tabel korelasi 8 dataset. `[internal]`
6. τ-bench — arXiv 2406.12045. `[READ]`
