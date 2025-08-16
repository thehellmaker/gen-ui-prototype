from __future__ import annotations

import asyncio
import json
import logging
import os
import time
import uuid
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv

from fastapi import FastAPI, Request, BackgroundTasks, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.tools import tool
from langchain_core.output_parsers import StrOutputParser
from langchain_openai import ChatOpenAI
from stream_chat import StreamChat

# Load .env so OPENAI_API_KEY, OPENAI_MODEL, FRONTEND_ORIGIN are present
load_dotenv()

# Configure logging
# Set to DEBUG to capture all logs
logging.basicConfig(
    level=logging.DEBUG,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    force=True,
)
logger = logging.getLogger("app")

FRONTEND_ORIGIN = os.getenv("FRONTEND_ORIGIN", "http://localhost:3000")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")

# GetStream.io credentials
STREAM_API_KEY = os.getenv("STREAM_API_KEY")
STREAM_API_SECRET = os.getenv("STREAM_API_SECRET")

# Initialize GetStream client
stream_client = StreamChat(api_key=STREAM_API_KEY, api_secret=STREAM_API_SECRET)

# Default channel for our chat app
CHANNEL_TYPE = "messaging"
CHANNEL_ID = "ai-assistant"

app = FastAPI(title="FastAPI + LangChain • UI Message Data Stream")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[FRONTEND_ORIGIN],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------- Tools matching your Next.js route ----------


@tool
def showStockInformation(symbol: str, numOfMonths: int) -> list[dict[str, Any]]:
    """
    Get stock information for a symbol for the last numOfMonths months.
    Returns a list of { date: YYYY-MM-DD, value: int } objects.
    """
    from datetime import date

    out: list[dict[str, Any]] = []
    today = date.today()
    for i in range(numOfMonths):
        month_index = numOfMonths - 1 - i
        y = today.year
        m = today.month - month_index
        while m <= 0:
            y -= 1
            m += 12
        d = date(y, m, min(today.day, 28))
        base_value = 100 + i * 50
        noise = (i * 37) % 101
        out.append(
            {
                "date": d.isoformat(),
                "value": base_value + noise,
                "symbol": symbol.upper(),
            }
        )
    return out


@tool
def showFlightStatus(flightNumber: str) -> dict[str, Any]:
    """
    Get the status of a flight.
    """
    return {
        "flightNumber": flightNumber.upper(),
        "status": "On Time",
        "source": "LAX",
        "destination": "SFO",
        "departure": "10:15 AM",
        "arrival": "11:45 AM",
        "gate": "A12",
        "seat": "14C",
    }


@tool
def startVendorOnboarding(
    companyName: Optional[str] = None,
    category: Optional[str] = None,
) -> dict[str, Any]:
    """
    Start a multi-step vendor onboarding flow with validation.
    """
    allowed = {"software", "consulting", "hardware", "services", "other", None}
    cat = category if category in allowed else "other"
    return {"companyName": companyName, "category": cat}


TOOLS = [showStockInformation, showFlightStatus, startVendorOnboarding]

PROMPT = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "You are a helpful assistant that can answer questions and help with tasks",
        ),
        ("user", "{input}"),
    ]
)

# Model setup
llm = ChatOpenAI(model=OPENAI_MODEL, temperature=0, api_key=OPENAI_API_KEY)
llm_with_tools = llm.bind_tools(TOOLS)

# Add a parser so streaming yields text, not AIMessageChunk
final_text_chain = PROMPT | llm | StrOutputParser()

# ---------- Helpers ----------


# Renamed helper functions to make them public
# The _sse function is no longer needed as we're using GetStream.io for all communication


def extract_user_text(messages: List[dict]) -> str:
    """
    UI messages: [{ role, parts: [{ type: 'text', text }, ...] }, ...]
    Return the most recent user text.
    """
    for m in reversed(messages):
        if m.get("role") == "user":
            for p in m.get("parts", []):
                if p.get("type") == "text":
                    return p.get("text", "")
    return ""


def get_or_create_user(user_id: str = "default-user") -> Dict[str, Any]:
    """
    Get or create a user in GetStream.io
    """
    try:
        # Try to get the user
        user = stream_client.query_users({"id": user_id})["users"]
        if user:
            logger.debug(f"Found existing user: {user_id}")
            return user[0]
    except Exception as e:
        logger.debug(f"Error querying user: {str(e)}")

    # Create user if it doesn't exist
    try:
        logger.debug(f"Creating new user: {user_id}")
        user = {
            "id": user_id,
            "name": f"User {user_id}",
            # Add extra data to ensure user has permissions
            "role": "admin",  # Give admin role for testing
        }
        stream_client.upsert_user(user)
        return user
    except Exception as e:
        logger.error(f"Error creating user: {str(e)}")
        raise


