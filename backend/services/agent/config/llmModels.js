import dotenv from "dotenv"
dotenv.config()
import { ChatOpenAI } from "@langchain/openai"
import { modelsFor, resolveProviders, ROLES, timeoutFor } from "../utils/llmProviders.js"

const MODEL_OPTIONS = {
    router: { temperature: 0 },
    intent: { temperature: 0 },
    coding: { temperature: 0, maxTokens: 32768 }
}

const clients = new Map()

const createClient = (provider, model, role) => new ChatOpenAI({
    model,
    apiKey: provider.apiKey,
    configuration: { baseURL: provider.baseURL },
    timeout: timeoutFor(role),
    // Fail over quickly instead of retrying a dead model for a long time.
    maxRetries: 1,
    ...MODEL_OPTIONS[role]
})

// Every model of the primary provider first, then every model of the fallback
// provider. The first client answers; the rest are tried in order on errors.
const buildChain = (role) => resolveProviders().flatMap((provider) =>
    modelsFor(provider.name, role).map((model) => createClient(provider, model, role))
)

export const getModel = async (agent) => {
    const role = ROLES.includes(agent) ? agent : "chat"

    if (clients.has(role)) {
        return clients.get(role)
    }

    const [first, ...fallbacks] = buildChain(role)
    const client = fallbacks.length ? first.withFallbacks({ fallbacks }) : first

    clients.set(role, client)
    return client
}

export const describeModels = () => resolveProviders().map((provider, index) => ({
    provider: provider.name,
    use: index === 0 ? "primary" : "fallback",
    router: modelsFor(provider.name, "router").join(" > "),
    chat: modelsFor(provider.name, "chat").join(" > "),
    coding: modelsFor(provider.name, "coding").join(" > ")
}))
