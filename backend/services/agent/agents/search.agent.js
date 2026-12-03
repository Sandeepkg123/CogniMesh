import { checkAgentLimit } from "../config/agentLimit.js"
import { searchTool } from "../config/tavily.js"
import { checkCredits, deductCredits } from "../utils/deductCredits.js"
import { resolveSearchImages } from "../utils/resolveSearchImages.js"

export const searchAgent = async (state) => {
    try {
        await checkAgentLimit(state.userId, "search")
        await checkCredits(state.userId, "search")

        const results = await searchTool.invoke({
            query: state.prompt
        })

        const candidates = Array.isArray(results?.images) ? results.images : []
        const imageStartedAt = Date.now()
        const images = await resolveSearchImages(candidates)

        await deductCredits(state.userId, "search")

        console.log(
            `[search] candidates=${candidates.length} images=${images.length} ` +
            `imageResolutionMs=${Date.now() - imageStartedAt}`
        )

        return {
            ...state,
            searchResults: results,
            images
        }
    } catch (error) {
        console.log(error)
        return {
            ...state,
            searchResults: [],
            images: [],
            aiResponse: error?.data?.message || "failed to search",
            failed: true,
            agent: "search"
        }
    }
}