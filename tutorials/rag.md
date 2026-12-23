# Building RAG Pipelines with Embeddings

Retrieval-Augmented Generation (RAG) is a technique that lets a **Large Language Model (LLM)**—an AI system trained on broad public text—answer questions using *your* private or up-to-date documents instead of only what it memorized during training. You store your documents in a searchable database, retrieve the most relevant passages (called **chunks**) for a question, and paste them into the model's prompt as reference **context** before it generates an answer.

This tutorial builds a complete, minimal RAG pipeline from scratch—covering text splitting, numerical meaning representations (**embeddings**), similarity search, and grounded answer generation—so you understand why each piece exists. Later in the Agents track, you will combine tool use with these same retrieval ideas.

## Before you start: fundamentals & setup

If you are new to LLM engineering, four building blocks power every RAG system:

- **Large Language Model (LLM):** a neural network trained to predict and generate fluent text, accessed in code through an **API** (Application Programming Interface—a way for your Python script to send requests over the internet and receive replies).
- **Tokens and context window:** models read text in small sub-word pieces called **tokens** (roughly three-quarters of an English word each). The **context window** is the maximum number of tokens a model can read and generate in a single API call.
- **Vectors and embeddings:** an **embedding** is a list of numbers (a **vector**) produced by a specialized model that captures the *meaning* of text as coordinates in space, so similar ideas land close together.
- **Vector store:** a database built to store those number lists alongside their original text and quickly find the closest matches to a question.

To run the code examples, you will need:

