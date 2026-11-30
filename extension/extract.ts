/**
 * Dedicated extract tool — two toolless in-process LLM calls, no child tools.
 *
 * Flow:
 *   1. Validate KB-relative archive + output paths; read meta.json +
 *      index.html (HTML) or document.pdf (PDF)
 *   2. Body call: inline HTML, or unpdf text from the PDF; model returns markdown
 *      body (no frontmatter)
 *   3. Require leading H1; summary call returns JSON (description + optional author/publication)
 *   4. adoptSourceAssets rewrites archive-relative image refs to /assets/<hash>.<ext>
 *   5. Fail hard (write nothing) on adoption errors or invalid image refs
 *      (must be existing /assets/… or data:/blob:)
 *   6. Build YAML frontmatter from meta.json + archive path (title from leading H1;
 *      author/publication: meta wins, else summary inference, else omit)
 *   7. Write frontmatter + body once
 *
 * The outer LLM chooses the title-based output path; this tool never invents it.
 * Source type: Article for HTML archives, Paper for PDF archives.
 * Body must start with an H1; that H1 is preferred for frontmatter title over meta.title.
 */

import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import type { Api, Message, Model } from "@earendil-works/pi-ai";
import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
  getMarkdownTheme,
  ModelRuntime,
  SessionManager,
  type ExtensionAPI,
  type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { Container, Markdown, Spacer, Text } from "@earendil-works/pi-tui";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Type } from "typebox";

import {
  inspectExtractArchive,
  leadingH1Title,
  readExtractInput,
  writeExtractedSource,
} from "../src/lib/extract.ts";
import { SKILL_ROOT } from "../src/lib/paths.ts";

const DEFAULT_MODEL = "openai/gpt-5.6-luna";
const EXTRACT_PROMPT_PATH = join(SKILL_ROOT, "prompts", "extract-html.md");
const EXTRACT_PDF_PROMPT_PATH = join(SKILL_ROOT, "prompts", "extract-pdf.md");
const SUMMARY_PROMPT_PATH = join(SKILL_ROOT, "prompts", "summary.md");

const ExtractParams = Type.Object({
  archive: Type.String({
    description: "KB-relative path to the raw/ archive directory (e.g. raw/example.com/blog-my-post).",
  }),
  output: Type.String({
    description: "KB-relative path for the source markdown file (e.g. sources/example.com/My Article Title.md). Title-based filename; place under sources/ per wiki conventions.",
  }),
  model: Type.Optional(
    Type.String({
      description: `Model as provider/id (default: ${DEFAULT_MODEL}).`,
    }),
  ),
});

type ExtractParams = {
  archive: string;
  output: string;
  model?: string;
};

type UsageStats = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
};

type ExtractDetails = {
  archive: string;
  output: string;
  model?: string;
  adopted?: string[];
  deduplicated?: string[];
  usage?: UsageStats;
};

type ExtractToolResult = AgentToolResult<ExtractDetails>;

/** Injectable toolless LLM call (body + summary). Default talks to Pi in-process. */
export type ExtractModelCall = (args: {
  systemPrompt: string;
  userPrompt: string;
  signal: AbortSignal | undefined;
  onText: (text: string) => void;
}) => Promise<{
  text: string;
  error?: string;
  usage?: UsageStats;
}>;

export type RunExtractDeps = {
  modelCall?: ExtractModelCall;
};

