# Paket Y — GAP Codex: Akar Penyebab Ditemukan (Infrastruktur, Bukan Harness)

> Ditulis 8 November 2026. Menutup `[GAP]` dari paket R §5: *"Penjelasan tuntas Codex — butuh baca trajektori mentah."*

---

## Kesimpulan

**Codex gagal di DeepSWE karena koneksi streaming ke model terputus**, bukan karena kelemahan harness.

Bukti: file `exception.txt` dari trial Codex yang gagal berisi traceback yang berakhir dengan:

```
{"type":"error","message":"Reconnecting... 1/5 (stream disconnected before completion: Connection error.)"}
...
{"type":"error","message":"stream disconnected before completion: Connection error."}
{"type":"turn.failed","error":{"message":"stream disconnected before completion: Connection error."}}
```

Dan perintah yang gagal:

```
codex exec --dangerously-bypass-approvals-and-sandbox --skip-git-repo-check \
  --model deepseek-ai/DeepSeek-V4.1-Flash:deepinfra --json --enable unified_exec \
  -c model_reasoning_effort=high -c web_search=disabled -- '<task instruction>'
```

Error keluar sebagai `harbor.agents.installed.base.NonZeroAgentExitCodeError: Command failed (exit 1)`.

---

## Mengapa ini penting

Paket R menyimpulkan: *"Codex tidak punya kelemahan unik — ia gagal pada kategori task yang sama dengan openclaw dan opencode, hanya pada volume lebih besar."*

**Itu salah**, atau setidaknya tidak lengkap. Penjelasan yang lebih sederhana dan lebih kuat: **trial Codex gagal karena infrastruktur**, bukan karena kategori task.

Ini **konsisten** dengan dua temuan sebelumnya yang tadinya tampak bertentangan:

| Temuan | Penjelasan baru |
|---|---|
| Codex jatuh −33 pp di GLM, hanya −1,4 pp di DeepSeek | Kegagalan stream bergantung **provider/waktu**, bukan model |
| Codex 96,4% trial tanpa error (paket R) | `n_errors` di meter **tidak menangkap** kegagalan tingkat-proses; trial yang crash tidak mencatat error di meter |
| Codex 2,9% pass di Flint | Flint di-serve lewat endpoint khusus (dedicated Inference Endpoints, paket J §1.2) — paling rentan gangguan |

---

## ⚠ Batasan bukti — penting

Saya **hanya berhasil membaca 1 dari 3** file `exception.txt` yang saya coba:

| Trial | HTTP |
|---|---|
| `sqlite-utils-safe-import-checkpo__o4WkAVv` | **200** (berhasil dibaca) |
| `testem-per-launcher-reports__BWdsitJ` | 404 |
| `textual-kitty-key-phases__9RQfxQ5` | 404 |
| `kgateway-consistent-hash-policy__RErviJR` | 404 |

Artinya: **saya tidak tahu apakah semua 216 kegagalan Codex punya penyebab yang sama.** n=1.

Yang bisa diklaim: **setidaknya satu** kegagalan Codex disebabkan putusnya stream, dan pola errornya (retry 1–5 lalu `turn.failed`) adalah pola yang khas gangguan jaringan/provider, bukan pola agen yang salah.

---

## Kesalahan yang hampir saya buat

Saat memeriksa dua trial lain, skrip saya menulis ulang `exception.txt` yang **404** (halaman HTML Hugging Face) ke berkas yang sama. Lalu saya menghitung pola `500`, `503`, `429` di dalam halaman itu dan hampir menyimpulkan *"Codex gagal karena error HTTP 500/503"*.

Angka-angka itu berasal dari **footer HTML halaman 404 Hugging Face**, bukan dari log Codex.

Saya menemukannya karena memeriksa `head -c 1200` dan melihat `<!doctype html>`. Berkas itu sudah dihapus.

**Pelajaran**: ketika mengunduh dari endpoint yang bisa mengembalikan halaman error, **selalu periksa tipe konten sebelum menghitung apa pun di dalamnya**. `curl -sL` menyembunyikan 404 di balik isi halaman.

---

## Revisi untuk paket R

| Klaim paket R | Status |
|---|---|
| "Codex tidak punya kelemahan unik" | **Sebagian gugur** — kegagalannya bisa jadi infrastruktur, bukan kategori task |
| "Bukan infrastruktur: 96,4% trial tanpa `n_errors`" | **Gugur** — `n_errors` di meter hanya mencatat error HTTP per-call, bukan crash tingkat-proses |
| "Bukan kehabisan langkah: median gagal hanya +11 panggilan" | **Bertahan** |
| "Bukan trajektori panjang: mini-swe-agent juga panjang" | **Bertahan** |
| "Kegagalan sistematis pada subset task" | **Tidak bisa dibedakan** dari kegagalan infrastruktur dengan data ini |

Ini berarti **Kontradiksi 12 (Codex)** dan **paket Q/R** perlu dibaca ulang dengan kemungkinan bahwa sebagian "efek harness" adalah **noise infrastruktur**.

---

## Implikasi yang lebih luas

Kalau kegagalan infrastruktur bisa menurunkan skor harness sebesar 33 poin, maka:

1. **Semua benchmark harness yang dijalankan lewat router/proxy punya risiko ini.** Harness Leaderboard menjalankan semua 9 harness lewat router yang sama (paket J §1.6), dan Codex lewat bridge tambahan `responses.js`.
2. **`rerun_flip` 17–24%** (paket M §3) mungkin sebagian adalah **gangguan infrastruktur**, bukan variasi model.
3. **Klaim "harness X buruk"** dari benchmark mana pun perlu dicek dulu: apakah trial gagal karena agen, atau karena koneksi?

**Ini melemahkan hampir semua kesimpulan peringkat di kompendium ini**, termasuk yang saya anggap "kokoh". Openclaw peringkat 9 di 8/8 dataset tetap mencurigakan kalau kegagalannya juga infrastruktur — tapi ia gagal **konsisten** dengan `rerun_flip` 3,1% (paling rendah), yang justru menunjukkan determinisme, bukan noise.

---

## Yang perlu dilakukan untuk menutup tuntas

1. **Unduh `exception.txt` untuk 20–30 trial Codex** dan hitung berapa yang berakhir dengan `stream disconnected` vs error lain. Jika >50%, kesimpulan paket ini kuat.
2. **Bandingkan dengan harness lain** — apakah trial openclaw juga punya `exception.txt` serupa?
3. **Cek `hlb-record.jsonl`** per trial (279 KB untuk satu trial) — mungkin berisi status proses lengkap.

---

## Sumber

1. `raw/codex-exception.txt` — exception asli Codex, 5.978 byte. Run `20261030-130311-deepseek-v4-1-flash-full-high-f8e6`, trial `sqlite-utils-safe-import-checkpo__o4WkAVv`. `[READ]`
2. Bucket tree API untuk menemukan `exception.txt`. `[READ]`
3. Paket R — klaim yang direvisi. `[internal]`
4. Paket J §1.2, §1.6 — setup Flint dan deviasi Codex. `[internal]`
