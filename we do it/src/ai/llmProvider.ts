import OpenAI from "openai";
import { getEnv } from "../config/env.js";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";

export type ChatRole = "system" | "user" | "assistant" | "tool";

export type ChatMessage = {
  role: ChatRole;
  content: string;
  name?: string;
  tool_call_id?: string;
};

export type ToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type ToolCall = {
  id: string;
  name: string;
  argumentsJson: string;
};

export type LlmResponse = {
  content: string | null;
  toolCalls: ToolCall[];
  raw?: unknown;
};

export interface LlmProvider {
  chat(params: {
    messages: ChatMessage[];
    tools: ToolDefinition[];
  }): Promise<LlmResponse>;
}

export function createOpenAiProvider(): LlmProvider {
  const env = getEnv();
  const client = new OpenAI({
    apiKey: env.OPENAI_API_KEY,
    baseURL: env.OPENAI_BASE_URL
  });

  return {
    async chat({ messages, tools }) {
      const toOpenAiMessages = (ms: ChatMessage[]): ChatCompletionMessageParam[] =>
        ms.map((m) => {
          if (m.role === "tool") {
            return { role: "tool", content: m.content, tool_call_id: m.tool_call_id ?? "" };
          }
          if (m.role === "system") {
            return m.name ? { role: "system", content: m.content, name: m.name } : { role: "system", content: m.content };
          }
          if (m.role === "user") {
            return m.name ? { role: "user", content: m.content, name: m.name } : { role: "user", content: m.content };
          }
          // assistant
          return m.name
            ? { role: "assistant", content: m.content, name: m.name }
            : { role: "assistant", content: m.content };
        });

      const resp = await client.chat.completions.create({
        model: env.OPENAI_MODEL,
        messages: toOpenAiMessages(messages),
        tools: tools.map((t) => ({
          type: "function",
          function: { name: t.name, description: t.description, parameters: t.parameters }
        })),
        tool_choice: "auto",
        temperature: 0.2
      });

      const choice = resp.choices[0];
      const toolCalls =
        choice.message.tool_calls?.map((tc) => ({
          id: tc.id,
          name: tc.function.name,
          argumentsJson: tc.function.arguments
        })) ?? [];

      return {
        content: choice.message.content ?? null,
        toolCalls,
        raw: resp
      };
    }
  };
}

