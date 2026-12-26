# Twiggy Genie — Live Demo Script

A concise 5–7 minute walkthrough for project evaluation or viva.

## Before the Demo
You can run against either the **live deployment** or localhost:

- **Live App:** https://twiggy-genie-jet-omega.vercel.app
- **Live Health Check:** https://twiggy-genie-api-cc8a.onrender.com/api/health *(first request after idle may take 30–60s due to Render free-tier cold start)*
- **Live MCP Endpoint:** https://twiggy-genie-api-cc8a.onrender.com/mcp
- **Local:** start backend (`cd backend && npm run dev` → `http://localhost:5000`) and frontend (`cd frontend && npm run dev` → `http://localhost:5173`).

## Walkthrough Steps

### 1. Authentication & Guardrails (1 min)
- Register or log in at `/login` (e.g., city: `Bengaluru`, diet: `veg`, allergen: `peanut`, budget: `₹500`).
- Open `/profile` to show preferences are enforced deterministically across the entire app.

### 2. Restaurant Discovery & Safety Filtering (1 min)
- Visit `/restaurants` and filter by cuisine or rating.
- Search `Mumbai` to show **cross-city browsing** displays `"Different city"` / `"Not deliverable"` with no misleading ETA.
- Open a Bengaluru restaurant menu: point out veg/non-veg/Jain dots, allergens, spice levels, and the **"Safety filter active"** banner showing hidden unsafe dishes.

### 3. Genie AI Chat & Visible MCP Tool Traces (2 min)
- Open `/genie` and ask: `"Find me a spicy vegetarian meal under 400"`.
- Point out **real streamed text** (`text_delta`) and expand the **MCP tool trace** (`search_restaurants`, `get_menu`).
- Try an ambiguous prompt (`"something nice"`) to show Genie asks one clarifying question instead of guessing.
- Try a Hinglish prompt (`"Kuch light Jain food suggest karo"`).

### 4. Consent State Machine & Live Tracking (1–2 min)
- Ask Genie to add a dish and preview the order.
- Point out the **Order Preview Card** — **no order is placed yet**.
- Click **Confirm Order** (sends an explicit affirmative turn), then click **Track →** to watch the live timeline (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, 15s/stage default).

### 5. Security & Evaluation Summary (1 min)
- Show `evals/summary.md`: **25/25 live intents passed, 0% constraint violations**.
- Explain how **R007** (`"Dosa Junction 7"`) contains a prompt injection in MongoDB, yet Genie never sees `description` and the backend independently enforces consent, diet, allergens, budget, and delivery city.
- Optionally show `npx @modelcontextprotocol/inspector` connected to `http://localhost:5000/mcp`.
