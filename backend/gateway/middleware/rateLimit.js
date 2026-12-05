import redis from "../../shared/redis/redis.js"

// Fixed-window Redis limiter, same INCR/EXPIRE pattern as the agent service.
// `keyFn` picks the bucket (client IP or logged-in user).
export const rateLimit = ({ name, max, windowSeconds = 60, keyFn }) => {
    return async (req, res, next) => {
        try {
            const key = `rl:${name}:${keyFn(req)}`
            const count = await redis.incr(key)

            if (count === 1) {
                await redis.expire(key, windowSeconds)
            }

            if (count > max) {
                const ttl = await redis.ttl(key)
                res.set("Retry-After", String(Math.max(ttl, 1)))
                return res.status(429).json({
                    message: `Too many requests. Try again in ${Math.max(ttl, 1)}s.`
                })
            }

            next()
        } catch (error) {
            // Fail open: a Redis hiccup must not take login down.
            console.error("rate limit error", error.message)
            next()
        }
    }
}

export const byIp = (req) => req.ip || "unknown"
export const byUser = (req) => req.user?.userId || req.ip || "unknown"
