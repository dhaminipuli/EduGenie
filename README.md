# EduGenie | Socratic AI Learning Assistant 🎓✨

EduGenie is an AI-powered Socratic tutoring assistant leveraging the Google Gemini 1.5 API. Designed to follow the Socratic method, it guides students to understand concepts by asking questions and providing scaffolding clues rather than directly solving their homework. It features high-performance multimodal ingestion (PDFs, lectures, handwritten diagram photos) and native Context Caching to keep token overhead low and latency ultra-fast.

---

## 🚀 Key Features

*   **Socratic Dialogue Guardrails**: Configured system instructions prevent direct root leakage or copy-paste solutions. The assistant prompts guiding questions, detects student frustration levels, and adapts the hint complexity.
*   **Multimodal Processing Engine**: Supports inline parsing of handwritten proofs (using Gemini OCR) and registers larger learning materials (textbooks, lecture transcripts) asynchronously via the Gemini Files API.
*   **Gemini Context Caching**: Stores static textbook references inside Gemini's high-speed memory cache, slashing API input token costs by up to 90% and reducing initial latency.
*   **SSE Chat Streaming**: Leverages Server-Sent Events (SSE) to push token streams to the frontend dashboard in real-time.
*   **Premium Dark Slate Interface**: Features a glassmorphism dashboard layout built with vanilla CSS, including responsive sidebar ingestion panels, file list status badges, and smooth animations.

---

## 🛠️ Repository Structure

```text
smartbridgeproject/
├── .env.example              # Template configuration for environment keys
├── .gitignore                # Rules to exclude local files from Git tracking
├── requirements.txt          # Python packages (FastAPI, google-genai, etc.)
├── README.md                 # Project handbook & documentation
└── src/
    ├── __init__.py           # Package namespace configurations
    ├── main.py               # FastAPI server router and file stream handler
    ├── verify_socratic.py    # Offline testing harness for guardrail integrity
    ├── api/
    │   ├── __init__.py       # API namespace configurations
    │   └── gemini.py         # Google Gen AI SDK client configuration
    └── static/
        ├── index.html        # Main dashboard interface
        ├── style.css         # Premium glassmorphic styling system
        └── app.js            # Frontend SSE stream reader & upload processor
```

---

## ⚡ How the Project Works

EduGenie bridges lightweight backend edge services with the Gemini cognitive capabilities.

```mermaid
graph TD
    Client[Next.js / HTML Client] <-->|Server-Sent Events / SSE| API[FastAPI Gateway]
    API <-->|Local Temp Buffers| Storage[(Local Uploads Temp)]
    
    %% Gemini Operations
    API <-->|GenAI Client SDK| Gemini[Gemini 1.5 Engine]
    Storage -->|Async Ingest| FilesAPI[Gemini Files API]
    FilesAPI -->|Resource References| Gemini
    API <-->|Create / Attach Cache| ContextCache[(Gemini Context Cache)]
```

### 1. Ingestion Workflow (Large Files)
1. The student uploads a textbook PDF or lecture transcript via the sidebar.
2. The FastAPI backend saves it to a temporary path and calls `client.files.upload()`.
3. Once processed, it returns a unique resource name (`files/abc123xyz`). The local copy is immediately cleaned up.

### 2. Caching Workflow
1. The student selects the uploaded asset to register a cache.
2. The backend sends a request to `client.caches.create()` binding the uploaded file reference to a cache with a 30-minute Time-To-Live (TTL).
3. The returned `cache_name` is stored in the client state and attached to subsequent conversational queries.

### 3. Socratic Prompting & Streaming
1. When a question is asked (with optional handwritten notes upload), the prompt, chat window, and `cache_name` are sent to the backend.
2. The server initializes a model configuration with custom Socratic instructions, attaches the cache context, and opens a `generate_content_stream`.
3. Chunk tokens are decoded and fed into an SSE stream, which the client reads using a browser `ReadableStream` reader, updating the interface dynamically.

---

## 📦 Local Setup & Execution

### 1. Prerequisites
- Python 3.10+ (Tested successfully under Python 3.14 on Windows)
- Git (MinGit recommended for user scope)

### 2. Installation
Clone your repository (or initialize the project path) and install dependencies:
```powershell
pip install -r requirements.txt
```

### 3. Environment Setup
Create a `.env` file in the root directory:
```text
GEMINI_API_KEY=AIzaSyYourGeminiAPIKeyHere
PORT=8000
HOST=127.0.0.1
```

### 4. Running Verification Test
Before launching the server, you can verify your Gemini API key and prompt guardrails using the test script:
```powershell
python src/verify_socratic.py
```

### 5. Starting the Application
Launch the FastAPI local server:
```powershell
python -m src.main
```
Open your browser and navigate to **`http://127.0.0.1:8000`** to interact with EduGenie.

---

## ☁️ Deployment Features

### Backend Deployment (FastAPI)
The backend container is lightweight and stateless, allowing deployment to:
*   **Vercel Serverless / Edge**: Since `main.py` uses FastAPI and runs as a WSGI/ASGI app, it can be hosted in serverless functions.
*   **Render / AWS App Runner / Fly.io**: Deployed using a standard Docker container.
    *   *Sample Docker command*: `CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8000"]`

### Frontend Deployment (Client UI)
*   Since the current UI is static, the `src/static/` directory can be decoupled and deployed to **Vercel**, **Netlify**, or **GitHub Pages**. Ensure that the fetch host URL in `app.js` points to your production backend server address instead of `/api/...`.