/** Register the `extract` tool on the extension API. */
export function registerExtractTool(pi: ExtensionAPI): void {
  pi.registerTool({
    name: "extract",
    label: "Extract",
    description: [
      "Extract a raw/ archive into a sources/ markdown node (title-based output path).",
      "Pass archive (raw/… dir) and output (sources/…/Title.md), both KB-relative.",
      "Do not perform content extraction yourself when this tool is available.",
    ].join(" "),
    parameters: ExtractParams,

    async execute(_toolCallId, params, signal, onUpdate, ctx) {
      return runExtract(params, signal, onUpdate, ctx);
    },

    renderCall(args, theme) {
      const archive = (args.archive as string) || "...";
      const output = (args.output as string) || "...";
      const text =
        theme.fg("toolTitle", theme.bold("extract ")) +
        theme.fg("accent", archive) +
        `\n  ${theme.fg("dim", "→ " + output)}`;
      return new Text(text, 0, 0);
    },

    renderResult(result, { expanded }, theme) {
      const details = result.details as ExtractDetails | undefined;
      const failed = Boolean(result.isError);
      const icon = failed
        ? theme.fg("error", "✗")
        : theme.fg("success", "✓");
      const body =
        result.content[0]?.type === "text"
          ? result.content[0].text
          : "(no output)";
      const mdTheme = getMarkdownTheme();

      if (expanded) {
        const container = new Container();
        container.addChild(
          new Text(
            `${icon} ${theme.fg("toolTitle", theme.bold("extract"))}`,
            0,
            0,
          ),
        );
        if (details?.archive) {
          container.addChild(
            new Text(theme.fg("dim", details.archive), 0, 0),
          );
        }
        if (details?.output && !failed) {
          container.addChild(
            new Text(theme.fg("dim", `→ ${details.output}`), 0, 0),
          );
        }
        container.addChild(new Spacer(1));
        container.addChild(new Markdown(body.trim(), 0, 0, mdTheme));
        const usageStr = formatExtractUsage(details);
        if (usageStr) {
          container.addChild(new Spacer(1));
          container.addChild(new Text(theme.fg("dim", usageStr), 0, 0));
        }
        return container;
      }

      const lines = body.trim().split("\n");
      const preview = lines.slice(0, 3).join("\n");
      let text = `${icon} ${theme.fg("toolTitle", theme.bold("extract"))}`;
      if (details?.output && !failed) {
        text += `\n${theme.fg("toolOutput", details.output)}`;
      }
      text += `\n${theme.fg(failed ? "error" : "toolOutput", preview)}`;
      if (lines.length > 3) {
        text += `\n${theme.fg("muted", "(Ctrl+O to expand)")}`;
      }
      const usageStr = formatExtractUsage(details);
      if (usageStr) text += `\n${theme.fg("dim", usageStr)}`;
      return new Text(text, 0, 0);
    },
  });
}

