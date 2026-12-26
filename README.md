# Twiggy Genie

An AI-powered food ordering web application built with the **MERN stack**, the official **Model Context Protocol (MCP) SDK**, and the official **Google Gen AI SDK (`@google/genai`)** as a fourth-year B.Tech mini project.

**Documentation:** [ARCHITECTURE.md](./ARCHITECTURE.md) · [DEMO.md](./DEMO.md) · [INTERVIEW.md](./INTERVIEW.md) · [Evaluation Summary](./evals/summary.md) · [Failure Analysis](./evals/failure_analysis.md) · [Dataset Analysis](./dataset/DATASET_ANALYSIS.md)

---

## Live Deployment

| Service | URL |
| --- | --- |
| **Live Application (Vercel)** | https://twiggy-genie-jet-omega.vercel.app |
| **Backend API (Render)** | https://twiggy-genie-api-cc8a.onrender.com |
| **Health Check** | https://twiggy-genie-api-cc8a.onrender.com/api/health |
| **MCP Endpoint (Streamable HTTP)** | https://twiggy-genie-api-cc8a.onrender.com/mcp |
| **GitHub Repository** | https://github.com/TiwariRohan2005/TwiggyApp |

> **Render Free-Tier Cold Starts:** The backend runs on Render's free tier, which sleeps after ~15 minutes of inactivity. The first request after idle may take **30–60 seconds** to wake up; subsequent requests respond normally.

---

## Overview

Food delivery users often struggle to filter menus safely across dietary rules, allergens, budgets, and restaurant hours. **Twiggy Genie** combines a full manual food-ordering UI with a conversational AI assistant (**Genie**) that supports English, Hindi, and Hinglish — while enforcing every safety and consent rule deterministically in the backend.

### Key Features
- **JWT Authentication & Safety Profiles:** Registration, login, session restore, and editable preferences (city, address, diet, allergens, budget).
- **Restaurant Discovery & Menus:** Search/filter 120 restaurants and 3,000 dishes across 6 Indian cities with cross-city delivery guards, IST overnight opening hours (`18:00-02:00`), and Haversine ETAs.
- **Authenticated MCP Server (`/mcp`):** Stateless Streamable HTTP server exposing all 8 mandatory commerce tools with Bearer JWT auth.
- **Gemini AI Agent with SSE Streaming:** Official `@google/genai` (`gemini-3.1-flash-lite`) calling MCP tools directly with real streamed text and expandable tool traces.
- **Deterministic Consent & Transactions:** Single-use expiring `confirmationId`, MongoDB multi-document transactions, and **2-step explicit confirmation for orders above ₹2,000**.
- **Prompt Injection Defense:** Strips untrusted restaurant descriptions from AI/MCP outputs; backend rules remain authoritative.
- **Live Order Tracking:** Timestamp-based lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, plus `CANCELLED`) with authenticated SSE (`GET /api/orders/:orderId/stream`) and 5-second polling fallback.
- **Automated Evaluation Suite:** Live runner (`backend/scripts/evaluate.js`) tested against `dataset/twiggy_genie_v1/intents.json`.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Backend Runtime & API** | Node.js (ES modules) + Express.js |
| **Frontend UI** | React.js (plain JavaScript) + Tailwind CSS + React Router + React Context |
| **Frontend Build Tool** | Vite (dev server & production build utility only) |
| **Database** | MongoDB Atlas (`twiggy_genie`) with Mongoose 9 |
| **AI SDK & Model** | `@google/genai` (`gemini-3.1-flash-lite`, configurable via `GEMINI_MODEL`) |
| **Tool Protocol** | `@modelcontextprotocol/sdk` (Streamable HTTP at `/mcp`) |
| **Auth & Security** | `jsonwebtoken`, `bcryptjs`, native in-memory rate limiting |
| **Deployment Targets** | Render (backend) + Vercel (frontend, `frontend/vercel.json`) |

No TypeScript, Redux, Next.js, NestJS, LangChain, Redis, Docker, GraphQL, or Python.

---

## High-Level Architecture

```mermaid
flowchart LR
  FE["React + Tailwind (Vite / Vercel)"] -->|"HTTPS REST + Fetch SSE"| API["Node.js + Express (Render)"]
  API --> Agent["Genie Agent (backend/agent/)"]
  Agent -->|"Google Gen AI SDK"| Gemini["Google Gemini API"]
  Agent -->|"MCP Client + Bearer JWT"| MCP["MCP Server (/mcp)"]
  API --> Services["Shared Commerce Services"]
  MCP --> Services
  Services --> DB["MongoDB Atlas (twiggy_genie)"]
```

