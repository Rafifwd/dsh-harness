# RENCANA P0 — Guard Anti-Pengulangan

> Status: **rencana, belum dieksekusi**
> Bukti dasar: `new/P1-pengukuran-nyata.md` §4
> Tanggal: 8 November 2026

---

## 1. Masalahnya apa — cerita singkat

Bayangkan Anda menyuruh asisten: *"tulis alamat ini di formulir."*

Asisten menulis alamat di kolom **"nama"**. Formulir menolak: *"alamat tidak berlaku di kolom ini."*

Apa yang dilakukan asisten yang **wajar**? Membaca error, lalu memindahkan alamat ke kolom yang benar.

Apa yang terjadi di mesin ini? Asisten **menulis ulang alamat yang sama di kolom yang sama**. 190 kali.

---

## 2. Ini bukan karangan — ada di log Anda

`[READ]` Sesi `b8ab8a8e`, turn 6–8.

### Yang dikirim model (190×)

```json
{
  "goal_id": "goal-574bc5d6-...",
  "revision": 1,
  "action": "blocked",
  "objective": "Perbaiki dsh-routing...",
  "max_goal_rounds": 5,
  "blocked_reason": "Pilot dispatch native aktual memerlukan restart TUI..."
}
```

### Yang dijawab DSH (190×, **persis sama**)

```
Error: objective and max_goal_rounds are valid only with action edit
```

### ⚠️ Koreksi penting: argumennya TIDAK identik

Saat memverifikasi, saya menemukan hal yang mengubah desain.

Model **mengubah** `blocked_reason` setiap kali — kalimatnya beda-beda:

| Percobaan | `blocked_reason` (dipotong) |
|---|---|
| 1 | "Pilot dispatch native aktual memerlukan restart TUI..." |
| 2 | "Pilot memerlukan restart TUI dan fresh Session oleh pengguna..." |
| 3 | "Fresh TUI Session perlu dibuka pengguna; schema sesi aktif..." |

**Yang identik adalah PESAN ERROR, bukan argumennya.**

Model menulis ulang alasan blokir dengan kata-kata berbeda, tapi tetap menyertakan `objective` dan `max_goal_rounds` — dua field yang membuatnya gagal.

**Konsekuensi desain:** guard yang membandingkan **hash argumen** akan **GAGAL** mendeteksi kasus ini. Guard harus membandingkan **pesan error** atau **signature kegagalan**.

### Biayanya

| | |
|---|---|
| Panggilan gagal | **190** |
| Biaya sesi total | $0,3397 |
| Biaya di 3 turn itu | **$0,1521** |
| **Terbuang** | **44,8%** |

Nyaris separuh biaya satu sesi hangus karena satu kesalahan yang diulang.

---

## 3. Kenapa ini terjadi — tiga lapis

### Lapis 1: Model tidak tahu aturannya

`[READ]` `dsh-tool-goal/lib/index.js:321-328`. Skema tool bilang:

```
objective: "Replacement objective; valid only with action edit."
max_goal_rounds: "Replacement cap; valid only with action edit."
```

Jelas. Tapi model tetap mengirimnya bersama `action: "blocked"`.

**Kenapa?** Karena model melihat state goal (yang berisi `objective` dan `maxGoalRounds`), lalu **mengirim balik seluruh objek** saat melaporkan `blocked`. Pola "baca lalu tulis balik" — sangat umum.

### Lapis 2: Error tidak memberi jalan keluar

Pesan errornya:

> `objective and max_goal_rounds are valid only with action edit`

Ini memberi tahu **apa yang salah**. Tapi tidak memberi tahu **apa yang harus dilakukan**.

Pembanding — pesan yang lebih baik:

> `Hapus field "objective" dan "max_goal_rounds". Untuk action "blocked", cukup kirim goal_id, revision, action, dan blocked_reason.`

Model bisa langsung benar. Tanpa itu, ia menebak — dan menebak dengan cara yang sama.

### Lapis 3: Tidak ada yang menghentikan pengulangan

`[READ]` `D13` §8.1. Saya grep kode:

| Paket | `stuck\|identical\|no progress\|repeat` |
|---|---|---|
| `dsh-tool-goal` | **nol** |
| `dsh-tool-ralph` | **nol** |
| `dsh-goal-round-driver` | **nol** |

