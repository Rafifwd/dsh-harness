# P1 — Pengukuran Nyata: P, g, Cache, dan Bukti Loop Mandek

> **Rekomendasi B, dieksekusi.** Tidak butuh API key.
> Data: 44 sesi DSH nyata, 3.354 step, 920 juta token cache.
> Tanggal: 8 November 2026.

---

## 0. Ringkasan: cara mendapat data tanpa API key

Saya hampir bilang "blocker: API key belum ada". Ternyata **tidak perlu**.

`[READ]` Log sesi DSH menyimpan `usage` di setiap `assistant/message`:

```json
{"inputTokens": 4926, "outputTokens": 112,
 "totalTokens": 22115, "cacheReadTokens": 17077}
```

`cacheReadTokens` **ada**. Itu berarti seluruh pengukuran cache bisa dilakukan **retrospektif**, dari sesi yang sudah pernah berjalan.

**Ini membatalkan asumsi blocker di HANDOFF.** Tidak ada yang menghalangi pengukuran.

Skrip: `raw/measure/hitung-biaya.py` (bisa dijalankan ulang).

---

## 1. Hasil utama

```bash
python3 raw/measure/hitung-biaya.py
```

| Metrik | Nilai |
|---|---|
| Sesi dengan usage | 44 |
| Total step | 3.363 |
| Token input (cache miss) | 23.107.747 |
| Token cache (hit) | 920.766.583 |
| Token output | 2.751.197 |
| Step dengan cache hit | **95,8%** |

### 1.1 Biaya

| | USD (off-peak) |
|---|---|
| Biaya nyata | **$7,88** |
| Biaya tanpa cache | **$143,23** |
| **Hemat dari cache** | **$135,35 (94,5%)** |
| Kalau peak (2×) | $15,76 |

**Harga DeepSeek V4.1 Flash** `[READ]` `raw/ds-pricing.md`:

| | Off-peak | Peak |
|---|---|---|
| Input cache **hit** /1M | $0,003 | $0,006 |
| Input cache **miss** /1M | $0,15 | $0,30 |
| Output /1M | $0,60 | $1,20 |

**Rasio hit:miss = 1:50.** Inilah mengapa 97,6% pangsa cache hanya menghasilkan 5,5% biaya.

---

## 2. Cache break: 2,12% — LULUS target

`[READ]` dihitung dari 3.354 step lintas 44 sesi.

| Metrik | Nilai | Target |
|---|---|---|
| Cache break | **71** | — |
| Total step | 3.354 | — |
| **Break per turn** | **2,12%** | < 3% (Neuralwatt) |
| Status | **LULUS** | |

### 2.1 Penyebab break — ini yang berguna

| Penyebab | Jumlah | Pangsa |
|---|---|---|
| **Prompt melompat** (tool result / context injection besar) | 58 | 81,7% |
| **Turn baru** | 11 | 15,5% |
| **Ganti model** | 1 | 1,4% |
| Lain | 1 | 1,4% |

**Bacaan:** mayoritas break **bukan** karena ganti model atau subagent — tapi karena **isi prompt melompat**. Artinya:

> Delegasi ke model murah **tidak** merusak cache. Yang merusak adalah menyuntik konten besar di tengah.

Ini **mengonfirmasi** temuan R1 §8.3 dan **membantah** kekhawatiran "subagent merusak cache" di pack G §6.3.

**Anti-tesis:** 58 "prompt melompat" itu bisa jadi justru **compaction**. Saya tidak membedakan. Perlu dicek lanjut.

---

## 3. Pertumbuhan konteks: g ≈ 2.376 token/step

Regresi **per sesi** (bukan global — mencampur sesi merusak regresi):

```
L(t) = P + g·t
```

| Metrik | Nilai |
|---|---|
| g median | **2.376 token/step** |
| g minimum | 192 |
| g maksimum | 9.750 |
| Sesi terukur | 35 |

**Catatan penting:** regresi **global** menghasilkan r²=0,057 — tidak berarti apa-apa, karena mencampur 44 sesi dengan P berbeda-beda. Regresi harus **per sesi**.

`[COMPUTED]` Dengan g = 2.376:

| Konteks awal | Step sampai 100k | Step sampai 200k |
|---|---|---|
| 18.000 | 35 | 77 |
| 32.000 | 29 | 71 |

**Artinya:** sesi tanpa compaction menyentuh 100k token di **~30 step**. Itu normal untuk tugas menengah.

### 3.1 Bukti konteks meledak

`[READ]` Empat sesi terpanjang:

| Sesi | Step | Konteks awal | Konteks akhir | g/step | Biaya |
|---|---|---|---|---|---|
| `bcaf3eed` | 849 | 32.031 | **717.394** | 771 | $1,88 |
| `53e9bec4` | 733 | 20.800 | **524.136** | 622 | $1,80 |
| `273236f5` | 435 | 17.492 | **447.257** | 954 | $1,11 |
| `5e8c554f` | 608 | 17.590 | 139.504 | 376 | $1,35 |