def get_or_create_channel(
    channel_id: str = CHANNEL_ID, user_id: str = "default-user"
) -> Dict[str, Any]:
    """
    Get or create a channel in GetStream.io
    """
    try:
        # Create the channel if it doesn't exist or get it if it does
        channel = stream_client.channel(
            CHANNEL_TYPE, channel_id, {"name": f"AI Assistant - {channel_id}"}
        )
        # Either use created_by_id in data or user_id in create(), not both
        channel.create(user_id)
        return channel
    except Exception as e:
        logger.error(f"Error creating/getting channel: {str(e)}")
        raise


# Import the handler
from api.stream_handler import GetStreamHandler

# Initialize the handler
stream_handler = GetStreamHandler(
    stream_client, llm_with_tools, TOOLS, final_text_chain
)


# The _maybe_run_tool functionality has been moved to the GetStreamHandler class
# and is no longer needed here


@app.get("/healthz")
def healthz() -> Dict[str, str]:
    return {"status": "ok"}


@app.get("/api/initialize")
async def initialize(user_id: str = "default-user") -> JSONResponse:
    """
    Initialize a new chat session with GetStream.io.
    Returns the necessary information for the frontend to connect directly to GetStream.io.
    """
    logger.info(f"🔍 FastAPI: /api/initialize called with user_id: {user_id}")
    try:
        # Create or get the user
        logger.info(f"🔍 FastAPI: Getting or creating user: {user_id}")
        user = get_or_create_user(user_id)
        logger.info(f"🔍 FastAPI: User data: {user}")

        # Generate a token for the user with extended expiration
        logger.info(f"🔍 FastAPI: Generating token for user: {user_id}")
        token = stream_client.create_token(user_id, exp=int(time.time()) + 60 * 60 * 24)
        logger.info(f"🔍 FastAPI: Token generated: {token[:20]}...")

        # Get default channel info
        logger.info(f"🔍 FastAPI: Getting or creating channel: {CHANNEL_ID}")
        channel = get_or_create_channel(CHANNEL_ID, user_id)
        logger.info(f"🔍 FastAPI: Channel info: {channel.id}")

        response_data = {
            "user": user,
            "token": token,
            "channel": {"id": channel.id, "type": CHANNEL_TYPE},
            "api_key": STREAM_API_KEY,
        }

        logger.info(
            f"🔍 FastAPI: Returning initialization data with API key: {STREAM_API_KEY}"
        )
        return JSONResponse(response_data)
    except Exception as e:
        logger.error(f"Error initializing: {str(e)}")
        return JSONResponse(
            {"error": "Failed to initialize", "details": str(e)}, status_code=500
        )


@app.get("/api/messages/{channel_id}")
async def get_messages(channel_id: str = CHANNEL_ID, limit: int = 50) -> JSONResponse:
    """
    Get messages from a GetStream.io channel
    """
    try:
        # Get or create channel
        channel = stream_client.channel(CHANNEL_TYPE, channel_id)

        # Query messages
        response = channel.query(messages_limit=limit)

        return JSONResponse(
            content={
                "messages": response.get("messages", []),
                "channel": response.get("channel", {}),
            }
        )
    except Exception as e:
        logger.error(f"Error getting messages: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/token")
async def generate_token(request: Request) -> JSONResponse:
    """
    Generate a GetStream.io token for a user
    """
    try:
        body = await request.json()
        user_id = body.get("user_id", "default-user")

        # Get or create user
        user = get_or_create_user(user_id)

        # Generate token with additional permissions for reading channels and messages
        token = stream_client.create_token(user_id, exp=int(time.time()) + 60 * 60 * 24)

        return JSONResponse(content={"token": token, "user": user})
    except Exception as e:
        logger.error(f"Error generating token: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/chat")
async def chat(request: Request) -> JSONResponse:
    """
    New chat endpoint that processes a message and returns connection info.
    The actual message processing and response happens asynchronously via GetStream.io.
    """
    logger.debug("Chat endpoint called with WebSocket approach")
    body = await request.json()
    messages = body.get("messages", [])
    user_id = body.get("user_id", "default-user")
    channel_id = body.get("channel_id", CHANNEL_ID)
    initial_user_text = extract_user_text(messages)

    # Generate message ID
    message_id = f"msg_{uuid.uuid4().hex}"

    try:
        # Get or create user and channel
        user = get_or_create_user(user_id)
        channel = get_or_create_channel(channel_id, user_id)

        # Note: We don't need to send the user message from the backend
        # since it's already sent by the frontend directly through GetStream

        # Process the message in the background (no await)
        # This allows us to return immediately while processing continues
        asyncio.create_task(
            stream_handler.process_message(
                channel=channel,
                user_id=user_id,
                message_text=initial_user_text,
                message_id=message_id,
            )
        )

        # Return connection information to the client
        return JSONResponse(
            {
                "status": "processing",
                "message_id": message_id,
                "channel_id": channel.id,
                "channel_type": CHANNEL_TYPE,
                "connection_info": {
                    "api_key": STREAM_API_KEY,  # This should be the public API key
                    "user_id": user_id,
                    "token": stream_client.create_token(user_id),
                },
            }
        )
    except Exception as e:
        logger.error(f"Error processing chat: {str(e)}")
        return JSONResponse(
            {"error": "Failed to process message", "details": str(e)}, status_code=500
        )
