import { readFileSync } from "node:fs";
import { embed } from "./voyage";
import type { Chunk } from "./chunk";

const meta = JSON.parse(readFileSync("data/meta.json", "utf8"));
const chunks: Chunk[] = JSON.parse(readFileSync("data/chunks.json", "utf8"));
const buf = readFileSync("data/index.bin");
const index = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);

export type Hit = { chunk: Chunk; score: number };

export async function retrieve(question: string, k = 5): Promise<Hit[]> {
    const { vectors } = await embed([question], "query");
    const q = new Float32Array(vectors[0]);
    const n = index.length / meta.d;
    const scores = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        let s = 0;
        for (let j = 0; j < meta.d; j++) s += index[i * meta.d + j] * q[j];
        scores[i] = s;
    }
    return Array.from(scores, (score, i) => ({ i, score }))
        .sort((a, b) => b.score - a.score)
        .slice(0, k)
        .map(({ i, score }) => ({ chunk: chunks[i], score }));
}
