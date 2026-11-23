# D6 — Sesi & Persistensi

> Lapisan 6 dari 7. Ditulis 8 November 2026.
> Sumber: `raw/dsh/docs/session-format-status.md`, `architecture.md` §Session log, `capability-seams.md`.

---

## 1. Prinsip dasar

Dari `architecture.md`: `[READ]`

> "The session log is **the source of the context the model sees**. `deriveMessages()` **projects model history from it**."

**Riwayat model bukan struktur terpisah.** Ia adalah proyeksi dari log peristiwa. Ini konsekuensi langsung dari invarian "model-visible means logged" (D3 §3.1).

---

## 2. Dua jenis peristiwa

Dari `architecture.md`: `[READ]`

| Jenis | Contoh | Sifat |
|---|---|---|
| **Durable session events** | `turn/*`, `step/*`, `system/message`, `user/message`, `assistant/message`, `assistant/attempt`, `tool/*` | tercatat, bisa direplay |
| **Live extension points** | `agent/*`, `llm/*` | proses-lokal, transient |

Dan aturannya: `[READ]`

> "Each `assistant/message` embeds the **exact compact timed stream** that produced its assembled content; `assistant/attempt` retains settled failed, retried, cancelled, and stream-error attempts **without adding model history**."

**Dua hal yang dipisahkan:**
- `assistant/message` — berhasil, **masuk riwayat model**
- `assistant/attempt` — gagal/retry/cancel, **tidak masuk riwayat** tapi tetap tercatat

Ini menyelesaikan masalah yang halus: bagimana mencatat percobaan gagal tanpa mencemari konteks model.

---

## 3. Versioning format

`session-format-status.md` mendefinisikan mekanisme yang sangat ketat. `[READ]`

### 3.1 Tiga sumber kebenaran yang terpisah

| Sumber | Isi | Otoritas |
|---|---|---|
| **Checkout writer** | `SESSION_FORMAT_VERSION` di `packages/core/session/src/types.ts` | **satu-satunya** angka yang di-maintain tangan di kode |
| **Finalization record** | `latestFinalizedVersion: 4` | baseline kompatibilitas yang diterima |
| **Release record** | `latestReleasedVersion: 4`, `evidenceTag: dsh-v0.2.0-rc.2` | versi yang benar-benar terbit |

Dan penegasan yang eksplisit: `[READ]`

> "A package version, codec export name, fixture filename, or **projection-cache version is not the writer authority**."

**Kenapa tiga, bukan satu?** Karena "sudah diimplementasi", "sudah diterima sebagai baseline", dan "sudah terbit" adalah tiga hal berbeda. Menggabungkannya membuat tidak mungkin membedakan "belum selesai" dari "belum rilis".

### 3.2 Migrasi antargenerasi

> "A stored-session `open` selects that same generation, **refuses a future version**, or **decodes and composes the static adjacent migration chain once** before returning validated current logical events." `[READ]`

**Tiga perilaku:**
1. Versi sama → buka langsung
2. Versi lebih baru → **tolak** (jangan coba-coba)
3. Versi lebih lama → jalankan rantai migrasi `vN → vN+1` sampai versi sekarang

Dan: *"each adjacent migration package owns exactly **one** `vN -> vN+1` step."* `[READ]`

**Satu paket = satu langkah migrasi.** Tidak ada migrasi "v2 → v5" yang melompat.

### 3.3 Generasi tidak pernah ditimpa

> "committed generation paths are **never renamed, replaced, or deleted**." `[READ]`

Dan: *"a write open first encodes, verifies, and **exclusively publishes the final version-named successor beside the unchanged source**."* `[READ]`

**Artinya**: menulis ulang sesi menghasilkan **file baru**, bukan menimpa yang lama. Sumber tetap ada.

Ini memberi:
- Rollback gratis
- Audit trail
- Tidak ada kehilangan data karena migrasi gagal

### 3.4 Format file

> "JSONL v0 uses `session.jsonl[.zstd]`, v1 and later use lowercase `session.vN.jsonl[.zstd]`" `[READ]`

**JSONL** — satu peristiwa per baris. Bisa di-append, bisa dibaca streaming, bisa dipulihkan kalau terpotong.

---

## 4. Pemulihan dari kerusakan

> "Ordinary repair of an unsealed interrupted tail remains a **handle consumer responsibility**; migration inserts a missing interrupted `turn/end` only for the bounded released restart already sealed by a later `turn/start`." `[READ]`

**Dua tingkat pemulihan:**
1. **Tail terpotong biasa** — tanggung jawab konsumen handle (bukan migrasi)
2. **Restart yang sudah ter-seal** — migrasi menyisipkan `turn/end` yang hilang

