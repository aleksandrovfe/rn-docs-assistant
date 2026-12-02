# rn-docs-assistant

An assistant for React Native, Expo and React Native Firebase developers. You ask a question, it searches the official docs and answers with links to the exact pages it used. If the docs do not answer the question, it is supposed to say "I don't know" instead of making something up.

**Status: v0.** Dense retrieval and an answer workflow with structured output, a source check, and measured cost and latency. Hybrid search and a real eval set come next (see the roadmap).

```
$ npm run ask -- "how to read a Firestore document once without a realtime listener"

ok

Use a one-time read with `getDoc` on a `DocumentReference` (or `getDocs` on a
`CollectionReference` for a whole collection). These read the data once; they
do not set up a realtime listener. ...

   https://rnfirebase.io/firestore/usage

in 4090 · out 455 · $0.0255
retrieve 860 ms · llm 4892 ms
```

## How it works

```
fetch-docs  →  chunk  →  embed  →  retrieve  →  prompt  →  Claude  →  check
 git sparse    split by   Voyage    top-5 by      chunks as   JSON        refusal / max_tokens /
 checkout      "## "      1024-d    dot product   c1…c5 +     {answer,    bad_output /
 of 3 repos    sections   vectors                 question    sources}    unknown_source / ok
```

1. `scripts/fetch-docs.sh` makes a shallow sparse checkout of only the docs folders of `react-native-website`, `expo/expo` and `react-native-firebase`.
2. `src/chunk.ts` strips frontmatter and MDX `import`/`export` lines, then splits each page on `## ` headings. Sections longer than 2,000 characters are split again on paragraph boundaries, and chunks under 50 characters are dropped. Every chunk keeps a `Page › Section` title and a link to the live docs page. Only the latest Expo SDK version is kept, otherwise one page would appear five times.
3. `src/embed.ts` sends chunks to Voyage (`voyage-4-lite`, `input_type: "document"`) in batches of 128, one request at a time. `src/voyage.ts` retries 429 and 5xx with exponential backoff and jitter, and it does not retry other 4xx errors. Vectors go into one flat `Float32Array` saved as `data/index.bin`.
4. `src/retrieve.ts` embeds the question with `input_type: "query"`, scores every chunk with a dot product and returns the top 5. Voyage vectors come normalized, so the dot product equals cosine similarity.
5. `src/ask.ts` puts the five chunks into the prompt as `<chunk id="c1">…`, question last, and calls Claude (`claude-opus-5-5`, effort `medium`) with a zod schema `{answer, sources}`. Short ids instead of URLs: fewer tokens, and the model copies them without typos.
6. The answer goes through a ladder of checks, first hit wins: `refusal` → `max_tokens` → `bad_output` (the SDK could not parse the schema) → `unknown_source` (a cited id was not among the retrieved chunks) → `ok`. Cost is computed from `usage` with input, output and cache prices.
7. `src/bench.ts` runs 10 questions one at a time (not `Promise.all`, so latency is what one user sees) and prints status counts, p50/p95 and cost.

## Numbers

Corpus (rebuilt 2 December 2026):

| | |
|---|---|
| Corpus | 1,054 pages → 7,592 chunks |
| Index | 31.1 MB, 1024-d float32 |
| Embedding cost | 1.97M tokens, $0.039 |
| Search | ~31 ms per query, brute force, plus 300 to 760 ms for the Voyage call |

Answer workflow, 10 questions (`npm run bench`, raw output in [`bench/week6_medium.json`](bench/week6_medium.json)):

| | |
|---|---|
| Status | 10 / 10 `ok`, 0 `unknown_source`, 0 `bad_output` |
| Actually correct | 5 / 10 fully, 5 / 10 partly, 0 fabricated (graded by hand) |
| "I don't know" on the question with no answer in the docs | yes |
| LLM latency | p50 7.0 s, p95 8.8 s |
| Cost | $0.024 per question, 53% of it output tokens |

Brute force is fine at this size: 7.6K × 1,024 multiply-adds take about 31 ms. At a million chunks it would take seconds, and that is the point where a vector database pays off.

## Where it fails today

- **`ok` is not "correct".** The checks prove the JSON is valid and every cited chunk was really retrieved. They cannot tell a right answer from a wrong one: 10 / 10 `ok`, 5 / 10 correct. Measuring correctness needs a labelled question set (next step).
- **Retrieval, not the model, is the bottleneck.** Deprecated pages rank high: on "push notifications not received on iOS", four of the five chunks come from the deprecated `PushNotificationIOS` page and `rnfirebase.io/messaging` does not appear. Old release notes match "crash" and "auth" by vocabulary.
- **Hedging instead of "I don't know".** On weak chunks the model says the docs don't cover it and then lists generic tips. It never invented a fix, but a checker cannot count that as a refusal.
- **"X doesn't work" questions** get install guides back, because the official docs have little troubleshooting. Those answers live in GitHub issues.

Details and raw numbers per week are in [NOTES.md](NOTES.md).

## Run it

Requires Node 22+, a [Voyage AI](https://dashboard.voyageai.com/) API key and an [Anthropic](https://console.anthropic.com/) API key. Add a payment method: without one, the rate limit (10K tokens per minute) is lower than a single batch. The free token allowance stays.

```bash
npm install
printf 'VOYAGE_API_KEY=pa-...\nANTHROPIC_API_KEY=sk-ant-...\n' > .env

npm run fetch-docs     # ~2,000 markdown files into data/raw
npm run chunk          # → data/chunks.json
npm run embed          # → data/index.bin, about a minute
npm run search -- "FlatList re-renders all items"   # retrieval only
npm run ask -- "how to enable Hermes in an Expo app"
npm run bench          # 10 questions, ~$0.25
```

Re-run `chunk` and then `embed` every time the chunking changes. Otherwise the index stays built on the old chunks.

## Roadmap

- [x] Week 4: corpus, chunking, embeddings, top-k search
- [ ] Week 5: MCP server in TypeScript (`search_docs`, `read_issue`, read-only)
- [x] Week 6: question → retrieval → answer as JSON `{answer, sources}`, with cost and latency measured
- [ ] Week 7: hybrid search (BM25 + dense)
- [ ] Week 8: 30-question eval set, recall@5, MRR, link checks, "I don't know" when there is no answer
- [x] v0 public release
- [ ] Reranker, chunking, golden set of 50 questions
- [ ] v1: ablation in CI
