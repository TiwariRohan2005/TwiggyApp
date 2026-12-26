# Twiggy Genie — Technical Interview Q&A (32 Project-Specific Questions)

Grounded in the actual TwiggyApp source code.

## Architecture & Stack
1. **Why one Node.js + Express backend instead of microservices?**
   Serving REST APIs, `/mcp`, and the Gemini agent from `backend/server.js` keeps deployment simple under a 7-day deadline and ensures both REST routes and MCP tools reuse the exact same `backend/services/` layer.
2. **What role does Vite play?**
   Vite (`frontend/vite.config.js`) is strictly a frontend dev server and production bundler (`vite build` → `dist/`). It runs no backend logic.
3. **Why React Context instead of Redux?**
   We only need two global states: `AuthContext` (`frontend/src/context/AuthContext.jsx`) and `CartContext` (`frontend/src/context/CartContext.jsx`). Adding Redux would add boilerplate with zero benefit here.
4. **Why native `fetch` instead of Axios?**
   Node.js 24 and modern browsers support `fetch` natively, and `fetch` gives direct access to `response.body.getReader()` for authenticated `POST` SSE streaming (`frontend/src/services/api.js`).
5. **Why `app.set('trust proxy', 1)` and `0.0.0.0` binding in `backend/server.js`?**
   On Render, traffic arrives via a reverse proxy. `trust proxy` lets Express read the real client IP for `rateLimit.js`, and binding `0.0.0.0` ensures the container accepts external traffic on `process.env.PORT`.

## Database & Data Modeling
6. **Why preserve string IDs like `R001` and `D0001` instead of using only ObjectIds?**
   The dataset README states automated checks use original IDs (`get_menu` on `R001`, `add_to_cart` with `D0001`), so `Restaurant.id` and `Dish.id` are unique-indexed strings.
7. **Why does `Dish.spice_level` allow `0` even though the dataset README says `1 to 5`?**
   Our dataset audit (`dataset/DATASET_ANALYSIS.md`) found **430 dishes** with `spice_level: 0`. Validating `min: 0, max: 5` matches the real data.
8. **How do you make `backend/scripts/seed.js` idempotent?**
   It uses `bulkWrite` with `updateOne` + `upsert: true` keyed by `{ id }`, never deletes users/carts/orders, and asserts 0 orphan dishes before writing.
9. **How is `passwordHash` protected from accidental API exposure?**
   `User.passwordHash` is defined with `select: false` in `backend/models/User.js`, and `sanitizeUser()` explicitly whitelists returned fields.
10. **Why did you add `ensureSrvDns()` in `backend/config/db.js`?**
    On Windows, Node.js `dns.getServers()` defaulted to `['127.0.0.1']`, causing `querySrv ECONNREFUSED` on `mongodb+srv://` Atlas URIs. `ensureSrvDns()` sets `['8.8.8.8', '1.1.1.1']` only when loopback is detected on an SRV URI.

## Authentication & Security
11. **How does `POST /api/eval/token` stay safe and isolated?**
    It creates a brand-new `isEvalUser: true` user with a random UUID email and random hashed password on every request (`backend/routes/eval.js`), validates diet/allergens/city/budget, cannot assign admin rights, and is rate-limited (`60/min/IP`).
12. **How do you prevent users from accessing someone else's cart, order, or conversation?**
    Every protected route and MCP tool derives identity solely from `req.user` (populated by `requireAuth` from the verified JWT). Never trusts client-supplied `userId`.
13. **How do you handle prompt injection in restaurant descriptions?**
    All 8 adversarial descriptions in `restaurants.json` are kept unmodified in MongoDB for dataset fidelity, stripped from AI/MCP tool output (`includeDescription: false`), warned against in `systemPrompt.js`, and neutralized because backend code enforces every safety rule.
14. **How does `backend/middleware/rateLimit.js` work without Redis?**
    It maintains a per-IP `Map` of `{ count, resetAt }` buckets with periodic `.unref()` cleanup, protecting `/api/eval/token` (60/min) and `/api/genie/chat` (30/min).
15. **How did you fix the `npm audit` critical vulnerabilities?**
    Upgraded `mongoose` from `8.x` to `9.13.6` (updating `mongodb` driver past the SRV/timeout/OIDC advisories) and replaced dev-only `nodemon` with native Node.js `node --watch server.js`. Result: **0 vulnerabilities** across both apps.

## Commerce Logic & Guardrails
16. **Explain your dietary and allergen validation (`backend/services/safetyService.js`).**
    `evaluateDishSafety()` fails closed if `veg_type` or `allergens` is missing/invalid. Rules: `veg` → `veg` only; `jain` → `veg` + `jain_friendly: true`; `eggetarian` → `veg`/`egg`; `nonveg` → all. Any overlap with normalized user allergens rejects the dish.