Ini konservatif: migrasi **tidak** memperbaiki semua kerusakan, hanya yang sudah jelas (ada `turn/start` berikutnya yang menandakan restart).

---

## 5. Proyeksi dan carrier

> "**Projection seam.** `dsh-session-projection` owns `ctx.sessionProjections`: registered units fold committed events; carriers read selected client views through `snapshot()`." `[READ]`

**Arsitektur:**
```
session events (append-only)
    → sessionProjections (unit yang fold)
    → snapshot() untuk client
```

Dan: *"Domain services **await registration**, retain private handles, and expose business methods."* `[READ]`

**Artinya**: layanan yang butuh proyeksi **menunggu** sampai proyeksi terdaftar. Tidak ada akses langsung ke event mentah.

---

## 6. Query dan penyimpanan

Dari capability-seams: `[READ]`

| Service | Peran |
|---|---|
| `ctx.sessionPersistence` | **seam** — implementasi `session-persistence-jsonl` |
| `ctx.sessions` | **core** — instance sesi append-only, event feed |
| `ctx.sessionQuery` | **seam** — query atas sesi |
| `ctx.storage` | **seam** — penyimpanan umum |
| `ctx.spillStore` | **seam** — penyimpanan untuk data yang tumpah |

`session-query-sqlite` adalah implementasi query berbasis SQLite. `[READ]`

**Pemisahan yang benar**: persistensi (tulis) dan query (baca) adalah dua seam berbeda. Kamu bisa punya JSONL untuk persistensi dan SQLite untuk query.

---

## 7. Bandingkan dengan M2

| Keputusan M2 | DSH | Penilaian |
|---|---|---|
| **K6** State | log peristiwa + proyeksi | **Sangat kuat** — invarian formal |
| K4 Hasil tool | `assistant/attempt` tidak masuk riwayat | **Nuansa yang tidak ada di M2** |

### 7.1 Yang DSH tambahkan ke M2

M2 K6 hanya bilang "log peristiwa sebagai sumber kebenaran". DSH menambahkan tiga lapis yang tidak saya antisipasi:

1. **Pemisahan message vs attempt** — percobaan gagal dicatat tapi tidak masuk riwayat
2. **Generasi immutable** — tulis ulang = file baru, bukan timpa
3. **Tiga sumber kebenaran versi** — writer / finalized / released

Nomor 3 adalah yang paling jarang. Kebanyakan sistem menyimpan satu angka versi dan berharap yang terbaik.

---

## 8. Anti-hipotesis

### 8.1 Apakah "generasi tidak pernah dihapus" menyebabkan disk penuh?

**Bantalan**: setiap tulis ulang menambah file baru.
**Tanggapan**: **Risiko nyata.** Tidak ada mekanisme garbage collection yang saya temukan di dokumen. Mungkin ada di luar cakupan, atau mungkin memang masalah. `[GAP]`

### 8.2 Apakah tiga sumber kebenaran versi itu praktis?

**Bantalan**: tiga tempat untuk salah.
**Tanggapan**: mereka mengakui risikonya dan menambahkan pengecekan: *"The documentation-standard test checks record structure, bilingual equality, evidence-tag and writer-path consistency, and that the documented release does not exceed the checkout writer."* `[READ]`

Tapi juga jujur: *"This keyless check does not query GitHub or prove that the record is up to date."* `[READ]`

### 8.3 Apakah JSONL cukup untuk sesi besar?

**Bantalan**: sesi 100k+ event, file jadi besar.
**Tanggapan**: ada `.zstd` untuk kompresi, dan `spillStore` untuk data yang tumpah. Tapi tidak ada angka ukuran. `[GAP]`

---

## 9. Gap

1. **Garbage collection** untuk generasi lama — tidak ditemukan.
2. **Ukuran sesi tipikal** — tidak ada angka.
3. **Threshold kapan `spillStore` dipakai** — belum dibaca.
4. **`persistence-catalog.md` 367 KB** — belum dibaca, kemungkinan berisi detail lengkap.
5. **Bagaimana proyeksi di-cache** — disebut "projection-cache version" tapi tidak dijelaskan.

---

## 10. Sumber

1. `raw/dsh/docs/session-format-status.md` — tiga sumber kebenaran, migrasi, release record. `[READ]`
2. `raw/dsh/docs/architecture.md` §Session log. `[READ]`
3. `raw/dsh/docs/capability-seams.md` — `ctx.sessions`, `ctx.sessionPersistence`, `ctx.sessionQuery`. `[READ]`
4. D3 — invarian "model-visible means logged". `[internal]`
5. M2 K6. `[internal]`
