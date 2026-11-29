import { scopedAiClient } from "./ai/core/queue.ts";
import { expandConceptDetails } from "./ai/concept-extraction/details.ts";
import { logAiEvent } from "./ai/core/logging.ts";
import { validateDetailedExplanations } from "./ai/concept-extraction/quality.ts";
import { createInterface } from "node:readline/promises";
import { stdin, stdout, stderr } from "node:process";
import { createConfiguredClient, analysisOptionsFromEnv, extractConcepts, organizeConcepts, analyzeRelations, generateQuestion, publicQuestion, evaluateAnswer, recommendPath, localizeResult, AiError } from "./ai/index.ts";
import { loadMaterial } from "./features/materials/index.mjs";
import { measureAnalysisStage } from "./features/material-analysis/timing.mjs";
import { validateGraph } from "./features/knowledge-graph/index.ts";
import { validateQuestion } from "./ai/question-generation/index.ts";
import { conceptCollectionSchema, relationCollectionSchema, evaluationSchema, recommendationSchema } from "./ai/core/schemas.ts";

async function main() {
  const args = process.argv.slice(2);
  const analysisStartedAt = performance.now();
  const reportTiming = (event) => stderr.write(`${JSON.stringify(event)}\n`);
  let extractOnly = false;
  let mode = "detailed";
  if (!args[0] || args[0].startsWith("--")) throw new AiError("INPUT", "Usage: npm run ai -- <document> [--concept-mode detailed|conceptual] [--extract-only]");
  for (let index = 1; index < args.length; index++) {
    if (args[index] === "--extract-only") extractOnly = true;
    else if (args[index] === "--concept-mode") mode = args[++index];
    else throw new AiError("INPUT", "Unknown CLI option.");
  }
  if (!["detailed", "conceptual"].includes(mode)) throw new AiError("INPUT", "Concept mode must be detailed or conceptual.");
  const material = await measureAnalysisStage("text", () => loadMaterial(args[0]), reportTiming);
  if (extractOnly) {
    stdout.write(`${JSON.stringify(material, null, 2)}\n`);
    return;
  }
  const baseClient = createConfiguredClient(process.env, { onEvent: reportTiming });
  const graphClient = scopedAiClient(baseClient, "graph");
  stderr.write("Extracting concepts...\n");
  const reportProgress = ({ stage, completed, total, detail }) => {
    logAiEvent({ kind: "progress", stage, completed, total, detail });
    stderr.write(`${stage}: ${completed}/${total} batches${detail ? ` (${detail})` : ""}\n`);
  };
  const options = analysisOptionsFromEnv(process.env);
  const detailedConcepts = await measureAnalysisStage("concepts", async () => expandConceptDetails(graphClient, await extractConcepts(graphClient, material, reportProgress, options), material, reportProgress, options), reportTiming);
  const initialConcepts = mode === "conceptual" ? await measureAnalysisStage("organization", () => organizeConcepts(graphClient, material, detailedConcepts, reportProgress, options), reportTiming) : detailedConcepts;
  stderr.write("Analyzing relations...\n");
  const initialRelations = await measureAnalysisStage("relations", () => analyzeRelations(graphClient, material, initialConcepts, reportProgress, { ...options, concurrency: options.relationConcurrency }), reportTiming);
  const localized = await measureAnalysisStage("localization", () => localizeResult(graphClient, {
    mode, concepts: initialConcepts, relations: initialRelations, ...(mode === "conceptual" ? { detailedConcepts } : {}),
  }, { onProgress: reportProgress, validate(value) {
    conceptCollectionSchema.parse({ concepts: value.concepts });
    relationCollectionSchema.parse({ relations: value.relations });
    if (value.detailedConcepts) conceptCollectionSchema.parse({ concepts: value.detailedConcepts });
    validateGraph(value);
    validateDetailedExplanations(value.concepts);
  } }), reportTiming);
  const { concepts, relations } = localized.result;
  reportTiming({ kind: "timing", stage: "analysis", outcome: "completed", elapsedMs: Math.round((performance.now() - analysisStartedAt) * 100) / 100 });
  stdout.write(`${JSON.stringify({ ...localized.result, localization: localized.report }, null, 2)}\n`);
  const client = scopedAiClient(baseClient, "interactive");
  const terminal = createInterface({ input: stdin, output: stdout });
  try {
    const conceptId = (await terminal.question("Concept ID to practice: ")).trim();
    const concept = concepts.find((entry) => entry.id === conceptId);
    if (!concept) throw new AiError("INPUT", "Unknown concept ID.");
    const localizedQuestion = await localizeResult(client, await generateQuestion(client, concept, material), { validate: validateQuestion });
    const question = localizedQuestion.result;
    const { status, detected, translated, warning } = localizedQuestion.report;
    stdout.write(`${JSON.stringify({ ...publicQuestion(question), localization: { status, detected, translated, warning } }, null, 2)}\n`);
    const answer = await terminal.question("Your answer: ");
    const localizedEvaluation = await localizeResult(client, await evaluateAnswer(client, concept, material, question, answer, { concepts, relations }), { validate: (value) => evaluationSchema.parse(value) });
    const evaluation = localizedEvaluation.result;
    const localizedPath = await localizeResult(client, await recommendPath(client, { concepts, relations }, conceptId, [{ conceptId, scores: [evaluation.score], recentMistakes: evaluation.weakPoints.map((id) => `${id}: ${evaluation.feedback}`.slice(0, 2000)) }]), { validate: (value) => recommendationSchema.parse(value) });
    stdout.write(`${JSON.stringify({ evaluation, path: localizedPath.result, localization: { evaluation: localizedEvaluation.report, path: localizedPath.report } }, null, 2)}\n`);
  } finally { terminal.close(); }
}

try { await main(); }
catch (error) {
  logAiEvent({ kind: "cli", outcome: "failed", code: error instanceof AiError ? error.code : "INTERNAL" });
  stderr.write(`${error instanceof AiError ? `${error.code}: ${error.message}` : "Experiment failed unexpectedly."}\n`);
  process.exitCode = 1;
}
