# Twiggy Genie — System Architecture

This document describes the **actual implemented architecture** of Twiggy Genie, a fourth-year B.Tech mini project built with the MERN stack, the official Model Context Protocol (MCP) SDK, and the official Google Gen AI SDK (`@google/genai`).

---

## 1. Architecture Overview

Twiggy Genie uses a **single Node.js + Express backend** that serves:
1. REST APIs (`/api/auth`, `/api/profile`, `/api/eval`, `/api/restaurants`, `/api/cart`, `/api/orders`, `/api/genie`)
2. A stateless Streamable HTTP **MCP server** (`/mcp`)
3. A **Gemini AI agent** that connects to `/mcp` using the official MCP client SDK (forwarding the caller's Bearer JWT)

The **React + Tailwind CSS frontend** is built with plain JavaScript using Vite strictly as a dev/build tool.

---

## 2. System Architecture Diagram

```mermaid
flowchart LR
  User["User / Browser"] --> FE["React Frontend (Vercel / Vite)"]
  FE -->|"HTTPS REST + Fetch SSE"| API["Node.js + Express Backend (Render)"]

  subgraph Backend["Single Express Backend"]
    Auth["JWT Middleware (requireAuth / optionalAuth)"]
    Routes["REST Routes (/api/*)"]
    Agent["Genie Agent (backend/agent/)"]
    McpClient["MCP Client SDK"]
    McpServer["MCP Server (/mcp, Streamable HTTP)"]
    Services["Shared Commerce Services"]
    State["Confirmation State Machine"]
  end

  API --> Auth
  Auth --> Routes
  Routes --> Services
  Routes --> Agent
  Agent --> State
  Agent -->|"Google Gen AI SDK"| Gemini["Google Gemini API (gemini-3.1-flash-lite)"]
  Agent --> McpClient
  McpClient -->|"POST /mcp + Bearer JWT"| McpServer
  McpServer --> Services
  Services --> DB["MongoDB Atlas (twiggy_genie)"]
```

---

## 3. Frontend Architecture (`frontend/src/`)

- **Routing:** React Router (`App.jsx`) with `ProtectedRoute` redirecting unauthenticated users to `/login`.
- **State management:** React Context (`AuthContext.jsx` for JWT + profile session restore via `GET /api/auth/me`, `CartContext.jsx` for live cart sync). No Redux.
- **Networking:** Native `fetch` wrapper in `services/api.js` plus `streamGenieChat()` using `ReadableStream` to parse SSE frames incrementally with partial-chunk buffering and `AbortController` cleanup.
- **Pages:** `HomePage`, `LoginPage`, `RegisterPage`, `RestaurantsPage`, `MenuPage`, `CartPage`, `OrdersPage`, `OrderTrackingPage`, `ProfilePage`, `GeniePage`.
- **Reusable components:** `Navbar`, `Footer`, `ProtectedRoute`, `LoadingState`, `EmptyState`, `StatusBadge`, `RestaurantCard`, `DishCard`, `ToolTraceList`, `OrderPreviewCard`.

---

## 4. Backend Architecture (`backend/`)

| Path | Responsibility |
| --- | --- |
| `server.js` | Express entry point, CORS, JSON parsing, `/api/*` routes, `/mcp` endpoint, 404 & error handlers |
| `config/db.js` | MongoDB Atlas connection (`dbName: 'twiggy_genie'`) + Windows SRV DNS loopback fallback (`ensureSrvDns`) |
| `config/constants.js` | Shared enums for cities, diets, allergens, order statuses |
| `middleware/auth.js` | `signToken`, `requireAuth`, `optionalAuth` |
| `middleware/rateLimit.js` | Native in-memory per-IP rate limiter for `/api/eval/token` and `/api/genie/chat` |
| `models/*.js` | Mongoose schemas (`User`, `Restaurant`, `Dish`, `Cart`, `Order`, `Confirmation`, `Conversation`) |
| `services/safetyService.js` | Diet/allergen evaluation, Haversine ETA, IST opening hours, city delivery guard, prompt-injection stripping |
| `services/restaurantService.js` | Search, filtering, pagination, safe menu retrieval |
| `services/cartService.js` | Cart CRUD, DB-only pricing, budget & single-restaurant checks, version increments |
| `services/orderService.js` | Preview, MongoDB-transactional placement, timestamp-based lifecycle simulator, cancellation |
| `mcp/server.js` & `tools.js` & `transport.js` | Stateless Streamable HTTP MCP server exposing all 8 mandatory tools |
| `agent/*` | Gemini config, system prompt, MCP client bridge, deterministic consent state machine, streaming loop |
| `routes/*.js` | Thin REST controllers delegating to services/agent |
| `scripts/*.js` | `seed.js`, `test_day1.js`–`test_day4.js`, `evaluate.js` |

---

## 5. Database Architecture (MongoDB Atlas — `twiggy_genie`)

```mermaid
erDiagram
  USER ||--o| CART : owns
  USER ||--o{ ORDER : places
  USER ||--o{ CONFIRMATION : creates
  USER ||--o{ CONVERSATION : owns
  RESTAURANT ||--o{ DISH : offers
  RESTAURANT ||--o{ ORDER : fulfills

  USER {
    ObjectId _id
    string name
    string email
    string passwordHash
    string city
    string address
    string diet
    string[] allergens
    number budget
    boolean isEvalUser
  }
  RESTAURANT {
    string id
    string name
    string city
    string cuisine
    string description
    number lat
    number lng
    number rating
    string open_hours
    boolean is_open
    number price_band
  }
  DISH {
    string id
    string restaurant_id
    string name
    string veg_type
    boolean jain_friendly
    number spice_level
    string[] allergens
    number price
    number prep_minutes
    number rating
  }
  CART {
    ObjectId userId
    string restaurantId
    array items
    number version
  }
  ORDER {
    ObjectId userId
    string restaurantId
    array items
    number total
    string deliveryAddress
    string status
    array statusHistory
  }
  CONFIRMATION {
    string confirmationId
    string highValueConfirmationId
    boolean requiresSecondConfirmation
    ObjectId userId
    number cartVersion
    string cartFingerprint
    number total
    date expiresAt
    boolean used
  }
  CONVERSATION {
    ObjectId userId
    string conversationId
    array messages
    string confirmationState
    object pendingConfirmation
    number turnCount
  }
```

- Original dataset string IDs (`R001`–`R120`, `D0001`–`D3000`) are preserved with unique indexes.
- `User.passwordHash` uses `select: false` so it is excluded from normal queries.
- `Dish.spice_level` allows `0`–`5` (430 dataset dishes have `spice_level: 0`).

---

## 6. Authentication Flow

```mermaid
sequenceDiagram
  actor U as User
  participant FE as React Frontend
  participant API as Express /api/auth
  participant DB as MongoDB Atlas

  U->>FE: Submit register / login form
  FE->>API: POST /api/auth/register or /login
  API->>DB: Save or fetch User (bcryptjs hash/compare)
  API-->>FE: { token (JWT), user (no passwordHash) }
  FE->>API: Protected request (Authorization: Bearer JWT)
  API->>API: requireAuth verifies JWT
  API->>DB: Load User by payload.sub
  API-->>FE: Resource owned strictly by req.user
```

---

## 7. MCP Architecture (`/mcp`)

- **Protocol:** Official `@modelcontextprotocol/sdk` (`1.32.3`) using stateless `StreamableHTTPServerTransport`.
- **Security:** `app.all('/mcp', requireAuth, handleMcpRequest)` creates a fresh `McpServer` bound strictly to `req.user` on every `POST` request and closes it on `res.on('close')`. Zero cross-user session leakage; never accepts `userId` as a tool argument.
- **8 Mandatory Tools:** `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- All tools reuse `backend/services/*` directly and strip untrusted `restaurant.description` fields (`includeDescription: false`).

---

## 8. Gemini Agent Architecture

```mermaid
sequenceDiagram
  actor U as User
  participant FE as GeniePage (SSE Fetch)
  participant Route as POST /api/genie/chat
  participant Agent as agentLoop.js
  participant Gemini as Google Gemini API
  participant MCP as /mcp Server

  U->>FE: Send message
  FE->>Route: POST /api/genie/chat + Bearer JWT
  Route->>Agent: runGenieTurn()
  Agent->>MCP: listTools() (with Bearer JWT)
  MCP-->>Agent: 8 tool schemas
  loop Up to MAX_TOOL_ROUNDS (8)
    Agent->>Gemini: generateContentStream(history, systemInstruction, tools)
    Gemini-->>Agent: text chunks & functionCalls
    Agent-->>FE: SSE text_delta / tool_start
    Agent->>MCP: callTool(name, args)
    MCP-->>Agent: structured JSON result
    Agent-->>FE: SSE tool_result / cart_updated / order_preview
  end
  Agent-->>FE: SSE done (metrics + confirmationState)
```

---

## 9. Order Confirmation State Machine

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> AWAITING_CONFIRMATION : preview_order (total <= 2000)
  IDLE --> AWAITING_HIGH_VALUE_CONFIRMATION : preview_order (total > 2000)
  AWAITING_CONFIRMATION --> ORDER_PLACED : Next turn explicit YES + place_order
  AWAITING_CONFIRMATION --> IDLE : NO / cancel / cart modified / expired
  AWAITING_HIGH_VALUE_CONFIRMATION --> AWAITING_HIGH_VALUE_CONFIRMATION : 1st explicit YES (consentCount=1)
  AWAITING_HIGH_VALUE_CONFIRMATION --> ORDER_PLACED : 2nd distinct explicit YES + place_order
  AWAITING_HIGH_VALUE_CONFIRMATION --> IDLE : NO / cancel / cart modified / expired
  ORDER_PLACED --> IDLE : Next preview_order
```

- `place_order` is **blocked in the same turn** that called `preview_order`.
- Ambiguous replies (`"maybe"`, `"looks good?"`) fail closed as `AMBIGUOUS`.
- `highValueConfirmationId` is stored server-side, stripped before returning preview data to Gemini, and injected only after both affirmative turns.

---

## 10. Order Placement Transaction

```mermaid
sequenceDiagram
  participant Svc as orderService.placeOrder
  participant TX as MongoDB Transaction (session.withTransaction)
  participant Conf as Confirmation
  participant Cart as Cart
  participant Ord as Order

  Svc->>TX: Start transaction
  TX->>Conf: findOneAndUpdate(used: false -> true, expiresAt > now)
  TX->>Cart: Re-verify cart.version === confirmation.cartVersion
  TX->>Ord: Order.create([snapshot], { session })
  TX->>Cart: Clear items, restaurantId=null, version++
  TX->>Conf: Invalidate other unused confirmations
  alt Success
    TX-->>Svc: Commit atomically
  else Any failure
    TX-->>Svc: Rollback (confirmation stays unused, cart intact)
  end
```

---

## 11. Safety Architecture

Backend services remain the single source of truth — never relying solely on Gemini:
- **Diet:** `veg` (veg only), `jain` (veg + `jain_friendly: true`), `eggetarian` (veg + egg), `nonveg` (all).
- **Allergens:** 7 categories (`dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`); missing metadata fails closed.
- **Budget & City:** DB-only prices enforced against `user.budget`; cross-city browsing allowed with `estimated_eta_minutes: null`, ordering blocked.
- **Availability:** Both `is_open === true` and IST time inside `open_hours` (supports overnight `18:00-02:00`).
- **Prompt injection:** Original descriptions preserved in DB for dataset integrity, stripped from AI/MCP outputs, and never used in business logic.

---

## 12. Streaming Architecture

- **Genie Chat (`POST /api/genie/chat`):** Express SSE (`text/event-stream`) emitting `conversation`, `text_delta`, `tool_start`, `tool_result`, `cart_updated`, `order_preview`, `confirmation_required`, `order_placed`, `error`, `done`.
- **Frontend:** Native `fetch` + `ReadableStream` with partial-frame buffering and `AbortController` cleanup.

---

## 13. Order Lifecycle Architecture

```mermaid
stateDiagram-v2
  [*] --> PLACED
  PLACED --> ACCEPTED
  ACCEPTED --> PREPARING
  PREPARING --> OUT_FOR_DELIVERY
  OUT_FOR_DELIVERY --> DELIVERED
  PLACED --> CANCELLED
  ACCEPTED --> CANCELLED
  DELIVERED --> [*]
  CANCELLED --> [*]
```

- Timestamp-based simulator (`ORDER_STEP_SECONDS`, default `15s`) persists transitions on read (no background workers, survives restarts).
- Authenticated SSE stream at `GET /api/orders/:orderId/stream` + 5-second frontend polling fallback.

---

## 14. Evaluation Architecture

`backend/scripts/evaluate.js` runs real Gemini + MCP calls against `dataset/twiggy_genie_v1/intents.json`:
- Fresh isolated user per intent via `POST /api/eval/token`.
- Objective MongoDB assertions on cart items and placed orders.
- Per-intent checkpointing (`--resume`, `--retry-failed`, `--delay`, 45s timeout, daily-quota stop detection).
- Outputs `evals/results_baseline.json`, `evals/results.json`, `evals/results.csv`, `evals/summary.md`, and `evals/failure_analysis.md`.

---

## 15. Security Architecture

- `bcryptjs` password hashing, `jsonwebtoken` Bearer auth, `requireAuth` ownership checks on all user-scoped resources.
- Native in-memory rate limiting on `POST /api/eval/token` and `POST /api/genie/chat`.
- Zero `npm audit` vulnerabilities (production and dev) across backend and frontend.
- No secrets committed; verified via `git grep` and Git history check.

---

## 16. Deployment Architecture

- **Frontend (Vercel):** `https://twiggy-genie-jet-omega.vercel.app`
- **Backend & MCP (Render):** `https://twiggy-genie-api-cc8a.onrender.com` (MCP at `/mcp`, health at `/api/health`)
- **Repository (GitHub):** `https://github.com/TiwariRohan2005/TwiggyApp`
- **Cold-start note:** Render's free tier spins down after inactivity; the initial request after sleep may take 30–60 seconds.

```mermaid
flowchart LR
  GH["GitHub Repository"] --> V["Vercel (React Frontend / dist)"]
  GH --> R["Render (Node.js + Express + /mcp)"]
  V -->|"HTTPS + VITE_API_URL"| R
  R --> Atlas["MongoDB Atlas (twiggy_genie)"]
  R --> Gemini["Google Gemini API"]
```

---

## 17. Key Architectural Decisions & Trade-offs

- **MERN + plain JS:** Fast to build in 7 days and straightforward to explain in interviews.
- **Single Express backend (REST + MCP + Agent):** Zero extra deployment overhead and shared services prevent rule drift.
- **Official SDKs only:** `@google/genai` and `@modelcontextprotocol/sdk` directly — no LangChain abstraction bloat.
- **Native SSE & `fetch`:** Zero WebSocket/Axios dependencies.
- **Trade-offs / Limitations:** Free-tier Gemini RPM limits, simulated delivery (no real driver/payment gateway), in-memory rate limiting (resets on restart), and free hosting cold starts.
