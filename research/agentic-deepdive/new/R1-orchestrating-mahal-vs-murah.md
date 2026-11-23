# R1 — Orchestrating Model Mahal vs Murah: Riset Lengkap + Anti-Tesis

> Ditulis 8 November 2026. Menjawab: **bagaimana membangun sistem yang cost-efficient tapi hasilnya setara model mahal penuh, di DSH atau harness apa pun.**
>
> Setiap klaim punya anti-tesis. Yang bertentangan dicatat berdampingan, tidak dipaksa rukun.

---

## Ringkasan: tiga jawaban, dan yang paling kuat

| Pendekatan | Bukti | Status |
|---|---|---|
| **Router** (pilih model sebelum jalan) | LLMRouterBench: banyak router **gagal kalahkan baseline** | **LEMAH** |
| **Cascade** (murah dulu, verifier memutuskan) | FrugalGPT 98% lebih murah; tapi rapuh kalau verifier salah | **KUAT bersyarat** |
| **Orchestrator-executor** (mahal memimpin, murah mengeksekusi) | MinionS 97,9% kualitas @ 5,7x lebih murah; Writer +41% | **PALING KUAT** |

**Tapi ada antitesis keras untuk ketiganya** — lihat §6.

---

## 1. Ketiga pendekatan, dibedakan tegas

