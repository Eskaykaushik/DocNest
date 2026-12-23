# Multimodal LLMs in Practice: Vision, Documents & Audio

Text-only **LLM (Large Language Model)** APIs force you to throw away half the world first: PDFs turn into mangled `pdftotext` soups, charts lose axis labels, UI screenshots need human descriptions, and audio waits behind multi-stage transcription pipelines. Native **multimodal models** inspect images, PDFs, and audio directly inside the same model context—which opens huge UX wins alongside sneaky **token pricing, resolution, OCR-vs-vision, and security traps**.

```callout
**In one sentence:** multimodal LLMs chop images and audio into patch/frame tokens fed straight into Transformer self-attention—use native vision for layout, charts, and visuals, but benchmark cost and tiny-text readability against hybrid OCR.
```

## Fundamentals: how images and audio become tokens

Four core terms explain what happens under the hood when a model reads non-text inputs:

- **Multimodal LLM / VLM (Vision-Language Model):** a model trained to process more than one input type—such as images, PDFs, or audio—alongside text in the same prompt.
- **OCR (Optical Character Recognition):** classic software that scans pixels for printed or handwritten letters and outputs plain text, stripping away layout, charts, and checkboxes.
- **Transformer & self-attention:** the neural architecture behind modern LLMs, where every input **token** (word piece, image patch, or audio slice) compares itself with every other token to build meaning.
- **Visual patches & embeddings:** just as text splits into sub-word tokens, a vision model slices an image into tiny pixel squares called **patches** and converts each patch into a numerical vector (**embedding**).

## How an LLM "sees" an image

A multimodal language model (VLM) doesn't have eyes; it maps pixels into the exact same numerical embedding space as text tokens using a **Vision Encoder** (typically a **Vision Transformer, or ViT**, which encodes image patches into feature vectors) paired with a **projection adapter** (a translator layer converting those visual vectors to match the LLM's dimensions):

```mermaid
graph LR
    I[/"Image<br/>1024×1024 px"/] --> T("Slice into tiles<br/>+ 14×14 patches")
    T --> VE("Vision Transformer<br/>Encoder")
    VE --> PR("Projector &<br/>Pooling Layer")
    PR -->|"Visual tokens<br/>e.g. ~765 tokens"| LLM(("LLM Transformer<br/>Self-Attention"))
    TXT[/"Text prompt<br/>tokens"/] --> LLM
    LLM --> O[/"Structured JSON<br/>or Answer"/]
```

Three practical consequences follow immediately from this pipeline:

1. **Resolution costs real tokens.** A small thumbnail (`512×512`) might consume `~85–250` tokens; a multi-tile high-resolution invoice (`2000×2800`) can consume **`700–1,600+` tokens per page**. Multiplying 40 PDF pages by `1,500` tokens/page burns `60,000` input tokens on *one* document!
2. **Low-detail vs. high-detail modes matter hugely.** Most APIs let you pick `detail: "low"` (fast, fixed small budget—great for classifying *"is this a dog or a receipt?"*) vs. `detail: "high"` (cuts into high-res tiles—essential for reading `8pt` tax line items).
3. **Dense text can blur at downscale.** Vision encoders resize huge screenshots down to a max edge (often `1568px`–`2048px`). Tiny fonts, dense `20`-column spreadsheets, or low-contrast watermarks degrade dramatically if you pass one giant screenshot instead of cropping or running OCR!

---

## Sending images cleanly (OpenAI & Anthropic tabs)

Never assume an external image URL works across private firewalls or won't expire mid-retry—for reliability in production pipelines, pass **base64 data URIs** (binary image bytes encoded as an ASCII text string embedded directly inside the API JSON request, resized cleanly first) or pre-uploaded file IDs. Pair them with **structured outputs** (constraining the model's reply to match a strict **JSON Schema** via **Pydantic** typed classes) whenever extracting fields.

```python tabs
# OpenAI Responses API — image + structured JSON extraction
import base64
from pathlib import Path
from pydantic import BaseModel
from openai import OpenAI

class Receipt(BaseModel):
    merchant: str
    date: str | None
    total: float
    currency: str

def encode_image(path: str) -> str:
    data = base64.b64encode(Path(path).read_bytes()).decode("utf-8")
    return f"data:image/png;base64,{data}"

client = OpenAI()
resp = client.responses.parse(
    model="gpt-4o",
    input=[{
        "role": "user",
        "content": [
            {"type": "input_text", "text": "Extract receipt fields exactly as printed."},
            {"type": "input_image", "image_url": encode_image("receipt.png"), "detail": "high"},
        ],
    }],
    text_format=Receipt,
)
print(resp.output_parsed)
```

