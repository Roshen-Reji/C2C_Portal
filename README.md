# C2C // DATA ANALYTICS & SOFTWARE ENGINEERING BOOTCAMP

Welcome to **C2C**, a comprehensive, tactical learning platform configured to launch minds into software engineering and data analytics logic. Built for data processing, logical problem solving, and analytical visualization, C2C merges clean, modern aesthetic with a high-performance modern web stack.

The platform is engineered using a robust technical stack:
- **Next.js 14 (App Router)** // Primary Cognitive Interface
- **Convex** // Real-time Synchronization & Data Architecture
- **@convex-dev/auth** // Secure, Role-Based Access Control
- **Tailwind v4 & Framer Motion** // High-Fidelity UI & Telemetry Animations

---

## ⚙️ SYSTEM ROLES & ACCESS HIERARCHY

The platform enforces strict Role-Based Access Control (RBAC) to govern the learning architecture and protect system integrity. Every user is automatically assigned a tracking ID based on their role (e.g., `C2C2026-xxx`, `C2CADMIN-xxx`, `C2CVOL-xxx`).

### 01 // INITIATE (`student`)
The standard operational tier assigned upon secure authentication.
- **Cognitive Vault (`/dashboard`)**: A terminal command center tracking structural progression, data processing limits, and a real-time leaderboard.
- **Architectural Roadmap (`/dashboard/days`)**: The central blueprint revealing operational nodes and daily logic sprints.
- **Execution Terminal (`/dashboard/days/[dayId]`)**: The active interface where initiates analyze telemetry feeds (video tutorials), process raw data (Markdown tasks), and upload logic states (submissions).
- **Validation Engine (`/dashboard/days/[dayId]/quiz`)**: Interactive, granular evaluation tests that must be stabilized to proceed.

### 02 // LOGIC MENTOR (`volunteer`)
An elevated operational tier designated for code review, structural optimization, and student guidance.
- **Staff Portal (`/admin`)**: A specialized interface for volunteers to assist in bootcamp operations.
- **My Students (`/admin/my-students`)**: A localized view of the specific initiates assigned to the mentor for targeted guidance and feedback.
- **Quality Assurance Review (`/admin/submissions`)**: Access to review student submissions, returning verdicts of `VERIFIED_STABLE` (Approved) or `NEEDS_RECALIBRATION` (Needs Revision).
- **Feedback Analysis (`/admin/feedback`)**: Access to review and analyze student feedback on specific curriculum tasks.

### 03 // MAINFRAME ADMINISTRATOR (`admin`)
The root-level engineers who configure the architectural matrix and govern the entire platform.
- **Admin Portal (`/admin`)**: The central nexus for platform diagnostics, configuration, and overarching telemetry (including live Mentor stats).
- **Student Completion & Refund Dashboard (`/admin/completion`)**:
  - Live analytics of student progress against completion metrics.
  - Interactive **dynamic criteria filters** (overall score threshold slider, "Approved Tasks Only" toggle, "Completed All Quizzes" toggle) calculated client-side with zero DB overhead.
  - Search and sorting capabilities (by participant ID, name, or total points).
  - **CSV Export Engine** to download filtered operative lists for refund/rewards processing.
  - On-demand **Gradebook Timeline Drawer** to lazy-load granular student details.
- **Volunteer Assignment (`/admin/volunteers`)**: A dedicated interface to dynamically assign initiates to specific Mentors and track mentor review quotas (Pending vs Completed).
- **Curriculum Architecture (`/admin/content`)**: 
  - Synthesize and compile Bootcamp "Operational Weeks".
  - Instantiate "Nodes" (Daily Learning modules).
  - Utilize the **Schematic Editor** to inject video coordinates, draft complex markdown schematics, and compile validation quizzes.
- **User Node Management (`/admin/users`)**: 
  - Trace all authenticated operatives in real-time.
  - Dynamically elevate an Initiate to a Mentor or Admin with immediate system feedback and automatic ID regeneration.
- **Advanced Leaderboard Analytics**: Gain granular insights using dynamic point threshold filters on the leaderboard.

