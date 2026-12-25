# 🎯 Guess The Number — Real-Time Multiplayer

A real-time, browser-based multiplayer number guessing game powered by **React**, **AWS WebSockets**, and a fully **serverless backend**. Create a room, share the code with friends, and compete across four unique game modes — all from your browser, no sign-up required.

---

## ✨ Features

- **Instant Multiplayer** — Create or join rooms using a 4-letter code. No accounts, no friction.
- **4 Game Modes** — Silent Alarm, Vault Duel, Heist Crew (co-op), and Elimination, each with distinct mechanics.
- **Real-Time WebSockets** — Bidirectional communication via AWS API Gateway WebSocket API.
- **Crack-the-Safe UI** — A working combination dial with 100 positions, a live 1–100 range strip, sliding bolts, and a vault door that swings open on the number.
- **Built for Phones** — Spin the dial or use the built-in keypad (no system keyboard), with vibration on Android and layouts for small, tall, and landscape screens.
- **Invite Links** — Share `?room=ABCD` links that open the join screen with the code filled in.
- **Reactions & Recaps** — Quick in-game reactions, and a replay of how the number was closed in on.
- **Reload-Proof Games** — Refreshing or switching apps keeps your seat, turn, host role, and secrets for 15 seconds in a game (2 minutes in the lobby). After that the others carry on without you, and you can still come back.
- **Turn Clock** — Everyone gets 30 seconds to play. Run out and your turn is skipped; twice in a row and the others carry on without you until you tap **I'm back**. In Elimination, or while setting a Vault Duel number, running out puts you out.
- **Lobby System** — Host controls for mode selection, in-lobby rules modals, and player management.
- **Rematch & Replay** — Play again instantly or return to the lobby to switch modes.

---

## 🎮 Game Modes

### 🚨 Silent Alarm
**Turn-based**, 2+ players. Pick a number inside the open range. Every miss closes the range for everyone. Whoever hits the hidden number is **out**, and a new round starts with a new number. The last player left wins.

### 🔐 Vault Duel
**Turn-based**, 2+ players. Everyone locks a secret number in their own safe. On your turn, pick a rival's safe and guess. The `Higher` / `Lower` hint is **private** to you; everyone else only hears that you missed. If your safe is cracked you are out, and the last safe shut wins.

### 🤝 Heist Crew
**Co-op**, 1+ players. The crew takes turns to crack **3 safes** with **18 shared guesses**. Each guess gets a temperature that everyone can see:

| Hint | Distance from the number |
|---|---|
| 🌋 **Boiling** | 1–5 |
| 🔥 **Hot** | 6–15 |
| ☀️ **Warm** | 16–30 |
| 🧊 **Cold** | 31–50 |
| ❄️ **Freezing** | 51 or more |

### 💀 Elimination
Each round, every player makes **one blind guess** — no hints during the round. Once everyone locks in, the target number is revealed. The player whose guess was **furthest** from the target is eliminated (as is anyone who disconnected or ran out of time without guessing). Rounds repeat until only one survivor remains, crowned with a cinematic 3-second countdown animation.

---

## 🏗️ Architecture

![Architecture Diagram](./architecture.png)


## 🛠️ Tech Stack

### Frontend
| Technology | Purpose |
|---|---|
| **React 18** | UI framework |
| **Vite 5** | Build tool & dev server |
| **Tailwind CSS 3** | Utility-first styling |
| **Framer Motion** | Dial physics & micro-animations |
| **Web Audio API** | Synthesized sound effects, no audio files |
| **DOMPurify** | XSS sanitization for user-generated content |

### Backend
| Technology | Purpose |
|---|---|
| **AWS API Gateway v2** | WebSocket API with rate limiting (50 req/s) |
| **AWS Lambda** (Node.js 24.x) | Serverless game logic & connection management |
| **Amazon DynamoDB** | On-demand game state & connection storage |
| **AWS CDK v2** | Infrastructure as Code (TypeScript) |

### CI/CD & Hosting
| Technology | Purpose |
|---|---|
| **GitHub Actions** | Automated build & deploy on push to `main` |
| **Amazon S3** | Static frontend hosting |
| **Amazon CloudFront** | Global CDN distribution |

---

## 🚀 Getting Started