Tidak ada yang membandingkan panggilan ke-N dengan ke-(N−1).

**Ini lapis yang paling bisa diperbaiki.** Dua lapis pertama soal kualitas pesan; lapis ketiga soal **ada atau tidaknya pertahanan**.

---

## 4. Kenapa harness yang harus memperbaiki, bukan model

Pertanyaan wajar: *"kan modelnya yang bodoh, kenapa harness yang disalahkan?"*

Jawabannya tiga:

### ① Model tidak bisa memperbaiki apa yang tidak ia lihat

Model tidak punya memori kegagalan. Ia tidak tahu panggilan ke-5 sama dengan ke-4. Setiap kali ia melihat error, ia pikir itu **error baru**.

Harness punya log. Harness **tahu**.

### ② Harness punya tiga kesempatan, tidak diambil satu pun

| Kesempatan | Ada? | Dipakai? |
|---|---|---|
| `ToolGuard` monotonik | ✅ | ❌ |
| `goal-round-driver` deteksi error berulang | ✅ | ❌ |
| Pesan error yang menyebut solusi | ✅ | ❌ |

Semua infrastruktur **sudah ada**. Tinggal dipakai.

### ③ Ini prinsip yang sudah kita tulis sendiri

`[READ]` `H1` S4: *"Kebijakan tidak bisa dilewati."*
`[READ]` `H1` S5: *"Semua yang dilihat model tercatat."*

Guard adalah satu-satunya mekanisme yang **tidak bisa dibantah model** `[READ]` `D4` §2.4:

> *"Because guards have no allow result, listener ordering cannot turn a denial back into permission."*

---

## 5. Solusinya seperti apa — tiga lapis

### Lapis A — Guard anti-pengulangan (pertahanan utama)

**Ide:** kalau sebuah tool sudah **gagal 3× dengan alasan yang sama**, tolak percobaan berikutnya dengan pesan yang memberi jalan keluar.

```
Gagal #1 → jalan (mungkin salah ketik)
Gagal #2 → jalan (mungkin ada info baru)
Gagal #3 → jalan
Gagal #4 → DIBLOKIR dengan instruksi perbaikan
```

**Yang dibandingkan: SIGNATURE KEGAGALAN, bukan argumen.**

Ini temuan dari verifikasi (lihat §2). Model mengubah `blocked_reason` tiap kali, jadi hash argumen **tidak akan pernah cocok**. Yang perlu dibandingkan adalah:

| Komponen signature | Contoh |
|---|---|
| Nama tool | `update_goal` |
| Kode/normalisasi pesan error | `GOAL_TOOL_INVALID_UPDATE` |
| **Bukan** argumen lengkap | — |

**Kenapa `ToolGuard` saja tidak cukup:**

`[READ]` `ToolGuard = (execution) => string | undefined`. Guard berjalan **sebelum** tool body, jadi ia **tidak tahu hasilnya**. Ia tidak bisa tahu apakah panggilan sebelumnya gagal.

**Maka arsitekturnya dua bagian:**

| Bagian | Mekanisme | Tugas |
|---|---|---|
| **Pencatat** | dengarkan event `tools/result` | catat (tool, signature error) per sesi |
| **Penegak** | `ctx.tools.guard(...)` | sebelum eksekusi, cek riwayat; tolak kalau sudah ≥3× gagal sama |

Ini tetap aman karena guard **monotonik** `[READ]` D4 §2.4 — tidak bisa dibalik jadi izin.

**Kenapa 3, bukan 1?** Percobaan kedua kadang masuk akal (info baru dari tool lain). Percobaan keempat dengan error yang sama hampir selalu sia-sia.

**Detail penting:** guard harus bisa membedakan **tool** dan **sesi**. State disimpan per `sessionId`, bukan global.

### Lapis B — Pesan error yang menyebut solusi (memperbaiki akar)

Kalau guard menolak, model masih butuh tahu **cara benar**. Dan bahkan sebelum diblokir, pesan error pertama seharusnya sudah cukup.

**B1. Tambal pesan error di `tool-goal`.** Ubah:
```
"objective and max_goal_rounds are valid only with action edit"
```
jadi:
```
"objective and max_goal_rounds are valid only with action edit. \
 Untuk action blocked, kirim HANYA: goal_id, revision, action, blocked_reason. \
 Hapus field objective dan max_goal_rounds."
```