- Python 3.10+
- `pip install openai chromadb` (`chromadb` is a lightweight local vector store that runs in Python with zero server setup)
- An API key for an embedding model and a chat model (this tutorial uses OpenAI's API, though any provider works)

## Core concept: why RAG at all?

An LLM's knowledge is frozen at the end of its initial **training run**. It doesn't know about your internal documents, your latest release notes, or last week's pricing change — and if asked, it will happily invent plausible-looking answers from statistical memory. That's called **hallucination**, and it's the fundamental problem RAG exists to solve.

RAG sidesteps the problem instead of trying to retrain the model: don't force the model to memorize the answer, just *look it up and hand it* the relevant facts at question time. The pipeline has four stages:

1. **Chunk** your documents into focused, manageable pieces.
2. **Embed** each chunk into a multi-number vector (a point in high-dimensional space).
3. **Store** those vectors and their source text in a searchable **index** (an organized data structure for fast lookup).
4. **Retrieve** the closest matching chunks for a user's question and paste them into the prompt as context.

The heavy lifting in "relevance" is done by **embeddings** — vectors where semantically similar text lands close together, so searching near your question's vector finds the right chunks even when no exact words match.

```mermaid
graph TD
    D[/"Documents"/] --> C("Chunking")
    C --> E("Embeddings")
    E --> V[("Vector<br/>Store")]

    Q[/"Question"/] --> QE("Embedding")
    QE --> S{{"Similarity<br/>Search"}}
    V --> S
    S --> R("Top-K<br/>Chunks")
    R --> P("Prompt<br/>Assembly")
    P --> L(("LLM"))
    L --> A[/"Answer"/]
    Q --> L
```

## Step 1: Chunk your documents

Models have a context window, and retrieval works better with focused pieces than with one giant blob. Chunking is the art of splitting a document into self-contained units of a few hundred tokens.

```python
def chunk_text(text: str, chunk_size: int = 800, overlap: int = 100) -> list[str]:
    chunks = []
    start = 0
    while start < len(text):
        end = min(start + chunk_size, len(text))
        chunks.append(text[start:end])
        if end == len(text):
            break
        start = end - overlap  # overlap preserves context across boundaries
    return chunks

document = open("pricing-policy.txt").read()
chunks = chunk_text(document)
print(f"Split {len(document)} chars into {len(chunks)} chunks")
```

The **overlap** matters more than it looks: without it, a sentence split across a chunk boundary gets truncated on both sides, and retrieval can't find the idea it's missing half of. For a production system, chunk *along paragraph or heading boundaries* rather than blindly counting characters — a chunk that starts and ends cleanly is far more useful to the model.

## Step 2: Embed the chunks

An **embedding model** converts text into a fixed-length list of numbers (typically `256` to `3,072` **dimensions**, meaning how many numbers describe each point) such that similar meanings map to nearby coordinates. "How much is the Pro plan?" and "What does premium cost?" produce nearby vectors even though they share almost no words.

```python
from openai import OpenAI

client = OpenAI()

def embed(texts: list[str]) -> list[list[float]]:
    response = client.embeddings.create(model="text-embedding-3-small", input=texts)
    return [item.embedding for item in response.data]

embeddings = embed(chunks)
print(f"Each chunk is now a vector of {len(embeddings[0])} numbers")
```

Two practical notes:

- **Embeddings are cheap relative to chat completions** (standard conversational LLM calls), so re-embedding your document collection during development is normal. In production you store them and only embed new chunks as they arrive.
- **The embedding model must match your query-time embedding model.** If you embed your documents with model A and your questions with model B, the two coordinate spaces are completely unrelated and retrieval silently breaks. This is a classic gotcha.

## Step 3: Store them in a vector store

A vector store is just a database with an index that supports "find the N vectors nearest to this one" efficiently. Chroma does this in a local file with no server.

```python
import chromadb

collection = chromadb.Client().create_collection("docs")

collection.add(
    ids=[f"chunk-{i}" for i in range(len(chunks))],
    documents=chunks,
    embeddings=embeddings,
)
```

That's it. The store also keeps the original text next to each vector, which we'll need in the next step — the model can't read vectors, it reads text.

## Step 4: Retrieve and generate

Now the query side: embed the question, find the nearest chunks, and construct a grounded prompt.

```python
def search(query: str, top_k: int = 3) -> list[str]:
    result = collection.query(query_embeddings=[embed([query])[0]], n_results=top_k)
    return result["documents"][0]

def answer(question: str) -> str:
    context = "\n\n".join(search(question))
    response = client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[
            {"role": "system", "content": "Answer using only the provided context. "
                                          "If the context doesn't contain the answer, say so."},
            {"role": "user", "content": f"Context:\n{context}\n\nQuestion: {question}"},
        ],
    )
    return response.choices[0].message.content

print(answer("What is the refund policy?"))
```

Two details do most of the work:

- The **system message** (a high-priority instruction block that sets the model's rules before the user speaks) explicitly forbids answering outside the provided context. This turns "maybe hallucinate" into "admit when it doesn't know."
- **Top-K retrieval** (fetching the `k`—here `3`—closest chunks rather than just `1`) gives the model enough context to synthesize a complete answer while keeping token cost and context length under control.

## The feedback loop: quality starts with retrieval

If RAG answers are bad, the instinct is to blame the model. Almost always, it's actually the retrieval that's wrong — the right chunk wasn't found, so the model had nothing to work with. Before touching your prompt, verify retrieval on its own: for a handful of questions you know the answers to, print `search(question)` and check whether the returned chunks actually contain the facts. If they don't:

- Reduce chunk size, or chunk on paragraph boundaries.
- Increase `top_k`.
- Re-check that the embedding model used at index time matches the one at query time.

This "evaluate retrieval separately from generation" mindset is the foundation of the RAG evaluation tutorial you'll build on later.

## When to use RAG (and trade-offs)

RAG is not always the right tool. Weigh three alternatives before building an index:

- **Use RAG** when documents change often, exceed the context window (thousands of pages), or require exact source citations.
- **Skip RAG and paste directly into the prompt** when your entire knowledge base fits comfortably in a few pages (under a few thousand tokens)—a single prompt is simpler, cheaper to maintain, and never suffers from missed retrieval.
- **Use fine-tuning instead of RAG** only when you want to change *tone, formatting, or specialized reasoning style*—not to inject fast-changing facts.

The main trade-off of RAG is **extra moving parts**: chunking choices, stale indexes, and added search latency mean retrieval errors directly cap answer quality.

## Common pitfalls

| Symptom | Likely cause | Fix |
|---|---|---|
| Retrieval returns irrelevant chunks | Chunks too large or split mid-sentence | Chunk on paragraph boundaries; use overlap |
| Answers hallucinate despite RAG | Model told to answer from general knowledge | System message: answer only from context, say "I don't know" otherwise |
| Search works in development, fails after re-indexing | Different embedding model used | Pin the embedding model name everywhere; re-embed after any change |
| Context window overflow | Too many chunks or oversized chunks | Lower `top_k` or chunk size |
| Every query returns the same handful of chunks | Index contains near-duplicate content | Deduplicate (remove repeated copies of) documents before indexing |
| Model answers are stale even after adding new docs | Store never re-embedded | Re-run embedding for new/updated chunks, not just the prompt |

## Worked example

````worked
title: Grounding a refund answer in retrieved policy chunks

### Problem
A customer support bot must answer a refund question using only DocNest's 2026 policy text, which was never in the model's pretraining data.

### Given
Indexed chunks with similarity scores for the query *"Can I get a refund if I cancel 20 days after purchase?"*:
- `chunk-0`: `"Refunds: full refund within 30 days of purchase. After 30 days, no refunds except defective items."` (`score: 0.87`)
- `chunk-1`: `"Cancellation: subscriptions end at the billing cycle."` (`score: 0.44`)
- `chunk-2`: `"Shipping: orders over $50 ship free in 3-5 days."` (`score: 0.21`)

### Find
Which chunks are retrieved at `top_k = 2` and what grounded answer the model produces.

### Step: Retrieve the top-K chunks
Setting `top_k = 2` selects `chunk-0` (`0.87`) and `chunk-1` (`0.44`) while ignoring `chunk-2` (`0.21`). Passing `2` chunks rather than `1` helps because the word `"cancel"` also pulled in the nearby cancellation chunk.

### Step: Generate with strict grounding
The system prompt instructs the model to answer using only the retrieved chunks and to abstain if the answer is missing.

### Answer
`"Yes. The policy grants a full refund within 30 days, and 20 days is inside that window."` (sourced strictly from `chunk-0`).

### Takeaway
The answer came from `chunk-0`, not model memory—and if retrieval had missed `chunk-0`, the system message would have forced the model to say it did not know rather than guessing.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "You switched your document indexing pipeline from embedding model A to model B, but kept model A for user queries. What happens?",
      "options": ["Vector search silently returns poor or unrelated chunks because the two embedding spaces do not match", "Cosine similarity automatically converts between models", "Chroma raises a model version warning before every query", "Only keyword overlap changes"],
      "answer": 0,
      "why": "Every embedding model maps text into its own vector geometry; query and document vectors must come from the exact same embedding model."
    },
    {
      "q": "In `chunk_text(..., overlap=100)`, why do pipelines overlap adjacent chunks instead of slicing flush edge-to-edge?",
      "options": ["To compress vector size", "To keep facts and sentences straddling a boundary intact inside at least one chunk", "Because Chroma forbids non-overlapping text", "To make every chunk equal to `top_k`"],
      "answer": 1,
      "why": "Without overlap, a key condition or sentence cut in half across chunks can fail to match queries on either side."
    },
    {
      "q": "Your RAG chatbot gives confident wrong answers using outdated facts. What is the first place to inspect?",
      "options": ["Raise temperature above 1.0", "Print the raw chunks returned by `search(query)` to verify retrieval actually found the answer", "Switch from Python to JavaScript", "Increase `overlap` to 99%"],
      "answer": 1,
      "why": "Most RAG quality bugs originate in retrieval missing the right context rather than generation failing."
    },
    {
      "q": "Why does the system prompt explicitly instruct the model: \"If the context doesn't contain the answer, say so\"?",
      "options": ["To speed up embeddings", "Otherwise the LLM falls back to pretraining weights and hallucinates plausible filler", "To keep `top_k` equal to 1", "Because Chroma needs a system message"],
      "answer": 1,
      "why": "Without strict grounding instructions, a next-token model will bridge gaps from memory instead of abstaining."
    }
  ]
}
```

## Glossary (for quick reference)

- **RAG** — Retrieval-Augmented Generation: retrieving relevant context and handing it to an LLM before it answers.
- **Chunk** — a self-contained segment of a document, sized to fit comfortably in the context window.
- **Embedding** — a vector of numbers representing text's meaning; similar texts have nearby vectors.
- **Vector store** — a database optimized for nearest-neighbor search over embeddings.
- **Top-K retrieval** — returning the K most similar chunks to a query.
- **Hallucination** — a model confidently producing information it doesn't actually have.
- **Context window** — the maximum prompt + output length a model accepts.

## Wrapping up

RAG is a four-stage pipeline — chunk, embed, store, retrieve — and its failure modes live mostly in the first and fourth stages. Build the retrieval step first and verify it in isolation before you add generation, because a model can only answer with what retrieval gives it. A good next step: index a real document set (your own notes, or a public manual), and test how answer quality changes as you vary chunk size and `top_k`. When you are ready to scale retrieval beyond a single local Chroma collection, read [Hybrid Search and Reranking](../tutorials/hybrid-search-reranking.md) and [Vector Database Architecture & Retrieval Storage](../tutorials/vector-databases-internals.md).