### Prerequisites
- **Node.js** ≥ 20.x
- **npm** ≥ 9.x
- An **AWS Account** with the backend resources deployed (see [Backend Setup](#backend-setup))

### Frontend Setup (Local Development)

1. **Clone the repository:**
   ```bash
   git clone https://github.com/sarkhelranit-source/Guess-The-Number.git
   cd Guess-The-Number
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Create a `.env` file** in the project root:
   ```env
   VITE_WS_URL=wss://YOUR_API_ID.execute-api.us-east-1.amazonaws.com/production
   ```

4. **Start the dev server:**
   ```bash
   npm run dev
   ```

5. Open your browser to `http://localhost:5173` and start playing!

#### Playing locally without AWS
`npm run dev:server` runs the real Lambda handlers on your machine, with in-memory stand-ins for DynamoDB and API Gateway. Put `VITE_WS_URL=ws://localhost:3001` in `.env`, then run `npm run dev` in a second terminal. Run the backend tests with `npm test`.

---

### Backend Setup

The backend infrastructure consists of two DynamoDB tables, two Lambda functions, and a WebSocket API Gateway. You can deploy it in one of two ways:

#### Option A: Manual Setup (AWS Console)
Create the following resources manually in the AWS Console:

1. **DynamoDB Tables:**
   - `ConnectionsTable` — Partition key: `connectionId` (String)
   - `GamesTable` — Partition key: `roomId` (String)
   - Both using **On-Demand** billing mode
   - On `GamesTable`, turn on **Time to Live** with the attribute `expiresAt`, so old rooms are deleted automatically

2. **Lambda Functions** (Node.js 24.x runtime):
   - `ConnectHandlerFunction` — Paste code from `backend/dist/connect.mjs` (see [Updating Lambda Code](#updating-lambda-code))
   - `GameLogicHandlerFunction` — Paste code from `backend/dist/gameLogic.mjs`

3. **Environment Variables** on each Lambda:
   | Lambda | Variable | Value |
   |---|---|---|
   | ConnectHandler | `CONNECTIONS_TABLE_NAME` | `ConnectionsTable` |
   | GameLogicHandler | `CONNECTIONS_TABLE_NAME` | `ConnectionsTable` |
   | GameLogicHandler | `GAMES_TABLE_NAME` | `GamesTable` |

4. **WebSocket API Gateway:**
   - Route selection expression: `$request.body.action`
   - `$connect` → ConnectHandlerFunction
   - `$disconnect` → ConnectHandlerFunction
   - `$default` → GameLogicHandlerFunction
   - Deploy to a `production` stage

5. **IAM Permissions:**
   - Attach `AmazonDynamoDBFullAccess` (or granular DynamoDB permissions) to both Lambda roles
   - Attach `AmazonAPIGatewayInvokeFullAccess` to both Lambda roles

#### Option B: AWS CDK Deployment
```bash
cd backend
npm install
npx cdk bootstrap   # First time only
npx cdk deploy
```
The WebSocket URL will be printed to your terminal after deployment.

#### Updating Lambda Code
When you modify the TypeScript handlers, bundle them for the AWS Console:
```bash
npx esbuild backend/src/handlers/gameLogic.ts --bundle --platform=node --target=node20 --external:@aws-sdk/* --outfile=backend/dist/gameLogic.mjs --format=esm

npx esbuild backend/src/handlers/connect.ts --bundle --platform=node --target=node20 --external:@aws-sdk/* --outfile=backend/dist/connect.mjs --format=esm
```
Then copy the output from the `backend/dist/` files into the AWS Lambda Console editor and click **Deploy**.

---

## 🚢 Deployment (CI/CD)

The project uses **GitHub Actions** to automatically build and deploy the React frontend on every push to `main`.

### Required GitHub Secrets

| Secret | Description |
|---|---|
| `VITE_WS_URL` | WebSocket API URL (`wss://...`) |
| `S3_BUCKET_NAME` | S3 bucket for frontend hosting |
| `CLOUDFRONT_DIST_ID` | CloudFront distribution ID |
| `AWS_REGION` | AWS region (e.g., `us-east-1`) |
| `AWS_ACCESS_KEY_ID` | IAM access key with S3/CloudFront permissions |
| `AWS_SECRET_ACCESS_KEY` | Corresponding secret key |

The pipeline runs `npm run build`, syncs the `dist/` folder to S3, and invalidates the CloudFront cache.

---

## 🔒 Security

| Measure | Description |
|---|---|
| **Input Sanitization** | Player names are stripped of HTML tags and special characters on the backend |
| **DOMPurify** | All server-received text is sanitized before rendering in the UI |
| **Payload Validation** | Guesses are strictly validated as integers between 1–100 |
| **Token Stripping** | Sensitive `connectionId` and `hostId` fields are scrubbed from all public broadcasts |
| **Environment Variables** | WebSocket URL loaded from `.env`, never hardcoded in source |
| **Rate Limiting** | API Gateway throttled to 50 req/s with 100 burst limit |
| **Env Validation** | Lambda functions crash gracefully if required env vars are missing |

---

## 💰 Cost Model (Paid Tier Account)

This project is 100% serverless with pay-per-request pricing. **If no one is active, the cost is $0.00.** When active, costs are billed directly according to AWS paid tier rates:

| Service | Paid Tier Pricing Metric | Estimated Monthly Cost (10,000 matches/month) |
|---|---|---|
| **AWS API Gateway** | Connection time: $1.00 / million minutes<br>Messages: $32.00 / billion | ~$0.15 |
| **AWS Lambda** | Requests: $0.20 / million<br>Duration: $0.00001667 / GB-sec | ~$0.05 |
| **Amazon DynamoDB** | Writes: $1.25 / million WRUs<br>Reads: $0.25 / million RRUs | ~$0.20 |
| **Amazon S3 & CloudFront** | Storage: $0.023 / GB<br>Data Transfer: $0.085 / GB out | ~$0.05 |

> **Summary**: Running this application in a standard paid tier AWS account without any Free Tier discount will cost **less than $0.50 per month** under casual to moderate usage with friends.


---

## 📄 License

This project is open source. Feel free to fork, modify, and use it for your own purposes.
