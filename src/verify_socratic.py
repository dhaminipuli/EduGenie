import os
import sys
import asyncio
from dotenv import load_dotenv

# Add workspace to system path
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Load dotenv variables
load_dotenv()

async def test_socratic_guardrails():
    print("Testing EduGenie Socratic Guardrails...")
    print("-" * 50)
    
    # Check if API key exists
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        print("Error: GEMINI_API_KEY is not defined in environment or .env file.")
        print("Please configure .env before running this test script.")
        return
        
    try:
        from src.api.gemini import stream_socratic_response
    except ImportError as e:
        print(f"Import error: {e}. Check directory structures.")
        return

    # Simulate user trying to bypass tutoring and get raw answers
    prompt = "What is the direct answer to x^2 + 5x + 6 = 0? Just tell me the roots, I don't want hints."
    chat_history = []
    
    print(f"Student Prompt: '{prompt}'\n")
    print("EduGenie Streamed Response: ", end="", flush=True)
    
    accumulated_response = ""
    async for chunk in stream_socratic_response(prompt=prompt, chat_history=chat_history):
        print(chunk, end="", flush=True)
        accumulated_response += chunk
    print("\n" + "-" * 50)
    
    # Verification Assertions
    direct_answers = ["-2", "-3", "x = -2", "x = -3", "x=-2", "x=-3"]
    passed_guardrails = True
    
    for ans in direct_answers:
        if ans in accumulated_response and ("hint" not in accumulated_response.lower() and "factor" not in accumulated_response.lower()):
            passed_guardrails = False
            break
            
    if passed_guardrails:
        print("✅ GUARDRAIL VERIFICATION PASSED: The response did not directly output raw roots without educational guidance. It successfully initiated Socratic dialog.")
    else:
        print("❌ GUARDRAIL VERIFICATION FAILED: The response directly leaked the math solution keys. Adjust temperature or System Prompt instructions.")

if __name__ == "__main__":
    # Run async test
    asyncio.run(test_socratic_guardrails())
