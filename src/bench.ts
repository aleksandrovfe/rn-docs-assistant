import { mkdirSync, writeFileSync } from "node:fs";
import { ask, costOf } from "./ask";

const QUESTIONS = [
    // week 4
    "FlatList re-renders all items",
    "expo prebuild clears ios folder",
    "pod install doesn't work",
    "Firebase init crash",
    "Firebase login doesn't work",
    // new
    "push notifications not received on iOS",
    "how to read a Firestore document once without a realtime listener",
    "how to enable Hermes in an Expo app",
    "Crashlytics does not show crashes from an Android release build",
    // no answer in the docs: a version-specific bug that lives in GitHub issues
    "@react-native-firebase/messaging 21.3.0 crashes on Android 15 with Expo SDK 52, which version fixes it?",
];

export function percentile(xs: number[], p: number): number {
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.max(0, Math.ceil((p / 100) * s.length) - 1)] ?? NaN;
}

const effort = (process.argv[2] as "low" | "medium" | "high") ?? "medium";
const n = Number(process.argv[3]) || QUESTIONS.length;

const results: Awaited<ReturnType<typeof ask>>[] = [];
for (const q of QUESTIONS.slice(0, n)) {
    const r = await ask(q, effort);
    console.log(`${r.status.padEnd(14)} ${(r.llmMs / 1000).toFixed(1)} s  $${r.cost.toFixed(4)}  ${q}`);
    results.push(r);
}

const count = (s: string) => results.filter((r) => r.status === s).length;
const idk = results.filter((r) => /^I don't know/i.test(r.answer.trim())).length;
const total = results.reduce((a, r) => a + r.cost, 0);
const outCost = results.reduce((a, r) => a + costOf({ input_tokens: 0, output_tokens: r.usage.output_tokens }), 0);
const ms = (x: number) => Math.round(x).toLocaleString("en-US");

console.log(
    `\nstatus   ok ${count("ok")} · unknown_source ${count("unknown_source")} · bad_output ${count("bad_output")}` +
        ` · max_tokens ${count("max_tokens")} · refusal ${count("refusal")} · "I don't know" ${idk}`,
);
console.log(`llm      p50 ${ms(percentile(results.map((r) => r.llmMs), 50))} ms · p95 ${ms(percentile(results.map((r) => r.llmMs), 95))} ms`);
console.log(`retrieve p50 ${ms(percentile(results.map((r) => r.retrieveMs), 50))} ms`);
console.log(
    `cost     avg $${(total / results.length).toFixed(4)} · total $${total.toFixed(3)} · output share ${Math.round((outCost / total) * 100)}%`,
);

mkdirSync("bench", { recursive: true });
writeFileSync(`bench/week6_${effort}.json`, JSON.stringify({ effort, results }, null, 2) + "\n");
