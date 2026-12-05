import redis from "../../../shared/redis/redis.js"
import { rateLimitFor, rateLimitKey, rateLimitLabel } from "../utils/agentPolicy.js"

export const checkAgentLimit = async (userId, agent) => {
    const max = rateLimitFor(agent)
    const label = rateLimitLabel(agent)
    const key = rateLimitKey(userId, agent)
    const count = await redis.incr(key)
    if (count == 1) {
        await redis.expire(key, 60)
    }

    const ttl = await redis.ttl(key)

    if (count > max) {
        const minutes = Math.floor(ttl / 60)
        const seconds = (ttl % 60)
        const time = minutes > 0 ? ` ${minutes}m : ${seconds}s` : `${seconds}s`

        const error = new Error(`Rate limit exceeded for ${label}.`);
        error.status = 429
        error.data = {
            success: false,
            agent,
            limit: max,
            remainingTime: ttl,
            retryAfter: time,
            message: `You have reached the ${label} limit (${max} requests/minute). Try again in ${time}.`
        }

        throw error
  
}

return {
    remaining: max - count,
    limit: max
 
}
  

   
}