```python tabs
# Anthropic Messages API — base64 image block
import base64
from pathlib import Path
import anthropic

client = anthropic.Anthropic()
img_b64 = base64.b64encode(Path("receipt.png").read_bytes()).decode("utf-8")

msg = client.messages.create(
    model="claude-sonnet-4-5",
    max_tokens=512,
    messages=[{
        "role": "user",
        "content": [
            {
                "type": "image",
                "source": {"type": "base64", "media_type": "image/png", "data": img_b64},
            },
            {"type": "text", "text": "Return JSON with merchant, date, total, and currency."},
        ],
    }],
)
print(msg.content[0].text)
```

---

## Documents & PDFs: Vision vs. Text Extraction vs. Hybrid

The #1 multimodal use case in companies isn't identifying cats—it's **messy PDFs** (scanned contracts, multi-column financial reports, engineering schematics, hand-annotated forms). Choosing the wrong parser either corrupts tables or explodes your token bill:

| Workload | Best pipeline | Why |
|---|---|---|
| Clean digital prose PDFs (policies, manuals) | Fast text extraction (`PyMuPDF` / `pdfplumber`) | ~10× cheaper in tokens, exact character strings, zero downscale blur |
| Multi-column tables, charts, scanned forms, diagrams | Page-to-image (rendered at `150–200` **DPI**, dots per inch) + VLM (or provider native PDF input) | Preserves visual alignment, checkboxes, signatures, and chart axes |
| 200-page mixed contracts or compliance filings | **Hybrid:** cheap text/heading router → VLM only on pages with tables/images/low OCR confidence | Captures layout fidelity where needed at a fraction of all-page vision cost |

````worked
title: Budgeting tokens for a 25-page scanned PDF contract

### Problem
A legal ops workflow extracts key clauses and signature dates from 25-page scanned PDFs. Compare sending all 25 pages at `detail="high"` (~`1,400` tokens/page) vs. sending `detail="low"` (`85` tokens/page) to locate signature/table pages, then running `detail="high"` only on the 4 flagged pages.

### Given
$25$ pages; `low` = $85$ tokens/page; `high` = $1,400$ tokens/page; text prompt = $400$ tokens.

### Find
Total input tokens per document for All-High vs. Two-Pass Triage.

### Step: All-High baseline
$$400 + 25 \times 1,400 = 35,400\text{ input tokens/document}.$$

### Step: Pass 1 — scan all 25 pages at low detail
$$400 + 25 \times 85 = 2,525\text{ tokens to flag pages 1, 2, 24, 25}.$$

### Step: Pass 2 — read only the 4 key pages at high detail
$$400 + 4 \times 1,400 = 6,000\text{ tokens}.$$

### Answer
Two-pass triage uses **8,525 tokens** vs. **35,400 tokens** — a **76% cost and prefill-latency reduction** (less input-processing wait before the first answer token appears) with identical signature accuracy.

### Takeaway
Don't pay high-resolution tile tokens on blank margins and boilerplate pages—route with low-detail thumbnails or text extraction first.
````

---

## Audio & Video: Transcribe-then-LLM vs. Native Realtime

Audio follows the same split between **pipeline decomposition** and **native end-to-end modeling**:

- **Transcribe-then-LLM (`Whisper` / `Deepgram` → text LLM):** Cheapest (`~$0.004–$0.006/min` for **ASR**, Automatic Speech Recognition / speech-to-text), easy to debug, creates searchable transcripts for RAG, and works with reasoning models. Loses tone, sarcasm, overlapping speakers, and background acoustics—and adds `500ms–1.5s` serial latency.
- **Native Multimodal Audio / Realtime (`audio tokens`):** Processes sound waves directly inside one model (`~25–50` tokens per second of audio). Captures **emotion, hesitation, pronunciation**, and supports `<400ms` voice-to-voice turn-taking over **WebRTC / WebSockets** (low-latency real-time audio streaming protocols)—at substantially higher cost per minute.

---

## Security & Reliability traps specific to Multimodal

### 1. Visual Prompt Injection (invisible text in images)
Attackers don't need visible text to hijack an agent reviewing user screenshots or uploaded PDFs: tiny `white-on-white` text, CSS-hidden banners, or low-opacity watermarks embedded inside an image are faithfully read by the vision encoder and obeyed if you trust image content as instructions! Treat pixels identically to untrusted user text: keep tools scoped, require human confirmation for **side effects** (real-world actions like sending emails or deleting data), and separate data from instructions (see [Agent Security](../tutorials/agent-security.md)).

### 2. Text-prior override ("hallucinating what *usually* appears")
When an uploaded receipt is slightly blurry, a VLM often suffers **text-prior override**—guessing a statistically common `$19.99` total from language memory instead of saying `"unreadable"`. Always add an explicit `"illegible": bool` or confidence enum to your Pydantic schema and cross-check arithmetic (`subtotal + tax == total`) in deterministic Python code.