---

## 🏗️ SOFTWARE ARCHITECTURE

The matrix cleanly segregates the Backend Processing (`convex/`) from the Frontend Visualizer (`src/`).

### BACKEND MAINFRAME (`convex/`)
Handles all distributed processing and state persistence securely on the server.
- `schema.ts`: The strict relational architecture mapping Users, Sequences, Nodes, Memory states, and Input logs.
- `auth.ts`: Authentication relay configuring cryptographic handshakes (Email/Password).
- `users.ts`: Handles automated Role-Based ID generation (`C2C2026-`, `C2CVOL-`, `C2CADMIN-`).
- `content.ts`: Write protocols for editing the master blueprint (Root Access Required).
- `submissions.ts`: Quality control mutations for evaluating operative performance.

### FRONTEND VISUALIZER (`src/`)
Compiles UI topology, routing, and data visualization dashboards.
- `app/admin/`: Shielded routes for the Mainframe Control Interface and Staff Portal.
- `app/dashboard/`: Shielded routes for the Initiate Cognitive Vault.
- `components/`: Modular, reusable interface components (e.g., `AppSidebar`, dynamic Data Visualization elements).

---

## 🚀 SETUP AND INITIALIZATION PROTOCOL

Follow these steps to set up, configure, and boot the system locally.

### 1. Clone the Codebase
Clone the project repository to your local machine:
```bash
git clone https://github.com/Empire-SK/BuildX-Bootcamp.git
cd BuildX-Bootcamp
```

### 2. Install Dependencies
Install all required Node.js modules:
```bash
npm install
```

### 3. Setup Convex Backend & Env Variables
We use **Convex** as the backend database and execution layer. To initialize and link your local database environment:
1. Run the Convex setup CLI:
   ```bash
   npx convex dev
   ```
2. The CLI will prompt you to log into Convex (or sign up) and choose a project. Select or create a project named `buildx-bootcamp`.
3. Once linked, the CLI will **automatically generate** a `.env.local` file in your root directory containing the necessary environment parameters:
   * `NEXT_PUBLIC_CONVEX_URL`
   * `CONVEX_DEPLOYMENT`
4. **JWT Private Key Configuration (Authentication):**
   * The `@convex-dev/auth` system requires a secret signing key (`JWT_PRIVATE_KEY`) to be set in Convex's environment variables.
   * Go to your Convex Dashboard: [https://dashboard.convex.dev](https://dashboard.convex.dev).
   * Navigate to **Settings > Environment Variables**.
   * Add a new environment variable with the key `JWT_PRIVATE_KEY`. You can generate a random secure string (or RS256 key) by following the instructions in the dashboard or terminal error output if prompted.

### 4. Running the Site Locally
Once the environment variables and project are configured, run the platform using parallel threads:

**THREAD 01 (Database Engine - Convex):**
```bash
npx convex dev
```

**THREAD 02 (Client Visualizer - Next.js):**
```bash
npm run dev
```

The app will compile and launch locally. Access the UI at `http://localhost:3000` (or `http://localhost:3001` if port 3000 is occupied).

### 2. Elevating to Root Access (Admin Creation)
Due to strict cryptographic hashing, external state injection is prohibited. To configure your initial Root user:
1. Navigate to `http://localhost:3000/login` and execute standard authorization (e.g., `admin@c2c.io`).
2. Target your terminal and execute the backend override script to elevate your specific ID:
```bash
npx convex run setupAdmin:makeAdmin
```
3. Refresh the dashboard. The **Admin Portal** will now be visible in your sidebar array.
### 5. Elevating to Root Access (Admin Creation)
Due to strict cryptographic hashing and access control, you must explicitly elevate your account to the Admin role:
1. Register/Sign up for an account via the local web app UI at `http://localhost:3000/login` (e.g., using `admin@buildx.io`).
2. Target your terminal and execute the backend override mutation, targeting the registered email/ID:
   ```bash
   npx convex run setupAdmin:makeAdmin
   ```
3. Refresh the web page. The **Admin Portal** will now be unlocked and visible in your sidebar navigation.
