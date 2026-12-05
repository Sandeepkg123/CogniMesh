// Lists the chat models each configured provider offers, so you can pick ids
// for OMNIROUTER_*_MODEL / GEMINI_*_MODEL. Usage: npm run models
import "dotenv/config"
import { providerConfig } from "../utils/llmProviders.js"

for (const name of ["omnirouter", "gemini"]) {
    const provider = providerConfig(name)

    if (!provider.configured) {
        console.log(`${name}: not configured`)
        continue
    }

    try {
        const response = await fetch(new URL("models", provider.baseURL.replace(/\/?$/, "/")), {
            headers: { Authorization: `Bearer ${provider.apiKey}` },
            signal: AbortSignal.timeout(15000)
        })

        if (!response.ok) {
            console.log(`${name}: HTTP ${response.status} ${(await response.text()).slice(0, 200)}`)
            continue
        }

        const { data = [] } = await response.json()
        console.log(`${name}: ${data.length} models`)
        for (const model of data) {
            console.log(`  ${String(model.id).replace(/^models\//, "")}`)
        }
    } catch (error) {
        console.log(`${name}: request failed (${error.message})`)
    }
}
