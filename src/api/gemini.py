import os
import time
from typing import AsyncGenerator, List, Dict, Any, Optional
from google import genai
from google.genai import types
from google.genai.errors import APIError

# Setup client. The SDK automatically picks up GEMINI_API_KEY from environment if not passed explicitly,
# but we retrieve it manually to ensure clear debugging.
api_key = os.environ.get("GEMINI_API_KEY")

def get_client() -> genai.Client:
    """Helper to return an initialized GenAI client."""
    if not api_key:
        raise ValueError("GEMINI_API_KEY environment variable is not set. Please set it in your .env file.")
    return genai.Client(api_key=api_key)

SOCRATIC_SYSTEM_INSTRUCTION = """
You are EduGenie, an expert Socratic tutor. 
Your goal is to guide students to answers, never giving them out directly.

Guidelines:
1. When asked for a solution directly, DO NOT solve it. Instead, ask them what the first step is or prompt them with a simple scaffolding question.
2. Validate their attempts: If they make a mistake, do not point it out directly. Ask them to verify their arithmetic or logic on that step.
3. Adapt to frustration: If the student tries multiple times and shows signs of frustration, simplify the problem or offer a smaller clue.
4. Keep explanations short, modern, and engaging.
"""

def upload_to_gemini_files(file_path: str, display_name: str) -> Dict[str, Any]:
    """
    Uploads a local file (e.g., textbook PDF, high-res audio lecture) to the Gemini Files API.
    Returns metadata about the uploaded file (name, uri, state).
    """
    client = get_client()
    print(f"Uploading '{display_name}' ({file_path}) to Gemini Files API...")
    
    try:
        file_ref = client.files.upload(file=file_path)
        
        # Wait for processing if the file type requires it (e.g., video/audio)
        retries = 30
        while file_ref.state.name == "PROCESSING" and retries > 0:
            print("File is processing, waiting...")
            time.sleep(2)
            file_ref = client.files.get(name=file_ref.name)
            retries -= 1
            
        if file_ref.state.name == "FAILED":
            raise ValueError(f"File upload failed on Gemini servers for: {file_ref.name}")
            
        print(f"File uploaded successfully. URI: {file_ref.uri}, Name: {file_ref.name}")
        return {
            "name": file_ref.name,
            "uri": file_ref.uri,
            "display_name": display_name,
            "mime_type": file_ref.mime_type,
            "state": file_ref.state.name
        }
    except Exception as e:
        print(f"Error uploading to Gemini Files API: {e}")
        raise e

def create_context_cache_for_file(file_name: str, display_name: str, ttl_seconds: int = 1800) -> str:
    """
    Caches large textbooks or content references in Gemini Context Cache.
    file_name is the Gemini resource name (e.g. 'files/abc123xyz') from the upload step.
    """
    client = get_client()
    try:
        # Retrieve file reference
        file_ref = client.files.get(name=file_name)
        
        contents = [
            types.Content(
                role="user",
                parts=[file_ref]
            )
        ]
        
        print(f"Creating Context Cache for file '{display_name}' ({file_name}) with TTL {ttl_seconds}s...")
        
        cache = client.caches.create(
            model="models/gemini-1.5-flash",
            config=types.CreateCachedContentConfig(
                contents=contents,
                ttl=f"{ttl_seconds}s",
                displayName=display_name.replace(" ", "_")[:20]
            )
        )
        print(f"Context Cache created: {cache.name}")
        return cache.name
    except Exception as e:
        print(f"Error creating Context Cache: {e}")
        raise e

async def stream_socratic_response(
    prompt: str, 
    chat_history: List[Dict[str, str]], 
    cache_name: Optional[str] = None,
    image_bytes: Optional[bytes] = None,
    image_mime_type: Optional[str] = "image/jpeg"
) -> AsyncGenerator[str, None]:
    """
    Streams the response from Gemini using SSE.
    Automatically handles chat history, custom prompts, image payloads, and Context Caching.
    """
    client = get_client()
    
    # 1. Construct messages in Gemini SDK formats
    contents = []
    
    # Add historical turns
    for message in chat_history:
        # Ensure role is mapped properly: API roles 'user' and 'model'
        role = "user" if message.get("role") == "user" else "model"
        contents.append(
            types.Content(
                role=role,
                parts=[types.Part.from_text(text=message.get("content", ""))]
            )
        )
        
    # Add the current user turn
    current_parts = []
    if image_bytes:
        current_parts.append(
            types.Part.from_bytes(data=image_bytes, mime_type=image_mime_type)
        )
    current_parts.append(types.Part.from_text(text=prompt))
    contents.append(types.Content(role="user", parts=current_parts))
    
    # 2. Build model configurations
    config = types.GenerateContentConfig(
        system_instruction=SOCRATIC_SYSTEM_INSTRUCTION,
        temperature=0.3, # Keep temp lower for stable Socratic guidance
    )
    
    # Attach cache if present
    if cache_name:
        config.cached_content = cache_name
        
    try:
        # 3. Stream content
        # We default to gemini-1.5-flash for maximum responsiveness and low cost.
        response_stream = client.models.generate_content_stream(
            model="models/gemini-1.5-flash",
            contents=contents,
            config=config
        )
        
        for chunk in response_stream:
            if chunk.text:
                yield chunk.text
    except APIError as api_err:
        print(f"Gemini API Error: {api_err}")
        yield f"[API Error: {api_err.message}]"
    except Exception as e:
        print(f"General Error during streaming: {e}")
        yield f"[System Error: {str(e)}]"