**B2. Perlindungan di guard.** Guard mendeteksi pola `action: blocked` + ada `objective` → tolak **sebelum** tool body jalan, dengan pesan yang tepat.

**Rekomendasi: keduanya.** B1 memperbaiki untuk semua jalur; B2 memberi perlindungan instan tanpa menyentuh paket DSH.

### Lapis C — Catat ke log (supaya terlihat)

`[READ]` `H1` S5: *"Semua yang dilihat model tercatat."*

Kalau guard menolak, ia **wajib mencatat**:

```json
{
  "ts": "...", "session": "...", "tool": "update_goal",
  "blocked": "repeat-guard", "repeatCount": 3,
  "argsHash": "sha256:..."
}
```

**Kenapa penting:** penolakan diam-diam melanggar S5. Model tidak melihat penolakan itu di riwayat → perilaku tak bisa direproduksi.

---

## 6. Rencana kerja — 6 langkah

| # | Langkah | Hasil | Verifikasi |
|---|---|---|---|
| **1** | Tulis tes MERAH dulu | Tes yang gagal karena guard belum ada | `node plugin-tests/run.mjs p0-repeat` → **FAIL** |
| **2** | Implementasi guard inti | File `v3/plugin/repeat-guard.mjs` | Tes unit lulus |
| **3** | Sambungkan ke plugin | Guard terdaftar di `index.js` | Guard dipanggil (log) |
| **4** | Mode `warn` dulu | Catat tapi tidak blokir | Jalankan 1 sesi, lihat catatan |
| **5** | Ukur false positive | Berapa kali guard salah tuduh? | Target <5% |
| **6** | Naikkan ke `block` | Aktif menolak | Tes merah→hijau lengkap |

**Aturan repo ini** `[READ]` `AGENTS.md`: *"Setiap guard wajib punya tes merah dulu. Suite ini juga diverifikasi dengan mutasi: menghapus guard harus menggagalkan tes."*

---

## 7. Tes yang harus ada

### Tes positif (guard harus menolak)

| Kasus | Harapan |
|---|---|
| 4× `update_goal` gagal dengan error sama | panggilan ke-4 ditolak |
| Error sama, `blocked_reason` **beda** tiap kali | **tetap** ditolak ← **ini kasus nyata** |
| 4× `subagent` gagal error sama | ditolak |
| 6× error sama | ditolak di ke-4, ke-5, ke-6 |

### Tes negatif (guard TIDAK boleh menolak)

| Kasus | Harapan |
|---|---|
| Gagal 2× lalu berhasil | tidak ditolak |
| Gagal 3× dengan **error berbeda** | tidak ditolak |
| Tool berbeda, error sama | tidak ditolak (per tool) |
| Pola gagal-sukses-gagal-sukses | tidak ditolak |
| **Argumen sama, tapi berhasil** | **tidak ditolak** ← guard ≠ anti-duplikat |
| Sesi baru | penghitung di-reset |

**Tes negatif ini yang paling penting.** Guard yang salah tuduh lebih buruk daripada tidak ada guard.

### Tes batas

| Kasus | Harapan |
|---|---|
| `null` / `undefined` hasil tool | tidak crash |
| Error message sangat panjang (>10KB) | normalisasi tetap stabil |
| Hasil tool tanpa teks | tidak crash |
| Sesi paralel (subagent) | state tidak tercampur |
| Ribuan error dalam satu sesi | memori tidak bocor |

### Tes khusus: kasus nyata dari log

Ini tes regresi yang wajib ada — diambil persis dari sesi `b8ab8a8e`:

```
1. update_goal {action:blocked, objective:X, max_goal_rounds:5, blocked_reason:"A"}
   → Error: objective and max_goal_rounds are valid only with action edit
2. update_goal {action:blocked, objective:X, max_goal_rounds:5, blocked_reason:"B"}
   → Error: (sama)
3. update_goal {action:blocked, objective:X, max_goal_rounds:5, blocked_reason:"C"}
   → Error: (sama)
4. update_goal {action:blocked, objective:X, max_goal_rounds:5, blocked_reason:"D"}
   → HARUS DITOLAK oleh guard
```

**Kalau tes ini gagal, guard tidak menyelesaikan masalah yang sebenarnya.**

---

