import { z } from "zod";
import { saveChatHistory, getAgentSettings } from "../db/repository.js";
import { createLogger } from "../lib/logger.js";
import { HttpError } from "../lib/http.js";
import { detectLanguageName } from "./language.js";
import { createOpenAiProvider, type ChatMessage } from "./llmProvider.js";
import { getToolDefinitions, runTool } from "./tools.js";

const sessionIdSchema = z.string().min(1).max(200);
const messageSchema = z.string().min(1).max(10_000);

export async function handleChat(params: { sessionId: string; userMessage: string }) {
  const sessionId = sessionIdSchema.parse(params.sessionId);
  const userMessage = messageSchema.parse(params.userMessage);
  const log = createLogger({ sessionId });

  const provider = createOpenAiProvider();
  const tools = getToolDefinitions();

  const settings = await getAgentSettings();
  const language = detectLanguageName(userMessage);

  const system = [
    settings.systemPrompt,
    `You are BookingAgent Pro. You MUST respond in ${language}.`,
    "If you need to check availability or create a booking, use the available tools.",
    "When asking follow-up questions, keep them minimal and directly aimed at booking completion.",
    "Use ISO datetime strings (UTC) when calling tools."
  ].join("\n\n");

  const messages: ChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: userMessage }
  ];

  const maxToolRounds = 6;
  for (let round = 0; round < maxToolRounds; round++) {
    const llm = await provider.chat({ messages, tools: tools as any });

    if (llm.toolCalls.length === 0) {
      const content = llm.content?.trim();
      if (!content) throw new HttpError(502, "LLM returned empty response");

      messages.push({ role: "assistant", content });
      await saveChatHistory(sessionId, messages);
      return { reply: content, language };
    }

    // Add assistant message stub (tool_calls are tracked separately in OpenAI; for our history we store intent text).
    messages.push({
      role: "assistant",
      content: llm.content ?? ""
    });

    for (const tc of llm.toolCalls) {
      log.info("tool_call", { name: tc.name });
      let args: unknown;
      try {
        args = JSON.parse(tc.argumentsJson || "{}");
      } catch {
        args = {};
      }

      const result = await runTool(tc.name, args, {});
      messages.push({
        role: "tool",
        name: tc.name,
        tool_call_id: tc.id,
        content: JSON.stringify(result)
      });
    }
  }

  throw new HttpError(502, "LLM tool loop did not converge");
}