Sesi `bcaf3eed` mencapai **717k token** — 72% dari context window 1M.

**Ini yang harus dicegah.** Tapi lihat biayanya: $1,88 untuk 849 step. Cache menyelamatkannya.

---

## 4. TEMUAN TERBESAR: loop mandek terbukti nyata

Ini bukan teori dari paper. Ini terjadi di mesin ini.

### 4.1 Apa yang terjadi

`[READ]` Sesi `b8ab8a8e`, turn 6–8:

Model memanggil `update_goal` dengan payload:

```json
{"goal_id":"goal-574bc5d6-...","revision":1,"action":"blocked",
 "objective":"Perbaiki dsh-routing...", "max_goal_rounds": 5}
```

DSH menjawab:

```
Error: objective and max_goal_rounds are valid only with action edit
```

Model mencoba lagi. **Payload identik.** Error identik. **190 kali.**

### 4.2 Dampak terukur

| Metrik | Nilai |
|---|---|
| Panggilan `update_goal` gagal | **190** |
| Turn terdampak | 3 (turn 6, 7, 8) |
| Biaya sesi total | $0,3397 |
| **Biaya di turn terdampak** | **$0,1521** |
| **Pangsa terbuang** | **44,8%** |

**44,8% biaya satu sesi hangus** karena model mengulang panggilan yang sama.

### 4.3 Mengapa ini terjadi — dan mengapa DSH tidak menghentikannya

`[READ]` `D13` §8.1: **tidak ada deteksi stagnasi** di `tool-ralph` maupun `goal-round-driver`.

Mekanismenya:

1. Model tidak tahu `objective` tidak boleh disertakan saat `action: blocked`
2. Error muncul, tapi tidak masuk ke "memori kegagalan" yang dicek sebelum retry
3. Model mencoba lagi dengan payload yang sama
4. Tidak ada yang membandingkan panggilan N dengan N−1
5. Berlanjut sampai model kebetulan berhenti

**DSH punya `maxRounds: 256` — tapi batas itu tidak menolong di sini**, karena ini terjadi di **dalam satu turn**, bukan antar-ronde.

### 4.4 Ini memperkuat tiga temuan riset sekaligus

| Temuan riset | Terbukti di sini? |
|---|---|
| MAST FM-1.3 Step Repetition **15,7%** | ✅ 190 pengulangan |
| MAST FM-1.5 Unaware of Stopping **12,4%** | ✅ tidak tahu kapan berhenti |
| a16z: **67%** biaya hangus tanpa progres | ✅ 44,8% (beda tugas, arah sama) |
| `D13` §8.1: tidak ada deteksi stagnasi | ✅ penyebab langsung |

**Ini konfirmasi paling kuat di seluruh korpus.** Bukan dari paper, dari log mesin sendiri.

### 4.5 Anti-tesis

**Bisakah ini disalahkan ke model, bukan harness?**

Argumen: model bodoh, bukan harness salah.

**Bantahan:** harness punya tiga kesempatan menghentikannya dan tidak mengambil satu pun —
1. `ToolGuard` monotonik bisa menolak panggilan ke-3 yang identik
2. `goal-round-driver` bisa mendeteksi 3 error sama berturut-turut
3. `tool-goal` bisa memperbaiki pesan error agar menyebut solusinya

Semua tidak dilakukan. **Itu keputusan harness.**

**Tapi:** argumen sah lainnya — ini sesi lama (v3), mungkin sudah diperbaiki di v4. `[UNVERIFIED]` Saya tidak membandingkan perilaku antar versi.

---

## 5. Jawaban atas pertanyaan awal: Ralph vs Goal, mana lebih murah?

**Tidak bisa dijawab dari data ini.** `[GAP]`

Alasannya:

| Loop | Pemakaian nyata di log |
|---|---|
| `create_goal` | 18 sesi |
| `update_goal` | 18 sesi |
| `workflow` | ada |
| **`ralph`** | **0 — tidak pernah dipanggil** |

`[READ]` Tidak ada satu pun panggilan `ralph` di 132 sesi yang mengandung kata "ralph" di prompt sistem.

**Koreksi (dari `O1` §5.4):** `ralph` **tidak ter-mount** di profil `dsh-tui` — tidak ada kata "ralph" di `cordis.patch.yml`. Jadi bukan "model memilih tidak memakainya", tapi **tool-nya tidak terpasang**.

**Artinya:** perbandingan biaya Ralph vs Goal **tidak bisa** dilakukan retrospektif. Harus dijalankan prospektif.

### 5.1 Yang bisa dihitung sekarang

`[COMPUTED]` Perkiraan biaya berdasarkan struktur:

| Skenario | Asumsi | Biaya/rondenya |
|---|---|---|
| **Goal** ronde ke-n | konteks = 18k + 2.376n | tumbuh linear |
| **Ralph** ronde ke-n | konteks = 18k (baru) | **tetap** |

Tapi ada **dua efek berlawanan**:

| Efek | Goal | Ralph |
|---|---|---|
| Konteks | tumbuh → mahal | tetap → murah |
| Cache | **hangat** (hit $0,003) | **dingin** (miss $0,15) |
| **Hasil** | mahal per token, **murah per token** | murah per token, **mahal per token** |