## 8. Yang harus dihindari — jebakan

| Jebakan | Kenapa berbahaya | Hindari dengan |
|---|---|---|
| **Hash argumen** | ← **jebakan yang hampir saya buat.** Argumen berubah tiap kali di kasus nyata | Signature = tool + **pesan error** |
| **Reset per turn** | Bug aslinya terjadi **dalam satu turn** (190× di turn 6-8) | Reset per **sesi**, bukan per turn |
| **Memblokir tool baca** | `read`/`grep` berulang itu normal | Hanya tool yang punya signature error stabil |
| **Tidak mencatat** | Melanggar S5 | Selalu catat |
| **Ambang terlalu rendah** | 2× gagal itu wajar | Ambang 4 (3 percobaan gratis) |
| **State bocor antar sesi** | Sesi A memblokir sesi B | Kunci per `sessionId` |
| **Memblokir retry yang sah** | Jaringan putus butuh retry | Normalisasi error; error jaringan **tidak** dihitung |

### 8.1 Daftar tool: siapa yang di-guard

Berdasarkan data 691 panggilan sia-sia:

| Tool | Sia-sia | Keputusan | Alasan |
|---|---|---|---|
| `update_goal` | 381 | ✅ **guard** | state-changing, error deterministik |
| `subagent` | 149 | ✅ **guard** | error deterministik (model/route salah) |
| `edit` | 35 | ✅ **guard** | error deterministik (string tidak cocok) |
| `web_fetch` | 22 | ⚠️ **warn saja** | error jaringan bisa sementara |
| `web_search` | 4 | ⚠️ **warn saja** | sama |
| `list_subagent_models` | 56 | ⚠️ **warn saja** | tool baca, belum jelas kenapa gagal |
| `read` | 21 | ❌ **kecualikan** | pencarian normal |
| `bash` | 16 | ❌ **kecualikan** | menjalankan tes berulang itu sah |

**Prinsip:** guard hanya untuk tool yang errornya **deterministik** — artinya kalau diulang, hasilnya pasti sama.

**Error jaringan bukan error deterministik.** `web_fetch` time out bisa berhasil di percobaan ke-4. Memblokirnya justru merusak.

---

## 9. Perkiraan dampak — DAN skalanya jauh lebih besar dari perkiraan awal

Saya pindai **seluruh 813 sesi** di mesin ini. Bukan hanya satu.

### 9.1 Hasil pemindaian penuh

`[READ]` Metode: hitung panggilan yang menghasilkan **pesan error identik ≥3×** dalam satu sesi.

| Temuan | Angka |
|---|---|
| Sesi dengan error identik ≥3× | **68 dari 813 (8,4%)** |
| **Total panggilan yang bisa dicegah** | **691** |

### 9.2 Sebaran per tool

| Tool | Panggilan sia-sia | Bisa di-guard? |
|---|---|---|
| `update_goal` | **381** | ✅ ya |
| `subagent` | **149** | ✅ ya |
| `list_subagent_models` | 56 | ⚠️ tool baca — hati-hati |
| `edit` | 35 | ✅ ya |
| `web_fetch` | 22 | ⚠️ bisa flaky (jaringan) |
| `read` | 21 | ❌ jangan — pencarian normal |
| `bash` | 16 | ❌ jangan — tes berulang normal |
| `web_search` | 4 | ⚠️ flaky |

**Ini pelajaran penting:** tool yang saya rencanakan dikecualikan (`read`, `bash`) memang jumlahnya kecil. Yang besar justru **tool yang mengubah state** — persis target guard.

### 9.3 Top 5 sesi terparah

| Sesi | Error identik | Tool |
|---|---|---|
| `b8ab8a8e` | **190×** | `update_goal` |
| `4ee4d89a` | **190×** | `update_goal` |
| `044e612a` | 22× | `web_fetch` |
| `87661699` | 14× | `subagent` |
| `b462dcfd` | 13× | `subagent` |

### 9.4 Perkiraan penghematan

`[COMPUTED]` 691 panggilan dari 3.354 step = **20,6% step**.

Kalau tiap step rata-rata $0,0023 (dari $7,88 / 3.363), maka:

| | Nilai |
|---|---|
| Biaya panggilan sia-sia | ~$1,59 |
| Dari total $7,88 | **~20%** |
| Setelah guard (sisakan 2 percobaan) | ~$0,05 |
| **Hemat** | **~$1,54 (≈20%)** |