Sumber: [dreaming.press, "LLM Cascade vs Router"](https://dreaming.press/posts/llm-cascade-vs-router.html) (2 Jul 2026) `[READ]`

> "A router picks a model **before it sees the answer**; a cascade tries the cheap one first and **escalates only if a judge says so**."

Dan yang ketiga, orchestrator-executor: **model mahal memimpin, model murah mengeksekusi**.

### 1.1 Kapan masing-masing dipakai

| | Router | Cascade | Orchestrator-Executor |
|---|---|---|---|
| **Kapan memutuskan** | Sebelum generasi | Setelah melihat jawaban | Sebelum generasi (per peran) |
| **Yang diputuskan** | Model mana | Eskalasi atau terima | Peran mana pakai model mana |
| **Lantai kualitas** | Tidak ada | Model mahal | Model mahal (di posisi orkestrator) |
| **Biaya per request** | 1 model + klasifikasi | murah + verifier (+ mahal kalau eskalasi) | mahal (orkestrator) + murah (pekerja) |

---

## 2. Router: bukti lemah

### 2.1 LLMRouterBench

Sumber: arXiv 2601.07206, ACL 2026 Findings. 400K instance, 21 dataset, 33 model, 10 baseline routing. `[READ]`

> "While confirming strong model complementarity—the central premise of LLM routing—we find that **many routing methods exhibit similar performance under unified evaluation**, and **several recent approaches, including commercial routers, fail to reliably outperform a simple baseline**."

> "a substantial gap remains to the Oracle, driven primarily by **persistent model-recall failures**."

### 2.2 Tafsiran

**Routing punya masalah fundamental**: ia bertaruh **sebelum** melihat jawaban. Kalau classifier salah, jawaban buruk **terkirim** — tidak ada kesempatan kedua.

Dan **model-recall failure** berarti: router tidak bisa mengingat model mana yang benar untuk jenis task tertentu.

### 2.3 Anti-tesis untuk router

FrugalGPT dan RouteLLM **mengklaim** hemat besar. Kenyataan: keduanya diukur pada **benchmark**, bukan **traffic nyata**. LLMRouterBench mengukur pada 33 model — dan menemukan klaimnya tidak bertahan.

**Namun**: LLMRouterBench juga mengonfirmasi **"strong model complementarity"** — premis dasarnya benar bahwa model berbeda unggul di hal berbeda. Yang gagal adalah **cara memanfaatkannya**.

---

## 3. Cascade: kuat, tapi rapuh pada verifier

### 3.1 FrugalGPT

Sumber: arXiv 2305.05176. `[READ]`

> "FrugalGPT can match the performance of the best individual LLM (e.g. GPT-4) with **up to 98% cost reduction** or improve the accuracy over GPT-4 by 4% with the same cost."

### 3.2 ⚠ Apa yang tidak disebut dalam abstrak

Sumber: [dreaming.press](https://dreaming.press/posts/llm-cascade-vs-router.html) `[READ]`

> "The number that got quoted was 98%. **The number that mattered was buried in the method**: to decide whether an answer was 'reliable,' they had to **train a separate DistilBERT scorer** to grade question-answer pairs."

> "That is the tell. Cheap-model-first is trivial... The hard, load-bearing component FrugalGPT actually contributed is **the judge**."

### 3.3 Matematika cascade

```
Biaya ≈ biaya_murah + biaya_verifier + (laju_eskalasi × biaya_mahal)
```

**Dan**: `[READ]`

> "the escalation rate is **not a property of your models**. It is a property of **your judge**."

### 3.4 Verifier gagal dalam dua arah

| Kegagalan | Efek | Terlihat di mana |
|---|---|---|
| **False-accept** | Jawaban murah yang salah lolos | **Pengguna** (tak terlihat di dashboard biaya) |
| **False-escalate** | Jawaban benar dieskalasi | **Tagihan** (tak terlihat oleh pengguna) |

### 3.5 Insiden nyata

`[READ]`

> "One documented production cascade used **a schema check as its verifier**; a provider-side update quietly changed the cheap model's output formatting, the schema check began failing on nearly every response, and the system **escalated roughly 90% of traffic** to the most expensive model."

**Ini bukan hipotetis.** Satu perubahan format dari provider → seluruh traffic eskalasi → tagihan meledak, tanpa perubahan traffic.

### 3.6 Serangan

> "because escalation is input-triggered, a 2026 paper shows it becomes an **attack surface**: an adversary who can craft inputs that always trip the verifier can **drive your inference bill at will**."

Sumber: arXiv 2605.17288, "When Efficiency Backfires".

### 3.7 Angka yang bisa dicapai kalau benar

> "a **well-calibrated** cascade can cut cost by up to **79.5%** while holding 90% of frontier quality — but the operative word is **calibrated, on your own traffic**, not inherited from a paper." `[READ]`

### 3.8 Kapan cascade bekerja

`[READ]`

> "Reach for a cascade when the verifier can be **cheap and near-deterministic**... If your output is **code that compiles, JSON that validates against a schema, SQL that runs, arithmetic you can recompute**, the judge is almost free and almost perfect."

> "If your output is **open-ended prose**, quality is a judgment call, the verifier is nearly as hard as the task, and **you should be skeptical**."

**Ini jawaban paling actionable untuk pertanyaan Anda**: cascade cocok kalau ada **oracle deterministik**, tidak cocok untuk output terbuka.

---

## 4. Orchestrator-executor: bukti terkuat

### 4.1 MinionS (Stanford, Feb 2025)

Sumber: arXiv 2502.15964. `[READ]`

**Naive protocol** (model lokal & remote ngobrol bolak-balik):
- Biaya remote turun **30,4x**
- Tapi hanya **87%** kualitas frontier

**MinionS** (remote mendekomposisi, lokal mengeksekusi paralel):
- Biaya turun **5,7x**
- Kualitas **97,9%** dari remote saja

**Dua kegagalan naive yang mereka identifikasi:**
1. Model lokal kesulitan **mengikuti instruksi multi-langkah** remote
2. Model lokal kesulitan **bernalar atas konteks panjang**

**Ini penting**: naive (lokal baca semua, remote menjawab) **jauh lebih murah** (30,4x) tapi **jauh lebih buruk** (87%). Dekomposisi menukar sebagian penghematan dengan kualitas.

### 4.2 COPE (TMLR 2026)

Sumber: arXiv 2506.11578. `[READ]`

> "A **planner** model first generates a plan that serves as a **lightweight intermediate** that guides a downstream **executor** model. Small and large models **take turns acting as planner and executor**, exchanging plans in a multi-stage cascade."

**Temuan**: *"larger planners improve smaller executors"* `[VIA-Arize]`

**Implikasi**: planner adalah **lapisan dengan lantai kapabilitas**. Model kecil sebagai planner merugikan model besar sebagai executor.

### 4.3 Writer (Jul 2026) — harness effect

Sumber: arXiv 2607.06906. 22 task terkunci, 6 model, hanya **lapisan orkestrasi** yang diganti. `[READ]`

| Metrik | Loop konvensional | Writer Agent Harness | Perubahan |
|---|---|---|---|
| Biaya per task | $0,21 | **$0,12** | **−41%** |
| Wall-clock median | 48 s | **27 s** | **−44%** |
| Token per task | 14,2k | **8,8k** | **−38%** |
| Kualitas | 0,78 | 0,81 | parity |

Dan: **kualitas per dolar naik 82%**; task-completion per juta token dari **54,9 → 92,0**.

**Temuan paling penting**: `[READ]`

> "**Efficiency is model-invariant** — every model gets cheaper (33-61%) — while **quality gains are capability-dependent**: a model's gain correlates almost perfectly with its baseline strength (**r=0.99, n=6**)."

Nama fenomena: **"harness leverage"**.

**Dan yang paling relevan untuk Anda**: `[READ]`

> "On this workload **the orchestration layer moved cost per task more than the full spread of the model menu did**."

**Artinya**: memilih harness yang tepat mengalahkan memilih model yang tepat, pada workload ini.

### 4.4 Databricks: model murah bisa lebih mahal per task

Sumber: dikutip Arize. `[READ]`

| Model | Task completion | **Biaya per task** |
|---|---|---|
| Opus 4.8 | **87%** | $1,94 |
| GLM 5.2 | *tied* dengan Opus | **$1,28** |
| Sonnet 5 | 81% | $2,09 |

> "Sonnet 5 is about **1.7x cheaper than Opus 4.8 per token**, but it **cost more per task** because it read and reasoned through **1.9x more tokens** to get there. **The cheaper-per-token model was the more expensive model.**"

**Ini anti-tesis paling kuat untuk "pakai model murah untuk hemat"**: harga per token bukan harga per task.

---

## 5. Apa yang seharusnya dikerjakan model mahal vs murah

Sintesis dari COPE, MinionS, Writer, Foreman, dan Arize.

### 5.1 Model MAHAL di: **keputusan yang sulit diverifikasi**

| Tugas | Mengapa mahal |
|---|---|
| **Dekomposisi task** | Salah pecah → seluruh pekerjaan salah |
| **Penilaian kualitas** | Menilai output lebih sulit dari menghasilkan |
| **Sintesis lintas domain** | Butuh judgment lintas konteks |
| **Keputusan berhenti** | Tahu kapan cukup |
| **Menangani kegagalan** | Mengenali mode kegagalan |

### 5.2 Model MURAH di: **pekerjaan yang punya oracle**

| Tugas | Mengapa murah |
|---|---|
| Ekstraksi data | Hasil bisa dicek |
| Refactoring mekanis | Tes menentukan benar/salah |
| Menulis kode dengan spec ketat | Compile + test |
| Pencarian | Recall terukur |
| Menjalankan perintah | Exit code |
| Ringkasan chunk | Bisa dibandingkan dengan sumber |

### 5.3 Aturan yang muncul

> **Model mahal memutuskan. Model murah mengerjakan. Verifikasi deterministik memisahkan keduanya.**

Dan dari Writer: **efisiensi invariant model, kualitas tergantung kapabilitas**. Artinya model murah **tidak** akan mendapat manfaat lebih besar dari harness yang baik — model mahal yang mendapat paling banyak.

`[KONTRADIKSI]`: ini berarti "harness baik membuat model murah setara mahal" **salah**. Harness baik membuat **semua** lebih murah, tapi **jarak kualitas tetap ada**.

---

## 6. Anti-tesis: tiga bantahan keras

### 6.1 "Orkestrator murah bisa menggantikan mahal" — SALAH

Sumber: [The Foreman Problem](https://rohanverma.net/pages/harness-engineering/agents/the-foreman-problem/) (29 Mar 2026) `[READ]`

Sesi 50 jam, biaya **$220**:
- **$120 orchestration** (55%)
- $50 eval
- $30 wiki writing
- $15 reviews

> "By one measure, orchestration overhead was only **13.4% of turns**. By cost, though, it was **the majority**. **The foreman cost more than the crew.**"

**Mengapa**: `[READ]`

> "orchestration isn't just message passing. The orchestrator has to make **the hardest judgment calls** in the whole session."

> "**orchestration has to be at least as smart as the hardest judgment call in the session**."

> "If it can't do those things, the labor savings below it are **fake**. You just built a pipeline for **scaling bad decisions**."

**Ini antitesis paling tajam untuk pertanyaan Anda.** Kalau Anda bertanya "apa yang bisa dikerjakan model murah", jawabannya: **bukan orkestrasi**.

### 6.2 "Routing menghilangkan kebutuhan orkestrator" — SALAH

> "Unfortunately, the evidence for that in practice is **currently poor**. LLMRouterBench re-evaluated ten routing methods... and found several, including the commercial router OpenRouter, **fail to reliably beat simply using the single best model** for your workload." `[READ]`

> "**Orchestrator-executor currently seems to beat routing**, though it's worth noting that **all the current evidence for that comes from vendors reporting their own numbers**." `[READ]`

**Catatan kejujuran**: MinionS dari Stanford (akademik), Writer menjual harness-nya, Anthropic & OpenAI menjual arsitekturnya. **Bias vendor ada di mana-mana.**

### 6.3 "Model murah dengan harness baik = model mahal" — SALAH

Dari Writer (r=0,99): **harness leverage tergantung kapabilitas model**. Model mahal mendapat manfaat paling besar dari harness yang sama.

Dan dari Databricks: Sonnet 1,7x lebih murah per token tapi lebih mahal per task.

**Jadi**: model murah **bukan** substitusi model mahal. Ia **pelengkap** untuk pekerjaan yang punya oracle.

---

## 7. Jawaban untuk pertanyaan Anda

### 7.1 Bagaimana membangun sistem yang cost-efficient tapi setara model mahal?

**Bukan dengan mengganti model mahal.** Dengan **memindahkan pekerjaan** dari model mahal ke model murah, **hanya untuk pekerjaan yang punya oracle**.

Arsitektur minimum:

```
[Model MAHAL: orkestrator]
  ├─ dekomposisi task → brief terbatas
  ├─ sintesis hasil
  ├─ verifikasi kualitas
  └─ keputusan berhenti
       ↓ delegate (konteks terisolasi)
[Model MURAH: eksekutor × N paralel]
  ├─ pekerjaan berbatas
  ├─ hasil dicek oracle deterministik
  └─ laporkan gagal, jangan mengarang
       ↓
[Gate: oracle deterministik]
  tes lulus? compile? schema valid?
       ↓ gagal → eskalasi ke model mahal
```

### 7.2 Yang menentukan berhasil/tidaknya: **kualitas gate**

Tiga kondisi yang harus dipenuhi:

1. **Oracle ada dan murah** — tes, compile, schema, exit code
2. **Laju eskalasi terukur dan di bawah ambang** — taruh di dashboard
3. **Orkestrator cukup pintar untuk menilai** — jangan pakai model murah di sini

### 7.3 Yang **tidak** boleh dilakukan

| Jangan | Alasan |
|---|---|
| Model murah sebagai orkestrator | Foreman: gagal, "pipeline for scaling bad decisions" |
| Cascade tanpa verifier terkalibrasi | Bisa eskalasi 90% traffic (insiden nyata) |
| Cascade untuk output prosa | Verifier hampir sesulit task |
| Router tanpa fallback | Salah rute = jawaban buruk terkirim |
| Menganggap model murah pengganti | Writer: harness leverage tergantung kapabilitas |

---

## 8. Aplikasi ke DeepSeek Harness

### 8.1 Yang sudah disediakan DSH

| Kebutuhan | Fitur DSH |
|---|---|
| Delegasi ke subagen | `ctx.subagents`, `tool-subagent` |
| Model berbeda per subagen | `ctx.subagentModelSelection` |
| Isolasi konteks | subagent punya context sendiri |
| Gate deterministik | tool biasa (bash untuk tes) |
| Escalation ke sesi baru | `ctx.agents.create({ seed })` |
| Mode/state | `ctx.planMode` (D11) |

### 8.2 Cara membangun di DSH

```
1. Orkestrator = model mahal (deepseek-v4-pro?)
2. Delegasi = subagent dengan model murah (deepseek-flash)
3. Gate = tool bash yang menjalankan tes
4. Escalation = kalau tes gagal, orkestrator mengerjakan sendiri
5. Ukur: laju eskalasi + token per task terselesaikan
```

### 8.3 ⚠ Benturan dengan cache (temuan paket G §6.3)

Dari Claude Code: *"it would actually be **more expensive to switch to Haiku** than to have Opus answer, because we would need to rebuild the prompt cache."*

**Di DSH**: subagent punya context sendiri → **cache terpisah**. Jadi delegasi ke model murah **tidak merusak cache orkestrator**.

**Ini keuntungan arsitektural DSH**: delegasi lewat subagent menghindari masalah cache yang dihadapi routing mid-session.

---

## 9. Angka yang bisa dipakai sebagai patokan

| Metrik | Nilai | Sumber |
|---|---|---|
| Penghematan cascade (terkalibrasi) | **79,5%** dengan 90% kualitas | dreaming.press |
| Penghematan MinionS | **5,7x**, 97,9% kualitas | arXiv 2502.15964 |
| Penghematan naive local-remote | **30,4x**, tapi hanya 87% | idem |
| Harness effect (Writer) | **−41%** biaya, parity kualitas | arXiv 2607.06906 |
| Orkestrasi sebagai porsi biaya | **55%** dari total | Foreman |
| Eskalasi insiden verifier rusak | **~90%** traffic | dreaming.press |

---

## 10. Gap

1. **Tidak ada studi** yang menguji orchestrator-executor di **DSH spesifik**.
2. **Tidak ada angka** untuk laju eskalasi yang "sehat".
3. **Writer adalah vendor** yang menjual harness — bias.
4. **MinionS pakai model lokal** — biaya token lokal tidak dihitung, jadi 5,7x mungkin terlalu optimistis.
5. **Tidak ada studi** tentang gate bertingkat (murah → sedang → mahal).

---

## 11. Sumber

**Dibaca penuh**
1. arXiv 2601.07206 — LLMRouterBench. `[READ]`
2. arXiv 2305.05176 — FrugalGPT. `[READ]`
3. arXiv 2502.15964 — MinionS. `[READ]`
4. arXiv 2506.11578 — COPE. `[READ]`
5. arXiv 2607.06906 — Writer harness leverage. `[READ]`
6. dreaming.press — Cascade vs Router. `[READ]`
7. rohanverma.net — The Foreman Problem. `[READ]`
8. arize.com — How cheap models changed multi-agent economics. `[READ]`

**Dikutip**
9. arXiv 2605.17288 — Cascade failure under adversarial attack. `[VIA]`
10. Databricks benchmark — dikutip Arize. `[VIA]`
11. Paket G §6 — routing & caching. `[internal]`