**Perhitungan kasar** `[COMPUTED]`:

Goal, ronde ke-20: konteks ~65k. Kalau 95% cache hit → biaya input ≈ 65k×0,003 + 3k×0,15 = $0,00065
Ralph, ronde ke-20: konteks 18k semua miss → 18k×0,15 = $0,0027

**Ralph ~4× lebih mahal per ronde** karena cache dingin.

**Tapi** Goal akumulasi 65k vs Ralph 18k — di ronde 50, Goal ~137k, Ralph tetap 18k.

> **Perkiraan: Ralph menang hanya kalau tugas > ~50 ronde.** Di bawah itu, cache hangat Goal lebih murah.

**Status: `[COMPUTED]` dari asumsi, bukan `[MEASURED]`. Perlu diuji.**

---

## 6. Yang perlu diperbaiki, dengan bukti

| # | Perbaikan | Bukti | Prioritas |
|---|---|---|---|
| 1 | **Deteksi stagnasi** di `tool-goal`/`tool-ralph` | 190 pengulangan, 44,8% biaya | 🔴 **P0** |
| 2 | Pesan error yang menyebut solusi | `"valid only with action edit"` tidak membantu | 🟠 P1 |
| 3 | Bedakan break: compaction vs injeksi | 58 "prompt melompat" belum dipilah | 🟡 P2 |
| 4 | Ukur Ralph vs Goal secara prospektif | `ralph` 0 pemakaian | 🟡 P2 |

### 6.1 Usulan konkret untuk P0

`ToolGuard` sudah monotonik dan **tidak bisa dilewati** `[READ]` D4 §2.4. Cocok untuk ini:

```js
// Di tool-goal / tool-ralph: tolak panggilan identik ke-3
let lastSig = null, repeat = 0;

(ctx) => (execution) => {
  const sig = execution.name + ":" + stableStringify(execution.args);
  if (sig === lastSig) {
    repeat++;
    if (repeat >= 2) {
      return `Panggilan identik sudah gagal ${repeat + 1}x. ` +
             `Baca ulang pesan error dan ubah argumen. ` +
             `Argumen sebelumnya: ${truncate(sig, 200)}`;
    }
  } else {
    lastSig = sig; repeat = 0;
  }
};
```

**Kenapa guard, bukan prompt:** prompt bisa diabaikan model. Guard **tidak bisa** `[READ]`.

**Kenapa harus dicatat:** S5 (`H1`) — penghentian wajib tercatat di log, bukan diam-diam.

---

## 7. Batas pengukuran ini — jujur

| Batas | Penjelasan |
|---|---|
| **Satu mesin, satu pengguna** | 44 sesi, bukan sampel representatif |
| **Harga off-peak** | Peak 2× lebih mahal |
| **`cacheReadTokens` diasumsikan benar** | Tidak diverifikasi silang ke tagihan |
| **Bukan biaya sebenarnya** | Ini estimasi dari token × harga publik. 9Router mungkin menagih berbeda |
| **Regresi global tidak valid** | Harus per sesi; sudah diperbaiki |
| **Ralph tidak terukur** | 0 pemakaian |
| **Break cause heuristik** | 58 "prompt melompat" belum dipilah compaction vs injeksi |

**Yang TIDAK diklaim:** bahwa ini mewakili beban kerja orang lain, atau bahwa angka ini akan bertahan setelah DSH berubah versi.

---

## 8. Kesimpulan

### Yang terbukti

1. **Cache sangat efektif** — 94,5% penghematan, break 2,12% (lulus target <3%)
2. **Delegasi model tidak merusak cache** — break karena ganti model hanya 1 dari 71
3. **Pertumbuhan konteks = 2.376 token/step** — sesi 849 step mencapai 717k token
4. **Loop mandek NYATA** — 190 pengulangan identik, 44,8% biaya sesi
5. **DSH tidak punya pertahanan** — tidak ada deteksi stagnasi, terbukti di log

### Yang belum terjawab

1. Ralph vs Goal — perlu uji prospektif
2. Apakah 58 "prompt melompat" itu compaction
3. Apakah masalah `update_goal` sudah diperbaiki di DSH v4

### Satu kalimat

> **Blocker API key tidak nyata. Data sudah ada di log. Dan log itu langsung menunjukkan bug yang diprediksi riset — 190 kali pengulangan identik, 44,8% biaya hangus — tanpa perlu satu pun panggilan API baru.**

---

## 9. Cara reproduksi

```bash
cd /home/rafif/Projects/dst-routing-v3/research/agentic-deepdive
python3 raw/measure/hitung-biaya.py            # biaya + pertumbuhan
python3 raw/measure/ukur-cache.py              # cache + break
```

Keduanya membaca `~/.dsh/sessions/--home-rafif-Projects-dst-routing-v3--/`.
Untuk sesi lain: `python3 raw/measure/hitung-biaya.py ~/.dsh/sessions/NAMA`.
