import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { retrieve } from "./retrieve";
import type { Chunk } from "./chunk";

const MODEL = "claude-opus-5-5";
const client = new Anthropic();
const Answer = z.object({ answer: z.string(), sources: z.array(z.string()) });

const SYSTEM = `You answer questions about React Native, Expo and React Native Firebase.
Use only the documentation chunks in the user message. Each chunk has an id like c1.
Put the ids of the chunks your answer relies on into "sources".
If the chunks do not answer the question, set "answer" to "I don't know" and "sources" to [].`;

// USD per 1M tokens, Opus 5.5 (November 2026)
const PRICE = { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 };

export type Status = "refusal" | "max_tokens" | "bad_output" | "unknown_source" | "ok";

type Usage = {
    input_tokens: number;
    output_tokens: number;
    cache_creation_input_tokens?: number | null;
    cache_read_input_tokens?: number | null;
};

export function buildPrompt(question: string, chunks: Chunk[]): string {
    const docs = chunks
        .map((c, i) => `<chunk id="c${i + 1}" title="${c.title.replace(/"/g, "'")}">\n${c.text}\n</chunk>`)
        .join("\n");
    return `${docs}\n\nQuestion: ${question}`;
}

export function check(
    res: { stop_reason: string | null; parsed_output?: { sources: string[] } | null },
    ids: string[],
): Status {
    if (res.stop_reason === "refusal") return "refusal";
    if (res.stop_reason === "max_tokens") return "max_tokens";
    if (!res.parsed_output) return "bad_output";
    if (res.parsed_output.sources.some((s) => !ids.includes(s))) return "unknown_source";
    return "ok";
}

export function costOf(u: Usage): number {
    return (
        (u.input_tokens * PRICE.input +
            u.output_tokens * PRICE.output +
            (u.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite +
            (u.cache_read_input_tokens ?? 0) * PRICE.cacheRead) /
        1e6
    );
}

export async function ask(question: string, effort: "low" | "medium" | "high" = "medium") {
    const t0 = performance.now();
    const hits = await retrieve(question, 5);
    const t1 = performance.now();

    const ids = hits.map((_, i) => `c${i + 1}`);
    const res = await client.messages.parse({
        model: MODEL,
        max_tokens: 4000,
        system: SYSTEM,
        messages: [{ role: "user", content: buildPrompt(question, hits.map((h) => h.chunk)) }],
        output_config: { effort, format: zodOutputFormat(Answer) },
    });
    const t2 = performance.now();

    const status = check(res, ids);
    const urls = (res.parsed_output?.sources ?? []).map((s) => hits[ids.indexOf(s)]?.chunk.url ?? `?? ${s}`);
    return {
        question, status, answer: res.parsed_output?.answer ?? "", urls,
        usage: res.usage, cost: costOf(res.usage),
        retrieveMs: t1 - t0, llmMs: t2 - t1,
    };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const r = await ask(process.argv[2] ?? "");
    console.log(r.status, "\n");
    console.log(r.answer, "\n");
    for (const u of r.urls) console.log("  ", u);
    console.log(`\nin ${r.usage.input_tokens} · out ${r.usage.output_tokens} · $${r.cost.toFixed(4)}`);
    console.log(`retrieve ${r.retrieveMs.toFixed(0)} ms · llm ${r.llmMs.toFixed(0)} ms`);
}
