import { getModel } from "../config/llmModels.js"
import axios from "axios"
import { uploadToBlob } from "../utils/uploadToBlob.js"
import { getFromBlob } from "../utils/getFromBlob.js"
import { checkCredits, deductCredits } from "../utils/deductCredits.js"
import { checkAgentLimit } from "../config/agentLimit.js"
export const visionAgent=async (state) => {
    // Rate-limit and credit failures must propagate so the API can return 429/402.
    await checkAgentLimit(state.userId,"vision")
    await checkCredits(state.userId,"vision")

    try {
         const llm=await getModel("image")
    const res=await llm.invoke(`
        You are an elite AI image prompt engineer.

Convert the user request into a highly detailed image generation prompt.

Requirements:

- Cinematic lighting
- Professional composition
- Ultra realistic
- High detail
- Beautiful color palette
- Sharp focus
- 8K quality
- Photorealistic
- Depth of field
- Professional photography
- Stunning visuals

Return only the image prompt.

User Request:
${state.prompt}

        `)

const prompt=res.content.trim()

const imageUrl=`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}`

const imageRes=await axios.get(imageUrl,{responseType:"arraybuffer"})
await deductCredits(state.userId,"vision")
const buffer=Buffer.from(imageRes.data)
const filename=`image-${Date.now()}.png`

await uploadToBlob(filename,buffer,"image/png")
const downloadUrl=await getFromBlob(filename,10*60)

return {
    ...state,
    aiResponse:`
![Generated Image](${downloadUrl})

📥 [Download Image](${downloadUrl})

⏳ Link expires in 10 minutes.`
}
    } catch (error) {
       console.log(error)
         return {
            ...state,
            aiResponse:error?.data?.message || "failed to generate image",
            failed: true
        }
    }
   


}