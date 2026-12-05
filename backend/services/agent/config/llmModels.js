import dotenv from "dotenv"
dotenv.config()
import { ChatOpenAI } from "@langchain/openai"
import { modelFor, resolveProviders, ROLES } from "../utils/llmProviders.js"

const MODEL_OPTIONS = {
    router: { temperature: 0 },
    intent: { temperature: 0 },
    coding: { temperature: 0, maxTokens: 32768 }
}

const clients = new Map()

const createClient = (provider, role) => new ChatOpenAI({
    model: modelFor(provider.name, role),
    apiKey: provider.apiKey,
    configuration: { baseURL: provider.baseURL },
    // Fail over quickly instead of retrying a dead provider for a long time.
    maxRetries: 1,
    ...MODEL_OPTIONS[role]
})

export const getModel = async (agent) => {
    const role = ROLES.includes(agent) ? agent : "chat"

    if (clients.has(role)) {
        return clients.get(role)
    }

    const [primary, fallback] = resolveProviders()
    const primaryClient = createClient(primary, role)
    const client = fallback
        ? primaryClient.withFallbacks({ fallbacks: [createClient(fallback, role)] })
        : primaryClient

    clients.set(role, client)
    return client
}

export const describeModels = () => {
    const providers = resolveProviders()
    return providers.map((provider, index) => ({
        provider: provider.name,
        use: index === 0 ? "primary" : "fallback",
        router: modelFor(provider.name, "router"),
        chat: modelFor(provider.name, "chat"),
        coding: modelFor(provider.name, "coding")
    }))
}
