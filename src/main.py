import os
import json
import shutil
import tempfile
from typing import Optional, List
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from dotenv import load_dotenv

# Load env variables from .env file
load_dotenv()

# Import Gemini core services
from src.api.gemini import (
    upload_to_gemini_files,
    create_context_cache_for_file,
    stream_socratic_response
)

app = FastAPI(title="EduGenie AI Tutor API", version="1.0.0")

# Setup CORS to allow local development connections
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Ensure temporary upload directory exists
TEMP_DIR = os.path.join(os.getcwd(), "temp_uploads")
os.makedirs(TEMP_DIR, exist_ok=True)

class CacheRequest(BaseModel):
    file_name: str
    display_name: str
    ttl_seconds: Optional[int] = 1800

@app.post("/api/upload")
async def upload_file(file: UploadFile = File(...)):
    """
    Receives an educational asset (textbook PDF, lecture slide, audio),
    saves it locally, uploads to Gemini Files API, and cleans up.
    """
    # Verify file name and save to local temp directory
    safe_filename = "".join(c for c in file.filename if c.isalnum() or c in (".", "-", "_")).strip()
    temp_file_path = os.path.join(TEMP_DIR, safe_filename)
    
    try:
        with open(temp_file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
            
        # Upload to Gemini Files API
        gemini_file_info = upload_to_gemini_files(temp_file_path, display_name=file.filename)
        return {
            "status": "success",
            "file": gemini_file_info
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"File upload to Gemini failed: {str(e)}")
    finally:
        # Clean up temp file
        if os.path.exists(temp_file_path):
            os.remove(temp_file_path)

@app.post("/api/cache")
async def create_cache(req: CacheRequest):
    """
    Creates a Context Cache for an uploaded file using Gemini 1.5 Context Caching.
    Returns the cache name for attaching to future chat requests.
    """
    try:
        cache_name = create_context_cache_for_file(
            file_name=req.file_name,
            display_name=req.display_name,
            ttl_seconds=req.ttl_seconds
        )
        return {
            "status": "success",
            "cache_name": cache_name
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Context Cache creation failed: {str(e)}")

@app.post("/api/chat")
async def chat_endpoint(
    prompt: str = Form(...),
    history: str = Form("[]"),  # Expects JSON string representation of list
    cache_name: Optional[str] = Form(None),
    image: Optional[UploadFile] = File(None)
):
    """
    Core Socratic chat interaction endpoint. Streams responses back to user
    using Server-Sent Events (SSE).
    """
    # Parse history JSON
    try:
        chat_history_list = json.loads(history)
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="Invalid history format. Must be JSON string.")

    # Read image bytes if provided
    image_bytes = None
    image_mime_type = None
    if image:
        image_bytes = await image.read()
        image_mime_type = image.content_type

    async def sse_event_generator():
        try:
            # Stream the Socratic response from Gemini client
            async for chunk in stream_socratic_response(
                prompt=prompt,
                chat_history=chat_history_list,
                cache_name=cache_name,
                image_bytes=image_bytes,
                image_mime_type=image_mime_type
            ):
                # SSE formatting: data: <chunk>\n\n
                # We also escape newlines to ensure SSE protocol compliance if sending line-by-line,
                # but standard SSE simply expects standard text chunks.
                yield f"data: {json.dumps({'chunk': chunk})}\n\n"
        except Exception as e:
            yield f"data: {json.dumps({'error': str(e)})}\n\n"

    return StreamingResponse(sse_event_generator(), media_type="text/event-stream")

# Mount Static Files (the frontend dashboard client UI)
# We will create the UI inside the src/static folder.
# We mount this at "/" to serve the web interface.
app.mount("/", StaticFiles(directory="src/static", html=True), name="static")

if __name__ == "__main__":
    import uvicorn
    # Default parameters, can be customized via env config
    port = int(os.environ.get("PORT", 8000))
    host = os.environ.get("HOST", "127.0.0.1")
    uvicorn.run("src.main:app", host=host, port=port, reload=True)