/** End-to-end: validate → body call → summarize → adopt → frontmatter → write. */
export async function runExtract(
  params: ExtractParams,
  signal: AbortSignal | undefined,
  onUpdate: ((partial: AgentToolResult<ExtractDetails>) => void) | undefined,
  ctx: Pick<ExtensionContext, "cwd">,
  deps: RunExtractDeps = {},
): Promise<ExtractToolResult> {
  const details: ExtractDetails = {
    archive: params.archive,
    output: params.output,
    model: params.model ?? DEFAULT_MODEL,
  };

  const fail = (message: string): ExtractToolResult => ({
    content: [{ type: "text", text: message }],
    details,
    isError: true,
  });

  const emit = (text: string) => {
    onUpdate?.({
      content: [{ type: "text", text }],
      details,
    });
  };

  let archive: Awaited<ReturnType<typeof inspectExtractArchive>>;
  let input: string;
  try {
    archive = await inspectExtractArchive(resolve(ctx.cwd), params.archive, params.output);
    if (archive.kind === "pdf") emit("Extracting PDF text…");
    input = await readExtractInput(archive);
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
  const isPdf = archive.kind === "pdf";

  const modelSpec = params.model?.trim() || DEFAULT_MODEL;
  details.model = modelSpec;

  let modelCall = deps.modelCall;
  if (!modelCall) {
    const resolved = await resolveDefaultModelCall(modelSpec, signal);
    if ("error" in resolved) {
      return fail(resolved.error);
    }
    details.model = resolved.modelId;
    modelCall = resolved.modelCall;
  }

  emit("Extracting body…");

  let bodyMarkdown: string;
  try {
    const extractPrompt = await readFile(isPdf ? EXTRACT_PDF_PROMPT_PATH : EXTRACT_PROMPT_PATH, "utf8");
    const result = await modelCall({
      systemPrompt: extractPrompt,
      userPrompt: [
        `<file name="${archive.archiveRel}/${isPdf ? "document.pdf.txt" : "index.html"}">`,
        input,
        "</file>",
        "",
        `Extract the main content of this ${isPdf ? "PDF" : "HTML page"} into faithful markdown.\nReturn only the markdown body (no frontmatter). Start with an H1 title.`,
      ].join("\n"),
      signal,
      onText: emit,
    });
    details.usage = addUsage(details.usage, result.usage);
    if (result.error) {
      return fail(result.error);
    }
    bodyMarkdown = result.text.trim();
    if (!bodyMarkdown) {
      return fail("Model returned empty extraction.");
    }
  } catch (error) {
    if (signal?.aborted) {
      return fail("Extract was aborted.");
    }
    const message = error instanceof Error ? error.message : String(error);
    return fail(`Extraction model call failed: ${message}`);
  }

  const h1Title = leadingH1Title(bodyMarkdown);
  if (!h1Title) {
    return fail(
      "Extraction aborted: body must start with an ATX H1 title (# ...).",
    );
  }

  emit("Summarizing…");

  let fieldsText: string;
  try {
    const summaryPrompt = await readFile(SUMMARY_PROMPT_PATH, "utf8");
    const result = await modelCall({
      systemPrompt: summaryPrompt,
      userPrompt: [
        "Extract navigation metadata for the following article:",
        "",
        bodyMarkdown,
      ].join("\n"),
      signal,
      onText: emit,
    });
    details.usage = addUsage(details.usage, result.usage);
    if (result.error) {
      return fail(result.error);
    }
    fieldsText = result.text;
  } catch (error) {
    if (signal?.aborted) {
      return fail("Extract was aborted.");
    }
    const message = error instanceof Error ? error.message : String(error);
    return fail(`Summary model call failed: ${message}`);
  }

  emit("Adopting assets…");

  let completed: Awaited<ReturnType<typeof writeExtractedSource>>;
  try {
    completed = await writeExtractedSource(archive, bodyMarkdown, fieldsText);
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
  details.adopted = completed.adopted;
  details.deduplicated = completed.deduplicated;

  const summary = [
    `Ok: wrote ${completed.output}`,
    `adopted=${completed.adopted.length} deduplicated=${completed.deduplicated.length}`,
  ];
  if (details.usage) {
    summary.push(
      `tokens ↑${details.usage.input} ↓${details.usage.output} $${details.usage.cost.toFixed(4)}`,
    );
  }

  return {
    content: [{ type: "text", text: summary.join("\n") }],
    details,
  };
}

/** Resolve the default in-process model call, or an error if the model is unknown. */
async function resolveDefaultModelCall(
  modelSpec: string,
  signal: AbortSignal | undefined,
): Promise<{ modelId: string; modelCall: ExtractModelCall } | { error: string }> {
  let modelRuntime: ModelRuntime;
  try {
    modelRuntime = await ModelRuntime.create({ signal });
  } catch (error) {
    if (signal?.aborted) {
      return { error: "Extract was aborted." };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { error: `Failed to load models: ${message}` };
  }
  const model = resolveModel(modelRuntime, modelSpec);
  if (!model) {
    return { error: `Unknown model: ${modelSpec}` };
  }
  const modelId = `${model.provider}/${model.id}`;
  const modelCall: ExtractModelCall = (args) =>
    runToollessModelCall({
      model,
      modelRuntime,
      signal,
      systemPrompt: args.systemPrompt,
      userPrompt: args.userPrompt,
      onText: args.onText,
    });
  return { modelId, modelCall };
}

function addUsage(
  a: UsageStats | undefined,
  b: UsageStats | undefined,
): UsageStats | undefined {
  if (!a) return b;
  if (!b) return a;
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    cost: a.cost + b.cost,
  };
}

/** Parse provider/id and look up the model in the registry. */
function resolveModel(
  modelRuntime: ModelRuntime,
  spec: string,
): Model<Api> | undefined {
  const slash = spec.indexOf("/");
  if (slash <= 0 || slash === spec.length - 1) {
    return undefined;
  }
  const provider = spec.slice(0, slash);
  const id = spec.slice(slash + 1);
  return modelRuntime.getModel(provider, id);
}

/**
 * Single toolless in-process model call with an explicit system + user prompt.
 * Isolated from KB skills/extensions/context; no tools available to the model.
 */
async function runToollessModelCall(options: {
  model: Model<Api>;
  modelRuntime: ModelRuntime;
  systemPrompt: string;
  userPrompt: string;
  signal: AbortSignal | undefined;
  onText: (text: string) => void;
}): Promise<{
  text: string;
  error?: string;
  usage?: UsageStats;
}> {
  const agentDir = getAgentDir();

  const resourceLoader = new DefaultResourceLoader({
    cwd: process.cwd(),
    agentDir,
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
    systemPromptOverride: () => options.systemPrompt,
    appendSystemPromptOverride: () => [],
  });
  await resourceLoader.reload();

  const { session } = await createAgentSession({
    model: options.model,
    thinkingLevel: "off",
    noTools: "all",
    modelRuntime: options.modelRuntime,
    resourceLoader,
    sessionManager: SessionManager.inMemory(),
  });

  const onAbort = () => {
    void session.abort();
  };
  if (options.signal) {
    if (options.signal.aborted) {
      session.dispose();
      return { text: "", error: "Extract was aborted." };
    }
    options.signal.addEventListener("abort", onAbort, { once: true });
  }

  try {
    session.subscribe((event) => {
      if (
        event.type === "message_update" &&
        event.assistantMessageEvent.type === "text_delta"
      ) {
        const text = getFinalAssistantText(session.messages);
        if (text) options.onText(text);
      }
    });

    await session.prompt(options.userPrompt);

    const stats = session.getSessionStats();
    const usage: UsageStats = {
      input: stats.tokens.input,
      output: stats.tokens.output,
      cacheRead: stats.tokens.cacheRead,
      cacheWrite: stats.tokens.cacheWrite,
      cost: stats.cost,
    };

    const text = getFinalAssistantText(session.messages);
    const errorMessage = findAssistantError(session.messages);
    if (errorMessage) {
      return { text: text || "", error: errorMessage, usage };
    }
    if (!text) {
      return { text: "", error: "Model returned no text.", usage };
    }
    return { text, usage };
  } finally {
    if (options.signal) {
      options.signal.removeEventListener("abort", onAbort);
    }
    session.dispose();
  }
}

/** Last assistant text part in the session transcript. */
function getFinalAssistantText(messages: readonly unknown[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i] as Message;
    if (msg && msg.role === "assistant" && Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part.type === "text" && part.text) {
          return part.text;
        }
      }
    }
  }
  return "";
}

/** Surface model stopReason error/aborted from the last assistant message, if any. */
function findAssistantError(messages: readonly unknown[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i] as Message & {
      stopReason?: string;
      errorMessage?: string;
    };
    if (msg && msg.role === "assistant") {
      if (msg.stopReason === "error" || msg.stopReason === "aborted") {
        return msg.errorMessage || `Model stopReason: ${msg.stopReason}`;
      }
      return undefined;
    }
  }
  return undefined;
}

/** Compact token/cost/adoption line for the tool result UI. */
function formatExtractUsage(details: ExtractDetails | undefined): string {
  if (!details?.usage) return "";
  const u = details.usage;
  const parts: string[] = [];
  if (u.input) parts.push(`↑${u.input}`);
  if (u.output) parts.push(`↓${u.output}`);
  if (u.cost) parts.push(`$${u.cost.toFixed(4)}`);
  if (details.model) parts.push(details.model);
  if (details.adopted) {
    parts.push(`adopted:${details.adopted.length}`);
  }
  if (details.deduplicated) {
    parts.push(`dedup:${details.deduplicated.length}`);
  }
  return parts.join(" ");
}