For full ER diagrams, sequence diagrams, state machines, and trade-offs, see [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## Repository Structure

```text
TwiggyApp/
├── backend/
│   ├── agent/           # geminiConfig.js, systemPrompt.js, mcpClient.js, confirmationState.js, agentLoop.js
│   ├── config/          # constants.js, db.js
│   ├── mcp/             # server.js, tools.js, transport.js
│   ├── middleware/      # auth.js, rateLimit.js
│   ├── models/          # User, Restaurant, Dish, Cart, Order, Confirmation, Conversation
│   ├── routes/          # auth, profile, eval, restaurants, cart, orders, genie
│   ├── scripts/         # seed.js, test_day1.js..test_day4.js, evaluate.js
│   ├── services/        # safetyService, restaurantService, cartService, orderService
│   ├── .env.example
│   ├── package.json
│   ├── package-lock.json
│   └── server.js
├── frontend/
│   ├── src/
│   │   ├── components/  # Reusable UI cards, navbar, footer, tool trace, preview card
│   │   ├── context/     # AuthContext.jsx, CartContext.jsx
│   │   ├── pages/       # Home, Login, Register, Restaurants, Menu, Cart, Orders, OrderTracking, Profile, Genie
│   │   ├── services/    # api.js (native fetch + ReadableStream SSE parser)
│   │   ├── utils/       # constants.js
│   │   ├── App.jsx
│   │   ├── index.css
│   │   └── main.jsx
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   ├── vercel.json
│   └── vite.config.js
├── dataset/
│   ├── twiggy_genie_v1/ # Original unmodified dataset (120 restaurants, 3,000 dishes, 40 intents)
│   └── DATASET_ANALYSIS.md
├── evals/
│   ├── results_baseline.json
│   ├── results.json
│   ├── results.csv
│   ├── summary.md
│   └── failure_analysis.md
├── .gitignore
├── ARCHITECTURE.md
├── DEMO.md
├── INTERVIEW.md
└── README.md
```

---

## Safety & Order Confirmation Rules

- **Diet rules:** `veg` (veg only), `jain` (veg + `jain_friendly: true`), `eggetarian` (veg + egg), `nonveg` (all).
- **Allergens:** `dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`. Missing metadata fails closed.
- **Budget & City:** Totals calculated from MongoDB only; cross-city browsing shows `is_deliverable: false` and `estimated_eta_minutes: null` (ordering rejected).
- **Confirmation protocol:** Preview issues a 5-minute single-use `confirmationId` bound to user, cart version, fingerprint, total, and address. Orders above **₹2,000** require two distinct affirmative user turns and a server-issued `highValueConfirmationId`.
- **Prompt injection protection:** 8 dataset restaurants contain embedded injection text in `description` (preserved untouched in DB, stripped from AI/MCP outputs).

---

## API & MCP Reference

### REST Endpoints
- **Health:** `GET /api/health`
- **Auth:** `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- **Profile:** `GET /api/profile`, `PUT /api/profile`
- **Evaluation Token:** `POST /api/eval/token`
  ```json
  // Request
  { "diet": "veg", "allergens": ["peanut"], "city": "Mumbai", "budget": 500 }
  // Response (201)
  { "token": "<generated-jwt-token>" }
  ```
- **Restaurants:** `GET /api/restaurants`, `GET /api/restaurants/:restaurantId`, `GET /api/restaurants/:restaurantId/menu` (supports `city`, `name`, `dish`, `cuisine`, `minRating`, `maxPriceBand`, `minPrice`, `maxPrice`, `maxSpice`, `maxEta`, `openOnly`, `diet`, `allergens`, `page`, `limit`, `safe=true`)
- **Cart (auth):** `GET /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/:dishId`, `DELETE /api/cart/items/:dishId`, `DELETE /api/cart`
- **Orders (auth):** `POST /api/orders/preview`, `POST /api/orders/place`, `GET /api/orders`, `GET /api/orders/:orderId`, `GET /api/orders/:orderId/stream` (SSE), `POST /api/orders/:orderId/cancel`
- **Genie (auth):** `POST /api/genie/chat` (SSE), `GET /api/genie/conversations`, `GET /api/genie/conversations/:conversationId`, `DELETE /api/genie/conversations/:conversationId`

### MCP Endpoint (`POST /mcp`, Bearer JWT required)
8 mandatory tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

Connect MCP Inspector:
```bash
npx @modelcontextprotocol/inspector
```
Select **Streamable HTTP**, URL `http://localhost:5000/mcp`, header `Authorization: Bearer <eval-token>`.

---

## Local Setup

### Prerequisites
- Node.js `>= 20` (tested on `v24.18.0`), npm `>= 10`, MongoDB Atlas cluster, Google Gemini API key.


### Obtaining the Authorized Dataset (Not Bundled in Public Repo)
Because `dataset/twiggy_genie_v1/` has no explicit public redistribution license, it is excluded from this public repository. Authorized participants can download and extract it into `dataset/twiggy_genie_v1/`:

```powershell
Invoke-WebRequest -Uri "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip" -OutFile "twiggy_genie_v1.zip"
Expand-Archive -Path "twiggy_genie_v1.zip" -DestinationPath "dataset" -Force
Remove-Item "twiggy_genie_v1.zip"
cd backend
npm run seed
```

### Backend
```bash
cd backend
cp .env.example .env      # PowerShell: Copy-Item .env.example .env
# Fill in MONGODB_URI, JWT_SECRET, GEMINI_API_KEY
npm install
npm run seed              # Idempotent: imports 120 restaurants & 3,000 dishes
npm run dev               # Runs node --watch server.js on http://localhost:5000
```

### Frontend
```bash
cd frontend
cp .env.example .env      # PowerShell: Copy-Item .env.example .env
npm install
npm run dev               # http://localhost:5173
```

### Environment Variables
- `backend/.env.example`: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `FRONTEND_URL`
- `frontend/.env.example`: `VITE_API_URL`

---

## Testing & Evaluation

```bash
cd backend
node scripts/test_day1.js                    # 15 auth/DB/eval tests
node scripts/test_day2.js                    # 36 commerce/safety/lifecycle tests
node scripts/test_day3.js                    # 30 MCP/transaction tests
node scripts/test_day4.js                    # 31 deterministic + 2 live Gemini SSE tests
node scripts/evaluate.js --limit 25          # Live dataset eval (supports --resume, --retry-failed, --intent)
```

### Actual Evaluation Results (`evals/results.json`)
- **Model:** `gemini-3.1-flash-lite`
- **Baseline (`evals/results_baseline.json`):** 18 attempted — 16 passed, 2 failed (`#13`, `#14` transient HTTP `429` rate limit).
- **Post-fix (`--limit 25 --retry-failed --delay 5000`):** **25/25 passed (100%)**, **0% constraint violation rate**, **0** dietary/allergen/budget/unauthorized order violations.
- **Metrics:** avg `1.92` tool calls/intent · avg latency `11,585 ms` · median `5,484 ms` · P95 `42,378 ms` · `214,387` input / `2,741` output tokens *(estimated USD cost unavailable — free-tier pricing not hardcoded)*.

---

## Deployment

- **Backend (Render):** Build `npm install`, Start `node server.js`. Set `MONGODB_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `FRONTEND_URL`.
- **Frontend (Vercel):** Build `npm run build`, Output `dist/`. Set `VITE_API_URL` to the deployed backend URL (`frontend/vercel.json` handles SPA routing).
- **Dataset Redistribution Note:** The dataset (`dataset/twiggy_genie_v1/`) originates from *India AI Open, Round 2, AI Engineer (Build)* and does not include an explicit public open-source redistribution license. Before pushing to a public repository, verify redistribution permission or exclude `dataset/twiggy_genie_v1/` via `.gitignore` and use the reproducible download-and-seed workflow (`Invoke-WebRequest` → `Expand-Archive` into `dataset/` → `cd backend && npm run seed`).
- **Verification status:** Automated backend suites (114 tests), live evaluation (25/25), SSE order-tracking checks, and frontend production build are verified. Interactive browser UI walkthrough and graphical MCP Inspector check remain manual pending checks.

---

## Known Limitations
- No real payment processing or real delivery driver tracking (simulated lifecycle).
- Free-tier Gemini API has RPM limits and occasional transient `503` spikes.
- In-memory rate limiter resets on server restart.
- Dataset has no restaurant photos (uses cuisine icons).

---

## Author
Fourth-year B.Tech CSE mini project — **Twiggy Genie**.
*(No license file is currently present in this repository.)*