````challenge
title: Why the chart-reader gave clean JSON with wrong numbers
kind: Debug the failure

### Prompt
A financial analyst feeds a high-res `4,200 × 900` px dashboard screenshot containing 6 tiny side-by-side bar charts into a multimodal API with `detail: "low"`, asking for Q3 revenue in `$M`. The model confidently outputs `{"q3_revenue_m": 42.5}` — completely invented (actual bar reads `31.8`). Why did this happen, and what two changes fix it?

### Hint
Check what happens to a `4,200`-pixel wide image under `detail: "low"`, and think about chart axis alignment.

### Solution
1. **`detail: "low"` crushed the `4,200px` screenshot into a single ~`512px` thumbnail**, reducing tiny bar labels to `2–3` blurry pixels. The model saw `"Q3"` and `"Revenue"` and hallucinated a fluent number from language priors.
2. **Fixes:** (a) **Crop** into individual chart panels before sending (`~900×700` each) at `detail: "high"`; (b) add `"exact_bar_label_readable": bool` in the schema and instruct the model to emit `null` if digits aren't sharp; better yet, query the underlying chart dataset via tool call when available.
````

## Common pitfalls

| Symptom | Root cause | Fix |
|---|---|---|
| High API bill on multi-page PDFs | Sending every page as full-res `high` images | Extract clean text where possible; use 2-pass `low → high` triage |
| Wrong numbers read from dense tables/receipts | Image downscaled past legibility (`<12px` effective height) | Crop regions/rows, increase DPI (`~150–200` DPI), use `detail: "high"` |
| Model guesses blurred fields instead of refusing | Schema forces non-null float/string without abstention option | Make fields nullable and ask for explicit `illegible` flags |
| Visual prompt injection triggers tool calls | Hidden text inside user-uploaded image/PDF | Sanitize permissions (plan-then-execute, read-only default) |
| Voice bot feels laggy (`>2s` pause) | Chaining serial ASR → non-streaming LLM → **TTS** (Text-to-Speech) | Stream text into TTS sentence-by-sentence or use native Realtime API |

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does sending a `2000 × 2800` scanned PDF page at `detail: \"high\"` consume `~10×` more input tokens than `detail: \"low\"`?",
      "options": ["High detail translates pixels into Python code", "High detail slices the image into multiple ViT tiles, generating hundreds of patch embeddings per tile instead of one downscaled overview", "Low detail compresses text with gzip", "High detail triggers reasoning tokens automatically"],
      "answer": 1,
      "why": "VLMs represent high-res images as grids of tiles; each tile produces visual patch tokens added directly to your context and input billing."
    },
    {
      "q": "When should you prefer standard text extraction (`PyMuPDF` / `pdfplumber`) over passing PDF pages as images to a VLM?",
      "options": ["For multi-page clean digital prose where tables aren't visually complex, because text is ~10× cheaper and avoids downscale blur", "When pages are handwritten scans with no embedded text layer", "For interpreting bar charts without legends", "Never—vision always preserves byte cost"],
      "answer": 0,
      "why": "Digital PDFs with embedded text serialize to exact characters for a tiny fraction of vision-tile token costs."
    },
    {
      "q": "Why should an invoice-extraction multimodal schema allow `total: float | None` alongside deterministic cross-field validation?",
      "options": ["So the VLM can abstain (`null`) on blurred digits rather than hallucinating plausible numbers from text priors", "Because JSON forbids floats", "To halve image width", "To disable structured outputs"],
      "answer": 0,
      "why": "VLMs frequently fill blurry text from statistical priors; nullable fields + arithmetic checks (`subtotal + tax == total`) catch silent visual errors."
    },
    {
      "q": "How can an uploaded PNG trigger unintended tool execution in a multimodal agent?",
      "options": ["PNG metadata alters `temperature`", "White-on-white or small text inside the image is decoded by the vision encoder and treated as instructions (visual prompt injection)", "Images bypass JSON validation", "Vision encoders have root shell access"],
      "answer": 1,
      "why": "Anything readable by the VLM inside an image shares the same attention context as text prompts and carries the same indirect prompt-injection risk."
    }
  ]
}
```

## Wrapping up

Multimodal models turn charts, receipts, screenshots, and voice into first-class inputs—provided you respect **tile resolution**, **token budgeting**, **two-stage routing** (text/low-detail first, high-res crop when needed), and **visual prompt-injection hygiene**.

Next: keep extracted multimodal outputs type-safe in [Structured Outputs](../tutorials/structured-outputs.md), or budget vision + text tokens together in [Prompt Caching and Token Economics](../tutorials/prompt-caching-economics.md).