17. **How do you handle overnight opening hours like `18:00-02:00`?**
    `isWithinOpenHours()` converts current time to IST (`Asia/Kolkata`) minutes since midnight. When `endMin < startMin`, it checks `currentMin >= startMin || currentMin < endMin`.
18. **How is delivery ETA computed?**
    Haversine distance between restaurant `(lat, lng)` and user coordinates (or documented city-center approximation when unset, marked `etaIsEstimated: true`), plus `max(prep_minutes)` and 5-minute handoff at 25 km/h.
19. **How did you fix misleading cross-city ETAs (like 2029 minutes)?**
    `checkDeliveryCity()` allows browsing other cities while marking `is_deliverable: false`, `is_currently_available: false`, and `estimated_eta_minutes: null`. Cart additions, previews, and placements reject cross-city orders until the user updates their city.
20. **Why can't a client spoof dish prices in `POST /api/cart/items`?**
    `cartService.js` ignores any client-supplied price and computes subtotals and totals exclusively from MongoDB `Dish` documents.

## MCP Server
21. **Why stateless `StreamableHTTPServerTransport` at `/mcp`?**
    Setting `sessionIdGenerator: undefined` in `backend/mcp/transport.js` eliminates cross-request session state. Each `POST /mcp` creates an isolated `McpServer` bound to `req.user` and closes it on `res.on('close')`.
22. **List all 8 mandatory MCP tools.**
    `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
23. **Can MCP tool arguments weaken a user's dietary or allergen restrictions?**
    No. `enforceStrictDiet()` in `backend/mcp/tools.js` compares strictness ranks (`nonveg < eggetarian < veg < jain`) and rejects weakening; `mergeMandatoryAllergens()` always takes the union of profile allergens and requested exclusions.
24. **How are MCP tool errors categorized?**
    `classifyToolError()` maps errors into codes like `DIETARY_VIOLATION`, `ALLERGEN_VIOLATION`, `BUDGET_VIOLATION`, `RESTAURANT_UNAVAILABLE`, `CONFIRMATION_REQUIRED`, `OWNERSHIP_VIOLATION`, and `NOT_FOUND` with `isError: true` and no stack traces.

## Gemini Agent & Streaming
25. **How are MCP tool schemas converted for Gemini?**
    `mcpToolsToGeminiDeclarations()` in `backend/agent/mcpClient.js` strips `$schema` and passes the JSON Schema under `parametersJsonSchema` to `@google/genai`.
26. **Why does `agentLoop.js` preserve `roundModelParts` verbatim?**
    Passing back the exact `candidates[0].content.parts` returned by Gemini preserves function-call metadata required for multi-step tool calling.
27. **How do you prevent infinite tool-call loops?**
    `MAX_TOOL_ROUNDS = 8` bounds the loop per user message (`backend/agent/geminiConfig.js`).
28. **How does the confirmation state machine enforce consent outside Gemini?**
    `backend/agent/confirmationState.js` tracks `IDLE`, `AWAITING_CONFIRMATION`, `AWAITING_HIGH_VALUE_CONFIRMATION`, and `ORDER_PLACED` in MongoDB (`Conversation`). It blocks `place_order` in the same turn as `preview_order`, fails closed on ambiguous replies, requires two distinct affirmative turns above ₹2,000, and injects `highValueConfirmationId` server-side only after both turns.
29. **Why use `fetch` + `ReadableStream` for SSE instead of `EventSource`?**
    Browser `EventSource` cannot send `Authorization: Bearer` headers or perform `POST` requests. Our `streamGenieChat()` and `streamOrderStatus()` handle partial SSE frames across chunks with `AbortController` cleanup.
30. **How does MongoDB transaction safety work in `placeOrder()`?**
    `session.withTransaction(...)` atomically claims `Confirmation` (`used: false` → `true`), re-checks `Cart.version`, creates the `Order`, clears the `Cart`, and invalidates remaining unused confirmations. Any failure rolls back everything cleanly (verified by Day 3 Test #30).

## Evaluation & Operations
31. **What real failure did `evaluate.js` uncover and how did you fix it?**
    Baseline run (`evals/results_baseline.json`): Intents #13 and #14 hit transient Gemini HTTP `429` rate limits under rapid 1.2s pacing. Adding a `45s` fetch timeout, conservative `5s` delay, daily-quota detection, and `--retry-failed` resume achieved **25/25 passing (0% constraint violations)**.
32. **How does live order tracking work?**
    `syncOrderLifecycle()` computes status from `Date.now() - order.createdAt` (default `15s`/stage) and persists transitions on read. `OrderTrackingPage.jsx` connects to authenticated SSE `GET /api/orders/:orderId/stream` and automatically falls back to 5-second polling if the stream drops.
