# M1 — Context Window Problem: Mengapa Konteks Panjang Merusak Agen

> Modul 1 dari rencana v2. Ditulis 8 November 2026.
> Tujuan: bukan mengumpulkan fakta tentang konteks panjang, tapi **memisahkan apa yang bisa dikendalikan dari apa yang tidak.**

---

## Daftar Isi

1. [Ringkasan: satu kalimat](#1-ringkasan)
2. [Context rot: degradasi yang tidak rata](#2-context-rot)
3. [Posisi matters: lost in the middle](#3-posisi)
4. [Taksonomi 4 kegagalan](#4-taksonomi)
5. [Mekanisme: mengapa ini terjadi](#5-mekanisme)
6. [Model pertumbuhan biaya](#6-model-pertumbuhan)
7. [Yang bisa dikendalikan vs tidak](#7-kendali)
8. [Anti-hipotesis](#8-anti-hipotesis)
9. [Gap](#9-gap)
10. [Sumber](#10-sumber)

---

## 1. Ringkasan

Konteks panjang bukan sumber daya gratis yang tinggal diisi. Ia punya tiga biaya yang berbeda jenis:

| Biaya | Sifat | Bisa dikendalikan? |
|---|---|---|
| **Uang** (token) | kuadratik terhadap panjang trajektori | ya — via P dan g |
| **Kualitas** (akurasi turun) | non-uniform, tergantung isi dan posisi | sebagian |
| **Latensi** | hampir linier dengan token | ya |

**Kesalahan paling umum**: mengira jendela konteks besar = masalah selesai. Chroma menguji 18 model dan menemukan degradasi **bahkan pada tugas retrieval sederhana**, dengan pola yang **tidak seragam** antar model. `[READ]`

---

## 2. Context rot

Sumber: Chroma Research, "Context Rot", https://research.trychroma.com/context-rot `[READ]`

### 2.1 Mengapa NIAH menyesatkan

> "NIAH is fundamentally a simple retrieval task... While scalable, this benchmark typically assesses **direct lexical matching**, which may not be representative of flexible, semantically oriented tasks." `[READ]`

Model mendapat skor hampir sempurna pada NIAH, lalu disimpulkan "long context sudah terpecahkan". Chroma memperluas NIAH dengan tiga variasi:

1. **Needle semantik** (bukan leksikal) — harus menyimpulkan, bukan mencocokkan kata
2. **Distraktor** — konten yang topiknya terkait tapi tidak menjawab
3. **Variasi haystack** — mengubah struktur, bukan hanya panjang

### 2.2 Temuan inti

> "even under these minimal conditions, model performance degrades as input length increases, often in **surprising and non-uniform ways**." `[READ]`

**Non-uniform** adalah kata kuncinya. Ini bukan kurva penurunan mulus. Model berbeda punya titik jatuh berbeda, dan **jenis isi** mengubah laju penurunan.

### 2.3 Distraktor vs konten irelevan — perbedaan yang penting

Chroma membedakan dua hal yang sering dicampur: `[READ]`

| Jenis | Definisi | Efek |
|---|---|---|
| **Distraktor** | topiknya **terkait** needle, tapi tidak menjawab | lebih merusak |
| **Konten irelevan** | tidak berhubungan sama sekali | kurang merusak |

**Implikasi praktis**: memenuhi konteks dengan dokumen yang *mirip* lebih berbahaya daripada memenuhi dengan yang *jelas tidak relevan*. Ini berlawanan dengan intuisi "buang yang tidak relevan saja".

### 2.4 Jenis isi mengubah laju, bukan hanya jumlah

Dari tugas Latent List:

> "adding list operations that **locally cancel each other out** degrades model performance more significantly compared to adding print statements." `[READ]`

Dua penambahan dengan panjang token sama bisa punya dampak berbeda. **Jumlah token bukan satu-satunya variabel; struktur informasi juga.**

### 2.5 Skala pengujian

18 model, **194.480 panggilan**. `[READ]`

---

## 3. Posisi matters

Sumber: Liu et al., "Lost in the Middle", arXiv 2307.03172, TACL 2023. `[READ]`

> "we observe that performance is often **highest when relevant information occurs at the beginning or end** of the input context, and **significantly degrades when models must access relevant information in the middle** of long contexts, even for explicitly long-context models." `[READ]`

Dua tugas diuji: multi-document QA dan key-value retrieval. Keduanya menunjukkan pola U terbalik.

### 3.1 Mengapa ini penting untuk harness

Kalau model lebih baik membaca awal dan akhir, maka **penempatan informasi adalah keputusan desain**, bukan detail.

Ini menjelaskan mengapa Manus memakai **recitation**: menulis ulang todo list di akhir konteks untuk mendorong rencana global ke jendela atensi terakhir (paket B §1.4). Dan mengapa Claude Code menaruh runtime context di pesan user terakhir, bukan di system prompt.

---

## 4. Taksonomi 4 kegagalan

Sumber: Drew Breunig, "How Long Contexts Fail" (22 Jun 2025) `[READ]`

| Mode | Definisi | Bukti |
|---|---|---|
| **Poisoning** | halusinasi/error masuk konteks lalu dirujuk berulang | Gemini 2.5 di Pokémon: "many parts of the context (goals, summary) are 'poisoned'... the model can become fixated on achieving impossible or irrelevant goals" |
| **Distraction** | konteks begitu panjang → model terlalu fokus pada konteks, mengabaikan training | Gemini 2.5: "as the context grew significantly beyond 100k tokens, the agent showed a tendency toward favoring repeating actions from its vast history" |
| **Confusion** | konten superflu memengaruhi jawaban | BFCL v3: **setiap** model lebih buruk dengan >1 tool; GeoEngine: Llama 3.1 8b gagal dengan 46 tool, berhasil dengan 19 |
| **Clash** | bagian konteks saling bertentangan | arXiv 2505.06120: penurunan rata-rata **39%** `[READ abstrak]`; o3 dari **98,1 → 64,1** `[VIA-Breunig, bukan abstrak]` |

### 4.1 Context clash adalah yang paling relevan untuk harness

Sumber: arXiv 2505.06120, "LLMs Get Lost In Multi-Turn Conversation". `[READ]`

> "We find that LLMs often make assumptions in early turns and prematurely attempt to generate final solutions, on which they overly rely... **when LLMs take a wrong turn in a conversation, they get lost and do not recover**." `[READ]`

Eksperimen: prompt benchmark dipecah menjadi beberapa pesan bertahap (informasi sama, urutan berbeda). Hasil: **turun 39% rata-rata** `[READ abstrak]`.

Angka o3 **98,1 → 64,1** berasal dari Breunig yang membaca paper penuh, **bukan dari abstrak**. Saya tidak memverifikasinya ke tabel paper. Ditandai `[VIA]`. `[KOREKSI 8 Nov]`

**Ini serangan langsung pada asumsi harness**: "kalau informasi sudah ada di konteks, model akan memakainya". Tidak. Kalau informasi datang bertahap dan model sempat menjawab salah di tengah, jawaban salah itu **mencemari** jawaban akhir.

**Implikasi desain**: harness yang menampilkan jawaban parsial model sebelumnya berisiko. Ini argumen untuk **tidak** menampilkan draft ke model sendiri, atau untuk menandai draft secara eksplisit.

---

## 5. Mekanisme

### 5.1 Attention budget

Dari Anthropic "Effective context engineering":

> "LLMs ... have an 'attention budget' that they draw on when parsing large volumes of context. Every new token introduced depletes this budget by some amount, increasing the need to carefully curate the tokens available." `[READ]`

Dasar arsitektural: transformer menghasilkan **n² hubungan berpasangan** untuk n token. Saat n naik, kemampuan menangkap hubungan itu "teregang tipis".

Dan: model dilatih pada distribusi di mana sekuens pendek lebih umum, sehingga punya **lebih sedikit parameter khusus** untuk dependensi lintas-konteks panjang. `[READ]`

### 5.2 Gradient, bukan cliff

> "These factors create a **performance gradient rather than a hard cliff**: models remain highly capable at longer contexts but may show reduced precision for information retrieval and long-range reasoning." `[READ]`

Ini penting: tidak ada titik pasti di mana model "mati". Ada penurunan bertahap. Artinya **ambang batas adalah pilihan kebijakan**, bukan fakta fisik.

---

## 6. Model pertumbuhan biaya

Turunan dari paket W, diuji pada data nyata. `[COMPUTED]`

```
T(L) = L · P + g · L(L−1)/2

T = total token input
L = jumlah panggilan (turn)
P = konteks awal (preamble efektif)
g = pertumbuhan rata-rata per panggilan
```

Dibagi L: `T/L = P + g(L−1)/2` — regresi linear memberi P dan g.

### 6.1 Angka terukur (GLM high / DeepSWE, 2.994 trial)

| Harness | P | g | Titik impas L≈2P/g | L median |
|---|---|---|---|---|
| claude-code | **61.384** | **372** | **165** | 73 |
| kimi-code | 51.587 | 922 | 56 | 78 |
| openclaw | 46.601 | 190 | 246 | 145 |
| hermes | 40.164 | 1.102 | 37 | 70 |
| **mini-swe-agent** | **32.801** | 725 | 45 | 103 |

### 6.2 Yang membuat model ini berguna

Suku kedua tumbuh **kuadratik**. Ini konfirmasi empiris pernyataan OpenAI tentang Codex: *"the agent loop is quadratic... when we get cache hits, sampling the model is linear."*

Tapi nuansanya: **cache menghilangkan biaya prefill ulang, bukan biaya token yang dikirim.** Total token tetap ditagih — hanya harganya turun.

### 6.3 Batasan model (jujur)

`P` **bukan konstanta per harness.** Diuji pada satu trajektori Hermes: P = 12.512, sedangkan P dari regresi lintas-trial = 40.164. **Selisih 3,2x.**

Artinya `T = L·P + g·L(L−1)/2` adalah **aproksimasi agregat**, bukan hukum per-trajektori. R² berkisar **0,08–0,78** tergantung harness. `[READ]`

---

## 7. Yang bisa dikendalikan vs tidak

Ini bagian yang membuat M1 berguna.

### 7.1 Tidak bisa dikendalikan dari harness

| Faktor | Mengapa |
|---|---|
| Attention budget model | properti arsitektur |
| Distribusi training (sekuens pendek dominan) | properti model |
| Degradasi non-uniform antar model | properti model |
| Context clash setelah salah langkah | sifat autoregresif |

### 7.2 Bisa dikendalikan

| Tuas | Mekanisme | Efek |
|---|---|---|
| **P** (konteks awal) | kecilkan system prompt, defer tool schema | menurunkan token/turn |
| **g** (pertumbuhan/turn) | compaction, tool-result clearing, ringkasan hasil | menurunkan laju |
| **L** (jumlah turn) | terminasi lebih baik, deteksi loop | menurunkan keduanya |
| **Penempatan** | info penting di awal/akhir, recitation | mitigasi lost-in-the-middle |
| **Pemisahan konteks** | subagent, sesi baru | menghindari akumulasi |
| **Distraktor** | buang yang *mirip*, bukan hanya yang tidak relevan | mitigasi confusion |

### 7.3 Yang **tidak** menyelesaikan masalah

| Pendekatan | Mengapa gagal |
|---|---|
| Jendela konteks lebih besar | Chroma: degradasi terjadi **jauh sebelum** jendela penuh |
| "Buang yang tidak relevan" saja | distraktor (topik mirip) lebih merusak daripada konten acak |
| Cache hit tinggi | menghemat uang, bukan kualitas; token tetap dikirim |
| Prompt lebih tegas | clash terjadi karena riwayat, bukan instruksi kurang |

---

## 8. Anti-hipotesis

Klaim di modul ini diuji ulang terhadap kemungkinan bantahan.

### 8.1 Apakah context rot itu nyata atau artefak benchmark?

**Bantahan**: NIAH sintetis; tugas nyata berbeda.
**Tanggapan**: Chroma menguji dengan needle semantik, distraktor, dan variasi haystack — semua tetap menunjukkan degradasi. arXiv 2505.06120 memakai prompt dari benchmark nyata yang dipecah, dan menemukan **39% penurunan**. Dua metodologi berbeda, arah sama. `[READ]`

### 8.2 Apakah "titik impas" itu stabil?

**Bantahan**: P bukan konstanta.
**Tanggapan**: **Benar.** Sudah diukur: 12.512 vs 40.164 pada harness yang sama. Titik impas harus diperlakukan sebagai **rentang**, bukan angka. Model pertumbuhan menjelaskan **bentuk** kurva (kuadratik), bukan nilai pasti. Diuji dan dilaporkan batasnya.

### 8.3 Apakah degradasi bisa diatasi dengan model lebih besar?

**Bantahan**: model frontier lebih tahan.
**Tanggapan**: Chroma menguji 18 model termasuk closed-source teratas; degradasi muncul di semua. Breunig: "While some models exhibit more gentle degradation than others, this characteristic emerges across all models." `[READ]` — tapi **laju** berbeda, jadi ini kuantitatif, bukan kualitatif.

### 8.4 Apakah lost-in-the-middle masih berlaku untuk model 2026?

**Bantahan**: paper itu 2023.
**Tanggapan**: **Tidak terverifikasi.** Chroma tidak menguji posisi secara terpisah. Ini gap nyata — klaim posisi saya pinjam dari paper 2023, dan model 2026 mungkin berbeda. Ditandai sebagai `[BELUM DIVERIFIKASI untuk model 2026]`.

---

## 9. Gap

1. **Lost-in-the-middle pada model 2026** — paper aslinya 2023. Tidak ada sumber yang menguji ulang posisi pada model terkini.
2. **Angka NoLiMa/RULER/LongBench** — belum diambil; hanya disebut lewat Chroma.
3. **Hubungan antara panjang konteks dan kualitas pada *harness nyata*** — semua bukti di sini dari benchmark sintetis atau PTU, bukan dari trajektori agen sungguhan.
4. **Ambang praktis** — tidak ada sumber yang memberi angka "di atas X token, kualitas turun Y%" yang bisa dipakai sebagai kebijakan.

---

## 10. Sumber

**Dibaca penuh**
1. Chroma — Context Rot. https://research.trychroma.com/context-rot → `raw/chroma-context-rot.md` `[READ]`
2. Liu et al. — Lost in the Middle. arXiv 2307.03172. `[READ]` (abstrak)
3. Breunig — How Long Contexts Fail. 22 Jun 2025. `[READ]`
4. Anthropic — Effective context engineering for AI agents. 29 Sep 2025. `[READ]`
5. arXiv 2505.06120 — LLMs Get Lost In Multi-Turn Conversation. `[READ]` (abstrak)

**Turunan**
6. Paket W — regresi P dan g. `[internal]`

**Belum diambil**
7. NoLiMa, RULER, LongBench, AbsenceBench, MRCR — semua hanya lewat rujukan Chroma. `[GAP]`
