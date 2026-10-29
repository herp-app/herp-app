import type { LanguageModel } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { IProviderProfile } from "./providerProfile.js";

/**
 * @file The language model a provider profile stands for: one of three adapters — nearly every
 * provider speaks the OpenAI protocol (LM Studio, Ollama, OpenRouter, Groq, DeepSeek, vLLM), plus
 * Anthropic and OpenAI natively. Built per call from the profile, never kept.
 */

/** The model `modelId` (else the profile's default) of the provider the profile describes. */
export function languageModel(profile: IProviderProfile, modelId?: string): LanguageModel {
    const model = modelId?.trim() || profile.defaultModel;
    switch (profile.adapter) {
        case "openai-compatible":
            // LM Studio, Ollama, OpenRouter and vLLM take a JSON schema as response format.
            return createOpenAICompatible({
                name: "herp",
                baseURL: profile.baseUrl ?? "",
                apiKey: profile.apiKey,
                supportsStructuredOutputs: true,
            }).chatModel(model);
        case "anthropic":
            return createAnthropic({ apiKey: profile.apiKey, baseURL: profile.baseUrl })(model);
        case "openai":
            return createOpenAI({ apiKey: profile.apiKey, baseURL: profile.baseUrl })(model);
    }
}