**Tapi angka ini kasar.** Panggilan gagal biasanya lebih murah (output kecil), jadi hemat nyata mungkin 10–15%.

**Status: `[COMPUTED]` perkiraan, bukan `[MEASURED]`.** Perlu diukur setelah guard dipasang.

---

## 10. Risiko dan antitesis

### "Guard ini bisa memblokir kerja yang sah"

**Benar, mungkin.** Karena itu:
- Mode `warn` dulu, ukur false positive
- Ambang 3, bukan 1
- Daftar putih untuk tool baca

**Kalau false positive >5%, guard tidak dirilis dalam mode `block`.**

### "Ini menambal gejala, bukan sebab"

**Sebagian benar.** Sebabnya: pesan error tidak membantu.
**Tapi:** guard tetap perlu, karena model **akan** menemukan pola pengulangan baru yang tidak kita duga. Guard adalah jaring pengaman umum, bukan tambalan satu bug.

**Perbaikan akar** tetap di Lapis B: pesan error yang menyebut solusi.

### "Model bisa jadi sengaja mengulang"

**Kasusnya ada** — tes flaky, API timeout. Tapi:
- Guard menghitung **argumen identik**, bukan tool sama
- Retry yang sah biasanya punya argumen berbeda (misal setelah menunggu)
- Kalau butuh retry identik, itu **harus** lewat mekanisme eksplisit

### "DSH mungkin sudah memperbaikinya di v4"

`[UNVERIFIED]` Bug ini dari sesi `v3`. Saya belum membandingkan perilaku v3 vs v4.

**Langkah 0 yang saya tambahkan:** cek dulu apakah bug ini masih ada di versi terpasang. Kalau sudah hilang, guard ini untuk pola lain — tetap berguna, tapi prioritas turun.

---

## 11. Definisi selesai

- [ ] Langkah 0: verifikasi bug masih ada di DSH terpasang
- [ ] Tes merah ditulis dan **gagal** sebelum implementasi
- [ ] Guard diimplementasi di `v3/plugin/repeat-guard.mjs`
- [ ] Terdaftar di plugin, terbukti dipanggil
- [ ] Semua tes positif lulus
- [ ] Semua tes negatif lulus (**tidak ada false positive**)
- [ ] Mutasi: menghapus guard menggagalkan tes
- [ ] Mode `warn` dijalankan 1 sesi nyata, catatan diperiksa
- [ ] False positive terukur <5%
- [ ] Penolakan tercatat di log
- [ ] Didokumentasikan di `v3/FIX-P0-*.md` dengan bukti merah→hijau

---

## 12. Ringkasan satu halaman

**Masalah:**
Model memanggil `update_goal` 190× dengan error identik, 44,8% biaya sesi hangus.
Di seluruh mesin: **691 panggilan sia-sia di 68 dari 813 sesi (8,4%)**.

**Sebab:**
1. Model mengirim balik objek goal lengkap saat `blocked` — dan mengubah
   `blocked_reason` tiap kali, jadi hash argumen **tidak** akan mendeteksinya
2. Pesan error tidak menyebut solusi
3. **Tidak ada yang menghentikan pengulangan** ← yang paling bisa diperbaiki

**Solusi:**
1. **Guard** — tolak panggilan identik ke-3, beri instruksi perbaikan
2. **Pesan error** — sebutkan field mana yang harus dihapus
3. **Log** — catat setiap penolakan

**Kenapa guard, bukan prompt:**
Guard **tidak bisa dibantah model**. Prompt bisa.

**Kenapa harness, bukan model:**
Harness punya log dan tiga kesempatan. Model tidak punya memori kegagalan.

**Risiko utama:**
False positive. Karena itu mode `warn` dulu, ukur, baru naikkan.

**Analogi:**
> Formulir menolak isian. Asisten mengulang isian yang sama 190×,
> cuma kalimat pengantarnya yang diganti-ganti.
> **Guard = orang di loket yang berkata: "Pak, kolomnya salah. Pindahkan ke kolom sebelah."**

**Pelajaran desain paling penting:**
> Jangan bandingkan **apa yang dikirim** (berubah tiap kali).
> Bandingkan **apa yang dijawab** (identik 190×).
